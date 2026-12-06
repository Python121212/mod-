"use client";

import { useMemo, useState } from "react";
import { formatDownloads } from "@/lib/api/types";
import { PixelIcon } from "../PixelIcon";

export type DepNode = {
  name: string;
  slug: string | null;
  provider: "modrinth" | "curseforge";
  refId: string | null;
  url: string | null;
  kind: "required" | "optional" | "incompatible";
  detail?: {
    title: string;
    description: string;
    iconUrl: string | null;
    downloads: number;
    loaders: string[];
    gameVersions: string[];
    slug: string;
    url: string;
    categories: string[];
  } | null;
  error?: string;
  children?: DepNode[];
};

const KIND_META: Record<
  DepNode["kind"],
  { label: string; color: string; icon: string }
> = {
  required: { label: "必須", color: "#6ee86e", icon: "📦" },
  optional: { label: "任意", color: "#4aa5e8", icon: "🔗" },
  incompatible: { label: "非互換", color: "#e0503f", icon: "⚠" },
};

/** ファイルツリー風の罫線 */
function TreeLine({ depth, last, hasChildren }: { depth: number; last: boolean; hasChildren?: boolean }) {
  if (depth === 0) return null;
  return (
    <span
      aria-hidden
      style={{
        fontFamily: "monospace",
        color: "var(--mc-line)",
        whiteSpace: "pre",
        userSelect: "none",
        flexShrink: 0,
      }}
    >
      {last && !hasChildren ? "└─ " : "├─ "}
    </span>
  );
}

type Props = {
  root: {
    provider: string;
    id: string;
    slug: string;
    title: string;
    iconUrl: string | null;
    loaders: string[];
    gameVersions: string[];
    categories: string[];
  };
  deps: DepNode[];
  counts: { required: number; optional: number; incompatible: number };
  /** 選択中の依存（自動追加の対象） */
  selected: Set<string>;
  onToggle: (key: string) => void;
  onToggleAll: (kind: "required" | "optional", checked: boolean) => void;
  onToggleChild?: (parentKey: string, childKey: string) => void;
  selectedChildren?: Set<string>;
  loading?: boolean;
};

export function DepTree({
  root,
  deps,
  counts,
  selected,
  onToggle,
  onToggleAll,
  selectedChildren,
  onToggleChild,
  loading,
}: Props) {
  const [openChild, setOpenChild] = useState<Record<string, boolean>>({});
  const [showIncompat, setShowIncompat] = useState(true);

  const sorted = useMemo(() => {
    const order: Record<DepNode["kind"], number> = { required: 0, optional: 1, incompatible: 2 };
    return [...deps].sort((a, b) => {
      if (order[a.kind] !== order[b.kind]) return order[a.kind] - order[b.kind];
      return (b.detail?.downloads ?? 0) - (a.detail?.downloads ?? 0);
    });
  }, [deps]);

  const keyOf = (n: DepNode) => n.slug ?? n.refId ?? n.name.toLowerCase();
  const selectableRequired = sorted.filter((n) => n.kind === "required");
  const selectableOptional = sorted.filter((n) => n.kind === "optional");
  const incompatible = sorted.filter((n) => n.kind === "incompatible");

  if (loading) {
    return (
      <div className="mc-inset" style={{ padding: 14, display: "grid", gap: 6 }}>
        <span style={{ fontSize: 12, color: "var(--mc-dim)" }}>依存関係を解析中…</span>
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            style={{
              height: 22,
              borderRadius: 3,
              background:
                "linear-gradient(90deg, rgba(255,255,255,.03) 25%, rgba(255,255,255,.07) 50%, rgba(255,255,255,.03) 75%)",
              backgroundSize: "200% 100%",
              animation: "shimmer 1.3s infinite linear",
              marginLeft: i * 14,
            }}
          />
        ))}
        <style>{`@keyframes shimmer {0%{background-position:200% 0}100%{background-position:-200% 0}}`}</style>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      {/* ツリー本体 */}
      <div
        className="mc-inset"
        style={{ padding: "8px 10px", fontFamily: "var(--font-pixel)", fontSize: 12 }}
      >
        {/* ルート（このMOD） */}
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 0" }}>
          <span style={{ color: "var(--mc-accent)" }}>▾</span>
          <strong style={{ color: "var(--mc-text)" }}>{root.title}</strong>
          <span style={{ color: "var(--mc-dim)", fontFamily: "var(--font-body)", fontSize: 10.5 }}>
            (このMOD
            {counts.required + counts.optional > 0 && ` / 依存 ${counts.required + counts.optional}件`})
          </span>
        </div>

        {deps.length === 0 && (
          <div style={{ marginLeft: 16, color: "var(--mc-dim)", fontFamily: "var(--font-body)", fontSize: 11.5 }}>
            └─ 依存関係はありません
          </div>
        )}

        {/* 必須・任意 */}
        {sorted
          .filter((n) => n.kind !== "incompatible")
          .map((n, i, arr) => {
            const key = keyOf(n);
            const isLast = i === arr.length - 1;
            const meta = KIND_META[n.kind];
            const checked = selected.has(key);
            const children = n.children ?? [];
            const expanded = openChild[key];
            return (
              <div key={key} style={{ display: "grid", gap: 1 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "3px 0 3px 8px",
                    borderLeft: "1px solid var(--mc-line)",
                    marginLeft: 6,
                  }}
                >
                  <span style={{ color: "var(--mc-line)", fontFamily: "monospace", whiteSpace: "pre" }}>
                    {isLast ? "└─" : "├─"}
                  </span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggle(key)}
                    aria-label={`${n.name} を追加`}
                    style={{ width: 13, height: 13, accentColor: meta.color, padding: 0, flexShrink: 0 }}
                  />
                  {n.detail?.iconUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={n.detail.iconUrl}
                      alt=""
                      width={18}
                      height={18}
                      style={{ width: 18, height: 18, borderRadius: 2, objectFit: "cover", flexShrink: 0 }}
                    />
                  ) : (
                    <PixelIcon art="cobblestone" size={14} />
                  )}
                  <span style={{ flex: 1, minWidth: 0, fontFamily: "var(--font-body)", fontSize: 12 }}>
                    <span style={{ fontWeight: 700 }}>{n.name}</span>
                    <span
                      className="mc-chip"
                      style={{
                        marginLeft: 5,
                        fontSize: 9,
                        color: meta.color,
                        background: `color-mix(in srgb, ${meta.color} 12%, transparent)`,
                      }}
                    >
                      {meta.icon} {meta.label}
                    </span>
                    {n.detail && (
                      <span style={{ marginLeft: 5, fontSize: 10, color: "var(--mc-dim)" }}>
                        ↓ {formatDownloads(n.detail.downloads)}
                      </span>
                    )}
                    {!n.detail && n.error && (
                      <span style={{ marginLeft: 5, fontSize: 10, color: "var(--mc-dim)" }}>
                        （詳細なし）
                      </span>
                    )}
                  </span>
                  {children.length > 0 && (
                    <button
                      className="mc-btn mc-btn-ghost"
                      onClick={() => setOpenChild((o) => ({ ...o, [key]: !o[key] }))}
                      title="さらに依存を表示"
                      aria-expanded={!!expanded}
                      style={{ padding: "0 4px", fontSize: 10, borderBottomWidth: 1, lineHeight: 1.4, minHeight: 0 }}
                    >
                      {expanded ? "▾" : "▸"} {children.length}
                    </button>
                  )}
                  {n.detail?.url && (
                    <a
                      href={n.detail.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: 10, color: "var(--mc-blue)" }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      ↗
                    </a>
                  )}
                </div>

                {/* 孫依存 */}
                {expanded &&
                  children.map((c, ci) => {
                    const ck = `${key}/${c.slug ?? c.refId ?? c.name.toLowerCase()}`;
                    const cMeta = KIND_META[c.kind];
                    return (
                      <div
                        key={ck}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 5,
                          padding: "2px 0 2px 26px",
                          marginLeft: 6,
                          borderLeft: "1px solid var(--mc-line-soft)",
                        }}
                      >
                        <span style={{ color: "var(--mc-line-soft)", fontFamily: "monospace", whiteSpace: "pre" }}>
                          {ci === children.length - 1 ? "└─" : "├─"}
                        </span>
                        {onToggleChild && (
                          <input
                            type="checkbox"
                            checked={selectedChildren?.has(ck) ?? false}
                            onChange={() => onToggleChild(key, ck)}
                            aria-label={`${c.name} を追加`}
                            style={{ width: 12, height: 12, accentColor: cMeta.color, padding: 0, flexShrink: 0 }}
                          />
                        )}
                        <span style={{ fontSize: 11, fontFamily: "var(--font-body)", color: "var(--mc-muted)" }}>
                          {c.name}
                          <span style={{ marginLeft: 4, fontSize: 9, color: cMeta.color }}>
                            {cMeta.label}
                          </span>
                        </span>
                      </div>
                    );
                  })}
              </div>
            );
          })}

        {/* 非互換 */}
        {incompatible.length > 0 && showIncompat && (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 6, paddingLeft: 8 }}>
              <span style={{ color: "var(--mc-line)", fontFamily: "monospace" }}>├─</span>
              <span style={{ fontSize: 10.5, color: "var(--mc-red)", fontFamily: "var(--font-body)", fontWeight: 700 }}>
                ⚠ 競合（追加されません）
              </span>
            </div>
            {incompatible.map((n, i) => (
              <div
                key={keyOf(n)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "2px 0 2px 26px",
                  marginLeft: 6,
                  color: "var(--mc-muted)",
                }}
              >
                <span style={{ color: "var(--mc-line)", fontFamily: "monospace", whiteSpace: "pre" }}>
                  {i === incompatible.length - 1 ? "└─" : "├─"}
                </span>
                <span style={{ fontSize: 11, textDecoration: "line-through", opacity: 0.75 }}>{n.name}</span>
              </div>
            ))}
          </>
        )}
      </div>

      {/* 一括選択 */}
      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center", fontSize: 11 }}>
        {selectableRequired.length > 0 && (
          <>
            <span style={{ color: "var(--mc-dim)" }}>必須 {selectableRequired.length}件:</span>
            <button
              className="mc-btn mc-btn-sm"
              onClick={() => onToggleAll("required", true)}
            >
              すべて選択
            </button>
            <button
              className="mc-btn mc-btn-sm mc-btn-ghost"
              onClick={() => onToggleAll("required", false)}
            >
              解除
            </button>
          </>
        )}
        {selectableOptional.length > 0 && (
          <>
            <span style={{ color: "var(--mc-dim)", marginLeft: 4 }}>任意 {selectableOptional.length}件:</span>
            <button className="mc-btn mc-btn-sm" onClick={() => onToggleAll("optional", true)}>
              すべて
            </button>
            <button
              className="mc-btn mc-btn-sm mc-btn-ghost"
              onClick={() => onToggleAll("optional", false)}
            >
              解除
            </button>
          </>
        )}
        {incompatible.length > 0 && (
          <button
            className="mc-btn mc-btn-sm mc-btn-ghost"
            onClick={() => setShowIncompat((v) => !v)}
          >
            {showIncompat ? "競合を隠す" : "競合を表示"}
          </button>
        )}
      </div>
    </div>
  );
}
