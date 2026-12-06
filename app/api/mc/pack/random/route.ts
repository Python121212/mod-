import { NextResponse } from "next/server";
import { ApiError, searchProvider } from "@/lib/api/provider";
import {
  dedupeHits,
  expandProviders,
  isProviderChoice,
  type ProviderChoice,
} from "@/lib/api/providers";
import {
  PACK_THEMES,
  RANDOM_VOCAB,
  THEME_VOCAB,
  detectCategories,
  sample,
  type PackTheme,
} from "@/lib/random";
import type { ApiProvider, ApiSearchHit } from "@/lib/api/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/mc/pack/random?theme=modern&loader=fabric&version=1.21.4&provider=modrinth&size=12
 *
 * MODパックを丸ごと自動で組むためのエンドポイント。
 * テーマ（現代・和風・中世・魔法…）の語彙をいくつか選んで検索し、
 * 重複なしのMODリストを返す。ローダー/バージョンが指定されていれば、
 * 「その環境で実際に動くMOD」だけに寄せる。
 */

/** 1テーマあたりに混ぜる検索語の数 */
const TERMS_PER_THEME = 4;
const DEFAULT_SIZE = 12;

type Pick = {
  hit: ApiSearchHit;
  /** プロバイダ側のカテゴリ名（テーマとの相性判定に使う） */
  tags: string[];
};

function isTheme(v: string): v is PackTheme {
  return (PACK_THEMES as string[]).includes(v);
}

/** テーマに合いそうな語彙（テーマ専用 + 関連カテゴリを薄く混ぜる） */
function vocabFor(theme: PackTheme): string[] {
  const base = THEME_VOCAB[theme] ?? RANDOM_VOCAB.misc;
  const extra: string[] = [];
  /* 「ごちゃ混ぜ」は全体から広く拾う */
  if (theme === "misc") {
    (Object.keys(THEME_VOCAB) as PackTheme[]).forEach((t) => {
      if (t !== "misc") extra.push(...THEME_VOCAB[t].slice(0, 3));
    });
  }
  return [...new Set([...base, ...extra])];
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawProvider = url.searchParams.get("provider") ?? "modrinth";
  if (!isProviderChoice(rawProvider)) {
    return NextResponse.json(
      { error: "provider は modrinth / curseforge / both を指定してください。" },
      { status: 400 }
    );
  }
  const provider: ProviderChoice = rawProvider;
  const providers: ApiProvider[] = expandProviders(provider);

  const rawTheme = url.searchParams.get("theme") ?? "misc";
  const theme: PackTheme = isTheme(rawTheme) ? rawTheme : "misc";
  const loader = url.searchParams.get("loader") ?? "any";
  const version = url.searchParams.get("version") ?? "any";
  const size = Math.min(
    Math.max(Number(url.searchParams.get("size") ?? DEFAULT_SIZE) || DEFAULT_SIZE, 3),
    24
  );

  /* 既に持っているMOD / 今回すでに選んだMODを避ける */
  const exclude = new Set(
    (url.searchParams.get("exclude") ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 80)
  );

  const terms = sample(vocabFor(theme), TERMS_PER_THEME);

  try {
    /* Modrinth はテーマに該当するカテゴリ facet も付ける（magic など） */
    const categoryFor = (p: ApiProvider): string | undefined =>
      p === "modrinth" && (PACK_THEMES as string[]).includes(theme) && theme !== "modern"
        ? theme
        : undefined;

    /* 両方のときは語数を半分にして、上流APIへの負荷と待ち時間を抑える */
    const perProviderTerms = providers.length > 1 ? Math.max(1, Math.ceil(terms.length / 2)) : terms.length;
    const used = terms.slice(0, perProviderTerms);

    const tasks: { provider: ApiProvider; promise: Promise<import("@/lib/api/types").ApiSearchResult> }[] = [];
    for (const p of providers) {
      for (const term of used) {
        tasks.push({
          provider: p,
          promise: searchProvider({
            q: term,
            provider: p,
            loader: loader === "any" ? undefined : loader,
            version: version === "any" ? undefined : version,
            category: categoryFor(p),
            sort: "downloads",
            offset: 0,
            limit: 12,
          }),
        });
      }
    }

    const results = await Promise.allSettled(tasks.map((t) => t.promise));

    const picks: Pick[] = [];
    const failedByProvider = new Map<ApiProvider, number>();
    let failed = 0;
    let firstError: unknown = null;
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (r.status === "rejected") {
        failed++;
        failedByProvider.set(tasks[i].provider, (failedByProvider.get(tasks[i].provider) ?? 0) + 1);
        firstError ??= r.reason;
        continue;
      }
      for (const hit of r.value.hits) {
        picks.push({ hit, tags: hit.categories });
      }
    }
    if (failed === results.length) throw firstError ?? new Error("all searches failed");

    const warnings = providers
      .filter((p) => (failedByProvider.get(p) ?? 0) > 0)
      .map((p) => {
        const all = tasks.filter((t) => t.provider === p).length;
        return {
          provider: p,
          message:
            failedByProvider.get(p) === all
              ? "この配布元からは今回取得できませんでした"
              : "この配布元の一部の検索が失敗しました",
        };
      });

    /* 同じMODの重複を除き（両方に載っている MOD も 1 件に）、既出は後回し */
    const all: Pick[] = dedupeHits(picks.map((p) => p.hit)).map((hit) => ({
      hit,
      tags: hit.categories,
    }));
    const fresh = all.filter((p) => !exclude.has(p.hit.slug.toLowerCase()));
    const pool = fresh.length >= Math.min(size, 4) ? fresh : all;

    /* ローダー/バージョンが指定されていれば、それに合うものを優先して並べる */
    const wantLoader = loader !== "any" && loader !== "vanilla" ? loader.toLowerCase() : null;
    const wantVersion = version !== "any" ? version : null;
    const fits = (h: ApiSearchHit) =>
      (!wantLoader || h.loaders.some((l) => l.toLowerCase() === wantLoader)) &&
      (!wantVersion || h.gameVersions.includes(wantVersion));

    const sorted = [...pool].sort((a, b) => Number(fits(b.hit)) - Number(fits(a.hit)));

    /* 種類が偏らないよう、カテゴリごとに1件ずつ拾ってから残りを詰める */
    const chosen: Pick[] = [];
    const usedCats = new Set<string>();
    for (const p of sorted) {
      if (chosen.length >= size) break;
      const cat = detectCategories([...p.tags, ...p.hit.loaders]);
      const key = [...cat][0] ?? p.hit.categories[0] ?? "misc";
      if (usedCats.has(key)) continue;
      usedCats.add(key);
      chosen.push(p);
    }
    for (const p of sorted) {
      if (chosen.length >= size) break;
      if (!chosen.includes(p)) chosen.push(p);
    }

    return NextResponse.json(
      {
        theme,
        provider,
        loader,
        version,
        terms: used,
        hits: chosen.map((p) => p.hit),
        fitCount: chosen.filter((p) => fits(p.hit)).length,
        warnings,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof ApiError) {
      const status = err.code === "missing_api_key" ? 503 : err.status >= 400 ? err.status : 502;
      return NextResponse.json(
        { error: err.message, code: err.code ?? "upstream_error", provider },
        { status }
      );
    }
    console.error("[api/mc/pack/random] unexpected error:", err);
    return NextResponse.json(
      { error: "パックの自動生成中にエラーが発生しました。", code: "internal_error", provider },
      { status: 500 }
    );
  }
}
