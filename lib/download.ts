"use client";

import type { ApiProvider } from "./api/types";

/**
 * ブラウザ側のダウンロード処理。
 *
 * - MOD 1件 → /api/mc/download（サーバー経由で jar を受信）
 * - パック → /api/mc/bundle（ZIP をストリーム受信して保存）
 *
 * どちらも「サーバーが上流から取ってきたものをそのまま流す」ので
 * CORS や CurseForge の直リンク制限に引っかからない。
 */

/** 進捗つきで取得する */
export async function downloadWithProgress(
  url: string,
  init: RequestInit,
  onProgress?: (received: number, total: number | null) => void
): Promise<{ blob: Blob; fileName: string | null }> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = `ダウンロードに失敗しました (HTTP ${res.status})`;
    let code: string | undefined;
    try {
      const payload = (await res.json()) as { error?: string; code?: string };
      if (payload.error) message = payload.error;
      code = payload.code;
    } catch {
      /* JSON でない場合はそのまま */
    }
    throw new DownloadError(message, res.status, code);
  }

  const fileName = parseFileName(res.headers.get("Content-Disposition"));
  const totalHeader = res.headers.get("Content-Length");
  const total = totalHeader ? Number(totalHeader) : null;

  if (!res.body) {
    const blob = await res.blob();
    onProgress?.(blob.size, blob.size);
    return { blob, fileName };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    received += value.length;
    onProgress?.(received, Number.isFinite(total) ? total : null);
  }
  return { blob: new Blob(chunks as BlobPart[]), fileName };
}

export class DownloadError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "DownloadError";
    this.status = status;
    this.code = code;
  }
}

function parseFileName(disposition: string | null): string | null {
  if (!disposition) return null;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      /* fallthrough */
    }
  }
  const plain = /filename="([^"]+)"/i.exec(disposition);
  return plain ? plain[1] : null;
}

/** Blob を保存（a タグ経由） */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  /* 大きいファイルだと即 revoke すると失敗することがあるので少し待つ */
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** MOD 1件の jar を保存 */
export async function downloadModJar(opts: {
  provider: ApiProvider;
  id: string;
  /** Modrinth の version ID / CurseForge の file ID（任意） */
  version?: string;
  gameVersion?: string;
  loader?: string;
  /** 保存名（未指定ならサーバーが決めた名前） */
  fileName?: string;
  onProgress?: (received: number, total: number | null) => void;
  signal?: AbortSignal;
}): Promise<{ fileName: string; bytes: number }> {
  const qs = new URLSearchParams({ provider: opts.provider, id: opts.id });
  if (opts.version) qs.set("version", opts.version);
  if (opts.gameVersion) qs.set("v", opts.gameVersion);
  if (opts.loader) qs.set("loader", opts.loader);

  const { blob, fileName } = await downloadWithProgress(
    `/api/mc/download?${qs.toString()}`,
    { signal: opts.signal },
    opts.onProgress
  );
  const finalName = opts.fileName || fileName || `${opts.id}.jar`;
  saveBlob(blob, finalName);
  return { fileName: finalName, bytes: blob.size };
}

/** ZIP の種類: 全体 / クライアント専用 / サーバー専用 */
export type PackVariant = "all" | "client" | "server";

/** パックの ZIP を保存（中身は mods/ の jar だけ） */
export async function downloadPackZip(opts: {
  packName: string;
  mcVersion?: string;
  loader?: string;
  variant?: PackVariant;
  items: {
    provider: ApiProvider;
    id: string;
    version?: string;
    title?: string;
    fileName?: string;
    side?: "client" | "both" | "server";
    required?: boolean;
  }[];
  onProgress?: (received: number, total: number | null) => void;
  signal?: AbortSignal;
}): Promise<{ fileName: string; bytes: number }> {
  const variant = opts.variant ?? "all";
  const { blob, fileName } = await downloadWithProgress(
    "/api/mc/bundle",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packName: opts.packName,
        mcVersion: opts.mcVersion,
        loader: opts.loader,
        variant,
        items: opts.items,
      }),
      signal: opts.signal,
    },
    opts.onProgress
  );
  const suffix = variant === "all" ? "" : `-${variant}`;
  const finalName = fileName || `${opts.packName || "mod-pack"}${suffix}.zip`;
  saveBlob(blob, finalName);
  return { fileName: finalName, bytes: blob.size };
}

/** パック内の MOD から provider / id / version を推定する */
export function resolveModSource(mod: {
  modId: string;
  links: { label: string; url: string }[];
}): { provider: ApiProvider; id: string } | null {
  for (const l of mod.links) {
    const url = l.url.toLowerCase();
    if (url.includes("modrinth.com/mod/")) {
      const slug = l.url.split("/mod/")[1]?.split(/[/?#]/)[0];
      if (slug) return { provider: "modrinth", id: slug };
    }
    if (url.includes("curseforge.com/minecraft/mc-mods/")) {
      const after = l.url.split("/mc-mods/")[1]?.split(/[/?#]/)[0];
      if (after) {
        /* slug でも数値IDでも resolveCurseforgeFile が扱える */
        return { provider: "curseforge", id: after };
      }
    }
  }
  return null;
}
