import { CurseforgeV1Client, type File as CfFile, type Mod as CfMod } from "@xmcl/curseforge";
import { ModrinthV2Client } from "@xmcl/modrinth";
import { getBase } from "./http";
import { hasCurseforgeKey } from "./curseforge";
import type { ApiProvider, ApiSearchHit } from "./types";

/**
 * 「このMODは、このローダー・このMCバージョンで本当に動くか」を確かめ、
 * 動くビルド（バージョン/ファイル）と必須依存を返すレイヤ。
 *
 * ランダムパック生成は「入れたらおかしい組み合わせ」を作らないことが最優先なので、
 * 検索結果の見た目（サマリの gameVersions）ではなく、実際のファイル一覧から
 * ローダーとMCバージョンを判定する。
 */

/** 対応表: アプリのローダーID → Modrinth のローダー名 */
const LOADER_NAMES: Record<string, string[]> = {
  forge: ["forge"],
  fabric: ["fabric"],
  neoforge: ["neoforge"],
  quilt: ["quilt"],
  vanilla: [],
};

/** CurseForge の modLoader 数値 → アプリのローダーID */
const CF_LOADER: Record<number, string> = {
  1: "forge",
  2: "forge",
  3: "forge",
  4: "fabric",
  5: "quilt",
  6: "neoforge",
};

/** CurseForge は gameVersions にローダー名を混ぜて返すので、バージョンだけ残す */
const CF_LOADER_TOKEN = new Set([
  "forge",
  "fabric",
  "neoforge",
  "quilt",
  "cauldron",
  "liteloader",
  "rift",
  "modloader",
]);

export type ResolvedVersion = {
  provider: ApiProvider;
  /** プロジェクトID（配布元のもの） */
  projectId: string;
  slug: string;
  title: string;
  /** 実際に入れるビルド */
  versionId: string;
  versionName: string;
  fileName: string | null;
  /** このビルドが対応するローダー（空 = ローダー非依存） */
  loaders: string[];
  gameVersions: string[];
  /** 同時に入れてはいけないMOD（明示的な非互換） */
  incompatible: { provider: ApiProvider; id?: string; slug?: string; name: string }[];
  /** 必須依存（アドオンのベースMOD・ライブラリ） */
  requires: {
    provider: ApiProvider;
    /** 依存先プロジェクトID（分かる場合） */
    id?: string;
    slug?: string;
    name: string;
    /** 依存がさらに要求するもの（ベースMODの依存など） */
    requires?: ResolvedVersion["requires"];
  }[];
};

/* ------------------------------------------------------------------ */
/* クライアント（詳細取得とは別に、軽い検索用に使い回す）               */
/* ------------------------------------------------------------------ */

let mrClient: ModrinthV2Client | null = null;
function modrinth(): ModrinthV2Client {
  if (mrClient) return mrClient;
  const raw = getBase("MODRINTH_API_BASE", "https://api.modrinth.com").replace(/\/v2\/?$/, "");
  mrClient = new ModrinthV2Client({
    baseUrl: raw.replace(/\/+$/, ""),
    headers: {
      "User-Agent":
        process.env.MODRINTH_USER_AGENT ||
        "mod-memo/1.0 (personal Minecraft mod notes; https://github.com/Python121212/mod-)",
    },
  });
  return mrClient;
}

let cfClient: CurseforgeV1Client | null = null;
function curseforge(): CurseforgeV1Client | null {
  const key = process.env.CURSEFORGE_API_KEY?.trim();
  if (!key) return null;
  if (cfClient) return cfClient;
  cfClient = new CurseforgeV1Client(key, {
    baseUrl: getBase("CURSEFORGE_API_BASE", "https://api.curseforge.com"),
    headers: { "User-Agent": "mod-memo/1.0" },
  });
  return cfClient;
}

export function providerReady(p: ApiProvider): boolean {
  return p === "modrinth" || hasCurseforgeKey();
}

/* ------------------------------------------------------------------ */
/* Modrinth                                                            */
/* ------------------------------------------------------------------ */

type MrVersion = Awaited<ReturnType<ModrinthV2Client["getProjectVersions"]>>[number];

function mrLoadersOf(v: MrVersion): string[] {
  return (v.loaders ?? []).map((l) => l.toLowerCase());
}

/**
 * 指定ローダー・MCバージョンに合う「最新の安定版」を選ぶ。
 * 条件に合うものが無ければ null（＝このパックには入れない）。
 */
export function pickModrinthVersion(
  versions: MrVersion[],
  loader: string,
  gameVersion: string | null
): MrVersion | null {
  const wantedLoaders = LOADER_NAMES[loader] ?? [];
  const matches = versions.filter((v) => {
    if (wantedLoaders.length > 0 && !mrLoadersOf(v).some((l) => wantedLoaders.includes(l))) {
      return false;
    }
    if (gameVersion && !(v.game_versions ?? []).includes(gameVersion)) return false;
    return true;
  });
  if (matches.length === 0) return null;
  /* release を優先。同順位なら新しいもの */
  const rank = (t: string) => (t === "release" ? 0 : t === "beta" ? 1 : 2);
  return [...matches].sort((a, b) => {
    const byType = rank(a.version_type) - rank(b.version_type);
    if (byType !== 0) return byType;
    return (b.date_published ?? "").localeCompare(a.date_published ?? "");
  })[0];
}

async function resolveModrinth(
  hit: Pick<ApiSearchHit, "id" | "slug" | "title">,
  loader: string,
  gameVersion: string | null
): Promise<ResolvedVersion | null> {
  try {
    const c = modrinth();
    /* サーバー側でローダー/バージョンを通すと転送量が減る（無指定なら全件） */
    const wantedLoaders = LOADER_NAMES[loader] ?? [];
    const versions = await c.getProjectVersions(
      hit.id,
      {
        ...(wantedLoaders.length ? { loaders: wantedLoaders } : {}),
        ...(gameVersion ? { gameVersions: [gameVersion] } : {}),
      }
    );
    const picked = pickModrinthVersion(versions, loader, gameVersion);
    if (!picked) return null;

    const requiredIds = [
      ...new Set(
        (picked.dependencies ?? [])
          .filter((d) => d.dependency_type === "required" && d.project_id)
          .map((d) => d.project_id)
      ),
    ].slice(0, 8);
    const incompatibleIds = [
      ...new Set(
        (picked.dependencies ?? [])
          .filter((d) => d.dependency_type === "incompatible" && d.project_id)
          .map((d) => d.project_id)
      ),
    ].slice(0, 6);

    const requires: ResolvedVersion["requires"] = [];
    const incompatible: ResolvedVersion["incompatible"] = [];
    const allIds = [...new Set([...requiredIds, ...incompatibleIds])];
    const names = new Map<string, { slug: string; title: string }>();
    if (allIds.length > 0) {
      try {
        const projects = await c.getProjects(allIds);
        projects.forEach((p) => names.set(p.id, { slug: p.slug, title: p.title }));
      } catch {
        /* 名前解決に失敗してもビルド自体は使える */
      }
    }
    for (const id of requiredIds) {
      if (id === hit.id) continue;
      const meta = names.get(id);
      requires.push({
        provider: "modrinth",
        id,
        slug: meta?.slug,
        name: meta?.title ?? `project ${id.slice(0, 6)}…`,
      });
    }
    for (const id of incompatibleIds) {
      if (id === hit.id) continue;
      const meta = names.get(id);
      incompatible.push({
        provider: "modrinth",
        id,
        slug: meta?.slug,
        name: meta?.title ?? `project ${id.slice(0, 6)}…`,
      });
    }

    return {
      provider: "modrinth",
      projectId: hit.id,
      slug: hit.slug,
      title: hit.title,
      versionId: picked.id,
      versionName: picked.version_number,
      fileName: picked.files?.find((f) => f.primary)?.filename ?? picked.files?.[0]?.filename ?? null,
      loaders: [...new Set(mrLoadersOf(picked))],
      gameVersions: picked.game_versions ?? [],
      requires,
      incompatible,
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* CurseForge                                                          */
/* ------------------------------------------------------------------ */

/** CF ファイルの gameVersions から実際のMCバージョンだけを取り出す */
function cfGameVersions(f: CfFile): string[] {
  return (f.gameVersions ?? []).filter((v) => !CF_LOADER_TOKEN.has(v.toLowerCase()));
}

/** CF ファイルの gameVersions からローダー名を取り出す */
function cfLoaderNames(f: CfFile): string[] {
  return [
    ...new Set(
      (f.gameVersions ?? [])
        .filter((v) => CF_LOADER_TOKEN.has(v.toLowerCase()))
        .map((v) => {
          const t = v.toLowerCase();
          return t === "cauldron" || t === "liteloader" || t === "modloader" ? "forge" : t;
        })
    ),
  ];
}

export function pickCurseforgeFile(
  files: CfFile[],
  loader: string,
  gameVersion: string | null
): CfFile | null {
  const matches = files.filter((f) => {
    if (loader !== "vanilla" && loader !== "any") {
      const names = cfLoaderNames(f);
      if (!names.includes(loader)) return false;
    }
    if (gameVersion && !cfGameVersions(f).includes(gameVersion)) return false;
    return true;
  });
  if (matches.length === 0) return null;
  const rank = (t: number) => (t === 1 ? 0 : t === 2 ? 1 : 2);
  return [...matches].sort((a, b) => {
    const byType = rank(a.releaseType) - rank(b.releaseType);
    if (byType !== 0) return byType;
    return (b.fileDate ?? "").localeCompare(a.fileDate ?? "");
  })[0];
}

async function resolveCurseforge(
  hit: Pick<ApiSearchHit, "id" | "slug" | "title">,
  loader: string,
  gameVersion: string | null
): Promise<ResolvedVersion | null> {
  const c = curseforge();
  if (!c) return null;
  try {
    const numericId = /^\d+$/.test(hit.id) ? Number(hit.id) : null;
    if (!numericId) return null;

    /* slug/タイトルが数値だけ（＝依存 ID 経由）のときは、必ず実データに置き換える。
       これをやらないと「CF Base」と「mod 9001」が別物として二重に入る。 */
    let slug = hit.slug;
    let title = hit.title;
    const needsMeta =
      !slug || /^\d+$/.test(slug) || !title || /^mod \d+$/.test(title);
    if (needsMeta) {
      try {
        const meta = await c.getMod(numericId);
        if (meta) {
          slug = meta.slug || slug;
          title = meta.name || title;
        }
      } catch {
        /* 取得できなくても続行（ID のまま） */
      }
    }

    const res = await c.getModFiles({
      modId: numericId,
      pageSize: 50,
      ...(gameVersion ? { gameVersion } : {}),
    });
    const picked = pickCurseforgeFile(res.data ?? [], loader, gameVersion);
    if (!picked) return null;

    const depIds = [
      ...new Set(
        (picked.dependencies ?? [])
          .filter((d) => d.relationType === 3 && d.modId > 0)
          .map((d) => d.modId)
      ),
    ].slice(0, 8);
    const badIds = [
      ...new Set(
        (picked.dependencies ?? [])
          .filter((d) => d.relationType === 4 && d.modId > 0)
          .map((d) => d.modId)
      ),
    ].slice(0, 6);

    const requires: ResolvedVersion["requires"] = [];
    const incompatible: ResolvedVersion["incompatible"] = [];
    const names = new Map<number, { slug: string; name: string }>();
    if (depIds.length + badIds.length > 0) {
      try {
        const mods = await c.getMods([...new Set([...depIds, ...badIds])]);
        mods.forEach((m) => names.set(m.id, { slug: m.slug, name: m.name }));
      } catch {
        /* 名前解決に失敗してもビルド自体は使える */
      }
    }
    for (const id of depIds) {
      if (id === numericId) continue;
      const meta = names.get(id);
      requires.push({
        provider: "curseforge",
        id: String(id),
        slug: meta?.slug,
        name: meta?.name ?? `mod ${id}`,
      });
    }
    for (const id of badIds) {
      if (id === numericId) continue;
      const meta = names.get(id);
      incompatible.push({
        provider: "curseforge",
        id: String(id),
        slug: meta?.slug,
        name: meta?.name ?? `mod ${id}`,
      });
    }

    return {
      provider: "curseforge",
      projectId: String(numericId),
      slug,
      title,
      versionId: String(picked.id),
      versionName: picked.displayName,
      fileName: picked.fileName ?? null,
      loaders: cfLoaderNames(picked),
      gameVersions: cfGameVersions(picked),
      requires,
      incompatible,
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* 共通                                                                */
/* ------------------------------------------------------------------ */

/** 検索ヒット1件を「実際に動くビルド」へ解決する。合うものが無ければ null */
export async function resolveVersion(
  hit: Pick<ApiSearchHit, "provider" | "id" | "slug" | "title">,
  loader: string,
  gameVersion: string | null
): Promise<ResolvedVersion | null> {
  return hit.provider === "curseforge"
    ? resolveCurseforge(hit, loader, gameVersion)
    : resolveModrinth(hit, loader, gameVersion);
}

/** 必須依存1件のビルドも解決する（アドオンのベースMODを同梱するため） */
export async function resolveDependency(
  dep: ResolvedVersion["requires"][number],
  loader: string,
  gameVersion: string | null
): Promise<ResolvedVersion | null> {
  if (dep.provider === "curseforge") {
    const c = curseforge();
    if (!c) return null;
    try {
      const modId = dep.id ? Number(dep.id) : NaN;
      if (!Number.isFinite(modId)) {
        /* id が無いときは slug 検索で解決 */
        if (!dep.slug) return null;
        const found = await c.searchMods({
          gameId: 432,
          classId: 6,
          slug: dep.slug,
          pageSize: 1,
        });
        const first = found.data?.[0];
        if (!first) return null;
        return resolveCurseforge(
          { id: String(first.id), slug: first.slug, title: first.name },
          loader,
          gameVersion
        );
      }
      const mods = await c.getMods([modId]).catch(() => [] as CfMod[]);
      const meta = mods[0];
      return resolveCurseforge(
        {
          id: String(modId),
          slug: meta?.slug ?? dep.slug ?? String(modId),
          title: meta?.name ?? dep.name,
        },
        loader,
        gameVersion
      );
    } catch {
      return null;
    }
  }

  /* Modrinth: project_id があればそれで、無ければ slug 検索 */
  try {
    const projects = dep.id
      ? await modrinth()
          .getProjects([dep.id])
          .catch(() => [])
      : dep.slug
        ? await modrinth().searchProjects({ query: dep.slug, limit: 1 }).then((r) =>
            r.hits.map((h) => ({ id: h.project_id, slug: h.slug, title: h.title }))
          )
        : [];
    const p = projects[0];
    if (!p) return null;
    return resolveModrinth(
      { id: p.id, slug: p.slug, title: p.title },
      loader,
      gameVersion
    );
  } catch {
    return null;
  }
}
