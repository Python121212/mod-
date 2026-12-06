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
  | "adventure"
  | "decoration"
  | "shader"
  | "library"
  | "misc";

export type MemoData = {
  version: 1;
  mods: ModEntry[];
};

export type CategoryMeta = {
  id: ModCategory;
  label: string;
  color: string;
  icon: string;
  description: string;
};

export const MOD_CATEGORIES: CategoryMeta[] = [
  {
    id: "optimization",
    label: "最適化",
    color: "#5fa54a",
    icon: "grass-block",
    description: "FPS向上・軽量化",
  },
  {
    id: "qol",
    label: "QoL / 便利",
    color: "#4aa5e8",
    icon: "diamond",
    description: "操作・UI・情報表示",
  },
  {
    id: "world",
    label: "ワールド生成",
    color: "#3fbf6f",
    icon: "oak-log",
    description: "バイオーム・構造物・地形",
  },
  {
    id: "tech",
    label: "工業・テック",
    color: "#e8a13c",
    icon: "furnace",
    description: "機械・自動化・エネルギー",
  },
  {
    id: "magic",
    label: "魔法・魔術",
    color: "#b06fe8",
    icon: "diamond",
    description: "魔法システム・呪文",
  },
  {
    id: "adventure",
    label: "冒険・戦闘",
    color: "#e0503f",
    icon: "redstone",
    description: "ダンジョン・モブ・装備",
  },
  {
    id: "decoration",
    label: "建築・装飾",
    color: "#c3a06a",
    icon: "plank",
    description: "ブロック・家具・内装",
  },
  {
    id: "shader",
    label: "シェーダー",
    color: "#f2c94c",
    icon: "wheat",
    description: "光影・描画",
  },
  {
    id: "library",
    label: "ライブラリ",
    color: "#9b9b9b",
    icon: "cobblestone",
    description: "前提API・依存MOD",
  },
  {
    id: "misc",
    label: "その他",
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

export function categoryMeta(id: ModCategory): CategoryMeta {
  return MOD_CATEGORIES.find((c) => c.id === id) ?? MOD_CATEGORIES[MOD_CATEGORIES.length - 1];
}

export function loaderMeta(id: LoaderId) {
  return LOADERS.find((l) => l.id === id) ?? LOADERS[0];
}
