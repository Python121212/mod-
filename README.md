# MOD MEMO — マイクラ MOD 専用メモサイト

Minecraft の MOD を入れるときに必ず迷う「**どれが前提？ どれと競合する？ どのバージョンで動く？ 前回の設定値は？**」を 1 か所にまとめておくための、ブラウザ完結型メモサイトです。

![Next.js](https://img.shields.io/badge/Next.js-16-black) ![TypeScript](https://img.shields.io/badge/TypeScript-5-blue) ![Deploy](https://img.shields.io/badge/Vercel-deployed-brightgreen)

## CurseForge / Modrinth API 連携

**MOD名で検索して、説明・対応バージョン・ローダー・依存関係を自動でメモに取り込めます。**
（ヘッダーの「🔎 MODを検索」または <kbd>S</kbd> キー）

| プロバイダ | 認証 | 取得できる情報 |
| --- | --- | --- |
| **Modrinth** | 不要 | 説明本文、対応Ver、ローダー、必須/任意/非互換の依存、ライセンス、DL数、アイコン |
| **CurseForge** | **APIキー必須** | 説明、対応Ver、ローダー、依存（必須/任意/非互換）、スクリーンショット、作者 |

### 使用ライブラリ

公式APIを直接叩かず、xmcl 製の型付きSDK を経由しています（型安全・エラーハンドリング共通化のため）。

| パッケージ | 役割 |
| --- | --- |
| [`@xmcl/curseforge`](https://www.npmjs.com/package/@xmcl/curseforge) | CurseForge API v1 クライアント（`CurseforgeV1Client`） |
| [`@xmcl/modrinth`](https://www.npmjs.com/package/@xmcl/modrinth) | Modrinth API v2 クライアント（`ModrinthV2Client`） |

SDK が返す生データは `lib/api/types.ts` の共通形式（`ApiSearchHit` / `ApiModDetail` / `ApiVersion`）へ
正規化してから UI に渡すため、2つのサイトを同じ UI で扱えます。

> 補足: SDK の `const enum` は `isolatedModules` と非互換のため、
> CurseForge のローダー種別・依存種別・ソート種別は数値定数として自前で保持しています。

### 仕組み（重要）

ブラウザから直接 CurseForge を叩くと **CORS と APIキー漏洩**の問題が出るため、
このサイトは **Next.js の Route Handler をプロキシ**として経由します。

```
ブラウザ → /api/mc/search, /api/mc/mod, /api/mc/status
              ↓（サーバー側でのみ APIキーを使用）
        CurseForge API v1 / Modrinth API v2
```

- APIキーは `CURSEFORGE_API_KEY` として **Vercel の環境変数にのみ保存**（クライアントへは送信されません）
- 上流レスポンスは `revalidate` 付きの Data Cache に乗せ、レート制限（無料枠 約1,000 req/h）を節約
- 429 / 5xx / タイムアウトはリトライと日本語エラーメッセージで処理
- 説明文（HTML / Markdown）は **タグを除去したプレーンテキスト**に変換して保存（XSS 対策）

### 環境変数

| 変数 | 必須 | 説明 |
| --- | --- | --- |
| `CURSEFORGE_API_KEY` | CurseForge 利用時のみ | https://console.curseforge.com/ で取得 |
| `MODRINTH_API_BASE` | 任意 | 既定 `https://api.modrinth.com/v2` |
| `CURSEFORGE_API_BASE` | 任意 | 既定 `https://api.curseforge.com/v1` |
| `MODRINTH_USER_AGENT` | 任意 | Modrinth 推奨の連絡先入り UA |

```bash
# ローカル開発
cp .env.example .env.local
# CURSEFORGE_API_KEY=xxxxxxxx を記入してから
npm run dev
```

Vercel では **Settings → Environment Variables → `CURSEFORGE_API_KEY`** を追加し、**Redeploy** してください。
未設定の場合、CurseForge は「キー未設定」と表示され、Modrinth のみ利用できます。

### CurseForge キーが「検索だけ 403」になる場合

CurseForge はキーを**エンドポイント単位で承認**します。キー自体は有効でも
`GET /v1/mods/search` だけが `403 "API Key missing or invalid"` を返すことがあります
（同じキーで `GET /v1/mods/{id}` / `/files` / `/categories` は 200）。

- 確認: `GET /api/mc/status?probe=1` → `curseforge.probe.searchAllowed` が `false` なら該当
- 対処: console.curseforge.com でキーを再発行すると通ることがあります
- それまでの代替: 検索画面の **「IDで直接取得」** に数字のプロジェクトIDを入力
  （JEI=238222 / Create=328085 など）。詳細・ファイル・依存関係は通常どおり取得できます

`?probe=1` はキーの値そのものを返さず、長さ・形式・受理可否だけを返します。

### 取り込み時の自動マッピング

| API の値 | メモのフィールド |
| --- | --- |
| project title / name | MOD名 |
| slug | MOD ID |
| loaders / file のローダー名 | 対応ローダー（Forge/Fabric/NeoForge/Quilt） |
| game_versions / gameVersions | 対応バージョン（新しい順に最大8件） |
| categories | カテゴリを推定（optimization→最適化, technology→工業 …／手動で変更可） |
| dependencies(type=required) | 必須依存 |
| dependencies(type=optional) | 併用おすすめ |
| dependencies(type=incompatible) | 競合・注意 |
| body / description | 詳細メモ（先頭3,000文字）＋ DL数・更新日・ライセンス |
| リンク | Modrinth/CurseForge・Source・Issues・Wiki |
| client_side / server_side | **追加先の自動判定**（下記） |

### 追加先（クライアント / 両方 / サーバー）の自動判定

MOD をパックへ入れるとき、追加先を毎回選ばなくても済むように `lib/autoSide.ts` が自動で判定します。

| 優先 | 手掛かり | 例 |
| --- | --- | --- |
| 1 | Modrinth の `client_side` / `server_side` | `required`+`unsupported` → クライアント専用、`unsupported`+`required` → サーバー専用、両方動く → 両方 |
| 2 | 定番MODの既知リスト | Sodium / Iris / JEI → クライアント、Chunky / LuckPerms / spark → サーバー、Create / Fabric API → 両方 |
| 3 | 名前・説明のキーワード | shaders / HUD / minimap → クライアント、server / anticheat / permissions → サーバー、mob / biome / world → 両方 |
| 4 | カテゴリ | シェーダー・最適化 → クライアント、ライブラリ → 両方 |
| 5 | 判断材料なし | 両方（安全側） |

CurseForge はサイド情報を返さないため、2〜4 の手掛かりで判定します。
判定結果は「✨ 自動」ボタンとして表示され、必要なら手動で上書きできます。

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
| **API検索・取込** | CurseForge / Modrinth から検索してメモへ自動入力（説明・Ver・依存） |
| バックアップ | JSON 書き出し・読み込み（貼り付けも可） |
| 自動保存 | 編集内容は localStorage に自動保存（サーバー送信なし） |

### キーボードショートカット

- `/` … 検索欄にフォーカス
- `N` … 新規 MOD メモを追加
- `S` … CurseForge / Modrinth 検索を開く（CurseForge 検索が 403 のときは ID 直接取得に切替）
- `Esc` … モーダルを閉じる

## 技術構成

- **Next.js 16**（App Router / Turbopack）
- **TypeScript** / **React 19**
- スタイルは CSS（`app/globals.css`）。外部 UI ライブラリなし
- アイコンは 8×8 のピクセルアートを SVG で描画（`lib/pixelarts.ts`）
- データはすべてブラウザの `localStorage`（キー: `mc-mod-memo:v1`）に保存

## API の動作確認

```bash
# 設定状況（キーの有無と接続先のみ）
curl http://localhost:3000/api/mc/status

# Modrinth 検索
curl "http://localhost:3000/api/mc/search?provider=modrinth&q=sodium&limit=5"

# CurseForge 検索（キー設定時）
curl "http://localhost:3000/api/mc/search?provider=curseforge&q=jei"

# MOD詳細（説明・バージョン・依存）
curl "http://localhost:3000/api/mc/mod?provider=modrinth&id=sodium"
```

エラー時は `{ "error": "...", "code": "missing_api_key|bad_api_key|not_found|rate_limited|upstream_error|timeout", "provider": "..." }` を返します。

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
