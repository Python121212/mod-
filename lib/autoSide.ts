import type { ApiProvider } from "./api/types";

/**
 * MOD の「追加先（クライアント / 両方 / サーバー）」を自動判定する。
 *
 * 判定の優先順位:
 *  1. MOD 側が明示しているサイド情報
 *     - Modrinth: client_side / server_side（required / optional / unsupported / unknown）
 *     - CurseForge: サイド情報が無いので下へ
 *  2. 既知MODのデータベース（有名どころは手で定義しておく）
 *  3. 名前・説明・カテゴリ・タグのキーワードから推定
 *
 * 迷ったら "both"（クライアント＋サーバー）に倒す。両方入れておけば
 * 動かないことは少ないため、実用上は安全側の判断になる。
 */

export type AutoSide = "client" | "both" | "server";

export type SideSource = "api" | "known" | "keyword" | "fallback";

export type SideGuess = {
  side: AutoSide;
  /** どうやって決めたか */
  source: SideSource;
  /** 表示用の短い理由 */
  reason: string;
};

/* ------------------------------------------------------------------ */
/* 1. MOD 側のサイド情報                                               */
/* ------------------------------------------------------------------ */

/**
 * Modrinth の client_side / server_side から判定。
 *  - 両方 required/optional → both
 *  - server が unsupported  → client
 *  - client が unsupported  → server
 *  - 片方だけ required でもう片方が optional → 両方入れる方が安全なので both
 */
export function sideFromApi(
  clientSide?: string | null,
  serverSide?: string | null
): SideGuess | null {
  const c = (clientSide ?? "").toLowerCase();
  const s = (serverSide ?? "").toLowerCase();

  /* required / optional = その側で動く、unsupported = その側では動かない。
     unknown や未設定は「情報なし」。片側でも情報が欠けていたら断定せず、
     次の手掛かり（既知MOD・キーワード）に任せる。 */
  const works = (v: string) => v === "required" || v === "optional";

  if (c === "unsupported" && works(s)) {
    return { side: "server", source: "api", reason: "Modrinthの情報：サーバー専用" };
  }
  if (s === "unsupported" && works(c)) {
    return { side: "client", source: "api", reason: "Modrinthの情報：クライアント専用" };
  }
  if (works(c) && works(s)) {
    return { side: "both", source: "api", reason: "Modrinthの情報：両方で動作" };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 2. 既知MODのデータベース                                            */
/* ------------------------------------------------------------------ */

/** クライアント専用（描画・UI・HUD系） */
const CLIENT_ONLY = new Set([
  // 最適化・描画
  "sodium",
  "iris",
  "oculus",
  "optifine",
  "optifabric",
  "embeddium",
  "rubidium",
  "magnesium",
  "lithium", // 元は両対応だが実質クライアント最適化として使われる…→下で both に上書き
  "phosphor",
  "starlight",
  "entityculling",
  "ferritecore",
  "memoryleakfix",
  "krypton",
  "indium",
  "continuity",
  "lambdynamiclights",
  "dynamiclights",
  "wthit",
  "jade",
  "hwyla",
  "theoneprobe",
  "jei",
  "rei",
  "emi",
  "roughlyenoughitems",
  "justenoughitems",
  "appleskin",
  "betterf3",
  "modernfix",
  "sodiumextra",
  "reeses-sodium-options",
  "zoomify",
  "logicalzoom",
  "ok-zoomer",
  "shoulder-surfing-reloaded",
  "notenoughanimations",
  "falling-leaves",
  "visuality",
  "effective",
  "particular",
  "sound-physics-remastered",
  "presence-footsteps",
  "chat-heads",
  "blur",
  "modmenu",
  "trinkets",
  "tooltipfix",
  "toast-control",
  "no-chat-reports",
  "libipn",
  "better-combat",
  "first-person-model",
  "do-a-barrel-roll",
  // シェーダー関連
  "iris-shaders",
  "bsl-shaders",
  "complementary",
  "shrimple",
  "solas-shader",
  "makeup-ultra-fast-shaders",
  // ミニマップ
  "xaeros-minimap",
  "xaeros-world-map",
  "journeymap",
  "voxelmap",
]);

/** サーバー専用（ワールド生成・保護・管理系） */
const SERVER_ONLY = new Set([
  "chunky",
  "chunky-border",
  "spark",
  "clearlag",
  "laggremover",
  "antixray",
  "coreprotect",
  "griefprevention",
  "worldguard",
  "worldedit",
  "fawe",
  "fastasyncworldedit",
  "luckperms",
  "essentialsx",
  "vault",
  "multiverse-core",
  "dynmap",
  "squaremap",
  "bluemap",
  "viaversion",
  "viabackwards",
  "velocity",
  "paper",
  "purpur",
  "terra",
  "tectonic",
  "distant-horizons", // 実は両方だがサーバー側が重い → 下で both
  "carpet",
  "servux",
  "chunky",
  "authlib-injector",
  "discord-srv",
  "discordsrv",
  "plan",
  "geyser",
  "floodgate",
]);

/**
 * 「クライアント専用らしいが実際は両方」のMOD。
 * （サーバー側にも入れると挙動が揃うもの）
 */
const ACTUALLY_BOTH = new Set([
  "lithium",
  "fabric-api",
  "architectury-api",
  "cloth-config",
  "yacl",
  "midnightlib",
  "balm",
  "bookshelf",
  "kubejs",
  "geckolib",
  "citadel",
  "curios",
  "flywheel",
  "registrate",
  "patchouli",
  "cc-tweaked",
  "computercraft",
  "create",
  "distant-horizons",
  "simple-voice-chat",
  "voicechat",
  "plasmo-voice",
  "carry-on",
  "tconstruct",
  "mekanism",
]);

/** 名前を正規化（比較用） */
function norm(v: string): string {
  return v
    .toLowerCase()
    .replace(/\.jar$/, "")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * slug / modId / タイトルから既知MODを探す。
 * 「sodium-fabric-0.5.11」のような形でも先頭一致で拾う。
 */
function lookupKnown(candidates: string[]): { side: AutoSide; key: string } | null {
  for (const raw of candidates) {
    const key = norm(raw);
    if (!key) continue;
    /* 完全一致 → 前方一致（バージョン付きや接尾辞付き） */
    for (const set of [ACTUALLY_BOTH, CLIENT_ONLY, SERVER_ONLY] as const) {
      for (const entry of set) {
        if (key === entry) {
          const side: AutoSide =
            set === ACTUALLY_BOTH ? "both" : set === CLIENT_ONLY ? "client" : "server";
          return { side, key: entry };
        }
      }
    }
    for (const set of [ACTUALLY_BOTH, CLIENT_ONLY, SERVER_ONLY] as const) {
      const hit = [...set].find((entry) => key.startsWith(`${entry}-`) || key.startsWith(entry));
      if (hit) {
        const side: AutoSide =
          set === ACTUALLY_BOTH ? "both" : set === CLIENT_ONLY ? "client" : "server";
        return { side, key: hit };
      }
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 3. キーワード推定                                                   */
/* ------------------------------------------------------------------ */

type Rule = { words: string[]; side: AutoSide; weight: number; label: string };

const RULES: Rule[] = [
  /* --- サーバー専用を示す強い語 --- */
  {
    words: [
      "server-side",
      "server side",
      "serverside",
      "server only",
      "サーバー専用",
      "サーバーサイド",
      "dedicated server",
      "anti-cheat",
      "anticheat",
      "anti xray",
      "antixray",
      "grief",
      "protection",
      "protect",
      "permission",
      "permissions",
      "world guard",
      "worldguard",
      "land claim",
      "claim",
      "economy",
      "plugin",
      "chunk pregenerator",
      "pregenerate",
      "pregeneration",
      "map renderer",
      "web map",
      "dynmap",
      "bluemap",
      "squaremap",
      "proxy",
      "bungee",
      "velocity",
      "bungeecord",
      "discord bridge",
      "chat filter",
    ],
    side: "server",
    weight: 3,
    label: "サーバー管理系",
  },
  /* --- クライアント専用を示す強い語 --- */
  {
    words: [
      "client-side",
      "client side",
      "clientside",
      "client only",
      "クライアント専用",
      "クライアントサイド",
      "hud",
      "gui",
      "ui",
      "shader",
      "shaders",
      "シェーダー",
      "render",
      "rendering",
      "レンダリング",
      "fps",
      "optimi",
      "最適化",
      "performance",
      "graphics",
      "graphic",
      "lighting",
      "texture",
      "textures",
      "resource pack",
      "sound",
      "sounds",
      "audio",
      "minimap",
      "ミニマップ",
      "map mod",
      "zoom",
      "camera",
      "first person",
      "third person",
      "animation",
      "animations",
      "cape",
      "skin",
      "cosmetic",
      "tooltip",
      "inventory viewer",
      "recipe viewer",
      "jei",
      "rei",
      "emi",
      "waila",
      "wthit",
      "jade",
      "toast",
      "chat",
      "screenshot",
      "fov",
      "gamma",
      "brightness",
      "motion blur",
      "particle",
      "particles",
      "fog",
      "culling",
      "entity culling",
      "memory",
      "keybind",
      "keybinding",
      "hotbar",
      "crosshair",
      "water",
      "wave",
    ],
    side: "client",
    weight: 2,
    label: "見た目・UI・描画系",
  },
  /* --- 両方を示す語（ワールドの中身を変えるもの） --- */
  {
    words: [
      "world generation",
      "worldgen",
      "ワールド生成",
      "biome",
      "biomes",
      "dimension",
      "dimensions",
      "generate",
      "structures",
      "structure",
      "ore",
      "ores",
      "mob",
      "mobs",
      "entity",
      "entities",
      "spawn",
      "spawning",
      "recipe",
      "recipes",
      "item",
      "items",
      "block",
      "blocks",
      "machine",
      "machines",
      "tech",
      "technology",
      "magic",
      "spell",
      "quest",
      "quests",
      "progression",
      "gameplay",
      "survival",
      "storage",
      "pipe",
      "pipes",
      "energy",
      "power",
      "farm",
      "farming",
      "agriculture",
      "enchant",
      "enchanting",
      "equipment",
      "armor",
      "weapon",
      "weapons",
      "tool",
      "tools",
      "crafting",
      "craft",
      "food",
      "cooking",
      "building",
      "decoration",
      "decorative",
      "furniture",
      "light",
      "voice chat",
      "voice",
      "server side friendly",
      "multiplayer",
      "同期",
      "両方",
    ],
    side: "both",
    weight: 1,
    label: "ワールド・ゲーム内容系",
  },
];

function keywordGuess(text: string): SideGuess | null {
  const t = text.toLowerCase();
  const scores: Record<AutoSide, number> = { client: 0, both: 0, server: 0 };
  const labels: Record<AutoSide, string[]> = { client: [], both: [], server: [] };

  for (const rule of RULES) {
    for (const w of rule.words) {
      if (!t.includes(w)) continue;
      scores[rule.side] += rule.weight;
      if (!labels[rule.side].includes(rule.label)) labels[rule.side].push(rule.label);
      break; // 1ルールにつき1回だけ加点
    }
  }

  const ranked = (Object.entries(scores) as [AutoSide, number][])
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);

  if (ranked.length === 0) return null;

  const [side, score] = ranked[0];
  /* 「両方」の語が少しでも出ていて、他が僅差なら both に寄せる */
  if (side !== "both" && scores.both > 0 && score - scores.both <= 1) {
    return { side: "both", source: "keyword", reason: "ワールド・ゲーム内容系のMOD" };
  }

  return {
    side,
    source: "keyword",
    reason: `${labels[side].slice(0, 2).join("・")}のMOD`,
  };
}

/* ------------------------------------------------------------------ */
/* まとめ                                                              */
/* ------------------------------------------------------------------ */

export type SideGuessInput = {
  /** 配布元 */
  provider?: ApiProvider;
  /** slug / project id */
  modId?: string;
  /** 表示名 */
  title?: string;
  /** 説明文 */
  summary?: string;
  /** カテゴリ・タグ */
  tags?: string[];
  /** カテゴリID（memo のカテゴリ） */
  category?: string;
  /** Modrinth: client_side */
  clientSide?: string | null;
  /** Modrinth: server_side */
  serverSide?: string | null;
};

/**
 * MODの追加先を判定する。
 * 情報が薄いときは "both" を返す（安全側）。
 */
export function guessPackSide(input: SideGuessInput): SideGuess {
  /* 1. MOD側のサイド情報を最優先 */
  const byApi = sideFromApi(input.clientSide, input.serverSide);
  if (byApi) {
    /* ただし API が both と言っても、実質クライアント専用の有名MODは
       サーバーに入れても無害なので both のまま（クライアント側に必ず入る） */
    return byApi;
  }

  /* 2. 既知MOD */
  const known = lookupKnown([
    input.modId ?? "",
    input.title ?? "",
    `${input.modId ?? ""}-${input.title ?? ""}`,
  ]);
  if (known) {
    const label =
      known.side === "client"
        ? "クライアント専用の定番MOD"
        : known.side === "server"
          ? "サーバー専用の定番MOD"
          : "両方に入れる定番MOD";
    return { side: known.side, source: "known", reason: label };
  }

  /* 3. キーワード */
  const text = [input.title, input.summary, input.modId, (input.tags ?? []).join(" ")]
    .filter(Boolean)
    .join(" ");
  const byKeyword = keywordGuess(text);
  if (byKeyword) return byKeyword;

  /* 4. カテゴリだけでも手掛かりにする */
  if (input.category === "shader") {
    return { side: "client", source: "keyword", reason: "シェーダーはクライアント専用" };
  }
  if (input.category === "optimization") {
    return { side: "client", source: "keyword", reason: "最適化MODはクライアント向け" };
  }
  if (input.category === "library") {
    return { side: "both", source: "keyword", reason: "ライブラリは両方で必要" };
  }

  /* 5. 何も分からない → 両方（安全側） */
  return { side: "both", source: "fallback", reason: "情報が少ないため両方に設定" };
}

/** 表示用ラベル */
export const AUTO_SIDE_LABEL: Record<AutoSide, string> = {
  client: "クライアント",
  both: "両方",
  server: "サーバー",
};
