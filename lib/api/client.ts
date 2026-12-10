"use client";

import type {
  ApiModDetail,
  ApiProvider,
  ApiSearchHit,
  ApiSearchResult,
} from "./types";
import type { ProviderChoice } from "./providers";

export type { ProviderChoice };

export type ProviderStatus = Record<
  ApiProvider,
  { configured: boolean; requiresKey: boolean }
>;

export class ClientApiError extends Error {
  status: number;
  code?: string;
  provider?: ApiProvider;

  constructor(message: string, status: number, code?: string, provider?: ApiProvider) {
    super(message);
    this.name = "ClientApiError";
    this.status = status;
    this.code = code;
    this.provider = provider;
  }
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const p = payload as { error?: string; code?: string; provider?: ApiProvider } | null;
    throw new ClientApiError(
      p?.error ?? `リクエストに失敗しました (HTTP ${res.status})`,
      res.status,
      p?.code,
      p?.provider
    );
  }
  return payload as T;
}

export async function fetchStatus(signal?: AbortSignal): Promise<ProviderStatus> {
  const data = await getJson<{ status: ProviderStatus }>("/api/mc/status", signal);
  return data.status;
}

/** 片方の配布元だけ失敗したときの情報（両方検索時のみ入る） */
export type ProviderWarning = { provider: ApiProvider; message: string; code?: string };

/** 検索結果 + 両方検索時の警告・要求した配布元の指定 */
export type SearchResponse = ApiSearchResult & {
  provider: ProviderChoice;
  warnings?: ProviderWarning[];
};

export async function searchMods(params: {
  q: string;
  provider: ProviderChoice;
  loader?: string;
  version?: string;
  sort?: string;
  offset?: number;
  limit?: number;
  signal?: AbortSignal;
}): Promise<SearchResponse> {
  const qs = new URLSearchParams({
    provider: params.provider,
    q: params.q ?? "",
    limit: String(params.limit ?? 20),
    offset: String(params.offset ?? 0),
  });
  if (params.loader && params.loader !== "any") qs.set("loader", params.loader);
  if (params.version && params.version !== "any") qs.set("version", params.version);
  if (params.sort) qs.set("sort", params.sort);
  return getJson<SearchResponse>(`/api/mc/search?${qs.toString()}`, params.signal);
}

export type Suggestion = {
  provider: ApiProvider;
  id: string;
  slug: string;
  title: string;
  iconUrl: string | null;
  downloads: number;
  loaders: string[];
};

/** 入力補完（provider=both なら両方から混ぜて返る） */
export async function fetchSuggest(params: {
  q: string;
  provider: ProviderChoice;
  signal?: AbortSignal;
}): Promise<Suggestion[]> {
  const qs = new URLSearchParams({ q: params.q, provider: params.provider });
  const data = await getJson<{ items: Suggestion[] }>(`/api/mc/suggest?${qs.toString()}`, params.signal);
  return data.items ?? [];
}

export async function fetchModDetail(
  provider: ApiProvider,
  id: string,
  signal?: AbortSignal
): Promise<ApiModDetail> {
  const qs = new URLSearchParams({ provider, id });
  return getJson<ApiModDetail>(`/api/mc/mod?${qs.toString()}`, signal);
}

/* ------------------------------------------------------------------ */
/* ランダム探索                                                        */
/* ------------------------------------------------------------------ */

export type RandomResult = {
  hits: ApiSearchHit[];
  category: string;
  provider: ProviderChoice;
  terms: string[];
  poolSize: number;
  exhausted: boolean;
  warnings?: ProviderWarning[];
};

export async function fetchRandomMods(params: {
  category: string;
  provider: ProviderChoice;
  loader?: string;
  version?: string;
  count?: number;
  exclude?: string[];
  signal?: AbortSignal;
}): Promise<RandomResult> {
  const qs = new URLSearchParams({
    provider: params.provider,
    category: params.category || "any",
    count: String(params.count ?? 12),
  });
  if (params.loader && params.loader !== "any") qs.set("loader", params.loader);
  if (params.version && params.version !== "any") qs.set("version", params.version);
  if (params.exclude && params.exclude.length > 0) {
    qs.set("exclude", params.exclude.slice(-40).join(","));
  }
  return getJson<RandomResult>(`/api/mc/random?${qs.toString()}`, params.signal);
}

/** パック生成で「実際に動くビルド」まで解決済みのヒット */
export type PackHit = ApiSearchHit & {
  /** Modrinth の version ID / CurseForge の file ID */
  versionId?: string;
  versionName?: string;
  fileName?: string | null;
  /** このMODを入れるために同梱した依存元（アドオンのベースMODなど） */
  requiredBy?: string[];
};

export type RandomPackResult = {
  /** 組み込みテーマID、またはマイテーマの名前 */
  theme: string;
  /** マイテーマで生成したときの情報 */
  customTheme?: { id: string; name: string; keywords: string[] };
  provider: ProviderChoice;
  loader: string;
  version: string;
  terms: string[];
  hits: PackHit[];
  /** ローダー/バージョン条件に合った件数 */
  fitCount: number;
  warnings?: ProviderWarning[];
  stats?: { candidates: number; resolved: number; withDeps: number };
};

/** テーマから MOD パックを丸ごと自動生成する */
export async function fetchRandomPack(params: {
  theme: string;
  /** マイテーマのときの検索語（theme が custom-* のとき必須） */
  themeKeywords?: string[];
  /** マイテーマの表示名 */
  themeName?: string;
  provider: ProviderChoice;
  loader?: string;
  version?: string;
  size?: number;
  /** all = アドオンも含む / standalone = 単体で動くMODだけ / addon = アドオンだけ */
  kind?: "all" | "standalone" | "addon";
  exclude?: string[];
  signal?: AbortSignal;
}): Promise<RandomPackResult> {
  const qs = new URLSearchParams({
    provider: params.provider,
    theme: params.theme,
    size: String(params.size ?? 12),
  });
  if (params.themeKeywords?.length) {
    qs.set("kw", params.themeKeywords.slice(0, 12).join(","));
    if (params.themeName) qs.set("themeName", params.themeName.slice(0, 40));
  }
  if (params.loader && params.loader !== "any") qs.set("loader", params.loader);
  if (params.version && params.version !== "any") qs.set("version", params.version);
  if (params.kind && params.kind !== "all") qs.set("kind", params.kind);
  if (params.exclude?.length) qs.set("exclude", params.exclude.slice(-60).join(","));
  return getJson<RandomPackResult>(`/api/mc/pack/random?${qs.toString()}`, params.signal);
}

/* ------------------------------------------------------------------ */
/* 説明文の翻訳（/api/mc/translate）                                   */
/* ------------------------------------------------------------------ */

export type TranslateResult = {
  text: string;
  from: string;
  to: string;
  engine: string;
  cached: boolean;
};

/** 翻訳APIの1回あたりの上限（ルート側と揃える） */
export const TRANSLATE_CHUNK = 1800;

/** 文章を文の切れ目で分割（上流の文字数上限に収める） */
export function splitForTranslation(text: string, limit = TRANSLATE_CHUNK): string[] {
  const clean = text.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length <= limit) return clean ? [clean] : [];
  const parts: string[] = [];
  let rest = clean;
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    /* 段落 → 文 → 単語 の順に切れ目のいい場所を探す */
    const cut =
      Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf(". "), window.lastIndexOf("\n")) + 1;
    const at = cut > limit * 0.4 ? cut : limit;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export async function fetchTranslation(
  params: { text: string; to: string; from?: string; signal?: AbortSignal }
): Promise<TranslateResult> {
  const qs = new URLSearchParams({ q: params.text, to: params.to });
  if (params.from) qs.set("from", params.from);
  return getJson<TranslateResult>(`/api/mc/translate?${qs.toString()}`, params.signal);
}

/** 長文を分割して順番に翻訳する（API に投げる数は最大 4 分割まで） */
export async function translateLongText(params: {
  text: string;
  to: string;
  from?: string;
  signal?: AbortSignal;
}): Promise<{ text: string; engine: string; truncated: boolean }> {
  const chunks = splitForTranslation(params.text).slice(0, 4);
  if (chunks.length === 0) return { text: "", engine: "none", truncated: false };
  let engine = "none";
  const out: string[] = [];
  for (const chunk of chunks) {
    const res = await fetchTranslation({ ...params, text: chunk });
    engine = res.engine;
    out.push(res.text.trim());
  }
  return {
    text: out.join("\n\n"),
    engine,
    truncated: splitForTranslation(params.text).length > chunks.length,
  };
}
