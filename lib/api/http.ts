import type { ApiProvider } from "./types";

export class ApiError extends Error {
  status: number;
  provider: ApiProvider;
  code?: string;

  constructor(message: string, status: number, provider: ApiProvider, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.provider = provider;
    this.code = code;
  }
}

const TIMEOUT_MS = 9000;

type FetchOptions = {
  headers?: Record<string, string>;
  revalidate?: number;
  method?: "GET" | "POST";
  body?: unknown;
};

/**
 * 上流API用 fetch。
 * - タイムアウト付き（9秒）
 * - 429 / 5xx は1回だけリトライ
 * - Next.js の Data Cache に乗せる（revalidate 秒）
 */
export async function cachedJson<T>(
  url: string,
  provider: ApiProvider,
  options: FetchOptions = {}
): Promise<T> {
  const { headers = {}, revalidate = 300, method = "GET", body } = options;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const init = {
        method,
        headers: {
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
        next: { revalidate },
      } as unknown as RequestInit;

      const res = await fetch(url, init);

      if (res.status === 429 || res.status >= 500) {
        lastError = new ApiError(
          `上流APIが混雑しています (HTTP ${res.status})`,
          res.status,
          provider,
          res.status === 429 ? "rate_limited" : "upstream_error"
        );
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        throw lastError;
      }

      if (!res.ok) {
        throw new ApiError(
          `上流APIエラー (HTTP ${res.status})`,
          res.status,
          provider,
          res.status === 404 ? "not_found" : "upstream_error"
        );
      }

      return (await res.json()) as T;
    } catch (err) {
      lastError = err;
      if (err instanceof ApiError && err.code === "not_found") throw err;
      if (attempt === 1) break;
      await new Promise((r) => setTimeout(r, 400));
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastError instanceof ApiError) throw lastError;
  const aborted = (lastError as { name?: string })?.name === "AbortError";
  throw new ApiError(
    aborted ? "上流APIがタイムアウトしました" : "上流APIに接続できませんでした",
    504,
    provider,
    aborted ? "timeout" : "network_error"
  );
}

/** HTML をざっくりテキスト化（危険なタグは全部落とす） */
export function htmlToText(html: string, maxLength = 12000): string {
  let s = html;
  s = s.replace(/<script[\s\S]*?<\/script>/gi, " ");
  s = s.replace(/<style[\s\S]*?<\/style>/gi, " ");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n");
  s = s.replace(/<li[^>]*>/gi, "・");
  s = s.replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, " [$1] ");
  s = s.replace(/<[^>]+>/g, "");
  s = s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&hellip;/g, "…");
  s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ");
  return s.trim().slice(0, maxLength);
}

/** Markdown を平文に近づける（表示専用・サニタイズはテキストなので不要） */
export function markdownToText(md: string, maxLength = 12000): string {
  let s = md;
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  s = s.replace(/```[a-zA-Z]*\n?/g, "");
  s = s.replace(/^#{1,6}\s*/gm, "");
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
  s = s.replace(/\*\*([^*]+)\*\*/g, "$1");
  s = s.replace(/\*([^*]+)\*/g, "$1");
  s = s.replace(/^>\s?/gm, "");
  s = s.replace(/^\s*[-*+]\s+/gm, "・");
  s = s.replace(/<[^>]+>/g, "");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim().slice(0, maxLength);
}

export function getBase(envName: string, fallback: string): string {
  const v = process.env[envName];
  return (v && v.trim()) || fallback;
}
