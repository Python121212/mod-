import { NextResponse } from "next/server";
import { ApiError, searchProvider } from "@/lib/api/provider";
import {
  dedupeHits,
  expandProviders,
  interleave,
  isProviderChoice,
  type ProviderChoice,
} from "@/lib/api/providers";
import type { ApiProvider, ApiSearchHit, ApiSearchResult } from "@/lib/api/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/mc/search?q=&provider=both&loader=&version=&sort=&offset=&limit=
 *
 * provider=both を指定すると Modrinth と CurseForge を同時に検索して 1 つの
 * 一覧にまとめて返す。片方が落ちていても、もう片方の結果は返す（部分成功）。
 *
 * 応答は従来どおり ApiSearchResult の形。provider フィールドは要求値
 * （"both" など）を入れる。追加で warnings（失敗した配布元）を付ける。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawProvider = url.searchParams.get("provider") ?? "modrinth";

  if (!isProviderChoice(rawProvider)) {
    return NextResponse.json(
      { error: "provider は modrinth / curseforge / both を指定してください。", code: "bad_request" },
      { status: 400 }
    );
  }
  const choice: ProviderChoice = rawProvider;
  const providers = expandProviders(choice);

  const q = url.searchParams.get("q") ?? "";
  const loader = url.searchParams.get("loader") ?? undefined;
  const version = url.searchParams.get("version") ?? undefined;
  const sort = (url.searchParams.get("sort") as "relevance" | "downloads" | "updated" | "follows" | null) ?? undefined;
  const offset = Number(url.searchParams.get("offset") ?? 0) || 0;
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 20) || 20, 1), 50);

  try {
    /* 片方だけのときはこれまでと同じ（余計な待ち時間を作らない） */
    if (providers.length === 1) {
      const result = await searchProvider({
        q,
        provider: providers[0],
        loader,
        version,
        sort,
        offset,
        limit,
      });
      return NextResponse.json(result, {
        headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=900" },
      });
    }

    /* 両方: それぞれ limit 件ずつ取って交互に混ぜ、重複を除く。
       ページングは配布元をまたぐと崩れるので、両対応では 1 ページ目のみ返す。 */
    const results = await Promise.allSettled(
      providers.map((p: ApiProvider) =>
        searchProvider({ q, provider: p, loader, version, sort, offset: 0, limit })
      )
    );

    const ok: ApiSearchResult[] = [];
    const warnings: { provider: ApiProvider; message: string; code?: string }[] = [];
    const errors: ApiError[] = [];

    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        ok.push(r.value);
      } else {
        const p = providers[i];
        const err = r.reason;
        warnings.push({
          provider: p,
          message: err instanceof ApiError ? err.message : "配布元に接続できませんでした",
          code: err instanceof ApiError ? err.code : "upstream_error",
        });
        if (err instanceof ApiError) errors.push(err);
      }
    });

    /* 全部失敗 → エラーを返す（空リストで誤魔化さない） */
    if (ok.length === 0) {
      const err = errors[0];
      const status = err?.code === "missing_api_key" ? 503 : err && err.status >= 400 ? err.status : 502;
      return NextResponse.json(
        {
          error: warnings[0]?.message ?? "検索に失敗しました。",
          code: warnings[0]?.code ?? "upstream_error",
          provider: warnings[0]?.provider,
          warnings,
        },
        { status }
      );
    }

    /* 配布元ごとにばらし、交互に並べたら重複を除く */
    const groups = providers.map((p) => ok.find((r) => r.provider === p)?.hits ?? []);
    const merged = dedupeHits(interleave<ApiSearchHit>(groups));
    const hits = merged.slice(0, limit);
    const total = ok.reduce((n, r) => n + r.total, 0);

    return NextResponse.json(
      { hits, total, offset: 0, limit, provider: choice, warnings },
      {
        headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=900" },
      }
    );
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
        provider: choice,
      },
      { status: 500 }
    );
  }
}
