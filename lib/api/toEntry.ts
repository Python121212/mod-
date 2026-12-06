import {
  LOADERS,
  type LoaderId,
  type ModCategory,
  type ModDependency,
  type ModEntry,
} from "../types";
import type { ApiModDetail } from "./types";
import { uid } from "../utils";

/** API のタグ（Modrinth/CurseForge のカテゴリ名）からカテゴリを推定 */
const CAT_HINTS: { match: string[]; cat: ModCategory }[] = [
  { match: ["optimization", "performance"], cat: "optimization" },
  { match: ["technology", "tech", "energy", "storage", "automation"], cat: "tech" },
  { match: ["magic", "magical", "alchemy"], cat: "magic" },
  /* モブは冒険とは別扱い（"mobs" は adventure より先に判定する） */
  { match: ["mobs", "creatures", "bosses", "entities", "animals"], cat: "mobs" },
  { match: ["adventure", "combat", "equipment", "dungeons"], cat: "adventure" },
  { match: ["worldgen", "biomes", "dimensions", "world"], cat: "world" },
  { match: ["decoration", "building", "cosmetic"], cat: "decoration" },
  { match: ["food", "farming", "agriculture", "cooking"], cat: "food" },
  { match: ["library", "api"], cat: "library" },
  { match: ["shader", "shaders"], cat: "shader" },
  { match: ["utility", "management", "ui", "qol"], cat: "qol" },
];

export function guessCategory(tags: string[]): ModCategory {
  const lower = tags.map((t) => t.toLowerCase());
  for (const hint of CAT_HINTS) {
    if (hint.match.some((m) => lower.includes(m))) return hint.cat;
  }
  return "misc";
}

const PROVIDER_LABEL = { modrinth: "Modrinth", curseforge: "CurseForge" } as const;

/** API の詳細 + ユーザー入力を ModEntry へ変換 */
export function detailToEntry(
  detail: ApiModDetail,
  partial?: Partial<ModEntry>
): ModEntry {
  const nowIso = new Date().toISOString();
  const loaders = [
    ...new Set(detail.loaders.filter((l): l is LoaderId => LOADERS.some((x) => x.id === l))),
  ];
  const deps = detail.versions.flatMap((v) => v.dependencies);

  /* ファイルツリー表示用に依存の詳細を残す（重複除去・必須を優先） */
  const priority: Record<string, number> = { required: 3, incompatible: 2, optional: 1 };
  const treeMap = new Map<string, ModDependency>();
  for (const d of deps) {
    const kind =
      d.type === "required" ? "required" : d.type === "incompatible" ? "incompatible" : "optional";
    const key = d.slug ?? d.name.toLowerCase();
    const prev = treeMap.get(key);
    if (!prev || priority[kind] > priority[prev.kind]) {
      treeMap.set(key, {
        name: d.name,
        slug: d.slug,
        provider: d.provider,
        refId: d.id,
        url: d.url,
        kind,
      });
    }
  }
  const depTree = [...treeMap.values()];

  const required = [...new Set(deps.filter((d) => d.type === "required").map((d) => d.name))];
  const optional = [...new Set(deps.filter((d) => d.type === "optional").map((d) => d.name))];
  const incompatible = [
    ...new Set(deps.filter((d) => d.type === "incompatible").map((d) => d.name)),
  ];

  const memoParts: string[] = [];
  memoParts.push(
    `[${PROVIDER_LABEL[detail.provider]}] ${detail.title} — ${detail.description}`
  );
  memoParts.push(
    `DL: ${detail.downloads.toLocaleString()} / 最新更新: ${detail.updated.slice(0, 10)}` +
      (detail.license ? ` / ライセンス: ${detail.license}` : "")
  );
  const body = detail.bodyText.trim();
  if (body) memoParts.push("", body.slice(0, 3000));

  const links: { label: string; url: string }[] = [
    { label: PROVIDER_LABEL[detail.provider], url: detail.url },
  ];
  if (detail.sourceUrl) links.push({ label: "Source", url: detail.sourceUrl });
  if (detail.issuesUrl) links.push({ label: "Issues", url: detail.issuesUrl });
  if (detail.wikiUrl) links.push({ label: "Wiki", url: detail.wikiUrl });

  return {
    id: uid("mod"),
    name: detail.title,
    modId: detail.slug,
    loader: loaders.length ? loaders : ["fabric"],
    mcVersions: detail.allGameVersions.slice(0, 8),
    category: guessCategory(detail.categories),
    summary: detail.description.slice(0, 160),
    memo: memoParts.join("\n"),
    dependencies: required,
    depTree,
    compatible: optional,
    conflicts: incompatible,
    links,
    installed: false,
    favorite: false,
    config: "",
    tags: detail.categories.slice(0, 6),
    createdAt: nowIso,
    updatedAt: nowIso,
    ...partial,
  };
}
