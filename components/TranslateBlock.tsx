"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { translateLongText } from "@/lib/api/client";
import { PixelIcon } from "./PixelIcon";

type Props = {
  /** 原文（英語の説明文＝平文） */
  text: string;
  ja: boolean;
  /** 折りたたみの初期状態 */
  startOpen?: boolean;
  /** 表示する高さ（拡大表示では大きく） */
  maxHeight?: number;
  /** 「メモに保存に使う」など、原文が主役のときは原文を先に出す */
  sourceFirst?: boolean;
};

/** 翻訳結果のキャッシュ（同じ文章を開き直すたびにAPIを叩かない） */
const cache = new Map<string, string>();
const cacheKey = (text: string, to: string) => `${to}:${text.slice(0, 120)}:${text.length}`;

/**
 * MOD 説明文を「原文 / 日本語訳」で切り替えて読めるブロック。
 * 翻訳は /api/mc/translate（Google→MyMemory フォールバック）。
 * 失敗しても原文は常に読める。
 */
export function TranslateBlock({ text, ja, startOpen = false, maxHeight = 220, sourceFirst = false }: Props) {
  const [open, setOpen] = useState(startOpen);
  const [showTranslated, setShowTranslated] = useState(ja && !sourceFirst);
  const [translated, setTranslated] = useState<string | null>(() =>
    ja ? cache.get(cacheKey(text, "ja")) ?? null : null
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ctrlRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setTranslated(ja ? cache.get(cacheKey(text, "ja")) ?? null : null);
    setError(null);
    setShowTranslated(ja && !sourceFirst);
  }, [text, ja, sourceFirst]);

  const doTranslate = useCallback(async () => {
    if (!ja) return;
    const key = cacheKey(text, "ja");
    const hit = cache.get(key);
    if (hit) {
      setTranslated(hit);
      return;
    }
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    setLoading(true);
    setError(null);
    try {
      const res = await translateLongText({ text, to: "ja", from: "en", signal: ctrl.signal });
      const out = res.truncated
        ? `${res.text}\n\n…（長いため一部のみ翻訳しています。全文は原文で読めます）`
        : res.text;
      if (out.trim()) {
        cache.set(key, out);
        setTranslated(out);
      } else {
        setError("翻訳結果が空でした");
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      setError((err as { message?: string })?.message ?? "翻訳に失敗しました");
    } finally {
      setLoading(false);
    }
  }, [text, ja]);

  /* 「訳」を選んだら自動で翻訳を走らせる */
  useEffect(() => {
    if (!open || !ja || !showTranslated) return;
    if (translated || loading || error) return;
    void doTranslate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ja, showTranslated, translated]);

  useEffect(() => () => ctrlRef.current?.abort(), []);

  /* 訳がまだ無い／失敗したときは原文を出す（空欄にしない） */
  const body = showTranslated && ja ? (translated && translated.trim() ? translated : text) : text;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: open ? 8 : 0 }}>
        <button className="mc-btn mc-btn-ghost mc-btn-sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? <PixelIcon art="book" size={12} /> : <PixelIcon art="book" size={12} />}
          {open ? (ja ? "説明文を閉じる" : "Hide description") : ja ? "説明文を読む" : "Read description"}
        </button>
        {ja && (
          <div className="mc-seg" role="group" aria-label="表示言語">
            <button
              className="mc-seg-btn"
              aria-pressed={!showTranslated}
              onClick={() => setShowTranslated(false)}
              title="原文（英語）"
            >
              {ja ? "原文" : "Source"}
            </button>
            <button
              className="mc-seg-btn"
              aria-pressed={showTranslated}
              onClick={() => {
                setShowTranslated(true);
                setOpen(true);
              }}
              title="日本語訳"
            >
              {ja ? "日本語訳" : "Japanese"}
            </button>
          </div>
        )}
        {ja && showTranslated && loading && (
          <span style={{ fontSize: 11, color: "var(--mc-dim)" }}>{ja ? "翻訳しています…" : "Translating…"}</span>
        )}
        {ja && showTranslated && !loading && translated && (
          <span style={{ fontSize: 10.5, color: "var(--mc-dim)" }}>
            {ja ? "自動翻訳" : "Machine translation"}
          </span>
        )}
        {ja && showTranslated && error && (
          <span style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 11, color: "#ffb3a8" }}>
            {ja ? "翻訳できませんでした（原文を表示中）" : "Translation failed (showing source)"}
            <button
              className="mc-btn mc-btn-sm mc-btn-ghost"
              style={{ fontSize: 10.5, padding: "1px 6px" }}
              onClick={() => {
                setError(null);
                setTranslated(null);
                void doTranslate();
              }}
            >
              {ja ? "再試行" : "Retry"}
            </button>
          </span>
        )}
      </div>

      {open && (
        <pre
          className="mc-scroll mc-inset"
          style={{
            margin: 0,
            padding: 10,
            maxHeight,
            overflow: "auto",
            fontSize: 11.5,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            color: "var(--mc-muted)",
            lineHeight: 1.7,
            fontFamily: "inherit",
            direction: "ltr",
          }}
        >
          {loading && showTranslated && !translated && ja
            ? showSkeleton(text)
            : body}
        </pre>
      )}
    </div>
  );
}

/** 翻訳中は原文をうっすら出して「同じ長さの文章が来る」ことを示す */
function showSkeleton(text: string) {
  return text.slice(0, 600) + (text.length > 600 ? "…" : "");
}
