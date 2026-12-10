"use client";

import { useCallback, useMemo, useState } from "react";
import { type LoaderId, type ModEntry, type ModPack, type PackSide } from "@/lib/types";
import { fetchModDetail } from "@/lib/api/client";
import { detailToEntry } from "@/lib/api/toEntry";
import { guessPackSide } from "@/lib/autoSide";

/**
 * パックの「互換MODを自動で追加」。
 *
 * 既存の MOD（メモに保存済みのもの）について
 *   1. 配布元の依存情報（必須依存）をたどる
 *   2. 相性が良い・併用される MOD（compatible）を採用する
 * の順に、パックへ入れられる候補を集めて追加する。
 *
 * すでにパックにいる MOD・メモにある MOD は作り直さずに再利用する。
 * 見つからない依存は検索して一番近いものを採用し、それも無ければスキップする。
 */

export type CompatCandidate = {
  /** 取得済みのメモ MOD（既存メモ or 新規作成する entry） */
  entry?: ModEntry;
  /** 検索で見つけた slug（詳細は取り込み時に解決） */
  slug?: string;
  provider: "modrinth" | "curseforge";
  name: string;
  reason: "required" | "compatible";
  /** 由来（どの MOD の依存 / 相性か） */
  from: string;
  side: PackSide;
};

export type CompatPlan = {
  packId: string;
  candidates: CompatCandidate[];
  /** 調査した MOD 数・候補ゼロの理由など */
  scanned: number;
  skipped: { name: string; reason: string }[];
};

type UseProps = {
  pack: ModPack;
  mods: ModEntry[];
  store: {
    upsertMod: (entry: ModEntry) => void;
    addModToPack: (packId: string, memoModId: string, side?: PackSide) => void;
  };
  onNotify?: (msg: string) => void;
};

type FindResult = { entry?: ModEntry; slug?: string; provider: "modrinth" | "curseforge"; name: string };

/** 「Fabric API」のような名前で検索して、いちばん近い MOD を見つける */
async function findByName(name: string, loader: LoaderId | "any"): Promise<FindResult | null> {
  try {
    const qs = new URLSearchParams({
      provider: "both",
      q: name,
      limit: "5",
    });
    if (loader !== "any") qs.set("loader", loader);
    const res = await fetch(`/api/mc/search?${qs.toString()}`);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      hits?: { provider: "modrinth" | "curseforge"; id: string; slug: string; title: string }[];
    };
    const hits = data.hits ?? [];
    if (hits.length === 0) return null;

    /* 名前がほぼ一致するものを優先（"Fabric API" vs "fabric-api"） */
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
    const target = norm(name);
    const best =
      hits.find((h) => norm(h.title) === target || norm(h.slug) === target) ??
      hits.find((h) => norm(h.title).includes(target) || target.includes(norm(h.title))) ??
      hits[0];

    try {
      const d = await fetchModDetail(best.provider, best.id);
      const entry = detailToEntry(d, { summary: d.description.slice(0, 160) });
      return { entry, provider: best.provider, name: d.title };
    } catch {
      return { slug: best.slug, provider: best.provider, name: best.title };
    }
  } catch {
    return null;
  }
}

export function useCompatibleAutoAdd({ pack, mods, store, onNotify }: UseProps) {
  const [plan, setPlan] = useState<CompatPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");

  const inPack = useMemo(() => new Set(pack.mods.map((m) => m.memoModId)), [pack.mods]);
  const byId = useMemo(() => new Map(mods.map((m) => [m.id, m])), [mods]);

  /** メモにある MOD の名前・slug から既存メモを探す（重複作成しない） */
  const findExisting = useCallback(
    (slugOrName: string): ModEntry | undefined => {
      const n = slugOrName.toLowerCase();
      return mods.find(
        (m) => m.modId.toLowerCase() === n || m.name.toLowerCase() === n
      ) ?? mods.find((m) => m.modId.toLowerCase().startsWith(n) || m.name.toLowerCase().includes(n));
    },
    [mods]
  );

  /** 候補を集める（追加はしない。確認してから追加する） */
  const scan = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setProgress("");
    try {
      const packMods = pack.mods
        .map((pm) => byId.get(pm.memoModId))
        .filter((m): m is ModEntry => !!m);

      const seen = new Set<string>();
      const candidates: CompatCandidate[] = [];
      const skipped: { name: string; reason: string }[] = [];

      for (let i = 0; i < packMods.length; i++) {
        const mod = packMods[i];
        const label = mod.name;
        setProgress(`${label} の依存を確認中…（${i + 1}/${packMods.length}）`);

        /* 依存の詳細（depTree）は取り込み時に保存済み。無ければ詳細を取り直す */
        let depTree = mod.depTree ?? [];
        if (depTree.length === 0 && mod.links.length > 0) {
          /* 古いメモ（depTree 導入前）は配布元から依存を取り直す */
          try {
            const url = mod.links.find((l) => /modrinth|curseforge/i.test(l.url))?.url;
            const pid = /modrinth\.com\/mod\/([^/?#]+)/i.exec(url ?? "")?.[1];
            const cid = /curseforge\.com\/minecraft\/mc-mods\/([^/?#]+)/i.exec(url ?? "")?.[1];
            if (pid) {
              const d = await fetchModDetail("modrinth", pid);
              depTree = detailToEntry(d).depTree ?? [];
            } else if (cid) {
              const d = await fetchModDetail("curseforge", cid);
              depTree = detailToEntry(d).depTree ?? [];
            }
          } catch {
            skipped.push({ name: mod.name, reason: "依存情報を取得できませんでした" });
          }
        }

        const wanted = depTree.filter((d) => d.kind === "required" || d.kind === "optional");

        /* 必須依存 → 相性(optional) の順 */
        wanted.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "required" ? -1 : 1));

        for (const dep of wanted) {
          const key = (dep.slug ?? dep.name).toLowerCase();
          if (seen.has(key)) continue;
          if (inPack.has(key)) continue;

          const existing = dep.slug ? findExisting(dep.slug) : findExisting(dep.name);
          if (existing) {
            if (inPack.has(existing.id)) {
              seen.add(key);
              continue;
            }
            const already = candidates.some((c) => c.entry?.id === existing.id);
            if (already) continue;
            seen.add(key);
            candidates.push({
              entry: existing,
              provider: (existing.links.some((l) => /modrinth/i.test(l.url))
                ? "modrinth"
                : "curseforge") as "modrinth" | "curseforge",
              name: existing.name,
              reason: dep.kind === "required" ? "required" : "compatible",
              from: label,
              side: guessPackSide({
                modId: existing.modId,
                title: existing.name,
                summary: existing.summary,
                category: existing.category,
              }).side,
            });
            continue;
          }

          /* メモに無い → 検索で見つけてくる */
          setProgress(`「${dep.name}」を探しています…`);
          const found = await findByName(dep.slug ?? dep.name, pack.loader);
          if (!found) {
            skipped.push({
              name: dep.name,
              reason: `${label} の${dep.kind === "required" ? "必須依存" : "関連MOD"}（見つかりませんでした）`,
            });
            continue;
          }
          if (found.entry && inPack.has(found.entry.id)) {
            seen.add(key);
            continue;
          }
          seen.add(key);
          candidates.push({
            entry: found.entry,
            slug: found.slug,
            provider: found.provider,
            name: found.name,
            reason: dep.kind === "required" ? "required" : "compatible",
            from: label,
            side: guessPackSide({
              modId: found.entry?.modId ?? found.slug ?? found.name,
              title: found.name,
              summary: found.entry?.summary,
              category: found.entry?.category,
            }).side,
          });
        }
      }

      /* 必須 → 相性 の順に並べる */
      candidates.sort((a, b) => (a.reason === b.reason ? 0 : a.reason === "required" ? -1 : 1));
      setPlan({ packId: pack.id, candidates, scanned: packMods.length, skipped });
    } finally {
      setBusy(false);
      setProgress("");
    }
  }, [busy, pack, byId, inPack, findExisting]);

  /** 計画に載っている候補をまとめて追加 */
  const apply = useCallback(
    async (chosen: CompatCandidate[]) => {
      if (busy || chosen.length === 0) return;
      setBusy(true);
      try {
        for (let i = 0; i < chosen.length; i++) {
          const c = chosen[i];
          setProgress(`追加中…（${i + 1}/${chosen.length}）${c.name}`);
          let entry = c.entry;
          if (!entry) {
            /* 検索ヒットだけのものは詳細からメモを作る（失敗したら簡易メモ） */
            try {
              const d = await fetchModDetail(c.provider, c.slug ?? c.name);
              entry = detailToEntry(d, { summary: d.description.slice(0, 160) });
            } catch {
              const now = new Date().toISOString();
              entry = {
                id: `mod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                name: c.name,
                modId: c.slug ?? c.name.toLowerCase().replace(/\s+/g, "-"),
                loader: [pack.loader],
                mcVersions: pack.mcVersion ? [pack.mcVersion] : [],
                category: "library",
                summary: `${c.from} の関連MOD`,
                memo: `[${c.from} の依存] ${c.name}`,
                dependencies: [],
                compatible: [],
                conflicts: [],
                links: [],
                installed: false,
                favorite: false,
                config: "",
                tags: ["互換追加"],
                createdAt: now,
                updatedAt: now,
              };
            }
            c.entry = entry;
          }
          const existing = findExisting(entry.modId);
          const finalId = existing ? existing.id : entry.id;
          if (existing) {
            store.upsertMod({ ...entry, id: existing.id, createdAt: existing.createdAt });
          } else {
            store.upsertMod(entry);
          }
          store.addModToPack(pack.id, finalId, c.side);
        }
        onNotify?.(`${chosen.length} 件の互換MODを追加しました`);
        setPlan(null);
      } finally {
        setBusy(false);
        setProgress("");
      }
    },
    [busy, pack, store, findExisting, onNotify]
  );

  return { scan, apply, plan, busy, progress, clear: () => setPlan(null) };
}
