"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MemoData } from "@/lib/types";
import { buildShareUrl, encodeShare, SHARE_URL_SOFT_LIMIT } from "@/lib/share";
import { translate as tr, type Locale } from "@/lib/i18n";
import { PixelIcon } from "./PixelIcon";

type Props = {
  open: boolean;
  data: MemoData;
  locale: Locale;
  onClose: () => void;
  onToast: (msg: string) => void;
};

/**
 * 共有ダイアログ。
 * サーバーに保存しない方式なので「リンクをコピー」だけが主操作。
 * どの MOD を載せるかをチェックボックスで選べる。
 */
export function ShareDialog({ open, data, locale, onClose, onToast }: Props) {
  const [selectedModIds, setSelectedModIds] = useState<string[]>([]);
  const [includePacks, setIncludePacks] = useState(true);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  /* 開くたびに全選択へ戻す */
  useEffect(() => {
    if (!open) return;
    setSelectedModIds(data.mods.map((m) => m.id));
    setIncludePacks(true);
    setCopied(false);
    closeRef.current?.focus();
  }, [open, data.mods]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  const share = useMemo(() => {
    if (!open) return null;
    return buildShareUrl(data, {
      modIds: selectedModIds,
      packIds: includePacks ? undefined : [],
    });
  }, [open, data, selectedModIds, includePacks]);

  if (!open || !share) return null;

  const allSelected = selectedModIds.length === data.mods.length;
  const toggleMod = (id: string) =>
    setSelectedModIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(share.url);
    } catch {
      /* クリップボードが使えない環境（http など）は手動コピーに任せる */
      const el = document.getElementById("share-url-input") as HTMLInputElement | null;
      el?.select();
      document.execCommand?.("copy");
    }
    setCopied(true);
    onToast(tr(locale, "share.copied"));
    setTimeout(() => setCopied(false), 1800);
  };

  const nativeShare = async () => {
    if (typeof navigator.share !== "function") return;
    try {
      await navigator.share({
        title: "MOD MEMO",
        text: tr(locale, "share.nativeText", { n: share.modCount }),
        url: share.url,
      });
    } catch {
      /* キャンセルは無視 */
    }
  };

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(locale, "share.title")}
      className="fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        background: "rgba(4, 6, 9, 0.82)",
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
          width: "min(620px, 100%)",
          maxHeight: "calc(100vh - 32px)",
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
            padding: "11px 14px",
            borderBottom: "2px solid #0a0b0e",
            background:
              "linear-gradient(180deg, rgba(255,255,255,0.05), rgba(0,0,0,0.18))",
            flex: "0 0 auto",
          }}
        >
          <PixelIcon art="emerald" size={24} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 className="font-pixel" style={{ margin: 0, fontSize: 15, lineHeight: 1.4 }}>
              {tr(locale, "share.title")}
            </h2>
            <p style={{ margin: "2px 0 0", fontSize: 11.5, color: "var(--mc-dim)" }}>
              {tr(locale, "share.subtitle")}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="mc-btn mc-btn-sm"
            onClick={onClose}
            aria-label={tr(locale, "common.close")}
          >
            ✕
          </button>
        </div>

        {/* 本文 */}
        <div className="mc-scroll" style={{ padding: 14, overflowY: "auto", flex: "1 1 auto" }}>
          {data.mods.length === 0 && data.packs.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "var(--mc-dim)" }}>
              {tr(locale, "share.empty")}
            </p>
          ) : (
            <>
              {/* 何を共有するか */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700, color: "var(--mc-muted)" }}>
                  {tr(locale, "share.pick")}
                </span>
                <button
                  type="button"
                  className="mc-btn mc-btn-sm mc-btn-ghost"
                  onClick={() =>
                    setSelectedModIds(allSelected ? [] : data.mods.map((m) => m.id))
                  }
                >
                  {allSelected ? tr(locale, "share.deselectAll") : tr(locale, "share.selectAll")}
                </button>
              </div>

              <div
                className="mc-inset mc-scroll"
                style={{ maxHeight: 210, overflowY: "auto", padding: 6 }}
              >
                {data.mods.map((m) => {
                  const on = selectedModIds.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "5px 6px",
                        fontSize: 12.5,
                        cursor: "pointer",
                        color: on ? "var(--mc-text)" : "var(--mc-dim)",
                      }}
                    >
                      <input
                        type="checkbox"
                        className="mc-check"
                        checked={on}
                        onChange={() => toggleMod(m.id)}
                      />
                      <strong style={{ fontWeight: 700 }}>{m.name}</strong>
                      <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>{m.modId}</span>
                    </label>
                  );
                })}
                {data.mods.length === 0 && (
                  <p style={{ margin: 6, fontSize: 12, color: "var(--mc-dim)" }}>
                    {tr(locale, "share.noMods")}
                  </p>
                )}
              </div>

              {data.packs.length > 0 && (
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 7,
                    marginTop: 10,
                    fontSize: 12.5,
                    cursor: "pointer",
                    color: includePacks ? "var(--mc-text)" : "var(--mc-dim)",
                  }}
                >
                  <input
                    type="checkbox"
                    className="mc-check"
                    checked={includePacks}
                    onChange={() => setIncludePacks((v) => !v)}
                  />
                  {tr(locale, "share.includePacks", { n: data.packs.length })}
                </label>
              )}

              {/* リンク */}
              <div style={{ marginTop: 12 }}>
                <label
                  htmlFor="share-url-input"
                  style={{
                    display: "block",
                    fontSize: 12,
                    fontWeight: 700,
                    color: "var(--mc-muted)",
                    marginBottom: 5,
                  }}
                >
                  {tr(locale, "share.linkLabel")}
                </label>
                <div style={{ display: "flex", gap: 6, alignItems: "stretch" }}>
                  <input
                    id="share-url-input"
                    readOnly
                    value={share.url}
                    onFocus={(e) => e.currentTarget.select()}
                    style={{ flex: 1, minWidth: 0, fontSize: 12 }}
                    aria-label={tr(locale, "share.linkLabel")}
                  />
                </div>
                <p style={{ margin: "6px 0 0", fontSize: 11, color: "var(--mc-dim)" }}>
                  {tr(locale, "share.summary", { m: share.modCount, p: share.packCount })}
                  {" · "}
                  {share.url.length.toLocaleString()} / {SHARE_URL_SOFT_LIMIT.toLocaleString()}
                </p>
                {share.tooLong && (
                  <p style={{ margin: "4px 0 0", fontSize: 11.5, color: "var(--mc-gold)" }}>
                    {tr(locale, "share.tooLong")}
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        {/* ボタン */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "flex-end",
            gap: 8,
            padding: "0 14px 14px",
            flex: "0 0 auto",
          }}
        >
          <button type="button" className="mc-btn mc-btn-ghost" onClick={onClose}>
            {tr(locale, "common.close")}
          </button>
          {canNativeShare && (
            <button type="button" className="mc-btn mc-btn-gold" onClick={nativeShare}>
              <PixelIcon art="book" size={14} /> {tr(locale, "share.share")}
            </button>
          )}
          <button
            type="button"
            className="mc-btn mc-btn-primary"
            onClick={copy}
            disabled={share.modCount === 0 && share.packCount === 0}
            style={{ minWidth: 148 }}
          >
            {copied ? `✓ ${tr(locale, "share.copied")}` : tr(locale, "share.copy")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 共有された内容を開いたときのバナー（取り込み / そのまま見る） */
export function SharedBanner({
  count,
  locale,
  onImport,
  onDismiss,
}: {
  count: { mods: number; packs: number };
  locale: Locale;
  onImport: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      className="mc-panel fade-in"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 10,
        padding: "10px 12px",
        marginBottom: 12,
        borderLeftColor: "var(--mc-accent)",
        borderTopColor: "var(--mc-accent)",
      }}
    >
      <PixelIcon art="emerald" size={22} />
      <div style={{ flex: 1, minWidth: 180 }}>
        <strong style={{ fontSize: 13, display: "block" }}>
          {tr(locale, "share.bannerTitle")}
        </strong>
        <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
          {tr(locale, "share.bannerBody", { m: count.mods, p: count.packs })}
        </span>
      </div>
      <button type="button" className="mc-btn mc-btn-primary" onClick={onImport}>
        {tr(locale, "share.bannerImport")}
      </button>
      <button type="button" className="mc-btn mc-btn-ghost" onClick={onDismiss}>
        {tr(locale, "share.bannerDismiss")}
      </button>
    </div>
  );
}
