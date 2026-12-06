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
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "MOD MEMO",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icon-192.png", sizes: "192x192" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#14161a",
  width: "device-width",
  initialScale: 1,
  // PWA（スタンドアロン）でノッチに食い込まないように
  viewportFit: "cover",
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
