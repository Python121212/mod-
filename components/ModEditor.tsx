"use client";

import { useEffect, useMemo, useState } from "react";
import { CATEGORY_ICONS } from "@/lib/pixelarts";
import {
  LOADERS,
  MOD_CATEGORIES,
  type LoaderId,
  type ModCategory,
  type ModEntry,
} from "@/lib/types";
import { hexToRgba, splitList, uid } from "@/lib/utils";
import type { AskConfirm } from "@/lib/confirm";
import { PixelIcon } from "./PixelIcon";

type Props = {
  open: boolean;
  initial: ModEntry | null;
  onClose: () => void;
  onSave: (mod: ModEntry) => void;
  onDelete?: (id: string) => void;
  /** アプリ共通の確認ダイアログ（ブラウザ confirm は使わない） */
  ask: AskConfirm;
};

const EMPTY = (): ModEntry => ({
  id: uid("mod"),
  name: "",
  modId: "",
  loader: ["fabric"],
  mcVersions: [],
  category: "qol",
  summary: "",
  memo: "",
  dependencies: [],
  compatible: [],
  conflicts: [],
  links: [],
  installed: false,
  favorite: false,
  config: "",
  tags: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

type TabId = "basic" | "relation" | "memo";

export function ModEditor({ open, initial, onClose, onSave, onDelete, ask }: Props) {
  const [draft, setDraft] = useState<ModEntry>(EMPTY);
  const [tab, setTab] = useState<TabId>("basic");
  const [versionsText, setVersionsText] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [linksText, setLinksText] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const base = initial ? JSON.parse(JSON.stringify(initial)) : EMPTY();
    setDraft(base);
    setVersionsText((base.mcVersions ?? []).join(", "));
    setTagsText((base.tags ?? []).join(", "));
    setLinksText(
      (base.links ?? []).map((l: { label: string; url: string }) => `${l.label} | ${l.url}`).join("\n")
    );
    setTab("basic");
    setError("");
  }, [open, initial]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const parsedLinks = useMemo(() => {
    return linksText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [label, ...rest] = line.split("|");
        const url = rest.join("|").trim();
        return {
          label: rest.length ? label.trim() : "リンク",
          url: url || label.trim(),
        };
      })
      .filter((l) => /^https?:\/\//i.test(l.url));
  }, [linksText]);

  if (!open) return null;

  const set = <K extends keyof ModEntry>(key: K, value: ModEntry[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const toggleLoader = (id: LoaderId) => {
    setDraft((d) => ({
      ...d,
      loader: d.loader.includes(id) ? d.loader.filter((l) => l !== id) : [...d.loader, id],
    }));
  };

  const handleSave = () => {
    if (!draft.name.trim()) {
      setError("MOD名を入力してください。");
      setTab("basic");
      return;
    }
    const finalMod: ModEntry = {
      ...draft,
      name: draft.name.trim(),
      modId: draft.modId.trim() || draft.name.trim().toLowerCase().replace(/\s+/g, "-"),
      mcVersions: splitList(versionsText),
      tags: splitList(tagsText),
      links: parsedLinks,
      updatedAt: new Date().toISOString(),
      createdAt: draft.createdAt || new Date().toISOString(),
    };
    onSave(finalMod);
    onClose();
  };

  const tabBtn = (id: TabId, label: string, count?: number) => (
    <button
      key={id}
      className={`mc-btn mc-btn-sm ${tab === id ? "mc-btn-primary" : "mc-btn-ghost"}`}
      onClick={() => setTab(id)}
      style={{ flex: 1 }}
    >
      {label}
      {typeof count === "number" && count > 0 && (
        <span style={{ opacity: 0.7, fontSize: 10 }}>{count}</span>
      )}
    </button>
  );

  const listField = (
    label: string,
    key: "dependencies" | "compatible" | "conflicts",
    placeholder: string,
    icon: string,
    color: string
  ) => {
    const value = draft[key].join("\n");
    return (
      <div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            marginBottom: 4,
            fontSize: 12.5,
            fontWeight: 700,
            color,
          }}
        >
          <PixelIcon art={icon} size={14} />
          {label}
        </div>
        <textarea
          rows={3}
          value={value}
          placeholder={placeholder}
          onChange={(e) => set(key, splitList(e.target.value))}
          style={{ fontSize: 13 }}
        />
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={initial ? `${initial.name} を編集` : "MODを追加"}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        background: "rgba(5, 7, 10, 0.72)",
        backdropFilter: "blur(3px)",
        display: "grid",
        placeItems: "center",
        padding: 16,
      }}
    >
      <div
        className="mc-panel pop-in"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: "min(720px, 100%)",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* ヘッダー */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "12px 14px",
            borderBottom: "1px solid var(--mc-line)",
            background: "linear-gradient(180deg, rgba(255,255,255,0.04), transparent)",
          }}
        >
          <PixelIcon
            art={CATEGORY_ICONS[draft.category] ?? "cobblestone"}
            size={26}
            title={draft.name || "MOD"}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2
              className="font-pixel"
              style={{ margin: 0, fontSize: 16, lineHeight: 1.3 }}
            >
              {initial ? "MODメモを編集" : "MODメモを追加"}
            </h2>
            <p style={{ margin: 0, fontSize: 11.5, color: "var(--mc-dim)" }}>
              導入メモ・相性・設定値をまとめて保存
            </p>
          </div>
          <button
            className="mc-btn mc-btn-ghost mc-btn-sm"
            onClick={onClose}
            aria-label="閉じる"
            title="閉じる (Esc)"
          >
            ✕
          </button>
        </div>

        {/* タブ */}
        <div style={{ display: "flex", gap: 6, padding: "10px 14px 0" }}>
          {tabBtn("basic", "基本情報")}
          {tabBtn(
            "relation",
            "依存・相性",
            draft.dependencies.length + draft.compatible.length + draft.conflicts.length
          )}
          {tabBtn("memo", "設定・メモ")}
        </div>

        {/* 本文 */}
        <div
          className="mc-scroll"
          style={{ padding: 14, display: "grid", gap: 12, overflowY: "auto" }}
        >
          {tab === "basic" && (
            <>
              {error && (
                <div
                  style={{
                    fontSize: 12.5,
                    color: "#ffb3aa",
                    background: "rgba(224,80,63,.12)",
                    border: "1px solid rgba(224,80,63,.35)",
                    padding: "7px 10px",
                    borderRadius: 0,
                  }}
                >
                  {error}
                </div>
              )}
              <div className="form-2col">
                <label style={labelStyle}>
                  <span>
                    MOD名 <span style={{ color: "var(--mc-red)" }}>*</span>
                  </span>
                  <input
                    autoFocus
                    value={draft.name}
                    onChange={(e) => set("name", e.target.value)}
                    placeholder="例: Create"
                  />
                </label>
                <label style={labelStyle}>
                  MOD ID
                  <input
                    value={draft.modId}
                    onChange={(e) => set("modId", e.target.value)}
                    placeholder="例: create"
                    style={{ fontFamily: "var(--font-pixel)" }}
                  />
                </label>
              </div>

              <div>
                <div style={labelStyle}>対応ローダー</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {LOADERS.map((l) => {
                    const on = draft.loader.includes(l.id);
                    return (
                      <button
                        key={l.id}
                        className="mc-btn mc-btn-sm"
                        onClick={() => toggleLoader(l.id)}
                        style={
                          on
                            ? {
                                background: hexToRgba(l.color, 0.9),
                                borderColor: hexToRgba(l.color, 0.5),
                                color: "#0b0d12",
                              }
                            : { color: "var(--mc-dim)" }
                        }
                      >
                        {l.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div style={labelStyle}>カテゴリ</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {MOD_CATEGORIES.map((c) => {
                    const on = draft.category === c.id;
                    return (
                      <button
                        key={c.id}
                        className="mc-btn mc-btn-sm"
                        onClick={() => set("category", c.id as ModCategory)}
                        style={
                          on
                            ? {
                                background: c.color,
                                borderColor: hexToRgba(c.color, 0.4),
                                color: "#0b0d12",
                              }
                            : { color: "var(--mc-dim)" }
                        }
                      >
                        <PixelIcon art={CATEGORY_ICONS[c.id] ?? "cobblestone"} size={13} />
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label style={labelStyle}>
                対応バージョン（カンマ区切り）
                <input
                  value={versionsText}
                  onChange={(e) => setVersionsText(e.target.value)}
                  placeholder="例: 1.21.1, 1.20.1"
                  style={{ fontFamily: "var(--font-pixel)" }}
                />
              </label>

              <label style={labelStyle}>
                一言説明
                <input
                  value={draft.summary}
                  onChange={(e) => set("summary", e.target.value)}
                  placeholder="例: 歯車・回転力で動く蒸気機関系工業MOD"
                />
              </label>

              <label style={labelStyle}>
                タグ（カンマ区切り）
                <input
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="例: 工業, 自動化, NeoForge"
                />
              </label>

              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12.5 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={draft.installed}
                    onChange={(e) => set("installed", e.target.checked)}
                    style={{ width: 16, height: 16, accentColor: "#6ee86e" }}
                  />
                  導入済みにする
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={draft.favorite}
                    onChange={(e) => set("favorite", e.target.checked)}
                    style={{ width: 16, height: 16, accentColor: "#f2c94c" }}
                  />
                  お気に入り
                </label>
              </div>
            </>
          )}

          {tab === "relation" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--mc-dim)",
                  background: "rgba(255,255,255,.03)",
                  border: "1px dashed var(--mc-line)",
                  padding: "7px 10px",
                  borderRadius: 0,
                }}
              >
                1行に1つずつ入力。MOD の入れ子を防ぐため、依存と競合はここで管理します。
              </div>
              {listField(
                "必須依存 MOD",
                "dependencies",
                "例: fabric-api\n例: balm",
                "iron-ingot",
                "#e2e2e2"
              )}
              {listField(
                "併用おすすめ MOD",
                "compatible",
                "例: jei\n例: iris",
                "emerald",
                "#5ce08a"
              )}
              {listField(
                "競合・注意 MOD",
                "conflicts",
                "例: optifine",
                "redstone",
                "#e33c3c"
              )}
            </div>
          )}

          {tab === "memo" && (
            <div style={{ display: "grid", gap: 12 }}>
              <label style={labelStyle}>
                詳細メモ
                <textarea
                  rows={7}
                  value={draft.memo}
                  onChange={(e) => set("memo", e.target.value)}
                  placeholder={
                    "導入手順・最初にやること・注意点など\n例: Andesite Alloy を作る → Shaft → Water Wheel で回転力確保"
                  }
                  style={{ lineHeight: 1.75 }}
                />
              </label>
              <label style={labelStyle}>
                設定値・コンフィグメモ
                <textarea
                  rows={4}
                  value={draft.config}
                  onChange={(e) => set("config", e.target.value)}
                  placeholder={"例: Chunk Builder Threads: 4 / Smooth Lighting: 最大"}
                  style={{ fontFamily: "var(--font-pixel)", fontSize: 13 }}
                />
              </label>
              <label style={labelStyle}>
                リンク（1行に「ラベル | URL」）
                <textarea
                  rows={3}
                  value={linksText}
                  onChange={(e) => setLinksText(e.target.value)}
                  placeholder={"Modrinth | https://modrinth.com/mod/example\nCurseForge | https://www.curseforge.com/..."}
                  style={{ fontFamily: "var(--font-pixel)", fontSize: 12.5 }}
                />
              </label>
              {linksText.trim() !== "" && parsedLinks.length === 0 && (
                <div style={{ fontSize: 11.5, color: "#ffb3aa" }}>
                  URL は http:// または https:// で始めてください。
                </div>
              )}
            </div>
          )}
        </div>

        {/* フッター */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "10px 14px",
            borderTop: "1px solid var(--mc-line)",
            background: "rgba(0,0,0,.18)",
            flexWrap: "wrap",
          }}
        >
          {initial && onDelete && (
            <button
              className="mc-btn mc-btn-danger mc-btn-sm"
              onClick={async () => {
                const ok = await ask({
                  title: "メモを削除",
                  body: `「${initial.name}」のメモを削除しますか？`,
                  okLabel: "削除",
                  danger: true,
                });
                if (ok) {
                  onDelete(initial.id);
                  onClose();
                }
              }}
            >
              削除
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose}>
            キャンセル
          </button>
          <button className="mc-btn mc-btn-primary" onClick={handleSave}>
            {initial ? "保存" : "追加する"}
          </button>
        </div>
      </div>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: "grid",
  gap: 5,
  fontSize: 12.5,
  fontWeight: 700,
  color: "var(--mc-muted)",
};
