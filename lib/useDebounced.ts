"use client";

import { useEffect, useState } from "react";

/** 入力が止まってから value を反映する（API 呼び出しの間引き用） */
export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}
