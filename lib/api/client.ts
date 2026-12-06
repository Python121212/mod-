"use client";

import type {
  ApiModDetail,
  ApiProvider,
  ApiSearchHit,
  ApiSearchResult,
} from "./types";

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

export async function searchMods(params: {
  q: string;
  provider: ApiProvider;
  loader?: string;
  version?: string;
  sort?: string;
  offset?: number;
  limit?: number;
  signal?: AbortSignal;
}): Promise<ApiSearchResult> {
  const qs = new URLSearchParams({
    provider: params.provider,
    q: params.q ?? "",
    limit: String(params.limit ?? 20),
    offset: String(params.offset ?? 0),
  });
  if (params.loader && params.loader !== "any") qs.set("loader", params.loader);
  if (params.version && params.version !== "any") qs.set("version", params.version);
  if (params.sort) qs.set("sort", params.sort);
  return getJson<ApiSearchResult>(`/api/mc/search?${qs.toString()}`, params.signal);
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
  provider: ApiProvider;
  terms: string[];
  poolSize: number;
  exhausted: boolean;
};

export async function fetchRandomMods(params: {
  category: string;
  provider: ApiProvider;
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

export type RandomPackResult = {
  theme: string;
  provider: ApiProvider;
  loader: string;
  version: string;
  terms: string[];
  hits: ApiSearchHit[];
  /** ローダー/バージョン条件に合った件数 */
  fitCount: number;
};

/** テーマから MOD パックを丸ごと自動生成する */
export async function fetchRandomPack(params: {
  theme: string;
  provider: ApiProvider;
  loader?: string;
  version?: string;
  size?: number;
  exclude?: string[];
  signal?: AbortSignal;
}): Promise<RandomPackResult> {
  const qs = new URLSearchParams({
    provider: params.provider,
    theme: params.theme,
    size: String(params.size ?? 12),
  });
  if (params.loader && params.loader !== "any") qs.set("loader", params.loader);
  if (params.version && params.version !== "any") qs.set("version", params.version);
  if (params.exclude?.length) qs.set("exclude", params.exclude.slice(-60).join(","));
  return getJson<RandomPackResult>(`/api/mc/pack/random?${qs.toString()}`, params.signal);
}
