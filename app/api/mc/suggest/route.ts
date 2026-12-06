import { NextResponse } from "next/server";
import { searchProvider, isProvider } from "@/lib/api/provider";
import type { ApiProvider } from "@/lib/api/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Suggestion = {
  provider: ApiProvider;
  id: string;
  slug: string;
  title: string;
  iconUrl: string | null;
  downloads: number;
  loaders: string[];
};

const cache = new Map<string, { at: number; data: Suggestion[] }>();
const TTL = 1000 * 60 * 5;

/**
 * GET /api/mc/suggest?q=...&provider=...
 * 入力補完用の軽量検索（上位6件のみ・アイコンと名前だけ返す）。
 * 同じクエリは 5 分間メモリにキャッシュして API 呼び出しを節約する。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const provider = url.searchParams.get("provider") ?? "modrinth";

  if (!isProvider(provider)) {
    return NextResponse.json({ items: [] }, { status: 200 });
  }
  if (q.length < 2) {
    return NextResponse.json({ items: [] }, { status: 200 });
  }

  const key = `${provider}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) {
    return NextResponse.json(
      { items: hit.data },
      { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } }
    );
  }

  try {
    const res = await searchProvider({ q, provider, limit: 6, sort: "downloads" });
    const items: Suggestion[] = res.hits.slice(0, 6).map((h) => ({
      provider: h.provider,
      id: h.id,
      slug: h.slug,
      title: h.title,
      iconUrl: h.iconUrl,
      downloads: h.downloads,
      loaders: h.loaders,
    }));
    cache.set(key, { at: Date.now(), data: items });
    if (cache.size > 300) {
      /* 古いものから捨てる */
      const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
      oldest.forEach(([k]) => cache.delete(k));
    }
    return NextResponse.json(
      { items },
      { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } }
    );
  } catch {
    /* 補完は失敗しても静かに諦める（検索本体の邪魔をしない） */
    return NextResponse.json({ items: [] }, { status: 200 });
  }
}
