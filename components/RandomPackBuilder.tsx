"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { MC_VERSION_GROUPS } from "@/lib/mcversions";
import { LOADERS, PACK_SIDES, type LoaderId, type ModEntry, type ModPack, type PackSide } from "@/lib/types";
import {
  PACK_THEMES,
  THEME_ICON,
  THEME_VOCAB,
  themeLabel,
  type PackTheme,
} from "@/lib/random";
import { fetchModDetail, fetchRandomPack, fetchStatus, type ProviderChoice, type ProviderStatus, type ProviderWarning } from "@/lib/api/client";
import type { ApiSearchHit } from "@/lib/api/types";
import { formatDownloads } from "@/lib/api/types";
import { detailToEntry } from "@/lib/api/toEntry";
import { hitToEntry } from "@/lib/random";
import { guessPackSide } from "@/lib/autoSide";
import { PixelIcon } from "./PixelIcon";
import { ProviderBadge, PROVIDER_META } from "./curseforge/ProviderBadge";
import { ProviderToggle } from "./curseforge/ProviderToggle";

type Props = {
  open: boolean;
  onClose: () => void;
  /** 完成したパックを保存する */
  onCreate: (pack: ModPack, mods: ModEntry[]) => void;
  /** すでにメモにあるMOD（重複登録を防ぐ） */
  existing: ModEntry[];
};

const SIDE_COLOR: Record<PackSide, string> = {
  client: "#4aa5e8",
  both: "#6ee86e",
  server: "#f2c94c",
};

/** 1 パックの目安件数 */
const SIZE_OPTIONS = [8, 12, 16, 20];

type Step = "theme" | "preview";

export function RandomPackBuilder({ open, onClose, onCreate, existing }: Props) {
  const { locale } = useI18n();
  const ja = locale === "ja";

  const [step, setStep] = useState<Step>("theme");
  const [theme, setTheme] = useState<PackTheme>("modern");
  const [loader, setLoader] = useState<LoaderId>("fabric");
  const [version, setVersion] = useState<string>("1.21.4");
  const [provider, setProvider] = useState<ProviderChoice>("both");
  const [size, setSize] = useState(12);

  const [hits, setHits] = useState<ApiSearchHit[]>([]);
  const [terms, setTerms] = useState<string[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 両方検索で片方だけ失敗したときの通知 */
  const [warnings, setWarnings] = useState<ProviderWarning[]>([]);
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [creating, setCreating] = useState(false);
  const [createProgress, setCreateProgress] = useState({ done: 0, total: 0 });
  const [packName, setPackName] = useState("");
  const ctrlRef = useRef<AbortController | null>(null);

  const existingKeys = new Set(existing.map((m) => m.modId.toLowerCase()));

  /** テーマを選んで生成 */
  const generate = useCallback(
    async (t: PackTheme = theme) => {
      ctrlRef.current?.abort();
      const ctrl = new AbortController();
      ctrlRef.current = ctrl;
      setLoading(true);
      setError(null);
      setRemoved(new Set());
      try {
        const res = await fetchRandomPack({
          theme: t,
          provider,
          loader,
          version,
          size,
          exclude: existing.map((m) => m.modId.toLowerCase()),
          signal: ctrl.signal,
        });
        setHits(res.hits);
        setTerms(res.terms ?? []);
        setWarnings(res.warnings ?? []);
        setStep("preview");
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setWarnings([]);
        setError((err as { message?: string }).message ?? (ja ? "生成に失敗しました" : "Generation failed"));
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [theme, provider, loader, version, size, ja]
  );

  /* 開いたら名前とテーマ選択に戻す */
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
    setStep("theme");
    setHits([]);
    setTerms([]);
    setRemoved(new Set());
    setError(null);
    setPackName(`${themeLabel(theme, ja ? "ja" : "en")}パック`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /* テーマを変えたら名前も追従（まだ手で変えていなければ） */
  const touchedName = useRef(false);
  useEffect(() => {
    if (!touchedName.current) setPackName(`${themeLabel(theme, ja ? "ja" : "en")}パック`);
  }, [theme, ja]);

  const visible = hits.filter((h) => !removed.has(h.slug.toLowerCase()));

  /** 選ばれたMODをメモ＋パックにする */
  const create = async () => {
    if (visible.length === 0) return;
    setCreating(true);
    setCreateProgress({ done: 0, total: visible.length });
    const memos: ModEntry[] = [];
    let done = 0;
    /* 詳細は 4 件ずつ並行で取る（多すぎると上流APIが詰まる） */
    for (let i = 0; i < visible.length; i += 4) {
      const chunk = visible.slice(i, i + 4);
      const results = await Promise.all(
        chunk.map(async (hit) => {
          const exists = existing.find((m) => m.modId.toLowerCase() === hit.slug.toLowerCase());
          if (exists) return exists;
          try {
            const d = await fetchModDetail(hit.provider, hit.id);
            return detailToEntry(d);
          } catch {
            return hitToEntry(hit);
          }
        })
      );
      results.forEach((entry) => memos.push(entry));
      done += chunk.length;
      setCreateProgress({ done, total: visible.length });
    }

    const nowIso = new Date().toISOString();
    const pack: ModPack = {
      id: `pack-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: packName.trim() || `${themeLabel(theme, ja ? "ja" : "en")}パック`,
      description: ja
        ? `${themeLabel(theme, "ja")}テーマで自動生成（${loader} / MC ${version || "指定なし"}）`
        : `Auto-generated ${themeLabel(theme, "en")} pack (${loader} / MC ${version || "any"})`,
      mcVersion: version,
      loader,
      theme,
      mods: memos.map((m) => {
        const guess = guessPackSide({
          title: m.name,
          modId: m.modId,
          summary: m.summary,
          tags: m.tags,
          category: m.category,
        });
        return { memoModId: m.id, side: guess.side, required: true };
      }),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    onCreate(pack, memos);
    setCreating(false);
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ja ? "ランダムにMODパックを作る" : "Build a random mod pack"}
      className="search-modal-root"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 69,
        background: "rgba(5,7,10,.84)",
        backdropFilter: "blur(3px)",
        display: "grid",
        placeItems: "center",
        padding: 12,
      }}
    >
      <div
        className="mc-panel pop-in search-modal-panel pack-gen-panel"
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
          <PixelIcon art="crafting-table" size={26} />
          <div style={{ flex: 1, minWidth: 170 }}>
            <h2 className="font-pixel" style={{ margin: 0, fontSize: 16, lineHeight: 1.25 }}>
              {ja ? "ランダムにMODパックを作る" : "Build a random mod pack"}
            </h2>
            <p className="search-modal-sub" style={{ margin: 0, fontSize: 11.5, color: "var(--mc-dim)" }}>
              {ja
                ? "テーマ（現代・和風・魔法など）を選ぶと、MODをまとめて集めてパックにします"
                : "Pick a theme (modern, Japanese, magic…) and get a ready-made pack"}
            </p>
          </div>
          {step === "preview" && (
            <button
              className="mc-btn mc-btn-sm mc-btn-ghost"
              onClick={() => {
                setStep("theme");
                setHits([]);
              }}
            >
              ← {ja ? "テーマを選び直す" : "Change theme"}
            </button>
          )}
          <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} aria-label={ja ? "閉じる" : "Close"}>
            ✕
          </button>
        </div>

        {/* テーマ選択 */}
        {step === "theme" && (
          <div className="mc-scroll" style={{ flex: 1, overflowY: "auto", padding: "12px 14px", display: "grid", gap: 10, alignContent: "start" }}>
            <div className="random-cats" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 11.5, color: "var(--mc-dim)", marginRight: 2 }}>
                {ja ? "テーマ:" : "Theme:"}
              </span>
              {PACK_THEMES.map((t) => {
                const on = theme === t;
                return (
                  <button
                    key={t}
                    className="mc-btn mc-btn-sm random-cat pack-theme"
                    onClick={() => setTheme(t)}
                    aria-pressed={on}
                    style={
                      on
                        ? { background: "var(--mc-accent)", borderColor: "var(--mc-accent)", color: "#0b0d12" }
                        : undefined
                    }
                  >
                    <PixelIcon art={THEME_ICON[t] ?? "cobblestone"} size={13} />
                    {themeLabel(t, ja ? "ja" : "en")}
                  </button>
                );
              })}
            </div>

            {/* 条件 */}
            <div className="search-filters pack-gen-filters" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <select
                value={loader}
                onChange={(e) => setLoader(e.target.value as LoaderId)}
                style={{ width: "auto", minWidth: 112, fontSize: 12.5 }}
                aria-label={ja ? "ローダー" : "Loader"}
              >
                {LOADERS.filter((l) => l.id !== "vanilla").map((l) => (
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
              <select
                value={size}
                onChange={(e) => setSize(Number(e.target.value))}
                style={{ width: "auto", fontSize: 12.5 }}
                aria-label={ja ? "MOD数" : "Mod count"}
              >
                {SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {ja ? `${n} MOD くらい` : `About ${n} mods`}
                  </option>
                ))}
              </select>
              <div style={{ flex: 1 }} />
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

            {/* テーマの説明 */}
            <div
              className="mc-panel"
              style={{ padding: "10px 12px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}
            >
              <PixelIcon art={THEME_ICON[theme] ?? "cobblestone"} size={34} />
              <div style={{ flex: 1, minWidth: 180 }}>
                <div className="font-pixel" style={{ fontSize: 13.5 }}>
                  {themeLabel(theme, ja ? "ja" : "en")}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--mc-dim)", marginTop: 2 }}>
                  {ja ? "検索語の例: " : "Example searches: "}
                  {THEME_VOCAB[theme].slice(0, 6).join(" / ")}
                </div>
              </div>
              <div style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
                {ja
                  ? `${loader} / ${version === "any" ? "Ver自由" : version} で動くMODを優先します`
                  : `Prefers mods that run on ${loader} / ${version === "any" ? "any version" : version}`}
              </div>
            </div>

            {error && (
              <div className="mc-panel" style={{ padding: "8px 10px", borderColor: "rgba(224,80,63,.5)", color: "#ffb3a8", fontSize: 12 }}>
                {error}
              </div>
            )}

            {/* 両方検索で片方だけ落ちたとき（結果自体は出ている） */}
            {warnings.length > 0 && !error && (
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

            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button className="mc-btn mc-btn-primary random-roll" onClick={() => void generate()} disabled={loading}>
                <PixelIcon art="dice" size={14} />
                {loading ? (ja ? "集めています…" : "Collecting…") : ja ? "このテーマでパックを作る" : "Build this pack"}
              </button>
              <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
                {ja ? "気に入らなければ何度でも作り直せます" : "Roll as many times as you like"}
              </span>
            </div>

            {/* テーマの例: 押すとそのテーマですぐ組み始める */}
            <div>
              <div style={{ fontSize: 11.5, color: "var(--mc-dim)", marginBottom: 5 }}>
                {ja ? "テーマの例（クリックでそのまま作成）" : "Theme examples (click to build)"}
              </div>
              <div className="theme-example-grid">
                {PACK_THEMES.filter((t) => t !== "misc").slice(0, 8).map((t) => (
                  <button
                    key={t}
                    className="mc-panel theme-example"
                    onClick={() => {
                      setTheme(t);
                      void generate(t);
                    }}
                    disabled={loading}
                    title={`${themeLabel(t, ja ? "ja" : "en")} でパックを作る`}
                  >
                    <PixelIcon art={THEME_ICON[t] ?? "cobblestone"} size={26} />
                    <span className="font-pixel" style={{ fontSize: 11.5 }}>
                      {themeLabel(t, ja ? "ja" : "en")}
                    </span>
                    <span className="theme-example-words">
                      {THEME_VOCAB[t].slice(0, 3).join(" / ")}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* プレビュー */}
        {step === "preview" && (
          <>
            <div
              style={{
                padding: "10px 14px",
                borderBottom: "1px solid var(--mc-line-soft)",
                display: "flex",
                gap: 8,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <span className="mc-chip" style={{ fontSize: 11.5, color: "#cfe7ff", background: "rgba(74,165,232,.14)" }}>
                <PixelIcon art={THEME_ICON[theme] ?? "cobblestone"} size={12} /> {themeLabel(theme, ja ? "ja" : "en")}
              </span>
              <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
                {visible.length} MOD{ja ? "を入れます" : " selected"}
                {removed.size > 0 && (ja ? `（${removed.size} 件を外しました）` : ` (${removed.size} removed)`)}
              </span>
              <div style={{ flex: 1 }} />
              <button className="mc-btn mc-btn-sm" onClick={() => void generate()} disabled={loading}>
                <PixelIcon art="dice" size={12} /> {ja ? "別の顔ぶれ" : "Roll again"}
              </button>
            </div>

            <div className="mc-scroll" style={{ flex: 1, overflowY: "auto", padding: 12 }}>
              {terms.length > 0 && (
                <div style={{ fontSize: 11, color: "var(--mc-dim)", display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 8 }}>
                  <span>{ja ? "検索語:" : "Searched:"}</span>
                  {terms.map((t) => (
                    <span key={t} className="mc-chip" style={{ fontSize: 10.5, color: "var(--mc-muted)", background: "rgba(255,255,255,.06)" }}>
                      {t}
                    </span>
                  ))}
                </div>
              )}
              {loading && visible.length === 0 && (
                <div className="random-grid">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="mc-panel" style={{ height: 80, opacity: 0.4 }} />
                  ))}
                </div>
              )}
              {!loading && visible.length === 0 && (
                <div style={{ padding: "32px 18px", textAlign: "center", color: "var(--mc-dim)", display: "grid", gap: 6, justifyItems: "center" }}>
                  <PixelIcon art="crafting-table" size={40} />
                  <p style={{ margin: 0, fontSize: 12.5 }}>
                    {ja ? "このテーマ・条件ではMODが見つかりませんでした" : "No mods found for this theme and filters"}
                  </p>
                </div>
              )}

              <div className="pack-gen-grid">
                {visible.map((hit) => (
                  <div key={`${hit.provider}-${hit.id}`} className="mc-panel fade-in pack-gen-row">
                    {hit.iconUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={hit.iconUrl}
                        alt=""
                        width={34}
                        height={34}
                        style={{ width: 34, height: 34, objectFit: "cover", flex: "0 0 auto", border: "1px solid var(--mc-line)" }}
                      />
                    ) : (
                      <PixelIcon art="cobblestone" size={34} />
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13.5 }}>{hit.title}</strong>
                        {existingKeys.has(hit.slug.toLowerCase()) && (
                          <span className="mc-chip" style={{ fontSize: 9.5, color: "var(--mc-dim)", background: "rgba(255,255,255,.06)" }}>
                            {ja ? "メモ済" : "Saved"}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--mc-muted)" }} className="line-clamp-2">
                        {hit.description}
                      </div>
                      <div style={{ display: "flex", gap: 4, marginTop: 3, alignItems: "center", flexWrap: "wrap" }}>
                        <span style={{ fontSize: 10, color: "var(--mc-accent-deep)", fontWeight: 700 }}>
                          ↓ {formatDownloads(hit.downloads)}
                        </span>
                        {/* 両方検索だと配布元が混ざるので、どちら由来かを出す */}
                        <ProviderBadge provider={hit.provider} size="sm" />
                        {hit.loaders.slice(0, 2).map((l) => (
                          <span key={l} className="mc-chip" style={{ fontSize: 9, color: "#c2c9d4", background: "rgba(255,255,255,.06)" }}>
                            {l}
                          </span>
                        ))}
                        {hit.gameVersions.slice(0, 1).map((v) => (
                          <span key={v} className="mc-chip" style={{ fontSize: 9, color: "#8fb8ff", background: "rgba(74,165,232,.12)" }}>
                            {v}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      className="mc-btn mc-btn-ghost mc-btn-sm"
                      aria-label={ja ? "このMODを外す" : "Remove this mod"}
                      onClick={() => setRemoved((prev) => new Set([...prev, hit.slug.toLowerCase()]))}
                      style={{ fontSize: 12, color: "var(--mc-dim)", padding: "2px 6px" }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>

              {removed.size > 0 && (
                <button className="mc-btn mc-btn-sm mc-btn-ghost" onClick={() => setRemoved(new Set())} style={{ marginTop: 8 }}>
                  {ja ? "外したMODを戻す" : "Restore removed mods"}
                </button>
              )}
            </div>

            {/* フッター: 名前を付けて作成 */}
            <div
              style={{
                padding: "10px 14px",
                borderTop: "1px solid var(--mc-line)",
                display: "flex",
                gap: 8,
                alignItems: "center",
                flexWrap: "wrap",
                background: "rgba(0,0,0,.18)",
              }}
            >
              <input
                value={packName}
                onChange={(e) => {
                  touchedName.current = true;
                  setPackName(e.target.value);
                }}
                aria-label={ja ? "パック名" : "Pack name"}
                placeholder={ja ? "パック名" : "Pack name"}
                style={{ flex: "1 1 200px", minWidth: 140, fontSize: 13 }}
              />
              <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
                {loader} / MC {version || "—"}
              </span>
              <button className="mc-btn mc-btn-primary" onClick={() => void create()} disabled={creating || visible.length === 0}>
                {creating
                  ? ja
                    ? `作成中… ${createProgress.done}/${createProgress.total}`
                    : `Creating… ${createProgress.done}/${createProgress.total}`
                  : ja
                  ? `＋ ${visible.length} 個でパックを作る`
                  : `＋ Create pack with ${visible.length} mods`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
