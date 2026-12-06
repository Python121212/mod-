import { NextResponse } from "next/server";
import { probeCurseforgeKey } from "@/lib/api/curseforge";
import { providerStatus } from "@/lib/api/provider";
import { getBase } from "@/lib/api/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/mc/status — 各プロバイダの設定状況（キーの値は返さない）
 * ?probe=1 を付けると CurseForge に実際に 1 リクエスト投げて
 * キーが受理されるかまで確認する。
 */
export async function GET(req: Request) {
  const probe = new URL(req.url).searchParams.get("probe") === "1";
  const status = providerStatus() as ReturnType<typeof providerStatus> & {
    curseforge: ReturnType<typeof providerStatus>["curseforge"] & {
      probe?: Awaited<ReturnType<typeof probeCurseforgeKey>>;
    };
  };
  if (probe) {
    status.curseforge = { ...status.curseforge, probe: await probeCurseforgeKey() };
  }
  return NextResponse.json(
    {
      status,
      endpoints: {
        modrinth: getBase("MODRINTH_API_BASE", "https://api.modrinth.com").replace(/\/v2\/?$/, "") + "/v2",
        curseforge: getBase("CURSEFORGE_API_BASE", "https://api.curseforge.com/v1"),
      },
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
