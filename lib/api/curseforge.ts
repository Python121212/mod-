import { ApiError, cachedJson, getBase, htmlToText } from "./http";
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

const PROVIDER = "curseforge" as const;
const BASE = () => getBase("CURSEFORGE_API_BASE", "https://api.curseforge.com/v1");

/** Minecraft のゲームID / MOD のクラスID */
const GAME_ID = 432;
const CLASS_MODS = 6;

/** CurseForge の modLoaderType */
const LOADER_TO_CF: Record<string, number> = {
  forge: 1,
  fabric: 4,
  quilt: 5,
  neoforge: 6,
};
/** gameVersions に入ってくるローダー名（"Forge" / "NeoForge" など） */
const CF_LOADER_NAME_TO_ID: Record<string, number> = {
  forge: 1,
  fabric: 4,
  quilt: 5,
  neoforge: 6,
  cauldron: 2,
  liteloader: 3,
};

function loaderIdFromToken(token: string): number | null {
  const byName = CF_LOADER_NAME_TO_ID[token.toLowerCase()];
  if (byName) return byName;
  const n = Number(token);
  return Number.isFinite(n) && CF_TO_LOADER[n] ? n : null;
}

const CF_TO_LOADER: Record<number, string> = {
  1: "forge",
  2: "forge",
  3: "forge",
  4: "fabric",
  5: "quilt",
  6: "neoforge",
};

export function hasCurseforgeKey(): boolean {
  return !!process.env.CURSEFORGE_API_KEY?.trim();
}

function apiKey(): string {
  const key = process.env.CURSEFORGE_API_KEY?.trim();
  if (!key) {
    throw new ApiError(
      "CurseForge APIキーが未設定です。Vercel の環境変数 CURSEFORGE_API_KEY を設定してください。CurseForge での検索・詳細取得にはキーが必要です（Modrinth はキー不要で利用できます）。",
      503,
      PROVIDER,
      "missing_api_key"
    );
  }
  return key;
}

function headers(): Record<string, string> {
  return { "x-api-key": apiKey(), "User-Agent": "mod-memo/1.0" };
}

/* ---------------------------------------------------------------- */
/* 生レスポンス型                                                    */
/* ---------------------------------------------------------------- */

type CfFileIndex = {
  gameVersion: string;
  fileId: number;
  filename: string;
  releaseType: number;
  gameVersionTypeId?: number | null;
  modLoader: number;
};

type CfMod = {
  id: number;
  gameId: number;
  name: string;
  slug: string;
  links?: { websiteUrl?: string; sourceUrl?: string; issuesUrl?: string; wikiUrl?: string };
  summary: string;
  status: number;
  downloadCount: number;
  isFeatured: boolean;
  categories?: { id: number; name: string; slug: string }[];
  authors?: { id: number; name: string; url: string }[];
  logo?: { thumbnailUrl?: string; url?: string } | null;
  screenshots?: { url: string; title?: string }[];
  latestFilesIndexes?: CfFileIndex[];
  dateModified: string;
  dateCreated: string;
  dateReleased: string;
  allowModDistribution?: boolean | null;
};

type CfSearchResponse = {
  data: CfMod[];
  pagination: { index: number; pageSize: number; resultCount: number; totalCount: number };
};

type CfFileDependency = { modId: number; relationType: number };

type CfFile = {
  id: number;
  modId: number;
  displayName: string;
  fileName: string;
  releaseType: number;
  fileDate: string;
  fileLength: number;
  downloadCount: number;
  gameVersions: string[];
  dependencies?: CfFileDependency[];
  alternateFileId?: number;
};

type CfFilesResponse = { data: CfFile[] };
type CfModResponse = { data: CfMod };
type CfDescriptionResponse = { data: string };

/* ---------------------------------------------------------------- */

const RELEASE_TYPE: Record<number, ApiVersion["channel"]> = {
  1: "release",
  2: "beta",
  3: "alpha",
};

function cfLoaderNames(mod: CfMod): string[] {
  const set = new Set<string>();
  for (const idx of mod.latestFilesIndexes ?? []) {
    const name = CF_TO_LOADER[idx.modLoader];
    if (name) set.add(name);
  }
  return [...set];
}

function cfGameVersions(mod: CfMod): string[] {
  return uniqueSortedVersions(
    (mod.latestFilesIndexes ?? []).map((i) => i.gameVersion).filter(Boolean),
    20
  );
}

function toHit(mod: CfMod): ApiSearchHit {
  return {
    provider: PROVIDER,
    id: String(mod.id),
    slug: mod.slug,
    title: mod.name,
    description: mod.summary,
    author: mod.authors?.[0]?.name ?? "—",
    iconUrl: mod.logo?.thumbnailUrl ?? mod.logo?.url ?? null,
    downloads: mod.downloadCount ?? 0,
    followers: 0,
    categories: (mod.categories ?? []).map((c) => c.name),
    loaders: cfLoaderNames(mod),
    gameVersions: cfGameVersions(mod),
    updated: mod.dateModified,
    url: `https://www.curseforge.com/minecraft/mc-mods/${mod.slug}`,
    license: null,
  };
}

function normalizeType(t: number): ApiDependencyType {
  switch (t) {
    case 1:
      return "embedded";
    case 2:
      return "optional";
    case 3:
      return "required";
    case 4:
      return "incompatible";
    case 5:
      return "embedded";
    default:
      return "unknown";
  }
}

/* ---------------------------------------------------------------- */
/* 検索                                                              */
/* ---------------------------------------------------------------- */

export async function searchCurseforge(params: ApiSearchParams): Promise<ApiSearchResult> {
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const offset = Math.max(params.offset ?? 0, 0);

  const qs = new URLSearchParams({
    gameId: String(GAME_ID),
    classId: String(CLASS_MODS),
    pageSize: String(limit),
    index: String(offset),
    sortField: params.sort === "downloads" ? "6" : params.sort === "updated" ? "3" : params.q ? "2" : "2",
    sortOrder: "desc",
  });
  if (params.q?.trim()) qs.set("searchFilter", params.q.trim());
  if (params.loader && params.loader !== "any" && LOADER_TO_CF[params.loader]) {
    qs.set("modLoaderType", String(LOADER_TO_CF[params.loader]));
  }
  if (params.version && params.version !== "any") qs.set("gameVersion", params.version);

  const data = await cachedJson<CfSearchResponse>(
    `${BASE()}/mods/search?${qs.toString()}`,
    PROVIDER,
    { headers: headers(), revalidate: 300 }
  );

  const hits = (data.data ?? []).map(toHit);
  return {
    hits,
    total: data.pagination?.totalCount ?? hits.length,
    offset: data.pagination?.index ?? offset,
    limit: data.pagination?.pageSize ?? limit,
    provider: PROVIDER,
  };
}

/* ---------------------------------------------------------------- */
/* 詳細                                                              */
/* ---------------------------------------------------------------- */

export async function getCurseforgeMod(idOrSlug: string): Promise<ApiModDetail> {
  let mod: CfMod;

  if (/^\d+$/.test(idOrSlug)) {
    const res = await cachedJson<CfModResponse>(`${BASE()}/mods/${idOrSlug}`, PROVIDER, {
      headers: headers(),
      revalidate: 600,
    });
    mod = res.data;
  } else {
    /* slug → search で解決 */
    const qs = new URLSearchParams({
      gameId: String(GAME_ID),
      classId: String(CLASS_MODS),
      slug: idOrSlug,
      pageSize: "1",
    });
    const res = await cachedJson<CfSearchResponse>(
      `${BASE()}/mods/search?${qs.toString()}`,
      PROVIDER,
      { headers: headers(), revalidate: 600 }
    );
    const found = res.data?.[0];
    if (!found) {
      throw new ApiError(`CurseForge で "${idOrSlug}" が見つかりませんでした`, 404, PROVIDER, "not_found");
    }
    mod = found;
  }

  /* ファイル一覧と説明文を並行取得（失敗しても詳細自体は返す） */
  const [filesRes, descRes] = await Promise.all([
    cachedJson<CfFilesResponse>(`${BASE()}/mods/${mod.id}/files?pageSize=40`, PROVIDER, {
      headers: headers(),
      revalidate: 600,
    }).catch(() => ({ data: [] as CfFile[] })),
    cachedJson<CfDescriptionResponse>(`${BASE()}/mods/${mod.id}/description`, PROVIDER, {
      headers: headers(),
      revalidate: 1800,
    }).catch(() => ({ data: "" })),
  ]);

  const files = (filesRes.data ?? []).slice(0, 40);

  /* 依存MOD名の解決（最大12件） */
  const depIds = new Set<number>();
  files.forEach((f) => f.dependencies?.forEach((d) => depIds.add(d.modId)));
  const idList = [...depIds].slice(0, 12);
  const depNames = new Map<number, { name: string; slug: string }>();
  if (idList.length > 0) {
    try {
      const res = await cachedJson<{ data: CfMod[] }>(
        `${BASE()}/mods?${idList.map((id) => `modIds=${id}`).join("&")}`,
        PROVIDER,
        { headers: headers(), revalidate: 1800 }
      );
      (res.data ?? []).forEach((m) => depNames.set(m.id, { name: m.name, slug: m.slug }));
    } catch {
      /* 解決失敗は無視 */
    }
  }

  const versions: ApiVersion[] = files.map((f) => {
    const loaderIds = f.gameVersions
      .map((v) => loaderIdFromToken(v))
      .filter((v): v is number => v !== null);
    const loaders = [...new Set(loaderIds.map((id) => CF_TO_LOADER[id]))];
    const gameVersions = f.gameVersions.filter((v) => loaderIdFromToken(v) === null);
    const deps: ApiDependency[] = (f.dependencies ?? [])
      .filter((d) => d.modId > 0)
      .map((d) => {
        const known = depNames.get(d.modId);
        return {
          name: known?.name ?? `mod ${d.modId}`,
          provider: "curseforge" as const,
          id: String(d.modId),
          slug: known?.slug,
          url: known?.slug
            ? `https://www.curseforge.com/minecraft/mc-mods/${known.slug}`
            : `https://www.curseforge.com/minecraft/mc-mods/${d.modId}`,
          type: normalizeType(d.relationType),
        };
      });
    return {
      id: String(f.id),
      name: f.displayName,
      versionNumber: f.fileName.replace(/\.jar$/i, ""),
      gameVersions: uniqueSortedVersions(gameVersions, 20),
      loaders,
      downloads: f.downloadCount ?? 0,
      published: f.fileDate,
      channel: RELEASE_TYPE[f.releaseType] ?? "unknown",
      fileName: f.fileName ?? null,
      dependencies: deps,
    };
  });

  const allGameVersions = uniqueSortedVersions(
    files.flatMap((f) => f.gameVersions.filter((v) => loaderIdFromToken(v) === null)),
    40
  );
  const allLoaders = [
    ...new Set(
      files.flatMap((f) =>
        f.gameVersions
          .map((v) => loaderIdFromToken(v))
          .filter((v): v is number => v !== null)
          .map((id) => CF_TO_LOADER[id])
      )
    ),
  ];

  return {
    provider: PROVIDER,
    id: String(mod.id),
    slug: mod.slug,
    title: mod.name,
    description: mod.summary,
    author: mod.authors?.[0]?.name ?? "—",
    iconUrl: mod.logo?.thumbnailUrl ?? mod.logo?.url ?? null,
    downloads: mod.downloadCount ?? 0,
    followers: 0,
    categories: (mod.categories ?? []).map((c) => c.name),
    loaders: allLoaders.length ? allLoaders : cfLoaderNames(mod),
    gameVersions: allGameVersions,
    updated: mod.dateModified,
    url: `https://www.curseforge.com/minecraft/mc-mods/${mod.slug}`,
    license: null,
    bodyText: htmlToText(descRes.data ?? ""),
    sourceUrl: mod.links?.sourceUrl ?? null,
    issuesUrl: mod.links?.issuesUrl ?? null,
    wikiUrl: mod.links?.wikiUrl ?? null,
    discordUrl: null,
    gallery: (mod.screenshots ?? []).map((s) => s.url).slice(0, 8),
    versions,
    allGameVersions,
    allLoaders,
  };
}
