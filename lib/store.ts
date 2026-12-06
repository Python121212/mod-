"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SEED_DATA } from "./seed";
import type { MemoData, ModEntry } from "./types";

const STORAGE_KEY = "mc-mod-memo:v1";

function cloneSeed(): MemoData {
  return JSON.parse(JSON.stringify(SEED_DATA)) as MemoData;
}

function normalize(raw: unknown): MemoData {
  if (!raw || typeof raw !== "object") return cloneSeed();
  const data = raw as Partial<MemoData>;
  if (!Array.isArray(data.mods)) return cloneSeed();
  return {
    version: 1,
    mods: data.mods.filter(
      (m): m is ModEntry => !!m && typeof (m as ModEntry).id === "string"
    ),
  };
}

export type UseMemoStore = ReturnType<typeof useMemoStore>;

export function useMemoStore() {
  const [data, setData] = useState<MemoData>(() => cloneSeed());
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saved" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* 初回読み込み（ブラウザのみ） */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setData(normalize(JSON.parse(raw)));
    } catch {
      /* 壊れている場合はシードを使う */
    }
    setLoaded(true);
  }, []);

  /* 変更を保存 */
  useEffect(() => {
    if (!loaded) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        setSaveState("saved");
        if (stateTimer.current) clearTimeout(stateTimer.current);
        stateTimer.current = setTimeout(() => setSaveState("idle"), 1600);
      } catch {
        setSaveState("error");
      }
    }, 350);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [data, loaded]);

  const upsertMod = useCallback((entry: ModEntry) => {
    setData((prev) => {
      const exists = prev.mods.some((m) => m.id === entry.id);
      const nowIso = new Date().toISOString();
      const next: ModEntry = { ...entry, updatedAt: nowIso };
      return {
        ...prev,
        mods: exists
          ? prev.mods.map((m) => (m.id === entry.id ? next : m))
          : [{ ...next, createdAt: next.createdAt || nowIso }, ...prev.mods],
      };
    });
  }, []);

  const removeMod = useCallback((id: string) => {
    setData((prev) => ({ ...prev, mods: prev.mods.filter((m) => m.id !== id) }));
  }, []);

  const toggleInstalled = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      mods: prev.mods.map((m) =>
        m.id === id
          ? { ...m, installed: !m.installed, updatedAt: new Date().toISOString() }
          : m
      ),
    }));
  }, []);

  const toggleFavorite = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      mods: prev.mods.map((m) =>
        m.id === id
          ? { ...m, favorite: !m.favorite, updatedAt: new Date().toISOString() }
          : m
      ),
    }));
  }, []);

  const resetAll = useCallback(() => {
    setData(cloneSeed());
  }, []);

  const clearAll = useCallback(() => {
    setData({ version: 1, mods: [] });
  }, []);

  const importJson = useCallback((text: string) => {
    const parsed = normalize(JSON.parse(text));
    setData(parsed);
    return parsed.mods.length;
  }, []);

  const exportJson = useCallback(() => JSON.stringify(data, null, 2), [data]);

  const stats = useMemo(() => {
    const total = data.mods.length;
    const installed = data.mods.filter((m) => m.installed).length;
    const favorites = data.mods.filter((m) => m.favorite).length;
    const byCategory: Record<string, number> = {};
    for (const m of data.mods) byCategory[m.category] = (byCategory[m.category] ?? 0) + 1;
    return { total, installed, favorites, byCategory };
  }, [data.mods]);

  return {
    data,
    loaded,
    saveState,
    stats,
    upsertMod,
    removeMod,
    toggleInstalled,
    toggleFavorite,
    resetAll,
    clearAll,
    importJson,
    exportJson,
  };
}
