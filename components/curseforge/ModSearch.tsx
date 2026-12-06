"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATEGORY_ICONS } from "@/lib/pixelarts";
import {
  ClientApiError,
  fetchModDetail,
  fetchStatus,
  searchMods,
  type ProviderStatus,
} from "@/lib/api/client";
import type {
  ApiModDetail,
  ApiProvider,
  ApiSearchHit,
  ApiSearchResult,
} from "@/lib/api/types";
import { formatDownloads } from "@/lib/api/types";
import { categoryMeta, type LoaderId, type ModCategory, type ModEntry } from "@/lib/types";
import { hexToRgba, uid } from "@/lib/utils";
import { PixelIcon } from "../PixelIcon";
import { LOADERS, MOD_CATEGORIES } from "@/lib/types";
import { ProviderBadge, PROVIDER_META } from "./ProviderBadge";

const LOADER_OPTIONS = [
  { id: "any", label: "All" },
  ...LOADERS.filter((l) => l.id !== "vanilla").map((l) => ({ id: l.id, label: l.label })),
];

const CAT_HINTS: { match: string[]; cat: ModCategory }[] = [
  { match: ["optimization", "performance"], cat: "optimization" },
  { match: ["technology", "tech", "energy", "storage", "automation"], cat: "tech" },
  { match: ["magic"], cat: "magic" },
  { match: ["adventure", "combat", "mobs", "equipment"], cat: "adventure" },
  { match: ["worldgen", "biomes", "dimensions", "world"], cat: "world" },
  { match: ["decoration", "building", "cosmetic"], cat: "decoration" },
  { match: ["library", "api"], cat: "library" },
  { match: ["shader", "shaders"], cat: "shader" },
  { match: ["utility", "management", "ui", "qol"], cat: "qol" },
];

export function guessCategory(tags: string[]): ModCategory {
  const lower = tags.map((t) => t.toLowerCase());
  for (const hint of CAT_HINTS) {
    if (hint.match.some((m) => lower.includes(m))) return hint.cat;
  }
  return "misc";
}

/** API の詳細 + ユーザー入力を ModEntry へ変換 */
export function detailToEntry(
  detail: ApiModDetail,
  partial?: Partial<ModEntry>
): ModEntry {
  const nowIso = new Date().toISOString();
  const loaders = [...new Set(detail.loaders.filter((l): l is LoaderId => LOADERS.some((x) => x.id === l)))];
  const deps = detail.versions.flatMap((v) => v.dependencies);
  const required = [...new Set(deps.filter((d) => d.type === "required").map((d) => d.name))];
  const optional = [...new Set(deps.filter((d) => d.type === "optional").map((d) => d.name))];
  const incompatible = [...new Set(deps.filter((d) => d.type === "incompatible").map((d) => d.name))];

  const memoParts: string[] = [];
  memoParts.push(`[${PROVIDER_META[detail.provider].label}] ${detail.title} — ${detail.description}`);
  memoParts.push(
    `DL: ${detail.downloads.toLocaleString()} / 最新更新: ${detail.updated.slice(0, 10)}` +
      (detail.license ? ` / ライセンス: ${detail.license}` : "")
  );
  const body = detail.bodyText.trim();
  if (body) memoParts.push("", body.slice(0, 3000));

  const links: { label: string; url: string }[] = [
    { label: PROVIDER_META[detail.provider].label, url: detail.url },
  ];
  if (detail.sourceUrl) links.push({ label: "Source", url: detail.sourceUrl });
  if (detail.issuesUrl) links.push({ label: "Issues", url: detail.issuesUrl });
  if (detail.wikiUrl) links.push({ label: "Wiki", url: detail.wikiUrl });

  return {
    id: uid("mod"),
    name: detail.title,
    modId: detail.slug,
    loader: loaders.length ? loaders : ["fabric"],
    mcVersions: detail.allGameVersions.slice(0, 8),
    category: guessCategory(detail.categories),
    summary: detail.description.slice(0, 160),
    memo: memoParts.join("\n"),
    dependencies: required,
    compatible: optional,
    conflicts: incompatible,
    links,
    installed: false,
    favorite: false,
    config: "",
    tags: detail.categories.slice(0, 6),
    createdAt: nowIso,
    updatedAt: nowIso,
    ...partial,
  };
}

type Props = {
  open: boolean;
  onClose: () => void;
  onImport: (entry: ModEntry) => void;
  existingIds: string[];
};

export function ModSearch({ open, onClose, onImport, existingIds }: Props) {
  const [provider, setProvider] = useState<ApiProvider>("modrinth");
  const [q, setQ] = useState("");
  const [loader, setLoader] = useState("any");
  const [version, setVersion] = useState("any");
  const [sort, setSort] = useState("relevance");
  const [result, setResult] = useState<ApiSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [selected, setSelected] = useState<ApiSearchHit | null>(null);
  const [detail, setDetail] = useState<ApiModDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [imported, setImported] = useState<string[]>([]);
  const [cfIdInput, setCfIdInput] = useState("");
  const [cfIdLoading, setCfIdLoading] = useState(false);
  const requestRef = useRef<AbortController | null>(null);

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

  const runSearch = useCallback(
    async (opts: { offset?: number; append?: boolean } = {}) => {
      requestRef.current?.abort();
      const ctrl = new AbortController();
      requestRef.current = ctrl;
      setLoading(true);
      setError(null);
      try {
        const res = await searchMods({
          q,
          provider,
          loader,
          version,
          sort,
          offset: opts.offset ?? 0,
          limit: 20,
          signal: ctrl.signal,
        });
        setResult((prev) =>
          opts.append && prev && prev.provider === res.provider
            ? { ...res, hits: [...prev.hits, ...res.hits] }
            : res
        );
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        const e = err as ClientApiError;
        setError({ message: e.message ?? "検索に失敗しました", code: e.code });
        if (!opts.append) setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [q, provider, loader, version, sort]
  );

  /* 初回オープンで人気MODを取得 */
  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setDetail(null);
    setDetailError(null);
    void runSearch({ offset: 0 });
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

  const alreadySaved = useMemo(
    () => new Set(existingIds.map((s) => s.toLowerCase())),
    [existingIds]
  );

  if (!open) return null;

  const hits = result?.hits ?? [];
  const total = result?.total ?? 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="CurseForge / Modrinth からMODを検索"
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
        className="mc-panel pop-in"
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
              MODを検索して取り込む
            </h2>
            <p style={{ margin: 0, fontSize: 11.5, color: "var(--mc-dim)" }}>
              CurseForge / Modrinth の実データから説明・対応Ver・依存関係を自動入力
            </p>
          </div>

          <div style={{ display: "flex", gap: 4 }}>
            {(["modrinth", "curseforge"] as ApiProvider[]).map((p) => {
              const meta = PROVIDER_META[p];
              const on = provider === p;
              return (
                <button
                  key={p}
                  className="mc-btn mc-btn-sm"
                  onClick={() => {
                    setProvider(p);
                    setResult(null);
                    setError(null);
                  }}
                  aria-pressed={on}
                  style={
                    on
                      ? { background: meta.color, borderColor: meta.color, color: "#0b0d12" }
                      : { color: "var(--mc-muted)" }
                  }
                  title={meta.label}
                >
                  {meta.label}
                </button>
              );
            })}
          </div>

          <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>

        {/* 検索条件 */}
        <div style={{ padding: "10px 14px", display: "grid", gap: 8, borderBottom: "1px solid var(--mc-line-soft)" }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch({ offset: 0 });
            }}
            style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
          >
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={
                provider === "modrinth"
                  ? "Modrinth で検索（例: sodium, create, jei）"
                  : "CurseForge で検索（例: jei, twilight forest）"
              }
              aria-label="MOD名で検索"
              style={{ flex: "1 1 220px" }}
              autoFocus
            />
            <select
              value={loader}
              onChange={(e) => setLoader(e.target.value)}
              style={{ width: "auto", fontSize: 12.5 }}
              aria-label="ローダー"
            >
              {LOADER_OPTIONS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
            <input
              value={version === "any" ? "" : version}
              onChange={(e) => setVersion(e.target.value.trim() || "any")}
              placeholder="Ver (例: 1.21.1)"
              aria-label="Minecraftのバージョン"
              style={{ width: 120, fontFamily: "var(--font-pixel)", fontSize: 12 }}
            />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              style={{ width: "auto", fontSize: 12.5 }}
              aria-label="並び順"
            >
              <option value="relevance">関連度</option>
              <option value="downloads">DL数</option>
              <option value="updated">更新日</option>
            </select>
            <button className="mc-btn mc-btn-primary" type="submit" disabled={loading}>
              {loading ? "検索中…" : "検索"}
            </button>
          </form>

          {provider === "curseforge" && status && !cfReady && (
            <Banner tone="warn">
              CurseForge の環境変数 <code>CURSEFORGE_API_KEY</code> が未設定です。Vercel の
              Settings → Environment Variables で設定して再デプロイすると検索できます。
              （キー不要の Modrinth はそのまま使えます）
            </Banner>
          )}

          {error && (
            <Banner tone={error.code === "missing_api_key" ? "warn" : "error"}>
              {error.message}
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
        <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
          {/* 左：検索結果 */}
          <div
            className="mc-scroll"
            style={{
              flex: "1 1 46%",
              overflowY: "auto",
              borderRight: "1px solid var(--mc-line)",
              padding: 10,
              display: "grid",
              gap: 8,
              alignContent: "start",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, color: "var(--mc-dim)" }}>
              <ProviderBadge provider={provider} />
              {result ? (
                <span>
                  全 {total.toLocaleString()} 件中 {hits.length} 件表示
                </span>
              ) : (
                <span>{loading ? "読み込み中…" : "—"}</span>
              )}
            </div>

            {loading && hits.length === 0 && <SkeletonList />}

            {!loading && hits.length === 0 && result && (
              <div style={{ padding: 20, textAlign: "center", color: "var(--mc-dim)", fontSize: 12.5 }}>
                該当するMODが見つかりませんでした。
              </div>
            )}

            {hits.map((hit) => {
              const active = selected?.provider === hit.provider && selected?.id === hit.id;
              const saved = alreadySaved.has(hit.slug.toLowerCase());
              return (
                <button
                  key={`${hit.provider}-${hit.id}`}
                  onClick={() => void openDetail(hit)}
                  className="fade-in"
                  style={{
                    textAlign: "left",
                    display: "flex",
                    gap: 9,
                    padding: 8,
                    borderRadius: 4,
                    background: active ? "rgba(110,232,110,.09)" : "rgba(255,255,255,.025)",
                    border: `1px solid ${active ? "rgba(110,232,110,.5)" : "var(--mc-line-soft)"}`,
                    cursor: "pointer",
                    color: "inherit",
                    font: "inherit",
                  }}
                >
                  <ModIcon url={hit.iconUrl} alt={hit.title} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 13.5 }}>{hit.title}</strong>
                      {saved && (
                        <span className="mc-chip" style={{ fontSize: 9.5, color: "#6ee86e", background: "rgba(110,232,110,.12)" }}>
                          保存済
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--mc-muted)", marginTop: 1 }} className="line-clamp-2">
                      {hit.description}
                    </div>
                    <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 4, alignItems: "center" }}>
                      <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>
                        ↓ {formatDownloads(hit.downloads)}
                      </span>
                      {hit.loaders.slice(0, 3).map((l) => (
                        <span
                          key={l}
                          className="mc-chip"
                          style={{ fontSize: 9.5, color: "#9aa3b2", background: "rgba(255,255,255,.05)" }}
                        >
                          {l}
                        </span>
                      ))}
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
                {loading ? "読み込み中…" : "もっと見る"}
              </button>
            )}
          </div>

          {/* 右：詳細 */}
          <div className="mc-scroll" style={{ flex: "1 1 54%", overflowY: "auto", padding: 14 }}>
            {!selected && (
              <div style={{ display: "grid", placeItems: "center", height: "100%", color: "var(--mc-dim)", textAlign: "center" }}>
                <div>
                  <PixelIcon art="book" size={44} />
                  <p style={{ marginTop: 10, fontSize: 12.5 }}>MODを選ぶと詳細が表示されます</p>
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
                onImport={(entry) => {
                  onImport(entry);
                  setImported((prev) => [...prev, entry.modId]);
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

function ModIcon({ url, alt }: { url: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <div
        className="mc-inset"
        style={{ width: 38, height: 38, display: "grid", placeItems: "center", flexShrink: 0 }}
      >
        <PixelIcon art="cobblestone" size={22} />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      width={38}
      height={38}
      loading="lazy"
      onError={() => setFailed(true)}
      style={{
        width: 38,
        height: 38,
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

function DetailPanel({
  detail,
  onImport,
  imported,
}: {
  detail: ApiModDetail;
  onImport: (entry: ModEntry) => void;
  imported: boolean;
}) {
  const [category, setCategory] = useState<ModCategory>(guessCategory(detail.categories));
  const [installed, setInstalled] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [note, setNote] = useState("");
  const [showBody, setShowBody] = useState(false);

  useEffect(() => {
    setCategory(guessCategory(detail.categories));
    setInstalled(false);
    setFavorite(false);
    setNote("");
    setShowBody(false);
  }, [detail.id, detail.categories]);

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
          <div style={{ fontSize: 11.5, color: "var(--mc-dim)", marginTop: 2 }}>
            {detail.slug} · ↓ {detail.downloads.toLocaleString()}
            {detail.followers > 0 && ` · ★ ${detail.followers.toLocaleString()}`}
            {detail.license && ` · ${detail.license}`}
          </div>
        </div>
      </div>

      <p style={{ margin: 0, fontSize: 13, color: "var(--mc-muted)", lineHeight: 1.7 }}>{detail.description}</p>

      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        {detail.categories.slice(0, 8).map((c) => (
          <span key={c} className="mc-chip" style={{ fontSize: 10.5, color: "#9aa3b2", background: "rgba(255,255,255,.04)" }}>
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
                <span key={l} className="mc-chip" style={{ fontSize: 10.5, color: "#4aa5e8", background: "rgba(74,165,232,.1)" }}>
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
                style={{ fontSize: 10.5, fontFamily: "var(--font-pixel)", color: "#c7cedb", background: "rgba(255,255,255,.05)" }}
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

      {/* 最新バージョン */}
      {latest && (
        <div className="mc-inset" style={{ padding: "8px 10px", fontSize: 11.5, display: "grid", gap: 3 }}>
          <span style={{ color: "var(--mc-dim)", fontSize: 10.5, letterSpacing: ".06em" }}>最新ファイル</span>
          <span style={{ fontFamily: "var(--font-pixel)", color: "#c7cedb", wordBreak: "break-all" }}>
            {latest.fileName ?? latest.versionNumber}
          </span>
          <span style={{ color: "var(--mc-dim)" }}>
            {latest.gameVersions.slice(0, 3).join(", ")} / {latest.loaders.join(", ") || "—"} ·{" "}
            {latest.published.slice(0, 10)}
          </span>
        </div>
      )}

      {detail.bodyText && (
        <div>
          <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={() => setShowBody((v) => !v)}>
            {showBody ? "説明文を閉じる" : "説明文を読む（取り込み時にメモへ保存）"}
          </button>
          {showBody && (
            <pre
              className="mc-scroll mc-inset"
              style={{
                margin: "8px 0 0",
                padding: 10,
                maxHeight: 220,
                overflow: "auto",
                fontSize: 11.5,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                color: "var(--mc-muted)",
                lineHeight: 1.7,
                fontFamily: "inherit",
              }}
            >
              {detail.bodyText}
            </pre>
          )}
        </div>
      )}

      {/* 取り込み設定 */}
      <div className="mc-inset" style={{ padding: 10, display: "grid", gap: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "var(--mc-accent)" }}>
          この内容でメモに追加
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
            onImport(entry);
          }}
          disabled={imported}
        >
          {imported ? "✓ メモに追加済み" : "＋ このMODをメモに追加"}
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
