"use client";

import { useEffect } from "react";
import { playClick, unlockIfBlocked, warmupAudio } from "@/lib/sfx";

/**
 * アプリ全体のボタンクリックで「マイクラ風クリック音」を鳴らす。
 *
 * 個々のボタンに onClick を足して回ると漏れる＆記述が散るので、
 * document に 1 つだけ委譲リスナーを置いて <button> を拾う。
 * - 無効ボタン・修飾キー付きクリック（新規タブ等）・右クリックは鳴らさない
 * - ダイアログの背景クリックなどは button ではないので鳴らない
 */
export function useClickSound() {
  useEffect(() => {
    // 最初の操作でオーディオを解錠（自動再生制限対策）
    const warm = () => warmupAudio();
    window.addEventListener("pointerdown", warm, { once: true });
    window.addEventListener("keydown", warm, { once: true });

    const onClick = (e: MouseEvent) => {
      // 以前ブロックされていたら、このイベント（ユーザー操作）内で解錠して鳴らす
      unlockIfBlocked();
      if (e.button !== 0) return; // 左クリックのみ
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // 新規タブ等は無音
      const el = e.target as HTMLElement | null;
      const btn = el?.closest("button, [role='button']") as HTMLElement | null;
      if (!btn) return;
      if (btn.hasAttribute("disabled") || btn.getAttribute("aria-disabled") === "true") return;
      playClick();
    };
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("pointerdown", warm);
      window.removeEventListener("keydown", warm);
      document.removeEventListener("click", onClick);
    };
  }, []);
}
