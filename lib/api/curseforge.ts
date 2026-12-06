import {
  CurseforgeApiError,
  CurseforgeV1Client,
  type File as CfFile,
  type Mod as CfMod,
  type ModCategory as CfCategory,
} from "@xmcl/curseforge";
import { ApiError, getBase, htmlToText } from "./http";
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

/**
 * CurseForge 公式APIを @xmcl/curseforge の CurseforgeV1Client 経由で利用する。
 * APIキーはサーバーの環境変数からのみ読み込み、クライアントへは決して渡さない。
 */
const PROVIDER = "curseforge" as const;

/**
 * SDK の const enum は isolatedModules 下で参照できないため、
 * 公式ドキュメントの数値をそのまま定数化して使う。
 */
const FileModLoaderType = {
  Any: 0,
  Forge: 1,
  Cauldron: 2,
  LiteLoader: 3,
  Fabric: 4,
  Quilt: 5,
  NeoForge: 6,
} as const;

const FileRelationType = {
  EmbeddedLibrary: 1,
  OptionalDependency: 2,
  RequiredDependency: 3,
  Incompatible: 4,
  Tool: 5,
  Include: 6,
} as const;

const ModsSearchSortField = {
  Featured: 1,
  Popularity: 2,
  LastUpdated: 3,
  Name: 4,
  Author: 5,
  TotalDownloads: 6,
  Category: 7,
  GameVersion: 8,
} as const;

/** Minecraft = 432 / MOD セクション = 6 */
const GAME_ID = 432;
const CLASS_MODS = 6;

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

let cachedClient: CurseforgeV1Client | null = null;

function client(): CurseforgeV1Client {
  if (cachedClient) return cachedClient;
  cachedClient = new CurseforgeV1Client(apiKey(), {
    baseUrl: getBase("CURSEFORGE_API_BASE", "https://api.curseforge.com"),
    headers: { "User-Agent": "mod-memo/1.0" },
  });
  return cachedClient;
}

/* ---------------------------------------------------------------- */
/* 正規化ヘルパ                                                        */
/* ---------------------------------------------------------------- */

const LOADER_TO_CF: Record<string, number> = {
  forge: FileModLoaderType.Forge,
  fabric: FileModLoaderType.Fabric,
  quilt: FileModLoaderType.Quilt,
  neoforge: FileModLoaderType.NeoForge,
};

const CF_TO_LOADER: Record<number, string> = {
  1: "forge", // Forge
  2: "forge", // Cauldron
  3: "forge", // LiteLoader
  4: "fabric",
  5: "quilt",
  6: "neoforge",
};

/** gameVersions に文字列で入ってくるローダー名（"Forge" / "NeoForge" など） */
const CF_LOADER_NAME_TO_ID: Record<string, number> = {
  forge: FileModLoaderType.Forge,
  fabric: FileModLoaderType.Fabric,
  quilt: FileModLoaderType.Quilt,
  neoforge: FileModLoaderType.NeoForge,
  cauldron: FileModLoaderType.Cauldron,
  liteloader: FileModLoaderType.LiteLoader,
};

function loaderIdFromToken(token: string): number | null {
  const byName = CF_LOADER_NAME_TO_ID[token.toLowerCase()];
  if (byName !== undefined) return byName;
  const n = Number(token);
  return Number.isFinite(n) && CF_TO_LOADER[n] ? n : null;
}

const RELEASE_TYPE: Record<number, ApiVersion["channel"]> = {
  1: "release",
  2: "beta",
  3: "alpha",
};

function normalizeType(t: number): ApiDependencyType {
  switch (t) {
    case FileRelationType.RequiredDependency:
      return "required";
    case FileRelationType.OptionalDependency:
      return "optional";
    case FileRelationType.Incompatible:
      return "incompatible";
    case FileRelationType.EmbeddedLibrary:
      return "embedded";
    case FileRelationType.Tool:
      return "optional";
    case FileRelationType.Include:
      return "embedded";
    default:
      return "unknown";
  }
}

function toLoaderNames(mod: CfMod): string[] {
  const set = new Set<string>();
  for (const idx of mod.latestFilesIndexes ?? []) {
    const name = CF_TO_LOADER[idx.modLoader];
    if (name) set.add(name);
  }
  return [...set];
}

function toGameVersions(mod: CfMod): string[] {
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
    categories: (mod.categories ?? []).map((c: CfCategory) => c.name),
    loaders: toLoaderNames(mod),
    gameVersions: toGameVersions(mod),
    updated: mod.dateModified,
    url: `https://www.curseforge.com/minecraft/mc-mods/${mod.slug}`,
    license: null,
  };
}

/** SDK のエラーを日本語の ApiError に変換 */
function mapError(err: unknown): never {
  if (err instanceof ApiError) throw err;
  if (err instanceof CurseforgeApiError) {
    const status = err.status;
    throw new ApiError(
      status === 403
        ? "CurseForge がキーを拒否しました（403）。よくある原因: ①キーがまだ CurseForge の承認待ち ②Personal Access Token(cfc_pat_...) を使っている（API不可）③キーが失効/無効。console.curseforge.com の API Keys で「承認済みの Core API キー」を確認してください。"
        : status === 404
          ? "CurseForge で該当するMODが見つかりませんでした。"
          : status === 429
            ? "CurseForge のレート制限に達しました。しばらく待ってから再試行してください。"
            : `CurseForge API エラー (HTTP ${status})`,
      status === 403 ? 403 : status,
      PROVIDER,
      status === 404 ? "not_found" : status === 403 ? "bad_api_key" : "upstream_error"
    );
  }
  throw err;
}

/* ---------------------------------------------------------------- */
/* 検索                                                              */
/* ---------------------------------------------------------------- */

export async function searchCurseforge(params: ApiSearchParams): Promise<ApiSearchResult> {
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const offset = Math.max(params.offset ?? 0, 0);

  try {
    const res = await client().searchMods({
      gameId: GAME_ID,
      classId: CLASS_MODS,
      searchFilter: params.q?.trim() || undefined,
      pageSize: limit,
      index: offset,
      sortField:
        params.sort === "downloads"
          ? ModsSearchSortField.TotalDownloads
          : params.sort === "updated"
            ? ModsSearchSortField.LastUpdated
            : ModsSearchSortField.Popularity,
      sortOrder: "desc",
      modLoaderType:
        params.loader && params.loader !== "any" ? LOADER_TO_CF[params.loader] : undefined,
      gameVersion: params.version && params.version !== "any" ? params.version : undefined,
    });

    const hits = (res.data ?? []).map(toHit);
    return {
      hits,
      total: res.pagination?.totalCount ?? hits.length,
      offset: res.pagination?.index ?? offset,
      limit: res.pagination?.pageSize ?? limit,
      provider: PROVIDER,
    };
  } catch (err) {
    return mapError(err);
  }
}

/* ---------------------------------------------------------------- */
/* 詳細                                                              */
/* ---------------------------------------------------------------- */

export async function getCurseforgeMod(idOrSlug: string): Promise<ApiModDetail> {
  try {
    const c = client();
    let mod: CfMod;

    if (/^\d+$/.test(idOrSlug)) {
      mod = await c.getMod(Number(idOrSlug));
    } else {
      /* slug → 検索で一意に解決 */
      const res = await c.searchMods({
        gameId: GAME_ID,
        classId: CLASS_MODS,
        slug: idOrSlug,
        pageSize: 1,
      });
      const found = res.data?.[0];
      if (!found) {
        throw new ApiError(
          `CurseForge で "${idOrSlug}" が見つかりませんでした`,
          404,
          PROVIDER,
          "not_found"
        );
      }
      mod = found;
    }

    /* ファイル一覧・説明文を並行取得（失敗しても詳細自体は返す） */
    const [files, description] = await Promise.all([
      c
        .getModFiles({ modId: mod.id, pageSize: 40 })
        .then((r) => r.data ?? [])
        .catch(() => [] as CfFile[]),
      c.getModDescription(mod.id).catch(() => ""),
    ]);

    /* 依存MOD名の解決（最大12件） */
    const depIds = new Set<number>();
    files.forEach((f) => (f.dependencies ?? []).forEach((d) => depIds.add(d.modId)));
    const idList = [...depIds].filter((id) => id > 0).slice(0, 12);
    const depNames = new Map<number, { name: string; slug: string }>();
    if (idList.length > 0) {
      try {
        const deps = await c.getMods(idList);
        deps.forEach((m) => depNames.set(m.id, { name: m.name, slug: m.slug }));
      } catch {
        /* 解決失敗は無視 */
      }
    }

    const versions: ApiVersion[] = files.map((f) => {
      const loaderIds = (f.gameVersions ?? [])
        .map((v) => loaderIdFromToken(v))
        .filter((v): v is number => v !== null);
      const loaders = [...new Set(loaderIds.map((id) => CF_TO_LOADER[id]))];
      const gameVersions = (f.gameVersions ?? []).filter(
        (v) => loaderIdFromToken(v) === null
      );

      const deps: ApiDependency[] = (f.dependencies ?? [])
        .filter((d) => d.modId > 0)
        .map((d) => {
          const known = depNames.get(d.modId);
          return {
            name: known?.name ?? `mod ${d.modId}`,
            provider: PROVIDER,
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
      files.flatMap((f) => (f.gameVersions ?? []).filter((v) => loaderIdFromToken(v) === null)),
      40
    );
    const allLoaders = [
      ...new Set(
        files.flatMap((f) =>
          (f.gameVersions ?? [])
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
      categories: (mod.categories ?? []).map((c: CfCategory) => c.name),
      loaders: allLoaders.length ? allLoaders : toLoaderNames(mod),
      gameVersions: allGameVersions,
      updated: mod.dateModified,
      url: `https://www.curseforge.com/minecraft/mc-mods/${mod.slug}`,
      license: null,
      bodyText: htmlToText(description ?? ""),
      sourceUrl: mod.links?.sourceUrl ?? null,
      issuesUrl: mod.links?.issuesUrl ?? null,
      wikiUrl: mod.links?.wikiUrl ?? null,
      discordUrl: null,
      gallery: (mod.screenshots ?? []).map((s) => s.url).slice(0, 8),
      versions,
      allGameVersions,
      allLoaders,
    };
  } catch (err) {
    return mapError(err);
  }
}

/**
 * 疎通確認: CurseForge がこのキーを受け付けるかを 1 リクエストで判定する。
 * 例外は投げず、結果だけ返す（/api/mc/status 用）。キーの値は返さない。
 */
export async function probeCurseforgeKey(): Promise<
  | { ok: true; categories: number; search: { ok: true; total: number; first: string | null } | { ok: false; status: number | string; message: string } }
  | { ok: false; status: number | null; reason: string }
> {
  if (!hasCurseforgeKey()) {
    return { ok: false, status: null, reason: "missing_api_key" };
  }
  try {
    const cats = await client().getCategories();
    /* 検索の実挙動も確認（キー検証だけでなく検索の可否まで） */
    let search:
      | { ok: true; total: number; first: string | null }
      | { ok: false; status: number | string; message: string } = {
      ok: false,
      status: "unknown",
      message: "not run",
    };
    try {
      const r = await client().searchMods({
        gameId: GAME_ID,
        classId: CLASS_MODS,
        searchFilter: "jei",
        pageSize: 3,
        index: 0,
        sortField: ModsSearchSortField.Popularity,
        sortOrder: "desc",
      });
      search = {
        ok: true,
        total: r.pagination?.totalCount ?? 0,
        first: r.data?.[0]?.name ?? null,
      };
    } catch (e) {
      const anyErr = e as { status?: unknown; message?: unknown; url?: unknown };
      search = {
        ok: false,
        status: typeof anyErr?.status === "number" ? anyErr.status : String(anyErr?.status ?? "none"),
        message: String(anyErr?.message ?? e).slice(0, 300),
      };
    }
    return { ok: true, categories: Array.isArray(cats) ? cats.length : -1, search };
  } catch (err) {
    const status =
      typeof (err as { status?: unknown })?.status === "number"
        ? ((err as { status: number }).status)
        : null;
    const reason =
      status === 403
        ? "forbidden_key_rejected" // 承認待ち / 無効 / PAT
        : status === 401
          ? "unauthorized_key_rejected"
          : status === 429
            ? "rate_limited"
            : status === null
              ? "network_error"
              : `upstream_${status}`;
    return { ok: false, status, reason };
  }
}
