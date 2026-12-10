"use client";

import { useEffect, useMemo, useState } from "react";
import type { ModEntry, ModPack, PackMod, PackSide } from "@/lib/types";
import { hexToRgba } from "@/lib/utils";
import {
  DownloadError,
  downloadModJar,
  downloadPackZip,
  resolveModSource,
  type PackVariant,
} from "@/lib/download";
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

type RowState = "idle" | "downloading" | "done" | "error";

function humanSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

const VARIANTS: {
  id: PackVariant;
  label: string;
  sub: string;
  color: string;
  picks: (side: PackSide) => boolean;
}[] = [
  {
    id: "all",
    label: "全体",
    sub: "すべてのMOD",
    color: "#9b8bf4",
    picks: () => true,
  },
  {
    id: "client",
    label: "クライアント専用",
    sub: "クライアント＋両方",
    color: SIDE_COLOR.client,
    picks: (side) => side === "client" || side === "both",
  },
  {
    id: "server",
    label: "サーバー専用",
    sub: "サーバー＋両方",
    color: SIDE_COLOR.server,
    picks: (side) => side === "server" || side === "both",
  },
];

/**
 * パックのダウンロード。
 * ZIP の中身は mods/ の jar だけ（READMEなどは入れない）。
 * 全体 / クライアント専用 / サーバー専用 の3種類を作り分けられる。
 */
export function PackDownload({ pack, mods, onClose }: Props) {
  const [variant, setVariant] = useState<PackVariant>("client");
  const [busy, setBusy] = useState<PackVariant | null>(null);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<{ received: number; total: number | null }>({
    received: 0,
    total: null,
  });
  const [message, setMessage] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  /** 各 variant に入る MOD */
  const counts = useMemo(() => {
    const c: Record<PackVariant, number> = { all: 0, client: 0, server: 0 };
    for (const { pm } of mods) {
      for (const v of VARIANTS) if (v.picks(pm.side)) c[v.id] += 1;
    }
    return c;
  }, [mods]);

  const current = VARIANTS.find((v) => v.id === variant)!;
  const targets = useMemo(
    () => mods.filter(({ pm }) => current.picks(pm.side)),
    [mods, current]
  );

  const missingSource = useMemo(
    () => targets.filter(({ mod }) => !resolveModSource(mod)),
    [targets]
  );

  const runZip = async (v: PackVariant) => {
    const conf = VARIANTS.find((x) => x.id === v)!;
    const list = mods.filter(({ pm }) => conf.picks(pm.side));
    if (list.length === 0) return;

    setBusy(v);
    setMessage("");
    setProgress({ received: 0, total: null });
    try {
      const res = await downloadPackZip({
        packName: pack.name,
        mcVersion: pack.mcVersion,
        loader: pack.loader,
        variant: v,
        items: list.map(({ mod, pm }) => {
          const src = resolveModSource(mod);
          return {
            provider: src?.provider ?? mod.pinned?.provider ?? "modrinth",
            id: src?.id ?? mod.modId,
            title: mod.name,
            side: pm.side,
            required: pm.required,
            /* 自動生成パックは「この環境で動く」と確認済みのビルドを固定で入れる */
            version: mod.pinned?.versionId,
            fileName: mod.pinned?.fileName ?? undefined,
          };
        }),
        onProgress: (received, total) => setProgress({ received, total }),
      });
      setMessage(`${res.fileName} を保存しました（${humanSize(res.bytes)}）`);
    } catch (err) {
      const e = err as DownloadError;
      setMessage(e.message || "ZIPの作成に失敗しました");
    } finally {
      setBusy(null);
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
        onProgress: (received) => setSizes((p) => ({ ...p, [mod.id]: received })),
      });
      setRows((p) => ({ ...p, [mod.id]: "done" }));
      setSizes((p) => ({ ...p, [mod.id]: res.bytes }));
    } catch (err) {
      const e = err as DownloadError;
      setRows((p) => ({ ...p, [mod.id]: "error" }));
      setErrors((p) => ({ ...p, [mod.id]: e.message || "失敗しました" }));
    }
  };

  const pct =
    progress.total && progress.total > 0
      ? Math.min(100, Math.round((progress.received / progress.total) * 100))
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="パックをZIPでダウンロード"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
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
          width: "min(780px, 100%)",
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
              {pack.name} をZIPで保存
            </h2>
            <p style={{ margin: 0, fontSize: 11, color: "var(--mc-dim)" }}>
              ZIPの中身は mods フォルダの jar だけ
              {pack.mcVersion ? ` ・ MC ${pack.mcVersion}` : ""}
              {` ・ ${pack.loader}`}
            </p>
          </div>
          <button
            className="mc-btn mc-btn-ghost mc-btn-sm"
            onClick={onClose}
            disabled={!!busy}
            aria-label="閉じる"
          >
            ✕
          </button>
        </div>

        {/* 3種類のZIP */}
        <div style={{ padding: "12px 14px", display: "grid", gap: 8 }}>
          <div className="zip-variants">
            {VARIANTS.map((v) => {
              const n = counts[v.id];
              const disabled = n === 0 || !!busy;
              return (
                <div
                  key={v.id}
                  className="zip-variant"
                  style={{
                    borderColor: hexToRgba(v.color, 0.4),
                    background: hexToRgba(v.color, 0.07),
                  }}
                >
                  <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13, color: v.color }}>{v.label}</strong>
                    <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>{v.sub}</span>
                    <span style={{ fontSize: 10.5, color: "var(--mc-dim)", marginLeft: "auto" }}>
                      {n} 件
                    </span>
                  </div>
                  <button
                    className="mc-btn mc-btn-sm"
                    disabled={disabled}
                    onClick={() => runZip(v.id)}
                    style={{
                      width: "100%",
                      marginTop: 6,
                      borderColor: hexToRgba(v.color, 0.5),
                      color: v.color,
                      fontSize: 11,
                    }}
                  >
                    {busy === v.id ? "作成中…" : `⬇ ${v.label}.zip`}
                  </button>
                </div>
              );
            })}
          </div>

          {busy && (
            <div style={{ display: "grid", gap: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                <span>受信中…</span>
                <span style={{ color: "var(--mc-dim)" }}>
                  {humanSize(progress.received)}
                  {progress.total ? ` / ${humanSize(progress.total)}` : ""}
                  {pct !== null ? ` (${pct}%)` : ""}
                </span>
              </div>
              <div
                style={{
                  height: 8,
                  background: "rgba(0,0,0,.35)",
                  border: "1px solid var(--mc-line-soft)",
                  borderRadius: 0,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: pct !== null ? `${pct}%` : "40%",
                    height: "100%",
                    background: "linear-gradient(90deg,#4aa5e8,#6ee86e)",
                    transition: "width .2s linear",
                  }}
                />
              </div>
            </div>
          )}

          {message && (
            <div
              style={{
                fontSize: 11.5,
                color: message.includes("保存しました") ? "#6ee86e" : "#ffb3b3",
              }}
            >
              {message}
            </div>
          )}
        </div>

        {/* 個別保存 */}
        <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 14px 6px" }}>
          <span style={{ fontSize: 11.5, fontWeight: 700 }}>1件ずつ保存</span>
          <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>
            {Object.values(rows).filter((r) => r === "done").length} / {targets.length}
          </span>
          <div style={{ flex: 1 }} />
          {missingSource.length > 0 && (
            <span style={{ fontSize: 10.5, color: "#f2c94c" }}>
              ！ リンク無し {missingSource.length} 件
            </span>
          )}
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
                    borderRadius: 0,
                    background: "rgba(255,255,255,.02)",
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 12.5 }}>{mod.name}</strong>
                      <span className="mc-chip" style={{ fontSize: 8.5, color: SIDE_COLOR[pm.side] }}>
                        {SIDE_LABEL[pm.side]}
                      </span>
                      {!pm.required && (
                        <span className="mc-chip" style={{ fontSize: 8.5, color: "var(--mc-dim)" }}>
                          任意
                        </span>
                      )}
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
                      disabled={!!busy || state === "downloading"}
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
          <button className="mc-btn" onClick={onClose} disabled={!!busy}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
