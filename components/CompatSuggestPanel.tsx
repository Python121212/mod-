"use client";

import { useState } from "react";
import { AUTO_SIDE_LABEL } from "@/lib/autoSide";
import { PixelIcon } from "./PixelIcon";
import type { CompatCandidate, CompatPlan } from "./useCompatibleAutoAdd";

/**
 * 「互換MODを自動で追加」の確認パネル。
 * いきなり追加せず、見つかった候補を理由つきで並べて、
 * チェックを外したものは入れない（勝手にパックが膨らまない）。
 */
export function CompatSuggestPanel({
  plan,
  busy,
  progress,
  onApply,
  onClose,
}: {
  plan: CompatPlan;
  busy: boolean;
  progress: string;
  onApply: (chosen: CompatCandidate[]) => void;
  onClose: () => void;
}) {
  const [off, setOff] = useState<Set<string>>(new Set());
  const keyOf = (c: CompatCandidate) => c.entry?.id ?? `${c.provider}:${c.slug ?? c.name}`;
  const chosen = plan.candidates.filter((c) => !off.has(keyOf(c)));
  const required = plan.candidates.filter((c) => c.reason === "required").length;

  return (
    <div
      className="mc-inset"
      style={{
        padding: 10,
        display: "grid",
        gap: 8,
        background: "rgba(110,232,110,.06)",
        borderColor: "rgba(110,232,110,.35)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <PixelIcon art="crafting-table" size={22} />
        <strong style={{ fontSize: 13 }}>互換MODの候補</strong>
        <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
          {plan.candidates.length > 0
            ? `${plan.candidates.length} 件（必須依存 ${required} 件 / 相性MOD ${
                plan.candidates.length - required
              } 件）· 追加後に動く組み合わせにします`
            : "候補は見つかりませんでした"}
        </span>
        <div style={{ flex: 1 }} />
        <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} disabled={busy}>
          閉じる
        </button>
      </div>

      {plan.candidates.length === 0 ? (
        <p style={{ margin: 0, fontSize: 12, color: "var(--mc-muted)" }}>
          このパックのMODは、外部の必須依存や併用MODが無いか、すでに揃っています。
        </p>
      ) : (
        <>
          <div
            className="mc-scroll"
            style={{
              display: "grid",
              gap: 4,
              maxHeight: 220,
              overflowY: "auto",
              borderTop: "1px solid var(--mc-line-soft)",
              paddingTop: 6,
            }}
          >
            {plan.candidates.map((c) => {
              const k = keyOf(c);
              const on = !off.has(k);
              return (
                <label
                  key={k}
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "flex-start",
                    fontSize: 12,
                    padding: "4px 6px",
                    borderRadius: 4,
                    background: on ? "rgba(255,255,255,.04)" : "transparent",
                    cursor: busy ? "default" : "pointer",
                    opacity: on ? 1 : 0.55,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={busy}
                    onChange={() =>
                      setOff((prev) => {
                        const next = new Set(prev);
                        if (next.has(k)) next.delete(k);
                        else next.add(k);
                        return next;
                      })
                    }
                    style={{ marginTop: 2 }}
                  />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ fontWeight: 700 }}>{c.name}</span>{" "}
                    <span
                      className="mc-chip"
                      style={{
                        fontSize: 10,
                        color: c.reason === "required" ? "#ffd06e" : "#8dff8d",
                        background:
                          c.reason === "required"
                            ? "rgba(255,208,110,.14)"
                            : "rgba(110,232,110,.14)",
                      }}
                    >
                      {c.reason === "required" ? "必須依存" : "相性MOD"}
                    </span>{" "}
                    <span style={{ color: "var(--mc-dim)", fontSize: 11 }}>
                      「{c.from}」より · {AUTO_SIDE_LABEL[c.side]}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>

          {plan.skipped.length > 0 && (
            <details style={{ fontSize: 11, color: "var(--mc-dim)" }}>
              <summary style={{ cursor: "pointer" }}>
                見つからなかった依存 {plan.skipped.length} 件
              </summary>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {plan.skipped.map((s, i) => (
                  <li key={`${s.name}-${i}`}>
                    {s.name} — {s.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button
              className="mc-btn mc-btn-sm mc-btn-primary"
              disabled={busy || chosen.length === 0}
              onClick={() => onApply(chosen)}
            >
              {busy ? progress || "追加中…" : `選んだ ${chosen.length} 件を追加`}
            </button>
            <button
              className="mc-btn mc-btn-sm"
              disabled={busy}
              onClick={() =>
                setOff(new Set(plan.candidates.filter((c) => c.reason !== "required").map(keyOf)))
              }
              title="必須依存だけを残す"
            >
              必須だけ
            </button>
            <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>
              追加先はMODの種類から自動で振り分けます
            </span>
          </div>
        </>
      )}
    </div>
  );
}
