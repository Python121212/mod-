"use client";

import { useEffect, useState } from "react";
import { getLocale, type Locale } from "@/lib/i18n";

/**
 * PWA 用のクライアント処理。
 * - /sw.js を登録（本番のみ。開発中はキャッシュが邪魔になるため除外）
 * - <html lang> を現在の言語に合わせる（スクリーンリーダー・翻訳ツール向け）
 * - インストール可能になったらイベントで知らせる
 */
export function PwaBoot() {
  const [locale, setLoc] = useState<Locale>("ja");

  useEffect(() => {
    setLoc(getLocale());
    const id = window.setInterval(() => setLoc(getLocale()), 2000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    // 開発環境では SW を入れない（HMR と競合するため）
    if (process.env.NODE_ENV !== "production") return;

    const register = async () => {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        // 更新があったら自動で反映
        reg.addEventListener("updatefound", () => {
          const sw = reg.installing;
          sw?.addEventListener("statechange", () => {
            if (sw.state === "installed" && navigator.serviceWorker.controller) {
              window.dispatchEvent(new CustomEvent("mc-sw-updated"));
            }
          });
        });
      } catch {
        /* 登録失敗は致命的ではない */
      }
    };

    if (document.readyState === "complete") void register();
    else window.addEventListener("load", register, { once: true });
  }, []);

  return null;
}
