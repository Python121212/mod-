"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { MC_VERSION_GROUPS } from "@/lib/mcversions";
import { type LoaderId, type ModEntry } from "@/lib/types";
import {
  PACK_THEMES,
  RANDOM_CATEGORIES,
  THEME_ICON,
  THEME_VOCAB,
  effectiveLoader,
  themeLabel,
  type PackTheme,
  pickRandom,
  randomCategoryLabel,
  savedKeys,
  sample,
  type RandomCategory,
} from "@/lib/random";
import { LOADERS as LOADER_LIST } from "@/lib/types";
import {
  fetchRandomMods,
  fetchStatus,
  type ProviderChoice,
  type ProviderStatus,
  type ProviderWarning,
  type RandomResult,
} from "@/lib/api/client";
import type { ApiSearchHit } from "@/lib/api/types";
import { formatDownloads } from "@/lib/api/types";
import { PixelIcon } from "./PixelIcon";
import { CATEGORY_ICONS } from "@/lib/pixelarts";
import { ProviderBadge, PROVIDER_META } from "./curseforge/ProviderBadge";
import { ProviderToggle } from "./curseforge/ProviderToggle";

type Props = {
  open: boolean;
  onClose: () => void;
  /** 選んだ MOD をメモに保存する */
  onSave: (hit: ApiSearchHit) => Promise<void> | void;
  /** すでにメモにある MOD（slug / modId） */
  existing: ModEntry[];
  /** パックに追加するときの条件（パックから開いた場合） */
  packName?: string;
  packVersion?: string;
  packLoader?: LoaderId;
};

/** 1 回の「まわす」で出す件数 */
const BATCH = 9;
/** 最新の顔ぶれ（シャッフルし直しに使う） */
const STACK_MAX = 60;

function categoryIcon(c: RandomCategory | "any"): string {
  if (c === "any") return "crafting-table";
  return CATEGORY_ICONS[c] ?? "cobblestone";
}

export function RandomMods({ open, onClose, onSave, existing, packName, packVersion, packLoader }: Props) {
  const { locale } = useI18n();
  const ja = locale === "ja";

  const [category, setCategory] = useState<RandomCategory | "any">("any");
  /** 世界観テーマ（現代・和風など）。選ぶとカテゴリより優先する */
  const [theme, setTheme] = useState<PackTheme | null>(null);
  const [loader, setLoader] = useState<LoaderId | "any">(packLoader ?? "any");
  const [version, setVersion] = useState<string>(packVersion || "any");
  const [provider, setProvider] = useState<ProviderChoice>("both");

  /** 画面に出ている顔ぶれ */
  const [shown, setShown] = useState<ApiSearchHit[]>([]);
  const [terms, setTerms] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 両方検索で片方だけ失敗したときの通知 */
  const [warnings, setWarnings] = useState<ProviderWarning[]>([]);
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [savedSlugs, setSavedSlugs] = useState<Set<string>>(new Set());
  const [savingSlug, setSavingSlug] = useState<string | null>(null);
  const [rolls, setRolls] = useState(0);
  const ctrlRef = useRef<AbortController | null>(null);
  /** これまでに出した slug（「別の顔ぶれ」で避ける） */
  const seenRef = useRef<string[]>([]);
  const inFlight = useRef(false);

  const saved = useMemo(() => savedKeys(existing), [existing]);

  /** サーバーに投げて候補をもらう */
  const roll = useCallback(
    async (opts: { append?: boolean } = {}) => {
      if (inFlight.current) return;
      inFlight.current = true;
      ctrlRef.current?.abort();
      const ctrl = new AbortController();
      ctrlRef.current = ctrl;
      setLoading(true);
      setError(null);
      try {
        const res: RandomResult = await fetchRandomMods({
          category: theme ?? category,
          provider,
          loader: effectiveLoader(loader),
          version,
          count: BATCH,
          exclude: seenRef.current,
          signal: ctrl.signal,
        });
        seenRef.current = [
          ...seenRef.current,
          ...res.hits.map((h) => h.slug.toLowerCase()),
        ].slice(-STACK_MAX);
        setTerms(res.terms ?? []);
        setWarnings(res.warnings ?? []);
        setRolls((n) => n + 1);
        setShown((prev) => {
          const base = opts.append ? prev : [];
          const seen = new Set(base.map((h) => h.slug.toLowerCase()));
          const next = [...base, ...res.hits.filter((h) => !seen.has(h.slug.toLowerCase()))];
          return next.slice(0, STACK_MAX);
        });
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setWarnings([]);
        setError(
          (err as { message?: string }).message ??
            (ja ? "取得に失敗しました" : "Failed to load mods")
        );
      } finally {
        setLoading(false);
        inFlight.current = false;
      }
    },
    [category, theme, provider, loader, version, ja]
  );

  /* 開いたとき・条件が変わったときは最初の 1 回を自動で引く */
  /* 起動時に配布元の設定状況（CurseForge のキー有無）を確認 */
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    fetchStatus(ctrl.signal)
      .then(setStatus)
      .catch(() => setStatus(null));
    return () => ctrl.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    seenRef.current = [];
    setShown([]);
    setTerms([]);
    void roll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, category, theme, provider, loader, version]);

  /* 表示をクライアント側でもシャッフルして「毎回違う」感を出す */
  const shuffle = useCallback(() => {
    setShown((prev) => sample(prev, prev.length));
  }, []);

  const save = async (hit: ApiSearchHit) => {
    setSavingSlug(hit.slug);
    try {
      await onSave(hit);
      setSavedSlugs((prev) => new Set([...prev, hit.slug.toLowerCase()]));
    } finally {
      setSavingSlug(null);
    }
  };

  if (!open) return null;

  const condText =
    (loader !== "any" ? `${loader} ` : "") + (version !== "any" ? version : "");
  const visible = shown;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ja ? "ランダムにMODを探す" : "Discover random mods"}
      className="search-modal-root"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 68,
        background: "rgba(5,7,10,.82)",
        backdropFilter: "blur(3px)",
        display: "grid",
        placeItems: "center",
        padding: 12,
      }}
    >
      <div
        className="mc-panel pop-in search-modal-panel random-panel"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: "min(1120px, 100%)",
          height: "min(88vh, 940px)",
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
          <PixelIcon art="ender-pearl" size={26} />
          <div style={{ flex: 1, minWidth: 170 }}>
            <h2 className="font-pixel" style={{ margin: 0, fontSize: 16, lineHeight: 1.25 }}>
              {ja ? "ランダムにMODを探す" : "Discover random mods"}
            </h2>
            <p className="search-modal-sub" style={{ margin: 0, fontSize: 11.5, color: "var(--mc-dim)" }}>
              {packName
                ? ja
                  ? `${packName} の条件（${packVersion || "Ver自由"} / ${packLoader ?? "自由"}）で探す`
                  : `Matching ${packName} (${packVersion || "any"} / ${packLoader ?? "any"})`
                : ja
                ? "種類を選んで「まわす」— 押すたびに違うMODが出ます"
                : "Pick a category and roll — different mods every time"}
            </p>
          </div>
          <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} aria-label={ja ? "閉じる" : "Close"}>
            ✕
          </button>
        </div>

        {/* 条件 */}
        <div
          className="search-modal-body"
          style={{ padding: "10px 14px", display: "grid", gap: 8, borderBottom: "1px solid var(--mc-line-soft)" }}
        >
          {/* カテゴリ */}
          <div className="random-cats" style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 11.5, color: "var(--mc-dim)", marginRight: 2 }}>
              {ja ? "種類:" : "Type:"}
            </span>
            <button
              className={`mc-btn mc-btn-sm random-cat ${category === "any" ? "mc-btn-primary" : ""}`}
              onClick={() => {
                setTheme(null);
                setCategory("any");
              }}
              aria-pressed={category === "any"}
            >
              <PixelIcon art="crafting-table" size={12} /> {ja ? "すべて" : "Any"}
            </button>
            {RANDOM_CATEGORIES.map((c) => {
              const on = !theme && category === c;
              return (
                <button
                  key={c}
                  className="mc-btn mc-btn-sm random-cat"
                  onClick={() => {
                    setTheme(null);
                    setCategory(on ? "any" : c);
                  }}
                  aria-pressed={on}
                  style={on ? { background: "var(--mc-accent)", borderColor: "var(--mc-accent)", color: "#0b0d12" } : undefined}
                >
                  <PixelIcon art={categoryIcon(c)} size={12} /> {randomCategoryLabel(c, locale)}
                </button>
              );
            })}
          </div>

          {/* 世界観テーマ（現代・和風・中世・宇宙・ホラー・サバイバル） */}
          <div className="random-cats" style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 11.5, color: "var(--mc-dim)", marginRight: 2 }}>
              {ja ? "世界観:" : "Vibe:"}
            </span>
            {PACK_THEMES.filter((t) =>
              ["modern", "japanese", "medieval", "space", "horror", "survival"].includes(t)
            ).map((t) => {
              const on = theme === t;
              return (
                <button
                  key={t}
                  className="mc-btn mc-btn-sm random-cat"
                  onClick={() => setTheme(on ? null : t)}
                  aria-pressed={on}
                  style={on ? { background: "#7a5bd6", borderColor: "#7a5bd6", color: "#fff" } : undefined}
                >
                  <PixelIcon art={THEME_ICON[t] ?? "cobblestone"} size={12} /> {themeLabel(t, locale)}
                </button>
              );
            })}
            {theme && (
              <button className="mc-btn mc-btn-sm mc-btn-ghost" onClick={() => setTheme(null)}>
                ✕ {ja ? "解除" : "Clear"}
              </button>
            )}
          </div>

          {/* ローダー / バージョン / プロバイダ */}
          <div className="search-filters random-filters" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <select
              value={loader}
              onChange={(e) => setLoader(e.target.value as LoaderId | "any")}
              style={{ width: "auto", minWidth: 104, fontSize: 12.5 }}
              aria-label={ja ? "ローダー" : "Loader"}
              disabled={!!packLoader}
            >
              <option value="any">{ja ? "ローダー: すべて" : "Loader: All"}</option>
              {LOADER_LIST.filter((l) => l.id !== "vanilla").map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
            <select
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              style={{ width: "auto", fontFamily: "var(--font-pixel)", fontSize: 12 }}
              aria-label={ja ? "MCバージョン" : "Minecraft version"}
              disabled={!!packVersion}
            >
              <option value="any">{ja ? "Ver: すべて" : "Ver: All"}</option>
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
            {(loader !== "any" || version !== "any") && (
              <button
                className="mc-btn mc-btn-sm mc-btn-ghost"
                onClick={() => {
                  if (!packLoader) setLoader("any");
                  if (!packVersion) setVersion("any");
                }}
              >
                ✕ {ja ? "条件クリア" : "Clear"}
              </button>
            )}
          </div>

          {/* 配布元の選択（スマホでもはみ出さないよう独立した行に置く） */}
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>{ja ? "検索する配布元:" : "Source:"}</span>
            <ProviderToggle
              value={provider}
              onChange={(next) => {
                setProvider(next);
                setError(null);
                setWarnings([]);
              }}
              curseforgeReady={status?.curseforge.configured}
              size="sm"
              ja={ja}
            />
          </div>

          {/* まわす */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              className="mc-btn mc-btn-primary random-roll"
              onClick={() => void roll()}
              disabled={loading}
              style={{ minWidth: 168 }}
            >
              <PixelIcon art="dice" size={13} />
              {loading ? (ja ? "抽選中…" : "Rolling…") : ja ? "まわす" : "Roll"}
            </button>
            <button className="mc-btn" onClick={shuffle} disabled={visible.length < 2}>
              <PixelIcon art="shuffle" size={13} />
              {ja ? "並べ替え" : "Shuffle"}
            </button>
            {condText && (
              <span className="mc-chip" style={{ fontSize: 11, color: "#8df08d", background: "rgba(94,230,94,.12)" }}>
                {condText}
              </span>
            )}
            <div style={{ flex: 1 }} />
            {visible.length > 0 && (
              <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>
                {ja ? `${rolls} 回目 / ${visible.length} 件` : `roll #${rolls} / ${visible.length} mods`}
              </span>
            )}
          </div>

          {theme && (
            <div style={{ fontSize: 11.5, color: "#c9b6ff" }}>
              {ja ? `「${themeLabel(theme, "ja")}」の雰囲気で抽選中: ` : `Rolling on the ${themeLabel(theme, "en")} theme: `}
              {THEME_VOCAB[theme].slice(0, 5).join(" / ")}
            </div>
          )}

          {terms.length > 0 && (
            <div style={{ fontSize: 11, color: "var(--mc-dim)", display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
              <span>{ja ? "今日のキーワード:" : "Search words:"}</span>
              {terms.filter((t) => t && t !== "any").map((t) => (
                <span key={t} className="mc-chip" style={{ fontSize: 10.5, color: "var(--mc-muted)", background: "rgba(255,255,255,.06)" }}>
                  {t}
                </span>
              ))}
            </div>
          )}

          {error && (
            <div
              className="mc-panel"
              style={{ padding: "8px 10px", borderColor: "rgba(224,80,63,.5)", color: "#ffb3a8", fontSize: 12 }}
            >
              {error}
            </div>
          )}

          {/* 両方検索で片方だけ落ちたとき（結果自体は出ている） */}
          {!loading && !error && warnings.length > 0 && (
            <div
              className="mc-panel"
              style={{ padding: "6px 10px", borderColor: "rgba(242,201,76,.45)", color: "#ffd98e", fontSize: 11.5, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
            >
              <span>{ja ? "一部の配布元から取得できませんでした:" : "Some sources failed:"}</span>
              {warnings.map((w) => (
                <span key={w.provider} style={{ fontWeight: 700 }}>
                  {PROVIDER_META[w.provider].label}
                </span>
              ))}
              {warnings.some((w) => w.provider === "curseforge") &&
                status &&
                !status.curseforge.configured &&
                (ja ? "（CurseForge は API キー未設定）" : "(CurseForge has no API key)")}
            </div>
          )}
        </div>

        {/* 結果 */}
        <div className="mc-scroll" style={{ flex: 1, overflowY: "auto", padding: 12 }}>
          {loading && visible.length === 0 && (
            <div className="random-grid">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="mc-panel" style={{ height: 108, opacity: 0.4 }} />
              ))}
            </div>
          )}

          {!loading && visible.length === 0 && !error && (
            <div style={{ display: "grid", placeItems: "center", gap: 8, padding: "40px 0", textAlign: "center", color: "var(--mc-dim)" }}>
              <PixelIcon art={pickRandom(["ender-pearl", "diamond", "blaze-rod", "emerald"])} size={48} />
              <p style={{ margin: 0, fontSize: 13 }}>
                {ja ? "「まわす」を押すと、この条件のMODがランダムに出ます" : "Press “Roll” to get random mods for these filters"}
              </p>
            </div>
          )}

          {visible.length > 0 && (
            <div className="random-grid">
              {visible.map((hit) => {
                const isSaved = saved.has(hit.slug.toLowerCase()) || savedSlugs.has(hit.slug.toLowerCase());
                return (
                  <div key={`${hit.provider}-${hit.id}`} className="mc-panel random-card fade-in">
                    <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                      {hit.iconUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={hit.iconUrl}
                          alt=""
                          width={40}
                          height={40}
                          style={{ width: 40, height: 40, objectFit: "cover", flex: "0 0 auto", border: "1px solid var(--mc-line)" }}
                        />
                      ) : (
                        <PixelIcon art="cobblestone" size={40} />
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="font-pixel" style={{ fontSize: 13, lineHeight: 1.3, wordBreak: "break-word" }}>
                          {hit.title}
                        </div>
                        <div style={{ display: "flex", gap: 5, alignItems: "center", marginTop: 2 }}>
                          <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>↓ {formatDownloads(hit.downloads)}</span>
                          {/* 両方検索だと配布元が混ざるので、どちら由来かを出す */}
                          <ProviderBadge provider={hit.provider} size="sm" />
                        </div>
                      </div>
                    </div>
                    <p className="random-card-desc">{hit.description || "—"}</p>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                      {hit.loaders.slice(0, 2).map((l) => (
                        <span key={l} className="mc-chip" style={{ fontSize: 10, color: "#c2c9d4", background: "rgba(255,255,255,.07)" }}>
                          {l}
                        </span>
                      ))}
                      {hit.gameVersions.slice(0, 1).map((v) => (
                        <span key={v} className="mc-chip" style={{ fontSize: 10, color: "#8fb8ff", background: "rgba(74,165,232,.12)" }}>
                          {v}
                        </span>
                      ))}
                      <div style={{ flex: 1 }} />
                      <button
                        className="mc-btn mc-btn-sm"
                        onClick={() => void save(hit)}
                        disabled={isSaved || savingSlug === hit.slug}
                        style={isSaved ? { color: "#8df08d", borderColor: "rgba(94,230,94,.5)" } : undefined}
                      >
                        {isSaved ? (ja ? "✓ 保存済" : "✓ Saved") : savingSlug === hit.slug ? (ja ? "保存中…" : "Saving…") : ja ? "＋ メモに保存" : "＋ Save"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {visible.length > 0 && (
            <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 12, flexWrap: "wrap" }}>
              <button className="mc-btn" onClick={() => void roll()} disabled={loading}>
                <PixelIcon art="dice" size={13} />
                {ja ? "別の顔ぶれ" : "Roll again"}
              </button>
              <button className="mc-btn mc-btn-sm mc-btn-ghost" onClick={() => void roll({ append: true })} disabled={loading}>
                {ja ? "もっと見る" : "Load more"}
              </button>
            </div>
          )}
        </div>

        {/* フッター */}
        <div
          style={{
            padding: "8px 14px",
            borderTop: "1px solid var(--mc-line)",
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
            {ja
              ? "保存したMODは「MOD メモ」に追加されます（詳細・依存も自動取得）"
              : "Saved mods go to your notes (details & dependencies are fetched too)"}
          </span>
          <div style={{ flex: 1 }} />
          <button className="mc-btn mc-btn-sm" onClick={onClose}>
            {ja ? "閉じる" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
