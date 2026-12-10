"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ClientApiError,
  fetchModDetail,
  searchMods,
  type ProviderChoice,
  type ProviderStatus,
  type ProviderWarning,
  fetchStatus,
} from "@/lib/api/client";
import type { ApiModDetail, ApiProvider, ApiSearchHit, ApiSearchResult } from "@/lib/api/types";
import { formatDownloads } from "@/lib/api/types";
import { MC_VERSION_GROUPS } from "@/lib/mcversions";
import { useDebounced } from "@/lib/useDebounced";
import { LOADERS, PACK_SIDES, type LoaderId, type ModEntry, type PackSide } from "@/lib/types";
import { detailToEntry } from "@/lib/api/toEntry";
import {
  RANDOM_CATEGORIES,
  effectiveLoader,
  randomCategoryLabel,
  type RandomCategory,
} from "@/lib/random";
import { fetchRandomMods } from "@/lib/api/client";
import { CATEGORY_ICONS } from "@/lib/pixelarts";
import { guessPackSide, AUTO_SIDE_LABEL, type SideGuess } from "@/lib/autoSide";
import { hexToRgba } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { PixelIcon } from "./PixelIcon";
import { ProviderBadge, PROVIDER_META } from "./curseforge/ProviderBadge";
import { ProviderToggle } from "./curseforge/ProviderToggle";
import { useAutoTranslateJa } from "./useAutoTranslateJa";

const SIDE_COLOR: Record<PackSide, string> = {
  client: "#4aa5e8",
  both: "#6ee86e",
  server: "#f2c94c",
};

type Props = {
  open: boolean;
  onClose: () => void;
  /** パックに追加（memoへ保存してからパックへ入れる） */
  onAdd: (entry: ModEntry, side: PackSide) => void;
  /** すでにメモにある modId（重複登録を避ける） */
  existingModIds: string[];
  /** パックに既に入っている memo の modId */
  packModIds: string[];
  /** 既定の導入先 */
  defaultSide?: PackSide;
  /** 追加先を自動判定する（既定 ON） */
  autoSide?: boolean;
  /** 追加先パックの対象MCバージョン（空なら絞り込みなし） */
  packVersion?: string;
  /** 追加先パックの想定ローダー */
  packLoader?: string;
  /** パック名（見出しに出す） */
  packName?: string;
};

const SORT_OPTIONS = [
  { id: "relevance", label: "関連度順" },
  { id: "downloads", label: "DL数順" },
  { id: "updated", label: "更新順" },
];

const LOADER_OPTIONS = [
  { id: "any", label: "すべて" },
  ...LOADERS.filter((l) => l.id !== "vanilla").map((l) => ({ id: l.id, label: l.label })),
];

const QUICK = ["sodium", "create", "jei", "iris", "lithium", "fabric api"];

export function PackAddSearch({
  open,
  onClose,
  onAdd,
  existingModIds,
  packModIds,
  defaultSide = "both",
  autoSide: autoSideDefault = true,
  packVersion = "",
  packLoader = "",
  packName = "",
}: Props) {
  const { locale } = useI18n();
  const ja = locale === "ja";
  const [provider, setProvider] = useState<ProviderChoice>("both");
  const [q, setQ] = useState("");
  const [loader, setLoader] = useState("any");
  const [version, setVersion] = useState("any");
  const [sort, setSort] = useState("relevance");
  const [result, setResult] = useState<ApiSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [side, setSide] = useState<PackSide>(defaultSide);
  const [autoSide, setAutoSide] = useState<boolean>(autoSideDefault);
  /** 直近の自動判定結果（行ごとに表示する） */
  const [guesses, setGuesses] = useState<Record<string, SideGuess>>({});
  const [added, setAdded] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** パックのバージョン/ローダーに合わせて検索するか */
  const [matchPack, setMatchPack] = useState(true);
  /** ランダム探索モード（検索の代わりにカテゴリで抽選） */
  const [randomMode, setRandomMode] = useState(false);
  const [randomCat, setRandomCat] = useState<RandomCategory | "any">("any");
  const [randomHits, setRandomHits] = useState<ApiSearchHit[]>([]);
  const [randomLoading, setRandomLoading] = useState(false);
  const [randomError, setRandomError] = useState<string | null>(null);
  /** 両方検索で片方だけ失敗したときの通知（検索・ランダム共通） */
  const [warnings, setWarnings] = useState<ProviderWarning[]>([]);
  /** ランダム探索で既に出した slug（次の抽選で避ける） */
  const randomSeenRef = useRef<string[]>([]);
  /** 開いた直後に出す「人気のMOD」を取得済みか（検索語なしでも一覧が出る） */
  const [browseLoaded, setBrowseLoaded] = useState(false);
  const [suggestions, setSuggestions] = useState<
    { provider: ApiProvider; id: string; slug: string; title: string; iconUrl: string | null; downloads: number; loaders: string[] }[]
  >([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [activeSuggest, setActiveSuggest] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  /** 結果リスト（「結果を見る」でスクロールする先用） */
  const resultsRef = useRef<HTMLDivElement>(null);
  const reqRef = useRef<AbortController | null>(null);
  const debouncedQ = useDebounced(q, 320);

  /** パック条件が使えるか（バージョン or ローダーが設定されている） */
  const canMatchPack = !!(packVersion || (packLoader && packLoader !== "vanilla"));

  /** 実際に検索APIへ渡す条件。パックに合わせる ON ならパック条件を優先する */
  const effLoader = matchPack && canMatchPack && packLoader ? packLoader : loader;
  const effVersion = matchPack && canMatchPack && packVersion ? packVersion : version;

  /** パックの条件そのもの（結果行の適合チェック用） */
  const packCondition = { version: packVersion, loader: packLoader };

  const matchesPack = useCallback(
    (hit: ApiSearchHit) => {
      if (!canMatchPack) return true;
      if (packVersion && !hit.gameVersions.includes(packVersion)) {
        /* 表記ゆれ（1.21.5 と 1.21.5-pre 等）は前方一致で許容 */
        const loose = hit.gameVersions.some(
          (v) => v === packVersion || v.startsWith(packVersion) || packVersion.startsWith(v)
        );
        if (!loose) return false;
      }
      if (packLoader && packLoader !== "vanilla") {
        const l = packLoader.toLowerCase();
        const has = hit.loaders.some((x) => {
          const y = x.toLowerCase();
          return y === l || (l === "forge" && y === "neoforge") || (l === "neoforge" && y === "forge");
        });
        if (!has && hit.loaders.length > 0) return false;
      }
      return true;
    },
    [canMatchPack, packVersion, packLoader]
  );

  const existing = useMemo(
    () => new Set(existingModIds.map((x) => x.toLowerCase())),
    [existingModIds]
  );
  const inPack = useMemo(() => new Set(packModIds.map((x) => x.toLowerCase())), [packModIds]);

  const runSearch = useCallback(
    async (queryOverride?: string) => {
      reqRef.current?.abort();
      const ctrl = new AbortController();
      reqRef.current = ctrl;
      setLoading(true);
      setError(null);
      const query = queryOverride ?? q;
      try {
        const res = await searchMods({
          q: query,
          /* 検索語なし＝人気順で一覧を出す（配布元は空クエリで人気MODを返す） */
          sort: query.trim() ? sort : "downloads",
          provider,
          loader: effLoader,
          version: effVersion,
          offset: 0,
          limit: 24,
          signal: ctrl.signal,
        });
        setResult(res);
        setWarnings(res.warnings ?? []);
        if (!query.trim()) setBrowseLoaded(true);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        if (!query.trim()) setBrowseLoaded(true); /* 失敗しても再試行ループにしない */
        setError({
          message: (err as ClientApiError).message ?? "検索に失敗しました",
          code: (err as ClientApiError).code,
        });
        setWarnings([]);
        setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [q, provider, effLoader, effVersion, sort]
  );

  /* 開いたときの初期化（パックのバージョン/ローダーを引き継ぐ） */
  useEffect(() => {
    if (!open) return;
    setError(null);
    setResult(null);
    setQ("");
    setSuggestions([]);
    setAdded([]);
    setSide(defaultSide);
    setAutoSide(autoSideDefault);
    setGuesses({});
    /* ランダム探索は開くたびに仕切り直し（前回の顔ぶれを残さない） */
    setRandomMode(false);
    setRandomHits([]);
    setRandomCat("any");
    setRandomError(null);
    setBrowseLoaded(false);
    randomSeenRef.current = [];
    /* パック条件があれば「パックに合わせる」を既定 ON にし、
       ドロップダウンもその値に同期させて画面と実検索を一致させる */
    const hasPackCond = !!(packVersion || (packLoader && packLoader !== "vanilla"));
    setMatchPack(hasPackCond);
    setLoader(hasPackCond && packLoader ? packLoader : "any");
    setVersion(hasPackCond && packVersion ? packVersion : "any");
    const ctrl = new AbortController();
    fetchStatus(ctrl.signal)
      .then(setStatus)
      .catch(() => setStatus(null));
    return () => ctrl.abort();
  }, [open, defaultSide, autoSideDefault, packVersion, packLoader]);

  /* パックの条件が変わったら、それに合わせて再検索する */
  const condKey = `${packVersion}|${packLoader}`;
  const lastCond = useRef(condKey);
  useEffect(() => {
    if (!open) return;
    if (lastCond.current === condKey) return;
    lastCond.current = condKey;
    if (!matchPack) return;
    const hasPackCond = !!(packVersion || (packLoader && packLoader !== "vanilla"));
    setLoader(hasPackCond && packLoader ? packLoader : "any");
    setVersion(hasPackCond && packVersion ? packVersion : "any");
    setMatchPack(hasPackCond);
    if (result) void runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [condKey, open]);

  /* 開いた直後（と条件変更時）に「人気のMOD」を出す。
     検索語を入れなくても候補が見えるので、パックに何を足すか決めやすい。 */
  useEffect(() => {
    if (!open) return;
    if (browseLoaded) return;
    if (q.trim()) return;
    setBrowseLoaded(true);
    void runSearch("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, browseLoaded, q]);

  /* プロバイダ切替時は結果だけクリア（検索語は残す）
     検索語なしで一覧を出していたなら、切り替えた配布元で出し直す */
  const providerMounted = useRef(false);
  useEffect(() => {
    setResult(null);
    setError(null);
    setSuggestions([]);
    setRandomHits([]);
    if (!providerMounted.current) {
      providerMounted.current = true;
      return;
    }
    if (open && browseLoaded && !q.trim()) void runSearch("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  /* Esc で閉じる（補完が開いていれば先に補完だけ閉じる） */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (showSuggest) {
        setShowSuggest(false);
        return;
      }
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, showSuggest, onClose]);

  /* 入力補完 */
  useEffect(() => {
    if (!open || !showSuggest) return;
    if (debouncedQ.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const ctrl = new AbortController();
    fetch(`/api/mc/suggest?provider=${provider}&q=${encodeURIComponent(debouncedQ.trim())}`, {
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items: typeof suggestions }) => setSuggestions(d.items ?? []))
      .catch(() => {});
    return () => ctrl.abort();
  }, [debouncedQ, provider, open, showSuggest]);

  const addHit = async (hit: ApiSearchHit) => {
    if (busyId) return;
    setBusyId(hit.id);
    try {
      /* 詳細を取得してメモへ変換 → パックへ */
      let entry: ModEntry;
      let detail: Awaited<ReturnType<typeof fetchModDetail>> | null = null;
      try {
        const d = await fetchModDetail(hit.provider, hit.id);
        detail = d;
        entry = detailToEntry(d, {
          installed: side !== "server",
          summary: (d.description || hit.description).slice(0, 160),
        });
      } catch {
        /* 詳細が取れなくても検索結果から最低限のメモを作る */
        const nowIso = new Date().toISOString();
        entry = {
          id: `mod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: hit.title,
          modId: hit.slug,
          loader: hit.loaders.filter((l): l is LoaderId =>
            LOADERS.some((x) => x.id === l)
          ),
          mcVersions: hit.gameVersions.slice(0, 8),
          category: "misc",
          summary: hit.description.slice(0, 160),
          memo: `[${PROVIDER_META[hit.provider].label}] ${hit.title}\n${hit.description}`,
          dependencies: [],
          compatible: [],
          conflicts: [],
          links: [{ label: PROVIDER_META[hit.provider].label, url: hit.url }],
          installed: false,
          favorite: false,
          config: "",
          tags: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }
      /* 追加先を決める：自動判定ONなら MOD の情報から推定する */
      let finalSide: PackSide = side;
      if (autoSide) {
        const guess = guessPackSide({
          provider: hit.provider,
          modId: entry.modId,
          title: entry.name,
          summary: entry.summary,
          tags: entry.tags,
          category: entry.category,
          clientSide: detail?.clientSide ?? null,
          serverSide: detail?.serverSide ?? null,
        });
        finalSide = guess.side;
        setGuesses((prev) => ({ ...prev, [hit.slug]: guess }));
      }
      onAdd(entry, finalSide);
      setAdded((prev) => [...prev, hit.slug]);
    } finally {
      setBusyId(null);
    }
  };

  /**
   * ランダム探索。「パックの条件に合わせる」ON なら、パックの Ver/ローダーで
   * 抽選するので、追加してすぐ使えるMODだけが出る。
   */
  const rollRandom = async (cat?: RandomCategory | "any") => {
    if (randomLoading) return;
    setRandomLoading(true);
    setRandomError(null);
    setWarnings([]);
    const useCat = cat ?? randomCat;
    try {
      const res = await fetchRandomMods({
        category: useCat,
        provider,
        loader: effectiveLoader(matchPack && canMatchPack ? ((packLoader || "any") as LoaderId) : (loader as LoaderId)),
        version: matchPack && canMatchPack && packVersion ? packVersion : version,
        count: 9,
        exclude: randomSeenRef.current,
      });
      randomSeenRef.current = [
        ...randomSeenRef.current,
        ...res.hits.map((h) => h.slug.toLowerCase()),
      ].slice(-60);
      setRandomHits(res.hits);
      setWarnings(res.warnings ?? []);
    } catch (err) {
      setRandomError((err as ClientApiError).message ?? "ランダム取得に失敗しました");
      setWarnings([]);
    } finally {
      setRandomLoading(false);
    }
  };

  /* 補完から選んだらそのまま追加（詳細は addHit 内で取得） */
  const addSuggestion = async (sg: (typeof suggestions)[number]) => {
    setShowSuggest(false);
    await addHit({
      provider: sg.provider,
      id: sg.id,
      slug: sg.slug,
      title: sg.title,
      description: "",
      author: "",
      iconUrl: sg.iconUrl,
      downloads: sg.downloads,
      followers: 0,
      categories: [],
      loaders: sg.loaders,
      gameVersions: [],
      updated: "",
      url:
        sg.provider === "modrinth"
          ? `https://modrinth.com/mod/${sg.slug}`
          : `https://www.curseforge.com/minecraft/mc-mods/${sg.slug}`,
      license: null,
    });
  };

  /* ランダム探索中は検索結果の代わりに抽選結果を並べる（行の描画は共通） */
  const hits = randomMode ? randomHits : (result?.hits ?? []);
  const autoJa = useAutoTranslateJa(
    hits.map((h) => h.description).filter(Boolean),
    open && ja
  );

  if (!open) return null;
  const cfReady = status?.curseforge.configured ?? false;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="パックにMODを追加"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 70,
        background: "rgba(4,6,9,.9)",
        backdropFilter: "blur(3px)",
        display: "grid",
        placeItems: "center",
        padding: 12,
      }}
    >
      <div
        className="mc-panel pop-in"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: "min(880px, 100%)",
          height: "min(84vh, 860px)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* ヘッダー */}
        <div
          style={{
            display: "flex",
            gap: 10,
            alignItems: "center",
            padding: "12px 14px",
            borderBottom: "2px solid #0a0b0e",
            background: "linear-gradient(180deg, rgba(255,255,255,.07), rgba(0,0,0,.18))",
            flexWrap: "wrap",
          }}
        >
          <PixelIcon art="comparator" size={24} />
          <div style={{ flex: 1, minWidth: 160 }}>
            <h2 className="font-pixel" style={{ margin: 0, fontSize: 15.5, lineHeight: 1.25 }}>
              パックにMODを追加
            </h2>
            <p style={{ margin: 0, fontSize: 11, color: "var(--mc-dim)" }}>
              {packName ? `${packName} に合う MOD を検索` : "検索して、追加先を選んでワンクリック追加"}
            </p>
          </div>

          <ProviderToggle
            value={provider}
            onChange={(next) => {
              setProvider(next);
              setResult(null);
              setError(null);
              setWarnings([]);
            }}
            curseforgeReady={status?.curseforge.configured}
            size="sm"
          />

          <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>

        {/* 検索 + 追加先
            狭い画面ではボタンが折り返して縦に伸びるため、この箱自体を
            スクロール可能な最大高さ付きにする（結果リストが潰れるのを防ぐ） */}
        <div
          className="pack-add-cond mc-scroll"
          style={{
            padding: "10px 14px",
            display: "grid",
            gap: 8,
            borderBottom: "1px solid var(--mc-line-soft)",
            // 条件は縮めない（縮むと中身が読めなくなる）。上限超えは内部スクロール
            flex: "0 0 auto",
            maxHeight: "min(46vh, 400px)",
            overflowY: "auto",
          }}
        >
          {/* パックのバージョン / ローダーに合わせる */}
          {canMatchPack && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: randomMode ? 5 : 8,
                flexWrap: "wrap",
                padding: randomMode ? "5px 8px" : "7px 10px",
                border: `1px solid ${matchPack ? "rgba(94,230,94,.45)" : "var(--mc-line)"}`,
                background: matchPack ? "rgba(94,230,94,.08)" : "rgba(255,255,255,.02)",
                fontSize: 12,
              }}
            >
              <label
                style={{ display: "inline-flex", alignItems: "center", gap: 7, cursor: "pointer" }}
              >
                <input
                  type="checkbox"
                  className="mc-check"
                  checked={matchPack}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setMatchPack(on);
                    setLoader(on && packLoader ? packLoader : "any");
                    setVersion(on && packVersion ? packVersion : "any");
                    setResult(null);
                    void runSearch(q);
                  }}
                />
                <strong>このパックの条件だけで探す</strong>
              </label>
              <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>条件:</span>
              <select
                value={effVersion === "any" ? "any" : effVersion}
                onChange={(e) => {
                  /* バナーで直接変えたら、それに合わせて検索し直す */
                  const v = e.target.value;
                  setVersion(v);
                  setMatchPack(false);
                  setResult(null);
                  void runSearch(q);
                }}
                aria-label="検索するMCバージョン"
                style={{ width: "auto", fontSize: 12, padding: "2px 6px" }}
              >
                <option value="any">Ver: すべて</option>
                {MC_VERSION_GROUPS.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.versions.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <select
                value={effLoader}
                onChange={(e) => {
                  setLoader(e.target.value);
                  setMatchPack(false);
                  setResult(null);
                  void runSearch(q);
                }}
                aria-label="検索するローダー"
                style={{ width: "auto", fontSize: 12, padding: "2px 6px" }}
              >
                {LOADER_OPTIONS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.id === "any" ? "ローダー: すべて" : l.label}
                  </option>
                ))}
              </select>
              {/* ランダム時は説明を省いて 1 行節約（結果の高さを確保する） */}
              {!randomMode && (
                <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>
                  {matchPack ? "合わない MOD は下に「非対応」と出ます" : "条件を変えて検索中"}
                </span>
              )}
            </div>
          )}

          <div className="pack-search-modes" style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }}>
            <button
              className={`mc-btn mc-btn-sm ${randomMode ? "" : "mc-btn-primary"}`}
              onClick={() => setRandomMode(false)}
              aria-pressed={!randomMode}
            >
              <PixelIcon art="magnifier" size={12} /> 名前で検索
            </button>
            <button
              className={`mc-btn mc-btn-sm ${randomMode ? "mc-btn-primary" : ""}`}
              onClick={() => {
                setRandomMode(true);
                setShowSuggest(false);
                if (randomHits.length === 0) void rollRandom();
              }}
              aria-pressed={randomMode}
              title="魔法・モブなどの種類から、条件に合うMODをランダムに出す"
            >
              <PixelIcon art="dice" size={12} /> ランダム
            </button>
            {randomMode && (
              <>
                {/* 種類ラベルは省スペースのため非表示（チップ自体で自明） */}
                <button
                  className={`mc-btn mc-btn-sm random-cat ${randomCat === "any" ? "mc-btn-primary" : ""}`}
                  onClick={() => {
                    setRandomCat("any");
                    void rollRandom("any");
                  }}
                  aria-pressed={randomCat === "any"}
                >
                  すべて
                </button>
                {RANDOM_CATEGORIES.map((c) => {
                  const on = randomCat === c;
                  return (
                    <button
                      key={c}
                      className="mc-btn mc-btn-sm random-cat"
                      onClick={() => {
                        setRandomCat(c);
                        void rollRandom(c);
                      }}
                      aria-pressed={on}
                      style={on ? { background: "var(--mc-accent)", borderColor: "var(--mc-accent)", color: "#0b0d12" } : undefined}
                    >
                      <PixelIcon art={CATEGORY_ICONS[c] ?? "cobblestone"} size={12} />{" "}
                      {randomCategoryLabel(c, "ja")}
                    </button>
                  );
                })}
                <button className="mc-btn mc-btn-sm" onClick={() => void rollRandom()} disabled={randomLoading}>
                  <PixelIcon art="dice" size={12} /> まわす
                </button>
              </>
            )}
          </div>

          {randomMode && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 11, color: "var(--mc-dim)", flexWrap: "wrap" }}>
              <span style={{ flex: "1 1 auto", minWidth: 0 }}>
                {matchPack && canMatchPack
                  ? `パックの条件（${packVersion || "Ver自由"} / ${packLoader || "自由"}）で抽選中 — そのまま追加できます`
                  : "条件なしで抽選中"}
                {randomHits.length > 0 && (
                  <strong style={{ color: "var(--mc-accent)" }}> ・{randomHits.length} 件</strong>
                )}
                {randomLoading && " ・抽選中…"}
              </span>
              <button
                type="button"
                className="mc-btn mc-btn-sm mc-btn-ghost"
                onClick={() => {
                  /* 条件が多くて結果が下に隠れていても 1 タップで見えるように */
                  resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                style={{ fontSize: 10.5, flex: "0 0 auto", padding: "2px 7px" }}
              >
                ↓ 結果へ
              </button>
              {randomError && <span style={{ color: "#ffb3a8", flex: "1 1 100%" }}>{randomError}</span>}
            </div>
          )}

          <div style={{ position: "relative", display: randomMode ? "none" : undefined }}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setShowSuggest(false);
                void runSearch();
              }}
              style={{ display: "flex", gap: 6 }}
            >
              <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
                <span
                  style={{
                    position: "absolute",
                    left: 10,
                    top: "50%",
                    transform: "translateY(-50%)",
                    fontSize: 13,
                    color: "var(--mc-dim)",
                    pointerEvents: "none",
                  }}
                >
                  <PixelIcon art="magnifier" size={16} />
                </span>
                <input
                  ref={inputRef}
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setShowSuggest(true);
                    setActiveSuggest(-1);
                  }}
                  onFocus={() => setShowSuggest(true)}
                  onBlur={() => setTimeout(() => setShowSuggest(false), 140)}
                  onKeyDown={(e) => {
                    if (showSuggest && suggestions.length > 0) {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setActiveSuggest((i) => (i + 1) % suggestions.length);
                        return;
                      }
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setActiveSuggest((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
                        return;
                      }
                      if (e.key === "Enter" && activeSuggest >= 0) {
                        e.preventDefault();
                        void addSuggestion(suggestions[activeSuggest]);
                        return;
                      }
                    }
                  }}
                  placeholder="MOD名で検索（例: sodium / jei / create）"
                  aria-label="MOD名で検索"
                  style={{ paddingLeft: 30, fontSize: 14 }}
                  autoFocus
                />
                {q && (
                  <button
                    type="button"
                    onClick={() => {
                      setQ("");
                      setSuggestions([]);
                      inputRef.current?.focus();
                      /* 検索前の「人気のMOD」一覧に戻す */
                      void runSearch("");
                    }}
                    aria-label="入力をクリア"
                    style={{
                      position: "absolute",
                      right: 6,
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      color: "var(--mc-dim)",
                      cursor: "pointer",
                      fontSize: 14,
                      padding: 4,
                      lineHeight: 1,
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
              <button className="mc-btn mc-btn-primary" type="submit" disabled={loading} style={{ minWidth: 70 }}>
                {loading ? "…" : "検索"}
              </button>
            </form>

            {showSuggest && suggestions.length > 0 && (
              <div
                className="mc-panel mc-suggest"
                role="listbox"
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: "calc(100% + 4px)",
                  zIndex: 5,
                  padding: 4,
                  display: "grid",
                  gap: 2,
                  maxHeight: 280,
                  overflowY: "auto",
                }}
              >
                <div style={{ fontSize: 10, color: "var(--mc-dim)", padding: "2px 8px" }}>
                  クリックで「{PACK_SIDES.find((s) => s.id === side)?.short}」に追加
                </div>
                {suggestions.map((sg, i) => (
                  <button
                    key={`${sg.provider}-${sg.id}`}
                    role="option"
                    aria-selected={i === activeSuggest}
                    onMouseEnter={() => setActiveSuggest(i)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void addSuggestion(sg);
                    }}
                    disabled={busyId === sg.id}
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      textAlign: "left",
                      padding: "6px 8px",
                      borderRadius: 0,
                      border: "none",
                      cursor: "pointer",
                      background: i === activeSuggest ? "rgba(110,232,110,.13)" : "transparent",
                      color: "inherit",
                      font: "inherit",
                      width: "100%",
                    }}
                  >
                    {sg.iconUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={sg.iconUrl}
                        alt=""
                        width={24}
                        height={24}
                        style={{ width: 24, height: 24, borderRadius: 0, objectFit: "cover" }}
                      />
                    ) : (
                      <PixelIcon art="cobblestone" size={18} />
                    )}
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700 }}>{sg.title}</span>
                      <span style={{ fontSize: 10.5, color: "var(--mc-dim)", marginLeft: 6 }}>
                        {sg.slug}
                      </span>
                    </span>
                    <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>
                      ↓ {formatDownloads(sg.downloads)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 追加先: 自動 / 手動 */}
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>追加先:</span>

            <button
              className={`mc-btn mc-btn-sm ${autoSide ? "mc-btn-primary" : ""}`}
              onClick={() => setAutoSide((v) => !v)}
              aria-pressed={autoSide}
              title="MODの情報からクライアント/両方/サーバーを自動で判定します"
              style={{ fontSize: 11 }}
            >
              ✨ 自動
            </button>

            {!autoSide &&
              PACK_SIDES.map((s) => {
                const on = side === s.id;
                return (
                  <button
                    key={s.id}
                    className="mc-btn mc-btn-sm"
                    onClick={() => setSide(s.id)}
                    aria-pressed={on}
                    title={s.desc}
                    style={
                      on
                        ? { background: SIDE_COLOR[s.id], borderColor: SIDE_COLOR[s.id], color: "#0b0d12", fontWeight: 700 }
                        : { color: SIDE_COLOR[s.id], borderColor: hexToRgba(SIDE_COLOR[s.id], 0.3) }
                    }
                  >
                    {s.short}
                  </button>
                );
              })}

            {autoSide && !randomMode && (
              <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>
                各MODの配布元情報・名前・説明から判定します
              </span>
            )}
            <div style={{ flex: 1 }} />
            {/* 並び順は名前検索のときだけ（ランダム結果には効かないので隠す） */}
            {!randomMode && (
              <select
                value={q.trim() ? sort : "downloads"}
                onChange={(e) => {
                  setSort(e.target.value);
                  /* 並び順を変えたら今の一覧をその順で出し直す */
                  if (result) void runSearch(q);
                }}
                style={{ width: "auto", fontSize: 12, padding: "3px 8px" }}
                aria-label="並び順"
                title={q.trim() ? undefined : "検索語が無いときは人気順で表示します"}
              >
                {SORT_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          {!q && !randomMode && (
            <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>よく検索される:</span>
              {QUICK.map((qq) => (
                <button
                  key={qq}
                  className="mc-btn mc-btn-sm"
                  type="button"
                  onClick={() => {
                    setQ(qq);
                    setShowSuggest(false);
                    void runSearch(qq);
                  }}
                  style={{ fontSize: 11 }}
                >
                  {qq}
                </button>
              ))}
            </div>
          )}

          {provider === "curseforge" && status && !cfReady && (
            <div
              style={{
                fontSize: 11.5,
                color: "#ffd98e",
                background: "rgba(242,201,76,.1)",
                border: "1px solid rgba(242,201,76,.35)",
                padding: "6px 9px",
                borderRadius: 0,
              }}
            >
              CurseForge のキーが未設定のため検索できません。Modrinth はそのまま使えます。
            </div>
          )}
          {/* 両方検索で片方だけ落ちたとき（結果自体は出ている） */}
          {warnings.length > 0 && !loading && !randomLoading && (
            <div
              style={{
                fontSize: 11,
                color: "#ffd98e",
                background: "rgba(242,201,76,.08)",
                border: "1px solid rgba(242,201,76,.3)",
                padding: "5px 9px",
                display: "flex",
                gap: 6,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <span>一部の配布元から取得できませんでした:</span>
              {warnings.map((w) => (
                <span key={w.provider} style={{ fontWeight: 700 }}>
                  {PROVIDER_META[w.provider].label}
                </span>
              ))}
              {warnings.some((w) => w.provider === "curseforge") && status && !cfReady && (
                <span>（CurseForge は API キー未設定のため失敗します）</span>
              )}
            </div>
          )}
          {error && (
            <div
              style={{
                fontSize: 11.5,
                color: "#ffb3aa",
                background: "rgba(224,80,63,.1)",
                border: "1px solid rgba(224,80,63,.35)",
                padding: "6px 9px",
                borderRadius: 0,
                lineHeight: 1.6,
              }}
            >
              {error.message}
            </div>
          )}
        </div>

        {/* 結果（条件が多いときでも必ず見えるよう最低高さを確保） */}
        <div
          ref={resultsRef}
          className="mc-scroll pack-add-results"
          style={{
            /* 余りを受け取り、足りなければ縮む。ただし最低 170px は残す */
            flex: "1 1 auto",
            minHeight: 170,
            overflowY: "auto",
            padding: 10,
            display: "grid",
            gap: 6,
            alignContent: "start",
          }}
        >
          {!loading && !result && !randomMode && (
            <div style={{ padding: "32px 18px", textAlign: "center", color: "var(--mc-dim)", display: "grid", gap: 6, justifyItems: "center" }}>
              <PixelIcon art="crafting-table" size={38} />
              <p style={{ margin: "6px 0 0", fontSize: 12.5 }}>
                人気のMODを読み込んでいます…
              </p>
              <p style={{ margin: 0, fontSize: 11 }}>
                出てこないときは MOD名で検索してください
              </p>
            </div>
          )}

          {randomMode && !randomLoading && randomHits.length === 0 && (
            <div style={{ padding: "32px 18px", textAlign: "center", color: "var(--mc-dim)", display: "grid", gap: 6, justifyItems: "center" }}>
              <PixelIcon art="dice" size={38} />
              <p style={{ margin: "6px 0 0", fontSize: 12.5 }}>
                種類を選ぶか「まわす」を押すと、条件に合うMODがランダムに出ます
              </p>
            </div>
          )}

          {loading && (
            <div style={{ display: "grid", gap: 6 }}>
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  style={{
                    height: 54,
                    borderRadius: 0,
                    background:
                      "linear-gradient(90deg, rgba(255,255,255,.03) 25%, rgba(255,255,255,.07) 50%, rgba(255,255,255,.03) 75%)",
                    backgroundSize: "200% 100%",
                    animation: "shimmer 1.3s infinite linear",
                    border: "1px solid var(--mc-line-soft)",
                  }}
                />
              ))}
              <style>{`@keyframes shimmer {0%{background-position:200% 0}100%{background-position:-200% 0}}`}</style>
            </div>
          )}

          {!loading && !randomLoading && result && hits.length === 0 && !randomMode && (
            <div style={{ padding: 24, textAlign: "center", color: "var(--mc-dim)", fontSize: 12.5 }}>
              該当するMODが見つかりませんでした
            </div>
          )}

          {hits.map((hit) => {
            const alreadyAdded = added.includes(hit.slug);
            const alreadyInPack = inPack.has(hit.slug.toLowerCase());
            const exists = existing.has(hit.slug.toLowerCase());
            /* パックの条件（バージョン/ローダー）に合わない MOD */
            const unfit = canMatchPack && !matchesPack(hit);
            return (
              <div
                key={`${hit.provider}-${hit.id}`}
                className="fade-in"
                style={{
                  display: "flex",
                  gap: 9,
                  padding: 8,
                  borderRadius: 0,
                  background: unfit ? "rgba(224,80,63,.06)" : "rgba(255,255,255,.022)",
                  border: `1px solid ${unfit ? "rgba(224,80,63,.35)" : "var(--mc-line-soft)"}`,
                  alignItems: "center",
                  opacity: unfit ? 0.72 : 1,
                }}
              >
                {hit.iconUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={hit.iconUrl}
                    alt=""
                    width={38}
                    height={38}
                    loading="lazy"
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 0,
                      objectFit: "cover",
                      border: "2px solid #0a0b0e",
                      boxShadow: "inset 0 0 0 1px rgba(255,255,255,.1)",
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <div className="mc-inset" style={{ width: 38, height: 38, display: "grid", placeItems: "center", flexShrink: 0 }}>
                    <PixelIcon art="cobblestone" size={22} />
                  </div>
                )}

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5 }}>{hit.title}</strong>
                    {alreadyInPack && (
                      <span className="mc-chip" style={{ fontSize: 9, color: "#ffd98e", background: "rgba(242,201,76,.12)" }}>
                        パック内
                      </span>
                    )}
                    {exists && !alreadyInPack && (
                      <span className="mc-chip" style={{ fontSize: 9, color: "var(--mc-dim)", background: "rgba(255,255,255,.05)" }}>
                        メモ済
                      </span>
                    )}
                    {unfit && (
                      <span
                        className="mc-chip"
                        style={{ fontSize: 9.5, color: "#ff9a8d", background: "rgba(224,80,63,.16)" }}
                        title={
                          packVersion && !hit.gameVersions.includes(packVersion)
                            ? `このMODは MC ${packVersion} に対応していません`
                            : `このMODは ${packLoader} に対応していません`
                        }
                      >
                        <span className="warn-tri" aria-hidden /> 非対応
                      </span>
                    )}
                    {autoSide && guesses[hit.slug] && (
                      <span
                        className="mc-chip"
                        title={guesses[hit.slug].reason}
                        style={{
                          fontSize: 9,
                          color: SIDE_COLOR[guesses[hit.slug].side],
                          background: hexToRgba(SIDE_COLOR[guesses[hit.slug].side], 0.12),
                        }}
                      >
                        ✨ {AUTO_SIDE_LABEL[guesses[hit.slug].side]}に追加済
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--mc-muted)", marginTop: 1 }} className="line-clamp-1">
                    {ja ? autoJa.get(hit.description) ?? hit.description : hit.description}
                  </div>
                  <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 3, alignItems: "center" }}>
                    <span style={{ fontSize: 10.5, color: "var(--mc-accent-deep)", fontWeight: 700 }}>
                      ↓ {formatDownloads(hit.downloads)}
                    </span>
                    {hit.loaders.slice(0, 3).map((l) => {
                      const isPackLoader = packLoader && l.toLowerCase() === packLoader.toLowerCase();
                      return (
                        <span
                          key={l}
                          className="mc-chip"
                          style={{
                            fontSize: 9.5,
                            color: isPackLoader ? "#8df08d" : "#9aa3b2",
                            background: isPackLoader ? "rgba(94,230,94,.14)" : "rgba(255,255,255,.05)",
                          }}
                        >
                          {l}
                        </span>
                      );
                    })}
                    {hit.gameVersions.length > 0 && (
                      <span
                        style={{
                          fontSize: 10,
                          fontFamily: "var(--font-pixel)",
                          color:
                            packVersion && hit.gameVersions.includes(packVersion)
                              ? "#8df08d"
                              : "var(--mc-dim)",
                          whiteSpace: "nowrap",
                        }}
                        title={hit.gameVersions.slice(0, 8).join(", ")}
                      >
                        {hit.gameVersions[0]}
                        {hit.gameVersions.length > 1 && ` +${hit.gameVersions.length - 1}`}
                      </span>
                    )}
                    <ProviderBadge provider={hit.provider} size="sm" />
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 3, flexShrink: 0 }}>
                  {(autoSide ? [PACK_SIDES.find((s) => s.id === side)!] : PACK_SIDES.filter((s) => s.id === side)).map((s) => (
                    <button
                      key={s.id}
                      className="mc-btn mc-btn-sm"
                      onClick={() => void addHit(hit)}
                      disabled={busyId === hit.id || alreadyInPack}
                      style={{
                        fontSize: 11,
                        minWidth: 96,
                        ...(alreadyInPack
                          ? { color: "var(--mc-dim)" }
                          : { background: SIDE_COLOR[s.id], borderColor: SIDE_COLOR[s.id], color: "#0b0d12" }),
                      }}
                    >
                      {busyId === hit.id
                        ? "追加中…"
                        : alreadyInPack
                          ? "✓ パック内"
                          : autoSide
                            ? "＋ 自動で追加"
                            : `＋ ${s.short}へ`}
                    </button>
                  ))}
                  {alreadyAdded && !alreadyInPack && (
                    <span style={{ fontSize: 9.5, color: "#6ee86e", textAlign: "center" }}>
                      ✓ 追加しました
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {!loading && !randomMode && result && hits.length > 0 && (
            <div style={{ textAlign: "center", fontSize: 10.5, color: "var(--mc-dim)", padding: "6px 0" }}>
              {q.trim()
                ? `全 ${result.total.toLocaleString()} 件中 ${hits.length} 件表示（キーワードを変えて絞り込めます）`
                : `人気のMOD ${hits.length} 件（MOD名で検索すると絞り込めます）`}
            </div>
          )}

          {randomMode && randomHits.length > 0 && (
            <div style={{ display: "flex", gap: 8, justifyContent: "center", padding: "4px 0" }}>
              <button className="mc-btn mc-btn-sm" onClick={() => void rollRandom()} disabled={randomLoading}>
                <PixelIcon art="dice" size={12} /> 別の顔ぶれ
              </button>
            </div>
          )}
        </div>

        {/* フッター */}
        <div
          style={{
            padding: "7px 14px",
            borderTop: "1px solid var(--mc-line)",
            fontSize: 11,
            color: "var(--mc-dim)",
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
            alignItems: "center",
            background: "rgba(0,0,0,.18)",
          }}
        >
          <span>
            追加先: <strong style={{ color: SIDE_COLOR[side] }}>
              {PACK_SIDES.find((s) => s.id === side)?.label}
            </strong>
          </span>
          <span style={{ flex: 1 }} />
          <span>追加した MOD は「MOD メモ」にも保存されます</span>
          <button className="mc-btn mc-btn-sm" onClick={onClose}>
            完了
          </button>
        </div>
      </div>
    </div>
  );
}
