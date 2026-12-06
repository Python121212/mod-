import { cachedJson, getBase, markdownToText } from "./http";
import {
  uniqueSortedVersions,
  type ApiDependency,
  type ApiDependencyType,
  type ApiModDetail,
  type ApiSearchHit,
  type ApiSearchParams,
  type ApiSearchResult,
  type ApiVersion,
} from "./types";

const PROVIDER = "modrinth" as const;
const BASE = () => getBase("MODRINTH_API_BASE", "https://api.modrinth.com/v2");

/** Modrinth は User-Agent に連絡先を載せることが推奨されている */
function headers(): Record<string, string> {
  const ua =
    process.env.MODRINTH_USER_AGENT ||
    "mod-memo/1.0 (personal Minecraft mod notes; https://github.com/Python121212/mod-)";
  return { "User-Agent": ua };
}

/* ---------------------------------------------------------------- */
/* 生レスポンス型                                                    */
/* ---------------------------------------------------------------- */

type MrSearchResponse = {
  hits: {
    project_id: string;
    slug: string;
    title: string;
    description: string;
    categories: string[];
    client_side?: string;
    server_side?: string;
    project_type?: string;
    downloads: number;
    follows: number;
    icon_url?: string | null;
    date_modified: string;
    author?: string;
    versions?: string[];
    license?: string;
    gallery?: string[];
  }[];
  offset: number;
  limit: number;
  total_hits: number;
};

type MrProject = {
  id: string;
  slug: string;
  title: string;
  description: string;
  body?: string;
  categories: string[];
  project_type: string;
  downloads: number;
  followers: number;
  icon_url?: string | null;
  updated: string;
  published?: string;
  game_versions: string[];
  loaders: string[];
  license?: { id?: string; name?: string } | string | null;
  source_url?: string | null;
  issues_url?: string | null;
  wiki_url?: string | null;
  discord_url?: string | null;
  gallery?: { url: string; featured?: boolean }[];
  team?: string;
};

type MrVersion = {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  game_versions: string[];
  loaders: string[];
  date_published: string;
  downloads: number;
  version_type: string;
  files: { filename: string; url: string; primary?: boolean }[];
  dependencies: { project_id?: string | null; version_id?: string | null; dependency_type: string }[];
};

/** Modrinth のカテゴリ名からローダーを抽出 */
const LOADER_SET = new Set(["forge", "fabric", "neoforge", "quilt", "liteloader", "modloader", "rift"]);

function splitLoaders(categories: string[]): string[] {
  return categories.filter((c) => LOADER_SET.has(c.toLowerCase()));
}

function splitCategories(categories: string[]): string[] {
  return categories.filter((c) => !LOADER_SET.has(c.toLowerCase()));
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

/* ---------------------------------------------------------------- */
/* 検索                                                              */
/* ---------------------------------------------------------------- */

export async function searchModrinth(params: ApiSearchParams): Promise<ApiSearchResult> {
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const offset = Math.max(params.offset ?? 0, 0);

  const facets: string[][] = [["project_type:mod"]];
  if (params.loader && params.loader !== "any") facets.push([`categories:${params.loader}`]);
  if (params.version && params.version !== "any") facets.push([`versions:${params.version}`]);

  const query = new URLSearchParams({
    query: params.q ?? "",
    limit: String(limit),
    offset: String(offset),
    index:
      params.sort === "updated"
        ? "updated"
        : params.sort === "downloads"
          ? "downloads"
          : params.sort === "follows"
            ? "follows"
            : "relevance",
  });
  if (params.q?.trim()) query.set("facets", JSON.stringify(facets));

  const data = await cachedJson<MrSearchResponse>(
    `${BASE()}/search?${query.toString()}`,
    PROVIDER,
    { headers: headers(), revalidate: 300 }
  );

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
  const [project, versions] = await Promise.all([
    cachedJson<MrProject>(`${BASE()}/project/${encodeURIComponent(idOrSlug)}`, PROVIDER, {
      headers: headers(),
      revalidate: 600,
    }),
    cachedJson<MrVersion[]>(
      `${BASE()}/project/${encodeURIComponent(idOrSlug)}/version`,
      PROVIDER,
      { headers: headers(), revalidate: 600 }
    ).catch(() => []),
  ]);

  /* 依存の project_id を名前に解決（最大12件・失敗しても致命にしない） */
  const depIds = new Set<string>();
  versions.forEach((v) =>
    v.dependencies.forEach((d) => {
      if (d.project_id) depIds.add(d.project_id);
    })
  );
  const idList = [...depIds].slice(0, 12);
  const depNames = new Map<string, { title: string; slug: string }>();
  if (idList.length > 0) {
    try {
      const projects = await cachedJson<MrProject[]>(
        `${BASE()}/projects?ids=${encodeURIComponent(JSON.stringify(idList))}`,
        PROVIDER,
        { headers: headers(), revalidate: 1800 }
      );
      projects.forEach((p) => depNames.set(p.id, { title: p.title, slug: p.slug }));
    } catch {
      /* 名前解決失敗は無視 */
    }
  }

  const apiVersions: ApiVersion[] = versions.slice(0, 40).map((v) => ({
    id: v.id,
    name: v.name,
    versionNumber: v.version_number,
    gameVersions: uniqueSortedVersions(v.game_versions, 20),
    loaders: splitLoaders(v.loaders ?? []).length
      ? splitLoaders(v.loaders ?? [])
      : (v.loaders ?? []),
    downloads: v.downloads ?? 0,
    published: v.date_published,
    channel:
      v.version_type === "release"
        ? "release"
        : v.version_type === "beta"
          ? "beta"
          : v.version_type === "alpha"
            ? "alpha"
            : "unknown",
    fileName: v.files?.find((f) => f.primary)?.filename ?? v.files?.[0]?.filename ?? null,
    dependencies: v.dependencies.map((d): ApiDependency => {
      const dep = d.project_id ? depNames.get(d.project_id) : undefined;
      return {
        name: dep?.title ?? (d.project_id ? `project ${d.project_id.slice(0, 6)}…` : "不明な依存"),
        provider: "modrinth",
        id: d.project_id ?? undefined,
        slug: dep?.slug,
        url: dep?.slug ? `https://modrinth.com/mod/${dep.slug}` : undefined,
        type: normalizeType(d.dependency_type),
      };
    }),
  }));

  const allGameVersions = uniqueSortedVersions(
    versions.flatMap((v) => v.game_versions).concat(project.game_versions ?? []),
    40
  );
  const allLoaders = [...new Set(versions.flatMap((v) => splitLoaders(v.loaders ?? []))) ];

  const license =
    typeof project.license === "string"
      ? project.license
      : project.license?.name ?? project.license?.id ?? null;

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
    sourceUrl: project.source_url ?? null,
    issuesUrl: project.issues_url ?? null,
    wikiUrl: project.wiki_url ?? null,
    discordUrl: project.discord_url ?? null,
    gallery: (project.gallery ?? []).map((g) => g.url).slice(0, 8),
    versions: apiVersions,
    allGameVersions,
    allLoaders,
  };
}
