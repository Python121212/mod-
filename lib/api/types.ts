/** CurseForge / Modrinth を共通形式に正規化するための型 */

export type ApiProvider = "modrinth" | "curseforge";

export type ApiSearchHit = {
  provider: ApiProvider;
  /** プロバイダ固有ID（文字列化） */
  id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  iconUrl: string | null;
  downloads: number;
  followers: number;
  /** 表示用カテゴリ名 */
  categories: string[];
  /** 正規化ローダー (fabric/forge/neoforge/quilt/...) */
  loaders: string[];
  gameVersions: string[];
  updated: string;
  url: string;
  license: string | null;
};

export type ApiDependencyType =
  | "required"
  | "optional"
  | "incompatible"
  | "embedded"
  | "unknown";

export type ApiDependency = {
  name: string;
  provider?: ApiProvider;
  id?: string;
  slug?: string;
  url?: string;
  type: ApiDependencyType;
};

export type ApiVersion = {
  id: string;
  name: string;
  versionNumber: string;
  gameVersions: string[];
  loaders: string[];
  downloads: number;
  published: string;
  channel: "release" | "beta" | "alpha" | "unknown";
  fileName: string | null;
  dependencies: ApiDependency[];
};

/** MODが動く環境（Modrinth の client_side / server_side） */
export type ApiSideSupport = "required" | "optional" | "unsupported" | "unknown";

export type ApiModDetail = ApiSearchHit & {
  bodyText: string;
  /** クライアント側での要否（Modrinthのみ。CurseForgeは undefined） */
  clientSide?: ApiSideSupport;
  /** サーバー側での要否（Modrinthのみ。CurseForgeは undefined） */
  serverSide?: ApiSideSupport;
  sourceUrl: string | null;
  issuesUrl: string | null;
  wikiUrl: string | null;
  discordUrl: string | null;
  gallery: string[];
  versions: ApiVersion[];
  /** 最新版から算出した対応バージョン（新しい順） */
  allGameVersions: string[];
  allLoaders: string[];
};

export type ApiSearchResult = {
  hits: ApiSearchHit[];
  total: number;
  offset: number;
  limit: number;
  provider: ApiProvider;
};

export type ApiSearchParams = {
  q: string;
  provider: ApiProvider;
  loader?: string;
  version?: string;
  /** Modrinth のカテゴリ名（magic / mobs / technology など）。facet として使う */
  category?: string;
  sort?: "relevance" | "downloads" | "updated" | "follows";
  offset?: number;
  limit?: number;
};

/** MCバージョン文字列を新しい順に並べる */
export function compareMcVersions(a: string, b: string): number {
  const pa = a.split(/[.\-+]/).map((x) => parseInt(x, 10));
  const pb = b.split(/[.\-+]/).map((x) => parseInt(x, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = Number.isFinite(pa[i]) ? pa[i] : -1;
    const nb = Number.isFinite(pb[i]) ? pb[i] : -1;
    if (na !== nb) return nb - na;
  }
  return b.localeCompare(a);
}

export function uniqueSortedVersions(list: string[], limit = 40): string[] {
  return [...new Set(list.filter((v) => /^\d/.test(v)))].sort(compareMcVersions).slice(0, limit);
}

export function formatDownloads(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}
