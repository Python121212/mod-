export type LoaderId = "forge" | "fabric" | "neoforge" | "quilt" | "vanilla";

/** 依存関係の種別 */
export type DepKind = "required" | "optional" | "incompatible";

/** 自動で追加された依存MOD（ファイルツリー表示用） */
export type ModDependency = {
  /** 依存先の名前（API上の display name） */
  name: string;
  /** 依存先の slug（あれば。詳細リンクに使う） */
  slug?: string;
  /** 依存先プロバイダ */
  provider?: "modrinth" | "curseforge";
  /** 依存先の数値/文字列ID（あれば） */
  refId?: string;
  /** 依存先URL（あれば） */
  url?: string;
  kind: DepKind;
  /** この依存MODをメモに自動追加したか */
  autoAdded?: boolean;
  /** 自動追加した場合のメモID */
  memoId?: string;
};

export type ModEntry = {
  id: string;
  name: string;
  /** 英名/ID。検索に使う */
  modId: string;
  loader: LoaderId[];
  /** 対応バージョン */
  mcVersions: string[];
  /** このMODを「実際に動くビルド」で固定したときの情報（ランダムパック生成時） */
  pinned?: {
    provider: "modrinth" | "curseforge";
    /** Modrinth の version ID / CurseForge の file ID */
    versionId: string;
    versionName?: string;
    fileName?: string | null;
    /** パック生成で決めたローダー/対象バージョン */
    loader?: LoaderId;
    gameVersion?: string;
  };
  /** カテゴリ */
  category: ModCategory;
  /** 一言説明 */
  summary: string;
  /** 詳細メモ */
  memo: string;
  /** 必須依存MOD（名前の配列・後方互換のため維持） */
  dependencies: string[];
  /** 依存関係の詳細（ファイルツリー表示に使う。任意項目） */
  depTree?: ModDependency[];
  /** 相性が良い / 併用するMOD */
  compatible: string[];
  /** 競合・注意 */
  conflicts: string[];
  /** 公式URL / CurseForge / Modrinth */
  links: { label: string; url: string }[];
  /** 導入済みか */
  installed: boolean;
  /** お気に入り */
  favorite: boolean;
  /** 自分用の設定値メモ */
  config: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};

export type ModCategory =
  | "optimization"
  | "qol"
  | "world"
  | "tech"
  | "magic"
  | "mobs"
  | "adventure"
  | "decoration"
  | "food"
  | "shader"
  | "library"
  | "misc";

/* ---------------- MOD パック ---------------- */

/** パック内での導入先 */
export type PackSide = "client" | "both" | "server";

export const PACK_SIDES: {
  id: PackSide;
  label: string;
  short: string;
  color: string;
  desc: string;
}[] = [
  {
    id: "client",
    label: "クライアントのみ",
    short: "クライアント",
    color: "#4aa5e8",
    desc: "描画・UI・ミニマップなど、クライアント側だけで動くMOD",
  },
  {
    id: "both",
    label: "両方（クライアント＋サーバー）",
    short: "両方",
    color: "#6ee86e",
    desc: "両方に入れないと不具合が出るMOD（多くはここ）",
  },
  {
    id: "server",
    label: "サーバーのみ",
    short: "サーバー",
    color: "#f2c94c",
    desc: "サーバー側のみで動くMOD（クライアントは不要）",
  },
];

/** パックに含まれる MOD 1件 */
export type PackMod = {
  /** ModEntry.id への参照 */
  memoModId: string;
  side: PackSide;
  /** 必須 / 任意 */
  required: boolean;
  /** パック固有のメモ */
  note?: string;
};

export type ModPack = {
  id: string;
  name: string;
  description: string;
  /** 対象MCバージョン */
  mcVersion: string;
  /** 想定ローダー */
  loader: LoaderId;
  mods: PackMod[];
  /** テーマ（現代・和風・魔法など。自動生成パックの由来表示に使う） */
  theme?: string;
  /** マイテーマで作ったときのテーマ名（ID だけでは表示できないため） */
  themeName?: string;
  /** 「この環境で動くビルドだけ」で自動生成したパックか（ZIP同時DLに使う） */
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type MemoData = {
  version: 2;
  mods: ModEntry[];
  packs: ModPack[];
  /** 自分で追加したパックテーマ（任意） */
  themes?: import("./random").CustomTheme[];
};

export type CategoryMeta = {
  id: ModCategory;
  label: string;
  color: string;
  icon: string;
  description: string;
  /** 英語表示用ラベル（未設定なら label を使う） */
  labelEn?: string;
  descriptionEn?: string;
};

export const MOD_CATEGORIES: CategoryMeta[] = [
  {
    id: "optimization",
    label: "最適化",
    labelEn: "Performance",
    descriptionEn: "FPS and stutter",
    color: "#5fa54a",
    icon: "grass-block",
    description: "FPS向上・軽量化",
  },
  {
    id: "qol",
    label: "QoL / 便利",
    labelEn: "QoL / Utility",
    descriptionEn: "Controls, UI, info",
    color: "#4aa5e8",
    icon: "diamond",
    description: "操作・UI・情報表示",
  },
  {
    id: "world",
    label: "ワールド生成",
    labelEn: "Worldgen",
    descriptionEn: "Biomes, structures",
    color: "#3fbf6f",
    icon: "oak-log",
    description: "バイオーム・構造物・地形",
  },
  {
    id: "tech",
    label: "工業・テック",
    labelEn: "Tech",
    descriptionEn: "Machines & automation",
    color: "#e8a13c",
    icon: "furnace",
    description: "機械・自動化・エネルギー",
  },
  {
    id: "magic",
    label: "魔法・魔術",
    labelEn: "Magic",
    descriptionEn: "Spells & magic systems",
    color: "#b06fe8",
    icon: "diamond",
    description: "魔法システム・呪文",
  },
  {
    id: "mobs",
    label: "モブ・生物",
    labelEn: "Mobs",
    descriptionEn: "New creatures & bosses",
    color: "#d96b3c",
    icon: "chicken",
    description: "新しいモブ・ボス・動物",
  },
  {
    id: "adventure",
    label: "冒険・戦闘",
    labelEn: "Adventure",
    descriptionEn: "Dungeons, gear, combat",
    color: "#e0503f",
    icon: "redstone",
    description: "ダンジョン・装備・戦闘",
  },
  {
    id: "decoration",
    label: "建築・装飾",
    labelEn: "Building",
    descriptionEn: "Blocks & furniture",
    color: "#c3a06a",
    icon: "plank",
    description: "ブロック・家具・内装",
  },
  {
    id: "food",
    label: "食べ物・農業",
    labelEn: "Food & Farming",
    descriptionEn: "Crops, cooking, animals",
    color: "#8fbf3f",
    icon: "wheat",
    description: "料理・作物・農業",
  },
  {
    id: "shader",
    label: "シェーダー",
    labelEn: "Shaders",
    descriptionEn: "Lighting & rendering",
    color: "#f2c94c",
    icon: "wheat",
    description: "光影・描画",
  },
  {
    id: "library",
    label: "ライブラリ",
    labelEn: "Library",
    descriptionEn: "APIs & dependencies",
    color: "#9b9b9b",
    icon: "cobblestone",
    description: "前提API・依存MOD",
  },
  {
    id: "misc",
    label: "その他",
    labelEn: "Other",
    descriptionEn: "Uncategorised",
    color: "#8f8fa8",
    icon: "crafting-table",
    description: "未分類・小ネタ",
  },
];

export const LOADERS: { id: LoaderId; label: string; color: string }[] = [
  { id: "forge", label: "Forge", color: "#e8a13c" },
  { id: "fabric", label: "Fabric", color: "#4aa5e8" },
  { id: "neoforge", label: "NeoForge", color: "#e0503f" },
  { id: "quilt", label: "Quilt", color: "#b06fe8" },
  { id: "vanilla", label: "Vanilla", color: "#5fa54a" },
];

/** 表示用ラベル（言語対応） */
export function categoryLabel(id: ModCategory, locale: "ja" | "en"): string {
  const m = categoryMeta(id);
  return locale === "en" ? m.labelEn ?? m.label : m.label;
}

export function categoryMeta(id: ModCategory): CategoryMeta {
  return MOD_CATEGORIES.find((c) => c.id === id) ?? MOD_CATEGORIES[MOD_CATEGORIES.length - 1];
}

export function loaderMeta(id: LoaderId) {
  return LOADERS.find((l) => l.id === id) ?? LOADERS[0];
}
