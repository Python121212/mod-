"use client";

import { useEffect, useState } from "react";
import { PixelIcon } from "./PixelIcon";

type Props = {
  /** 画像URL（CurseForge の screenshots / Modrinth の gallery。GIF も含む） */
  images: string[];
  /** 表示名（alt 用） */
  title: string;
  ja: boolean;
  /** 最初に表示する枚数（「もっと見る」で増やす） */
  initial?: number;
};

/**
 * MOD のスクリーンショット / GIF を並べる。
 * <img> なので GIF はそのままアニメーションする（変換しない）。
 * クリックで拡大（ライトボックス）。←→ キーで移動、Esc で閉じる。
 */
export function ModGallery({ images, title, ja, initial = 4 }: Props) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [limit, setLimit] = useState(initial);
  const list = images.filter(Boolean);

  useEffect(() => {
    if (openIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenIndex(null);
      if (e.key === "ArrowRight") setOpenIndex((i) => (i === null ? i : (i + 1) % list.length));
      if (e.key === "ArrowLeft")
        setOpenIndex((i) => (i === null ? i : (i - 1 + list.length) % list.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openIndex, list.length]);

  if (list.length === 0) return null;
  const shown = list.slice(0, limit);
  const current = openIndex === null ? null : list[openIndex];

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
        <PixelIcon art="cobblestone" size={14} />
        <h4
          style={{
            margin: 0,
            fontSize: 12,
            fontWeight: 700,
            color: "var(--mc-dim)",
            letterSpacing: "0.08em",
          }}
        >
          {ja ? "画像・GIF" : "Screenshots & GIFs"}
        </h4>
        <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>{list.length}</span>
      </div>
      <div className="mod-gallery">
        {shown.map((src, i) => (
          <button
            key={`${src}-${i}`}
            className="mod-gallery-item"
            onClick={() => setOpenIndex(i)}
            title={ja ? "クリックで拡大" : "Click to enlarge"}
            aria-label={`${title} ${i + 1}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={`${title} ${i + 1}`}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
            />
          </button>
        ))}
        {list.length > shown.length && (
          <button className="mc-btn mc-btn-sm mod-gallery-more" onClick={() => setLimit(list.length)}>
            +{list.length - shown.length} {ja ? "もっと見る" : "more"}
          </button>
        )}
      </div>

      {current && (
        <div
          className="mod-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={ja ? "画像を拡大表示" : "Image preview"}
          onClick={() => setOpenIndex(null)}
        >
          <div className="mod-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={current} src={current} alt={title} referrerPolicy="no-referrer" />
            <div className="mod-lightbox-bar">
              <button
                className="mc-btn mc-btn-sm"
                onClick={() => setOpenIndex((i) => (i === null ? i : (i - 1 + list.length) % list.length))}
                aria-label={ja ? "前の画像" : "Previous"}
              >
                ←
              </button>
              <span style={{ fontSize: 11.5, color: "var(--mc-muted)" }}>
                {(openIndex ?? 0) + 1} / {list.length}
                {/\.gif($|\?)/i.test(current) ? (ja ? " ・GIF" : " · GIF") : ""}
              </span>
              <button
                className="mc-btn mc-btn-sm"
                onClick={() => setOpenIndex((i) => (i === null ? i : (i + 1) % list.length))}
                aria-label={ja ? "次の画像" : "Next"}
              >
                →
              </button>
              <a
                className="mc-btn mc-btn-sm"
                href={current}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "var(--mc-blue)" }}
              >
                {ja ? "別タブで開く" : "Open in new tab"}
              </a>
              <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={() => setOpenIndex(null)} aria-label={ja ? "閉じる" : "Close"}>
                ✕
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
