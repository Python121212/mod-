import { NextResponse } from "next/server";
import { ApiError, searchProvider } from "@/lib/api/provider";
import {
  dedupeHits,
  expandProviders,
  isProviderChoice,
  type ProviderChoice,
} from "@/lib/api/providers";
import {
  MODRINTH_CATEGORY,
  PACK_THEMES,
  RANDOM_CATEGORIES,
  RANDOM_VOCAB,
  THEME_VOCAB,
  detectCategories,
  sample,
  type PackTheme,
  type RandomCategory,
} from "@/lib/random";
import type { ApiProvider, ApiSearchHit } from "@/lib/api/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/mc/random?category=magic&loader=fabric&version=1.21.4&provider=modrinth&count=12
 *
 * カテゴリごとの語彙をランダムに選んで検索し、なるべく色々なMODを返す。
 * 「魔法だけ」「モブだけ」のような縛りで、押すたびに違う顔ぶれを出すのが目的。
 */

/** 1 回の検索で混ぜる語数（語彙が多いカテゴリは多く） */
const TERMS_PER_REQUEST = 3;
/** 結果の最終的な件数 */
const DEFAULT_COUNT = 12;

type Candidate = { hit: ApiSearchHit; categories: Set<RandomCategory> };

function isRandomCategory(v: string): v is RandomCategory {
  return (RANDOM_CATEGORIES as string[]).includes(v);
}

/** 現代・和風など、カテゴリより世界観寄りのテーマ */
function isTheme(v: string): v is PackTheme {
  return (PACK_THEMES as string[]).includes(v);
}

/** カテゴリ判定に使うタグ（Modrinth は categories / CurseForge も categories に寄せる） */
function tagsOf(hit: ApiSearchHit): string[] {
  return [...hit.categories, ...hit.loaders];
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

  const rawCat = url.searchParams.get("category") ?? "any";
  /* theme= で「現代」「和風」なども受け付ける（category と同じ枠で扱う） */
  const rawTheme = url.searchParams.get("theme") ?? "";
  const theme: PackTheme | null = isTheme(rawTheme) ? rawTheme : null;
  const category: RandomCategory | "any" = theme
    ? "any"
    : isRandomCategory(rawCat)
      ? rawCat
      : "any";
  const loader = url.searchParams.get("loader") ?? "any";
  const version = url.searchParams.get("version") ?? "any";
  const count = Math.min(Math.max(Number(url.searchParams.get("count") ?? DEFAULT_COUNT) || DEFAULT_COUNT, 1), 24);

  /* 既に表示した slug を避けるためのヒント（クライアントから渡す） */
  const exclude = new Set(
    (url.searchParams.get("exclude") ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 60)
  );

  /* 語を選ぶ。「すべて」のときはカテゴリを 5 つだけ拾って 1 語ずつ
     （11 カテゴリ全部に投げると遅く、上流APIのレート制限にも触れる） */
  const terms: { term: string; cat: RandomCategory | PackTheme }[] = [];
  if (theme) {
    for (const t of sample(THEME_VOCAB[theme], TERMS_PER_REQUEST + 1)) {
      terms.push({ term: t, cat: theme });
    }
  } else {
    const pool: RandomCategory[] =
      category === "any" ? sample(RANDOM_CATEGORIES, 5) : [category];
    for (const cat of pool) {
      for (const t of sample(RANDOM_VOCAB[cat], category === "any" ? 1 : TERMS_PER_REQUEST)) {
        terms.push({ term: t, cat });
      }
    }
  }

  try {
    /* Modrinth はカテゴリ facet が効くので、条件を API 側でも絞る
       （CurseForge は categoryId の数値で同じことをしている）。
       対応表に無いカテゴリは API では絞らず、タグ判定だけに任せる。 */
    /* カテゴリの絞り方は配布元で違う（Modrinth は名前、CurseForge は数値ID） */
    const categoryFor = (p: ApiProvider): string | undefined => {
      if (theme || category === "any") return undefined;
      return p === "modrinth" ? MODRINTH_CATEGORY[category] : category;
    };

    /* 配布元 × 検索語 の組み合わせを全部投げる。
       両方（both）のときは語ごとに 2 リクエストになるので、語数を半分にして
       上流APIへの負荷と待ち時間を抑える。 */
    const perProviderTerms = providers.length > 1 ? Math.max(1, Math.ceil(terms.length / 2)) : terms.length;
    const used = terms.slice(0, perProviderTerms);

    const tasks: { provider: ApiProvider; promise: Promise<import("@/lib/api/types").ApiSearchResult> }[] = [];
    for (const p of providers) {
      for (const { term } of used) {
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
            limit: 10,
          }),
        });
      }
    }

    const results = await Promise.allSettled(tasks.map((t) => t.promise));

    const candidates: Candidate[] = [];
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
        candidates.push({ hit, categories: detectCategories(tagsOf(hit)) });
      }
    }

    /* 全部失敗 = ネットワークや上流APIの不調。空リストで誤魔化さずエラーを返す */
    if (failed === results.length) throw firstError ?? new Error("all searches failed");

    /* 一部の配布元だけ落ちていたら、その旨を警告として返す（結果は出す） */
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

    /* 同じ MOD の重複を除く（両方に載っている MOD も 1 件にまとめる） */
    let unique = dedupeHits(candidates.map((c) => c.hit)).map((hit) => ({
      hit,
      categories: detectCategories(tagsOf(hit)),
    }));

    /* 条件一致だけに寄せる（条件が付いているときのみ） */
    const strict =
      !theme &&
      category !== "any" &&
      unique.filter((c) => c.categories.has(category)).length >= 2;
    if (strict) {
      unique = unique.filter((c) => c.categories.has(category));
    }

    /* 既出は避ける。避けすぎて空になるなら除外を解除する */
    const fresh = unique.filter((c) => !exclude.has(c.hit.slug.toLowerCase()));
    const finalPool = fresh.length >= Math.min(count, 3) ? fresh : unique;

    /* ランダムに並べて count 件 */
    const picked = sample(finalPool, count);

    return NextResponse.json(
      {
        hits: picked.map((c) => c.hit),
        category: theme ?? category,
        provider,
        terms: used.map((t) => t.term),
        poolSize: finalPool.length,
        exhausted: fresh.length === 0 && unique.length > 0,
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
    console.error("[api/mc/random] unexpected error:", err);
    return NextResponse.json(
      { error: "ランダム取得中にエラーが発生しました。", code: "internal_error", provider },
      { status: 500 }
    );
  }
}
