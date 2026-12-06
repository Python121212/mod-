import type { ApiProvider } from "./types";

/**
 * 「どの配布元を検索するか」の指定。
 *
 *   "modrinth"   … Modrinth だけ
 *   "curseforge" … CurseForge だけ
 *   "both"       … 両方を同時に検索して混ぜる
 *
 * 既存の API（provider=modrinth|curseforge）はそのまま動くので、
 * 新しい値 "both" を足す形で後方互換を保っている。
 */
export type ProviderChoice = ApiProvider | "both";

export const PROVIDER_CHOICES: ProviderChoice[] = ["both", "modrinth", "curseforge"];

export function isProviderChoice(v: string | null | undefined): v is ProviderChoice {
  return v === "modrinth" || v === "curseforge" || v === "both";
}

/** "both" を実際の API 一覧に開く（順序は表示順＝Modrinth が先） */
export function expandProviders(choice: ProviderChoice): ApiProvider[] {
  return choice === "both" ? ["modrinth", "curseforge"] : [choice];
}

/** タイトルの正規化（両方に載っている MOD を 1 件にまとめるため） */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]|【.*?】/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

/**
 * 同じ MOD が Modrinth と CurseForge の両方に出ている場合に 1 件へまとめる。
 * タイトル完全一致（記号・大小文字を無視）のみを同一とみなす慎重な判定。
 * 先に並んでいるほう（＝呼び出し側の順序）を残す。
 */
export function dedupeHits<T extends { title: string; slug: string }>(hits: T[]): T[] {
  const seenSlug = new Set<string>();
  const seenTitle = new Set<string>();
  const out: T[] = [];
  for (const h of hits) {
    const slug = h.slug.toLowerCase();
    if (seenSlug.has(slug)) continue;
    const title = normalizeTitle(h.title);
    /* タイトルが短すぎると誤判定するので、その場合は slug だけで判断 */
    if (title.length >= 3 && seenTitle.has(title)) continue;
    seenSlug.add(slug);
    if (title) seenTitle.add(title);
    out.push(h);
  }
  return out;
}

/**
 * 検索結果を配布元をまたいで交互に混ぜる。
 * 片方だけが先に並ぶと偏って見えるため、1 件ずつ順番に取る。
 * 並び順（関連度・DL数など）は各グループ内で既に付いている前提。
 */
export function interleave<T>(groups: T[][]): T[] {
  const out: T[] = [];
  const max = Math.max(0, ...groups.map((g) => g.length));
  for (let i = 0; i < max; i++) {
    for (const g of groups) {
      if (i < g.length) out.push(g[i]);
    }
  }
  return out;
}
