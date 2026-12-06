"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * 日本語 / 英語の自動切り替え。
 *
 * - 初回はブラウザの言語（navigator.languages）から判定
 *   ja / en 以外は英語にフォールバック
 * - 手動で切り替えたら localStorage に保存し、以後はそれを優先
 * - 辞書は「キー → { ja, en }」で持ち、未登録キーは日本語をそのまま返す
 *   （段階的に英語化できるようにするため）
 */

export type Locale = "ja" | "en";

const KEY = "mc-mod-memo:locale";
const EVT = "mc-locale-change";

type Dict = Record<string, { ja: string; en: string }>;

export const DICT: Dict = {
  /* ---------- 共通 ---------- */
  "common.cancel": { ja: "キャンセル", en: "Cancel" },
  "common.delete": { ja: "削除", en: "Delete" },
  "common.close": { ja: "閉じる", en: "Close" },
  "common.save": { ja: "保存", en: "Save" },
  "common.ok": { ja: "OK", en: "OK" },
  "common.search": { ja: "検索", en: "Search" },
  "common.searching": { ja: "検索中…", en: "Searching…" },
  "common.loading": { ja: "読み込み中…", en: "Loading…" },
  "common.clear": { ja: "クリア", en: "Clear" },
  "common.all": { ja: "すべて", en: "All" },
  "common.none": { ja: "なし", en: "None" },
  "common.more": { ja: "もっと見る", en: "Load more" },
  "common.items": { ja: "件", en: "items" },
  "common.add": { ja: "追加", en: "Add" },
  "common.edit": { ja: "編集", en: "Edit" },
  "common.copy": { ja: "コピー", en: "Copy" },
  "common.copied": { ja: "コピーしました", en: "Copied" },
  "common.language": { ja: "言語", en: "Language" },
  "common.auto": { ja: "自動", en: "Auto" },

  /* ---------- ヘッダー ---------- */
  "app.title": { ja: "MOD MEMO", en: "MOD MEMO" },
  "app.tagline": {
    ja: "マイクラ MOD の導入メモ・相性/競合・バージョン対応をひとまとめに",
    en: "Track your Minecraft mods: notes, conflicts and version support in one place",
  },
  "app.searchMods": { ja: "MODを検索", en: "Find mods" },
  "app.addManual": { ja: "手動で追加", en: "Add manually" },
  "app.soundOn": { ja: "音 ON", en: "Sound ON" },
  "app.soundOff": { ja: "音 OFF", en: "Sound OFF" },
  "app.soundToggleOn": { ja: "クリック音: オン（押すとオフ）", en: "Click sound: on (click to mute)" },
  "app.soundToggleOff": { ja: "クリック音: オフ（押すとオン）", en: "Click sound: off (click to unmute)" },
  "app.autosave": { ja: "自動保存", en: "Autosave" },
  "app.saved": { ja: "保存しました", en: "Saved" },
  "app.saveError": { ja: "保存失敗", en: "Save failed" },
  "app.autoSaveTitle": {
    ja: "localStorage への自動保存の状態",
    en: "Autosave status (localStorage)",
  },

  /* ---------- 統計 ---------- */
  "stats.mods": { ja: "登録 MOD", en: "Mods" },
  "stats.installed": { ja: "導入済み", en: "Installed" },
  "stats.favorites": { ja: "お気に入り", en: "Favorites" },
  "stats.categories": { ja: "カテゴリ数", en: "Categories" },

  /* ---------- タブ ---------- */
  "tab.mods": { ja: "MOD メモ", en: "Mod notes" },
  "tab.packs": { ja: "MOD パック", en: "Mod packs" },
  "tab.viewToggle": { ja: "表示切り替え", en: "Switch view" },

  /* ---------- フィルタ ---------- */
  "filter.searchPlaceholder": {
    ja: "MOD名・ID・メモ・依存・統合を検索（例: optifine / 自動化）",
    en: "Search name, ID, notes, dependencies… (e.g. sodium / automation)",
  },
  "filter.sortUpdated": { ja: "更新が新しい順", en: "Recently updated" },
  "filter.sortName": { ja: "名前順", en: "Name" },
  "filter.sortCategory": { ja: "カテゴリ順", en: "Category" },
  "filter.loader": { ja: "ローダー", en: "Loader" },
  "filter.version": { ja: "Ver.", en: "Ver." },
  "filter.installedOnly": { ja: "導入済みのみ", en: "Installed only" },
  "filter.favoritesOnly": { ja: "お気に入り", en: "Favorites" },
  "filter.export": { ja: "書き出し", en: "Export" },
  "filter.import": { ja: "読み込み", en: "Import" },
  "filter.reset": { ja: "リセット", en: "Reset" },
  "filter.count": { ja: "件", en: "items" },
  "filter.random": { ja: "ランダム", en: "Random" },

  /* ---------- 共有リンク ---------- */
  "share.button": { ja: "共有", en: "Share" },
  "share.title": { ja: "共有リンクを作る", en: "Create a share link" },
  "share.subtitle": {
    ja: "サーバーには保存されません。リンクの中にメモが入ります。",
    en: "Nothing is stored on a server. The memo lives inside the link.",
  },
  "share.pick": { ja: "リンクに含める MOD", en: "MODs in this link" },
  "share.selectAll": { ja: "すべて選ぶ", en: "Select all" },
  "share.deselectAll": { ja: "すべて外す", en: "Deselect all" },
  "share.includePacks": {
    ja: "MOD パックも含める（{n} 件）",
    en: "Include MOD packs too ({n})",
  },
  "share.linkLabel": { ja: "共有リンク", en: "Share link" },
  "share.copy": { ja: "リンクをコピー", en: "Copy link" },
  "share.copied": { ja: "コピーしました", en: "Copied" },
  "share.share": { ja: "共有…", en: "Share…" },
  "share.nativeText": {
    ja: "MOD MEMO のメモ {n} 件を共有します",
    en: "{n} MOD notes shared with you",
  },
  "share.summary": {
    ja: "MOD {m} 件 / パック {p} 件・リンクの長さ",
    en: "{m} MODs / {p} packs · link length",
  },
  "share.tooLong": {
    ja: "長すぎるため一部のアプリでは開けないことがあります。MOD を減らしてください。",
    en: "This may be too long for some apps. Deselect a few MODs.",
  },
  "share.empty": {
    ja: "共有できるメモがまだありません。",
    en: "There are no notes to share yet.",
  },
  "share.noMods": { ja: "MOD メモはありません", en: "No MOD notes" },

  "share.previewLabel": {
    ja: "共有されたメモ（プレビュー）",
    en: "Shared notes (preview)",
  },
  "share.bannerTitle": {
    ja: "共有された MOD メモを表示中",
    en: "Viewing a shared set of MOD notes",
  },
  "share.bannerBody": {
    ja: "MOD {m} 件 / パック {p} 件。あなたのメモにはまだ入っていません。",
    en: "{m} MODs / {p} packs. Not added to your notes yet.",
  },
  "share.bannerImport": {
    ja: "自分のメモに取り込む",
    en: "Add to my notes",
  },
  "share.bannerDismiss": { ja: "閉じる", en: "Dismiss" },
  "share.imported": {
    ja: "{m} 件の MOD と {p} 件のパックを取り込みました",
    en: "Added {m} MODs and {p} packs",
  },
  "share.linkInvalid": {
    ja: "共有リンクを読み取れませんでした。リンクが途中で切れていないか確認してください。",
    en: "Could not read the share link. Check that the link was not cut short.",
  },
  "filter.clearConditions": { ja: "条件クリア", en: "Clear filters" },

  /* ---------- 検索モーダル ---------- */
  "search.title": { ja: "MODを検索して取り込む", en: "Find and import mods" },
  "search.subtitle": {
    ja: "CurseForge / Modrinth の実データから説明・対応Ver・依存関係を自動入力",
    en: "Description, versions and dependencies are filled from CurseForge / Modrinth",
  },
  "search.placeholder": {
    ja: "MOD名で検索（例: sodium / create / jei）",
    en: "Search mods (e.g. sodium / create / jei)",
  },
  "search.whatIsModName": { ja: "MOD名で検索", en: "Search by mod name" },
  "search.clearInput": { ja: "入力をクリア", en: "Clear input" },
  "search.loaderLabel": { ja: "ローダー", en: "Loader" },
  "search.versionLabel": { ja: "Minecraftのバージョン", en: "Minecraft version" },
  "search.sortLabel": { ja: "並び順", en: "Sort by" },
  "search.popular": { ja: "よく検索される:", en: "Popular:" },
  "search.hits": { ja: "件ヒット", en: "results" },
  "search.showingOf": { ja: "件中", en: "of" },
  "search.showingSuffix": { ja: "件表示", en: "shown" },
  "search.searchPrompt": { ja: "検索してください", en: "Search to begin" },
  "search.emptyGuide": {
    ja: "MOD名を入力すると候補が表示されます",
    en: "Type a mod name to see suggestions",
  },
  "search.emptyGuide2": {
    ja: "上のおすすめから選ぶか、Enter で検索",
    en: "Pick a suggestion above, or press Enter to search",
  },
  "search.noResults": { ja: "該当するMODが見つかりませんでした。", en: "No mods found." },
  "search.clearAndRetry": {
    ja: "絞り込みを解除して再検索",
    en: "Clear filters and search again",
  },
  "search.pickForDetail": {
    ja: "MODを選ぶと詳細が表示されます",
    en: "Select a mod to see details",
  },
  "search.saved": { ja: "✓ 保存済", en: "✓ Saved" },
  "search.hintPick": {
    ja: "一覧から MOD をクリックすると、説明・対応Ver・依存関係がここに出ます",
    en: "Click a MOD in the list to see its description, versions and dependencies here",
  },
  "search.hintImport": {
    ja: "「メモに追加」で、そのまま自分のメモとして保存できます",
    en: "Press “Add to my notes” to save it straight into your memos",
  },
  "search.hintDep": {
    ja: "必須の依存MODは自動で一緒に追加されます",
    en: "Required dependencies are added along with it automatically",
  },
  "search.remaining": { ja: "残り", en: "remaining" },
  "search.suggestHint": { ja: "↑↓ で選択 / Enter で決定", en: "↑↓ to select / Enter to confirm" },
  "search.cfKeyMissing": {
    ja: "CurseForge の環境変数 CURSEFORGE_API_KEY が未設定です。",
    en: "CURSEFORGE_API_KEY is not configured.",
  },
  "search.byId": {
    ja: "IDで直接取得（検索API未承認でも詳細は取れます）",
    en: "Fetch by ID (works even if the search API is not approved)",
  },
  "search.byIdPlaceholder": { ja: "例: 238222 (JEI)", en: "e.g. 238222 (JEI)" },
  "search.fetch": { ja: "取得", en: "Fetch" },
  "search.fetching": { ja: "取得中…", en: "Fetching…" },

  /* ---------- カード ---------- */
  "card.installed": { ja: "✓ 導入済み", en: "✓ Installed" },
  "card.install": { ja: "導入する", en: "Install" },
  "card.details": { ja: "詳細を見る", en: "View details" },
  "card.installedShort": { ja: "導入済", en: "Installed" },
  "card.notInstalled": { ja: "未導入", en: "Not installed" },
  "card.noDescription": { ja: "（説明なし）", en: "(no description)" },
  "card.favorite": { ja: "お気に入り", en: "Favorite" },
  "card.unfavorite": { ja: "お気に入り解除", en: "Remove favorite" },
  "card.downloadJar": { ja: "jar をダウンロード", en: "Download jar" },
  "card.deleteMemo": { ja: "このMODメモを削除", en: "Delete this note" },

  /* ---------- 確認ダイアログ ---------- */
  "confirm.deleteMemoTitle": { ja: "メモを削除", en: "Delete note" },
  "confirm.deleteMemoBody": {
    ja: "「{name}」のメモを削除しますか？",
    en: "Delete the note for “{name}”?",
  },
  "confirm.deletePackTitle": { ja: "パックを削除", en: "Delete pack" },
  "confirm.deletePackBody": {
    ja: "パック「{name}」を削除しますか？（MODメモ自体は消えません）",
    en: "Delete the pack “{name}”? (Your mod notes stay.)",
  },
  "confirm.clearAllTitle": { ja: "すべてのメモを削除", en: "Delete all notes" },
  "confirm.clearAllBody": {
    ja: "メモをすべて削除します（この操作は元に戻せません）。よろしいですか？\n\n※ サンプルは空状態の画面から読み込めます。",
    en: "This deletes every note and cannot be undone. Continue?\n\nTip: you can load the sample data again from the empty screen.",
  },
  "confirm.deleteAll": { ja: "すべて削除", en: "Delete all" },
  "confirm.label": { ja: "確認", en: "Confirm" },

  /* ---------- トースト ---------- */
  "toast.deleted": { ja: "MODメモを削除しました", en: "Note deleted" },
  "toast.saved": { ja: "MODメモを更新しました", en: "Note updated" },
  "toast.added": { ja: "MODメモを追加しました", en: "Note added" },
  "toast.packDeleted": { ja: "パックを削除しました", en: "Pack deleted" },
  "toast.allDeleted": { ja: "すべての MOD メモを削除しました", en: "All notes deleted" },
  "toast.sampleLoaded": { ja: "サンプル MOD を読み込みました", en: "Sample mods loaded" },

  /* ---------- 空状態 ---------- */
  "empty.title": { ja: "まだ MOD メモがありません", en: "No mod notes yet" },
  "empty.viewSample": { ja: "サンプルを見る（10件）", en: "View sample (10)" },

  /* ---------- エディタ ---------- */
  "editor.addTitle": { ja: "MODメモを追加", en: "Add a mod note" },
  "editor.editTitle": { ja: "MODメモを編集", en: "Edit mod note" },
  "editor.subtitle": { ja: "導入メモ・相性・設定値をまとめて保存", en: "Notes, conflicts and config values in one place" },

  /* ---------- パック ---------- */
  "pack.heading": {
    ja: "MOD を クライアント / 両方 / サーバー に振り分けて管理できます。",
    en: "Organise mods into client / both / server.",
  },
  "pack.new": { ja: "新しいパック", en: "New pack" },
  "pack.empty": { ja: "新しいパックを作る", en: "Create a new pack" },
  "pack.noMods": { ja: "MOD 未登録", en: "No mods yet" },
  "pack.client": { ja: "クライアント", en: "Client" },
  "pack.both": { ja: "両方", en: "Both" },
  "pack.server": { ja: "サーバー", en: "Server" },
  "pack.export": { ja: "書き出し", en: "Export" },
  "pack.open": { ja: "開く", en: "Open" },
  "pack.deletePack": { ja: "パックを削除", en: "Delete pack" },

  /* ---------- フッター ---------- */
  "footer.privacy": {
    ja: "MOD MEMO — データはこのブラウザの localStorage にのみ保存されます。サーバーには送信されません。",
    en: "MOD MEMO — All data stays in this browser's localStorage. Nothing is sent to a server.",
  },

  /* ---------- PWA ---------- */
  "pwa.install": { ja: "アプリとしてインストール", en: "Install app" },
  "pwa.offlineReady": { ja: "オフラインで使えます", en: "Ready offline" },
};

function detect(): Locale {
  if (typeof navigator === "undefined") return "ja";
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const l of langs) {
    const low = (l || "").toLowerCase();
    if (low.startsWith("ja")) return "ja";
    if (low.startsWith("en")) return "en";
  }
  // ja/en 以外の英語圏以外は英語に寄せる（マイクラ界の共通語）
  return "en";
}

export function getLocale(): Locale {
  if (typeof window === "undefined") return "ja";
  const saved = window.localStorage.getItem(KEY);
  if (saved === "ja" || saved === "en") return saved;
  return detect();
}

export function setLocale(locale: Locale | "auto") {
  if (typeof window === "undefined") return;
  if (locale === "auto") window.localStorage.removeItem(KEY);
  else window.localStorage.setItem(KEY, locale);
  window.dispatchEvent(new CustomEvent(EVT, { detail: getLocale() }));
}

export function subscribeLocale(cb: (l: Locale) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const h = (e: Event) => cb((e as CustomEvent<Locale>).detail ?? getLocale());
  window.addEventListener(EVT, h);
  // 別タブの変更も拾う
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) cb(getLocale());
  };
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVT, h);
    window.removeEventListener("storage", onStorage);
  };
}

/** 辞書引き（{name} などの差し込みに対応） */
export function translate(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number>
): string {
  const e = DICT[key];
  let s = e ? e[locale] : key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.replaceAll(`{${k}}`, String(v));
    }
  }
  return s;
}

/**
 * 言語状態だけを購読する軽量フック。
 * 小さなチップ類が t() を使わずにラベルだけ切り替えたいときに使う。
 */
export function useLocale(): Locale {
  const [locale, setLoc] = useState<Locale>("ja");
  useEffect(() => {
    setLoc(getLocale());
    return subscribeLocale(setLoc);
  }, []);
  return locale;
}

/** コンポーネント用フック */
export function useI18n() {
  const [locale, setLoc] = useState<Locale>("ja");

  useEffect(() => {
    setLoc(getLocale());
    return subscribeLocale(setLoc);
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale]
  );

  return { locale, t, setLocale };
}
