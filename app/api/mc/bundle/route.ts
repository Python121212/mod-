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
 * 中身は **mods/ 配下の jar だけ**（README などの余計なファイルは入れない）。
 *
 * body: {
 *   packName?: string;
 *   mcVersion?: string;
 *   loader?: string;
 *   variant?: "all" | "client" | "server";   // 既定 all
 *   items: { provider, id, version?, title?, side? }[];
 * }
 *
 * variant による振り分け:
 *   all    … 全部（クライアント専用 + 両方 + サーバー専用）
 *   client … クライアント専用 + 両方   （サーバー専用は入れない）
 *   server … サーバー専用 + 両方       （クライアント専用は入れない）
 *
 * ストリーミングで返すので合計サイズが Vercel の応答上限を超えても落ちない。
 * 1件取得に失敗してもそのエントリだけスキップして続行する。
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

type Variant = "all" | "client" | "server";

const MAX_ITEMS = 80;

/** variant ごとに採用する side の集合 */
const VARIANT_SIDES: Record<Variant, Set<Item["side"]>> = {
  all: new Set(["client", "both", "server"]),
  client: new Set(["client", "both"]),
  server: new Set(["server", "both"]),
};

const VARIANT_SUFFIX: Record<Variant, string> = {
  all: "",
  client: "-client",
  server: "-server",
};

function parseVariant(raw: unknown): Variant {
  return raw === "client" || raw === "server" ? raw : "all";
}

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
    variant?: string;
    /** 旧クライアント互換: clientOnly=true は variant:"client" と同じ */
    clientOnly?: boolean;
    items?: unknown;
  };

  const variant = data.clientOnly === true && data.variant === undefined
    ? "client"
    : parseVariant(data.variant);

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

  /* variant に応じて対象を絞る（side 未指定は both とみなす） */
  const allowed = VARIANT_SIDES[variant];
  const targets = items.filter((it) => allowed.has(it.side ?? "both"));

  if (targets.length === 0) {
    const where = variant === "client" ? "クライアント用" : variant === "server" ? "サーバー用" : "";
    return NextResponse.json(
      { error: `${where}ZIPに入れられるMODがありません。`, code: "bad_request" },
      { status: 400 }
    );
  }

  /* ファイル名の重複を事前に避ける（ストリームは並列に進むため先に確定させる） */
  const reserved = new Set<string>();
  const planned = targets.map((it) => {
    const guess = safeFileName(
      it.fileName || `${safeFileName(it.title ?? it.id, "mod")}.jar`,
      `${safeFileName(it.title ?? it.id, "mod")}.jar`
    );
    let name = /\.jar$/i.test(guess) ? guess : `${guess}.jar`;
    if (reserved.has(name.toLowerCase())) {
      const suffix = it.id.replace(/[^\w-]/g, "").slice(0, 12);
      name = name.replace(/\.jar$/i, `-${suffix}.jar`);
    }
    reserved.add(name.toLowerCase());
    return { item: it, name };
  });

  const entries = planned.map(({ item, name }) => {
    const state = { fileName: name };

    const open = async (): Promise<ReadableStream<Uint8Array>> => {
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

      /* 実際の jar 名を優先（配布元のファイル名のまま） */
      const real = safeFileName(resolved.fileName, name);
      let candidate = /\.jar$/i.test(real) ? real : `${real}.jar`;
      if (reserved.has(`real:${candidate.toLowerCase()}`) && candidate !== name) {
        candidate = name;
      }
      reserved.add(`real:${candidate.toLowerCase()}`);
      state.fileName = candidate;

      const { res } = await openResolvedFile(resolved);
      if (!res.body) throw new Error("応答が空でした");
      return res.body;
    };

    return {
      /* name は open() の後に評価されるので、実際の jar 名で書き出せる */
      entry: { name: () => `mods/${state.fileName}`, open },
    };
  });

  const stream = createZipStream(entries.map((e) => e.entry));
  const zipName = `${packName}${VARIANT_SUFFIX[variant]}.zip`;

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="modpack${VARIANT_SUFFIX[variant]}.zip"; filename*=UTF-8''${encodeURIComponent(zipName)}`,
      "Cache-Control": "no-store",
      "X-Mod-Count": String(targets.length),
      "X-Pack-Variant": variant,
    },
  });
}
