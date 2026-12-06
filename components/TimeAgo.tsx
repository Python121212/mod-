"use client";

import { useEffect, useState } from "react";
import { formatDate, relativeDate } from "@/lib/utils";

/**
 * SSR とハイドレーションの不一致を避けるため、
 * 初回は絶対日付、マウント後に相対表記へ切り替える。
 */
export function TimeAgo({ iso, prefix = "" }: { iso: string; prefix?: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return <span title={formatDate(iso)}>{mounted ? relativeDate(iso) : formatDate(iso)}</span>;
}
