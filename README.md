# MOD MEMO — マイクラ MOD 専用メモサイト

Minecraft の MOD を入れるときに必ず迷う「**どれが前提？ どれと競合する？ どのバージョンで動く？ 前回の設定値は？**」を 1 か所にまとめておくための、ブラウザ完結型メモサイトです。

![Next.js](https://img.shields.io/badge/Next.js-16-black) ![TypeScript](https://img.shields.io/badge/TypeScript-5-blue) ![Deploy](https://img.shields.io/badge/Vercel-deployed-brightgreen)

## 主な機能

| 機能 | 説明 |
| --- | --- |
| MOD メモ管理 | MOD 名 / MOD ID / 対応ローダー / 対応バージョン / カテゴリ |
| 依存・相性管理 | 必須依存 / 併用おすすめ / 競合・注意 を 3 分類で記録 |
| 設定値メモ | コンフィグ値やおすすめ設定を MOD ごとに保存 |
| 検索 | MOD 名・ID・説明・メモ・依存・競合まで全文検索（ヒット箇所をハイライト） |
| フィルタ | カテゴリ / ローダー / バージョン / 導入済み / お気に入り |
| 表示切替 | カード表示・リスト（テーブル）表示 |
| 導入管理 | 「導入済み」「お気に入り」ワンクリック切り替え |
| バックアップ | JSON 書き出し・読み込み（貼り付けも可） |
| 自動保存 | 編集内容は localStorage に自動保存（サーバー送信なし） |

### キーボードショートカット

- `/` … 検索欄にフォーカス
- `N` … 新規 MOD メモを追加
- `Esc` … モーダルを閉じる

## 技術構成

- **Next.js 16**（App Router / Turbopack）
- **TypeScript** / **React 19**
- スタイルは CSS（`app/globals.css`）。外部 UI ライブラリなし
- アイコンは 8×8 のピクセルアートを SVG で描画（`lib/pixelarts.ts`）
- データはすべてブラウザの `localStorage`（キー: `mc-mod-memo:v1`）に保存

## 開発

```bash
npm install
npm run dev     # http://localhost:3000
npm run build
npm start
```

## デプロイ

Vercel にそのままデプロイできます（設定不要）。

```bash
vercel --prod
```

または Vercel ダッシュボードでこのリポジトリを Import するだけです。

## データについて

初回アクセス時にサンプルとして 10 件の人気 MOD（Sodium / Iris / Fabric API / Lithium / JEI / Jade / Create / Waystones / Botania / Terralith）のメモが入っています。
「↺ リセット」でサンプルに戻せます。

> データはブラウザごとに保存されます。端末を変えるときは「↓ 書き出し」で JSON を保存し、別端末で「↑ 読み込み」してください。

---

Minecraft is a trademark of Mojang Studios. 本サイトは Mojang / Microsoft とは無関係の非公式ツールです。
