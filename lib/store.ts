"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SAMPLE_DATA, SAMPLE_MOD_IDS } from "./seed";
import { isValidCustomTheme, type CustomTheme } from "./random";
import type { MemoData, ModEntry, ModPack, PackMod, PackSide } from "./types";

const STORAGE_KEY = "mc-mod-memo:v1";
/** 旧バージョンが自動で入れたサンプルを除去したことを記録するキー */
const MIGRATION_KEY = "mc-mod-memo:v1:no-seed";

const EMPTY: MemoData = { version: 2, mods: [], packs: [], themes: [] };

function cloneSample(): MemoData {
  return JSON.parse(JSON.stringify(SAMPLE_DATA)) as MemoData;
}

/** パック1件を安全な形に整える */
function normalizePack(raw: unknown): ModPack | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Partial<ModPack>;
  if (typeof p.id !== "string" || typeof p.name !== "string") return null;
  const mods: PackMod[] = Array.isArray(p.mods)
    ? p.mods
        .filter((m): m is PackMod => !!m && typeof (m as PackMod).memoModId === "string")
        .map((m) => ({
          memoModId: m.memoModId,
          side: (["client", "both", "server"] as PackSide[]).includes(m.side) ? m.side : "both",
          required: m.required !== false,
          note: typeof m.note === "string" ? m.note : undefined,
        }))
    : [];
  return {
    id: p.id,
    name: p.name,
    description: typeof p.description === "string" ? p.description : "",
    mcVersion: typeof p.mcVersion === "string" ? p.mcVersion : "",
    loader: (p.loader ?? "fabric") as ModPack["loader"],
    mods,
    theme: typeof p.theme === "string" ? p.theme : undefined,
    themeName: typeof p.themeName === "string" ? p.themeName : undefined,
    pinned: p.pinned === true,
    createdAt: typeof p.createdAt === "string" ? p.createdAt : new Date().toISOString(),
    updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : new Date().toISOString(),
  };
}

function normalize(raw: unknown): MemoData {
  if (!raw || typeof raw !== "object") return { ...EMPTY };
  const data = raw as Partial<MemoData>;
  if (!Array.isArray(data.mods)) return { ...EMPTY };
  return {
    version: 2,
    mods: data.mods.filter(
      (m): m is ModEntry => !!m && typeof (m as ModEntry).id === "string"
    ),
    /* v1 のデータには packs が無い → 空配列で移行 */
    packs: Array.isArray(data.packs)
      ? (data.packs.map(normalizePack).filter(Boolean) as ModPack[])
      : [],
    /* マイテーマ（壊れているものは捨てる） */
    themes: Array.isArray(data.themes)
      ? (data.themes.filter(isValidCustomTheme) as CustomTheme[])
      : [],
  };
}

/**
 * 旧バージョンは初回表示でサンプル10件を自動保存していた。
 * サンプルだけが入っている端末は空に戻す（ユーザーが自分で追加した
 * MOD が1件でもあれば、データは一切消さない）。
 */
function migrateAutoSeed(mods: ModEntry[]): ModEntry[] {
  try {
    if (window.localStorage.getItem(MIGRATION_KEY)) return mods;
    window.localStorage.setItem(MIGRATION_KEY, "1");
  } catch {
    return mods;
  }
  if (mods.length === 0) return mods;
  const sampleOnly = mods.every((m) => SAMPLE_MOD_IDS.includes(m.id));
  return sampleOnly ? [] : mods;
}

export type UseMemoStore = ReturnType<typeof useMemoStore>;

export function useMemoStore() {
  const [data, setData] = useState<MemoData>(() => ({ ...EMPTY }));
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saved" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* 初回読み込み（ブラウザのみ） */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = normalize(JSON.parse(raw));
        setData({ ...parsed, mods: migrateAutoSeed(parsed.mods) });
      }
    } catch {
      /* 壊れている場合は空のまま（サンプルは自動で入れない） */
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
    setData((prev) => ({
      ...prev,
      mods: prev.mods.filter((m) => m.id !== id),
      /* 削除したMODはパックからも取り除く */
      packs: prev.packs.map((p) =>
        p.mods.some((pm) => pm.memoModId === id)
          ? { ...p, mods: p.mods.filter((pm) => pm.memoModId !== id), updatedAt: new Date().toISOString() }
          : p
      ),
    }));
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

  /** サンプルを明示的に読み込む（初期表示では使わない） */
  const loadSample = useCallback(() => {
    setData(cloneSample());
  }, []);

  const clearAll = useCallback(() => {
    /* マイテーマは「ユーザーの設定」なので、MOD/パックを全消ししても残す */
    setData((prev) => ({ version: 2, mods: [], packs: [], themes: prev.themes ?? [] }));
  }, []);

  const importJson = useCallback((text: string) => {
    const parsed = normalize(JSON.parse(text));
    setData(parsed);
    return parsed.mods.length;
  }, []);

  const exportJson = useCallback(() => JSON.stringify(data, null, 2), [data]);

  /** 共有リンクから取り込む（既存データは残したまま追加する） */
  const importMerge = useCallback(
    (incoming: { mods: ModEntry[]; packs: ModPack[] }) => {
      setData((prev) => {
        const modIds = new Set(prev.mods.map((m) => m.id));
        const packIds = new Set(prev.packs.map((p) => p.id));
        return {
          ...prev,
          mods: [...incoming.mods.filter((m) => !modIds.has(m.id)), ...prev.mods],
          packs: [...incoming.packs.filter((p) => !packIds.has(p.id)), ...prev.packs],
        };
      });
    },
    []
  );

  /* ---------------- パック操作 ---------------- */

  const upsertPack = useCallback((pack: ModPack) => {
    setData((prev) => {
      const nowIso = new Date().toISOString();
      const exists = prev.packs.some((p) => p.id === pack.id);
      const next: ModPack = { ...pack, updatedAt: nowIso };
      return {
        ...prev,
        packs: exists
          ? prev.packs.map((p) => (p.id === pack.id ? next : p))
          : [{ ...next, createdAt: next.createdAt || nowIso }, ...prev.packs],
      };
    });
  }, []);

  const removePack = useCallback((id: string) => {
    setData((prev) => ({ ...prev, packs: prev.packs.filter((p) => p.id !== id) }));
  }, []);

  const addModToPack = useCallback((packId: string, memoModId: string, side: PackSide = "both") => {
    setData((prev) => ({
      ...prev,
      packs: prev.packs.map((p) => {
        if (p.id !== packId) return p;
        if (p.mods.some((m) => m.memoModId === memoModId)) return p;
        return {
          ...p,
          mods: [...p.mods, { memoModId, side, required: true }],
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
  }, []);

  const setPackModSide = useCallback((packId: string, memoModId: string, side: PackSide) => {
    setData((prev) => ({
      ...prev,
      packs: prev.packs.map((p) =>
        p.id !== packId
          ? p
          : {
              ...p,
              mods: p.mods.map((m) => (m.memoModId === memoModId ? { ...m, side } : m)),
              updatedAt: new Date().toISOString(),
            }
      ),
    }));
  }, []);

  const setPackModRequired = useCallback(
    (packId: string, memoModId: string, required: boolean) => {
      setData((prev) => ({
        ...prev,
        packs: prev.packs.map((p) =>
          p.id !== packId
            ? p
            : {
                ...p,
                mods: p.mods.map((m) => (m.memoModId === memoModId ? { ...m, required } : m)),
                updatedAt: new Date().toISOString(),
              }
        ),
      }));
    },
    []
  );

  const removeModFromPack = useCallback((packId: string, memoModId: string) => {
    setData((prev) => ({
      ...prev,
      packs: prev.packs.map((p) =>
        p.id !== packId
          ? p
          : {
              ...p,
              mods: p.mods.filter((m) => m.memoModId !== memoModId),
              updatedAt: new Date().toISOString(),
            }
      ),
    }));
  }, []);

  /* ---------------- マイテーマ操作 ---------------- */

  const addTheme = useCallback((theme: CustomTheme) => {
    setData((prev) => ({
      ...prev,
      themes: [...(prev.themes ?? []).filter((t) => t.id !== theme.id), theme],
    }));
  }, []);

  const removeTheme = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      themes: (prev.themes ?? []).filter((t) => t.id !== id),
    }));
  }, []);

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
    loadSample,
    clearAll,
    upsertPack,
    removePack,
    addModToPack,
    removeModFromPack,
    setPackModSide,
    setPackModRequired,
    importJson,
    exportJson,
    importMerge,
    addTheme,
    removeTheme,
  };
}
