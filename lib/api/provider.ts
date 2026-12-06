import { getCurseforgeMod, hasCurseforgeKey, searchCurseforge } from "./curseforge";
import { ApiError } from "./http";
import { getModrinthProject, searchModrinth } from "./modrinth";
import type {
  ApiModDetail,
  ApiProvider,
  ApiSearchParams,
  ApiSearchResult,
} from "./types";

export function isProvider(v: string | null | undefined): v is ApiProvider {
  return v === "modrinth" || v === "curseforge";
}

export function providerStatus() {
  return {
    modrinth: { configured: true, requiresKey: false },
    curseforge: { configured: hasCurseforgeKey(), requiresKey: true },
  };
}

export async function searchProvider(params: ApiSearchParams): Promise<ApiSearchResult> {
  return params.provider === "curseforge" ? searchCurseforge(params) : searchModrinth(params);
}

/**
 * 詳細取得。
 * id は "12345" / "sodium" / "modrinth:sodium" / "curseforge:238222" を受け付ける。
 */
export async function getProviderProject(
  provider: ApiProvider,
  id: string
): Promise<ApiModDetail> {
  const clean = id.replace(/^[a-z]+:/i, "").trim();
  if (!clean || clean.length > 120 || !/^[\w.\-+]+$/.test(clean)) {
    throw new ApiError("不正なプロジェクトIDです", 400, provider, "bad_request");
  }
  return provider === "curseforge" ? getCurseforgeMod(clean) : getModrinthProject(clean);
}

export { ApiError };
