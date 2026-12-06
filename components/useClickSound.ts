"use client";

import { useEffect } from "react";
import { playClick, preloadSfx, unlockIfBlocked, warmupAudio } from "@/lib/sfx";

/**
 * アプリ全体のボタンクリックで「マイクラ風クリック音」を鳴らす。
 *
 * 個々のボタンに onClick を足して回ると漏れる＆記述が散るので、
 * document に 1 つだけ委譲リスナーを置いて <button> を拾う。
 * 耳で聞く限りクリックと発音が同時になるよう、pointerdown で鳴らし
 * （click は mouseup 後に発火して体感が遅れる）、キーボード操作は keydown で鳴らす。
 */
export function useClickSound() {
  useEffect(() => {
    // 音源を先にデコードしておく（初回クリックで待たせない）
    preloadSfx();

    // 最初の操作でオーディオを解錠（自動再生制限対策）
    const warm = () => {
      unlockIfBlocked();
      warmupAudio();
    };
    window.addEventListener("pointerdown", warm, { once: true, capture: true });
    window.addEventListener("keydown", warm, { once: true, capture: true });

    const isButton = (t: EventTarget | null): boolean => {
      const el = t as HTMLElement | null;
      const btn = el?.closest?.("button, [role='button'], a[href]") as HTMLElement | null;
      if (!btn) return false;
      if (btn.hasAttribute("disabled")) return false;
      if (btn.getAttribute("aria-disabled") === "true") return false;
      return true;
    };

    // pointerdown: 押した瞬間（マウス・タッチ）
    const onDown = (e: PointerEvent) => {
      unlockIfBlocked();
      if (e.button !== 0) return; // 左のみ
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // 新規タブ等は無音
      if (!isButton(e.target)) return;
      playClick();
    };

    // keydown: Enter / Space でボタンを押したとき
    const onKey = (e: KeyboardEvent) => {
      unlockIfBlocked();
      if (e.key !== "Enter" && e.key !== " ") return;
      if (!isButton(e.target) && !isButton(document.activeElement)) return;
      playClick();
    };

    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", warm, true);
      window.removeEventListener("keydown", warm, true);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);
}
