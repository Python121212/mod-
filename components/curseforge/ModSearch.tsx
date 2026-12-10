"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATEGORY_ICONS } from "@/lib/pixelarts";
import {
  ClientApiError,
  fetchModDetail,
  fetchStatus,
  fetchSuggest,
  searchMods,
  type ProviderChoice,
  type ProviderStatus,
} from "@/lib/api/client";
import type {
  ApiModDetail,
  ApiProvider,
  ApiSearchHit,
  ApiSearchResult,
} from "@/lib/api/types";
import { formatDownloads } from "@/lib/api/types";
import {
  categoryMeta,
  type LoaderId,
  type ModCategory,
  type ModDependency,
  type ModEntry,
} from "@/lib/types";
import { MC_VERSION_GROUPS, versionMatches } from "@/lib/mcversions";
import { useDebounced } from "@/lib/useDebounced";
import { detailToEntry, guessCategory } from "@/lib/api/toEntry";
import { hexToRgba, uid } from "@/lib/utils";
import { PixelIcon } from "../PixelIcon";
import { useI18n } from "@/lib/i18n";
import { LOADERS, MOD_CATEGORIES } from "@/lib/types";
import { ProviderBadge, PROVIDER_META } from "./ProviderBadge";
import { ProviderToggle, providerChoiceLabel } from "./ProviderToggle";
import { DepTree, type DepNode } from "./DepTree";
import { ModGallery } from "../ModGallery";
import { TranslateBlock } from "../TranslateBlock";
import { useAutoTranslateJa } from "../useAutoTranslateJa";

const LOADER_OPTIONS = [
  { id: "any", ja: "すべて", en: "All" },
  ...LOADERS.filter((l) => l.id !== "vanilla").map((l) => ({ id: l.id, ja: l.label, en: l.label })),
];

const SORT_OPTIONS = [
  { id: "relevance", ja: "関連度順", en: "Relevance" },
  { id: "downloads", ja: "DL数順", en: "Downloads" },
  { id: "updated", ja: "更新が新しい順", en: "Recently updated" },
  { id: "follows", ja: "フォロワー順", en: "Followers" },
];

const QUICK_QUERIES = ["sodium", "create", "jei", "iris", "lithium", "fabric api"];

export { detailToEntry, guessCategory };

type Props = {
  open: boolean;
  onClose: () => void;
  onImport: (entry: ModEntry) => void;
  existingIds: string[];
  /** 一覧画面の検索語を引き継ぐ */
  initialQuery?: string;
};

export function ModSearch({ open, onClose, onImport, existingIds, initialQuery }: Props) {
  const { t, locale } = useI18n();
  const [provider, setProvider] = useState<ProviderChoice>("both");
  const [q, setQ] = useState("");
  const [loader, setLoader] = useState("any");
  const [version, setVersion] = useState("any");
  const [sort, setSort] = useState("relevance");
  const [result, setResult] = useState<ApiSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  /** 両方検索で片方だけ失敗したときの通知 */
  const [warnings, setWarnings] = useState<{ provider: ApiProvider; message: string }[]>([]);
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [selected, setSelected] = useState<ApiSearchHit | null>(null);
  const [detail, setDetail] = useState<ApiModDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [imported, setImported] = useState<string[]>([]);
  const [cfIdInput, setCfIdInput] = useState("");
  /** 説明文の自動翻訳（日本語表示のとき既定ON。英語が読みたい人はOFFにできる） */
  const [autoTranslate, setAutoTranslate] = useState(true);
  const [cfIdLoading, setCfIdLoading] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [suggestions, setSuggestions] = useState<
    { provider: ApiProvider; id: string; slug: string; title: string; iconUrl: string | null; downloads: number; loaders: string[] }[]
  >([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [activeSuggest, setActiveSuggest] = useState(-1);
  const debouncedQ = useDebounced(q, 320);

  /**
   * CurseForge はキーをエンドポイント単位で承認するため、/mods/search だけ
   * 403 になるキーがある。その場合でも /mods/{id} は通るので、
   * 数字のプロジェクトIDから詳細を引ける逃げ道を用意する
   *（例: JEI = 238222 / Create = 328085）。
   */
  const lookupCfById = useCallback(async () => {
    const raw = cfIdInput.trim();
    const id = raw.replace(/[^0-9]/g, "");
    if (!id) return;
    setCfIdLoading(true);
    setError(null);
    try {
      const d = await fetchModDetail("curseforge", id);
      setResult({
        hits: [{ ...d, provider: "curseforge" }],
        total: 1,
        offset: 0,
        limit: 1,
        provider: "curseforge",
      });
      setSelected(d);
      setDetail(d);
      setDetailError(null);
    } catch (err) {
      setResult(null);
      setError({
        message: (err as ClientApiError).message ?? "IDからの取得に失敗しました",
        code: (err as ClientApiError).code,
      });
    } finally {
      setCfIdLoading(false);
    }
  }, [cfIdInput]);

  const cfReady = status?.curseforge.configured ?? false;

  /* 起動時にプロバイダ設定を確認 */
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    fetchStatus(ctrl.signal)
      .then(setStatus)
      .catch(() => setStatus(null));
    return () => ctrl.abort();
  }, [open]);

  /* Esc で閉じる */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  /* 入力補完（実データから上位6件） */
  useEffect(() => {
    if (!open || !showSuggest) return;
    if (debouncedQ.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const ctrl = new AbortController();
    fetchSuggest({ q: debouncedQ.trim(), provider, signal: ctrl.signal })
      .then(setSuggestions)
      .catch(() => {
        /* 補完は失敗しても無視 */
      });
    return () => ctrl.abort();
  }, [debouncedQ, provider, open, showSuggest]);

  const runSearch = useCallback(
    async (opts: { offset?: number; append?: boolean } = {}, queryOverride?: string) => {
      requestRef.current?.abort();
      const ctrl = new AbortController();
      requestRef.current = ctrl;
      setLoading(true);
      setError(null);
      try {
        const res = await searchMods({
          q: queryOverride ?? q,
          provider,
          loader,
          version,
          sort,
          /* 両方検索は配布元をまたぐためページングしない（1ページ目のみ） */
          offset: provider === "both" ? 0 : opts.offset ?? 0,
          limit: 20,
          signal: ctrl.signal,
        });
        setResult((prev) =>
          opts.append && prev && prev.provider === res.provider
            ? { ...res, hits: [...prev.hits, ...res.hits] }
            : res
        );
        setWarnings(res.warnings ?? []);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        const e = err as ClientApiError;
        setError({ message: e.message ?? "検索に失敗しました", code: e.code });
        setWarnings([]);
        if (!opts.append) setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [q, provider, loader, version, sort]
  );

  /* オープン時：引き継いだ検索語があればそれで検索、無ければ人気MODを取得 */
  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setDetail(null);
    setDetailError(null);
    const seed = initialQuery?.trim();
    if (seed) {
      setQ(seed);
      void runSearch({ offset: 0 }, seed);
    } else {
      void runSearch({ offset: 0 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, provider]);

  const openDetail = async (hit: ApiSearchHit) => {
    setSelected(hit);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const d = await fetchModDetail(hit.provider, hit.id);
      setDetail(d);
    } catch (err) {
      setDetailError((err as ClientApiError).message ?? "詳細の取得に失敗しました");
    } finally {
      setDetailLoading(false);
    }
  };

  /** 任意のクエリで検索（クイック検索用） */
  const runSearchWith = useCallback(
    async (query: string, opts: { offset?: number } = {}) => {
      await runSearch(opts, query);
    },
    [runSearch]
  );

  /** 補完から選んだMODを直接詳細オープン */
  const pickSuggestion = useCallback(
    async (sg: { provider: ApiProvider; id: string; slug: string; title: string; iconUrl: string | null; downloads: number; loaders: string[] }) => {
      const hit: ApiSearchHit = {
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
      };
      await openDetail(hit);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const alreadySaved = useMemo(
    () => new Set(existingIds.map((s) => s.toLowerCase())),
    [existingIds]
  );

  const hits = result?.hits ?? [];
  const total = result?.total ?? 0;

  /* 一覧の説明文も日本語に（画面に出ている分だけ、少しずつ） */
  const ja = locale === "ja";
  const hitTexts = useMemo(() => hits.map((h) => h.description).filter(Boolean), [hits]);
  const auto = useAutoTranslateJa(hitTexts, open && ja && autoTranslate);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("search.title")}
      className="search-modal-root"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 65,
        background: "rgba(5,7,10,.8)",
        backdropFilter: "blur(3px)",
        display: "grid",
        placeItems: "center",
        padding: 12,
      }}
    >
      <div
        className="mc-panel pop-in search-modal-panel"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: "min(1080px, 100%)",
          height: "min(86vh, 900px)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* ヘッダー */}
        <div
          className="search-modal-header"
          style={{
            display: "flex",
            gap: 10,
            alignItems: "center",
            padding: "12px 14px",
            borderBottom: "1px solid var(--mc-line)",
            flexWrap: "wrap",
            background: "linear-gradient(180deg, rgba(255,255,255,.05), transparent)",
          }}
        >
          <PixelIcon art="comparator" size={26} />
          <div style={{ flex: 1, minWidth: 160 }}>
            <h2 className="font-pixel" style={{ margin: 0, fontSize: 16, lineHeight: 1.25 }}>
              {t("search.title")}
            </h2>
            <p className="search-modal-sub" style={{ margin: 0, fontSize: 11.5, color: "var(--mc-dim)" }}>
              {t("search.subtitle")}
            </p>
          </div>

          {ja && (
            <button
              className={`mc-btn mc-btn-sm ${autoTranslate ? "mc-btn-primary" : ""}`}
              onClick={() => setAutoTranslate((v) => !v)}
              aria-pressed={autoTranslate}
              title={
                autoTranslate
                  ? "説明文を自動で日本語に翻訳しています（クリックで原文のまま表示）"
                  : "説明文を英語のまま表示しています（クリックで日本語に翻訳）"
              }
              style={{ fontSize: 11, whiteSpace: "nowrap" }}
            >
              {autoTranslate ? "訳 日本語" : "訳 原文"}
            </button>
          )}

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
            ja={locale === "ja"}
          />

          <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} aria-label={t("common.close")}>
            ✕
          </button>
        </div>

        {/* 検索条件 */}
        <div className="search-modal-body" style={{ padding: "10px 14px", display: "grid", gap: 8, borderBottom: "1px solid var(--mc-line-soft)" }}>
          {/* 検索ボックス + 補完 */}
          <div style={{ position: "relative" }}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setShowSuggest(false);
                void runSearch({ offset: 0 });
              }}
              className="search-form"
              style={{ display: "flex", gap: 6 }}
            >
              <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
                <span
                  aria-hidden
                  style={{
                    position: "absolute",
                    left: 9,
                    top: "50%",
                    transform: "translateY(-50%)",
                    display: "inline-flex",
                    opacity: 0.85,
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
                  onBlur={() => setTimeout(() => setShowSuggest(false), 130)}
                  onKeyDown={(e) => {
                    if (!showSuggest || suggestions.length === 0) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setActiveSuggest((i) => (i + 1) % suggestions.length);
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setActiveSuggest((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
                    } else if (e.key === "Enter" && activeSuggest >= 0) {
                      e.preventDefault();
                      const pick = suggestions[activeSuggest];
                      setQ(pick.title);
                      setShowSuggest(false);
                      void pickSuggestion(pick);
                    } else if (e.key === "Escape") {
                      setShowSuggest(false);
                    }
                  }}
                  placeholder={
                    provider === "modrinth"
                      ? t("search.placeholder")
                      : locale === "ja"
                      ? "MOD名で検索（例: jei / twilight forest）"
                      : "Search mods (e.g. jei / twilight forest)"
                  }
                  aria-label={t("search.whatIsModName")}
                  aria-autocomplete="list"
                  aria-expanded={showSuggest && suggestions.length > 0}
                  style={{ paddingLeft: 32, fontSize: 15 }}
                  autoFocus
                />
                {q && (
                  <button
                    type="button"
                    onClick={() => {
                      setQ("");
                      setSuggestions([]);
                      inputRef.current?.focus();
                    }}
                    aria-label={t("search.clearInput")}
                    style={{
                      position: "absolute",
                      right: 6,
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      color: "var(--mc-dim)",
                      cursor: "pointer",
                      fontSize: 15,
                      padding: 4,
                      lineHeight: 1,
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
              <button
                className="mc-btn mc-btn-primary search-submit"
                type="submit"
                disabled={loading}
                style={{ minWidth: 76 }}
              >
                {loading ? t("common.searching") : t("common.search")}
              </button>
            </form>

            {/* 入力補完ドロップダウン */}
            {showSuggest && suggestions.length > 0 && (
              <div
                className="mc-panel pop-in"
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
                  maxHeight: 300,
                  overflowY: "auto",
                }}
              >
                {suggestions.map((sg, i) => (
                  <button
                    key={`${sg.provider}-${sg.id}`}
                    role="option"
                    aria-selected={i === activeSuggest}
                    onMouseEnter={() => setActiveSuggest(i)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setQ(sg.title);
                      setShowSuggest(false);
                      void pickSuggestion(sg);
                    }}
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      textAlign: "left",
                      padding: "6px 8px",
                      borderRadius: 3,
                      border: "none",
                      cursor: "pointer",
                      background: i === activeSuggest ? "rgba(110,232,110,.13)" : "transparent",
                      color: "inherit",
                      font: "inherit",
                      width: "100%",
                    }}
                  >
                    <ModIcon url={sg.iconUrl} alt={sg.title} size={24} />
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
                <div style={{ fontSize: 10, color: "var(--mc-dim)", padding: "2px 8px 4px" }}>
                  {t("search.suggestHint")}
                </div>
              </div>
            )}
          </div>

          {/* フィルタ行 */}
          <div className="search-filters" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <select
              value={loader}
              onChange={(e) => setLoader(e.target.value)}
              style={{ width: "auto", minWidth: 96, fontSize: 12.5 }}
              aria-label={t("search.loaderLabel")}
            >
              {LOADER_OPTIONS.map((l) => (
                <option key={l.id} value={l.id}>
                  {locale === "ja" ? `ローダー: ${l.ja}` : `${t("search.loaderLabel")}: ${l.en}`}
                </option>
              ))}
            </select>

            <select
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              style={{ width: "auto", fontFamily: "var(--font-pixel)", fontSize: 12 }}
              aria-label={t("search.versionLabel")}
            >
              <option value="any">
                {locale === "ja" ? "Ver: すべて" : "Ver: All"}
              </option>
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
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              style={{ width: "auto", fontSize: 12.5 }}
              aria-label={t("search.sortLabel")}
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {locale === "ja" ? o.ja : o.en}
                </option>
              ))}
            </select>

            {(loader !== "any" || version !== "any" || sort !== "relevance") && (
              <button
                className="mc-btn mc-btn-ghost mc-btn-sm"
                type="button"
                onClick={() => {
                  setLoader("any");
                  setVersion("any");
                  setSort("relevance");
                }}
                title="絞り込みを解除"
              >
                ✕ {t("filter.clearConditions")}
              </button>
            )}

            <div style={{ flex: 1 }} />

            {result && (
              <span className="search-hitcount" style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
                <strong style={{ color: "var(--mc-text)" }}>{total.toLocaleString()}</strong>{" "}
                {locale === "ja" ? "件ヒット" : "results"}
              </span>
            )}
          </div>

          {/* クイック検索（未入力時） */}
          {!q && !result && (
            <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>{t("search.popular")}</span>
              {QUICK_QUERIES.map((qq) => (
                <button
                  key={qq}
                  className="mc-btn mc-btn-sm"
                  type="button"
                  onClick={() => {
                    setQ(qq);
                    setShowSuggest(false);
                    void runSearchWith(qq, { offset: 0 });
                  }}
                  style={{ fontSize: 11.5 }}
                >
                  {qq}
                </button>
              ))}
            </div>
          )}

          {provider === "curseforge" && status && !cfReady && (
            <Banner tone="warn">
              CurseForge の環境変数 <code>CURSEFORGE_API_KEY</code> が未設定です。Vercel の
              Settings → Environment Variables で設定して再デプロイすると検索できます。
              （キー不要の Modrinth はそのまま使えます）
            </Banner>
          )}

          {/* 両方検索で片方だけ落ちたときの控えめな通知（結果自体は出ている） */}
          {!loading && warnings.length > 0 && !error && (
            <div
              style={{
                fontSize: 11,
                color: "#ffd98e",
                background: "rgba(242,201,76,.08)",
                border: "1px solid rgba(242,201,76,.3)",
                padding: "5px 9px",
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <span>{locale === "ja" ? "一部の配布元から取得できませんでした:" : "Some sources failed:"}</span>
              {warnings.map((w) => (
                <span key={w.provider} style={{ fontWeight: 700 }}>
                  {PROVIDER_META[w.provider].label}
                </span>
              ))}
              {warnings.some((w) => w.provider === "curseforge") &&
                status &&
                !status.curseforge.configured &&
                (locale === "ja"
                  ? "（CurseForge は API キー未設定のため常に失敗します）"
                  : "(CurseForge has no API key set)")}
            </div>
          )}

          {error && (
            <Banner tone={error.code === "missing_api_key" ? "warn" : "error"}>
              {error.code === "internal_error" && locale === "en"
                ? "Search failed unexpectedly. This can happen when the provider is unreachable — try again in a moment."
                : error.code === "missing_api_key" && locale === "en"
                ? "The CURSEFORGE_API_KEY environment variable is not set. Modrinth works without a key."
                : error.message}
            </Banner>
          )}

          {/* 検索APIだけ未承認のキー向けの逃げ道（詳細APIは通る） */}
          {provider === "curseforge" && cfReady && error?.code === "bad_api_key" && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "8px 10px",
                borderRadius: 6,
                border: "1px dashed var(--mc-line)",
                background: "rgba(255,255,255,.02)",
                fontSize: 12,
                flexWrap: "wrap",
              }}
            >
              <span style={{ color: "var(--mc-dim)" }}>
                IDで直接取得（検索API未承認でも詳細は取れます）
              </span>
              <input
                value={cfIdInput}
                onChange={(e) => setCfIdInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void lookupCfById();
                  }
                }}
                inputMode="numeric"
                placeholder="例: 238222 (JEI)"
                style={{ width: 130, fontSize: 12.5, padding: "4px 8px" }}
                aria-label="CurseForge プロジェクトID"
              />
              <button
                className="mc-btn mc-btn-sm"
                type="button"
                onClick={() => void lookupCfById()}
                disabled={cfIdLoading || !cfIdInput.trim()}
              >
                {cfIdLoading ? "取得中…" : "取得"}
              </button>
            </div>
          )}
        </div>

        {/* 結果 + 詳細 */}
        <div className="search-split" style={{ flex: 1, display: "flex", minHeight: 0 }}>
          {/* 左：検索結果 */}
          <div
            className="mc-scroll search-results"
            style={{
              flex: "1 1 46%",
              overflowY: "auto",
              borderRight: "1px solid var(--mc-line)",
              padding: 10,
              display: "grid",
              gap: 6,
              alignContent: "start",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, color: "var(--mc-dim)" }}>
              <span style={{ fontWeight: 700, color: "var(--mc-muted)" }}>
                {providerChoiceLabel(provider, locale === "ja")}
              </span>
              {result ? (
                <span>
                  {locale === "ja"
                    ? `全 ${total.toLocaleString()} 件中 ${hits.length} 件表示`
                    : `${hits.length} ${t("search.showingOf")} ${total.toLocaleString()}`}
                </span>
              ) : (
                <span>{loading ? t("common.loading") : t("search.searchPrompt")}</span>
              )}
            </div>

            {loading && hits.length === 0 && <SkeletonList />}

            {/* 何も検索していないときのガイド */}
            {!loading && !result && (
              <div
                style={{
                  padding: "28px 18px",
                  textAlign: "center",
                  color: "var(--mc-dim)",
                  display: "grid",
                  gap: 6,
                  justifyItems: "center",
                }}
              >
                <PixelIcon art="crafting-table" size={40} />
                <p style={{ margin: "6px 0 0", fontSize: 12.5 }}>
                  {t("search.emptyGuide")}
                </p>
                <p style={{ margin: 0, fontSize: 11.5 }}>
                  {t("search.emptyGuide2")}
                </p>
              </div>
            )}

            {!loading && hits.length === 0 && result && (
              <div style={{ padding: 24, textAlign: "center", color: "var(--mc-dim)", fontSize: 12.5 }}>
                <p style={{ margin: "0 0 8px" }}>{t("search.noResults")}</p>
                <button
                  className="mc-btn mc-btn-sm"
                  onClick={() => {
                    setLoader("any");
                    setVersion("any");
                    void runSearch({ offset: 0 });
                  }}
                >
                  {t("search.clearAndRetry")}
                </button>
              </div>
            )}

            {hits.map((hit) => {
              const active = selected?.provider === hit.provider && selected?.id === hit.id;
              const saved = alreadySaved.has(hit.slug.toLowerCase());
              return (
                <button
                  key={`${hit.provider}-${hit.id}`}
                  onClick={() => void openDetail(hit)}
                  className="fade-in mc-result-row"
                  aria-current={active}
                  style={{
                    textAlign: "left",
                    display: "flex",
                    gap: 9,
                    padding: 8,
                    borderRadius: 4,
                    background: active ? "rgba(110,232,110,.13)" : "rgba(255,255,255,.03)",
                    border: `1px solid ${active ? "rgba(110,232,110,.7)" : "var(--mc-line-soft)"}`,
                    borderLeft: `4px solid ${active ? "var(--mc-accent)" : "transparent"}`,
                    boxShadow: active ? "inset 0 0 0 1px rgba(110,232,110,.2)" : undefined,
                    cursor: "pointer",
                    color: "inherit",
                    font: "inherit",
                    transition: "background .12s ease, border-color .12s ease",
                  }}
                >
                  <ModIcon url={hit.iconUrl} alt={hit.title} size={44} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 15.5, lineHeight: 1.3 }}>{hit.title}</strong>
                      {saved && (
                        <span
                          className="mc-chip"
                          style={{ fontSize: 10.5, color: "#8dff8d", background: "rgba(110,232,110,.16)" }}
                        >
                          {t("search.saved")}
                        </span>
                      )}
                      {hit.followers > 0 && (
                        <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>
                          ★ {formatDownloads(hit.followers)}
                        </span>
                      )}
                    </div>
                    <div
                      style={{ fontSize: 12.5, lineHeight: 1.55, color: "var(--mc-muted)", marginTop: 3 }}
                      className="line-clamp-2"
                    >
                      {ja && autoTranslate ? auto.get(hit.description) ?? hit.description : hit.description}
                    </div>
                    <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 6, alignItems: "center" }}>
                      <span
                        style={{
                          fontSize: 11.5,
                          color: "#8df08d",
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                        }}
                      >
                        ↓ {formatDownloads(hit.downloads)}
                      </span>
                      {hit.loaders.slice(0, 3).map((l) => (
                        <span
                          key={l}
                          className="mc-chip"
                          style={{ fontSize: 10.5, color: "#c2c9d4", background: "rgba(255,255,255,.07)" }}
                        >
                          {l}
                        </span>
                      ))}
                      {hit.gameVersions.length > 0 && (
                        <span
                          style={{
                            fontSize: 11,
                            color: "var(--mc-dim)",
                            fontFamily: "var(--font-pixel)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {hit.gameVersions[0]}
                          {hit.gameVersions.length > 1 && ` +${hit.gameVersions.length - 1}`}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}

            {hits.length > 0 && result && hits.length < Math.min(total, 100) && (
              <button
                className="mc-btn mc-btn-sm"
                disabled={loading}
                onClick={() => void runSearch({ offset: hits.length, append: true })}
              >
                {loading
                  ? t("common.loading")
                  : locale === "ja"
                  ? `もっと見る（残り ${(Math.min(total, 100) - hits.length).toLocaleString()} 件）`
                  : `${t("common.more")} (${(Math.min(total, 100) - hits.length).toLocaleString()} ${t("search.remaining")})`}
              </button>
            )}
          </div>

          {/* 右：詳細（スマホでは選択時に全画面で重なる） */}
          <div
            className={`mc-scroll search-detail${selected ? " is-open" : ""}`}
            style={{ flex: "1 1 54%", overflowY: "auto", padding: 14 }}
          >
            <div className="search-detail-bar">
              <button
                className="mc-btn mc-btn-sm mc-btn-ghost"
                type="button"
                onClick={() => setSelected(null)}
                aria-label={locale === "ja" ? "一覧へ戻る" : "Back to results"}
              >
                ← {locale === "ja" ? "戻る" : "Back"}
              </button>
              <span style={{ fontSize: 12, color: "var(--mc-dim)", flex: 1, minWidth: 0 }} className="line-clamp-1">
                {selected?.title ?? ""}
              </span>
            </div>
            {!selected && (
              <div style={{ display: "grid", placeItems: "center", height: "100%", color: "var(--mc-dim)", textAlign: "center", padding: 20 }}>
                <div style={{ maxWidth: 340, display: "grid", justifyItems: "center", gap: 10 }}>
                  <PixelIcon art="book" size={52} />
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "var(--mc-muted)" }}>
                    {t("search.pickForDetail")}
                  </p>
                  <div
                    style={{
                      display: "grid",
                      gap: 7,
                      textAlign: "left",
                      width: "100%",
                      marginTop: 4,
                      padding: "12px 14px",
                      background: "rgba(0,0,0,.22)",
                      border: "1px solid var(--mc-line-soft)",
                    }}
                  >
                    {[
                      t("search.hintPick"),
                      t("search.hintImport"),
                      t("search.hintDep"),
                    ].map((line, i) => (
                      <div
                        key={i}
                        style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12, lineHeight: 1.6 }}
                      >
                        <span style={{ color: "var(--mc-accent)", fontWeight: 700, flex: "0 0 auto" }}>
                          {i + 1}.
                        </span>
                        <span>{line}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {selected && detailLoading && <SkeletonDetail />}

            {selected && !detailLoading && detailError && (
              <Banner tone="error">{detailError}</Banner>
            )}

            {selected && detail && (
              <DetailPanel
                detail={detail}
                autoTranslate={autoTranslate}
                onImport={(entry, extra) => {
                  onImport(entry);
                  extra.forEach((e) => onImport(e));
                  setImported((prev) => [...prev, entry.modId, ...extra.map((e) => e.modId)]);
                }}
                imported={imported.includes(detail.slug)}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ModIcon({ url, alt, size = 38 }: { url: string | null; alt: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <div
        className="mc-inset"
        style={{ width: size, height: size, display: "grid", placeItems: "center", flexShrink: 0 }}
      >
        <PixelIcon art="cobblestone" size={Math.round(size * 0.58)} />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      style={{
        width: size,
        height: size,
        objectFit: "cover",
        borderRadius: 3,
        border: "1px solid var(--mc-line)",
        imageRendering: "pixelated",
        flexShrink: 0,
        background: "#000",
      }}
    />
  );
}

function Banner({ children, tone }: { children: React.ReactNode; tone: "warn" | "error" | "info" }) {
  const colors = {
    warn: { fg: "#ffd98e", bg: "rgba(242,201,76,.1)", bd: "rgba(242,201,76,.35)" },
    error: { fg: "#ffb3aa", bg: "rgba(224,80,63,.1)", bd: "rgba(224,80,63,.35)" },
    info: { fg: "#a8d6ff", bg: "rgba(74,165,232,.1)", bd: "rgba(74,165,232,.35)" },
  }[tone];
  return (
    <div
      style={{
        fontSize: 12,
        color: colors.fg,
        background: colors.bg,
        border: `1px solid ${colors.bd}`,
        padding: "7px 10px",
        borderRadius: 3,
        lineHeight: 1.6,
      }}
    >
      {children}
    </div>
  );
}

function SkeletonList() {
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {Array.from({ length: 5 }).map((_, i) => (
        <div
          key={i}
          style={{
            height: 62,
            borderRadius: 4,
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
  );
}

function SkeletonDetail() {
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 10 }}>
        <div style={{ width: 52, height: 52, background: "rgba(255,255,255,.06)", borderRadius: 4 }} />
        <div style={{ flex: 1, display: "grid", gap: 6 }}>
          <div style={{ height: 18, width: "55%", background: "rgba(255,255,255,.07)", borderRadius: 3 }} />
          <div style={{ height: 12, width: "85%", background: "rgba(255,255,255,.05)", borderRadius: 3 }} />
        </div>
      </div>
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} style={{ height: 12, background: "rgba(255,255,255,.04)", borderRadius: 3 }} />
      ))}
    </div>
  );
}

/**
 * 詳細画面の短い説明文。日本語表示では自動で翻訳し、原文とも切り替えられる。
 * 翻訳がまだ／失敗したときは原文を出す（空欄にしない）。
 */
function DetailSummary({
  text,
  ja,
  autoTranslate,
}: {
  text: string;
  ja: boolean;
  autoTranslate: boolean;
}) {
  const [showSource, setShowSource] = useState(false);
  const auto = useAutoTranslateJa([text], ja && autoTranslate);
  const translated = auto.get(text);

  return (
    <div style={{ display: "grid", gap: 4 }}>
      <p style={{ margin: 0, fontSize: 13.5, color: "var(--mc-muted)", lineHeight: 1.75 }}>
        {ja && autoTranslate && !showSource ? translated ?? text : text}
      </p>
      {ja && autoTranslate && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <div className="mc-seg" role="group" aria-label="表示言語">
            <button className="mc-seg-btn" aria-pressed={showSource} onClick={() => setShowSource(true)}>
              原文
            </button>
            <button className="mc-seg-btn" aria-pressed={!showSource} onClick={() => setShowSource(false)}>
              日本語訳
            </button>
          </div>
          {!translated && !showSource && (
            <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>翻訳しています…</span>
          )}
          {translated && !showSource && (
            <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>自動翻訳</span>
          )}
        </div>
      )}
    </div>
  );
}

function DetailPanel({
  detail,
  onImport,
  imported,
  autoTranslate,
}: {
  detail: ApiModDetail;
  onImport: (entry: ModEntry, extra: ModEntry[]) => void;
  imported: boolean;
  autoTranslate: boolean;
}) {
  const [category, setCategory] = useState<ModCategory>(guessCategory(detail.categories));
  const [installed, setInstalled] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [note, setNote] = useState("");
  const { locale } = useI18n();
  const ja = locale === "ja";

  /* --- 依存関係の自動解析（ファイルツリー） --- */
  const [depRoot, setDepRoot] = useState<{
    provider: string;
    id: string;
    slug: string;
    title: string;
    iconUrl: string | null;
    loaders: string[];
    gameVersions: string[];
    categories: string[];
  } | null>(null);
  const [depNodes, setDepNodes] = useState<DepNode[]>([]);
  const [depCounts, setDepCounts] = useState({ required: 0, optional: 0, incompatible: 0 });
  const [depLoading, setDepLoading] = useState(false);
  const [selectedDeps, setSelectedDeps] = useState<Set<string>>(new Set());
  const [selectedChildren, setSelectedChildren] = useState<Set<string>>(new Set());

  useEffect(() => {
    setCategory(guessCategory(detail.categories));
    setInstalled(false);
    setFavorite(false);
    setNote("");
    setDepRoot(null);
    setDepNodes([]);
    setSelectedDeps(new Set());
    setSelectedChildren(new Set());
  }, [detail.id, detail.categories]);

  /* 詳細を開いたら依存を解決し、必須依存は既定で選択する */
  useEffect(() => {
    const ctrl = new AbortController();
    setDepLoading(true);
    fetch(`/api/mc/deps?provider=${detail.provider}&id=${encodeURIComponent(detail.slug)}&depth=1`, {
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          d: {
            root: NonNullable<typeof depRoot>;
            deps: DepNode[];
            counts: typeof depCounts;
          } | null
        ) => {
          if (!d) return;
          setDepRoot(d.root);
          setDepNodes(d.deps ?? []);
          setDepCounts(d.counts ?? { required: 0, optional: 0, incompatible: 0 });
          /* 必須は自動選択、任意は手動 */
          const key = (n: DepNode) => n.slug ?? n.refId ?? n.name.toLowerCase();
          setSelectedDeps(
            new Set((d.deps ?? []).filter((n) => n.kind === "required").map(key))
          );
        }
      )
      .catch(() => {
        /* 解析失敗は静かに（手動で追加できる） */
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setDepLoading(false);
      });
    return () => ctrl.abort();
  }, [detail.id, detail.provider, detail.slug]);

  /** 依存ノード → メモエントリ（自動追加用） */
  const depToEntry = (n: DepNode): ModEntry => {
    const nowIso = new Date().toISOString();
    const dd = n.detail;
    return {
      id: uid("mod"),
      name: dd?.title ?? n.name,
      modId: dd?.slug ?? n.slug ?? n.name.toLowerCase().replace(/\s+/g, "-"),
      loader: (dd?.loaders ?? []).filter((l): l is LoaderId =>
        LOADERS.some((x) => x.id === l)
      ),
      mcVersions: dd?.gameVersions ?? [],
      category: guessCategory(dd?.categories ?? []),
      summary: dd?.description?.slice(0, 160) ?? "依存MODとして自動追加",
      memo: `[依存MOD] ${detail.title} の必須依存として自動追加
${dd?.description ?? ""}`.trim(),
      dependencies: [],
      compatible: [],
      conflicts: [],
      links: n.url ? [{ label: "依存元", url: n.url }] : [],
      installed: false,
      favorite: false,
      config: "",
      tags: ["依存MOD"],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  };

  const extraEntries = useMemo(() => {
    const list: ModEntry[] = [];
    for (const n of depNodes) {
      const key = n.slug ?? n.refId ?? n.name.toLowerCase();
      if (selectedDeps.has(key)) list.push(depToEntry(n));
      for (const c of n.children ?? []) {
        const ck = `${key}/${c.slug ?? c.refId ?? c.name.toLowerCase()}`;
        if (selectedChildren.has(ck)) list.push(depToEntry(c));
      }
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depNodes, selectedDeps, selectedChildren, detail.title]);

  const requiredDeps = useMemo(
    () => dedupe(detail.versions.flatMap((v) => v.dependencies).filter((d) => d.type === "required")),
    [detail.versions]
  );
  const optionalDeps = useMemo(
    () => dedupe(detail.versions.flatMap((v) => v.dependencies).filter((d) => d.type === "optional")),
    [detail.versions]
  );
  const incompatibleDeps = useMemo(
    () => dedupe(detail.versions.flatMap((v) => v.dependencies).filter((d) => d.type === "incompatible")),
    [detail.versions]
  );
  const latest = detail.versions[0];
  const catMeta = categoryMeta(category);

  return (
    <div className="fade-in" style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <ModIcon url={detail.iconUrl} alt={detail.title} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 7, alignItems: "center", flexWrap: "wrap" }}>
            <h3 className="font-pixel" style={{ margin: 0, fontSize: 18, lineHeight: 1.2 }}>
              {detail.title}
            </h3>
            <ProviderBadge provider={detail.provider} />
          </div>
          <div style={{ fontSize: 12.5, color: "var(--mc-dim)", marginTop: 3 }}>
            {detail.slug} · ↓ {detail.downloads.toLocaleString()}
            {detail.followers > 0 && ` · ★ ${detail.followers.toLocaleString()}`}
            {detail.license && ` · ${detail.license}`}
          </div>
        </div>
      </div>

      <DetailSummary text={detail.description} ja={ja} autoTranslate={autoTranslate} />

      {/* 画像と詳しい説明文は概要のすぐ下に置く（スクロールしないと見えないと気づけない） */}
      {(detail.gallery?.length ?? 0) > 0 && (
        <ModGallery images={detail.gallery} title={detail.title} ja={ja} />
      )}

      {detail.bodyText && (
        <TranslateBlock text={detail.bodyText} ja={ja} maxHeight={300} />
      )}

      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        {detail.categories.slice(0, 8).map((c) => (
          <span key={c} className="mc-chip" style={{ fontSize: 11.5, color: "#b3bbc8", background: "rgba(255,255,255,.06)" }}>
            {c}
          </span>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div>
          <Label>対応ローダー</Label>
          <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
            {detail.allLoaders.length ? (
              detail.allLoaders.map((l) => (
                <span key={l} className="mc-chip" style={{ fontSize: 11.5, color: "#7cc4f5", background: "rgba(74,165,232,.14)" }}>
                  {l}
                </span>
              ))
            ) : (
              <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>情報なし</span>
            )}
          </div>
        </div>
        <div>
          <Label>対応MCバージョン</Label>
          <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
            {detail.allGameVersions.slice(0, 8).map((v) => (
              <span
                key={v}
                className="mc-chip"
                style={{ fontSize: 11.5, fontFamily: "var(--font-pixel)", color: "#dbe1ea", background: "rgba(255,255,255,.07)" }}
              >
                {v}
              </span>
            ))}
            {detail.allGameVersions.length > 8 && (
              <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>+{detail.allGameVersions.length - 8}</span>
            )}
          </div>
        </div>
      </div>

      {/* 依存関係 */}
      <div style={{ display: "grid", gap: 8 }}>
        <DepRow label="必須依存" items={requiredDeps} color="#e2e2e2" empty="なし" />
        <DepRow label="任意（併用可）" items={optionalDeps} color="#5ce08a" empty="なし" />
        {incompatibleDeps.length > 0 && (
          <DepRow label="非互換" items={incompatibleDeps} color="#e33c3c" empty="なし" />
        )}
      </div>

      {/* 最新ファイル */}
      {latest && (
        <div className="mc-inset" style={{ padding: "9px 11px", fontSize: 12, display: "grid", gap: 4 }}>
          <span style={{ color: "var(--mc-dim)", fontSize: 11, letterSpacing: ".06em" }}>最新ファイル</span>
          <span style={{ fontFamily: "var(--font-pixel)", color: "#c7cedb", wordBreak: "break-all" }}>
            {latest.fileName ?? latest.versionNumber}
          </span>
          <span style={{ color: "var(--mc-dim)" }}>
            {latest.gameVersions.slice(0, 3).join(", ")} / {latest.loaders.join(", ") || "—"} ·{" "}
            {latest.published.slice(0, 10)}
          </span>
        </div>
      )}

      {/* バージョン一覧（絞り込み付き） */}
      {detail.versions.length > 0 && (
        <VersionList versions={detail.versions} />
      )}

      {/* 取り込み設定 */}
      <div className="mc-inset" style={{ padding: 10, display: "grid", gap: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "var(--mc-accent)" }}>
          この内容でメモに追加
        </div>

        {/* 依存関係ツリー（ファイルのような階層表示） */}
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              marginBottom: 5,
              flexWrap: "wrap",
            }}
          >
            <Label>依存関係（自動で一緒に追加できます）</Label>
            {depCounts.required > 0 && (
              <span className="mc-chip" style={{ fontSize: 9.5, color: "#6ee86e", background: "rgba(110,232,110,.12)" }}>
                必須 {depCounts.required}
              </span>
            )}
            {depCounts.optional > 0 && (
              <span className="mc-chip" style={{ fontSize: 9.5, color: "#4aa5e8", background: "rgba(74,165,232,.12)" }}>
                任意 {depCounts.optional}
              </span>
            )}
            {depCounts.incompatible > 0 && (
              <span className="mc-chip" style={{ fontSize: 9.5, color: "#e0503f", background: "rgba(224,80,63,.12)" }}>
                競合 {depCounts.incompatible}
              </span>
            )}
          </div>

          {depLoading && <DepTree root={rootFallback(detail)} deps={[]} counts={depCounts} selected={selectedDeps} onToggle={() => {}} onToggleAll={() => {}} loading />}

          {!depLoading && depRoot && (
            <DepTree
              root={depRoot}
              deps={depNodes}
              counts={depCounts}
              selected={selectedDeps}
              selectedChildren={selectedChildren}
              onToggle={(key) =>
                setSelectedDeps((prev) => {
                  const next = new Set(prev);
                  if (next.has(key)) next.delete(key);
                  else next.add(key);
                  return next;
                })
              }
              onToggleChild={(_parent, ck) =>
                setSelectedChildren((prev) => {
                  const next = new Set(prev);
                  if (next.has(ck)) next.delete(ck);
                  else next.add(ck);
                  return next;
                })
              }
              onToggleAll={(kind, checked) => {
                const key = (n: DepNode) => n.slug ?? n.refId ?? n.name.toLowerCase();
                setSelectedDeps((prev) => {
                  const next = new Set(prev);
                  depNodes
                    .filter((n) => n.kind === kind)
                    .forEach((n) => (checked ? next.add(key(n)) : next.delete(key(n))));
                  return next;
                });
              }}
            />
          )}

          {!depLoading && !depRoot && (
            <div style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
              依存関係を取得できませんでした（このまま追加できます）
            </div>
          )}
        </div>

        <div>
          <Label>カテゴリ（推定済み・変更可）</Label>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {MOD_CATEGORIES.map((c) => {
              const on = category === c.id;
              return (
                <button
                  key={c.id}
                  className="mc-btn mc-btn-sm"
                  onClick={() => setCategory(c.id)}
                  style={
                    on
                      ? { background: c.color, borderColor: hexToRgba(c.color, 0.5), color: "#0b0d12" }
                      : { color: "var(--mc-dim)" }
                  }
                >
                  <PixelIcon art={CATEGORY_ICONS[c.id] ?? "cobblestone"} size={12} />
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12 }}>
          <label style={{ display: "inline-flex", gap: 5, alignItems: "center", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={installed}
              onChange={(e) => setInstalled(e.target.checked)}
              style={{ width: 14, height: 14, accentColor: "#6ee86e" }}
            />
            導入済み
          </label>
          <label style={{ display: "inline-flex", gap: 5, alignItems: "center", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={favorite}
              onChange={(e) => setFavorite(e.target.checked)}
              style={{ width: 14, height: 14, accentColor: "#f2c94c" }}
            />
            お気に入り
          </label>
        </div>

        <label style={{ display: "grid", gap: 4, fontSize: 11.5, color: "var(--mc-muted)" }}>
          自分用メモ（任意）
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="例: 1.21.1 で動作確認済み / コンフィグは○○"
            style={{ fontSize: 12.5 }}
          />
        </label>

        <button
          className="mc-btn mc-btn-primary"
          onClick={() => {
            const entry = detailToEntry(detail, {
              category,
              installed,
              favorite,
              config: note,
              summary: (detail.description || catMeta.label).slice(0, 160),
            });
            onImport(entry, extraEntries);
          }}
          disabled={imported}
        >
          {imported
            ? "✓ メモに追加済み"
            : extraEntries.length > 0
              ? `＋ このMODと依存${extraEntries.length}件をメモに追加`
              : "＋ このMODをメモに追加"}
        </button>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <a
            className="mc-btn mc-btn-sm"
            href={detail.url}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: PROVIDER_META[detail.provider].color }}
          >
            ↗ {PROVIDER_META[detail.provider].label}で開く
          </a>
          {detail.sourceUrl && (
            <a className="mc-btn mc-btn-sm" href={detail.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--mc-muted)" }}>
              ↗ Source
            </a>
          )}
          {detail.issuesUrl && (
            <a className="mc-btn mc-btn-sm" href={detail.issuesUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--mc-muted)" }}>
              ↗ Issues
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

/** バージョン一覧：ローダー / MCバージョンで絞り込める */
function VersionList({ versions }: { versions: ApiModDetail["versions"] }) {
  const [open, setOpen] = useState(false);
  const [loader, setLoader] = useState("all");
  const [ver, setVer] = useState("all");

  const loaders = useMemo(
    () => [...new Set(versions.flatMap((v) => v.loaders))].filter(Boolean).sort(),
    [versions]
  );
  const mcs = useMemo(
    () =>
      [...new Set(versions.flatMap((v) => v.gameVersions))]
        .filter((v) => /^\d/.test(v))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
        .slice(0, 40),
    [versions]
  );

  const filtered = useMemo(
    () =>
      versions.filter((v) => {
        if (loader !== "all" && !v.loaders.includes(loader)) return false;
        if (ver !== "all" && !v.gameVersions.some((g) => versionMatches(g, ver))) return false;
        return true;
      }),
    [versions, loader, ver]
  );

  const CHANNEL: Record<string, { label: string; color: string }> = {
    release: { label: "安定版", color: "#6ee86e" },
    beta: { label: "ベータ", color: "#f2c94c" },
    alpha: { label: "アルファ", color: "#e0503f" },
    unknown: { label: "—", color: "#6f7889" },
  };

  return (
    <div style={{ display: "grid", gap: 6 }}>
      <button className="mc-btn mc-btn-sm" onClick={() => setOpen((v) => !v)}>
        {open ? "▼" : "▶"} バージョン一覧（{versions.length}件）
      </button>
      {open && (
        <div style={{ display: "grid", gap: 6 }}>
          <div className="mc-filter-group">
            <select
              value={loader}
              onChange={(e) => setLoader(e.target.value)}
              style={{ width: "auto", fontSize: 11.5, padding: "4px 8px" }}
              aria-label="バージョン一覧のローダー"
            >
              <option value="all">ローダー: すべて</option>
              {loaders.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
            <select
              value={ver}
              onChange={(e) => setVer(e.target.value)}
              style={{ width: "auto", fontSize: 11.5, fontFamily: "var(--font-pixel)", padding: "4px 8px" }}
              aria-label="バージョン一覧のMCバージョン"
            >
              <option value="all">MC: すべて</option>
              {mcs.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>{filtered.length}件</span>
          </div>

          <div
            className="mc-scroll"
            style={{ display: "grid", gap: 3, maxHeight: 240, overflowY: "auto" }}
          >
            {filtered.length === 0 && (
              <div style={{ fontSize: 11.5, color: "var(--mc-dim)", padding: 8 }}>
                条件に合うバージョンがありません
              </div>
            )}
            {filtered.map((v) => {
              const ch = CHANNEL[v.channel] ?? CHANNEL.unknown;
              return (
                <div
                  key={v.id}
                  className="mc-inset"
                  style={{
                    padding: "5px 8px",
                    display: "grid",
                    gap: 2,
                    fontSize: 11,
                  }}
                >
                  <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
                    <span
                      className="mc-chip"
                      style={{ fontSize: 9, color: ch.color, background: hexToRgba(ch.color, 0.12) }}
                    >
                      {ch.label}
                    </span>
                    <span
                      style={{
                        fontFamily: "var(--font-pixel)",
                        color: "#c7cedb",
                        wordBreak: "break-all",
                        flex: 1,
                        minWidth: 0,
                      }}
                    >
                      {v.fileName ?? v.versionNumber}
                    </span>
                    <span style={{ fontSize: 10, color: "var(--mc-dim)", whiteSpace: "nowrap" }}>
                      {v.published.slice(0, 10)}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", color: "var(--mc-dim)", fontSize: 10 }}>
                    {v.gameVersions.slice(0, 6).map((g) => (
                      <span
                        key={g}
                        style={{
                          fontFamily: "var(--font-pixel)",
                          background: "rgba(255,255,255,.05)",
                          padding: "0 4px",
                          borderRadius: 2,
                        }}
                      >
                        {g}
                      </span>
                    ))}
                    {v.loaders.length > 0 && <span>· {v.loaders.join(", ")}</span>}
                    {v.downloads > 0 && <span>· ↓ {formatDownloads(v.downloads)}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** ローディング中に渡す仮のルート情報 */
function rootFallback(d: ApiModDetail) {
  return {
    provider: d.provider,
    id: d.id,
    slug: d.slug,
    title: d.title,
    iconUrl: d.iconUrl,
    loaders: d.allLoaders,
    gameVersions: d.allGameVersions.slice(0, 8),
    categories: d.categories,
  };
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 10.5, letterSpacing: ".07em", color: "var(--mc-dim)", marginBottom: 4, fontWeight: 700 }}>
      {children}
    </div>
  );
}

function DepRow({
  label,
  items,
  color,
  empty,
}: {
  label: string;
  items: { name: string; url?: string }[];
  color: string;
  empty: string;
}) {
  return (
    <div>
      <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
        <span style={{ fontSize: 11, fontWeight: 700, color }}>{label}</span>
        <span style={{ fontSize: 10, color: "var(--mc-dim)" }}>{items.length}</span>
      </div>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 3 }}>
        {items.length === 0 ? (
          <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>{empty}</span>
        ) : (
          items.slice(0, 12).map((d) =>
            d.url ? (
              <a
                key={d.name}
                href={d.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mc-chip"
                style={{ fontSize: 10.5, color: "#c7cedb", background: hexToRgba(color, 0.09), borderColor: hexToRgba(color, 0.22) }}
              >
                {d.name}
              </a>
            ) : (
              <span key={d.name} className="mc-chip" style={{ fontSize: 10.5, color: "#c7cedb", background: hexToRgba(color, 0.09) }}>
                {d.name}
              </span>
            )
          )
        )}
      </div>
    </div>
  );
}

function dedupe(list: { name: string; url?: string }[]) {
  const map = new Map<string, { name: string; url?: string }>();
  list.forEach((d) => {
    if (!map.has(d.name)) map.set(d.name, d);
  });
  return [...map.values()];
}
