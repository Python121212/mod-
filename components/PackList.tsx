"use client";

import { useMemo, useState } from "react";
import { PACK_SIDES, type ModEntry, type ModPack, type PackSide } from "@/lib/types";
import { THEME_ICON, themeLabel, type PackTheme } from "@/lib/random";
import { useI18n } from "@/lib/i18n";
import { hexToRgba } from "@/lib/utils";
import { PixelIcon } from "./PixelIcon";
import { TimeAgo } from "./TimeAgo";

const SIDE_COLOR: Record<PackSide, string> = {
  client: "#4aa5e8",
  both: "#6ee86e",
  server: "#f2c94c",
};

type Props = {
  packs: ModPack[];
  mods: ModEntry[];
  onOpen: (pack: ModPack) => void;
  onNew: () => void;
  onDelete: (pack: ModPack) => void;
  onExport: (pack: ModPack) => void;
};

/** パック内をクライアント/両方/サーバーに分けた集計 */
export function packBreakdown(pack: ModPack) {
  const by: Record<PackSide, number> = { client: 0, both: 0, server: 0 };
  pack.mods.forEach((m) => {
    by[m.side] = (by[m.side] ?? 0) + 1;
  });
  return by;
}

export function PackList({ packs, mods, onOpen, onNew, onDelete, onExport }: Props) {
  const modMap = useMemo(() => new Map(mods.map((m) => [m.id, m])), [mods]);
  const { locale } = useI18n();

  if (packs.length === 0) {
    return (
      <div className="mc-panel" style={{ padding: "44px 24px", textAlign: "center", display: "grid", gap: 6, justifyItems: "center" }}>
        <PixelIcon art="crafting-table" size={56} />
        <h2 className="font-pixel" style={{ margin: "10px 0 0", fontSize: 19 }}>
          まだ MOD パックがありません
        </h2>
        <p style={{ margin: 0, maxWidth: 460, fontSize: 13, color: "var(--mc-muted)" }}>
          パックを作ると、MOD を「クライアントのみ / 両方 / サーバーのみ」に振り分けて管理できます。
          サーバーに配る分と、自分のクライアントに入れる分を間違えなくなります。
        </p>
        <button className="mc-btn mc-btn-primary" onClick={onNew} style={{ marginTop: 10 }}>
          ＋ 最初のパックを作る
        </button>
      </div>
    );
  }

  return (
    <div className="card-grid">
      {packs.map((pack) => {
        const by = packBreakdown(pack);
        const total = pack.mods.length;
        return (
          <article
            key={pack.id}
            className="mc-panel fade-in"
            style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8, cursor: "pointer" }}
            onClick={() => onOpen(pack)}
          >
            <div style={{ display: "flex", gap: 9, alignItems: "flex-start" }}>
              <div className="mc-inset" style={{ padding: 6, display: "grid", placeItems: "center" }}>
                <PixelIcon art="crafting-table" size={26} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h3 className="font-pixel" style={{ margin: 0, fontSize: 15, lineHeight: 1.3 }}>
                  {pack.name}
                </h3>
                <div style={{ fontSize: 11, color: "var(--mc-dim)", marginTop: 2, display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {pack.mcVersion && (
                    <span style={{ fontFamily: "var(--font-pixel)" }}>MC {pack.mcVersion}</span>
                  )}
                  <span style={{ textTransform: "capitalize" }}>{pack.loader}</span>
                  <span>· {total} MOD</span>
                  {pack.theme && (
                    <span
                      className="mc-chip"
                      style={{ fontSize: 9.5, color: "#ffe9a0", background: "rgba(242,201,76,.12)", display: "inline-flex", gap: 3, alignItems: "center" }}
                    >
                      <PixelIcon art={THEME_ICON[pack.theme as PackTheme] ?? "crafting-table"} size={10} />
                      {pack.themeName ?? themeLabel(pack.theme as PackTheme, locale)}
                    </span>
                  )}
                </div>
              </div>
              <button
                className="mc-btn mc-btn-ghost mc-btn-sm"
                title="パックを削除"
                aria-label="パックを削除"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(pack);
                }}
                style={{ padding: "2px 6px", fontSize: 12, color: "var(--mc-dim)" }}
              >
                ✕
              </button>
            </div>

            {pack.description && (
              <p style={{ margin: 0, fontSize: 12.5, color: "var(--mc-muted)", lineHeight: 1.55 }} className="line-clamp-2">
                {pack.description}
              </p>
            )}

            {/* クライアント / 両方 / サーバー の内訳 */}
            <div style={{ display: "grid", gap: 4 }}>
              <div style={{ display: "flex", height: 7, borderRadius: 0, overflow: "hidden", background: "rgba(255,255,255,.05)" }}>
                {PACK_SIDES.map((s) =>
                  by[s.id] > 0 ? (
                    <div
                      key={s.id}
                      title={`${s.short}: ${by[s.id]}件`}
                      style={{ flex: by[s.id], background: SIDE_COLOR[s.id] }}
                    />
                  ) : null
                )}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 10.5 }}>
                {PACK_SIDES.map((s) => (
                  <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--mc-dim)" }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 0,
                        background: SIDE_COLOR[s.id],
                        display: "inline-block",
                      }}
                    />
                    {s.short} <strong style={{ color: SIDE_COLOR[s.id] }}>{by[s.id]}</strong>
                  </span>
                ))}
              </div>
            </div>

            {/* MOD アイコン列 */}
            <div style={{ display: "flex", gap: 3, flexWrap: "wrap", minHeight: 22 }}>
              {pack.mods.slice(0, 10).map((pm) => {
                const m = modMap.get(pm.memoModId);
                if (!m) return null;
                return (
                  <span
                    key={pm.memoModId}
                    title={`${m.name}（${PACK_SIDES.find((s) => s.id === pm.side)?.short}）`}
                    style={{
                      fontSize: 9.5,
                      padding: "1px 5px",
                      borderRadius: 0,
                      background: hexToRgba(SIDE_COLOR[pm.side], 0.14),
                      border: `1px solid ${hexToRgba(SIDE_COLOR[pm.side], 0.35)}`,
                      color: "#c7cedb",
                      maxWidth: 110,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {m.name}
                  </span>
                );
              })}
              {pack.mods.length > 10 && (
                <span style={{ fontSize: 9.5, color: "var(--mc-dim)", alignSelf: "center" }}>
                  +{pack.mods.length - 10}
                </span>
              )}
              {pack.mods.length === 0 && (
                <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>MOD 未登録</span>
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
                fontSize: 10.5,
                color: "var(--mc-dim)",
              }}
            >
              <span>
                <TimeAgo iso={pack.updatedAt} />
              </span>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  className="mc-btn mc-btn-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onExport(pack);
                  }}
                  title="このパックを JSON で書き出す"
                >
                  ↓ 書き出し
                </button>
                <button
                  className="mc-btn mc-btn-sm mc-btn-primary"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(pack);
                  }}
                >
                  開く
                </button>
              </div>
            </div>
          </article>
        );
      })}

      <button
        className="mc-panel fade-in"
        onClick={onNew}
        style={{
          padding: 12,
          display: "grid",
          placeItems: "center",
          gap: 6,
          minHeight: 180,
          cursor: "pointer",
          color: "var(--mc-muted)",
          border: "1px dashed var(--mc-line)",
          background: "transparent",
        }}
      >
        <span style={{ fontSize: 28, lineHeight: 1 }}>＋</span>
        <span style={{ fontSize: 13, fontWeight: 700 }}>新しいパックを作る</span>
      </button>
    </div>
  );
}

export { SIDE_COLOR };
