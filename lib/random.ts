import {
  MOD_CATEGORIES,
  type LoaderId,
  type ModCategory,
  type ModEntry,
} from "./types";
import { uid } from "./utils";

/**
 * 「ランダムにMODを出す」のための土台。
 *
 * MODの世界は 1 万件以上あるので、闇雲に検索しても似たような人気MODばかり
 * 出てくる。ここでは
 *   - カテゴリ（魔法・モブ・テクノロジー…）ごとに「何を検索するか」を語彙として持つ
 *   - 毎回ランダムに語を選び、検索語にして投げる
 *   - 同じMODばかり出ないよう、直近に出した名前を避ける
 * ことで、押すたびに違う顔ぶれが出るようにする。
 */

export type RandomCategory = Exclude<ModCategory, "library">;

/** カテゴリごとの「探す言葉」— Modrinth / CurseForge の両方でそれなりに当たる語を選ぶ */
export const RANDOM_VOCAB: Record<RandomCategory, string[]> = {
  magic: [
    "ars nouveau",
    "botania",
    "blood magic",
    "occultism",
    "mystical agriculture",
    "wizard",
    "spell",
    "rune",
    "alchemy",
    "witchcraft",
    "mana",
    "ritual",
    "thaumcraft",
    "sorcery",
    "magic",
  ],
  mobs: [
    "mob",
    "creatures",
    "boss",
    "dragon",
    "animals",
    "monster",
    "entity",
    "golem",
    "slime",
    "penguin",
    "butterfly",
    "beast",
    "undead",
    "spider",
    "pet",
  ],
  adventure: [
    "dungeon",
    "structures",
    "combat",
    "weapons",
    "armor",
    "bosses",
    "loot",
    "exploration",
    "rpg",
    "sword",
    "shield",
    "raid",
    "quest",
  ],
  tech: [
    "machine",
    "automation",
    "energy",
    "tech",
    "factory",
    "storage",
    "pipe",
    "power",
    "reactor",
    "generator",
    "create",
    "industrial",
  ],
  world: [
    "biome",
    "worldgen",
    "dimension",
    "terrain",
    "cave",
    "nether",
    "end",
    "island",
    "floating",
    "world generation",
    "ore",
    "landscape",
  ],
  decoration: [
    "furniture",
    "decoration",
    "building",
    "blocks",
    "interior",
    "garden",
    "lamp",
    "chisel",
    "roof",
    "window",
    "painting",
  ],
  food: [
    "food",
    "farming",
    "crops",
    "cooking",
    "kitchen",
    "harvest",
    "drink",
    "bakery",
    "fruit",
    "recipe",
    "farm",
  ],
  optimization: [
    "optimization",
    "performance",
    "fps",
    "memory",
    "fix",
    "fast",
    "sodium",
    "render",
    "loading",
  ],
  qol: [
    "utility",
    "quality of life",
    "inventory",
    "hud",
    "minimap",
    "tooltip",
    "keybind",
    "sorting",
    "crafting",
    "waypoint",
    "info",
  ],
  shader: [
    "shader",
    "shaders",
    "realistic",
    "lighting",
    "water",
    "clouds",
    "ray tracing",
    "graphics",
  ],
  misc: [
    "misc",
    "random",
    "fun",
    "weird",
    "cursed",
    "meme",
    "joke",
    "gadget",
  ],
};

/**
 * アプリのカテゴリ → Modrinth のカテゴリ名。
 * ここに無いものは facet を使わず、検索語とタグ判定で寄せる。
 */
export const MODRINTH_CATEGORY: Partial<Record<RandomCategory, string>> = {
  magic: "magic",
  mobs: "mobs",
  adventure: "adventure",
  tech: "technology",
  world: "worldgen",
  decoration: "decoration",
  food: "food",
  optimization: "optimization",
  qol: "utility",
};

/** カテゴリ選択チップの並び順（ライブラリは単体では探しにくいので外す） */
export const RANDOM_CATEGORIES: RandomCategory[] = [
  "magic",
  "mobs",
  "adventure",
  "tech",
  "world",
  "decoration",
  "food",
  "optimization",
  "qol",
  "shader",
  "misc",
];

/* ------------------------------------------------------------------ */
/* パックのテーマ                                                      */
/* ------------------------------------------------------------------ */

/**
 * パックを組むときの「テーマ」。カテゴリより少し世界観寄りで、
 * 現代・和風・中世・宇宙・ホラー・サバイバルは検索語で表現する。
 */
export type PackTheme =
  | RandomCategory
  | "modern"
  | "japanese"
  | "medieval"
  | "space"
  | "horror"
  | "survival";

export const PACK_THEMES: PackTheme[] = [
  "modern",
  "japanese",
  "medieval",
  "magic",
  "tech",
  "space",
  "mobs",
  "food",
  "world",
  "decoration",
  "adventure",
  "horror",
  "survival",
  "optimization",
  "qol",
];

export const THEME_LABEL: Record<PackTheme, { ja: string; en: string }> = {
  modern: { ja: "現代・都市", en: "Modern" },
  japanese: { ja: "和風", en: "Japanese" },
  medieval: { ja: "中世", en: "Medieval" },
  magic: { ja: "魔法・ファンタジー", en: "Magic" },
  tech: { ja: "工業・テック", en: "Tech" },
  space: { ja: "宇宙・SF", en: "Space" },
  mobs: { ja: "モブ・生物", en: "Mobs" },
  food: { ja: "食べ物・農業", en: "Food" },
  world: { ja: "ワールド生成", en: "Worldgen" },
  decoration: { ja: "建築・家具", en: "Building" },
  adventure: { ja: "冒険・ダンジョン", en: "Adventure" },
  horror: { ja: "ホラー", en: "Horror" },
  survival: { ja: "サバイバル", en: "Survival" },
  optimization: { ja: "軽量化", en: "Performance" },
  qol: { ja: "QoL・便利", en: "QoL" },
  shader: { ja: "シェーダー", en: "Shaders" },
  misc: { ja: "ごちゃ混ぜ", en: "Mixed" },
};

/** テーマごとの検索語。どのテーマでも「その雰囲気のMOD」が当たる語を選ぶ */
export const THEME_VOCAB: Record<PackTheme, string[]> = {
  ...RANDOM_VOCAB,
  modern: [
    "modern",
    "city",
    "furniture",
    "vehicle",
    "car",
    "road",
    "traffic",
    "appliance",
    "computer",
    "phone",
    "elevator",
    "streetlight",
    "urban",
    "machinery",
    "electronics",
  ],
  japanese: [
    "japanese",
    "sakura",
    "shrine",
    "torii",
    "tatami",
    "onsen",
    "katana",
    "kimono",
    "bamboo",
    "sushi",
    "wa-style",
    "zen",
  ],
  medieval: [
    "medieval",
    "castle",
    "knight",
    "village",
    "blacksmith",
    "tavern",
    "kingdom",
    "siege",
    "cannon",
    "sword",
    "armor",
    "banner",
  ],
  space: [
    "space",
    "rocket",
    "planet",
    "moon",
    "galaxy",
    "asteroid",
    "spaceship",
    "mars",
    "satellite",
    "oxygen",
    "orbit",
    "alien",
  ],
  horror: [
    "horror",
    "scary",
    "darkness",
    "nightmare",
    "ghost",
    "zombie",
    "creepy",
    "monster",
    "blood",
    "fear",
    "haunted",
    "stalker",
  ],
  survival: [
    "survival",
    "thirst",
    "temperature",
    "campfire",
    "shelter",
    "hunting",
    "fishing",
    "disease",
    "seasons",
    "camping",
    "hardcore",
    "backpack",
  ],
};

/** テーマの表示名 */
export function themeLabel(id: PackTheme, locale: "ja" | "en"): string {
  return THEME_LABEL[id]?.[locale] ?? id;
}

/* ------------------------------------------------------------------ */
/* ユーザーが自分で追加したテーマ（マイテーマ）                         */
/* ------------------------------------------------------------------ */

/** 自分で作ったテーマ1件 */
export type CustomTheme = {
  id: string;
  name: string;
  /** 検索語（空白・カンマ区切りで複数） */
  keywords: string[];
  /** ピクセルアートID */
  icon: string;
  createdAt: string;
};

/** 「1 テーマあたりの検索語」の上限（多すぎると上流APIを叩きすぎる） */
export const MAX_THEME_KEYWORDS = 12;

/** 入力文字列 → 検索語の配列（カンマ・読点・空白・改行で区切る） */
export function parseKeywords(raw: string, limit = MAX_THEME_KEYWORDS): string[] {
  return [
    ...new Set(
      raw
        .split(/[,、\n]+|\s{2,}/)
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  ].slice(0, limit);
}

/** テーマIDの妥当性（API のクエリに載るので緩めに制限） */
export function isValidCustomTheme(t: unknown): t is CustomTheme {
  if (!t || typeof t !== "object") return false;
  const x = t as Partial<CustomTheme>;
  return (
    typeof x.id === "string" &&
    /^[\w-]{1,40}$/.test(x.id) &&
    typeof x.name === "string" &&
    x.name.trim().length > 0 &&
    x.name.length <= 40 &&
    Array.isArray(x.keywords) &&
    x.keywords.length > 0 &&
    x.keywords.length <= MAX_THEME_KEYWORDS &&
    x.keywords.every((k) => typeof k === "string" && k.trim().length > 0 && k.length <= 60)
  );
}

/** マイテーマを1つ作る（ID は衝突しないランダム） */
export function makeCustomTheme(input: {
  name: string;
  keywords: string[] | string;
  icon?: string;
}): CustomTheme | null {
  const name = input.name.trim().slice(0, 40);
  const keywords = Array.isArray(input.keywords)
    ? [...new Set(input.keywords.map((k) => k.trim()).filter(Boolean))].slice(0, MAX_THEME_KEYWORDS)
    : parseKeywords(input.keywords);
  if (!name || keywords.length === 0) return null;
  return {
    id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    keywords,
    icon: input.icon || "crafting-table",
    createdAt: new Date().toISOString(),
  };
}

/** テーマのアイコンに使えるピクセルアート（マイテーマ作成画面の選択肢） */
export const THEME_ICON_CHOICES: string[] = [
  "crafting-table",
  "grass-block",
  "sword",
  "ender-pearl",
  "furnace",
  "rocket",
  "chicken",
  "apple",
  "oak-log",
  "plank",
  "diamond",
  "skull",
  "campfire",
  "comparator",
  "shader",
  "cobblestone",
  "torii",
  "elevator",
  "book",
  "blaze-rod",
  "piston",
  "redstone",
];

/** テーマのアイコン（ピクセルアートID） */
export const THEME_ICON: Record<PackTheme, string> = {
  modern: "elevator",
  japanese: "torii",
  medieval: "sword",
  magic: "ender-pearl",
  tech: "furnace",
  space: "rocket",
  mobs: "chicken",
  food: "apple",
  world: "oak-log",
  decoration: "plank",
  adventure: "diamond",
  horror: "skull",
  survival: "campfire",
  optimization: "grass-block",
  qol: "comparator",
  shader: "shader",
  misc: "crafting-table",
};

/* ------------------------------------------------------------------ */
/* 乱数（テストしやすいように外から差し替えられる）                     */
/* ------------------------------------------------------------------ */

export function pickRandom<T>(list: T[], random: () => number = Math.random): T {
  return list[Math.floor(random() * list.length) % list.length];
}

/** 配列から重複なしで n 件選ぶ（足りなければ全部） */
export function sample<T>(list: T[], n: number, random: () => number = Math.random): T[] {
  const copy = [...list];
  const out: T[] = [];
  while (copy.length > 0 && out.length < n) {
    out.push(copy.splice(Math.floor(random() * copy.length), 1)[0]);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 「このMODはこのカテゴリっぽいか」判定                               */
/* ------------------------------------------------------------------ */

/** Modrinth / CurseForge のカテゴリ名 → アプリのカテゴリ */
const CATEGORY_SYNONYMS: Record<RandomCategory, string[]> = {
  magic: ["magic", "magical", "mystical", "alchemy", "witchcraft", "spells", "mana"],
  mobs: ["mobs", "mob", "creatures", "bosses", "boss", "entities", "animals", "monsters", "pets"],
  adventure: [
    "adventure",
    "adventure and rpg",
    "combat",
    "equipment",
    "dungeons",
    "dungeon",
    "rpg",
    "exploration",
    "weapons",
    "armor",
  ],
  tech: [
    "technology",
    "tech",
    "machines",
    "automation",
    "energy",
    "industry",
    "industrial",
    "storage",
    "transport",
    "processing",
  ],
  world: [
    "worldgen",
    "world generation",
    "biomes",
    "biome",
    "dimensions",
    "dimension",
    "terrain",
    "ores",
    "structures",
  ],
  decoration: ["decoration", "decorative", "building", "cosmetic", "furniture", "blocks"],
  food: ["food", "farming", "agriculture", "cooking", "drinks", "crops", "plants"],
  optimization: ["optimization", "performance"],
  qol: [
    "utility",
    "management",
    "quality of life",
    "qol",
    "ui",
    "information",
    "transport",
    "maps",
    "minimap",
    "storage",
    "tools",
  ],
  shader: ["shader", "shaders", "graphics", "realistic", "lighting"],
  misc: ["misc", "other", "random", "fun", "cursed"],
};

export function categoryOfTag(tag: string): RandomCategory | null {
  const t = tag.toLowerCase().trim();
  for (const c of RANDOM_CATEGORIES) {
    if (CATEGORY_SYNONYMS[c].some((s) => t === s || t.includes(s))) return c;
  }
  return null;
}

/** 検索結果のタグからカテゴリを推定（当たらなければ null） */
export function detectCategories(tags: string[]): Set<RandomCategory> {
  const out = new Set<RandomCategory>();
  for (const tag of tags) {
    const c = categoryOfTag(tag);
    if (c) out.add(c);
  }
  return out;
}

/** カテゴリの表示名 */
export function randomCategoryLabel(id: RandomCategory, locale: "ja" | "en"): string {
  const meta = MOD_CATEGORIES.find((c) => c.id === id);
  if (!meta) return id;
  return locale === "en" ? meta.labelEn ?? meta.label : meta.label;
}

/* ------------------------------------------------------------------ */
/* ローダー / バージョンの受け渡し                                     */
/* ------------------------------------------------------------------ */

export type RandomOptions = {
  category: RandomCategory | "any";
  loader: LoaderId | "any";
  version: string | "any";
};

/** 検索APIへ渡す実効ローダー（vanilla は絞り込みなし扱い） */
export function effectiveLoader(loader: LoaderId | "any"): string {
  return loader === "any" || loader === "vanilla" ? "any" : loader;
}

/** 既に持っているMOD（slug / modId）を正規化して Set に */
export function savedKeys(mods: ModEntry[]): Set<string> {
  const out = new Set<string>();
  for (const m of mods) {
    out.add(m.modId.toLowerCase());
    const apiLink = m.links.find((l) => /modrinth\.com|curseforge\.com/i.test(l.url));
    if (apiLink) {
      const slug = apiLink.url.split("/").filter(Boolean).pop();
      if (slug) out.add(slug.toLowerCase());
    }
  }
  return out;
}

/** 詳細取得に失敗したヒットの簡易 ModEntry（メモとして最低限保存できる形） */
export function hitToEntry(hit: import("./api/types").ApiSearchHit): ModEntry {
  const nowIso = new Date().toISOString();
  const loaders = hit.loaders
    .map((l) => l.toLowerCase())
    .filter((l): l is LoaderId =>
      l === "forge" || l === "fabric" || l === "neoforge" || l === "quilt" || l === "vanilla"
    );
  return {
    id: uid("mod"),
    name: hit.title,
    modId: hit.slug,
    loader: loaders.length ? loaders : ["fabric"],
    mcVersions: hit.gameVersions.slice(0, 8),
    category: detectSingleCategory(hit.categories) ?? "misc",
    summary: hit.description.slice(0, 160),
    memo: `[${hit.provider === "modrinth" ? "Modrinth" : "CurseForge"}] ${hit.title} — ${hit.description}`,
    dependencies: [],
    compatible: [],
    conflicts: [],
    links: [
      {
        label: hit.provider === "modrinth" ? "Modrinth" : "CurseForge",
        url: hit.url,
      },
    ],
    installed: false,
    favorite: false,
    config: "",
    tags: hit.categories.slice(0, 6),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function detectSingleCategory(tags: string[]): RandomCategory | null {
  const found = [...detectCategories(tags)];
  return found.length > 0 ? found[0] : null;
}
