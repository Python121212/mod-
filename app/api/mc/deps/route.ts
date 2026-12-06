import { NextResponse } from "next/server";
import { ApiError, isProvider } from "@/lib/api/provider";
import type { ApiDependencyType, ApiModDetail, ApiProvider } from "@/lib/api/types";
import { getModrinthProject } from "@/lib/api/modrinth";
import { getCurseforgeMod } from "@/lib/api/curseforge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type DepNode = {
  name: string;
  slug: string | null;
  provider: ApiProvider;
  refId: string | null;
  url: string | null;
  kind: "required" | "optional" | "incompatible";
  /** 自動で解決できた詳細（アイコン・DL数・説明など） */
  detail?: {
    title: string;
    description: string;
    iconUrl: string | null;
    downloads: number;
    loaders: string[];
    gameVersions: string[];
    slug: string;
    url: string;
    categories: string[];
  } | null;
  /** 解決できなかった理由 */
  error?: string;
  /** この依存先がさらに持つ依存（1階層のみ） */
  children?: DepNode[];
};

const KIND_MAP: Record<ApiDependencyType, DepNode["kind"]> = {
  required: "required",
  optional: "optional",
  incompatible: "incompatible",
  embedded: "optional",
  unknown: "optional",
};

function toNode(d: {
  name: string;
  slug?: string;
  url?: string;
  id?: string;
  provider?: ApiProvider;
  type: ApiDependencyType;
}): DepNode {
  return {
    name: d.name,
    slug: d.slug ?? null,
    provider: d.provider ?? "modrinth",
    refId: d.id ?? null,
    url: d.url ?? null,
    kind: KIND_MAP[d.type] ?? "optional",
    detail: null,
  };
}

async function resolve(
  provider: ApiProvider,
  slug: string
): Promise<ApiModDetail | null> {
  try {
    return provider === "curseforge"
      ? await getCurseforgeMod(slug)
      : await getModrinthProject(slug);
  } catch {
    return null;
  }
}

/**
 * GET /api/mc/deps?provider=modrinth&id=sodium&depth=1
 * 指定MODの依存関係を、相手先の実データ（アイコン・DL数・説明）付きで返す。
 * 自動追加のプレビューに使う。相手の解決に失敗しても全体は失敗させない。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const provider = url.searchParams.get("provider") ?? "modrinth";
  const id = (url.searchParams.get("id") ?? "").trim();
  const depth = Math.min(Math.max(Number(url.searchParams.get("depth") ?? 1) || 1, 1), 2);

  if (!isProvider(provider)) {
    return NextResponse.json(
      { error: "provider は modrinth か curseforge を指定してください。", code: "bad_request" },
      { status: 400 }
    );
  }
  if (!id) {
    return NextResponse.json(
      { error: "id を指定してください。", code: "bad_request" },
      { status: 400 }
    );
  }

  try {
    const root = await resolve(provider, id);
    if (!root) {
      return NextResponse.json(
        { error: "MODが見つかりませんでした。", code: "not_found", provider },
        { status: 404 }
      );
    }

    /* ルートMOD自身の依存を集約（重複は kind の優先度が高い方 = required を優先） */
    const priority: Record<DepNode["kind"], number> = {
      required: 3,
      incompatible: 2,
      optional: 1,
    };
    const map = new Map<string, DepNode>();
    for (const v of root.versions) {
      for (const d of v.dependencies) {
        /* 自分自身は除外 */
        if (d.slug && d.slug === root.slug) continue;
        if (!d.name) continue;
        const node = toNode(d);
        const key = node.slug ?? node.name.toLowerCase();
        const prev = map.get(key);
        if (!prev || priority[node.kind] > priority[prev.kind]) map.set(key, node);
      }
    }
    const nodes = [...map.values()];

    /* 各依存先の実データを並行解決（最大10件、相手の失敗は無視） */
    const targets = nodes.filter((n) => n.kind !== "incompatible").slice(0, 10);
    await Promise.all(
      targets.map(async (n) => {
        const key = n.slug ?? n.refId ?? n.name;
        const d = await resolve(n.provider, String(key));
        if (d) {
          n.detail = {
            title: d.title,
            description: d.description,
            iconUrl: d.iconUrl,
            downloads: d.downloads,
            loaders: d.loaders,
            gameVersions: d.allGameVersions.slice(0, 6),
            slug: d.slug,
            url: d.url,
            categories: d.categories,
          };
          if (!n.slug) n.slug = d.slug;
          if (!n.url) n.url = d.url;
        } else {
          n.error = "詳細を取得できませんでした（手動で追加可）";
        }
      })
    );

    /* depth=2 のとき、必須依存のさらに先も1階層だけ取る */
    if (depth >= 2) {
      const required = targets.filter((n) => n.kind === "required" && n.detail).slice(0, 4);
      await Promise.all(
        required.map(async (n) => {
          const child = await resolve(n.provider, String(n.slug ?? n.refId ?? n.name));
          if (!child) return;
          const seen = new Set<string>();
          n.children = [];
          for (const v of child.versions) {
            for (const d of v.dependencies) {
              if (d.slug && d.slug === child.slug) continue;
              const k = d.slug ?? d.name.toLowerCase();
              if (seen.has(k) || k === root.slug) continue;
              seen.add(k);
              n.children.push(toNode(d));
              if (n.children.length >= 6) break;
            }
            if (n.children.length >= 6) break;
          }
        })
      );
    }

    return NextResponse.json(
      {
        root: {
          provider: root.provider,
          id: root.id,
          slug: root.slug,
          title: root.title,
          iconUrl: root.iconUrl,
          loaders: root.allLoaders,
          gameVersions: root.allGameVersions.slice(0, 8),
          categories: root.categories,
        },
        deps: nodes,
        counts: {
          required: nodes.filter((n) => n.kind === "required").length,
          optional: nodes.filter((n) => n.kind === "optional").length,
          incompatible: nodes.filter((n) => n.kind === "incompatible").length,
        },
      },
      { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=1800" } }
    );
  } catch (err) {
    if (err instanceof ApiError) {
      const status = err.code === "missing_api_key" ? 503 : err.status >= 400 ? err.status : 502;
      return NextResponse.json(
        { error: err.message, code: err.code ?? "upstream_error", provider: err.provider },
        { status }
      );
    }
    console.error("[api/mc/deps] unexpected error:", err);
    return NextResponse.json(
      { error: "依存関係の取得中に予期しないエラーが発生しました。", code: "internal_error", provider },
      { status: 500 }
    );
  }
}
