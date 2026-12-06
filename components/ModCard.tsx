"use client";

import { CATEGORY_ICONS } from "@/lib/pixelarts";
import { categoryMeta, LOADERS, type LoaderId, type ModEntry } from "@/lib/types";
import { hexToRgba } from "@/lib/utils";
import { TimeAgo } from "./TimeAgo";
import { PixelIcon } from "./PixelIcon";
import { CategoryChip, LoaderChip } from "./Chips";
import { ProviderBadge } from "./curseforge/ProviderBadge";
import { useI18n } from "@/lib/i18n";

/** links から取得元プロバイダを推定 */
export function detectProvider(links: { label: string; url: string }[]): "modrinth" | "curseforge" | null {
  for (const l of links) {
    const u = l.url.toLowerCase();
    if (u.includes("modrinth.com")) return "modrinth";
    if (u.includes("curseforge.com")) return "curseforge";
  }
  return null;
}

type Props = {
  mod: ModEntry;
  onOpen: (id: string) => void;
  onToggleInstalled: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onDownload?: (mod: ModEntry) => void;
  /** カードから直接削除（確認ダイアログは呼び出し側） */
  onDelete?: (mod: ModEntry) => void;
  query?: string;
  /** 共有プレビューなど、自分のデータではないカード（操作ボタンを隠す） */
  readOnly?: boolean;
};

function highlight(text: string, q?: string) {
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark
        style={{
          background: "rgba(242, 201, 76, 0.28)",
          color: "#ffe9a0",
          borderRadius: 0,
          padding: "0 1px",
        }}
      >
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export function ModCard({
  mod,
  onOpen,
  onToggleInstalled,
  onToggleFavorite,
  onDownload,
  onDelete,
  query,
  readOnly = false,
}: Props) {
  const cat = categoryMeta(mod.category);
  const { t, locale } = useI18n();
  return (
    <article
      className="mc-panel mc-card fade-in"
      style={{
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        position: "relative",
        boxShadow: mod.installed ? `inset 4px 0 0 ${cat.color}, 0 4px 0 rgba(0,0,0,.45), 0 10px 26px rgba(0,0,0,.45)` : undefined,
        opacity: mod.installed ? 1 : 0.92,
        cursor: "pointer",
      }}
      onClick={() => onOpen(mod.id)}
    >
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <div
          className="mc-inset mc-slot"
          style={{
            padding: 6,
            display: "grid",
            placeItems: "center",
            boxShadow: `inset 0 0 0 2px ${hexToRgba(cat.color, 0.35)}, inset 0 2px 8px rgba(0,0,0,.65)`,
          }}
        >
          <PixelIcon art={CATEGORY_ICONS[mod.category] ?? "cobblestone"} size={28} />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
            <h3
              className="font-pixel"
              style={{ margin: 0, fontSize: 15, lineHeight: 1.3, letterSpacing: "0.01em" }}
            >
              {highlight(mod.name, query)}
            </h3>
            <code style={{ fontSize: 11, color: "var(--mc-dim)" }}>
              {highlight(mod.modId, query)}
            </code>
            {mod.installed && (
              <span
                className="mc-chip"
                style={{
                  color: "#0a1a08",
                  background: "linear-gradient(180deg,#8bf07e,#4fbf45)",
                  borderColor: "#1d4d18",
                  fontSize: 10,
                  padding: "0 5px",
                }}
              >
                {t("card.installed")}
              </span>
            )}
            {(() => {
              const p = detectProvider(mod.links);
              return p ? <ProviderBadge provider={p} size="sm" /> : null;
            })()}
          </div>
          <p
            style={{
              margin: "4px 0 0",
              fontSize: 12.5,
              color: "var(--mc-muted)",
              lineHeight: 1.55,
            }}
            className="line-clamp-2"
          >
            {mod.summary || t("card.noDescription")}
          </p>
        </div>

        <button
          className="mc-btn mc-btn-ghost mc-btn-sm"
          title={mod.favorite ? t("card.unfavorite") : t("card.favorite")}
          aria-label={mod.favorite ? t("card.unfavorite") : t("card.favorite")}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(mod.id);
          }}
          style={{
            padding: "2px 5px",
            fontSize: 14,
            lineHeight: 1,
            color: mod.favorite ? "var(--mc-gold)" : "var(--mc-dim)",
            filter: mod.favorite ? "drop-shadow(0 0 4px rgba(242,201,76,.5))" : undefined,
          }}
        >
          {mod.favorite ? "★" : "☆"}
        </button>
      </div>

      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        <CategoryChip id={mod.category} />
        {mod.loader.slice(0, 3).map((l) => (
          <LoaderChip key={l} id={l as LoaderId} small />
        ))}
        {mod.loader.length > 3 && (
          <span className="mc-chip" style={{ color: "var(--mc-dim)", fontSize: 10 }}>
            +{mod.loader.length - 3}
          </span>
        )}
      </div>

      <div
        style={{
          display: "flex",
          gap: 6,
          alignItems: "center",
          justifyContent: "space-between",
          borderTop: "1px solid var(--mc-line-soft)",
          paddingTop: 8,
          marginTop: "auto",
        }}
      >
        <div style={{ display: "flex", gap: 3, flexWrap: "wrap", minWidth: 0 }}>
          {mod.mcVersions.slice(0, 2).map((v) => (
            <span
              key={v}
              style={{
                fontFamily: "var(--font-pixel)",
                fontSize: 10.5,
                color: "#c8ced8",
                background: "#181b21",
                border: "1px solid #000",
                boxShadow: "inset 0 1px 0 rgba(255,255,255,.08)",
                padding: "0 4px",
              }}
            >
              {v}
            </span>
          ))}
          {mod.mcVersions.length > 2 && (
            <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>
              +{mod.mcVersions.length - 2}
            </span>
          )}
          <span style={{ fontSize: 10.5, color: "var(--mc-dim)", marginLeft: 4 }}>
            <TimeAgo iso={mod.updatedAt} />
          </span>
        </div>

        <div style={{ display: "flex", gap: 4 }}>
          {onDelete && (
            <button
              className="mc-btn mc-btn-sm mc-btn-ghost"
              title={t("card.deleteMemo")}
              aria-label={
                locale === "ja" ? `${mod.name} のメモを削除` : `Delete the note for ${mod.name}`
              }
              onClick={(e) => {
                e.stopPropagation();
                onDelete(mod);
              }}
              style={{
                fontSize: 11,
                padding: "2px 6px",
                color: "#e8796a",
              }}
            >
              ✕
            </button>
          )}
          {onDownload && !readOnly && (
            <button
              className="mc-btn mc-btn-sm"
              title={t("card.downloadJar")}
              aria-label={
                locale === "ja" ? `${mod.name} の jar をダウンロード` : `Download ${mod.name} jar`
              }
              onClick={(e) => {
                e.stopPropagation();
                onDownload(mod);
              }}
              style={{ fontSize: 11 }}
            >
              ⬇
            </button>
          )}
          {readOnly ? (
            <button
              className="mc-btn mc-btn-sm"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(mod.id);
              }}
              style={{ fontSize: 11 }}
            >
              {t("card.details")}
            </button>
          ) : (
            <button
              className={`mc-btn mc-btn-sm ${mod.installed ? "" : "mc-btn-primary"}`}
              onClick={(e) => {
                e.stopPropagation();
                onToggleInstalled(mod.id);
              }}
              style={{ fontSize: 11 }}
            >
              {mod.installed ? t("card.installedShort") : t("card.install")}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export { LOADERS };
