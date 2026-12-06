import type { MemoData, ModEntry } from "./types";

const now = new Date("2026-12-01T12:00:00.000Z").toISOString();

function mod(partial: Omit<ModEntry, "createdAt" | "updatedAt">): ModEntry {
  return { createdAt: now, updatedAt: now, ...partial };
}

/**
 * サンプル MOD（本番の初期データではない）。
 * 初回表示は空で、ユーザーが「サンプルを読み込む」を押したときだけ使う。
 * 過去バージョンが自動でこのデータを保存してしまった端末を掃除するため、
 * サンプル固有の ID 一覧もエクスポートする。
 */
export const SAMPLE_MOD_IDS: string[] = [
  "m-sodium",
  "m-iris",
  "m-jei",
  "m-create",
  "m-terralith",
  "m-fabric-api",
  "m-lithium",
  "m-jade",
  "m-waystones",
  "m-botania",
];

export const SAMPLE_MODS: ModEntry[] = [
  mod({
    id: "m-sodium",
    name: "Sodium",
    modId: "sodium",
    loader: ["fabric", "quilt", "neoforge"],
    mcVersions: ["1.21.5", "1.21.4", "1.20.6", "1.20.1"],
    category: "optimization",
    summary: "Fabric 最強の描画最適化。FPS が大きく伸びる。",
    memo:
      "Sodium は描画エンジンを書き直して GPU 負荷を大幅に削減する。OptiFine と違いシェーダーは標準非対応だが、Iris と組み合わせればシェーダーも使える。設定は Video Settings から。Chunk Builder Threads を CPU コア数に合わせると良い。",
    dependencies: ["fabric-api"],
    compatible: ["iris", "lithium", "mod-menu", "reeses-sodium-options"],
    conflicts: ["optifine"],
    links: [
      { label: "Modrinth", url: "https://modrinth.com/mod/sodium" },
      { label: "CurseForge", url: "https://www.curseforge.com/minecraft/mc-mods/sodium" },
    ],
    installed: true,
    favorite: true,
    config: "Graphics: Fancy / Chunk Builder Threads: 4 / Smooth Lighting: 最大",
    tags: ["fps", "描画", "軽量化"],
  }),
  mod({
    id: "m-iris",
    name: "Iris Shaders",
    modId: "iris",
    loader: ["fabric", "quilt", "neoforge"],
    mcVersions: ["1.21.5", "1.21.4", "1.20.6", "1.20.1"],
    category: "shader",
    summary: "Sodium と併用できるシェーダーローダー。",
    memo:
      "OptiFine 互換のシェーダーパック（BSL / Complementary など）を読み込める。Sodium と完全統合されているので、シェーダーONでも軽い。パックはメインメニューの Shader Packs から。",
    dependencies: ["sodium"],
    compatible: ["sodium", "indium"],
    conflicts: ["optifine"],
    links: [
      { label: "Modrinth", url: "https://modrinth.com/mod/iris" },
      { label: "CurseForge", url: "https://www.curseforge.com/minecraft/mc-mods/iris-shaders" },
    ],
    installed: true,
    favorite: true,
    config: "Shader Pack: Complementary Reimagined / Shadow Res: 1024x",
    tags: ["シェーダー", "光影"],
  }),
  mod({
    id: "m-fabric-api",
    name: "Fabric API",
    modId: "fabric-api",
    loader: ["fabric", "quilt"],
    mcVersions: ["1.21.5", "1.21.4", "1.20.6", "1.20.1"],
    category: "library",
    summary: "Fabric 系 MOD のほぼ必須前提。",
    memo:
      "多くの Fabric MOD が依存している基盤 API。必ず入れておく。バージョンはゲーム本体と完全一致させる必要がある。",
    dependencies: [],
    compatible: [],
    conflicts: [],
    links: [{ label: "Modrinth", url: "https://modrinth.com/mod/fabric-api" }],
    installed: true,
    favorite: false,
    config: "ゲームバージョンと完全一致で選ぶ",
    tags: ["必須", "前提"],
  }),
  mod({
    id: "m-lithium",
    name: "Lithium",
    modId: "lithium",
    loader: ["fabric", "quilt"],
    mcVersions: ["1.21.5", "1.21.4", "1.20.6", "1.20.1"],
    category: "optimization",
    summary: "ゲームロジック（AI・物理）を最適化。",
    memo:
      "モブ AI、ブロック更新、流体、エンティティ処理などを最適化。描画よりサーバー/シングル側の TPS 改善寄り。Sodium と併用が基本。",
    dependencies: ["fabric-api"],
    compatible: ["sodium", "ferrite-core", "krypton"],
    conflicts: [],
    links: [{ label: "Modrinth", url: "https://modrinth.com/mod/lithium" }],
    installed: true,
    favorite: false,
    config: "",
    tags: ["tps", "最適化"],
  }),
  mod({
    id: "m-jei",
    name: "Just Enough Items (JEI)",
    modId: "jei",
    loader: ["forge", "neoforge", "fabric"],
    mcVersions: ["1.21.5", "1.21.4", "1.20.6", "1.20.1"],
    category: "qol",
    summary: "レシピ検索の定番。R でレシピ、U で用途。",
    memo:
      "インベントリ横にアイテムリストが表示され、R キーでレシピ・U キーで用途を確認できる。MOD 製のアイテムも検索可能。中国語/日本語のアイテム名でも検索できる。REI との併用は不可。",
    dependencies: [],
    compatible: ["appleskin", "wthit"],
    conflicts: ["roughly-enough-items"],
    links: [
      { label: "CurseForge", url: "https://www.curseforge.com/minecraft/mc-mods/jei" },
      { label: "Modrinth", url: "https://modrinth.com/mod/jei" },
    ],
    installed: true,
    favorite: true,
    config: "Cheat Mode: 無効 / リスト幅: 標準",
    tags: ["レシピ", "検索"],
  }),
  mod({
    id: "m-jade",
    name: "Jade",
    modId: "jade",
    loader: ["fabric", "forge", "neoforge"],
    mcVersions: ["1.21.5", "1.21.4", "1.20.6", "1.20.1"],
    category: "qol",
    summary: "見ているブロック/モブの情報を表示。",
    memo:
      "WAILA 系。ブロック名、収穫具合、成長段階、モブの体力などを画面上部に表示。ID 表示が便利なので建築前にブロック ID を確認できる。",
    dependencies: [],
    compatible: ["jei"],
    conflicts: [],
    links: [{ label: "Modrinth", url: "https://modrinth.com/mod/jade" }],
    installed: true,
    favorite: false,
    config: "表示位置: 画面上部中央",
    tags: ["UI", "情報表示"],
  }),
  mod({
    id: "m-create",
    name: "Create",
    modId: "create",
    loader: ["forge", "neoforge", "fabric"],
    mcVersions: ["1.21.1", "1.20.1"],
    category: "tech",
    summary: "歯車・回転力で動く蒸気機関系工業MOD。",
    memo:
      "テック系の代名詞。歯車・シャフト・ベルト・クレーンなどで自動化工場を作る。見た目もおしゃれで建築向き。1.21.1 では NeoForge 版が主流。\n\n最初の手順: Andesite Alloy を作る → Shaft/Cogwheel → Water Wheel で回転力確保。",
    dependencies: [],
    compatible: ["jei", "createaddition", "create-deco"],
    conflicts: [],
    links: [
      { label: "CurseForge", url: "https://www.curseforge.com/minecraft/mc-mods/create" },
      { label: "Modrinth", url: "https://modrinth.com/mod/create" },
    ],
    installed: false,
    favorite: true,
    config: "NeoForge 1.21.1 版を使う予定",
    tags: ["工業", "自動化", "NeoForge"],
  }),
  mod({
    id: "m-waystones",
    name: "Waystones",
    modId: "waystones",
    loader: ["forge", "neoforge", "fabric"],
    mcVersions: ["1.21.1", "1.20.1"],
    category: "qol",
    summary: "村などに置けるファストトラベル拠点。",
    memo:
      "Waystone ブロックを設置すると、ワープ地点として登録される。村に生成されることもある。Warp Stone アイテムでどこからでも帰還可能。\n\nサーバーで使う場合はチャージ（XP コスト）設定を確認。",
    dependencies: ["balm"],
    compatible: ["jei"],
    conflicts: [],
    links: [{ label: "Modrinth", url: "https://modrinth.com/mod/waystones" }],
    installed: false,
    favorite: false,
    config: "",
    tags: ["移動", "ワープ"],
  }),
  mod({
    id: "m-botania",
    name: "Botania",
    modId: "botania",
    loader: ["forge", "neoforge"],
    mcVersions: ["1.20.1", "1.19.2"],
    category: "magic",
    summary: "花とマナで動く自然派魔法MOD。",
    memo:
      "花からマナを生成し、マナを使って様々な機能を実現する。テックと魔法の中間のような設計。Lexica Botania という解説本がゲーム内で読めるので導入必須級。\n\n序盤は Daybloom + 花の土台でマナ生成から。",
    dependencies: ["patchouli"],
    compatible: ["jei"],
    conflicts: [],
    links: [{ label: "CurseForge", url: "https://www.curseforge.com/minecraft/mc-mods/botania" }],
    installed: false,
    favorite: false,
    config: "",
    tags: ["魔法", "マナ"],
  }),
  mod({
    id: "m-terralith",
    name: "Terralith",
    modId: "terralith",
    loader: ["fabric", "neoforge", "forge"],
    mcVersions: ["1.21.5", "1.21.4", "1.20.1"],
    category: "world",
    summary: "バニラの雰囲気を保った地形生成拡張。",
    memo:
      "90以上の新バイオームを追加。ワールド生成は vanillaworld の置き換えではなく追加なので、既存ワールドでも未生成チャンクに適用可能。Tectonic と併用すると山がよりダイナミックに。",
    dependencies: [],
    compatible: ["tectonic", "incendium", "nullscape"],
    conflicts: [],
    links: [{ label: "Modrinth", url: "https://modrinth.com/mod/terralith" }],
    installed: false,
    favorite: true,
    config: "",
    tags: ["バイオーム", "地形"],
  }),
];

export const SAMPLE_DATA: MemoData = {
  version: 2,
  mods: SAMPLE_MODS,
  packs: [
    {
      id: "pack-sample-fabric",
      name: "Fabric 軽量化パック",
      description: "1.21.4 向けの軽量化セット。クライアントは Sodium/Iris、サーバーは Lithium。",
      mcVersion: "1.21.4",
      loader: "fabric",
      createdAt: now,
      updatedAt: now,
      mods: [
        { memoModId: "m-sodium", side: "client", required: true },
        { memoModId: "m-iris", side: "client", required: false },
        { memoModId: "m-lithium", side: "both", required: true },
        { memoModId: "m-fabric-api", side: "both", required: true },
        { memoModId: "m-jade", side: "client", required: false },
      ],
    },
  ],
};

/** 互換用の別名（既存コードが参照していても壊さない） */
export const SEED_MODS = SAMPLE_MODS;
export const SEED_DATA = SAMPLE_DATA;
