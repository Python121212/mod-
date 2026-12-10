"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { MC_VERSION_GROUPS } from "@/lib/mcversions";
import { LOADERS, type LoaderId, type ModEntry, type ModPack } from "@/lib/types";
import {
  MAX_THEME_KEYWORDS,
  PACK_THEMES,
  THEME_ICON,
  THEME_ICON_CHOICES,
  THEME_VOCAB,
  makeCustomTheme,
  parseKeywords,
  themeLabel,
  type CustomTheme,
  type PackTheme,
} from "@/lib/random";
import { fetchRandomPack, fetchStatus, type PackHit, type ProviderChoice, type ProviderStatus, type ProviderWarning } from "@/lib/api/client";
import { formatDownloads } from "@/lib/api/types";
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
  /** 自分で追加したテーマ */
  themes?: CustomTheme[];
  /** マイテーマを追加する（保存はストア側） */
  onAddTheme?: (theme: CustomTheme) => void;
  onRemoveTheme?: (id: string) => void;
};

/** 1 パックの目安件数 */
const SIZE_OPTIONS = [8, 12, 16, 20];

type Step = "theme" | "preview";

export function RandomPackBuilder({
  open,
  onClose,
  onCreate,
  existing,
  themes = [],
  onAddTheme,
  onRemoveTheme,
}: Props) {
  const { locale } = useI18n();
  const ja = locale === "ja";

  const [step, setStep] = useState<Step>("theme");
  /** 組み込みテーマID または マイテーマID */
  const [theme, setTheme] = useState<string>("modern");
  /* マイテーマ作成フォーム */
  const [themeFormOpen, setThemeFormOpen] = useState(false);
  const [newThemeName, setNewThemeName] = useState("");
  const [newThemeKeywords, setNewThemeKeywords] = useState("");
  const [newThemeIcon, setNewThemeIcon] = useState("crafting-table");
  const [themeFormError, setThemeFormError] = useState<string | null>(null);
  const [loader, setLoader] = useState<LoaderId>("fabric");
  const [version, setVersion] = useState<string>("1.21.4");
  const [provider, setProvider] = useState<ProviderChoice>("both");
  const [size, setSize] = useState(12);
  /* アドオン（前提MODが必要な追加MOD）の扱い。既定は「同梱して含める」 */
  const [kind, setKind] = useState<"all" | "standalone" | "addon">("all");

  const [hits, setHits] = useState<PackHit[]>([]);
  const [terms, setTerms] = useState<string[]>([]);
  /** 実際にパックを揃えたローダー/バージョン（「Ver自由」でも1つに決まる） */
  const [effective, setEffective] = useState<{ loader: string; version: string } | null>(null);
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

  /* 選んでいるテーマの見た目（組み込み／マイテーマ共通で扱う） */
  const custom = themes.find((t) => t.id === theme);
  const builtin = PACK_THEMES.includes(theme as never);
  const themeIcon = custom?.icon ?? (builtin ? THEME_ICON[theme as PackTheme] : "cobblestone");
  const themeName = custom?.name ?? themeLabel(theme as PackTheme, ja ? "ja" : "en");
  const themeWords = custom?.keywords ?? (builtin ? THEME_VOCAB[theme as PackTheme] : []);
  const themeNameJa = `${themeName}パック`;

  /** テーマを選んで生成 */
  const generate = useCallback(
    async (t: string = theme) => {
      ctrlRef.current?.abort();
      const ctrl = new AbortController();
      ctrlRef.current = ctrl;
      setLoading(true);
      setError(null);
      setRemoved(new Set());
      try {
        const themeObj = themes.find((x) => x.id === t);
        const res = await fetchRandomPack({
          theme: t,
          themeKeywords: themeObj?.keywords,
          themeName: themeObj?.name,
          provider,
          loader,
          version,
          size,
          kind,
          exclude: existing.map((m) => m.modId.toLowerCase()),
          signal: ctrl.signal,
        });
        setHits(res.hits);
        setTerms(res.terms ?? []);
        setEffective({ loader: res.loader, version: res.version });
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
    [theme, themes, provider, loader, version, size, kind, ja]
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
    setPackName(`${custom?.name ?? themeLabel(theme as PackTheme, ja ? "ja" : "en")}パック`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /* テーマを変えたら名前も追従（まだ手で変えていなければ） */
  const touchedName = useRef(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  /* フォームを開いたらすぐ入力できるようフォーカス＆スクロール（スマホは下に入るため） */
  useEffect(() => {
    if (!themeFormOpen) return;
    const t = setTimeout(() => {
      nameInputRef.current?.focus({ preventScroll: true });
      nameInputRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }, 40);
    return () => clearTimeout(t);
  }, [themeFormOpen]);
  useEffect(() => {
    if (!touchedName.current) setPackName(`${custom?.name ?? themeLabel(theme as PackTheme, ja ? "ja" : "en")}パック`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, ja, custom?.name]);

  const visible = hits.filter((h) => !removed.has(h.slug.toLowerCase()));
  const depCount = visible.filter((h) => (h.requiredBy?.length ?? 0) > 0).length;

  /** 選ばれたMODをメモ＋パックにする */
  const create = async () => {
    if (visible.length === 0) return;
    setCreating(true);
    setCreateProgress({ done: 0, total: visible.length });
    /* 生成時に「この環境で動くビルド」まで確認済みなので、ここでは詳細APIを叩かない。
       そのぶん失敗もなく速い（詳細はメモを開いたときに取得できる）。 */
    const memos: ModEntry[] = visible.map((hit) => {
      const exists = existing.find((m) => m.modId.toLowerCase() === hit.slug.toLowerCase());
      if (exists) return exists;
      const entry = hitToEntry(hit);
      const loaderId = (LOADERS.find((l) => l.id === loader)?.id ?? "fabric") as LoaderId;
      const loaders = hit.loaders.filter((l): l is LoaderId => LOADERS.some((x) => x.id === l));
      /* 依存として同梱したMODは、どのMODのために入れたかをメモにも残す */
      const memo = hit.requiredBy?.length
        ? `${entry.memo}\n\n【同梱】${hit.requiredBy.map((n) => `「${n}」の必須依存`).join(" / ")}`
        : entry.memo;
      const depTree = hit.requiredBy?.length
        ? [
            {
              name: hit.requiredBy[0],
              kind: "required" as const,
              autoAdded: true,
            },
          ]
        : entry.depTree;
      return {
        ...entry,
        memo,
        depTree,
        loader: loaders.length ? loaders : [loaderId],
        mcVersions: version === "any" ? entry.mcVersions : [version],
        pinned: hit.versionId
          ? {
              provider: hit.provider,
              versionId: hit.versionId,
              versionName: hit.versionName,
              fileName: hit.fileName ?? null,
              loader: loaderId,
              gameVersion: version === "any" ? undefined : version,
            }
          : undefined,
      };
    });
    setCreateProgress({ done: visible.length, total: visible.length });

    const nowIso = new Date().toISOString();
    const pack: ModPack = {
      id: `pack-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: packName.trim() || themeNameJa,
      description: ja
        ? `${themeName}テーマで自動生成（${loader} / MC ${version || "指定なし"}）`
        : `Auto-generated ${themeName} pack (${loader} / MC ${version || "any"})`,
      mcVersion: version,
      loader,
      theme,
      themeName: custom?.name,
      pinned: true,
      mods: [...new Map(memos.map((m) => [m.id, m])).values()].map((m) => {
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
    onCreate(pack, [...new Map(memos.map((m) => [m.id, m])).values()]);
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
                ? "テーマ（現代・和風・魔法など）を選ぶと、MODをまとめて集めてパックにします。自分のテーマも追加できます"
                : "Pick a theme (modern, Japanese, magic…) and get a ready-made pack. You can add your own"}
            </p>
          </div>
          {step === "preview" && (
            <button
              className="mc-btn mc-btn-sm mc-btn-ghost"
              style={{ whiteSpace: "nowrap" }}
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

            {/* マイテーマ（自分で追加したテーマ） */}
            <div className="my-themes" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 11.5, color: "var(--mc-dim)", marginRight: 2 }}>
                {ja ? "マイテーマ:" : "My themes:"}
              </span>
              {themes.length === 0 && (
                <span style={{ fontSize: 11.5, color: "var(--mc-dim)", opacity: 0.8 }}>
                  {ja
                    ? "まだありません。好きなキーワードで自分だけのテーマを作れます"
                    : "None yet — create your own from any keywords"}
                </span>
              )}
              {themes.map((t) => {
                const on = theme === t.id;
                return (
                  <span key={t.id} className="my-theme-chip" style={{ display: "inline-flex", alignItems: "center" }}>
                    <button
                      className="mc-btn mc-btn-sm random-cat pack-theme my-theme-btn"
                      onClick={() => setTheme(t.id)}
                      aria-pressed={on}
                      title={`${t.name}: ${t.keywords.join(" / ")}`}
                      style={
                        on
                          ? { background: "var(--mc-accent)", borderColor: "var(--mc-accent)", color: "#0b0d12" }
                          : undefined
                      }
                    >
                      <PixelIcon art={t.icon} size={13} />
                      {t.name}
                    </button>
                    {onRemoveTheme && (
                      <button
                        className="mc-btn mc-btn-ghost mc-btn-sm my-theme-del"
                        aria-label={ja ? `${t.name} を削除` : `Delete ${t.name}`}
                        title={ja ? "このマイテーマを削除" : "Delete this theme"}
                        onClick={() => {
                          if (theme === t.id) setTheme("modern");
                          onRemoveTheme(t.id);
                        }}
                        style={{ padding: "0 5px", minHeight: 0, height: 24, fontSize: 11 }}
                      >
                        ✕
                      </button>
                    )}
                  </span>
                );
              })}
              {onAddTheme && (
                <button
                  className="mc-btn mc-btn-sm mc-btn-ghost"
                  onClick={() => {
                    setThemeFormError(null);
                    setThemeFormOpen((v) => !v);
                  }}
                  aria-expanded={themeFormOpen}
                >
                  ＋ {ja ? "自分のテーマを追加" : "Add my theme"}
                </button>
              )}
            </div>

            {/* マイテーマ作成フォーム */}
            {themeFormOpen && onAddTheme && (
              <div className="mc-panel my-theme-form" style={{ padding: "10px 12px", display: "grid", gap: 8 }}>
                <div className="font-pixel" style={{ fontSize: 13 }}>
                  {ja ? "自分のテーマを作る" : "Create your own theme"}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <label style={{ display: "grid", gap: 3, flex: "1 1 200px", minWidth: 160 }}>
                    <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>
                      {ja ? "テーマ名（40文字まで）" : "Theme name (max 40)"}
                    </span>
                    <input
                      ref={nameInputRef}
                      value={newThemeName}
                      onChange={(e) => setNewThemeName(e.target.value.slice(0, 40))}
                      placeholder={ja ? "例: 蒸気機関・スチームパンク" : "e.g. Steampunk airships"}
                      aria-label={ja ? "テーマ名" : "Theme name"}
                      style={{ fontSize: 12.5 }}
                    />
                  </label>
                  <label style={{ display: "grid", gap: 3, flex: "2 1 320px", minWidth: 220 }}>
                    <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>
                      {ja
                        ? `検索キーワード（カンマ区切り・最大${MAX_THEME_KEYWORDS}個）`
                        : `Keywords (comma-separated, up to ${MAX_THEME_KEYWORDS})`}
                    </span>
                    <input
                      value={newThemeKeywords}
                      onChange={(e) => setNewThemeKeywords(e.target.value)}
                      placeholder={ja ? "steampunk, airship, copper, gears" : "steampunk, airship, copper, gears"}
                      aria-label={ja ? "検索キーワード" : "Keywords"}
                      style={{ fontSize: 12.5 }}
                    />
                  </label>
                </div>
                <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>{ja ? "アイコン:" : "Icon:"}</span>
                  {THEME_ICON_CHOICES.map((art) => (
                    <button
                      key={art}
                      className="icon-pick"
                      onClick={() => setNewThemeIcon(art)}
                      aria-label={art}
                      aria-pressed={newThemeIcon === art}
                      style={
                        newThemeIcon === art
                          ? { borderColor: "var(--mc-accent)", background: "rgba(110,232,110,.16)" }
                          : undefined
                      }
                    >
                      <PixelIcon art={art} size={16} />
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 11, color: "var(--mc-dim)" }}>
                  {(() => {
                    const kws = parseKeywords(newThemeKeywords);
                    return kws.length
                      ? `${ja ? "検索語: " : "Will search: "}${kws.join(" / ")}`
                      : ja
                        ? "キーワードは英単語がおすすめです（海外のMODサイトを検索します）"
                        : "English keywords work best (mods are searched on international sites)";
                  })()}
                </div>
                {themeFormError && (
                  <div style={{ fontSize: 11.5, color: "#ffb3a8" }}>{themeFormError}</div>
                )}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    className="mc-btn mc-btn-primary mc-btn-sm"
                    onClick={() => {
                      const made = makeCustomTheme({
                        name: newThemeName,
                        keywords: newThemeKeywords,
                        icon: newThemeIcon,
                      });
                      if (!made) {
                        setThemeFormError(
                          ja ? "テーマ名とキーワードを1つ以上入力してください" : "Enter a name and at least one keyword"
                        );
                        return;
                      }
                      onAddTheme(made);
                      setTheme(made.id);
                      setThemeFormOpen(false);
                      setNewThemeName("");
                      setNewThemeKeywords("");
                      setThemeFormError(null);
                    }}
                  >
                    <PixelIcon art="crafting-table" size={12} /> {ja ? "このテーマを保存" : "Save theme"}
                  </button>
                  <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={() => setThemeFormOpen(false)}>
                    {ja ? "キャンセル" : "Cancel"}
                  </button>
                </div>
              </div>
            )}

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
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as "all" | "standalone" | "addon")}
                style={{ width: "auto", fontSize: 12.5 }}
                aria-label={ja ? "アドオンの扱い" : "Add-ons"}
                title={
                  ja
                    ? "アドオン＝単体では動かず、ベースMODが必要な追加MOD。同梱を選ぶと必要なベースMODも一緒に入ります"
                    : "Add-ons need a base mod; including them bundles the base mod too"
                }
              >
                <option value="all">{ja ? "通常（アドオンも含む）" : "Normal (include add-ons)"}</option>
                <option value="standalone">{ja ? "単体で動くMODだけ" : "Standalone mods only"}</option>
                <option value="addon">{ja ? "アドオン中心" : "Add-ons only"}</option>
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
              <PixelIcon art={themeIcon} size={34} />
              <div style={{ flex: 1, minWidth: 180 }}>
                <div className="font-pixel" style={{ fontSize: 13.5 }}>
                  {themeName}
                  {custom && (
                    <span className="mc-chip" style={{ marginLeft: 6, fontSize: 10, color: "#cfe7ff", background: "rgba(74,165,232,.14)" }}>
                      {ja ? "マイテーマ" : "My theme"}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--mc-dim)", marginTop: 2 }}>
                  {custom ? (ja ? "キーワード: " : "Keywords: ") : ja ? "検索語の例: " : "Example searches: "}
                  {themeWords.slice(0, 6).join(" / ")}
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
                <PixelIcon art={themeIcon} size={12} /> {themeName}
              </span>
              <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
                {visible.length} MOD{ja ? "を入れます" : " selected"}
                {depCount > 0 &&
                  (ja
                    ? `（うち必須依存 ${depCount} 件を同梱）`
                    : ` (${depCount} required deps included)`)}
                {removed.size > 0 && (ja ? `（${removed.size} 件を外しました）` : ` (${removed.size} removed)`)}
              </span>
              {effective && (
                <span className="mc-chip" style={{ fontSize: 10.5, color: "#9ee6a8", background: "rgba(110,232,110,.12)" }}>
                  {effective.loader} / {effective.version === "any" ? "—" : effective.version}
                </span>
              )}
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
                <div style={{ padding: "32px 18px", textAlign: "center", color: "var(--mc-dim)", display: "grid", gap: 8, justifyItems: "center" }}>
                  <PixelIcon art="crafting-table" size={40} />
                  <p style={{ margin: 0, fontSize: 12.5 }}>
                    {ja
                      ? `${loader} / ${version === "any" ? "バージョン自由" : version} で実際に動くMODが見つかりませんでした`
                      : `No mods that actually run on ${loader} / ${version === "any" ? "any version" : version}`}
                  </p>
                  <p style={{ margin: 0, fontSize: 11.5, maxWidth: 460 }}>
                    {ja
                      ? "「動かないMODを混ぜない」ため、この条件では入れられるMODがありません。バージョンを「すべて」にするか、ローダーを変えてみてください。"
                      : "We never include mods that don't run here. Try another loader or set the version to “All”."}
                  </p>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
                    <button className="mc-btn mc-btn-sm" onClick={() => setVersion("any")}>
                      Ver: {ja ? "すべて" : "All"}
                    </button>
                    <button
                      className="mc-btn mc-btn-sm"
                      onClick={() => setLoader((prev) => (prev === "fabric" ? "forge" : "fabric"))}
                    >
                      {ja ? "ローダーを変える" : "Switch loader"}
                    </button>
                  </div>
                </div>
              )}

              <div style={{ fontSize: 11, color: "var(--mc-dim)", margin: "0 0 8px" }}>
                {ja
                  ? `${effective?.loader ?? loader} / ${effective?.version ?? version} で実際に動くビルドだけを入れて、1つのローダー・1つのバージョンに揃えています（必須のベースMOD・ライブラリは同梱）`
                  : `Only builds that actually run on ${effective?.loader ?? loader} / ${effective?.version ?? version}, all on one loader and version (required base mods and libraries are bundled)`}
              </div>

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
                        {hit.requiredBy && hit.requiredBy.length > 0 && (
                          <span className="mc-chip" style={{ fontSize: 9.5, color: "#ffd98e", background: "rgba(242,201,76,.14)" }}>
                            {ja ? "必須依存として同梱" : "Required dependency"}
                          </span>
                        )}
                        {existingKeys.has(hit.slug.toLowerCase()) && (
                          <span className="mc-chip" style={{ fontSize: 9.5, color: "var(--mc-dim)", background: "rgba(255,255,255,.06)" }}>
                            {ja ? "メモ済" : "Saved"}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--mc-muted)" }} className="line-clamp-2">
                        {hit.description ||
                          (hit.requiredBy?.length
                            ? `「${hit.requiredBy.join(" / ")}」の必須依存`
                            : "")}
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
                        {hit.versionName && (
                          <span
                            className="mc-chip"
                            title={ja ? "このビルドで固定（ZIP同時DLで同じjarを入れます）" : "Pinned build"}
                            style={{ fontSize: 9, color: "#9ee6a8", background: "rgba(110,232,110,.12)" }}
                          >
                            {hit.versionName}
                          </span>
                        )}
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
