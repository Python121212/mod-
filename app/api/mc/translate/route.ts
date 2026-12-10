import { NextResponse } from "next/server";
import { finalizeTranslation, protectTerms } from "@/lib/translate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/mc/translate?q=...&to=ja&from=en
 *
 * MOD の説明文（英語）を日本語にする。無料・キー不要の翻訳サービスを使う。
 * どれかが落ちても別のサービスで再試行する（自動フォールバック）。
 *
 *  1. Google 翻訳（非公式エンドポイント・キー不要）
 *  2. MyMemory（キー不要・回数制限あり）
 *
 * MOD名・ローダー名などの固有名詞は訳すと別の意味になる（Sodium→ナトリウム）ので、
 * 送信前に [[1]] 形式に置き換えて保護し、訳文で元の表記に戻す（lib/translate.ts）。
 *
 * 失敗したときはエラーを返し、UI 側は原文のまま表示する（アプリは壊れない）。
 */

const TIMEOUT_MS = 8000;
/** 上流に投げすぎないよう 1 リクエストの文字数を制限（説明文は長いので分割して呼ぶ） */
const MAX_CHARS = 1800;

type Translated = { text: string; from: string };

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
        Accept: "application/json,text/plain,*/*",
        ...(init.headers ?? {}),
      },
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Google 翻訳（translate_a/single, client=gtx） */
async function viaGoogle(text: string, from: string, to: string): Promise<Translated> {
  /* テスト用: 上流を自前ミラーへ差し替えられる（本番は未設定＝Google 直） */
  const base = (process.env.TRANSLATE_API_BASE || "https://translate.googleapis.com").replace(/\/+$/, "");
  const qs = new URLSearchParams({
    client: "gtx",
    sl: from,
    tl: to,
    dt: "t",
    q: text,
  });
  const res = await fetchWithTimeout(`${base}/translate_a/single?${qs}`);
  if (!res.ok) throw new Error(`google ${res.status}`);
  const data = (await res.json()) as unknown;
  /* 形式: [[["訳文","原文",null,null,10],...],null,"en",...] */
  if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error("google shape");
  const chunks = (data[0] as unknown[])
    .map((c) => (Array.isArray(c) ? String(c[0] ?? "") : ""))
    .join("");
  if (!chunks.trim()) throw new Error("google empty");
  return { text: chunks, from: from === "auto" ? String(data[2] ?? "auto") : from };
}

/** MyMemory（キー不要の翻訳メモリ。1リクエストあたり 500 文字まで） */
async function viaMyMemory(text: string, from: string, to: string): Promise<Translated> {
  const src = from === "auto" ? "en" : from;
  const qs = new URLSearchParams({
    q: text.slice(0, 500),
    langpair: `${src}|${to}`,
  });
  const res = await fetchWithTimeout(`https://api.mymemory.translated.net/get?${qs}`);
  if (!res.ok) throw new Error(`mymemory ${res.status}`);
  const data = (await res.json()) as {
    responseStatus?: number | string;
    responseData?: { translatedText?: string };
  };
  const out = data.responseData?.translatedText ?? "";
  if (!out.trim() || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(out)) {
    throw new Error("mymemory limit");
  }
  return { text: out, from: src };
}

type Provider = { id: string; run: (text: string, from: string, to: string) => Promise<Translated> };

/** 外部サービスを増やすときはここに足す（上から順に試す） */
const PROVIDERS: Provider[] = [
  { id: "google", run: viaGoogle },
  { id: "mymemory", run: viaMyMemory },
];

function normalizeLang(v: string, fallback: string): string {
  const s = v.trim().toLowerCase();
  if (!s) return fallback;
  /* llm に余計な言語を指定させない（BCP-47 の言語部分だけ） */
  if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(s)) return fallback;
  return s;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const raw = url.searchParams.get("q") ?? "";
  const text = raw.trim().slice(0, MAX_CHARS);
  const to = normalizeLang(url.searchParams.get("to") ?? "", "ja");
  const from = normalizeLang(url.searchParams.get("from") ?? "", "auto");
  /** どのサービスを使うか固定したいとき（デバッグ用） */
  const only = url.searchParams.get("engine");

  if (!text) {
    return NextResponse.json(
      { error: "q に翻訳する文章を指定してください。", code: "bad_request" },
      { status: 400 }
    );
  }
  if (from !== "auto" && from === to) {
    return NextResponse.json({ text, from, to, engine: "none", cached: false });
  }

  const providers = only ? PROVIDERS.filter((p) => p.id === only) : PROVIDERS;
  const errors: string[] = [];

  /* 固有名詞を翻訳させないよう保護する（日本語→他言語のときは対象外） */
  const guard = to === "ja" ? protectTerms(text) : { text, terms: [] as string[] };

  for (const p of providers) {
    try {
      const out = await p.run(guard.text, from, to);
      /* 訳文から元の固有名詞へ戻し、直訳くさい言い回しを整える。
         訳が明らかに失敗していたら、このエンジンは失敗扱いにして次のエンジンを試す
         （未翻訳の英語をそのまま見せるより、別のエンジンの結果の方がまし） */
      const finalText = to === "ja" ? finalizeTranslation(text, out.text, guard.terms) : out.text;
      if (!finalText.trim()) {
        errors.push(`${p.id}: untranslated`);
        continue;
      }
      return NextResponse.json(
        { text: finalText, from: out.from, to, engine: p.id, cached: false },
        {
          headers: {
            /* 同じ説明文を何度も翻訳しないよう CDN に少しだけ持たせる */
            "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
          },
        }
      );
    } catch (err) {
      errors.push(`${p.id}: ${(err as Error)?.message ?? "unknown"}`);
    }
  }

  console.warn("[api/mc/translate] all engines failed:", errors.join(" / "));
  return NextResponse.json(
    {
      error: "翻訳サービスに接続できませんでした。時間をおいて試してください。",
      code: "translate_unavailable",
      detail: errors.join(" / "),
    },
    { status: 502 }
  );
}
