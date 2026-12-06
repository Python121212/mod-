import { CurseforgeApiError, CurseforgeV1Client, type File as CfFile } from "@xmcl/curseforge";
import { ModerinthApiError, ModrinthV2Client } from "@xmcl/modrinth";
import { ApiError } from "./http";
import { hasCurseforgeKey } from "./curseforge";
import type { ApiProvider } from "./types";

/**
 * MOD の「実際に落とせる jar」を解決するレイヤ。
 *
 * - Modrinth: バージョンAPIが返す直接URLを使う（CDN 直リンク）
 * - CurseForge: 公式APIの downloadUrl が null のことが多いので、
 *   forgecdn の慣例URL（files/1234/567890/file.jar）を組み立てて試す
 *
 * どちらの場合も、URL をクライアントへ渡さず **サーバー側で中継**する。
 * こうすると (1) ブラウザの CORS 制約を受けない (2) CF の直リンク制限を回避できる。
 */

/** CF は gameVersions にローダー名を混ぜて返すので、ここでは弾く */
const CF_LOADER_TOKENS = new Set([
  "forge",
  "fabric",
  "neoforge",
  "quilt",
  "cauldron",
  "liteloader",
  "rift",
  "modloader",
]);

export type ResolvedFile = {
  provider: ApiProvider;
  /** MOD名（ファイル名に使う） */
  title: string;
  fileName: string;
  /** サーバーが取得する URL */
  url: string;
  /** 分かっていれば Content-Length（進捗表示用） */
  size: number | null;
  /** 実測 or 推定したハッシュ（表示用・検証用） */
  sha1?: string | null;
};

/* ------------------------------------------------------------------ */
/* ファイル名の安全化                                                   */
/* ------------------------------------------------------------------ */

export function safeFileName(name: string, fallback = "mod.jar"): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\.\.+/g, ".")
    .trim();
  return cleaned || fallback;
}

function ensureJar(name: string, title: string): string {
  const safe = safeFileName(name, `${safeFileName(title, "mod")}.jar`);
  return /\.jar$/i.test(safe) ? safe : `${safe}.jar`;
}

/* ------------------------------------------------------------------ */
/* Modrinth                                                            */
/* ------------------------------------------------------------------ */

function modrinthClient(): ModrinthV2Client {
  const base = (process.env.MODRINTH_API_BASE || "https://api.modrinth.com")
    .replace(/\/v2\/?$/, "")
    .replace(/\/+$/, "");
  return new ModrinthV2Client({
    baseUrl: base,
    headers: {
      "User-Agent":
        process.env.MODRINTH_USER_AGENT ||
        "mod-memo/1.0 (personal Minecraft mod notes; https://github.com/Python121212/mod-)",
    },
  });
}

/**
 * Modrinth から 1 ファイルを解決する。
 * versionId を渡すとそのバージョン、無ければ条件に合う最新リリースを選ぶ。
 */
export async function resolveModrinthFile(opts: {
  /** slug または project ID */
  id: string;
  versionId?: string;
  gameVersion?: string;
  loader?: string;
}): Promise<ResolvedFile> {
  const c = modrinthClient();

  try {
    if (opts.versionId) {
      const v = await c.getProjectVersion(opts.versionId);
      const file = v.files.find((f) => f.primary) ?? v.files[0];
      if (!file) throw new ApiError("このバージョンにはファイルがありません。", 404, "modrinth", "not_found");
      return {
        provider: "modrinth",
        title: v.name || opts.id,
        fileName: ensureJar(file.filename, v.name || opts.id),
        url: file.url,
        size: typeof file.size === "number" ? file.size : null,
        sha1: file.hashes?.sha1 ?? null,
      };
    }

    const project = await c.getProject(encodeURIComponent(opts.id));
    const versions = await c.getProjectVersions(encodeURIComponent(opts.id));
    if (versions.length === 0) {
      throw new ApiError("この MOD にはダウンロード可能なファイルがありません。", 404, "modrinth", "not_found");
    }

    /* 条件に合う最新（featured / release を優先） */
    const wantedLoader = opts.loader && opts.loader !== "any" ? opts.loader : null;
    const wantedMv = opts.gameVersion && opts.gameVersion !== "any" ? opts.gameVersion : null;
    const scored = versions
      .filter(
        (v) =>
          (!wantedLoader || v.loaders.includes(wantedLoader)) &&
          (!wantedMv || v.game_versions.includes(wantedMv))
      )
      .sort((a, b) => {
        const rank = (t: string) => (t === "release" ? 0 : t === "beta" ? 1 : 2);
        const dr = rank(a.version_type) - rank(b.version_type);
        if (dr !== 0) return dr;
        return new Date(b.date_published).getTime() - new Date(a.date_published).getTime();
      });
    const chosen = scored[0] ?? versions[0];
    const file = chosen.files.find((f) => f.primary) ?? chosen.files[0];
    if (!file) {
      throw new ApiError("この MOD にはダウンロード可能なファイルがありません。", 404, "modrinth", "not_found");
    }
    return {
      provider: "modrinth",
      title: project.title,
      fileName: ensureJar(file.filename, project.title),
      url: file.url,
      size: typeof file.size === "number" ? file.size : null,
      sha1: file.hashes?.sha1 ?? null,
    };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof ModerinthApiError) {
      throw new ApiError(
        err.status === 404
          ? "Modrinth で該当するMOD／バージョンが見つかりませんでした。"
          : `Modrinth API エラー (HTTP ${err.status})`,
        err.status === 404 ? 404 : 502,
        "modrinth",
        err.status === 404 ? "not_found" : "upstream_error"
      );
    }
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/* CurseForge                                                          */
/* ------------------------------------------------------------------ */

let cfClient: CurseforgeV1Client | null = null;

function curseforgeClient(): CurseforgeV1Client {
  if (cfClient) return cfClient;
  const key = process.env.CURSEFORGE_API_KEY?.trim();
  if (!key) {
    throw new ApiError(
      "CurseForge APIキーが未設定です。CurseForge のMODはダウンロードできません（Modrinth は可能）。",
      503,
      "curseforge",
      "missing_api_key"
    );
  }
  cfClient = new CurseforgeV1Client(key, {
    baseUrl: process.env.CURSEFORGE_API_BASE || "https://api.curseforge.com",
    headers: { "User-Agent": "mod-memo/1.0" },
  });
  return cfClient;
}

/**
 * forgecdn の慣例URL（ファイルIDの先頭4桁 / 残り）。
 * CURSEFORGE_CDN_BASE を設定するとテスト用に差し替えられる。
 */
function forgeCdnUrls(fileId: number, fileName: string): string[] {
  const id = String(fileId);
  const dir = `${id.slice(0, 4)}/${id.slice(4)}`;
  const custom = process.env.CURSEFORGE_CDN_BASE?.trim().replace(/\/+$/, "");
  const bases = custom
    ? [custom]
    : ["https://edge.forgecdn.net", "https://mediafiles.forgecdn.net"];
  return bases.map((b) => `${b}/files/${dir}/${encodeURIComponent(fileName)}`);
}

function cfFileLength(f: CfFile): number | null {
  return typeof f.fileLength === "number" && f.fileLength > 0 ? f.fileLength : null;
}

export async function resolveCurseforgeFile(opts: {
  /** 数値ID か slug */
  id: string;
  fileId?: string | number;
  gameVersion?: string;
  loader?: string;
}): Promise<ResolvedFile> {
  if (!hasCurseforgeKey()) {
    curseforgeClient(); // 例外を投げる
  }
  const c = curseforgeClient();

  try {
    let modId: number;
    let slug: string | null = null;
    let title: string;
    if (/^\d+$/.test(opts.id)) {
      const mod = await c.getMod(Number(opts.id));
      modId = mod.id;
      slug = mod.slug;
      title = mod.name;
    } else {
      const res = await c.searchMods({
        gameId: 432,
        classId: 6,
        slug: opts.id,
        pageSize: 1,
      });
      const found = res.data?.[0];
      if (!found) {
        throw new ApiError(
          `CurseForge で "${opts.id}" が見つかりませんでした。`,
          404,
          "curseforge",
          "not_found"
        );
      }
      modId = found.id;
      slug = found.slug;
      title = found.name;
    }

    let file: CfFile | null = null;
    if (opts.fileId) {
      file = await c.getModFile(modId, Number(opts.fileId));
    } else {
      const res = await c.getModFiles({
        modId,
        pageSize: 50,
        gameVersion: opts.gameVersion && opts.gameVersion !== "any" ? opts.gameVersion : undefined,
      });
      const files = res.data ?? [];
      const wantedLoader = opts.loader && opts.loader !== "any" ? opts.loader : null;
      const candidates = files.filter((f) => {
        if (!wantedLoader) return true;
        const tokens = (f.gameVersions ?? []).map((t) => t.toLowerCase());
        return tokens.includes(wantedLoader);
      });
      const pool = candidates.length ? candidates : files;
      /* リリース版を優先し、次に新しいもの */
      pool.sort((a, b) => {
        const r = (a.releaseType ?? 0) - (b.releaseType ?? 0);
        if (r !== 0) return r;
        return new Date(b.fileDate).getTime() - new Date(a.fileDate).getTime();
      });
      file = pool[0] ?? null;
    }

    if (!file) {
      throw new ApiError(
        "この MOD には条件に合うファイルがありません。",
        404,
        "curseforge",
        "not_found"
      );
    }

    /* 公式 downloadUrl が無い場合は forgecdn 慣例URLにフォールバック */
    const urls = [
      ...(file.downloadUrl ? [file.downloadUrl] : []),
      ...forgeCdnUrls(file.id, file.fileName),
    ];
    return {
      provider: "curseforge",
      title,
      fileName: ensureJar(file.fileName, title),
      url: urls[0],
      size: cfFileLength(file),
      sha1: null,
      // 予備URLは呼び出し側で順に試す
      ...({ altUrls: urls.slice(1) } as Record<string, unknown>),
    } as ResolvedFile & { altUrls?: string[] };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof CurseforgeApiError) {
      throw new ApiError(
        err.status === 404
          ? "CurseForge で該当するMOD／ファイルが見つかりませんでした。"
          : `CurseForge API エラー (HTTP ${err.status})`,
        err.status === 404 ? 404 : 502,
        "curseforge",
        err.status === 404 ? "not_found" : "upstream_error"
      );
    }
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/* 上流から実体を取得                                                   */
/* ------------------------------------------------------------------ */

/**
 * 解決済みファイルの実体を取得する。
 * CF の予備URLもここで順に試し、最初に成功したレスポンスを返す。
 */
export async function openResolvedFile(
  file: ResolvedFile & { altUrls?: string[] }
): Promise<{ res: Response; usedUrl: string }> {
  const urls = [file.url, ...(file.altUrls ?? [])];
  let lastErr: unknown = null;
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        redirect: "follow",
        headers: {
          "User-Agent": "mod-memo/1.0",
          Accept: "application/java-archive,application/octet-stream,*/*",
        },
        cache: "no-store",
      });
      if (res.ok && res.body) return { res, usedUrl: url };
      lastErr = new ApiError(
        `ダウンロード元が HTTP ${res.status} を返しました。`,
        res.status === 404 ? 404 : 502,
        file.provider,
        res.status === 404 ? "not_found" : "upstream_error"
      );
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastErr instanceof ApiError) throw lastErr;
  throw new ApiError(
    "ダウンロード元に接続できませんでした。",
    502,
    file.provider,
    "upstream_error"
  );
}

/** Content-Disposition 用（日本語ファイル名にも対応） */
export function contentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
