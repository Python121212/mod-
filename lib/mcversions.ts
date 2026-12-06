/**
 * フィルタ用の Minecraft バージョン候補。
 * 入力補完の候補であり、ここに無いバージョンも自由入力できる。
 * （上から新しい順）
 */
export const MC_VERSION_GROUPS: { label: string; versions: string[] }[] = [
  {
    label: "最新",
    versions: ["1.21.5", "1.21.4", "1.21.3", "1.21.2", "1.21.1", "1.21"],
  },
  {
    label: "1.20 系",
    versions: ["1.20.6", "1.20.5", "1.20.4", "1.20.3", "1.20.2", "1.20.1", "1.20"],
  },
  {
    label: "1.19 系",
    versions: ["1.19.4", "1.19.3", "1.19.2", "1.19.1", "1.19"],
  },
  {
    label: "1.18 系",
    versions: ["1.18.2", "1.18.1", "1.18"],
  },
  {
    label: "1.17 以前",
    versions: ["1.16.5", "1.16.4", "1.15.2", "1.14.4", "1.12.2", "1.8.9", "1.7.10"],
  },
];

export const ALL_KNOWN_VERSIONS: string[] = MC_VERSION_GROUPS.flatMap((g) => g.versions);

/** "1.21" と入力したら "1.21.x" も一致させる（前方一致） */
export function versionMatches(actual: string, wanted: string): boolean {
  if (!wanted || wanted === "any") return true;
  const a = actual.trim();
  const w = wanted.trim();
  if (a === w) return true;
  /* "1.21" → "1.21.4" を許容 */
  if (/^\d+(\.\d+)?$/.test(w) && a.startsWith(`${w}.`)) return true;
  return false;
}
