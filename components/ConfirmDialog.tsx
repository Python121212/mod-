"use client";

import { useEffect, useRef } from "react";
import type { AskConfirm } from "@/lib/confirm";
import { PixelIcon } from "./PixelIcon";

type ConfirmOptions = Parameters<AskConfirm>[0];
export type ConfirmState = ConfirmOptions | null;

type Props = {
  state: ConfirmState;
  onResolve: (ok: boolean) => void;
};

/**
 * マイクラ GUI 風の確認ダイアログ。
 * ブラウザ標準の confirm() は OS の白いポップアップになりテーマから浮くため、
 * アプリ内のモーダルで置き換える（見た目・キーボード操作・aria を統一）。
 */
export function ConfirmDialog({ state, onResolve }: Props) {
  const okRef = useRef<HTMLButtonElement>(null);
  const open = !!state;

  useEffect(() => {
    if (!open) return;
    // ダイアログを開いたら OK ボタンへフォーカス（Enter で確定できる）
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onResolve(false);
      }
    };
    // capture: 背後のモーダル（MOD編集など）が Esc を先に拾わないように
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onResolve]);

  if (!state) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={state.title}
      className="fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onResolve(false);
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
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
        style={{ width: "min(440px, 100%)", overflow: "hidden" }}
      >
        {/* ヘッダー */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "11px 14px",
            borderBottom: "2px solid #0a0b0e",
            background:
              "linear-gradient(180deg, rgba(255,255,255,0.05), rgba(0,0,0,0.18))",
          }}
        >
          <PixelIcon
            art={state.danger ? "redstone" : "book"}
            size={24}
            title="確認"
          />
          <h2
            className="font-pixel"
            style={{ margin: 0, flex: 1, fontSize: 15, lineHeight: 1.4 }}
          >
            {state.title}
          </h2>
        </div>

        {/* 本文 */}
        <div style={{ padding: "16px 16px 14px" }}>
          {state.body && (
            <p
              style={{
                margin: 0,
                fontSize: 13,
                lineHeight: 1.75,
                color: "var(--mc-muted)",
                whiteSpace: "pre-line",
              }}
            >
              {state.body}
            </p>
          )}
        </div>

        {/* ボタン */}
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
            padding: "0 16px 16px",
          }}
        >
          <button
            type="button"
            className="mc-btn mc-btn-ghost"
            onClick={() => onResolve(false)}
          >
            {state.cancelLabel ?? "キャンセル"}
          </button>
          <button
            ref={okRef}
            type="button"
            className={`mc-btn ${state.danger ? "mc-btn-danger" : "mc-btn-primary"}`}
            onClick={() => onResolve(true)}
            style={{ minWidth: 104 }}
          >
            {state.okLabel ?? "OK"}
          </button>
        </div>
      </div>
    </div>
  );
}
