"use client";

import { useEffect, useState } from "react";
import { fetchModDetail } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { ModGallery } from "./ModGallery";
import { TranslateBlock } from "./TranslateBlock";
import { useAutoTranslateJa } from "./useAutoTranslateJa";
import { CATEGORY_ICONS } from "@/lib/pixelarts";
import { categoryMeta, loaderMeta, type ModEntry } from "@/lib/types";
import { formatDate, hexToRgba } from "@/lib/utils";
import { PixelIcon } from "./PixelIcon";
import { CategoryChip, LoaderChip, VersionChip } from "./Chips";
import { ProviderBadge } from "./curseforge/ProviderBadge";
import { detectProvider } from "./ModCard";
import { guessPackSide } from "@/lib/autoSide";

type Props = {
  mod: ModEntry | null;
  onClose: () => void;
  onEdit: (mod: ModEntry) => void;
  onToggleInstalled: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  /** パックに追加（パックが無いときは undefined） */
  packs?: { id: string; name: string }[];
  onAddToPack?: (packId: string, side: "client" | "both" | "server") => void;
  /** jar をダウンロード（未指定ならボタン非表示） */
  onDownload?: (mod: ModEntry) => void;
  /** 共有メモの閲覧中：編集系ボタンを出さない */
  readOnly?: boolean;
};

function Section({
  title,
  icon,
  color,
  items,
  emptyText,
  onAdd,
}: {
  title: string;
  icon: string;
  color: string;
  items: string[];
  emptyText: string;
  onAdd?: () => void;
}) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
        <PixelIcon art={icon} size={16} />
        <h4 style={{ margin: 0, fontSize: 13, fontWeight: 700, color }}>{title}</h4>
        <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>{items.length}</span>
        {onAdd && (
          <button
            onClick={onAdd}
            style={{
              marginLeft: "auto",
              background: "none",
              border: "none",
              color: "var(--mc-dim)",
              cursor: "pointer",
              fontSize: 15,
              lineHeight: 1,
              padding: 0,
            }}
            aria-label={`${title}を追加`}
          >
            +
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p style={{ margin: 0, fontSize: 12, color: "var(--mc-dim)" }}>{emptyText}</p>
      ) : (
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {items.map((it) => (
            <span
              key={it}
              className="mc-chip"
              style={{
                color: "#c7cedb",
                background: hexToRgba(color, 0.09),
                borderColor: hexToRgba(color, 0.24),
                fontSize: 11.5,
              }}
            >
              {it}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function ModDetail({
  mod,
  onClose,
  onEdit,
  onToggleInstalled,
  onToggleFavorite,
  packs,
  onAddToPack,
  onDownload,
  readOnly = false,
}: Props) {
  const { locale } = useI18n();
  const ja = locale === "ja";
  const [showPackPicker, setShowPackPicker] = useState(false);
  /* 上流の詳細（画像・説明文）。未取得でも既存のメモ表示はそのまま動く */
  const [remote, setRemote] = useState<{
    gallery: string[];
    bodyText: string;
    key: string;
  } | null>(null);
  const [remoteState, setRemoteState] = useState<"idle" | "loading" | "error">("idle");
  useEffect(() => {
    if (!mod) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mod, onClose]);

  const provider = mod ? detectProvider(mod.links) : null;
  const remoteKey = mod && provider ? `${provider}:${mod.modId}` : "";

  useEffect(() => {
    if (!provider || !remoteKey) return;
    const ctrl = new AbortController();
    setRemoteState("loading");
    fetchModDetail(provider, mod?.modId ?? "", ctrl.signal)
      .then((d) => {
        setRemote({ gallery: d.gallery ?? [], bodyText: d.bodyText ?? "", key: remoteKey });
        setRemoteState("idle");
      })
      .catch((err) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setRemoteState("error");
      });
    return () => ctrl.abort();
  }, [provider, remoteKey]);

  const summaryJa = useAutoTranslateJa(mod?.summary ? [mod.summary] : [], ja);

  if (!mod) return null;
  const cat = categoryMeta(mod.category);
  const info = remote && remote.key === remoteKey ? remote : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${mod.name} の詳細`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        background: "rgba(4, 6, 9, 0.82)",
        backdropFilter: "blur(3px)",
        display: "grid",
        placeItems: "center",
        padding: 16,
      }}
    >
      <div
        className="mc-panel pop-in"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: "min(760px, 100%)",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* ヘッダー */}
        <div
          style={{
            padding: "14px 16px",
            borderBottom: "2px solid #0a0b0e",
            background: `linear-gradient(180deg, ${hexToRgba(cat.color, 0.16)}, rgba(0,0,0,.2))`,
          }}
        >
          <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            <div
              className="mc-inset"
              style={{
                padding: 8,
                background: hexToRgba(cat.color, 0.12),
                borderColor: hexToRgba(cat.color, 0.3),
              }}
            >
              <PixelIcon art={CATEGORY_ICONS[mod.category] ?? "cobblestone"} size={40} title={mod.name} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h2 className="font-pixel" style={{ margin: 0, fontSize: 20, lineHeight: 1.25 }}>
                  {mod.name}
                </h2>
                <code
                  style={{
                    fontSize: 12,
                    color: "var(--mc-dim)",
                    background: "#14171c",
                    padding: "1px 6px",
                    borderRadius: 0,
                    border: "1px solid #000",
                    boxShadow: "inset 0 1px 0 rgba(255,255,255,.08)",
                  }}
                >
                  {mod.modId}
                </code>
                {mod.installed && (
                  <span
                    className="mc-chip"
                    style={{ color: "#06140a", background: "#6ee86e", fontSize: 10.5 }}
                  >
                    ✓ 導入済み
                  </span>
                )}
                {(() => {
                  const p = detectProvider(mod.links);
                  return p ? <ProviderBadge provider={p} /> : null;
                })()}
              </div>
              <p style={{ margin: "4px 0 8px", fontSize: 13, color: "var(--mc-muted)" }}>
                {(ja ? summaryJa.get(mod.summary) : null) || mod.summary || "（説明なし）"}
              </p>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                <CategoryChip id={mod.category} />
                {mod.loader.map((l) => (
                  <LoaderChip key={l} id={l} />
                ))}
              </div>
            </div>
            <div style={{ display: "flex", gap: 4, alignItems: "flex-start" }}>
              {!readOnly && (
                <button
                  className="mc-btn mc-btn-ghost mc-btn-sm"
                  onClick={() => onToggleFavorite(mod.id)}
                  title={mod.favorite ? "お気に入り解除" : "お気に入り"}
                  style={{ color: mod.favorite ? "var(--mc-gold)" : "var(--mc-dim)", fontSize: 15 }}
                >
                  {mod.favorite ? "★" : "☆"}
                </button>
              )}
              <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} aria-label="閉じる">
                ✕
              </button>
            </div>
          </div>
        </div>

        {/* 本文 */}
        <div
          className="mc-scroll"
          style={{ padding: 16, overflowY: "auto", display: "grid", gap: 16 }}
        >
          {info && info.gallery.length > 0 && (
            <ModGallery images={info.gallery} title={mod.name} ja={ja} />
          )}

          {!info && remoteState === "loading" && (
            <div style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
              {ja ? "画像・説明文を読み込み中…" : "Loading screenshots…"}
            </div>
          )}

          {mod.mcVersions.length > 0 && (
            <div>
              <h4
                style={{
                  margin: "0 0 6px",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "var(--mc-dim)",
                  letterSpacing: "0.08em",
                }}
              >
                対応バージョン
              </h4>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                {mod.mcVersions.map((v) => (
                  <VersionChip key={v} version={v} />
                ))}
              </div>
            </div>
          )}

          {/* 依存関係をファイルツリー風に表示 */}
          {mod.depTree && mod.depTree.length > 0 && (
            <div>
              <h4
                style={{
                  margin: "0 0 6px",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "var(--mc-dim)",
                  letterSpacing: "0.08em",
                }}
              >
                依存関係ツリー
              </h4>
              <div
                className="mc-inset mc-scroll"
                style={{ padding: "8px 10px", fontFamily: "var(--font-pixel)", fontSize: 12 }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ color: "var(--mc-accent)" }}>▾</span>
                  <strong>{mod.name}</strong>
                </div>
                {(() => {
                  const order: Record<string, number> = { required: 0, optional: 2, incompatible: 1 };
                  const sorted = [...mod.depTree].sort(
                    (a, b) => (order[a.kind] ?? 3) - (order[b.kind] ?? 3)
                  );
                  return sorted.map((d, i) => {
                    const meta =
                      d.kind === "required"
                        ? { label: "必須", color: "#6ee86e" }
                        : d.kind === "incompatible"
                          ? { label: "非互換", color: "#e0503f" }
                          : { label: "任意", color: "#4aa5e8" };
                    return (
                      <div
                        key={`${d.name}-${i}`}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 5,
                          padding: "2px 0 2px 8px",
                          marginLeft: 6,
                          borderLeft: "1px solid var(--mc-line)",
                        }}
                      >
                        <span style={{ color: "var(--mc-line)", fontFamily: "monospace", whiteSpace: "pre" }}>
                          {i === sorted.length - 1 ? "└─" : "├─"}
                        </span>
                        {d.url ? (
                          <a
                            href={d.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              fontFamily: "var(--font-body)",
                              fontSize: 12,
                              textDecoration: d.kind === "incompatible" ? "line-through" : undefined,
                              opacity: d.kind === "incompatible" ? 0.75 : 1,
                            }}
                          >
                            {d.name}
                          </a>
                        ) : (
                          <span style={{ fontFamily: "var(--font-body)", fontSize: 12 }}>{d.name}</span>
                        )}
                        <span
                          className="mc-chip"
                          style={{
                            fontSize: 9,
                            color: meta.color,
                            background: `color-mix(in srgb, ${meta.color} 12%, transparent)`,
                          }}
                        >
                          {meta.label}
                        </span>
                        {d.autoAdded && (
                          <span className="mc-chip" style={{ fontSize: 9, color: "var(--mc-dim)", background: "rgba(255,255,255,.05)" }}>
                            自動追加
                          </span>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}

          {info?.bodyText ? (
            <TranslateBlock text={info.bodyText} ja={ja} maxHeight={280} />
          ) : remoteState === "error" ? (
            <div style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
              {ja
                ? "説明文・画像を取得できませんでした（配布元のAPIキー等をご確認ください）"
                : "Could not load screenshots/description from the provider."}
            </div>
          ) : null}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
            <Section
              title="必須依存"
              icon="iron-ingot"
              color="#e2e2e2"
              items={mod.dependencies}
              emptyText="依存なし"
            />
            <Section
              title="併用おすすめ"
              icon="emerald"
              color="#5ce08a"
              items={mod.compatible}
              emptyText="登録なし"
            />
            <Section
              title="競合・注意"
              icon="redstone"
              color="#e33c3c"
              items={mod.conflicts}
              emptyText="競合なし"
            />
          </div>

          <div>
            <h4
              style={{
                margin: "0 0 6px",
                fontSize: 12,
                fontWeight: 700,
                color: "var(--mc-dim)",
                letterSpacing: "0.08em",
              }}
            >
              詳細メモ
            </h4>
            <div
              className="mc-inset"
              style={{
                padding: "10px 12px",
                fontSize: 13,
                lineHeight: 1.8,
                whiteSpace: "pre-wrap",
                color: mod.memo ? "var(--mc-text)" : "var(--mc-dim)",
              }}
            >
              {mod.memo || "まだメモがありません。編集から追加できます。"}
            </div>
          </div>

          {mod.config && (
            <div>
              <h4
                style={{
                  margin: "0 0 6px",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "var(--mc-dim)",
                  letterSpacing: "0.08em",
                }}
              >
                設定値メモ
              </h4>
              <pre
                className="mc-inset"
                style={{
                  margin: 0,
                  padding: "10px 12px",
                  fontFamily: "var(--font-pixel)",
                  fontSize: 12.5,
                  color: "#b8e8b8",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {mod.config}
              </pre>
            </div>
          )}

          {mod.links.length > 0 && (
            <div>
              <h4
                style={{
                  margin: "0 0 6px",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "var(--mc-dim)",
                  letterSpacing: "0.08em",
                }}
              >
                リンク
              </h4>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {mod.links.map((l, i) => (
                  <a
                    key={`${l.url}-${i}`}
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mc-btn mc-btn-sm"
                    style={{ color: "var(--mc-blue)" }}
                  >
                    ↗ {l.label}
                  </a>
                ))}
              </div>
            </div>
          )}

          {mod.tags.length > 0 && (
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {mod.tags.map((t) => (
                <span
                  key={t}
                  className="mc-chip"
                  style={{
                    color: "var(--mc-dim)",
                    background: "rgba(255,255,255,.04)",
                    borderColor: "var(--mc-line-soft)",
                  }}
                >
                  #{t}
                </span>
              ))}
            </div>
          )}

          <div
            style={{
              display: "flex",
              gap: 12,
              fontSize: 11,
              color: "var(--mc-dim)",
              borderTop: "1px solid var(--mc-line-soft)",
              paddingTop: 10,
            }}
          >
            <span>登録: {formatDate(mod.createdAt)}</span>
            <span>更新: {formatDate(mod.updatedAt)}</span>
            <span>
              ローダー: {mod.loader.map((l) => loaderMeta(l).label).join(" / ") || "未設定"}
            </span>
          </div>
        </div>

        {/* フッター */}
        <div
          style={{
            display: "flex",
            gap: 8,
            padding: "10px 14px",
            borderTop: "1px solid var(--mc-line)",
            background: "rgba(0,0,0,.18)",
            flexWrap: "wrap",
          }}
        >
          {!readOnly && (
            <button
              className={`mc-btn ${mod.installed ? "" : "mc-btn-primary"}`}
              onClick={() => onToggleInstalled(mod.id)}
            >
              {mod.installed ? "導入済みを解除" : "✓ 導入済みにする"}
            </button>
          )}

          {packs && packs.length > 0 && onAddToPack && (
            <div style={{ position: "relative", display: "inline-block" }}>
              <button
                className="mc-btn"
                onClick={() => setShowPackPicker((v) => !v)}
                aria-expanded={showPackPicker}
              >
                <PixelIcon art="crafting-table" size={14} /> パックに追加
              </button>
              {showPackPicker && (
                <div
                  className="mc-panel pop-in"
                  style={{
                    position: "absolute",
                    bottom: "calc(100% + 6px)",
                    right: 0,
                    zIndex: 5,
                    minWidth: 260,
                    padding: 8,
                    display: "grid",
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>追加先のパックを選択</span>
                  {packs.map((p) => {
                    /* このMODに合う追加先を自動判定 */
                    const g = guessPackSide({
                      provider: detectProvider(mod.links) ?? undefined,
                      modId: mod.modId,
                      title: mod.name,
                      summary: mod.summary,
                      tags: mod.tags,
                      category: mod.category,
                    });
                    const color =
                      g.side === "client" ? "#4aa5e8" : g.side === "server" ? "#f2c94c" : "#6ee86e";
                    return (
                      <div key={p.id} style={{ display: "grid", gap: 3 }}>
                        <span style={{ fontSize: 11.5, fontWeight: 700 }}>{p.name}</span>
                        <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
                          <button
                            className="mc-btn mc-btn-sm"
                            onClick={() => {
                              onAddToPack(p.id, g.side);
                              setShowPackPicker(false);
                            }}
                            title={`自動判定: ${g.reason}`}
                            style={{
                              fontSize: 10,
                              padding: "2px 6px",
                              color,
                              borderColor: hexToRgba(color, 0.55),
                              background: hexToRgba(color, 0.13),
                            }}
                          >
                            ✨ 自動（{g.side === "client" ? "クライアント" : g.side === "server" ? "サーバー" : "両方"}）
                          </button>
                          {(
                            [
                              { id: "client", label: "クライアント", color: "#4aa5e8" },
                              { id: "both", label: "両方", color: "#6ee86e" },
                              { id: "server", label: "サーバー", color: "#f2c94c" },
                            ] as const
                          ).map((sd) => (
                            <button
                              key={sd.id}
                              className="mc-btn mc-btn-sm"
                              onClick={() => {
                                onAddToPack(p.id, sd.id);
                                setShowPackPicker(false);
                              }}
                              style={{
                                fontSize: 9.5,
                                padding: "2px 5px",
                                color: "var(--mc-dim)",
                                borderColor: "var(--mc-line-soft)",
                              }}
                            >
                              {sd.label.slice(0, 2)}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <div style={{ flex: 1 }} />
          {onDownload && !readOnly && (
            <button className="mc-btn" onClick={() => onDownload(mod)} title="jar ファイルを保存">
              ⬇ jar
            </button>
          )}
          {!readOnly && (
            <button className="mc-btn mc-btn-gold" onClick={() => onEdit(mod)}>
              編集
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
