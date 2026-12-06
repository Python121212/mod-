import { ModerinthApiError, ModrinthV2Client } from "@xmcl/modrinth";
import { ApiError, getBase, markdownToText } from "./http";
import {
  uniqueSortedVersions,
  type ApiDependency,
  type ApiDependencyType,
  type ApiModDetail,
  type ApiSearchHit,
  type ApiSearchParams,
  type ApiSearchResult,
  type ApiSideSupport,
  type ApiVersion,
} from "./types";

/**
 * Modrinth 公式APIを @xmcl/modrinth の ModrinthV2Client 経由で利用する。
 * - レスポンス整形（ローダー/カテゴリ分離、バージョン並び替え）はこの層で行う
 * - User-Agent には連絡先入りを設定（Modrinth の推奨事項）
 */
const PROVIDER = "modrinth" as const;

/**
 * SDK は baseUrl の後ろに `/v2/...` を自動付与する。
 * そのため baseUrl には `/v2` を含めない（既定: https://api.modrinth.com）。
 * MODRINTH_API_BASE に `/v2` が含まれていても安全に剥がす。
 */
function apiBase(): string {
  const raw = getBase("MODRINTH_API_BASE", "https://api.modrinth.com");
  return raw.replace(/\/v2\/?$/, "").replace(/\/+$/, "");
}

let cached: ModrinthV2Client | null = null;

function client(): ModrinthV2Client {
  if (cached) return cached;
  cached = new ModrinthV2Client({
    baseUrl: apiBase(),
    headers: {
      "User-Agent":
        process.env.MODRINTH_USER_AGENT ||
        "mod-memo/1.0 (personal Minecraft mod notes; https://github.com/Python121212/mod-)",
    },
  });
  return cached;
}

/** Modrinth のローダー名（categories / loaders に入ってくる） */
const LOADER_SET = new Set([
  "forge",
  "fabric",
  "neoforge",
  "quilt",
  "liteloader",
  "modloader",
  "rift",
]);

function splitLoaders(list: string[]): string[] {
  return list.filter((c) => LOADER_SET.has(c.toLowerCase()));
}

function splitCategories(list: string[]): string[] {
  return list.filter((c) => !LOADER_SET.has(c.toLowerCase()));
}

function normalizeType(t: string): ApiDependencyType {
  switch (t) {
    case "required":
      return "required";
    case "optional":
      return "optional";
    case "incompatible":
      return "incompatible";
    case "embedded":
      return "embedded";
    default:
      return "unknown";
  }
}

function sortChannel(t: string): ApiVersion["channel"] {
  return t === "release" || t === "beta" || t === "alpha" ? t : "unknown";
}

/** Modrinth の client_side / server_side を正規化 */
function normalizeSide(v: string | null | undefined): ApiSideSupport | undefined {
  if (v === "required" || v === "optional" || v === "unsupported" || v === "unknown") return v;
  return undefined;
}

/** SDK のエラーを日本語の ApiError に変換 */
function mapError(err: unknown): never {
  if (err instanceof ApiError) throw err;
  if (err instanceof ModerinthApiError) {
    const status = err.status;
    throw new ApiError(
      status === 404
        ? "Modrinth で該当するMODが見つかりませんでした。"
        : status === 429
          ? "Modrinth のレート制限に達しました。しばらく待ってから再試行してください。"
          : `Modrinth API エラー (HTTP ${status})`,
      status,
      PROVIDER,
      status === 404 ? "not_found" : status === 429 ? "rate_limited" : "upstream_error"
    );
  }
  throw err;
}

/* ---------------------------------------------------------------- */
/* 検索                                                              */
/* ---------------------------------------------------------------- */

export async function searchModrinth(params: ApiSearchParams): Promise<ApiSearchResult> {
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const offset = Math.max(params.offset ?? 0, 0);

  const facets: string[][] = [["project_type:mod"]];
  if (params.loader && params.loader !== "any") facets.push([`categories:${params.loader}`]);
  if (params.version && params.version !== "any") facets.push([`versions:${params.version}`]);
  /* カテゴリは「または」で広げる（magic と magical など複数指定できる） */
  if (params.category && params.category !== "any") {
    facets.push(params.category.split(",").map((c) => `categories:${c.trim()}`));
  }

  const index =
    params.sort === "updated"
      ? "updated"
      : params.sort === "downloads"
        ? "downloads"
        : params.sort === "follows"
          ? "follows"
          : "relevance";

  let data;
  try {
    data = await client().searchProjects({
      query: params.q?.trim() || undefined,
      facets: params.q?.trim() ? JSON.stringify(facets) : undefined,
      limit,
      offset,
      index,
    });
  } catch (err) {
    return mapError(err);
  }

  const hits: ApiSearchHit[] = data.hits.map((h) => ({
    provider: PROVIDER,
    id: h.project_id,
    slug: h.slug,
    title: h.title,
    description: h.description,
    author: h.author ?? "—",
    iconUrl: h.icon_url ?? null,
    downloads: h.downloads ?? 0,
    followers: h.follows ?? 0,
    categories: splitCategories(h.categories ?? []),
    loaders: splitLoaders(h.categories ?? []),
    gameVersions: uniqueSortedVersions(h.versions ?? [], 20),
    updated: h.date_modified,
    url: `https://modrinth.com/mod/${h.slug}`,
    license: h.license ?? null,
  }));

  return {
    hits,
    total: data.total_hits ?? hits.length,
    offset: data.offset ?? offset,
    limit: data.limit ?? limit,
    provider: PROVIDER,
  };
}

/* ---------------------------------------------------------------- */
/* 詳細                                                              */
/* ---------------------------------------------------------------- */

export async function getModrinthProject(idOrSlug: string): Promise<ApiModDetail> {
  const c = client();

  let project: Awaited<ReturnType<ModrinthV2Client["getProject"]>>;
  let versions: Awaited<ReturnType<ModrinthV2Client["getProjectVersions"]>>;
  try {
    [project, versions] = await Promise.all([
      c.getProject(encodeURIComponent(idOrSlug)),
      c.getProjectVersions(encodeURIComponent(idOrSlug)).catch(() => []),
    ]);
  } catch (err) {
    return mapError(err);
  }

  /* 依存の project_id を名前に解決（最大12件・失敗しても致命にしない） */
  const depIds = new Set<string>();
  versions.forEach((v) =>
    (v.dependencies ?? []).forEach((d) => {
      if (d.project_id) depIds.add(d.project_id);
    })
  );
  const idList = [...depIds].slice(0, 12);
  const depNames = new Map<string, { title: string; slug: string }>();
  if (idList.length > 0) {
    try {
      const projects = await c.getProjects(idList);
      projects.forEach((p) => depNames.set(p.id, { title: p.title, slug: p.slug }));
    } catch {
      /* 名前解決失敗は無視 */
    }
  }

  const apiVersions: ApiVersion[] = versions.slice(0, 40).map((v) => ({
    id: v.id,
    name: v.name,
    versionNumber: v.version_number,
    gameVersions: uniqueSortedVersions(v.game_versions ?? [], 20),
    loaders: splitLoaders(v.loaders ?? []).length ? splitLoaders(v.loaders ?? []) : (v.loaders ?? []),
    downloads: v.downloads ?? 0,
    published: v.date_published,
    channel: sortChannel(v.version_type),
    fileName: v.files?.find((f) => f.primary)?.filename ?? v.files?.[0]?.filename ?? null,
    dependencies: (v.dependencies ?? []).map((d): ApiDependency => {
      const dep = d.project_id ? depNames.get(d.project_id) : undefined;
      return {
        name: dep?.title ?? (d.project_id ? `project ${d.project_id.slice(0, 6)}…` : "不明な依存"),
        provider: PROVIDER,
        id: d.project_id ?? undefined,
        slug: dep?.slug,
        url: dep?.slug ? `https://modrinth.com/mod/${dep.slug}` : undefined,
        type: normalizeType(d.dependency_type),
      };
    }),
  }));

  const allGameVersions = uniqueSortedVersions(
    versions.flatMap((v) => v.game_versions ?? []).concat(project.game_versions ?? []),
    40
  );
  const allLoaders = [...new Set(versions.flatMap((v) => splitLoaders(v.loaders ?? [])))];

  const license =
    typeof project.license === "string"
      ? project.license
      : (project.license as { name?: string; id?: string } | null)?.name ??
        (project.license as { id?: string } | null)?.id ??
        null;

  return {
    provider: PROVIDER,
    id: project.id,
    slug: project.slug,
    title: project.title,
    description: project.description,
    author: "—",
    iconUrl: project.icon_url ?? null,
    downloads: project.downloads ?? 0,
    followers: project.followers ?? 0,
    categories: splitCategories(project.categories ?? []),
    loaders: allLoaders.length ? allLoaders : splitLoaders(project.loaders ?? []),
    gameVersions: allGameVersions,
    updated: project.updated,
    url: `https://modrinth.com/mod/${project.slug}`,
    license,
    bodyText: markdownToText(project.body ?? ""),
    clientSide: normalizeSide(project.client_side),
    serverSide: normalizeSide(project.server_side),
    sourceUrl: project.source_url ?? null,
    issuesUrl: project.issues_url ?? null,
    wikiUrl: project.wiki_url ?? null,
    discordUrl: project.discord_url ?? null,
    gallery: (project.gallery ?? [])
      .map((g) => (typeof g === "string" ? g : (g as { url: string }).url))
      .filter((u): u is string => typeof u === "string")
      .slice(0, 8),
    versions: apiVersions,
    allGameVersions,
    allLoaders,
  };
}
