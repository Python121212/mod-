import type { Metadata, Viewport } from "next";
import "@fontsource/dotgothic16/400.css";
import "@fontsource/zen-kaku-gothic-new/400.css";
import "@fontsource/zen-kaku-gothic-new/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "MOD MEMO — マイクラ MOD メモ帳",
  description:
    "Minecraft の MOD 導入メモ・相性/競合・設定値・バージョン対応をまとめて保存できる、ブラウザ完結の個人用メモサイト。",
  applicationName: "MOD MEMO",
  keywords: ["Minecraft", "マイクラ", "MOD", "Forge", "Fabric", "NeoForge", "メモ"],
};

export const viewport: Viewport = {
  themeColor: "#0f1116",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>
        <div style={{ position: "relative", zIndex: 1, minHeight: "100vh" }}>{children}</div>
      </body>
    </html>
  );
}
