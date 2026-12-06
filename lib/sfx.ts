"use client";

/**
 * UI 操作音（マイクラ風クリック）。
 *
 * - 効果音は 1 つの Audio を使い回し、連打時は currentTime を 0 に戻して鳴らす
 * - ブラウザの自動再生制限に備えて、最初のユーザー操作時に unlock しておく
 * - 「オン/オフ」設定は localStorage に保存し、既定はオン
 * - 設定は同一タブ内の複数コンポーネントへイベントで伝える
 */

const KEY = "mc-mod-memo:sound";
const SRC = "/sfx/minecraft_click.mp3";

let audio: HTMLAudioElement | null = null;
let enabled = true;
let loaded = false;
/** 最初の再生試行が自動再生ポリシーで拒否されたか */
let blocked = false;

/** 同一タブ内の購読者へ変更を通知するイベント名 */
const EVT = "mc-sound-change";

function ensureAudio(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!audio) {
    audio = new Audio(SRC);
    audio.preload = "auto";
    // 本物のクリック音（約 0.9 秒）は長めなので音量を控えめに
    audio.volume = 0.55;
    // 生成した短い音源なのでループはしない
    audio.loop = false;
  }
  return audio;
}

export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  const raw = window.localStorage.getItem(KEY);
  // 未設定ならオン（=click オン）
  enabled = raw === null ? true : raw === "1";
  return enabled;
}

export function setSoundEnabled(on: boolean) {
  enabled = on;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(KEY, on ? "1" : "0");
    window.dispatchEvent(new CustomEvent(EVT, { detail: on }));
  }
}

export function subscribeSound(cb: (on: boolean) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<boolean>).detail;
    cb(typeof detail === "boolean" ? detail : isSoundEnabled());
  };
  window.addEventListener(EVT, handler);
  return () => window.removeEventListener(EVT, handler);
}

/**
 * クリック音を鳴らす。
 * 設定オフ時・オーディオ未対応時は静かに何もしない（例外は投げない）。
 */
export function playClick() {
  if (typeof window === "undefined") return;
  if (!isSoundEnabled()) return;
  const a = ensureAudio();
  if (!a) return;
  try {
    a.muted = false;
    // 前の音が鳴っている最中なら頭から鳴らし直さず、
    // 二重に重なって「ザーッ」と濁るのを防ぐ（80ms 以内の再クリックは無視）
    if (!a.paused && a.currentTime < 0.08) return;
    a.currentTime = 0;
    const p = a.play();
    if (p && typeof p.catch === "function") {
      // 自動再生ポリシーで拒否されたら、次のクリック（= ユーザー操作）で鳴らす
      p.then(() => {
        blocked = false;
        loaded = true;
      }).catch(() => {
        blocked = true;
      });
    } else {
      loaded = true;
    }
  } catch {
    blocked = true;
  }
}

/**
 * クリックイベントのハンドラ冒頭で呼ぶ「同期 unlock」。
 * 自動再生でブロックされていた場合、この play() はユーザー操作の
 * コールスタック内で実行されるため許可される。
 */
export function unlockIfBlocked() {
  if (!blocked) return;
  const a = ensureAudio();
  if (!a) return;
  try {
    a.muted = false;
    a.currentTime = 0;
    const p = a.play();
    if (p && typeof p.catch === "function") {
      p.then(() => {
        blocked = false;
        loaded = true;
      }).catch(() => {});
    }
  } catch {
    /* 無視 */
  }
}

/**
 * 最初のポインタ操作でオーディオを有効化するためのウォームアップ。
 * 無音の play→pause でブラウザの許可を得ておくと、2 回目以降が確実に鳴る。
 */
export function warmupAudio() {
  if (typeof window === "undefined" || loaded) return;
  const a = ensureAudio();
  if (!a) return;
  try {
    a.muted = true;
    const p = a.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        a.pause();
        a.currentTime = 0;
        a.muted = false;
        loaded = true;
      }).catch(() => {
        a.muted = false;
      });
    } else {
      a.pause();
      a.currentTime = 0;
      a.muted = false;
    }
  } catch {
    a.muted = false;
  }
}
