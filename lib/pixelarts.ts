/**
 * マイクラ風ピクセルアート。
 * 各アイテムは 8x8 のグリッドで、文字はパレットのキー。
 * 描画時に CSS の image-rendering: pixelated で拡大する。
 */

export type Palette = Record<string, string>;

export type PixelArt = {
  size: number;
  palette: Palette;
  /** 行の配列。各文字が 1 ピクセル。'.' は透明。 */
  rows: string[];
};

export const ITEM_ART: Record<string, PixelArt> = {
  /** スピーカー（音量オン） */
  "sound-on": {
    size: 8,
    palette: { a: "#eef2f7", b: "#9aa2b0", c: "#5ee65e", d: "#37a337" },
    rows: [
      "...aa...",
      "..aaa...",
      ".aaaa.c.",
      "aaaaa..c",
      "aaaaa.c.",
      "aaaaa..c",
      ".aaaa.c.",
      "..aaa...",
    ],
  },
  /** スピーカー（ミュート） */
  "sound-off": {
    size: 8,
    palette: { a: "#9aa2b0", b: "#6f7787", c: "#e0523f" },
    rows: [
      "...aa...",
      "..aaa...",
      ".aaaa...",
      "aaaaa.b.",
      "aaaaa..c",
      "aaaaa.b.",
      ".aaaa...",
      "..aaa...",
    ],
  },
  /** 検索用の虫眼鏡 */
  magnifier: {
    size: 8,
    palette: { a: "#eef2f7", b: "#b9c2cf", c: "#6f7787", d: "#8b6a3f" },
    rows: [
      ".aabb...",
      "ab..bb..",
      "b....b..",
      "b....b..",
      "b....b..",
      "ab..bb..",
      ".aabb...",
      "...bdcc.",
    ],
  },
  "grass-block": {
    size: 8,
    palette: { g: "#5fa54a", h: "#4a8a38", d: "#7a5a3c", e: "#5f4429" },
    rows: [
      "gghggghg",
      "hggghggh",
      "ghhghhgg",
      "gghgghhh",
      "dedddedd",
      "ddeeddde",
      "edddedde",
      "deddeddd",
    ],
  },
  "dirt": {
    size: 8,
    palette: { d: "#7a5a3c", e: "#5f4429", f: "#8b6a48" },
    rows: [
      "defddedd",
      "eddeedfd",
      "dfddedde",
      "dedfdddd",
      "eddddefd",
      "ddefdded",
      "dedddedd",
      "fdedddef",
    ],
  },
  "oak-log": {
    size: 8,
    palette: { a: "#c8a165", b: "#a67c45", c: "#7d5a30", d: "#5d421f" },
    rows: [
      "abcababc",
      "bcdabcda",
      "cabcdcab",
      "abcababc",
      "bcdabcdc",
      "cabcdcab",
      "abcabcda",
      "bcdabcdb",
    ],
  },
  "plank": {
    size: 8,
    palette: { a: "#c3a06a", b: "#a98551", c: "#8f6d3d" },
    rows: [
      "aaaaaaba",
      "bbbbbbbb",
      "aaaaaaaa",
      "bcaaaaac",
      "aaaaaaaa",
      "bbbbbbbb",
      "aaaaaaca",
      "aaaaaaaa",
    ],
  },
  "cobblestone": {
    size: 8,
    palette: { a: "#9b9b9b", b: "#7d7d7d", c: "#636363", d: "#ababab" },
    rows: [
      "aabbccdd",
      "abbbccda",
      "abcccdda",
      "dbbcccca",
      "dbbbccaa",
      "ddbbcbaa",
      "cddbccaa",
      "ccddbbaa",
    ],
  },
  "furnace": {
    size: 8,
    palette: {
      a: "#8e8e8e",
      b: "#6f6f6f",
      c: "#4f4f4f",
      f: "#ff9d2e",
      g: "#ffcf5e",
    },
    rows: [
      "aaaaaaaa",
      "abbbbbba",
      "abccccba",
      "abbbbbba",
      "abfggfba",
      "abfggfba",
      "abbbbbba",
      "cccccccc",
    ],
  },
  "crafting-table": {
    size: 8,
    palette: {
      a: "#a98551",
      b: "#7d5a30",
      c: "#5d421f",
      d: "#c3a06a",
      e: "#3b2a14",
    },
    rows: [
      "dddddddd",
      "daddddad",
      "dddddddd",
      "eaeaeaae",
      "dddddddd",
      "dbbbbbbd",
      "dbbbbbbd",
      "cccccccc",
    ],
  },
  "wheat": {
    size: 8,
    palette: { a: "#e8c95b", b: "#c9a534", c: "#8f7a24", d: "#6f9c3c" },
    rows: [
      "..aba...",
      ".ab.a...",
      "a...ba..",
      ".ab..a..",
      "..ab.aa.",
      "...ab...",
      "...d....",
      "...d....",
    ],
  },
  "iron-ingot": {
    size: 8,
    palette: { a: "#e2e2e2", b: "#b9b9b9", c: "#8f8f8f" },
    rows: [
      "........",
      "........",
      "..aaaa..",
      ".aaaaaa.",
      "aaaaaaaa",
      "bbbbbbbb",
      "cccccccc",
      "........",
    ],
  },
  "diamond": {
    size: 8,
    palette: { a: "#6ee8e4", b: "#3fc4c1", c: "#2b9c9b", d: "#a6f6f4" },
    rows: [
      "..aaaa..",
      ".adaaaa.",
      "addbaaaa",
      "abbbbaaa",
      ".abbbba.",
      "..abba..",
      "...ab...",
      "........",
    ],
  },
  "redstone": {
    size: 8,
    palette: { a: "#e33c3c", b: "#b02323", c: "#801616" },
    rows: [
      "........",
      "..ab....",
      ".abba...",
      ".bccb.a.",
      "..bcbba.",
      "...babb.",
      "..a..bb.",
      "........",
    ],
  },
  "emerald": {
    size: 8,
    palette: { a: "#5ce08a", b: "#3fbf6f", c: "#2a8c4f", d: "#a8f5c3" },
    rows: [
      "..aaaa..",
      ".adaaaa.",
      "addbaaaa",
      "abbbbaaa",
      ".abbbba.",
      "..abba..",
      "...ab...",
      "........",
    ],
  },
  "book": {
    size: 8,
    palette: { a: "#8a4a2a", b: "#6b341c", c: "#e8e0c8", d: "#c9a534" },
    rows: [
      "abbbbbba",
      "acccccba",
      "acdddcba",
      "acccccba",
      "acdddcba",
      "acccccba",
      "abbbbbba",
      "abbbbbba",
    ],
  },
  "ender-pearl": {
    size: 8,
    palette: { a: "#3fd6c0", b: "#2aa896", c: "#1c7a6d", d: "#a8f5ee" },
    rows: [
      "..abba..",
      ".acddba.",
      "acdddbca",
      "acddbbca",
      "acdbbbca",
      ".acbbca.",
      "..acca..",
      "........",
    ],
  },
  "comparator": {
    size: 8,
    palette: { a: "#d8d8d8", b: "#9b9b9b", c: "#5c5c5c", f: "#3fd6c0" },
    rows: [
      "........",
      "..c..c..",
      "..a..a..",
      ".bbbbbb.",
      ".bffffb.",
      ".bbbbbb.",
      ".cccccc.",
      "........",
    ],
  },
  "blaze-rod": {
    size: 8,
    palette: { a: "#ffd34e", b: "#e8a13c", c: "#b06f1c", d: "#fff0b0" },
    rows: [
      "......ab",
      "....abca",
      "...abca.",
      "..abca..",
      ".abca...",
      "abca....",
      "bca.....",
      "ca......",
    ],
  },
  "piston": {
    size: 8,
    palette: { a: "#c3a06a", b: "#8f6d3d", c: "#9b9b9b", d: "#5c5c5c" },
    rows: [
      "..aaaa..",
      ".abbbba.",
      "aacbbcbb",
      "aacbbcbb",
      "aabbbbba",
      ".abddba.",
      "..adda..",
      "..dddd..",
    ],
  },
  /** 鳥居（和風テーマ） */
  "torii": {
    size: 8,
    palette: { a: "#e0503f", b: "#8f2b20", c: "#3b3f47" },
    rows: [
      "aaaaaaaa",
      "abbbbbba",
      ".aaaaaa.",
      "a.aaaa.a",
      "a.aaaa.a",
      ".a.aa.a.",
      ".a.aa.a.",
      ".a.aa.a.",
    ],
  },
  /** ビル（現代テーマ） */
  "elevator": {
    size: 8,
    palette: { a: "#8b93a3", b: "#5b6270", c: "#ffe27a", d: "#2b303a" },
    rows: [
      "aabbaabb",
      "acdbacdb",
      "acdbacdb",
      "aabbaabb",
      "acdbacdb",
      "acdbacdb",
      "aabbaabb",
      "dddddddd",
    ],
  },
  /** 剣（中世テーマ） */
  "sword": {
    size: 8,
    palette: { a: "#e6ebf3", b: "#9aa3b2", c: "#8a5a2b", d: "#c9a24a" },
    rows: [
      "......ab",
      ".....aba",
      "....aba.",
      "...aba..",
      "d.aba...",
      ".dda....",
      ".c.dd...",
      "c...d...",
    ],
  },
  /** ロケット（宇宙テーマ） */
  "rocket": {
    size: 8,
    palette: { a: "#e6ebf3", b: "#9aa3b2", c: "#ff7a3d", d: "#4aa5e8" },
    rows: [
      "...aa...",
      "..aaaa..",
      "..adda..",
      "..adda..",
      "..aaaa..",
      ".aaaaaa.",
      ".b.aa.b.",
      "...cc...",
    ],
  },
  /** ドクロ（ホラーテーマ） */
  "skull": {
    size: 8,
    palette: { a: "#e9edf2", b: "#b9c0ca", c: "#20242b" },
    rows: [
      "..aaaa..",
      ".aaaaaa.",
      "aaccccaa",
      ".acccca.",
      ".aaaaaa.",
      "..abba..",
      "..baab..",
      "..bbbb..",
    ],
  },
  /** 焚き火（サバイバルテーマ） */
  "campfire": {
    size: 8,
    palette: { a: "#ffcf5a", b: "#ff8a2c", c: "#8a5a2b", d: "#5e3c1c" },
    rows: [
      "....a...",
      "...aba..",
      "..abba..",
      "..abba..",
      ".abbbba.",
      "c.dddd.c",
      "c.dddd.c",
      "cc.dd.cc",
    ],
  },
  /** サイコロ（ランダム探索用） */
  "dice": {
    size: 8,
    palette: { a: "#f7f9fc", b: "#8e97a6", c: "#23262c" },
    rows: [
      ".bbbbbb.",
      "baaaaaab",
      "baacaaab",
      "baacaaab",
      "baaaacab",
      "baaaacab",
      "baaaaaab",
      ".bbbbbb.",
    ],
  },
  /** シャッフル（並べ替え）: 交差する 2 本の矢印 */
  "shuffle": {
    size: 8,
    palette: { a: "#eef7ee", b: "#7ddc7d" },
    rows: [
      "a......a",
      "aa....aa",
      "aaa..aaa",
      "aaaaaaaa",
      "aaaaaaaa",
      "aaa..aaa",
      "aa....aa",
      "a......a",
    ],
  },
  /** ニワトリ（モブ・生物カテゴリ用） */
  "chicken": {
    size: 8,
    palette: { a: "#f4f4ef", b: "#cfd2cf", c: "#e8a13c", d: "#d94f3d" },
    rows: [
      "..dd....",
      "..cb....",
      ".aaab...",
      "aaabab..",
      "aaabab..",
      ".aaab.b.",
      "..aab...",
      "..c.c...",
    ],
  },
  /** リンゴ（食べ物カテゴリ用） */
  "apple": {
    size: 8,
    palette: { a: "#e0503f", b: "#a8302a", c: "#6ee86e", d: "#3f8f3f" },
    rows: [
      "....c...",
      "...cd...",
      "..aaa...",
      ".aaaaa..",
      "abaaaaa.",
      "abaaaaa.",
      "abaaaaa.",
      ".abbba..",
    ],
  },
  "shader": {
    size: 8,
    palette: { a: "#ffe9a0", b: "#ffc84a", c: "#e08f2c", d: "#8fb8ff" },
    rows: [
      "..bbbb..",
      ".baaaab.",
      "baaacdda",
      "baacddab",
      "baacddab",
      "baaacdaa",
      ".baaaab.",
      "..bbbb..",
    ],
  },
};

/** MODカテゴリ → アイコンID */
export const CATEGORY_ICONS: Record<string, string> = {
  optimization: "grass-block",
  qol: "comparator",
  world: "oak-log",
  tech: "furnace",
  magic: "ender-pearl",
  mobs: "chicken",
  adventure: "diamond",
  decoration: "plank",
  food: "apple",
  shader: "shader",
  library: "book",
  misc: "cobblestone",
};

export const GRASS_ART = ITEM_ART["grass-block"];
