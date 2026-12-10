"use client";

import { useCallback, useMemo, useState } from "react";
import {
  LOADERS,
  PACK_SIDES,
  type LoaderId,
  type ModEntry,
  type ModPack,
  type PackMod,
  type PackSide,
} from "@/lib/types";
import { hexToRgba, uid } from "@/lib/utils";
import { PixelIcon } from "./PixelIcon";
import { PackAddSearch } from "./PackAddSearch";
import { PackDownload } from "./PackDownload";
import { guessPackSide } from "@/lib/autoSide";
import { useCompatibleAutoAdd } from "./useCompatibleAutoAdd";
import { CompatSuggestPanel } from "./CompatSuggestPanel";
import { detectProvider } from "./ModCard";

const SIDE_COLOR: Record<PackSide, string> = {
  client: "#4aa5e8",
  both: "#6ee86e",
  server: "#f2c94c",
};

type Props = {
  pack: ModPack;
  mods: ModEntry[];
  onUpdate: (pack: ModPack) => void;
  onClose: () => void;
  onOpenMod: (memoModId: string) => void;
  onAddModToPack: (memoModId: string, side: PackSide) => void;
  onRemoveMod: (memoModId: string) => void;
  onSetSide: (memoModId: string, side: PackSide) => void;
  onSetRequired: (memoModId: string, required: boolean) => void;
  /** 検索から新規MODを追加（メモ保存 + パック追加） */
  onAddFromSearch: (entry: ModEntry, side: PackSide) => void;
  /** 互換MODの自動追加でメモ保存だけ行う（パック追加は後で） */
  onSaveMod: (entry: ModEntry) => void;
  /** 画面右下のトースト */
  onNotify?: (msg: string) => void;
};

type Layout = "columns" | "table";

export function PackView({
  pack,
  mods,
  onUpdate,
  onClose,
  onOpenMod,
  onAddModToPack,
  onRemoveMod,
  onSetSide,
  onSetRequired,
  onAddFromSearch,
  onSaveMod,
  onNotify,
}: Props) {
  const [tab, setTab] = useState<PackSide | "all">("all");
  const [layout, setLayout] = useState<Layout>("columns");
  const [search, setSearch] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showDownload, setShowDownload] = useState(false);
  const [editMeta, setEditMeta] = useState(false);
  const [showCompat, setShowCompat] = useState(false);

  /* 互換MODの自動追加（既存MODの依存・相性から候補を集める） */
  const compat = useCompatibleAutoAdd({
    pack,
    mods,
    store: {
      upsertMod: onSaveMod,
      addModToPack: (_packId, memoModId, side) => onAddModToPack(memoModId, side ?? "both"),
    },
    onNotify,
  });

  const modMap = useMemo(() => new Map(mods.map((m) => [m.id, m])), [mods]);

  const packMods = useMemo(
    () =>
      pack.mods
        .map((pm) => ({ pm, mod: modMap.get(pm.memoModId) }))
        .filter((x): x is { pm: PackMod; mod: ModEntry } => !!x.mod),
    [pack.mods, modMap]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return packMods.filter(({ mod, pm }) => {
      if (tab !== "all" && pm.side !== tab) return false;
      if (!q) return true;
      return [mod.name, mod.modId, mod.summary, mod.tags.join(" ")]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [packMods, tab, search]);

  /* パックに入っていないMOD（追加候補） */
  /** メモ一覧もパックのバージョン/ローダーで絞るか */
  const [matchPack, setMatchPack] = useState(true);

  /** パック条件に合うか（メモ用。mcVersions/loader は配列） */
  const fitsPack = useCallback(
    (m: ModEntry) => {
      const ver = pack.mcVersion.trim();
      const ldr = pack.loader;
      if (ver) {
        const ok = m.mcVersions.some(
          (v) => v === ver || v.startsWith(ver) || ver.startsWith(v)
        );
        if (!ok) return false;
      }
      if (ldr && ldr !== "vanilla" && m.loader.length > 0) {
        const l = ldr.toLowerCase();
        const ok = m.loader.some((x) => {
          const y = String(x).toLowerCase();
          return y === l || (l === "forge" && y === "neoforge") || (l === "neoforge" && y === "forge");
        });
        if (!ok) return false;
      }
      return true;
    },
    [pack.mcVersion, pack.loader]
  );

  /** パック条件があるか */
  const hasPackCond = !!(pack.mcVersion.trim() || (pack.loader && pack.loader !== "vanilla"));

  const available = useMemo(() => {
    const inPack = new Set(pack.mods.map((m) => m.memoModId));
    const q = search.trim().toLowerCase();
    return mods.filter((m) => {
      if (inPack.has(m.id)) return false;
      if (matchPack && hasPackCond && !fitsPack(m)) return false;
      if (!q) return true;
      return [m.name, m.modId, m.summary].join(" ").toLowerCase().includes(q);
    });
  }, [mods, pack.mods, search, matchPack, hasPackCond, fitsPack]);

  /** 条件に合わず隠している件数 */
  const hiddenByPack = useMemo(() => {
    if (!matchPack || !hasPackCond) return 0;
    const inPack = new Set(pack.mods.map((m) => m.memoModId));
    return mods.filter((m) => !inPack.has(m.id) && !fitsPack(m)).length;
  }, [mods, pack.mods, matchPack, hasPackCond, fitsPack]);

  const counts = useMemo(() => {
    const c: Record<PackSide, number> = { client: 0, both: 0, server: 0 };
    packMods.forEach(({ pm }) => (c[pm.side] += 1));
    return c;
  }, [packMods]);

  /** 並び順: 必須 → 名前 */
  const sorted = useMemo(
    () =>
      [...filtered].sort((a, b) => {
        if (a.pm.required !== b.pm.required) return a.pm.required ? -1 : 1;
        return a.mod.name.localeCompare(b.mod.name, "ja");
      }),
    [filtered]
  );

  const updateMeta = (patch: Partial<ModPack>) => {
    onUpdate({ ...pack, ...patch, updatedAt: new Date().toISOString() });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`MODパック: ${pack.name}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 64,
        background: "rgba(4,6,9,.86)",
        backdropFilter: "blur(3px)",
        display: "grid",
        placeItems: "center",
        padding: 12,
      }}
    >
      <div
        className="mc-panel pop-in"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: "min(1120px, 100%)",
          height: "min(88vh, 940px)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* ヘッダー */}
        <div
          style={{
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            padding: "12px 14px",
            borderBottom: "2px solid #0a0b0e",
            background: "linear-gradient(180deg, rgba(255,255,255,.07), rgba(0,0,0,.18))",
          }}
        >
          <PixelIcon art="crafting-table" size={26} />
          <div style={{ flex: 1, minWidth: 0 }}>
            {editMeta ? (
              <div style={{ display: "grid", gap: 6 }}>
                <input
                  value={pack.name}
                  onChange={(e) => updateMeta({ name: e.target.value })}
                  aria-label="パック名"
                  style={{ fontSize: 15, fontWeight: 700 }}
                />
                <textarea
                  rows={2}
                  value={pack.description}
                  onChange={(e) => updateMeta({ description: e.target.value })}
                  placeholder="このパックの説明（任意）"
                  aria-label="パックの説明"
                  style={{ fontSize: 12.5 }}
                />
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <input
                    value={pack.mcVersion}
                    onChange={(e) => updateMeta({ mcVersion: e.target.value })}
                    placeholder="MC Ver (例: 1.21.4)"
                    aria-label="対象MCバージョン"
                    style={{ width: 150, fontFamily: "var(--font-pixel)", fontSize: 12.5 }}
                  />
                  <select
                    value={pack.loader}
                    onChange={(e) => updateMeta({ loader: e.target.value as LoaderId })}
                    aria-label="想定ローダー"
                    style={{ width: "auto", fontSize: 12.5 }}
                  >
                    {LOADERS.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                  <button className="mc-btn mc-btn-sm mc-btn-primary" onClick={() => setEditMeta(false)}>
                    完了
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h2 className="font-pixel" style={{ margin: 0, fontSize: 18, lineHeight: 1.25 }}>
                  {pack.name}
                </h2>
                <div
                  style={{
                    fontSize: 11.5,
                    color: "var(--mc-dim)",
                    marginTop: 2,
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  {pack.mcVersion && <span style={{ fontFamily: "var(--font-pixel)" }}>MC {pack.mcVersion}</span>}
                  <span style={{ textTransform: "capitalize" }}>{pack.loader}</span>
                  <span>· {packMods.length} MOD</span>
                  <button
                    className="mc-btn mc-btn-ghost mc-btn-sm"
                    onClick={() => setEditMeta(true)}
                    style={{ padding: "1px 6px", fontSize: 10.5 }}
                  >
                    編集
                  </button>
                </div>
              </>
            )}
          </div>
          <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>

        {/* タブ + 操作 */}
        <div
          style={{
            display: "flex",
            gap: 6,
            padding: "10px 14px",
            borderBottom: "1px solid var(--mc-line-soft)",
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          <button
            className={`mc-btn mc-btn-sm ${tab === "all" ? "mc-btn-primary" : ""}`}
            onClick={() => setTab("all")}
          >
            すべて <strong>{packMods.length}</strong>
          </button>
          {PACK_SIDES.map((s) => (
            <button
              key={s.id}
              className="mc-btn mc-btn-sm"
              onClick={() => setTab(s.id)}
              title={s.desc}
              aria-pressed={tab === s.id}
              style={
                tab === s.id
                  ? { background: SIDE_COLOR[s.id], borderColor: SIDE_COLOR[s.id], color: "#0b0d12" }
                  : { color: SIDE_COLOR[s.id], borderColor: hexToRgba(SIDE_COLOR[s.id], 0.3) }
              }
            >
              {s.short} <strong>{counts[s.id]}</strong>
            </button>
          ))}

          <div style={{ flex: 1 }} />

          <div className="mc-searchbar" style={{ flex: "0 1 220px", minWidth: 140 }}>
            <span className="mc-searchbar-icon"><PixelIcon art="magnifier" size={14} /></span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="パック内を検索"
              aria-label="パック内を検索"
              style={{ fontSize: 12.5, padding: "5px 26px 5px 28px" }}
            />
            {search && (
              <button className="mc-searchbar-clear" onClick={() => setSearch("")} aria-label="クリア">
                ✕
              </button>
            )}
          </div>

          <div style={{ display: "flex", gap: 3 }}>
            <button
              className={`mc-btn mc-btn-sm ${layout === "columns" ? "mc-btn-primary" : ""}`}
              onClick={() => setLayout("columns")}
              title="クライアント / サーバー の列表示"
            >
              ▥
            </button>
            <button
              className={`mc-btn mc-btn-sm ${layout === "table" ? "mc-btn-primary" : ""}`}
              onClick={() => setLayout("table")}
              title="一覧表示"
            >
              ☰
            </button>
          </div>

          <button
            className="mc-btn mc-btn-sm mc-btn-gold"
            onClick={() => setShowDownload(true)}
            title="このパックのMODをZIPでまとめて保存"
            disabled={packMods.length === 0}
          >
            ⬇ ZIP
          </button>

          <button
            className="mc-btn mc-btn-sm mc-btn-primary"
            onClick={() => setShowSearch(true)}
            title="Modrinth / CurseForge を検索して直接追加"
          >
            <PixelIcon art="magnifier" size={13} /> 検索して追加
          </button>
          <button
            className="mc-btn mc-btn-sm"
            onClick={() => setShowAdd((v) => !v)}
          >
            {showAdd ? "閉じる" : "メモから追加"}
          </button>
          <button
            className="mc-btn mc-btn-sm"
            onClick={() => {
              setShowCompat(true);
              void compat.scan();
            }}
            disabled={compat.busy || packMods.length === 0}
            title="既存のMODの必須依存と相性MODを調べて、パックに足りないものを追加します"
          >
            {compat.busy ? compat.progress || "確認中…" : "互換MODを自動追加"}
          </button>
        </div>

        {/* 互換MODの自動追加 */}
        {showCompat && (
          <div style={{ padding: "10px 14px 0" }}>
            {compat.plan ? (
              <CompatSuggestPanel
                plan={compat.plan}
                busy={compat.busy}
                progress={compat.progress}
                onApply={(chosen) => void compat.apply(chosen)}
                onClose={() => {
                  compat.clear();
                  setShowCompat(false);
                }}
              />
            ) : (
              compat.busy && (
                <div className="mc-inset" style={{ padding: 10, fontSize: 12 }}>
                  {compat.progress || "既存MODの依存を確認しています…"}
                </div>
              )
            )}
          </div>
        )}

        {/* MOD追加パネル */}
        {showAdd && (
          <div
            className="mc-scroll"
            style={{
              padding: "10px 14px",
              borderBottom: "1px solid var(--mc-line)",
              background: "rgba(74,165,232,.05)",
              maxHeight: 200,
              overflowY: "auto",
            }}
          >
            <div
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                flexWrap: "wrap",
                marginBottom: 6,
                fontSize: 11.5,
                color: "var(--mc-dim)",
              }}
            >
              <span>メモに登録済みの MOD から選んで追加します</span>
              {hasPackCond && (
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    cursor: "pointer",
                    color: matchPack ? "var(--mc-accent)" : "var(--mc-dim)",
                  }}
                >
                  <input
                    type="checkbox"
                    className="mc-check"
                    checked={matchPack}
                    onChange={(e) => setMatchPack(e.target.checked)}
                  />
                  {pack.mcVersion ? `MC ${pack.mcVersion}` : ""}
                  {pack.mcVersion && pack.loader ? " / " : ""}
                  {pack.loader !== "vanilla" ? pack.loader : ""} に合うものだけ
                </label>
              )}
              {hiddenByPack > 0 && (
                <span style={{ color: "var(--mc-gold)" }}>
                  （{hiddenByPack} 件を非表示）
                </span>
              )}
            </div>
            <div style={{ display: "grid", gap: 4 }}>
              {available.length === 0 && (
                <span style={{ fontSize: 12, color: "var(--mc-dim)" }}>
                  追加できる MOD がありません。先に MOD メモを追加してください。
                </span>
              )}
              {available.slice(0, 40).map((m) => (
                <div
                  key={m.id}
                  style={{
                    display: "flex",
                    gap: 6,
                    alignItems: "center",
                    padding: "3px 6px",
                    borderRadius: 0,
                    background: "rgba(255,255,255,.02)",
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ flex: 1, minWidth: 120, fontSize: 12.5, fontWeight: 700 }}>{m.name}</span>
                  <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>{m.modId}</span>
                  {(() => {
                    /* メモの情報から追加先を自動判定 */
                    const g = guessPackSide({
                      provider: detectProvider(m.links) ?? undefined,
                      modId: m.modId,
                      title: m.name,
                      summary: m.summary,
                      tags: m.tags,
                      category: m.category,
                    });
                    return (
                      <button
                        className="mc-btn mc-btn-sm"
                        onClick={() => onAddModToPack(m.id, g.side)}
                        style={{
                          fontSize: 10.5,
                          padding: "2px 7px",
                          color: SIDE_COLOR[g.side],
                          borderColor: hexToRgba(SIDE_COLOR[g.side], 0.5),
                          background: hexToRgba(SIDE_COLOR[g.side], 0.12),
                        }}
                        title={`自動判定: ${g.reason}`}
                      >
                        ✨ {PACK_SIDES.find((s) => s.id === g.side)?.short}へ
                      </button>
                    );
                  })()}
                  {PACK_SIDES.map((s) => (
                    <button
                      key={s.id}
                      className="mc-btn mc-btn-sm"
                      onClick={() => onAddModToPack(m.id, s.id)}
                      style={{
                        fontSize: 10, padding: "2px 5px",
                        color: "var(--mc-dim)",
                        borderColor: "var(--mc-line-soft)",
                      }}
                      title={`${s.short}として追加`}
                    >
                      {s.short.slice(0, 2)}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 本体 */}
        <div className="mc-scroll" style={{ flex: 1, overflowY: "auto", padding: 14 }}>
          {packMods.length === 0 ? (
            <div style={{ display: "grid", placeItems: "center", gap: 8, padding: "40px 0", textAlign: "center" }}>
              <PixelIcon art="crafting-table" size={48} />
              <p style={{ margin: 0, color: "var(--mc-muted)", fontSize: 13 }}>
                このパックにはまだ MOD がありません
              </p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
                <button className="mc-btn mc-btn-primary" onClick={() => setShowSearch(true)}>
                  <PixelIcon art="magnifier" size={14} /> 検索して追加
                </button>
                <button className="mc-btn" onClick={() => setShowAdd(true)}>
                  メモから追加
                </button>
              </div>
            </div>
          ) : layout === "columns" ? (
            /* ---- 3列（クライアント / 両方 / サーバー） ---- */
            <div className="pack-columns">
              {PACK_SIDES.map((s) => {
                const list = sorted.filter((x) => x.pm.side === s.id);
                return (
                  <div key={s.id} className="pack-column">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "6px 8px",
                        borderRadius: 0,
                        background: hexToRgba(SIDE_COLOR[s.id], 0.1),
                        border: `1px solid ${hexToRgba(SIDE_COLOR[s.id], 0.3)}`,
                        marginBottom: 8,
                      }}
                    >
                      <span style={{ width: 8, height: 8, borderRadius: 0, background: SIDE_COLOR[s.id] }} />
                      <strong style={{ fontSize: 12.5, color: SIDE_COLOR[s.id] }}>{s.short}</strong>
                      <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>{list.length}</span>
                      <span style={{ flex: 1 }} />
                      <span title={s.desc} style={{ fontSize: 10.5, color: "var(--mc-dim)", cursor: "help" }}>
                        ?
                      </span>
                    </div>

                    <div style={{ display: "grid", gap: 5 }}>
                      {list.length === 0 && (
                        <div
                          style={{
                            fontSize: 11,
                            color: "var(--mc-dim)",
                            padding: "14px 8px",
                            textAlign: "center",
                            border: "1px dashed var(--mc-line-soft)",
                            borderRadius: 0,
                          }}
                        >
                          なし
                        </div>
                      )}
                      {list.map(({ pm, mod }) => (
                        <PackModRow
                          key={mod.id}
                          mod={mod}
                          pm={pm}
                          sideColor={SIDE_COLOR[s.id]}
                          onOpen={() => onOpenMod(mod.id)}
                          onRemove={() => onRemoveMod(mod.id)}
                          onSetSide={(side) => onSetSide(mod.id, side)}
                          onSetRequired={(r) => onSetRequired(mod.id, r)}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* ---- 一覧（テーブル） ---- */
            <div style={{ display: "grid", gap: 4 }}>
              {sorted.length === 0 && (
                <div style={{ fontSize: 12, color: "var(--mc-dim)", padding: 20, textAlign: "center" }}>
                  条件に合う MOD がありません
                </div>
              )}
              {sorted.map(({ pm, mod }) => (
                <PackModRow
                  key={mod.id}
                  mod={mod}
                  pm={pm}
                  sideColor={SIDE_COLOR[pm.side]}
                  compact
                  onOpen={() => onOpenMod(mod.id)}
                  onRemove={() => onRemoveMod(mod.id)}
                  onSetSide={(side) => onSetSide(mod.id, side)}
                  onSetRequired={(r) => onSetRequired(mod.id, r)}
                />
              ))}
            </div>
          )}
        </div>

        {showSearch && (
          <PackAddSearch
            open={showSearch}
            onClose={() => setShowSearch(false)}
            onAdd={(entry, side) => {
              onAddFromSearch(entry, side);
            }}
            existingModIds={mods.map((m) => m.modId)}
            packModIds={packMods.map((x) => x.mod.modId)}
            defaultSide="both"
            packVersion={pack.mcVersion}
            packLoader={pack.loader}
            packName={pack.name}
          />
        )}

        {showDownload && (
          <PackDownload
            pack={pack}
            mods={packMods.map((x) => ({ mod: x.mod, pm: x.pm }))}
            onClose={() => setShowDownload(false)}
          />
        )}

        {/* フッター: 内訳サマリ */}
        <div
          style={{
            padding: "8px 14px",
            borderTop: "1px solid var(--mc-line)",
            display: "flex",
            gap: 12,
            flexWrap: "wrap",
            alignItems: "center",
            fontSize: 11.5,
            color: "var(--mc-dim)",
            background: "rgba(0,0,0,.18)",
          }}
        >
          <span style={{ fontWeight: 700, color: "var(--mc-text)" }}>内訳</span>
          {PACK_SIDES.map((s) => (
            <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 7, height: 7, borderRadius: 0, background: SIDE_COLOR[s.id] }} />
              {s.short} <strong style={{ color: SIDE_COLOR[s.id] }}>{counts[s.id]}</strong>
            </span>
          ))}
          <span style={{ flex: 1 }} />
          <span>
            必須 {packMods.filter((x) => x.pm.required).length} / 任意{" "}
            {packMods.filter((x) => !x.pm.required).length}
          </span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function PackModRow({
  mod,
  pm,
  sideColor,
  compact,
  onOpen,
  onRemove,
  onSetSide,
  onSetRequired,
}: {
  mod: ModEntry;
  pm: PackMod;
  sideColor: string;
  compact?: boolean;
  onOpen: () => void;
  onRemove: () => void;
  onSetSide: (side: PackSide) => void;
  onSetRequired: (required: boolean) => void;
}) {
  return (
    <div
      className="fade-in"
      style={{
        display: "flex",
        gap: 6,
        alignItems: "center",
        padding: compact ? "5px 8px" : "6px 8px",
        borderRadius: 0,
        background: "rgba(255,255,255,.025)",
        border: "1px solid var(--mc-line-soft)",
        borderLeft: `3px solid ${sideColor}`,
        flexWrap: compact ? "nowrap" : "wrap",
      }}
    >
      <button
        onClick={onOpen}
        style={{
          flex: 1,
          minWidth: 0,
          textAlign: "left",
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "inherit",
          font: "inherit",
          padding: 0,
        }}
        title="MODの詳細を開く"
      >
        <div style={{ display: "flex", gap: 5, alignItems: "baseline", flexWrap: "wrap" }}>
          <strong style={{ fontSize: compact ? 12.5 : 13 }}>{mod.name}</strong>
          {pm.required ? (
            <span className="mc-chip" style={{ fontSize: 8.5, color: "#ffd98e", background: "rgba(242,201,76,.12)" }}>
              必須
            </span>
          ) : (
            <span className="mc-chip" style={{ fontSize: 8.5, color: "var(--mc-dim)", background: "rgba(255,255,255,.05)" }}>
              任意
            </span>
          )}
        </div>
        {!compact && (
          <div style={{ fontSize: 10.5, color: "var(--mc-dim)", marginTop: 1 }} className="line-clamp-1">
            {mod.modId} {mod.summary ? `— ${mod.summary}` : ""}
          </div>
        )}
      </button>

      {/* 導入先の切り替え */}
      <div style={{ display: "flex", gap: 2, flexShrink: 0 }}>
        {PACK_SIDES.map((s) => (
          <button
            key={s.id}
            className="mc-btn"
            onClick={() => onSetSide(s.id)}
            title={s.label}
            aria-pressed={pm.side === s.id}
            style={{
              padding: "1px 5px",
              fontSize: 9.5,
              minHeight: 0,
              borderBottomWidth: 1,
              lineHeight: 1.5,
              ...(pm.side === s.id
                ? { background: SIDE_COLOR[s.id], borderColor: SIDE_COLOR[s.id], color: "#0b0d12" }
                : { color: "var(--mc-dim)" }),
            }}
          >
            {s.short.slice(0, 3)}
          </button>
        ))}
      </div>

      <button
        className="mc-btn mc-btn-ghost"
        onClick={() => onSetRequired(!pm.required)}
        title={pm.required ? "任意に変更" : "必須に変更"}
        style={{ padding: "1px 5px", fontSize: 9.5, borderBottomWidth: 1, minHeight: 0, lineHeight: 1.5 }}
      >
        {pm.required ? "必須" : "任意"}
      </button>

      <button
        className="mc-btn mc-btn-ghost"
        onClick={onRemove}
        title="パックから外す"
        style={{ padding: "1px 5px", fontSize: 10, borderBottomWidth: 1, minHeight: 0, lineHeight: 1.5, color: "var(--mc-dim)" }}
      >
        ✕
      </button>
    </div>
  );
}

/** 新規パック作成用の初期値 */
export function newPack(): ModPack {
  const nowIso = new Date().toISOString();
  return {
    id: uid("pack"),
    name: "新しいパック",
    description: "",
    mcVersion: "",
    loader: "fabric",
    mods: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
