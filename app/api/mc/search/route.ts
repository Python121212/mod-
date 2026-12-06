import { NextResponse } from "next/server";
import { ApiError, isProvider, searchProvider } from "@/lib/api/provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/mc/search?q=&provider=&loader=&version=&sort=&offset=&limit=
 * CurseForge / Modrinth の検索をサーバー側で代理実行する。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const provider = url.searchParams.get("provider") ?? "modrinth";

  if (!isProvider(provider)) {
    return NextResponse.json(
      { error: "provider は modrinth か curseforge を指定してください。", code: "bad_request" },
      { status: 400 }
    );
  }

  try {
    const result = await searchProvider({
      q: url.searchParams.get("q") ?? "",
      provider,
      loader: url.searchParams.get("loader") ?? undefined,
      version: url.searchParams.get("version") ?? undefined,
      sort: (url.searchParams.get("sort") as "relevance" | "downloads" | "updated" | "follows" | null) ?? undefined,
      offset: Number(url.searchParams.get("offset") ?? 0) || 0,
      limit: Number(url.searchParams.get("limit") ?? 20) || 20,
    });

    return NextResponse.json(result, {
      headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=900" },
    });
  } catch (err) {
    if (err instanceof ApiError) {
      const status = err.code === "missing_api_key" ? 503 : err.status >= 400 ? err.status : 502;
      return NextResponse.json(
        { error: err.message, code: err.code ?? "upstream_error", provider: err.provider },
        { status }
      );
    }
    console.error("[api/mc/search] unexpected error:", err);
    return NextResponse.json(
      {
        error: "検索中に予期しないエラーが発生しました。 / Search failed unexpectedly.",
        code: "internal_error",
        provider,
      },
      { status: 500 }
    );
  }
}
