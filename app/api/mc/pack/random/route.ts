import { NextResponse } from "next/server";
import { ApiError, searchProvider } from "@/lib/api/provider";
import {
  dedupeHits,
  expandProviders,
  isProviderChoice,
  type ProviderChoice,
} from "@/lib/api/providers";
import { resolveDependency, resolveVersion, type ResolvedVersion } from "@/lib/api/version";
import {
  MODRINTH_CATEGORY,
  PACK_THEMES,
  RANDOM_VOCAB,
  THEME_VOCAB,
  detectCategories,
  parseKeywords,
  sample,
  type PackTheme,
} from "@/lib/random";
import type { ApiProvider, ApiSearchHit } from "@/lib/api/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/* 「実際に動くビルド」の確認は上流APIを複数回叩くので、既定より長めに取る */
export const maxDuration = 60;

/**
 * GET /api/mc/pack/random?theme=modern&loader=fabric&version=1.21.4&provider=both&size=12
 *
 * MODパックを丸ごと自動で組むためのエンドポイント。
 *
 * 2026-12 変更点（「入れたらおかしい組み合わせ」対策）:
 *  1. 各MODは「選んだローダー・MCバージョンで実際に動くビルド」があるものだけ採用する
 *     （検索サマリの見た目ではなく、実際のファイル/バージョン一覧で判定）
 *  2. 採用するのは常に 1 ビルド。返す hits には versionId を付ける
 *  3. 必須依存（アドオンのベースMOD・ライブラリ）は自動で同梱対象に加える
 *  4. テーマで Modrinth のカテゴリ名が存在しないものは facet を張らず、語彙検索だけにする
 */

/** 1テーマあたりに混ぜる検索語の数（パックは数が要るので多めに） */
const TERMS_PER_THEME = 6;
const DEFAULT_SIZE = 12;
/** アドオンを含めるか（含めないと「前提MODが要るMOD」だけになるので既定は含める） */
type ModKind = "all" | "standalone" | "addon";
/** ローダー/バージョンが合うビルドの確認を同時に行う数 */
const RESOLVE_CONCURRENCY = 8;
/** ビルド確認に使ってよい時間（ミリ秒）。超えたら分かった範囲で返す */
const RESOLVE_BUDGET_MS = 22000;
/** 依存の再帰解決の深さ（アドオン → ベースMOD → そのライブラリ） */
const DEPTH = 3;

type Pick = {
  hit: ApiSearchHit;
  /** プロバイダ側のカテゴリ名（テーマとの相性判定に使う） */
  tags: string[];
};

function isTheme(v: string): v is PackTheme {
  return (PACK_THEMES as string[]).includes(v);
}

/**
 * 手動で追加したテーマ（マイテーマ）。
 * ビルド済みテーマと同じ「theme=」で来るが、検索語は kw= で受け取る。
 * 例: theme=custom-abc&kw=steampunk,airship,brass&themeName=Steampunk
 */
type CustomThemeInput = { id: string; name: string; keywords: string[] };

function readCustomTheme(url: URL): CustomThemeInput | null {
  const id = (url.searchParams.get("theme") ?? "").trim();
  if (!/^custom-[\w-]{1,40}$/.test(id)) return null;
  const keywords = parseKeywords(url.searchParams.get("kw") ?? "");
  if (keywords.length === 0) return null;
  const name = (url.searchParams.get("themeName") ?? "").trim().slice(0, 40) || "My theme";
  return { id, name, keywords };
}

/**
 * テーマに合いそうな語彙（テーマ専用 + 関連カテゴリを薄く混ぜる）。
 * 単なる英単語（"japanese" など）は名前がたまたま一致しただけのMODに当たるので
 * テーマ専用の語彙を優先して使う。
 */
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

/**
 * テーマ → Modrinth で実際に存在するカテゴリ名。
 *
 * 以前は和風・中世・宇宙・ホラー・サバイバルでもテーマ名をそのまま
 * facet にしていたため、存在しないカテゴリで Modrinth が 0 件になっていた。
 * マッピングが確かなものだけ・かつテーマ専用のものだけを残す
 * （カテゴリ系テーマは MODRINTH_CATEGORY をそのまま使う）。
 */
const MR_THEME_CATEGORY: Partial<Record<PackTheme, string>> = {
  ...MODRINTH_CATEGORY,
  medieval: "adventure",
  horror: "adventure",
  survival: "adventure",
  space: "technology",
};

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

  /* 組み込みテーマか、ユーザーが追加したマイテーマか */
  const customTheme = readCustomTheme(url);
  const rawTheme = url.searchParams.get("theme") ?? "misc";
  const theme: PackTheme | null = customTheme
    ? null
    : isTheme(rawTheme)
      ? rawTheme
      : "misc";
  const themeLabel = customTheme?.name ?? theme ?? "misc";
  const loader = (url.searchParams.get("loader") ?? "any").toLowerCase();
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

  const rawKind = (url.searchParams.get("kind") ?? "all").toLowerCase();
  const kind: ModKind = rawKind === "standalone" || rawKind === "addon" ? rawKind : "all";
  const gameVersion = version === "any" ? null : version;
  const strictLoader = loader !== "any" && loader !== "vanilla";

  /* マイテーマは登録した検索語だけを使う（雰囲気がユーザー指定のものになる） */
  const terms = customTheme
    ? sample(customTheme.keywords, Math.min(TERMS_PER_THEME + 2, customTheme.keywords.length))
    : sample(vocabFor(theme ?? "misc"), TERMS_PER_THEME);

  const startedAt = Date.now();

  try {
    const categoryFor = (p: ApiProvider): string | undefined => {
      if (p !== "modrinth") return undefined;
      /* 存在しないカテゴリ名を渡すと Modrinth が 0 件になるので、対応表にあるものだけ */
      return theme ? MR_THEME_CATEGORY[theme] : undefined;
    };

    /* 両方のときは語数を半分にして、上流APIへの負荷と待ち時間を抑える */
    const perProviderTerms = providers.length > 1 ? Math.max(2, Math.ceil(terms.length / 2)) : terms.length;
    const used = terms.slice(0, perProviderTerms);

    /** 検索語セットで検索し、ヒットを集める */
    const runSearch = async (words: string[]) => {
      const tasks: {
        provider: ApiProvider;
        promise: Promise<import("@/lib/api/types").ApiSearchResult>;
      }[] = [];
      for (const p of providers) {
        for (const term of words) {
          tasks.push({
            provider: p,
            promise: searchProvider({
              q: term,
              provider: p,
              loader: strictLoader ? loader : undefined,
              version: gameVersion ?? undefined,
              category: categoryFor(p),
              sort: "downloads",
              offset: 0,
              /* 「実際に動くビルド」を持つMODを選べるよう、多めに取る */
              limit: 25,
            }),
          });
        }
      }
      const results = await Promise.allSettled(tasks.map((t) => t.promise));
      const hits: Pick[] = [];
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
        for (const hit of r.value.hits) hits.push({ hit, tags: hit.categories });
      }
      return {
        hits,
        failed,
        total: results.length,
        failedByProvider,
        firstError,
        terms: words,
      };
    };

    let searched = await runSearch(used);
    if (searched.failed === searched.total) {
      throw searched.firstError ?? new Error("all searches failed");
    }

    const warnings = providers
      .filter((p) => (searched.failedByProvider.get(p) ?? 0) > 0)
      .map((p) => {
        const all = perProviderTerms;
        return {
          provider: p,
          message:
            (searched.failedByProvider.get(p) ?? 0) === all
              ? "この配布元からは今回取得できませんでした"
              : "この配布元の一部の検索が失敗しました",
        };
      });

    /* 同じMODの重複を除き（両方に載っている MOD も 1 件に）、既出は後回し */
    const all: Pick[] = dedupeHits(searched.hits.map((p) => p.hit)).map((hit) => ({
      hit,
      tags: hit.categories,
    }));
    const fresh = all.filter((p) => !exclude.has(p.hit.slug.toLowerCase()));
    const pool = fresh.length >= Math.min(size, 4) ? fresh : all;

    /* カテゴリが偏らないよう、カテゴリごとに1件ずつ並べ替えてから解決する
       （解決は重いので、上位から順に size × 3 件までに絞る） */
    const byCat: Pick[] = [];
    const rest: Pick[] = [];
    const usedCats = new Set<string>();
    for (const p of pool) {
      const cat = detectCategories([...p.tags, ...p.hit.loaders]);
      const key = [...cat][0] ?? p.hit.categories[0] ?? "misc";
      if (usedCats.has(key)) {
        rest.push(p);
      } else {
        usedCats.add(key);
        byCat.push(p);
      }
    }
    /* 配布元が偏らないよう、カテゴリ順の並びを保ったまま Modrinth / CurseForge を交互に取る。
       （先頭を Modrinth が独占すると、CF キーがあっても CF のMODが 1 件も入らない） */
    const byProvider = new Map<ApiProvider, Pick[]>();
    for (const p of [...byCat, ...rest]) {
      const list = byProvider.get(p.hit.provider) ?? [];
      list.push(p);
      byProvider.set(p.hit.provider, list);
    }
    const ordered: Pick[] = [];
    const groups = [...byProvider.values()];
    const maxLen = Math.max(0, ...groups.map((g) => g.length));
    for (let i = 0; i < maxLen; i++) {
      for (const g of groups) if (i < g.length) ordered.push(g[i]);
    }
    const candidates = ordered.slice(0, Math.min(size * 3, 54));

    /* ここが肝: 「実際に動くビルド」があるMODだけを残す。
       時間予算を使い切ったら、そこまでで分かった分だけ返す（タイムアウトで全滅させない）。 */
    const resolveAll = async (list: Pick[]) => {
      const out: (ResolvedVersion | null)[] = new Array(list.length).fill(null);
      let cursor = 0;
      const workers = Array.from(
        { length: Math.min(RESOLVE_CONCURRENCY, list.length) },
        async () => {
          for (;;) {
            const i = cursor++;
            if (i >= list.length) return;
            if (Date.now() - startedAt > RESOLVE_BUDGET_MS) return;
            out[i] = await resolveVersion(list[i].hit, loader, gameVersion);
          }
        }
      );
      await Promise.all(workers);
      return out;
    };

    let resolved = await resolveAll(candidates);

    /* 厳しい条件（例: NeoForge 1.21.5）で 2 件以下しか残らないときは、
       別の検索語で一度だけ引き直す。無いものを混ぜるのではなく「探し直す」。 */
    if (resolved.filter(Boolean).length < Math.min(size, 3) && Date.now() - startedAt < RESOLVE_BUDGET_MS / 2) {
      const more = sample(
        customTheme ? customTheme.keywords : vocabFor(theme ?? "misc"),
        TERMS_PER_THEME * 2
      ).filter((t) => !used.includes(t));
      if (more.length > 0) {
        const extra = await runSearch(more.slice(0, perProviderTerms));
        const merged = dedupeHits(
          [...searched.hits, ...extra.hits].map((p) => p.hit)
        ).map((hit) => ({ hit, tags: hit.categories }));
        const pool2 = merged.filter((p) => !exclude.has(p.hit.slug.toLowerCase()));
        const extraCandidates = [...pool2]
          .filter((p) => !candidates.some((c) => `${c.hit.provider}:${c.hit.id}` === `${p.hit.provider}:${p.hit.id}`))
          .slice(0, 24);
        if (extraCandidates.length > 0) {
          const extraResolved = await resolveAll(extraCandidates);
          candidates.push(...extraCandidates);
          resolved = [...resolved, ...extraResolved];
        }
        searched.terms = [...searched.terms, ...more.slice(0, perProviderTerms)];
      }
    }

    type Chosen = { hit: ApiSearchHit; resolved: ResolvedVersion; dep: boolean };
    const chosen: Chosen[] = [];
    const takenSlugs = new Set<string>();

    /* 「Ver自由」でも、パック全体は 1 ローダー・1 MCバージョンに揃える。
       ここを揃えないと Fabric 用と Forge 用が同じパックに混ざり、起動しない。
       指定が無いときは、候補の中で一番多く対応している組み合わせに合わせる。 */
    let packLoader: string | null = strictLoader ? loader : null;
    let packVersion: string | null = gameVersion;
    const LOADER_PRIORITY = ["fabric", "neoforge", "forge", "quilt"];

    /* 「Ver自由」のときは、候補の中で一番多く対応しているローダーをパックの基準にする
       （1件目に引っ張られて、たまたま Forge 専用MODだけで固まるのを防ぐ） */
    if (!packLoader) {
      const tally = new Map<string, number>();
      for (const r of resolved) {
        if (!r) continue;
        for (const l of r.loaders) {
          if (!LOADER_PRIORITY.includes(l)) continue;
          tally.set(l, (tally.get(l) ?? 0) + 1);
        }
      }
      const best = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
      if (best) packLoader = best[0];
    }
    /* バージョンも同じく、基準ローダーで一番多く出てくるバージョンに合わせる */
    if (!packVersion) {
      const tally = new Map<string, number>();
      for (const r of resolved) {
        if (!r) continue;
        if (packLoader && r.loaders.length > 0 && !r.loaders.includes(packLoader)) continue;
        for (const v of r.gameVersions) tally.set(v, (tally.get(v) ?? 0) + 1);
      }
      const best = [...tally.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0];
      if (best) packVersion = best[0];
    }

    /** 解決済みビルドが、パックのローダー/バージョンに合うか */
    const fitsPack = (r: ResolvedVersion): boolean => {
      if (packLoader && r.loaders.length > 0 && !r.loaders.includes(packLoader)) return false;
      if (packVersion && r.gameVersions.length > 0 && !r.gameVersions.includes(packVersion)) {
        return false;
      }
      return true;
    };

    /** パックの基準ローダー/バージョンを、採用した1件目から決める */
    const adoptPackTarget = (r: ResolvedVersion) => {
      if (!packLoader) packLoader = LOADER_PRIORITY.find((l) => r.loaders.includes(l)) ?? null;
      if (!packVersion) packVersion = r.gameVersions[0] ?? null;
    };
    /* 「明示的に非互換」の組を入れてしまうのが一番まずいので記録して弾く */
    const blocked = new Set<string>();
    const keyOf = (p: string, v: { id?: string; slug?: string; name: string }) =>
      `${p}:${(v.slug ?? v.id ?? v.name).toLowerCase()}`;

    for (let i = 0; i < candidates.length && chosen.length < size; i++) {
      const r = resolved[i];
      if (!r) continue;
      /* 「アドオンだけ」「アドオン以外だけ」の要望にも応える */
      const isAddon = (r.requires ?? []).length > 0;
      if (kind === "standalone" && isAddon) continue;
      if (kind === "addon" && !isAddon) continue;
      const slug = r.slug.toLowerCase();
      if (takenSlugs.has(slug)) continue;
      /* 「Ver自由」でも、パックの基準（1ローダー・1バージョン）に合うものだけ */
      if (!fitsPack(r)) continue;
      /* 既に入っているMODと非互換なら、この候補はスキップ */
      const mine = keyOf(r.provider, { id: r.projectId, slug: r.slug, name: r.title });
      if (blocked.has(mine)) continue;
      if ((r.incompatible ?? []).some((x) => takenSlugs.has((x.slug ?? "").toLowerCase()))) continue;

      /* 依存を解決して、ベースMOD・ライブラリも同梱する */
      const deps = new Map<string, ResolvedVersion>();
      const seenDeps = new Set<string>();
      const selfKeys = new Set(
        [
          r.slug.toLowerCase(),
          String(r.projectId).toLowerCase(),
          r.title.toLowerCase(),
        ].filter(Boolean)
      );
      /** 依存先が自分自身（slug/id/名前）なら除外。誤って「自分自身が依存」と記録された場合の防御 */
      const isSelf = (d: ResolvedVersion["requires"][number]) =>
        [d.slug, d.id, d.name]
          .filter((v): v is string => !!v)
          .some((v) => selfKeys.has(v.toLowerCase()));

      let level: ResolvedVersion["requires"] = (r.requires ?? []).filter((d) => {
        if (isSelf(d)) return false;
        const key = `${d.provider}:${(d.slug ?? d.id ?? d.name).toLowerCase()}`;
        if (seenDeps.has(key)) return false;
        seenDeps.add(key);
        return true;
      });
      /* 依存は階層ごとにまとめて並行解決する（直列だと待ち時間が積み上がる） */
      for (let depth = 0; depth < DEPTH && level.length > 0; depth++) {
        const children = await Promise.all(
          level.map((dep) =>
            resolveDependency(dep, packLoader ?? loader, packVersion ?? gameVersion).catch(
              () => null
            )
          )
        );
        const next: ResolvedVersion["requires"] = [];
        for (const child of children) {
          if (!child) continue;
          const childSlug = child.slug.toLowerCase();
          if (childSlug === slug || takenSlugs.has(childSlug) || deps.has(childSlug)) continue;
          if (childSlug === r.slug.toLowerCase()) continue;
          if (!fitsPack(child)) continue;
          deps.set(childSlug, child);
          for (const d of child.requires ?? []) {
            const key = `${d.provider}:${(d.slug ?? d.id ?? d.name).toLowerCase()}`;
            if (seenDeps.has(key)) continue;
            seenDeps.add(key);
            next.push(d);
          }
        }
        level = next;
      }

      /* パックの枠を超えるなら依存込みで諦める（中途半端に入れない） */
      if (chosen.length + 1 + deps.size > size + 4) continue;

      if (chosen.length === 0) adoptPackTarget(r);
      chosen.push({ hit: attachVersion(candidates[i].hit, r), resolved: r, dep: false });
      takenSlugs.add(slug);
      /* このMODが「非互換」と言っている相手は、以降の候補から外す */
      for (const x of r.incompatible ?? []) {
        blocked.add(keyOf(x.provider, x));
        if (x.slug) takenSlugs.add(x.slug.toLowerCase());
      }
      for (const [depSlug, depRes] of deps) {
        const depHit = depToHit(depRes);
        /* どのMODのために入れた依存かを、説明文と requiredBy の両方に残す */
        depHit.description = `「${r.title}」を動かすために同梱`;
        chosen.push({
          hit: attachVersion(depHit, depRes),
          resolved: depRes,
          dep: true,
        });
        takenSlugs.add(depSlug);
      }
    }

    /* 同梱した依存は「そのMODのために入れた」ことが分かるようにする */
    const depFor = new Map<string, string[]>();
    for (const c of chosen) {
      const selfKeys = new Set(
        [c.resolved.slug, String(c.resolved.projectId), c.resolved.title]
          .filter(Boolean)
          .map((v) => v.toLowerCase())
      );
      for (const dep of c.resolved.requires ?? []) {
        const key = (dep.slug ?? dep.id ?? dep.name).toLowerCase();
        /* 自分自身は「同梱」ではない（API が自分自身を必須依存として返すことがある） */
        if (selfKeys.has(key)) continue;
        if (!takenSlugs.has(key)) continue;
        depFor.set(key, [...(depFor.get(key) ?? []), c.resolved.title]);
      }
    }

    return NextResponse.json(
      {
        theme: themeLabel,
        /* マイテーマで生成したときは、作成・保存に必要な情報をそのまま返す */
        customTheme: customTheme
          ? {
              id: customTheme.id,
              name: customTheme.name,
              keywords: customTheme.keywords,
              icon: "crafting-table",
              createdAt: new Date().toISOString(),
            }
          : undefined,
        provider,
        loader: packLoader ?? loader,
        version: packVersion ?? version,
        terms: searched.terms,
        hits: chosen.map((c) => ({
          ...c.hit,
          versionId: c.resolved.versionId,
          versionName: c.resolved.versionName,
          fileName: c.resolved.fileName,
          requiredBy: depFor.get(c.resolved.slug.toLowerCase()) ?? undefined,
        })),
        fitCount: chosen.length,
        kind,
        warnings,
        /* 選ばれなかった理由の内訳（デバッグ・UI 表示用） */
        stats: {
          candidates: candidates.length,
          resolved: chosen.filter((c) => !c.dep).length,
          withDeps: chosen.filter((c) => c.dep).length,
        },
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

/** 解決済みビルドの情報を検索ヒットへ載せる */
function attachVersion(hit: ApiSearchHit, r: ResolvedVersion): ApiSearchHit {
  return {
    ...hit,
    loaders: r.loaders.length ? r.loaders : hit.loaders,
    gameVersions: r.gameVersions.length ? r.gameVersions : hit.gameVersions,
  };
}

/** 依存先を検索ヒット相当へ変換（詳細APIを叩かずに済ませる） */
function depToHit(r: ResolvedVersion): ApiSearchHit {
  return {
    provider: r.provider,
    id: r.projectId,
    slug: r.slug,
    title: r.title,
    description: "",
    author: "—",
    iconUrl: null,
    downloads: 0,
    followers: 0,
    categories: [],
    loaders: r.loaders,
    gameVersions: r.gameVersions,
    updated: "",
    url:
      r.provider === "modrinth"
        ? `https://modrinth.com/mod/${r.slug}`
        : `https://www.curseforge.com/minecraft/mc-mods/${r.slug}`,
    license: null,
  };
}
