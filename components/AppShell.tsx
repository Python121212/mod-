"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMemoStore } from "@/lib/store";
import {
  LOADERS,
  MOD_CATEGORIES,
  categoryMeta,
  type LoaderId,
  type ModCategory,
  type ModEntry,
  type ModPack,
  type PackSide,
} from "@/lib/types";
import { hexToRgba } from "@/lib/utils";
import { CATEGORY_ICONS, ITEM_ART } from "@/lib/pixelarts";
import { PixelIcon } from "./PixelIcon";
import { ModCard } from "./ModCard";
import { ModDetail } from "./ModDetail";
import { DownloadMod } from "./DownloadMod";
import { ModEditor } from "./ModEditor";
import { ConfirmDialog, type ConfirmState } from "./ConfirmDialog";
import { CategoryChip, LoaderChip } from "./Chips";
import { ModSearch } from "./curseforge/ModSearch";
import { ShareDialog, SharedBanner } from "./ShareDialog";
import { PackList } from "./PackList";
import { RandomMods } from "./RandomMods";
import { RandomPackBuilder } from "./RandomPackBuilder";
import { PackView, newPack } from "./PackView";
import { PROVIDER_META } from "./curseforge/ProviderBadge";
import { fetchModDetail, fetchStatus, type ProviderStatus } from "@/lib/api/client";
import { detailToEntry } from "@/lib/api/toEntry";
import { hitToEntry } from "@/lib/random";
import { isSoundEnabled, setSoundEnabled, subscribeSound } from "@/lib/sfx";
import { readShareFromLocation, remapIds } from "@/lib/share";
import { useClickSound } from "./useClickSound";
import { setLocale, translate as tr, useI18n, type Locale } from "@/lib/i18n";

type SortId = "updated" | "name" | "category";
type ViewId = "grid" | "list";

type Filters = {
  q: string;
  category: ModCategory | "all";
  loader: LoaderId | "all";
  version: string | "all";
  installedOnly: boolean;
  favoritesOnly: boolean;
};

const DEFAULT_FILTERS: Filters = {
  q: "",
  category: "all",
  loader: "all",
  version: "all",
  installedOnly: false,
  favoritesOnly: false,
};

export function AppShell() {
  const { t, locale } = useI18n();
  const store = useMemoStore();
  const { data, saveState, stats } = store;

  // クリック音（マイクラ風）。全ボタン共通で 1 つの委譲リスナーから鳴らす
  useClickSound();
  const [soundOn, setSoundOn] = useState(() =>
    typeof window === "undefined" ? true : isSoundEnabled()
  );
  useEffect(() => {
    setSoundOn(isSoundEnabled());
    return subscribeSound(setSoundOn);
  }, []);

  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<SortId>("updated");
  const [view, setView] = useState<ViewId>("grid");
  const [detail, setDetail] = useState<ModEntry | null>(null);
  const [editing, setEditing] = useState<ModEntry | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showApi, setShowApi] = useState(false);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [importText, setImportText] = useState("");
  const [toast, setToast] = useState("");
  /** 共有ダイアログ */
  const [showShare, setShowShare] = useState(false);
  /** URL から読み取った共有データ（未取り込み） */
  const [shared, setShared] = useState<{
    mods: ModEntry[];
    packs: ModPack[];
  } | null>(null);
  const [downloadMod, setDownloadMod] = useState<ModEntry | null>(null);
  /** 一覧の検索語を API 検索へ引き継ぐ */
  const [apiSeedQuery, setApiSeedQuery] = useState("");
  /** 表示中のタブ */
  const [tab, setTab] = useState<"mods" | "packs">("mods");
  /** ランダム探索ダイアログ */
  const [randomOpen, setRandomOpen] = useState(false);
  /** ランダムにMODパックを作るダイアログ */
  const [randomPackOpen, setRandomPackOpen] = useState(false);
  /** 開いているパック */
  const [openPackId, setOpenPackId] = useState<string | null>(null);
  /** MOD詳細から「パックに追加」を出すとき用 */
  const [packPickerFor, setPackPickerFor] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** 自前の確認ダイアログ（ブラウザ confirm は使わない） */
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const confirmResolve = useRef<((ok: boolean) => void) | null>(null);
  const ask = (opts: NonNullable<ConfirmState>) =>
    new Promise<boolean>((resolve) => {
      confirmResolve.current = resolve;
      setConfirmState(opts);
    });
  const resolveConfirm = (ok: boolean) => {
    confirmResolve.current?.(ok);
    confirmResolve.current = null;
    setConfirmState(null);
  };
  /** MODメモ削除（グリッド・リスト共通）。確認ダイアログを挟む */
  const deleteModWithConfirm = async (m: ModEntry) => {
    const ok = await ask({
      title: "メモを削除",
      body: `「${m.name}」のメモを削除しますか？`,
      okLabel: "削除",
      danger: true,
    });
    if (!ok) return;
    store.removeMod(m.id);
    setDetail(null);
    showToast("MODメモを削除しました");
  };

  /* 詳細は常に最新データを参照 */
  const detailLive = useMemo(() => {
    if (!detail) return null;
    return (
      data.mods.find((m) => m.id === detail.id) ??
      /* 共有で見ているだけの MOD は自分のデータにまだ無い */
      shared?.mods.find((m) => m.id === detail.id) ??
      null
    );
  }, [detail, data.mods, shared]);

  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing =
        !!el &&
        (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if (typing) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        setEditing(null);
        setEditorOpen(true);
      } else if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        setShowApi(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchStatus(ctrl.signal)
      .then(setProviderStatus)
      .catch(() => setProviderStatus(null));
    return () => ctrl.abort();
  }, []);

  const showToast = (msg: string) => setToast(msg);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  /* ---- 共有リンク（#s=...）を開いたときの処理 ---- */
  useEffect(() => {
    const data = readShareFromLocation();
    if (!data) return;
    setShared(data);
    /* 共有 URL のトークンは履歴から消す（再読み込みで毎回バナーを出さない） */
    try {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    } catch {
      /* noop */
    }
  }, []);

  const importShared = () => {
    if (!shared) return;
    const merged = remapIds(shared, data);
    store.importMerge(merged);
    setShared(null);
    showToast(
      tr(locale, "share.imported", { m: merged.mods.length, p: merged.packs.length })
    );
  };

  /** ランダム探索で選んだMODをメモへ（詳細が取れなければ検索結果の情報だけで保存） */
  const saveRandomHit = async (hit: import("@/lib/api/types").ApiSearchHit) => {
    const already = data.mods.find((m) => m.modId.toLowerCase() === hit.slug.toLowerCase());
    if (already) {
      showToast(`「${already.name}」はすでにメモにあります`);
      return;
    }
    try {
      const detail = await fetchModDetail(hit.provider, hit.id);
      store.upsertMod(detailToEntry(detail));
      showToast(`「${detail.title}」をメモに追加しました`);
    } catch {
      /* 詳細が取れなくても、カードに出す情報だけで保存はできる */
      store.upsertMod(hitToEntry(hit));
      showToast(`「${hit.title}」をメモに追加しました（簡易情報）`);
    }
  };

  /* 全てのバージョン候補 */
  const allVersions = useMemo(() => {
    const set = new Set<string>();
    data.mods.forEach((m) => m.mcVersions.forEach((v) => set.add(v)));
    return [...set].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  }, [data.mods]);

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    let list = data.mods.filter((m) => {
      if (filters.category !== "all" && m.category !== filters.category) return false;
      if (filters.loader !== "all" && !m.loader.includes(filters.loader)) return false;
      if (filters.version !== "all" && !m.mcVersions.includes(filters.version)) return false;
      if (filters.installedOnly && !m.installed) return false;
      if (filters.favoritesOnly && !m.favorite) return false;
      if (!q) return true;
      const hay = [
        m.name,
        m.modId,
        m.summary,
        m.memo,
        m.config,
        m.tags.join(" "),
        m.dependencies.join(" "),
        m.compatible.join(" "),
        m.conflicts.join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
    list = [...list].sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      if (sort === "name") return a.name.localeCompare(b.name, "ja");
      if (sort === "category") {
        const ca = MOD_CATEGORIES.findIndex((c) => c.id === a.category);
        const cb = MOD_CATEGORIES.findIndex((c) => c.id === b.category);
        return ca - cb || a.name.localeCompare(b.name, "ja");
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    return list;
  }, [data.mods, filters, sort]);

  const activeFilterCount =
    (filters.category !== "all" ? 1 : 0) +
    (filters.loader !== "all" ? 1 : 0) +
    (filters.version !== "all" ? 1 : 0) +
    (filters.installedOnly ? 1 : 0) +
    (filters.favoritesOnly ? 1 : 0);

  const openNew = () => {
    setEditing(null);
    setEditorOpen(true);
  };

  const exportFile = () => {
    const blob = new Blob([store.exportJson()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mc-mod-memo-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("JSON をエクスポートしました");
  };

  const openPack = useMemo(
    () => (openPackId ? data.packs.find((p) => p.id === openPackId) ?? null : null),
    [openPackId, data.packs]
  );

  const exportPack = (pack: ModPack) => {
    const payload = {
      kind: "mc-mod-pack",
      exportedAt: new Date().toISOString(),
      pack,
      mods: pack.mods
        .map((pm) => data.mods.find((m) => m.id === pm.memoModId))
        .filter((m): m is ModEntry => !!m),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${pack.name.replace(/[\s/\\:*?"<>|]+/g, "_")}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("パックをエクスポートしました");
  };

  const createPack = () => {
    const p = newPack();
    store.upsertPack(p);
    setOpenPackId(p.id);
    showToast("パックを作成しました");
  };

  /** 自動生成したパックを保存して開く（MODメモにも保存する） */
  const createRandomPack = (pack: ModPack, mods: ModEntry[]) => {
    mods.forEach((m) => store.upsertMod(m));
    store.upsertPack(pack);
    setRandomPackOpen(false);
    setTab("packs");
    setOpenPackId(pack.id);
    showToast(`「${pack.name}」を作成しました（${mods.length} MOD）`);
  };

  const importFile = async (file: File) => {
    try {
      const text = await file.text();
      const n = store.importJson(text);
      setShowImport(false);
      showToast(`${n} 件の MOD メモを読み込みました`);
    } catch {
      setImportText("");
      showToast("読み込みに失敗しました（JSON 形式を確認してください）");
    }
  };

  return (
    <div style={{ maxWidth: 1240, margin: "0 auto", padding: "0 16px 64px" }}>
      <Header
        saveState={saveState}
        onNew={openNew}
        onApiSearch={() => {
          setApiSeedQuery("");
          setShowApi(true);
        }}
        providerStatus={providerStatus}
        soundOn={soundOn}
        onToggleSound={() => setSoundEnabled(!soundOn)}
        onShare={() => setShowShare(true)}
        locale={locale}
      />

          {shared && (
            <>
              <SharedBanner
                count={{ mods: shared.mods.length, packs: shared.packs.length }}
                locale={locale}
                onImport={importShared}
                onDismiss={() => setShared(null)}
              />
              <div style={{ margin: "4px 0 16px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--mc-muted)" }}>
                    {tr(locale, "share.previewLabel")}
                  </span>
                  <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>
                    {shared.mods.length} MOD / {shared.packs.length} pack
                  </span>
                </div>
                <div className="card-grid">
                  {shared.mods.map((m) => (
                    <ModCard
                      key={m.id}
                      mod={m}
                      readOnly
                      onOpen={() => setDetail(m)}
                      onToggleInstalled={() => {}}
                      onToggleFavorite={() => {}}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          <StatsBar stats={stats} locale={locale} />

          {/* メインタブ */}
          <div className="main-tabs" role="tablist" aria-label="表示切り替え">
            <button
              className="main-tab"
              role="tab"
              aria-selected={tab === "mods"}
              onClick={() => setTab("mods")}
            >
              <PixelIcon art="book" size={14} />
              {tr(locale, "tab.mods")}
              <span className="count">{data.mods.length}</span>
            </button>
            <button
              className="main-tab"
              role="tab"
              aria-selected={tab === "packs"}
              onClick={() => setTab("packs")}
            >
              <PixelIcon art="crafting-table" size={14} />
              {tr(locale, "tab.packs")}
              <span className="count">{data.packs.length}</span>
            </button>
          </div>

          {tab === "mods" && (
            <>
          <div
            style={{
              fontSize: 11,
              color: "var(--mc-dim)",
              margin: "-4px 0 10px",
              display: "flex",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <span>
              <span className="kbd">/</span> {locale === "ja" ? "検索" : "Search"}
            </span>
            <span>
              <span className="kbd">N</span> {locale === "ja" ? "新規メモ" : "New note"}
            </span>
            <span>
              <span className="kbd">S</span>{" "}
              {locale === "ja" ? "CurseForge / Modrinth 検索" : "Find mods"}
            </span>
            <span className="hide-mobile">
              <span className="kbd">Esc</span> {locale === "ja" ? "閉じる" : "Close"}
            </span>
          </div>

          <FilterBar
            onRandom={() => setRandomOpen(true)}
            filters={filters}
            setFilters={setFilters}
            allVersions={allVersions}
            activeFilterCount={activeFilterCount}
            resultCount={filtered.length}
            total={data.mods.length}
            sort={sort}
            setSort={setSort}
            view={view}
            setView={setView}
            searchRef={searchRef}
            onExport={exportFile}
            onImport={() => {
              setImportText("");
              setShowImport(true);
            }}
            locale={locale}
            onReset={async () => {
              const ok = await ask({
                title: "すべてのメモを削除",
                body:
                  "メモをすべて削除します（この操作は元に戻せません）。よろしいですか？\n\n※ サンプルは空状態の画面から読み込めます。",
                okLabel: "すべて削除",
                danger: true,
              });
              if (ok) {
                store.clearAll();
                showToast("すべての MOD メモを削除しました");
              }
            }}
          />

          {data.mods.length === 0 ? (
            <EmptyState
              locale={locale}
              onNew={openNew}
              onRandom={() => setRandomOpen(true)}
              onRestore={() => {
                store.loadSample();
                showToast("サンプル MOD を読み込みました");
              }}
            />
          ) : filtered.length === 0 ? (
            <div
              className="mc-panel"
              style={{ padding: 32, textAlign: "center", color: "var(--mc-muted)", display: "grid", gap: 4, justifyItems: "center" }}
            >
              <PixelIcon art="cobblestone" size={48} />
              <p style={{ margin: "12px 0 4px", fontWeight: 700 }}>
                {locale === "ja" ? "条件に合う MOD が見つかりません" : "No mods match your filters"}
              </p>
              <p style={{ margin: "0 0 14px", fontSize: 12.5, color: "var(--mc-dim)" }}>
                {locale === "ja"
                  ? "検索語を短くするか、フィルタを解除してみてください。"
                  : "Try a shorter search term or clear the filters."}
              </p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
                <button className="mc-btn mc-btn-sm" onClick={() => setFilters(DEFAULT_FILTERS)}>
                  ✕ {locale === "ja" ? "フィルタを解除" : "Clear filters"}
                </button>
                {filters.q.trim() && (
                  <button
                    className="mc-btn mc-btn-sm mc-btn-primary"
                    onClick={() => {
                      setApiSeedQuery(filters.q.trim());
                      setShowApi(true);
                    }}
                  >
                    {locale === "ja"
                      ? `「${filters.q.trim().slice(0, 14)}」を Modrinth / CurseForge で検索`
                      : `Search “${filters.q.trim().slice(0, 14)}” on Modrinth / CurseForge`}
                  </button>
                )}
              </div>
            </div>
          ) : view === "grid" ? (
            <div className="card-grid">
              {filtered.map((m) => (
                <ModCard
                  key={m.id}
                  mod={m}
                  query={filters.q.trim()}
                  onOpen={(id) => setDetail(data.mods.find((x) => x.id === id) ?? null)}
                  onToggleInstalled={store.toggleInstalled}
                  onToggleFavorite={store.toggleFavorite}
                  onDownload={setDownloadMod}
                  onDelete={deleteModWithConfirm}
                />
              ))}
            </div>
          ) : (
            <ModTable
              mods={filtered}
              onOpen={(mod) => setDetail(mod)}
              onToggleInstalled={store.toggleInstalled}
              onToggleFavorite={store.toggleFavorite}
              onDownload={setDownloadMod}
              onDelete={deleteModWithConfirm}
            />
          )}
            </>
          )}

          {/* MOD パック */}
          {tab === "packs" && (
            <div style={{ marginTop: 4 }}>
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  alignItems: "center",
                  marginBottom: 10,
                  flexWrap: "wrap",
                }}
              >
                <p style={{ margin: 0, fontSize: 12.5, color: "var(--mc-muted)", flex: 1, minWidth: 200 }}>
                  MOD を <strong style={{ color: "#4aa5e8" }}>クライアント</strong> /
                  <strong style={{ color: "#6ee86e" }}> 両方</strong> /
                  <strong style={{ color: "#f2c94c" }}> サーバー</strong> に振り分けて管理できます。
                  テーマ（現代・和風・魔法など）から自動で組むこともできます。
                </p>
                <button className="mc-btn mc-btn-sm" onClick={() => setRandomPackOpen(true)} style={{ color: "var(--mc-gold)", borderColor: "rgba(242,201,76,.45)" }}>
                  <PixelIcon art="dice" size={12} /> ランダムに作る
                </button>
                <button className="mc-btn mc-btn-sm mc-btn-primary" onClick={createPack}>
                  ＋ 新しいパック
                </button>
              </div>
              <PackList
                packs={data.packs}
                mods={data.mods}
                onOpen={(pack) => setOpenPackId(pack.id)}
                onNew={createPack}
                onDelete={async (pack) => {
                  const ok = await ask({
                    title: "パックを削除",
                    body: `パック「${pack.name}」を削除しますか？（MODメモ自体は消えません）`,
                    okLabel: "削除",
                    danger: true,
                  });
                  if (ok) {
                    store.removePack(pack.id);
                    if (openPackId === pack.id) setOpenPackId(null);
                    showToast("パックを削除しました");
                  }
                }}
                onExport={exportPack}
              />
            </div>
          )}

      <footer
        style={{
          marginTop: 40,
          paddingTop: 16,
          borderTop: "1px solid var(--mc-line-soft)",
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          fontSize: 11.5,
          color: "var(--mc-dim)",
        }}
      >
        <span>
          {tr(locale, "footer.privacy")}
        </span>
        <span className="font-pixel">Minecraft is a trademark of Mojang Studios.</span>
      </footer>

      {/* モーダル */}
      <ModDetail
        mod={detailLive}
        readOnly={!!detailLive && !data.mods.some((m) => m.id === detailLive.id)}
        onClose={() => setDetail(null)}
        onEdit={(m) => {
          setEditing(m);
          setDetail(null);
          setEditorOpen(true);
        }}
        onToggleInstalled={store.toggleInstalled}
        onToggleFavorite={store.toggleFavorite}
        onDownload={setDownloadMod}
      />

      <DownloadMod
        mod={downloadMod}
        onClose={() => setDownloadMod(null)}
        onDone={(msg) => showToast(msg)}
      />

      <ModEditor
        open={editorOpen}
        initial={editing}
        onClose={() => {
          setEditorOpen(false);
          setEditing(null);
        }}
        onSave={(m) => {
          store.upsertMod(m);
          showToast(editing ? "MODメモを更新しました" : "MODメモを追加しました");
        }}
        onDelete={(id) => {
          store.removeMod(id);
          setDetail(null);
          showToast("MODメモを削除しました");
        }}
        ask={ask}
      />

      <ConfirmDialog state={confirmState} onResolve={resolveConfirm} />

      {showImport && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowImport(false);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 70,
            background: "rgba(5,7,10,.72)",
            backdropFilter: "blur(3px)",
            display: "grid",
            placeItems: "center",
            padding: 16,
          }}
        >
          <div
            className="mc-panel pop-in"
            onMouseDown={(e) => e.stopPropagation()}
            style={{ width: "min(560px, 100%)", padding: 16, display: "grid", gap: 12 }}
          >
            <div>
              <h3 className="font-pixel" style={{ margin: 0, fontSize: 16 }}>
                バックアップを読み込む
              </h3>
              <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--mc-dim)" }}>
                エクスポートした JSON を選択すると、現在のメモが置き換わります。
              </p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importFile(f);
              }}
              style={{ padding: 8 }}
            />
            <div style={{ display: "grid", gap: 6 }}>
              <span style={{ fontSize: 12, color: "var(--mc-dim)" }}>または JSON を貼り付け</span>
              <textarea
                rows={7}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder='{"version":1,"mods":[...]}'
                style={{ fontFamily: "var(--font-pixel)", fontSize: 12 }}
              />
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={() => setShowImport(false)}>
                キャンセル
              </button>
              <button
                className="mc-btn mc-btn-primary"
                disabled={!importText.trim()}
                onClick={() => {
                  try {
                    const n = store.importJson(importText);
                    setShowImport(false);
                    showToast(`${n} 件の MOD メモを読み込みました`);
                  } catch {
                    showToast("JSON の形式が正しくありません");
                  }
                }}
              >
                読み込む
              </button>
            </div>
          </div>
        </div>
      )}

      {openPack && (
        <PackView
          pack={openPack}
          mods={data.mods}
          onUpdate={(p) => store.upsertPack(p)}
          onClose={() => setOpenPackId(null)}
          onOpenMod={(id) => {
            const m = data.mods.find((x) => x.id === id);
            if (m) {
              setOpenPackId(null);
              setDetail(m);
            }
          }}
          onAddModToPack={(memoModId, side) => store.addModToPack(openPack.id, memoModId, side)}
          onRemoveMod={(memoModId) => store.removeModFromPack(openPack.id, memoModId)}
          onSetSide={(memoModId, side) => store.setPackModSide(openPack.id, memoModId, side)}
          onSetRequired={(memoModId, required) =>
            store.setPackModRequired(openPack.id, memoModId, required)
          }
          onSaveMod={(entry) => {
            /* 互換MOD自動追加：メモに保存（既存メモがあれば ID を保つ） */
            const existing = data.mods.find(
              (m) => m.modId.toLowerCase() === entry.modId.toLowerCase()
            );
            store.upsertMod(
              existing ? { ...entry, id: existing.id, createdAt: existing.createdAt } : entry
            );
          }}
          onNotify={showToast}
          onAddFromSearch={(entry, side) => {
            /* 検索から追加：メモにも保存し、そのままパックへ入れる */
            const existingMod = data.mods.find(
              (m) => m.modId.toLowerCase() === entry.modId.toLowerCase()
            );
            /* 同じMODが既にメモにある場合は新規作成せず、既存のIDを使う */
            const finalId = existingMod ? existingMod.id : entry.id;
            if (existingMod) {
              store.upsertMod({ ...entry, id: existingMod.id, createdAt: existingMod.createdAt });
            } else {
              store.upsertMod(entry);
            }
            store.addModToPack(openPack.id, finalId, side);
            const sideLabel =
              side === "client" ? "クライアント" : side === "server" ? "サーバー" : "両方";
            showToast(`「${entry.name}」を${sideLabel}に追加しました`);
          }}
        />
      )}

      <ModSearch
        open={showApi}
        onClose={() => setShowApi(false)}
        initialQuery={apiSeedQuery}
        existingIds={data.mods.map((m) => m.modId)}
        onImport={(entry) => {
          store.upsertMod(entry);
          showToast(`「${entry.name}」をメモに追加しました`);
        }}
      />

      <RandomPackBuilder
        open={randomPackOpen}
        onClose={() => setRandomPackOpen(false)}
        onCreate={createRandomPack}
        existing={data.mods}
        themes={data.themes ?? []}
        onAddTheme={store.addTheme}
        onRemoveTheme={store.removeTheme}
      />

      <RandomMods
        open={randomOpen}
        onClose={() => setRandomOpen(false)}
        onSave={saveRandomHit}
        existing={data.mods}
      />

      <ShareDialog
        open={showShare}
        data={data}
        locale={locale}
        onClose={() => setShowShare(false)}
        onToast={showToast}
      />

      {toast && (
        <div
          role="status"
          className="pop-in mc-toast"
          style={{ maxWidth: "calc(100vw - 32px)" }}
        >
          <PixelIcon art={ITEM_ART["emerald"]} size={16} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Header({
  saveState,
  onNew,
  onApiSearch,
  providerStatus,
  soundOn,
  onToggleSound,
  onShare,
  locale,
}: {
  saveState: "idle" | "saved" | "error";
  onNew: () => void;
  onApiSearch: () => void;
  providerStatus: ProviderStatus | null;
  soundOn: boolean;
  onToggleSound: () => void;
  onShare: () => void;
  locale: Locale;
}) {
  return (
    <header className="app-header mc-titlebar">
      <div
        className="mc-inset mc-slot"
        style={{ padding: 8, display: "grid", placeItems: "center" }}
        aria-hidden
      >
        <PixelIcon art={ITEM_ART["crafting-table"]} size={40} />
      </div>
      <div style={{ flex: 1, minWidth: 200 }}>
        <h1
          className="font-pixel mc-logo"
          style={{
            margin: 0,
            fontSize: 28,
            lineHeight: 1.1,
            letterSpacing: "0.04em",
          }}
        >
          MOD&nbsp;MEMO
        </h1>
        <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "var(--mc-muted)" }}>
          {tr(locale, "app.tagline")}
        </p>
        <div style={{ display: "flex", gap: 5, marginTop: 4, flexWrap: "wrap", alignItems: "center" }}>
          {(["modrinth", "curseforge"] as const).map((p) => {
            const meta = PROVIDER_META[p];
            const configured = providerStatus ? providerStatus[p].configured : p === "modrinth";
            return (
              <span
                key={p}
                className="mc-status"
                title={configured ? `${meta.label} API 利用可能` : `${meta.label} APIキー未設定`}
                style={{
                  color: configured ? meta.color : "var(--mc-dim)",
                }}
              >
                <i
                  className={configured ? "dot on" : "dot"}
                  style={{ background: configured ? meta.color : "#4a505a" }}
                />
                {meta.label}
                <b>{configured ? "OK" : "未設定"}</b>
              </span>
            );
          })}
        </div>
      </div>

      <div className="app-header-actions">
        <div className="lang-switch" role="group" aria-label={tr(locale, "common.language")}>
          {(["ja", "en"] as const).map((l) => (
            <button
              key={l}
              type="button"
              className="mc-btn mc-btn-sm mc-btn-ghost"
              onClick={() => setLocale(l)}
              aria-pressed={locale === l}
              title={l === "ja" ? "日本語" : "English"}
              style={{
                padding: "4px 6px",
                fontSize: 10.5,
                fontWeight: 700,
                letterSpacing: "0.04em",
                color: locale === l ? "var(--mc-accent)" : "var(--mc-dim)",
                background: locale === l ? "rgba(94,230,94,.12)" : undefined,
              }}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="mc-btn mc-btn-sm mc-btn-ghost"
          onClick={onToggleSound}
          aria-pressed={soundOn}
          aria-label={
            soundOn
              ? locale === "ja"
                ? "クリック音をオフにする"
                : "Mute click sound"
              : locale === "ja"
              ? "クリック音をオンにする"
              : "Unmute click sound"
          }
          title={soundOn ? tr(locale, "app.soundToggleOn") : tr(locale, "app.soundToggleOff")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 8px",
            color: soundOn ? "var(--mc-accent)" : "var(--mc-dim)",
          }}
        >
          <PixelIcon art={soundOn ? "sound-on" : "sound-off"} size={14} />
          <span style={{ fontSize: 11.5, letterSpacing: "0.02em" }}>
            {soundOn ? tr(locale, "app.soundOn") : tr(locale, "app.soundOff")}
          </span>
        </button>
        <span
          className="autosave-label"
          style={{
            fontSize: 11.5,
            color:
              saveState === "error"
                ? "#ffb3aa"
                : saveState === "saved"
                ? "var(--mc-accent)"
                : "var(--mc-dim)",
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            whiteSpace: "nowrap",
          }}
          title={tr(locale, "app.autoSaveTitle")}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: 0,
              background:
                saveState === "error"
                  ? "var(--mc-red)"
                  : saveState === "saved"
                  ? "var(--mc-accent)"
                  : "var(--mc-dim)",
              boxShadow: saveState === "saved" ? "0 0 6px var(--mc-accent)" : undefined,
            }}
          />
          {saveState === "error"
            ? tr(locale, "app.saveError")
            : saveState === "saved"
            ? tr(locale, "app.saved")
            : tr(locale, "app.autosave")}
        </span>
        <button
          className="mc-btn"
          onClick={onShare}
          title={tr(locale, "share.title")}
          style={{ borderColor: "#3f5a2f" }}
        >
          <PixelIcon art="emerald" size={15} /> {tr(locale, "share.button")}
        </button>
        <button
          className="mc-btn"
          onClick={onApiSearch}
          title={
            locale === "ja"
              ? "CurseForge / Modrinth から検索してメモに追加 (S)"
              : "Search CurseForge / Modrinth and add a note (S)"
          }
          style={{ borderColor: "#2f5c3f" }}
        >
          <PixelIcon art="magnifier" size={15} /> {tr(locale, "app.searchMods")}
        </button>
        <button className="mc-btn mc-btn-primary" onClick={onNew}>
          ＋ {tr(locale, "app.addManual")}
        </button>
      </div>
    </header>
  );
}

function StatsBar({
  stats,
  locale,
}: {
  stats: ReturnType<typeof useMemoStore>["stats"];
  locale: Locale;
}) {
  return (
    <div className="stat-grid">
      <StatCard label={tr(locale, "stats.mods")} value={stats.total} color="#e7e9ee" icon="book" />
      <StatCard label={tr(locale, "stats.installed")} value={stats.installed} color="#6ee86e" icon="grass-block" />
      <StatCard label={tr(locale, "stats.favorites")} value={stats.favorites} color="#f2c94c" icon="diamond" />
      <StatCard
        label={tr(locale, "stats.categories")}
        value={Object.keys(stats.byCategory).length}
        color="#4aa5e8"
        icon="crafting-table"
      />
    </div>
  );
}

function StatCard({
  label,
  value,
  color,
  icon,
}: {
  label: string;
  value: number;
  color: string;
  icon: string;
}) {
  return (
    <div className="stat-card">
      <span className="stat-icon" style={{ boxShadow: `inset 0 0 0 1px ${hexToRgba(color, 0.35)}` }}>
        <PixelIcon art={icon} size={20} />
      </span>
      <div style={{ minWidth: 0 }}>
        <div className="stat-value" style={{ color }}>
          {value}
        </div>
        <div className="stat-label">{label}</div>
      </div>
    </div>
  );
}

function FilterBar({
  onRandom,
  filters,
  setFilters,
  allVersions,
  activeFilterCount,
  resultCount,
  total,
  sort,
  setSort,
  view,
  setView,
  searchRef,
  onExport,
  onImport,
  onReset,
  locale,
}: {
  searchRef: React.RefObject<HTMLInputElement | null>;
  locale: Locale;
  /** ランダム探索を開く */
  onRandom: () => void;
  filters: Filters;
  setFilters: React.Dispatch<React.SetStateAction<Filters>>;
  allVersions: string[];
  activeFilterCount: number;
  resultCount: number;
  total: number;
  sort: SortId;
  setSort: (s: SortId) => void;
  view: ViewId;
  setView: (v: ViewId) => void;
  onExport: () => void;
  onImport: () => void;
  onReset: () => void;
}) {
  return (
    <div className="mc-panel filter-panel" style={{ padding: 12, marginBottom: 14, display: "grid", gap: 10 }}>
      {/* 検索 + ツールバー */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: "1 1 240px", minWidth: 200 }}>
          <span
            style={{
              position: "absolute",
              left: 9,
              top: "50%",
              transform: "translateY(-50%)",
              pointerEvents: "none",
              display: "grid",
              placeItems: "center",
            }}
          >
            <PixelIcon art="magnifier" size={15} />
          </span>
          <input
            ref={searchRef}
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
            placeholder={tr(locale, "filter.searchPlaceholder")}
            style={{ paddingLeft: 32, paddingRight: 30 }}
            aria-label={tr(locale, "app.searchMods")}
            type="search"
          />
          {filters.q && (
            <button
              onClick={() => setFilters((f) => ({ ...f, q: "" }))}
              aria-label="検索をクリア"
              style={{
                position: "absolute",
                right: 6,
                top: "50%",
                transform: "translateY(-50%)",
                background: "none",
                border: "none",
                color: "var(--mc-dim)",
                cursor: "pointer",
                fontSize: 14,
                padding: 2,
              }}
            >
              ✕
            </button>
          )}
        </div>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortId)}
          style={{ width: "auto", fontSize: 12.5 }}
          aria-label="並び替え"
        >
          <option value="updated">{tr(locale, "filter.sortUpdated")}</option>
          <option value="name">{tr(locale, "filter.sortName")}</option>
          <option value="category">{tr(locale, "filter.sortCategory")}</option>
        </select>

        <div style={{ display: "flex", gap: 4 }}>
          <button
            className={`mc-btn mc-btn-sm ${view === "grid" ? "mc-btn-primary" : ""}`}
            onClick={() => setView("grid")}
            aria-pressed={view === "grid"}
            title="カード表示"
          >
            ▦
          </button>
          <button
            className={`mc-btn mc-btn-sm ${view === "list" ? "mc-btn-primary" : ""}`}
            onClick={() => setView("list")}
            aria-pressed={view === "list"}
            title="リスト表示"
          >
            ☰
          </button>
        </div>
      </div>

      {/* カテゴリ */}
      <div className="category-strip" style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
        <button
          className={`mc-btn mc-btn-sm ${filters.category === "all" ? "mc-btn-primary" : ""}`}
          onClick={() => setFilters((f) => ({ ...f, category: "all" }))}
        >
          すべて
        </button>
        {MOD_CATEGORIES.map((c) => {
          const on = filters.category === c.id;
          return (
            <button
              key={c.id}
              className="mc-btn mc-btn-sm"
              onClick={() =>
                setFilters((f) => ({ ...f, category: on ? "all" : (c.id as ModCategory) }))
              }
              aria-pressed={on}
              title={c.description}
              style={
                on
                  ? {
                      background: c.color,
                      borderColor: hexToRgba(c.color, 0.5),
                      color: "#0b0d12",
                    }
                  : { color: "var(--mc-muted)" }
              }
            >
              <PixelIcon art={CATEGORY_ICONS[c.id] ?? "cobblestone"} size={13} />
              {c.label}
            </button>
          );
        })}
      </div>

      {/* ローダー / バージョン / 切り替え */}
      <div
        style={{
          display: "flex",
          gap: 12,
          flexWrap: "wrap",
          alignItems: "center",
          borderTop: "1px solid var(--mc-line-soft)",
          paddingTop: 10,
        }}
      >
        <div className="loader-row" style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: 11, color: "var(--mc-dim)", marginRight: 2 }}>
            {tr(locale, "filter.loader")}
          </span>
          <button
            className={`mc-btn mc-btn-sm ${filters.loader === "all" ? "mc-btn-primary" : ""}`}
            onClick={() => setFilters((f) => ({ ...f, loader: "all" }))}
          >
            {tr(locale, "common.all")}
          </button>
          {LOADERS.map((l) => {
            const on = filters.loader === l.id;
            return (
              <button
                key={l.id}
                className="mc-btn mc-btn-sm"
                onClick={() =>
                  setFilters((f) => ({ ...f, loader: on ? "all" : (l.id as LoaderId) }))
                }
                aria-pressed={on}
                style={
                  on
                    ? { background: l.color, borderColor: hexToRgba(l.color, 0.5), color: "#0b0d12" }
                    : { color: "var(--mc-muted)" }
                }
              >
                {l.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>{tr(locale, "filter.version")}</span>
          <select
            value={filters.version}
            onChange={(e) => setFilters((f) => ({ ...f, version: e.target.value }))}
            style={{ width: "auto", fontSize: 12, fontFamily: "var(--font-pixel)" }}
            aria-label="対応バージョン"
          >
            <option value="all">{tr(locale, "common.all")}</option>
            {allVersions.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            fontSize: 12,
            color: filters.installedOnly ? "var(--mc-accent)" : "var(--mc-muted)",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={filters.installedOnly}
            onChange={(e) => setFilters((f) => ({ ...f, installedOnly: e.target.checked }))}
            className="mc-check"
            style={{ accentColor: "#6ee86e" }}
          />
          {tr(locale, "filter.installedOnly")}
        </label>

        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            fontSize: 12,
            color: filters.favoritesOnly ? "var(--mc-gold)" : "var(--mc-muted)",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={filters.favoritesOnly}
            onChange={(e) => setFilters((f) => ({ ...f, favoritesOnly: e.target.checked }))}
            className="mc-check"
            style={{ accentColor: "#f2c94c" }}
          />
          {tr(locale, "filter.favoritesOnly")}
        </label>

        <div style={{ flex: 1 }} />

        <button
          className="mc-btn mc-btn-sm"
          onClick={onRandom}
          title={
            locale === "ja"
              ? "魔法・モブなど種類を選んでランダムにMODを探す"
              : "Discover random mods by type (magic, mobs, …)"
          }
          style={{ color: "var(--mc-gold)", borderColor: "rgba(242,201,76,.45)" }}
        >
          <PixelIcon art="dice" size={13} /> {tr(locale, "filter.random")}
        </button>

        <div className="filter-actions" style={{ display: "flex", gap: 5, alignItems: "center" }}>
          <button
            className="mc-btn mc-btn-ghost mc-btn-sm"
            onClick={onExport}
            title={locale === "ja" ? "JSONで書き出す" : "Export as JSON"}
          >
            ↓ {tr(locale, "filter.export")}
          </button>
          <button
            className="mc-btn mc-btn-ghost mc-btn-sm"
            onClick={onImport}
            title={locale === "ja" ? "JSONを読み込む" : "Import JSON"}
          >
            ↑ {tr(locale, "filter.import")}
          </button>
          <button
            className="mc-btn mc-btn-ghost mc-btn-sm"
            onClick={onReset}
            title={tr(locale, "confirm.clearAllTitle")}
          >
            ↺ {tr(locale, "filter.reset")}
          </button>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontSize: 12,
          color: "var(--mc-dim)",
          flexWrap: "wrap",
        }}
      >
        <span>
          <strong style={{ color: "var(--mc-text)" }}>{resultCount}</strong> / {total}{" "}
          {locale === "ja" ? "件" : "items"}
        </span>
        {activeFilterCount > 0 && (
          <>
            <span>
              {locale === "ja" ? `· フィルタ ${activeFilterCount} 個` : `· ${activeFilterCount} filters`}
            </span>
            <button
              className="mc-btn mc-btn-ghost mc-btn-sm"
              onClick={() => setFilters((f) => ({ ...DEFAULT_FILTERS, q: f.q }))}
              style={{ fontSize: 11 }}
            >
              {tr(locale, "common.clear")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function ModTable({
  mods,
  onOpen,
  onToggleInstalled,
  onToggleFavorite,
  onDownload,
  onDelete,
}: {
  mods: ModEntry[];
  onOpen: (m: ModEntry) => void;
  onToggleInstalled: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onDownload?: (m: ModEntry) => void;
  onDelete?: (m: ModEntry) => void;
}) {
  return (
    <div className="mc-panel" style={{ overflow: "hidden" }}>
      <div
        className="mc-scroll"
        style={{ overflowX: "auto" }}
      >
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, minWidth: 720 }}>
          <thead>
            <tr style={{ background: "rgba(255,255,255,.03)" }}>
              {["MOD", "カテゴリ", "ローダー", "対応Ver", "導入", ""].map((h) => (
                <th
                  key={h}
                  style={{
                    textAlign: "left",
                    padding: "8px 10px",
                    fontSize: 10.5,
                    letterSpacing: "0.08em",
                    color: "var(--mc-dim)",
                    borderBottom: "1px solid var(--mc-line)",
                    whiteSpace: "nowrap",
                    fontWeight: 700,
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {mods.map((m) => (
              <tr
                key={m.id}
                onClick={() => onOpen(m)}
                style={{ cursor: "pointer", borderBottom: "1px solid var(--mc-line-soft)" }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = "rgba(255,255,255,.03)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "transparent";
                }}
              >
                <td style={{ padding: "8px 10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <PixelIcon art={CATEGORY_ICONS[m.category] ?? "cobblestone"} size={20} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, display: "flex", gap: 5, alignItems: "center" }}>
                        {m.name}
                        {m.favorite && <span style={{ color: "var(--mc-gold)" }}>★</span>}
                      </div>
                      <div
                        style={{
                          fontSize: 10.5,
                          color: "var(--mc-dim)",
                          fontFamily: "var(--font-pixel)",
                        }}
                      >
                        {m.modId}
                      </div>
                    </div>
                  </div>
                </td>
                <td style={{ padding: "8px 10px" }}>
                  <CategoryChip id={m.category} />
                </td>
                <td style={{ padding: "8px 10px" }}>
                  <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
                    {m.loader.map((l) => (
                      <LoaderChip key={l} id={l} small />
                    ))}
                  </div>
                </td>
                <td
                  style={{
                    padding: "8px 10px",
                    fontFamily: "var(--font-pixel)",
                    fontSize: 11,
                    color: "var(--mc-muted)",
                    whiteSpace: "nowrap",
                  }}
                >
                  {m.mcVersions.slice(0, 2).join(", ") || "—"}
                  {m.mcVersions.length > 2 ? ` +${m.mcVersions.length - 2}` : ""}
                </td>
                <td style={{ padding: "8px 10px" }}>
                  <button
                    className={`mc-btn mc-btn-sm ${m.installed ? "" : "mc-btn-ghost"}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleInstalled(m.id);
                    }}
                    style={{
                      fontSize: 10.5,
                      color: m.installed ? "var(--mc-accent)" : "var(--mc-dim)",
                    }}
                  >
                    {m.installed ? "✓ 導入済" : "未導入"}
                  </button>
                </td>
                <td style={{ padding: "8px 10px", textAlign: "right" }}>
                  {onDownload && (
                    <button
                      className="mc-btn mc-btn-ghost mc-btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDownload(m);
                      }}
                      aria-label={`${m.name} の jar をダウンロード`}
                      title="jar をダウンロード"
                      style={{ marginRight: 4 }}
                    >
                      ⬇
                    </button>
                  )}
                  <button
                    className="mc-btn mc-btn-ghost mc-btn-sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(m.id);
                    }}
                    aria-label="お気に入り"
                    style={{ color: m.favorite ? "var(--mc-gold)" : "var(--mc-dim)" }}
                  >
                    {m.favorite ? "★" : "☆"}
                  </button>
                  {onDelete && (
                    <button
                      className="mc-btn mc-btn-ghost mc-btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete(m);
                      }}
                      aria-label={`${m.name} のメモを削除`}
                      title="このMODメモを削除"
                      style={{ marginLeft: 4, color: "#e8796a" }}
                    >
                      ✕
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EmptyState({
  onNew,
  onRestore,
  onRandom,
  locale,
}: {
  onNew: () => void;
  onRestore: () => void;
  /** ランダム探索（まだ何も無い人が最初の 1 個を見つける用） */
  onRandom: () => void;
  locale: Locale;
}) {
  return (
    <div
      className="mc-panel"
      style={{ padding: "44px 24px", textAlign: "center", display: "grid", gap: 6, justifyItems: "center" }}
    >
      <PixelIcon art="crafting-table" size={56} />
      <h2 className="font-pixel" style={{ margin: "10px 0 0", fontSize: 19 }}>
        {tr(locale, "empty.title")}
      </h2>
      <p style={{ margin: 0, maxWidth: 460, fontSize: 13, color: "var(--mc-muted)" }}>
        {locale === "ja"
          ? "導入した MOD、依存関係、競合、設定値をここに残しておけば、次の MOD 構成を作るときに迷いません。"
          : "Keep the mods you installed, their dependencies, conflicts and config values here — so building your next setup is easy."}
      </p>
      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap", justifyContent: "center" }}>
        <button className="mc-btn mc-btn-primary" onClick={onNew}>
          ＋ {locale === "ja" ? "最初の MOD を追加" : "Add your first mod"}
        </button>
        <button className="mc-btn mc-btn-primary" onClick={onRandom} style={{ background: "var(--mc-gold)", borderColor: "var(--mc-gold)", color: "#0b0d12" }}>
          <PixelIcon art="dice" size={13} /> {locale === "ja" ? "ランダムにMODを探す" : "Discover random mods"}
        </button>
        <button className="mc-btn" onClick={onRestore}>
          {tr(locale, "empty.viewSample")}
        </button>
      </div>
    </div>
  );
}
