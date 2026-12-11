"use client";

import { useState } from "react";
import { AUTO_SIDE_LABEL } from "@/lib/autoSide";
import { PixelIcon } from "./PixelIcon";
import type { CompatCandidate, CompatPlan } from "./useCompatibleAutoAdd";

/**
 * 「必須依存を自動で追加」の確認パネル。
 *
 * いきなり追加せず、見つかった必須依存を理由つきで並べる。
 * 行そのものをタップしてオン/オフ（チェックボックスは置かない。
 * 狭い画面でチェックボックスが潰れたり、入力欄のスタイルを継承して
 * 巨大なバーになるのを避けるため）。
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

  const toggle = (k: string) =>
    setOff((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  return (
    <div
      className="mc-inset compat-panel"
      style={{
        padding: 10,
        display: "grid",
        gap: 8,
        background: "rgba(110,232,110,.06)",
        borderColor: "rgba(110,232,110,.35)",
      }}
    >
      {/* 見出し（閉じるは右上に固定せず、下の操作列にまとめる） */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <PixelIcon art="crafting-table" size={22} />
        <strong style={{ fontSize: 14 }}>必須依存の候補</strong>
        <span style={{ fontSize: 12, color: "var(--mc-muted)" }}>
          {plan.candidates.length > 0
            ? `${plan.candidates.length} 件 · このパック（${plan.loaderLabel}）で動くものだけ`
            : "候補はありません"}
        </span>
      </div>

      {plan.candidates.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: "var(--mc-text)" }}>
          このパックのMODは、外部の必須依存が無いか、すでに揃っています。
        </p>
      ) : (
        <>
          <p style={{ margin: 0, fontSize: 12, color: "var(--mc-muted)", lineHeight: 1.6 }}>
            行をタップすると追加する／しないを切り替えられます。
          </p>

          <div
            className="mc-scroll compat-list"
            style={{
              display: "grid",
              gap: 6,
              maxHeight: 260,
              overflowY: "auto",
              borderTop: "1px solid var(--mc-line-soft)",
              paddingTop: 6,
            }}
          >
            {plan.candidates.map((c) => {
              const k = keyOf(c);
              const on = !off.has(k);
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => !busy && toggle(k)}
                  aria-pressed={on}
                  disabled={busy}
                  className="compat-row"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "22px 1fr",
                    alignItems: "start",
                    gap: 8,
                    width: "100%",
                    textAlign: "left",
                    padding: "8px 9px",
                    background: on ? "rgba(110,232,110,.10)" : "rgba(255,255,255,.02)",
                    border: `1px solid ${on ? "rgba(110,232,110,.45)" : "var(--mc-line-soft)"}`,
                    borderRadius: 0,
                    color: "var(--mc-text)",
                    cursor: busy ? "default" : "pointer",
                    opacity: on ? 1 : 0.62,
                  }}
                >
                  {/* チェックの代わりに文字（□ / ✓） */}
                  <span
                    aria-hidden
                    style={{
                      fontFamily: "var(--font-pixel)",
                      fontSize: 15,
                      lineHeight: "20px",
                      color: on ? "#8dff8d" : "var(--mc-dim)",
                    }}
                  >
                    {on ? "✓" : "□"}
                  </span>
                  <span style={{ display: "grid", gap: 2, minWidth: 0 }}>
                    <span
                      style={{
                        fontSize: 13.5,
                        fontWeight: 700,
                        lineHeight: 1.35,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {c.name}
                    </span>
                    <span
                      style={{
                        fontSize: 11.5,
                        color: "var(--mc-muted)",
                        lineHeight: 1.5,
                        overflowWrap: "anywhere",
                      }}
                    >
                      「{c.from}」の必須依存 · {AUTO_SIDE_LABEL[c.side]}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {plan.skipped.length > 0 && (
            <details style={{ fontSize: 12, color: "var(--mc-muted)" }}>
              <summary style={{ cursor: "pointer", padding: "2px 0" }}>
                入れられなかった依存 {plan.skipped.length} 件
              </summary>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18, lineHeight: 1.6 }}>
                {plan.skipped.map((s, i) => (
                  <li key={`${s.name}-${i}`} style={{ overflowWrap: "anywhere" }}>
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
            <button className="mc-btn mc-btn-sm" disabled={busy} onClick={() => setOff(new Set())}>
              すべて選ぶ
            </button>
            <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} disabled={busy}>
              閉じる
            </button>
          </div>
          <span style={{ fontSize: 11.5, color: "var(--mc-muted)" }}>
            追加先（クライアント / サーバー）はMODの種類から自動で振り分けます
          </span>
        </>
      )}

      {plan.candidates.length === 0 && (
        <div>
          <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} disabled={busy}>
            閉じる
          </button>
        </div>
      )}
    </div>
  );
}
