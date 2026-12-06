"use client";

import { useEffect, useMemo, useState } from "react";
import type { ModEntry, ModPack, PackMod, PackSide } from "@/lib/types";
import { hexToRgba } from "@/lib/utils";
import { DownloadError, downloadModJar, downloadPackZip, resolveModSource } from "@/lib/download";
import { PixelIcon } from "./PixelIcon";

type Props = {
  pack: ModPack;
  mods: { mod: ModEntry; pm: PackMod }[];
  onClose: () => void;
};

const SIDE_COLOR: Record<PackSide, string> = {
  client: "#4aa5e8",
  both: "#6ee86e",
  server: "#f2c94c",
};
const SIDE_LABEL: Record<PackSide, string> = {
  client: "クライアント",
  both: "両方",
  server: "サーバー",
};

type RowState = "idle" | "resolving" | "downloading" | "done" | "error" | "skipped";

function humanSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

/**
 * パックのダウンロード画面。
 * - 全MODをZIPで一括保存（サーバーがストリームでまとめる）
 * - 1件ずつ jar を保存（進捗が見える・失敗しても他は続く）
 */
export function PackDownload({ pack, mods, onClose }: Props) {
  const [zipBusy, setZipBusy] = useState(false);
  const [clientOnly, setClientOnly] = useState(false);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [zipProgress, setZipProgress] = useState<{ received: number; total: number | null }>({
    received: 0,
    total: null,
  });
  const [message, setMessage] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !zipBusy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, zipBusy]);

  /** ダウンロード対象（クライアント用チェック時はサーバー専用を除く） */
  const targets = useMemo(
    () => mods.filter(({ pm }) => !(clientOnly && pm.side === "server")),
    [mods, clientOnly]
  );

  const missingSource = useMemo(
    () => targets.filter(({ mod }) => !resolveModSource(mod)),
    [targets]
  );

  const runZip = async () => {
    setZipBusy(true);
    setMessage("");
    setZipProgress({ received: 0, total: null });
    try {
      const res = await downloadPackZip({
        packName: pack.name,
        mcVersion: pack.mcVersion,
        loader: pack.loader,
        clientOnly,
        items: targets.map(({ mod, pm }) => {
          const src = resolveModSource(mod);
          return {
            provider: src?.provider ?? "modrinth",
            id: src?.id ?? mod.modId,
            title: mod.name,
            side: pm.side,
            required: pm.required,
          };
        }),
        onProgress: (received, total) => setZipProgress({ received, total }),
      });
      setMessage(`${res.fileName} を保存しました（${humanSize(res.bytes)}）`);
    } catch (err) {
      const e = err as DownloadError;
      setMessage(e.message || "ZIPの作成に失敗しました");
    } finally {
      setZipBusy(false);
    }
  };

  const runOne = async (mod: ModEntry) => {
    const src = resolveModSource(mod);
    if (!src) {
      setRows((p) => ({ ...p, [mod.id]: "error" }));
      setErrors((p) => ({ ...p, [mod.id]: "配布元のリンクがありません" }));
      return;
    }
    setRows((p) => ({ ...p, [mod.id]: "downloading" }));
    setErrors((p) => {
      const next = { ...p };
      delete next[mod.id];
      return next;
    });
    try {
      const res = await downloadModJar({
        provider: src.provider,
        id: src.id,
        gameVersion: pack.mcVersion || undefined,
        loader: pack.loader,
        onProgress: (received) => {
          setSizes((p) => ({ ...p, [mod.id]: received }));
        },
      });
      setRows((p) => ({ ...p, [mod.id]: "done" }));
      setSizes((p) => ({ ...p, [mod.id]: res.bytes }));
    } catch (err) {
      const e = err as DownloadError;
      setRows((p) => ({ ...p, [mod.id]: "error" }));
      setErrors((p) => ({ ...p, [mod.id]: e.message || "失敗しました" }));
    }
  };

  const runAll = async () => {
    setMessage("");
    /* 1件ずつ順番に（サーバーに優しく、進捗も見える） */
    for (const { mod } of targets) {
      const state = rows[mod.id];
      if (state === "done") continue;
      await runOne(mod);
    }
  };

  const doneCount = Object.values(rows).filter((r) => r === "done").length;
  const zipPct =
    zipProgress.total && zipProgress.total > 0
      ? Math.min(100, Math.round((zipProgress.received / zipProgress.total) * 100))
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="パックをダウンロード"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !zipBusy) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 75,
        background: "rgba(5,7,10,.84)",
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
          width: "min(760px, 100%)",
          maxHeight: "88vh",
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
            alignItems: "center",
            padding: "12px 14px",
            borderBottom: "1px solid var(--mc-line)",
            background: "linear-gradient(180deg, rgba(242,201,76,.09), transparent)",
          }}
        >
          <PixelIcon art="emerald" size={24} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 className="font-pixel" style={{ margin: 0, fontSize: 15 }}>
              {pack.name} をダウンロード
            </h2>
            <p style={{ margin: 0, fontSize: 11, color: "var(--mc-dim)" }}>
              {targets.length} 件のMOD
              {pack.mcVersion ? ` ・ MC ${pack.mcVersion}` : ""}
              {` ・ ${pack.loader}`}
            </p>
          </div>
          <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={onClose} disabled={zipBusy} aria-label="閉じる">
            ✕
          </button>
        </div>

        {/* ZIP 一括 */}
        <div
          style={{
            padding: "12px 14px",
            borderBottom: "1px solid var(--mc-line)",
            display: "grid",
            gap: 8,
            background: "rgba(74,165,232,.05)",
          }}
        >
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button className="mc-btn mc-btn-primary" onClick={runZip} disabled={zipBusy || targets.length === 0}>
              {zipBusy ? "ZIP作成中…" : "⬇ ZIPでまとめて保存"}
            </button>
            <label style={{ display: "flex", gap: 5, alignItems: "center", fontSize: 11.5 }}>
              <input
                type="checkbox"
                checked={clientOnly}
                onChange={(e) => setClientOnly(e.target.checked)}
                disabled={zipBusy}
              />
              クライアント用（サーバー専用MODを除く）
            </label>
          </div>

          <p style={{ margin: 0, fontSize: 11, color: "var(--mc-dim)", lineHeight: 1.6 }}>
            ZIP には mods/（jar）・README.txt・pack.json・導入先ごとの一覧が入ります。
            取得できなかったMODは README に理由付きで載ります。
          </p>

          {zipBusy && (
            <div style={{ display: "grid", gap: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                <span>受信中…</span>
                <span style={{ color: "var(--mc-dim)" }}>
                  {humanSize(zipProgress.received)}
                  {zipProgress.total ? ` / ${humanSize(zipProgress.total)}` : ""}
                  {zipPct !== null ? ` (${zipPct}%)` : ""}
                </span>
              </div>
              <div
                style={{
                  height: 8,
                  background: "rgba(0,0,0,.35)",
                  border: "1px solid var(--mc-line-soft)",
                  borderRadius: 2,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: zipPct !== null ? `${zipPct}%` : "40%",
                    height: "100%",
                    background: "linear-gradient(90deg,#4aa5e8,#6ee86e)",
                    transition: "width .2s linear",
                  }}
                />
              </div>
            </div>
          )}

          {message && (
            <div style={{ fontSize: 11.5, color: message.includes("保存しました") ? "#6ee86e" : "#ffb3b3" }}>
              {message}
            </div>
          )}

          {missingSource.length > 0 && (
            <div style={{ fontSize: 11, color: "#f2c94c" }}>
              ⚠ {missingSource.length} 件は配布元リンクが無いため自動取得できません（READMEに記載されます）
            </div>
          )}
        </div>

        {/* 1件ずつ */}
        <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "10px 14px 6px" }}>
          <span style={{ fontSize: 11.5, fontWeight: 700 }}>1件ずつ保存</span>
          <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>
            {doneCount} / {targets.length}
          </span>
          <div style={{ flex: 1 }} />
          <button className="mc-btn mc-btn-sm" onClick={runAll} disabled={zipBusy}>
            すべて順番に保存
          </button>
        </div>

        <div className="mc-scroll" style={{ overflowY: "auto", padding: "0 10px 12px" }}>
          <div style={{ display: "grid", gap: 4 }}>
            {targets.map(({ mod, pm }) => {
              const state = rows[mod.id] ?? "idle";
              const src = resolveModSource(mod);
              return (
                <div
                  key={mod.id}
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                    padding: "6px 8px",
                    border: "1px solid var(--mc-line-soft)",
                    borderLeft: `3px solid ${SIDE_COLOR[pm.side]}`,
                    borderRadius: 3,
                    background: "rgba(255,255,255,.02)",
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 12.5 }}>{mod.name}</strong>
                      <span className="mc-chip" style={{ fontSize: 8.5, color: SIDE_COLOR[pm.side] }}>
                        {SIDE_LABEL[pm.side]}
                      </span>
                      {!src && (
                        <span className="mc-chip" style={{ fontSize: 8.5, color: "#f2c94c" }}>
                          リンクなし
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>
                      {src ? `${src.provider} / ${src.id}` : mod.modId}
                      {sizes[mod.id] ? ` ・ ${humanSize(sizes[mod.id])}` : ""}
                      {errors[mod.id] ? ` ・ ${errors[mod.id]}` : ""}
                    </div>
                  </div>

                  {state === "done" ? (
                    <span style={{ fontSize: 11, color: "#6ee86e" }}>✓ 保存済</span>
                  ) : (
                    <button
                      className="mc-btn mc-btn-sm"
                      onClick={() => runOne(mod)}
                      disabled={zipBusy || state === "downloading"}
                      style={{
                        fontSize: 10.5,
                        borderColor: hexToRgba(SIDE_COLOR[pm.side], 0.4),
                      }}
                    >
                      {state === "downloading" ? "取得中…" : state === "error" ? "再試行" : "⬇ jar"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* フッター */}
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            padding: "10px 14px",
            borderTop: "1px solid var(--mc-line)",
            background: "rgba(0,0,0,.18)",
          }}
        >
          <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>
            各MODのライセンスに従って利用してください（再配布禁止のMODもあります）
          </span>
          <div style={{ flex: 1 }} />
          <button className="mc-btn" onClick={onClose} disabled={zipBusy}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
