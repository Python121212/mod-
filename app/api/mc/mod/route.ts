import { NextResponse } from "next/server";
import { ApiError, getProviderProject, isProvider } from "@/lib/api/provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/mc/mod?provider=modrinth&id=sodium
 * MOD の詳細（説明本文・バージョン一覧・依存関係）を返す。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const provider = url.searchParams.get("provider") ?? "modrinth";
  const id = url.searchParams.get("id") ?? "";

  if (!isProvider(provider)) {
    return NextResponse.json(
      { error: "provider は modrinth か curseforge を指定してください。", code: "bad_request" },
      { status: 400 }
    );
  }
  if (!id) {
    return NextResponse.json(
      { error: "id を指定してください。", code: "bad_request" },
      { status: 400 }
    );
  }

  try {
    const detail = await getProviderProject(provider, id);
    return NextResponse.json(detail, {
      headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=1800" },
    });
  } catch (err) {
    if (err instanceof ApiError) {
      const status = err.code === "missing_api_key" ? 503 : err.status >= 400 ? err.status : 502;
      return NextResponse.json(
        { error: err.message, code: err.code ?? "upstream_error", provider: err.provider },
        { status }
      );
    }
    console.error("[api/mc/mod] unexpected error:", err);
    return NextResponse.json(
      { error: "MOD情報の取得中に予期しないエラーが発生しました。", code: "internal_error", provider },
      { status: 500 }
    );
  }
}
