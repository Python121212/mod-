import { NextResponse } from "next/server";
import { providerStatus } from "@/lib/api/provider";
import { getBase } from "@/lib/api/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/mc/status — 各プロバイダの設定状況（キーの有無のみ。値は返さない） */
export async function GET() {
  return NextResponse.json(
    {
      status: providerStatus(),
      endpoints: {
        modrinth: getBase("MODRINTH_API_BASE", "https://api.modrinth.com").replace(/\/v2\/?$/, "") + "/v2",
        curseforge: getBase("CURSEFORGE_API_BASE", "https://api.curseforge.com/v1"),
      },
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
