"use client";

import { useEffect, useRef, useState } from "react";
import { fetchTranslation } from "@/lib/api/client";
import { polishJapanese, looksUntranslated } from "@/lib/translate";

/**
 * 一覧に出る短い説明文（英語）をまとめて日本語にするフック。
 *
 * - 画面に出た分だけ・1 リクエスト 1 件ずつ、最大 3 並列で少しずつ訳す
 *   （上流の翻訳サービスを一度に叩かない）
 * - 訳した結果はモジュール内のキャッシュに残すので、画面を開き直しても
 *   すぐ日本語で出る（同じ文章を二度翻訳しない）
 * - 失敗したものは原文のまま（表示は壊さない）。「再試行」で拾い直せる
 */
const cache = new Map<string, string>();
/** 失敗した文章（無限に再試行しない） */
const failed = new Set<string>();
const keyOf = (text: string) => text.trim().slice(0, 400);

/** 手動で翻訳するときに使う（1件） */
export async function translateOne(text: string, signal?: AbortSignal): Promise<string> {
  const key = keyOf(text);
  const hit = cache.get(key);
  if (hit) return hit;
  const res = await fetchTranslation({ text, to: "ja", from: "en", signal });
  const out = polishJapanese(res.text);
  if (!out.trim() || looksUntranslated(text, out)) throw new Error("untranslated");
  cache.set(key, out);
  failed.delete(key);
  return out;
}

export function useAutoTranslateJa(texts: string[], enabled: boolean) {
  const [version, setVersion] = useState(0);
  const runningRef = useRef(false);
  const queueRef = useRef<string[]>([]);
  /** 同時実行の上限（翻訳サービスに優しく） */
  const MAX_PARALLEL = 3;

  useEffect(() => {
    if (!enabled) return;
    if (runningRef.current) return;
    /* まだ訳していない文章だけを並べる */
    const todo = texts.filter((t) => {
      const k = keyOf(t);
      return t.trim() && !cache.has(k) && !failed.has(k) && !queueRef.current.includes(t);
    });
    if (todo.length === 0) return;

    runningRef.current = true;
    queueRef.current = [...queueRef.current, ...todo];
    let active = 0;
    let cancelled = false;
    const ctrl = new AbortController();

    const next = () => {
      if (cancelled) return;
      const text = queueRef.current.shift();
      if (!text) {
        if (active === 0) {
          runningRef.current = false;
          setVersion((v) => v + 1);
        }
        return;
      }
      active++;
      translateOne(text, ctrl.signal)
        .catch(() => {
          failed.add(keyOf(text));
        })
        .finally(() => {
          active--;
          setVersion((v) => v + 1);
          next();
        });
    };
    for (let i = 0; i < MAX_PARALLEL; i++) next();

    return () => {
      cancelled = true;
      ctrl.abort();
      runningRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, texts.join("\u0001")]);

  /* キャッシュを読む（version で再描画を促す） */
  const get = (text: string): string | null => {
    void version;
    return cache.get(keyOf(text)) ?? null;
  };
  return { get, ready: version > 0 };
}
