"use client";

/**
 * UI 操作音（マイクラ風クリック）。
 *
 * 「クリックした瞬間に鳴る」ことを最優先にしている:
 * - 音源は先頭無音を切った WAV（MP3 はエンコーダ遅延が約 25ms 乗るため使わない）
 * - HTMLAudioElement ではなく Web Audio API の AudioBuffer 再生。
 *   デコード済みバッファを AudioContext の currentTime に直接予約するので
 *   play() 呼び出しと発音の間に待ちが入らない
 * - AudioContext は最初のユーザー操作で resume し、以後は使い回す
 * - 設定は localStorage に保存（既定オン）、同一タブ内へイベントで伝播
 */

const KEY = "mc-mod-memo:sound";
const SRC = "/sfx/minecraft_click.wav";

type SfxState = {
  ctx: AudioContext | null;
  buffer: AudioBuffer | null;
  /** 読み込み中なら resolve される Promise */
  loading: Promise<void> | null;
  enabled: boolean;
  /** ユーザー操作で resume 済みか */
  unlocked: boolean;
};

const st: SfxState = {
  ctx: null,
  buffer: null,
  loading: null,
  enabled: true,
  unlocked: false,
};

const EVT = "mc-sound-change";

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!st.ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      st.ctx = new AC();
    } catch {
      return null;
    }
  }
  return st.ctx;
}

/** 音源をデコードして保持する（初回のみ） */
function load(): Promise<void> {
  if (st.buffer) return Promise.resolve();
  if (st.loading) return st.loading;
  const ctx = getCtx();
  if (!ctx) return Promise.resolve();
  st.loading = (async () => {
    try {
      const res = await fetch(SRC, { cache: "force-cache" });
      const ab = await res.arrayBuffer();
      st.buffer = await ctx.decodeAudioData(ab);
    } catch {
      st.buffer = null;
    } finally {
      st.loading = null;
    }
  })();
  return st.loading;
}

export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  const raw = window.localStorage.getItem(KEY);
  st.enabled = raw === null ? true : raw === "1";
  return st.enabled;
}

export function setSoundEnabled(on: boolean) {
  st.enabled = on;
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
 * ユーザー操作のコールスタック内で呼ぶと AudioContext を解錠し、
 * 同時に音源の読み込みを開始する。
 */
export function warmupAudio() {
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  st.unlocked = true;
  void load();
}

/** クリック音を即座に鳴らす */
export function playClick() {
  if (typeof window === "undefined") return;
  if (!isSoundEnabled()) return;
  const ctx = getCtx();
  if (!ctx) return;

  // サスペンド状態なら（ユーザー操作中なので）同期レンジで resume を投げる
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  st.unlocked = true;

  const fire = () => {
    if (!st.buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = st.buffer;
    const gain = ctx.createGain();
    // 連打で音が重なって濁らないよう、ごく短い間だけ間引く
    gain.gain.value = 0.8;
    src.connect(gain).connect(ctx.destination);
    // 予約なし = 即時再生。currentTime を指定しても良いが
    // 「今」を渡すことで余計なレイテンシを作らない
    src.start(ctx.state === "running" ? ctx.currentTime : 0);
  };

  if (st.buffer) {
    fire();
  } else {
    // まだデコードできていなければ、読み込み完了後すぐ鳴らす
    void load().then(fire);
  }
}

/**
 * クリックイベントのハンドラ冒頭で呼ぶ。
 * AudioContext が自動再生ポリシーで止まっていても、
 * ここ（= ユーザー操作中）で resume すれば確実に復帰する。
 */
export function unlockIfBlocked() {
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === "suspended" || !st.unlocked) {
    ctx.resume().catch(() => {});
    st.unlocked = true;
    void load();
  }
}

/** 事前読み込み（ページ表示後に呼ぶ） */
export function preloadSfx() {
  const ctx = getCtx();
  if (!ctx) return;
  void load();
}
