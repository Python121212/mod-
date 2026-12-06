import { NextResponse } from "next/server";
import { ApiError, isProvider } from "@/lib/api/provider";
import {
  contentDisposition,
  openResolvedFile,
  resolveCurseforgeFile,
  resolveModrinthFile,
  type ResolvedFile,
} from "@/lib/api/download";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/mc/download?provider=modrinth&id=sodium
 *
 * MOD の jar をそのまま返す（ブラウザは添付ファイルとして保存）。
 * - provider/id: 必須
 * - version: Modrinth のバージョンID / CurseForge のファイルID（任意）
 * - v: 対象MCバージョン（任意。合うファイルを選ぶ）
 * - loader: ローダー（任意）
 * - meta=1: ファイルを返さず、解決結果（名前・サイズ・MD5）だけ返す
 * - headless: jar を返さず実体は取得しない（存在確認のみ）
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const provider = url.searchParams.get("provider") ?? "modrinth";
  const id = (url.searchParams.get("id") ?? "").trim();
  const version = (url.searchParams.get("version") ?? "").trim();
  const gameVersion = (url.searchParams.get("v") ?? "").trim();
  const loader = (url.searchParams.get("loader") ?? "").trim();
  const wantMeta = url.searchParams.get("meta") === "1";

  if (!isProvider(provider)) {
    return NextResponse.json(
      { error: "provider は modrinth か curseforge を指定してください。", code: "bad_request" },
      { status: 400 }
    );
  }
  if (!id || id.length > 120 || !/^[\w.\-+]+$/.test(id)) {
    return NextResponse.json(
      { error: "id を正しく指定してください（例: sodium / 238222）。", code: "bad_request" },
      { status: 400 }
    );
  }

  let resolved: ResolvedFile;
  try {
    resolved =
      provider === "curseforge"
        ? await resolveCurseforgeFile({
            id,
            fileId: version || undefined,
            gameVersion,
            loader,
          })
        : await resolveModrinthFile({
            id,
            versionId: version || undefined,
            gameVersion,
            loader,
          });
  } catch (err) {
    return errorResponse(err, provider);
  }

  const downloadMeta = {
    provider: resolved.provider,
    title: resolved.title,
    fileName: resolved.fileName,
    size: resolved.size,
    sha1: resolved.sha1 ?? null,
  };

  if (wantMeta) {
    return NextResponse.json(downloadMeta, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const { res } = await openResolvedFile(resolved as ResolvedFile & { altUrls?: string[] });
    const length = res.headers.get("content-length");
    const headers = new Headers({
      "Content-Type": "application/java-archive",
      "Content-Disposition": contentDisposition(resolved.fileName),
      "Cache-Control": "no-store",
      "X-Mod-Title": encodeURIComponent(resolved.title),
    });
    if (length) headers.set("Content-Length", length);
    else if (resolved.size) headers.set("Content-Length", String(resolved.size));

    /* ストリームで返す（Vercel の 4.5MB 応答制限を回避） */
    return new Response(res.body, { status: 200, headers });
  } catch (err) {
    return errorResponse(err, provider);
  }
}

function errorResponse(err: unknown, provider: string) {
  if (err instanceof ApiError) {
    const status =
      err.code === "missing_api_key" ? 503 : err.status >= 400 ? err.status : 502;
    return NextResponse.json(
      { error: err.message, code: err.code ?? "upstream_error", provider: err.provider },
      { status }
    );
  }
  console.error("[api/mc/download] unexpected error:", err);
  return NextResponse.json(
    { error: "ダウンロード準備中に予期しないエラーが発生しました。", code: "internal_error", provider },
    { status: 500 }
  );
}
