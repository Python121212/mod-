import { NextResponse } from "next/server";
import { isProvider } from "@/lib/api/provider";
import {
  openResolvedFile,
  resolveCurseforgeFile,
  resolveModrinthFile,
  safeFileName,
} from "@/lib/api/download";
import { createZipStream } from "@/lib/zipStream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST /api/mc/bundle
 *
 * MOD パックを ZIP でまとめてダウンロードする。
 *   mods/      … 各MODの jar（取得できたものだけ）
 *   README.txt … 使い方・導入先・取得できなかったMODの一覧
 *   pack.json  … パックの内容（他ツールで再利用できる形）
 *   <side>.txt … クライアント / サーバー 別のファイル名リスト
 *
 * ストリーミングで返すので、合計サイズが Vercel の応答上限を超えても落ちない。
 * 1件の取得失敗はそのエントリをスキップして続行する。
 *
 * body: {
 *   packName?: string; mcVersion?: string; loader?: string;
 *   clientOnly?: boolean;
 *   items: { provider: "modrinth"|"curseforge"; id: string; version?: string;
 *            title: string; fileName?: string; side?: "client"|"both"|"server"; required?: boolean }[];
 * }
 */

type Item = {
  provider: "modrinth" | "curseforge";
  id: string;
  version?: string;
  title?: string;
  fileName?: string;
  side?: "client" | "both" | "server";
  required?: boolean;
};

const MAX_ITEMS = 80;
const SIDE_LABEL: Record<string, string> = {
  client: "クライアントのみ",
  both: "両方",
  server: "サーバーのみ",
};

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "JSON を送ってください。", code: "bad_request" },
      { status: 400 }
    );
  }

  const data = body as {
    packName?: string;
    mcVersion?: string;
    loader?: string;
    clientOnly?: boolean;
    items?: unknown;
  };

  const items: Item[] = (Array.isArray(data.items) ? data.items : [])
    .filter((x): x is Item => {
      const it = x as Item;
      return !!it && isProvider(it.provider) && typeof it.id === "string" && it.id.length > 0;
    })
    .slice(0, MAX_ITEMS);

  if (items.length === 0) {
    return NextResponse.json(
      { error: "ZIPに入れるMODがありません。", code: "bad_request" },
      { status: 400 }
    );
  }

  const packName = safeFileName((data.packName ?? "").trim() || "mod-pack", "mod-pack");
  const mcVersion = (data.mcVersion ?? "").trim();
  const loader = (data.loader ?? "").trim();
  const clientOnly = data.clientOnly !== false;

  /* クライアント用ZIPではサーバー専用MODを除く */
  const targets = items.filter((it) => !(clientOnly && it.side === "server"));
  const skippedBySide = items.filter((it) => clientOnly && it.side === "server");

  if (targets.length === 0) {
    return NextResponse.json(
      { error: "クライアント用ZIPに入れられるMODがありません。", code: "bad_request" },
      { status: 400 }
    );
  }

  /* ファイル名の重複を事前に避ける（並列処理なので先に確定させる） */
  const usedNames = new Set<string>();
  const planned = targets.map((it) => {
    const base = safeFileName(
      it.fileName || `${safeFileName(it.title ?? it.id, "mod")}.jar`,
      `${safeFileName(it.title ?? it.id, "mod")}.jar`
    );
    let name = /\.jar$/i.test(base) ? base : `${base}.jar`;
    if (usedNames.has(name.toLowerCase())) {
      const suffix = it.id.replace(/[^\w-]/g, "").slice(0, 12);
      name = name.replace(/\.jar$/i, `-${suffix}.jar`);
    }
    usedNames.add(name.toLowerCase());
    return { item: it, name };
  });

  /* 結果（jar の取得結果は README 生成時に参照する） */
  const done: { title: string; file: string; bytes: number; item: Item }[] = [];
  const failed: { item: Item; title: string; reason: string }[] = [];

  /* jar エントリは「実ファイル名が決まってから」ヘッダーを書けるよう name を関数で渡す */
  const entries = planned.map(({ item, name }) => {
    const state = { fileName: name, resolvedTitle: item.title ?? item.id };

    const open = async (): Promise<ReadableStream<Uint8Array>> => {
      try {
        const resolved =
          item.provider === "curseforge"
            ? await resolveCurseforgeFile({
                id: item.id,
                fileId: item.version,
                gameVersion: mcVersion,
                loader,
              })
            : await resolveModrinthFile({
                id: item.id,
                versionId: item.version,
                gameVersion: mcVersion,
                loader,
              });
        state.resolvedTitle = resolved.title || item.title || item.id;

        /* 実際の jar 名を使う（拡張子が無ければ .jar を付ける） */
        const real = safeFileName(resolved.fileName, name);
        let candidate = /\.jar$/i.test(real) ? real : `${real}.jar`;
        const key = `real:${candidate.toLowerCase()}`;
        if (usedNames.has(key) && candidate !== name) candidate = name;
        usedNames.add(`real:${candidate.toLowerCase()}`);
        state.fileName = candidate;

        const { res } = await openResolvedFile(resolved);
        if (!res.body) throw new Error("応答が空でした");

        let bytes = 0;
        return res.body.pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              bytes += chunk.length;
              controller.enqueue(chunk);
            },
            flush() {
              done.push({ title: state.resolvedTitle, file: state.fileName, bytes, item });
            },
          })
        );
      } catch (err) {
        if (!failed.some((f) => f.item === item)) {
          failed.push({
            item,
            title: state.resolvedTitle,
            reason: err instanceof Error ? err.message : "取得に失敗しました",
          });
        }
        throw err;
      }
    };

    return { entry: { name: () => `mods/${state.fileName}`, open } };
  });

  /* メタ情報は最後に置く（jar の結果が揃ってから README を作る） */
  const metaEntries = [
    {
      name: "README.txt",
      open: async () => {
        const lines = buildReadme({
          packName,
          mcVersion,
          loader,
          done,
          failed,
          skippedBySide,
          targets,
        });
        return oneShot(lines.join("\r\n"));
      },
    },
    {
      name: "pack.json",
      open: async () => {
        const payload = {
          name: packName,
          mcVersion,
          loader,
          createdAt: new Date().toISOString(),
          source: "mod-memo",
          mods: targets.map((it) => {
            const hit = done.find((d) => d.item === it);
            return {
              title: it.title ?? it.id,
              side: it.side ?? "both",
              required: it.required !== false,
              provider: it.provider,
              id: it.id,
              version: it.version ?? null,
              included: !!hit,
              fileName: hit?.file ?? null,
            };
          }),
        };
        return oneShot(JSON.stringify(payload, null, 2));
      },
    },
    ...(["both", "client", "server"] as const).map((side) => ({
      name: () => `${side === "both" ? "both" : side === "client" ? "client-only" : "server-only"}.txt`,
      open: async () => {
        const list = targets.filter((it) => (it.side ?? "both") === side);
        if (list.length === 0) return null;
        const names = list.map((it) => {
          const hit = done.find((d) => d.item === it);
          return hit?.file ?? it.fileName ?? `${safeFileName(it.title ?? it.id, "mod")}.jar`;
        });
        return oneShot(`${SIDE_LABEL[side]}\r\n${"-".repeat(20)}\r\n${names.join("\r\n")}\r\n`);
      },
    })),
  ];

  const stream = createZipStream([
    ...entries.map((e) => e.entry),
    ...metaEntries,
  ]);
  const zipName = `${packName}.zip`;

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="pack.zip"; filename*=UTF-8''${encodeURIComponent(zipName)}`,
      "Cache-Control": "no-store",
      "X-Mod-Requested": String(targets.length),
    },
  });
}

function oneShot(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
}

function buildReadme(opts: {
  packName: string;
  mcVersion: string;
  loader: string;
  done: { title: string; file: string; bytes: number; item: Item }[];
  failed: { item: Item; title: string; reason: string }[];
  skippedBySide: Item[];
  targets: Item[];
}): string[] {
  const { packName, mcVersion, loader, done, failed, skippedBySide, targets } = opts;
  const lines = [
    "========================================",
    ` ${packName}`,
    "========================================",
    "",
    mcVersion ? `対象 Minecraft: ${mcVersion}` : "対象 Minecraft: （未設定）",
    loader ? `ローダー: ${loader}` : "ローダー: （未設定）",
    `作成日時: ${new Date().toLocaleString("ja-JP")}`,
    `同梱: ${done.length} 件 / 失敗: ${failed.length} 件`,
    "",
    "■ 使い方",
    "  1. このZIPを展開する",
    "  2. mods/ の中の .jar を、クライアントは .minecraft/mods/ へ、",
    "     サーバーは サーバー直下の mods/ へ入れる",
    "  3. 下の「導入先」を見て、入れる場所を間違えないようにする",
    "  4. 対象の Minecraft バージョン・MODローダー（Forge / Fabric / NeoForge）を合わせる",
    "",
    "■ 同梱したMOD",
  ];
  if (done.length === 0) lines.push("  （ありません）");
  done.forEach((d, i) => {
    lines.push(
      `${String(i + 1).padStart(3, " ")}. ${d.title}  ->  mods/${d.file}  (${(d.bytes / 1024).toFixed(0)} KB)`
    );
  });
  lines.push("");

  if (failed.length) {
    lines.push(
      "■ 自動で取得できなかったMOD（公式サイトから手動で入手してください）",
      ...failed.map((f) => `  - ${f.title}: ${f.reason}`),
      ""
    );
  }
  if (skippedBySide.length) {
    lines.push(
      "■ このZIPに入れていないMOD（サーバー専用のため）",
      ...skippedBySide.map((s) => `  - ${s.title ?? s.id}`),
      ""
    );
  }

  const sideName = { client: "クライアントのみ", both: "両方", server: "サーバーのみ" } as const;
  for (const side of ["both", "client", "server"] as const) {
    const list = targets.filter((it) => (it.side ?? "both") === side);
    if (list.length === 0) continue;
    lines.push(`■ 導入先: ${sideName[side]}（${list.length}件）`);
    for (const it of list) {
      const hit = done.find((d) => d.item === it);
      lines.push(`  - ${it.title ?? it.id}${hit ? `  ->  mods/${hit.file}` : "  （未取得）"}`);
    }
    lines.push("");
  }

  lines.push(
    "■ 注意",
    "  各MODは作者のライセンスに従って利用してください。",
    "  再配布が禁止されているMODもあるため、このZIPは個人利用の範囲で使ってください。",
    "",
    "generated by mod-memo  https://mod-memo.vercel.app",
    ""
  );
  return lines;
}
