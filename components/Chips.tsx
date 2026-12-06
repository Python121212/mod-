"use client";

import { CATEGORY_ICONS } from "@/lib/pixelarts";
import { categoryMeta, loaderMeta, type LoaderId, type ModCategory } from "@/lib/types";
import { useLocale } from "@/lib/i18n";
import { hexToRgba } from "@/lib/utils";
import { PixelIcon } from "./PixelIcon";

export function CategoryChip({ id, count }: { id: ModCategory; count?: number }) {
  const meta = categoryMeta(id);
  // 言語の変更に追随（カテゴリチップも英語化する）
  const locale = useLocale();
  const label = locale === "en" ? meta.labelEn ?? meta.label : meta.label;
  return (
    <span
      className="mc-chip"
      style={{
        color: meta.color,
        background: hexToRgba(meta.color, 0.14),
        borderColor: hexToRgba(meta.color, 0.32),
      }}
    >
      <PixelIcon art={CATEGORY_ICONS[id] ?? "cobblestone"} size={12} />
      {label}
      {typeof count === "number" && <span style={{ opacity: 0.65 }}>{count}</span>}
    </span>
  );
}

export function LoaderChip({ id, small }: { id: LoaderId; small?: boolean }) {
  const meta = loaderMeta(id);
  return (
    <span
      className="mc-loader"
      style={{
        color: meta.color,
        fontSize: small ? 10 : 11,
        padding: small ? "0 4px" : "0 5px",
      }}
      title={`${meta.label} 対応`}
    >
      {meta.label}
    </span>
  );
}

export function VersionChip({ version }: { version: string }) {
  return (
    <span
      className="mc-chip"
      style={{
        color: "#b9c2d0",
        background: "rgba(255,255,255,0.05)",
        borderColor: "rgba(255,255,255,0.1)",
        fontFamily: "var(--font-pixel)",
      }}
    >
      {version}
    </span>
  );
}

export function TagChip({ tag }: { tag: string }) {
  return (
    <span
      className="mc-chip"
      style={{
        color: "#9aa3b2",
        background: "rgba(255,255,255,0.04)",
        borderColor: "rgba(255,255,255,0.08)",
      }}
    >
      #{tag}
    </span>
  );
}
