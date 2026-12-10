"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchModDetail, type ProviderStatus } from "@/lib/api/client";
import type { ApiProvider, ApiVersion } from "@/lib/api/types";
import { formatDownloads } from "@/lib/api/types";
import type { ModEntry } from "@/lib/types";
import { hexToRgba } from "@/lib/utils";
import { DownloadError, downloadModJar, resolveModSource } from "@/lib/download";
import { PixelIcon } from "./PixelIcon";
import { PROVIDER_META } from "./curseforge/ProviderBadge";

type Props = {
  mod: ModEntry | null;
  onClose: () => void;
  onDone?: (message: string) => void;
};

type Phase = "idle" | "loading" | "ready" | "downloading" | "error";

function humanSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

/**
 * MOD の jar をダウンロードするモーダル。
 * 対応バージョン一覧から選び、そのまま保存する。
 */
export function DownloadMod({ mod, onClose, onDone }: Props) {
  /* 自動生成パックは、生成時に確認したビルド（ローダー/対象バージョン）で落とす */
  const pinned = mod?.pinned;
  const src = useMemo(() => (mod ? resolveModSource(mod) : null), [mod]);
  const source = src ? { provider: pinned?.provider ?? src.provider, id: src.id } : null;

  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [versions, setVersions] = useState<ApiVersion[]>([]);
  const [selected, setSelected] = useState<string>(""); // 空 = 自動（最新リリース）
  const [onlyMc, setOnlyMc] = useState<string>("all");
  const [received, setReceived] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);

  /* 開いたらバージョン一覧を取得 */
  useEffect(() => {
    if (!mod || !source) return;
    setPhase("loading");
    setError("");
    setVersions([]);
    setSelected("");
    setOnlyMc("all");
    const ctrl = new AbortController();
    fetchModDetail(source.provider, source.id, ctrl.signal)
      .then((detail) => {
        setVersions(detail.versions);
        setPhase("ready");
      })
      .catch((err) => {
        setError((err as Error).message || "バージョン情報を取得できませんでした");
        /* 詳細が取れなくても「自動で最新」は試せるので ready にする */
        setPhase("ready");
      });
    fetch(`/api/mc/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { status?: ProviderStatus } | null) => setProviderStatus(d?.status ?? null))
      .catch(() => {});
    return () => ctrl.abort();
  }, [mod, source]);

  useEffect(() => {
    if (!mod) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && phase !== "downloading") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mod, onClose, phase]);

  if (!mod) return null;

  const mcChoices = [...new Set(versions.flatMap((v) => v.gameVersions))];

  const filtered = versions.filter((v) => {
    if (onlyMc === "all") return true;
    return v.gameVersions.includes(onlyMc);
  });

  const run = async () => {
    if (!source) return;
    setPhase("downloading");
    setError("");
    setReceived(0);
    setTotal(null);
    try {
      const res = await downloadModJar({
        provider: source.provider,
        id: source.id,
        /* パック生成時に固定したビルドがあれば、それを既定にする（互換の確認済み） */
        version: selected || pinned?.versionId || undefined,
        /* 自動選択のときはメモに登録されたバージョン/ローダーを優先 */
        gameVersion: onlyMc !== "all" ? onlyMc : pinned?.gameVersion || mod.mcVersions[0],
        loader: pinned?.loader || mod.loader[0],
        onProgress: (r, t) => {
          setReceived(r);
          setTotal(t);
        },
      });
      onDone?.(`${res.fileName} を保存しました`);
      onClose();
    } catch (err) {
      const e = err as DownloadError;
      setError(e.message || "ダウンロードに失敗しました");
      setPhase("error");
    }
  };

  const pct = total && total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null;
  const meta = source ? PROVIDER_META[source.provider] : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${mod.name} をダウンロード`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && phase !== "downloading") onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        background: "rgba(4,6,9,.86)",
        backdropFilter: "blur(3px)",
        display: "grid",
        placeItems: "center",
        padding: 14,
      }}
    >
      <div
        className="mc-panel pop-in"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: "min(640px, 100%)",
          maxHeight: "86vh",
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
            background: "linear-gradient(180deg, rgba(110,232,110,.08), transparent)",
          }}
        >
          <PixelIcon art="iron-ingot" size={24} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 className="font-pixel" style={{ margin: 0, fontSize: 15, lineHeight: 1.3 }}>
              jar をダウンロード
            </h2>
            <p style={{ margin: 0, fontSize: 11, color: "var(--mc-dim)" }}>
              {mod.name}
              {meta ? ` ・ ${meta.label} から取得` : " ・ 配布元が不明（URLから推定できません）"}
            </p>
          </div>
          <button
            className="mc-btn mc-btn-ghost mc-btn-sm"
            onClick={onClose}
            disabled={phase === "downloading"}
            aria-label="閉じる"
          >
            ✕
          </button>
        </div>

        {/* 本文 */}
        <div className="mc-scroll" style={{ padding: 14, overflowY: "auto", display: "grid", gap: 12 }}>
          {!source && (
            <div
              className="mc-inset"
              style={{ padding: 10, borderColor: hexToRgba("#f2c94c", 0.4), color: "#f2c94c", fontSize: 12 }}
            >
              この MOD の配布元（Modrinth / CurseForge）がリンクに無いため、自動ダウンロードできません。
              「編集」から公式URLを追加してください。
            </div>
          )}

          {source?.provider === "curseforge" && providerStatus && !providerStatus.curseforge.configured && (
            <div
              className="mc-inset"
              style={{ padding: 10, borderColor: hexToRgba("#e85d5d", 0.4), color: "#e88", fontSize: 12 }}
            >
              CurseForge の API キーが未設定です。CurseForge のMODはダウンロードできません。
            </div>
          )}

          {phase === "loading" && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, color: "var(--mc-dim)" }}>
              <span className="spin" style={{ display: "inline-block" }}>◌</span>
              バージョン一覧を取得中…
            </div>
          )}

          {source && (
            <>
              {/* 対象MCバージョンで絞る */}
              {mcChoices.length > 1 && (
                <label style={{ display: "grid", gap: 4 }}>
                  <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>Minecraft バージョンで絞る</span>
                  <select
                    className="mc-select-inline"
                    value={onlyMc}
                    onChange={(e) => {
                      setOnlyMc(e.target.value);
                      setSelected("");
                    }}
                  >
                    <option value="all">すべて（{versions.length} バージョン）</option>
                    {mcChoices.slice(0, 40).map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* バージョン選択 */}
              <div style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>
                  ダウンロードするファイル（未選択なら最新リリースを自動で選びます）
                </span>
                <div
                  style={{
                    display: "flex",
                    gap: 4,
                    flexWrap: "wrap",
                    maxHeight: 220,
                    overflowY: "auto",
                    padding: 2,
                  }}
                  className="mc-scroll"
                >
                  <button
                    className={`mc-btn mc-btn-sm ${selected === "" ? "mc-btn-primary" : ""}`}
                    onClick={() => setSelected("")}
                  >
                    自動（最新リリース）
                  </button>
                  {filtered.slice(0, 60).map((v) => {
                    const on = selected === v.id;
                    return (
                      <button
                        key={v.id}
                        className={`mc-btn mc-btn-sm ${on ? "mc-btn-primary" : ""}`}
                        title={`${v.name} / ${v.gameVersions.slice(0, 3).join(", ")}`}
                        onClick={() => setSelected(v.id)}
                        style={{ fontSize: 10.5 }}
                      >
                        {v.versionNumber.slice(0, 22)}
                        <span style={{ opacity: 0.65, marginLeft: 4 }}>
                          {v.channel === "release" ? "R" : v.channel === "beta" ? "β" : "α"}
                        </span>
                      </button>
                    );
                  })}
                  {filtered.length === 0 && versions.length > 0 && (
                    <span style={{ fontSize: 11.5, color: "var(--mc-dim)" }}>
                      このバージョン向けのファイルはありません。
                    </span>
                  )}
                </div>
              </div>

              {selected && (() => {
                const v = versions.find((x) => x.id === selected);
                if (!v) return null;
                return (
                  <div
                    className="mc-inset"
                    style={{ padding: 10, display: "grid", gap: 3, fontSize: 11.5 }}
                  >
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ color: "var(--mc-dim)" }}>ファイル:</span>
                      <code style={{ fontSize: 11 }}>{v.fileName ?? "—"}</code>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ color: "var(--mc-dim)" }}>対応:</span>
                      <span>
                        {v.gameVersions.slice(0, 4).join(", ")}
                        {v.gameVersions.length > 4 ? ` 他${v.gameVersions.length - 4}` : ""}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ color: "var(--mc-dim)" }}>DL数:</span>
                      <span>{formatDownloads(v.downloads)}</span>
                      <span style={{ color: "var(--mc-dim)" }}>公開:</span>
                      <span>{v.published.slice(0, 10)}</span>
                    </div>
                  </div>
                );
              })()}
            </>
          )}

          {error && (
            <div
              className="mc-inset"
              style={{ padding: 10, borderColor: hexToRgba("#e85d5d", 0.45), color: "#ffb3b3", fontSize: 12 }}
            >
              {error}
            </div>
          )}

          {phase === "downloading" && (
            <div style={{ display: "grid", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
                <span>ダウンロード中…</span>
                <span style={{ color: "var(--mc-dim)" }}>
                  {humanSize(received)}
                  {total ? ` / ${humanSize(total)}` : ""}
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
                    width: pct !== null ? `${pct}%` : "35%",
                    height: "100%",
                    background: "linear-gradient(90deg,#6ee86e,#4aa5e8)",
                    transition: "width .15s linear",
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* フッター */}
        <div
          style={{
            display: "flex",
            gap: 8,
            padding: "10px 14px",
            borderTop: "1px solid var(--mc-line)",
            background: "rgba(0,0,0,.18)",
          }}
        >
          <span style={{ fontSize: 10.5, color: "var(--mc-dim)", alignSelf: "center" }}>
            ライセンスは各MOD作者の規定に従ってください
          </span>
          <div style={{ flex: 1 }} />
          <button className="mc-btn" onClick={onClose} disabled={phase === "downloading"}>
            閉じる
          </button>
          <button
            className="mc-btn mc-btn-primary"
            onClick={run}
            disabled={!source || phase === "downloading"}
          >
            {phase === "downloading" ? "取得中…" : "⬇ jarを保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
