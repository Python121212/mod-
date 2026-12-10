/**
 * MOD 説明文の翻訳を「日本語として読める」ようにする後処理。
 *
 * 機械翻訳（Google など）は MOD 名や専門用語まで訳してしまい、
 *   Sodium → ナトリウム / Create → 作成する / JEI → ジェイ
 * のような「翻訳っぽい」単語になる。ここでは
 *   1. MOD名・ローダー名・ゲーム用語を訳させないよう原文側で保護（[[1]] 形式）
 *   2. 訳文に残った固有名詞を元の表記へ戻す
 *   3. よくある直訳くささ（日本語として不自然な言い回し）を言い換える
 * を行う。外部APIは使わないので失敗しない。
 */

/** MOD名・固有名詞 → 訳してほしくないので原文で置き換える語 */
export const KEEP_TERMS: string[] = [
  /* ローダー / ツール */
  "Fabric", "Forge", "NeoForge", "Quilt", "OptiFine", "Iris", "Sodium", "Lithium",
  "Embeddium", "Rubidium", "OptiFine", "JEI", "REI", "EMI", "Create", "KubeJS",
  "Patchouli", "Curios", "GeckoLib", "Architectury", "Cloth Config", "Mod Menu",
  "JourneyMap", "Xaero's", "Waystones", "Sophisticated Backpacks", "Farmer's Delight",
  "Terralith", "Biomes O' Plenty", "Oh The Biomes You'll Go", "Twilight Forest",
  "Mekanism", "Thermal Expansion", "Botania", "Ars Nouveau", "Occultism",
  "Blood Magic", "Apotheosis", "MineColonies", "Immersive Engineering",
  "Applied Energistics", "Refined Storage", "Tinkers' Construct", "Silent Gear",
  "Simply Swords", "Epic Fight", "Better Combat", "First Person Model",
  "Distant Horizons", "Bobby", "VulkanMod", "Dungeons and Taverns",
  "Towns and Towers", "YUNG's", "When Dungeons Arise", "ChoiceTheorem",
  "Serene Seasons", "Cold Sweat", "AppleSkin", "Jade", "WTHIT",
  "Mouse Tweaks", "Inventory Sorter", "Controlling", "Searchables",
  "Konkrete", "Iceberg", "Puzzles Lib", "Yacl", "Fzzy Config", "MidnightLib",
  "Forge Config API Port", "Cristel Lib", "Lithostitched", "Resourceful Lib",
  "Balm", "Corgilib", "Collective", "GlitchCore", "TerraBlender", "Cupboard",
  "Sinytra Connector", "AAAParticles", "FerriteCore", "Krypton", "LazyDFU",
  "Memory Leak Fix", "ModernFix", "EntityCulling", "ImmediatelyFast",
  "Fast Suite", "Canary", "Radium", "Debugify", "Not Enough Animations",
  "Sound Physics", "Presence Footsteps", "Falling Leaves", "Visuality",
  "Ambient Sounds", "Dynamic Surroundings", "Serene Lanterns",
  /* 配布元・サイト */
  "Modrinth", "CurseForge", "Minecraft", "Minecraft Forge", "Mojang", "GitHub",
  "Discord", "Patreon", "Ko-fi", "Forgejo", "GitLab", "Modpack", "Modpacks",
  "Java", "Fabric API", "Quilted Fabric API",
];

/**
 * 普通の英単語と綴りが同じなので、大文字で始まるときだけ保護する語。
 * （"create a world" の create は動詞、Create は工業MOD）
 */
const CASE_SENSITIVE_ONLY = new Set([
  "Create", "Fabric", "Quilt", "Forge", "Iris", "Jade", "Balm", "Canary",
  "Collective", "Cupboard", "Iceberg", "Bobby", "AppleSkin", "Patchouli",
  "Curios", "Botania", "Occultism", "Apotheosis", "Radium", "Top",
]);

/** 訳文に出てくる「翻訳っぽい」直訳を自然な日本語へ */
const PHRASE_FIXES: [RegExp, string][] = [
  /* MOD / ゲーム用語 */
  [/MOD\s*パック/gi, "MODパック"],
  [/MOD\s*ローダー/gi, "MODローダー"],
  [/\bMod\s*ローダー\b/g, "MODローダー"],
  [/\bmod\s*ローダー\b/g, "MODローダー"],
  [/\bModpack\b/g, "MODパック"],
  [/\bmodpack\b/g, "MODパック"],
  [/クライアント\s*側/g, "クライアント側"],
  [/サーバー\s*側/g, "サーバー側"],
  [/レンダリング\s*エンジン/g, "描画エンジン"],
  [/グラフィカルな問題/g, "描画の問題"],
  [/グラフィックの問題/g, "描画の問題"],
  [/グラフィカル/g, "描画"],
  [/レシピ\s*ビューア/g, "レシピ画面"],
  [/ビューア/g, "画面"],
  [/テクニックMOD/g, "テック系MOD"],
  [/テクニカルMOD/g, "テック系MOD"],
  [/リソース\s*パック/g, "リソースパック"],
  [/データ\s*パック/g, "データパック"],
  [/テクスチャ\s*パック/g, "テクスチャパック"],
  [/ワールド\s*生成/g, "ワールド生成"],
  [/バイオーム\s*生成/g, "バイオーム生成"],
  [/ダンジョン\s*生成/g, "ダンジョン生成"],
  [/クラフト\s*レシピ/g, "クラフトレシピ"],
  [/レシピ\s*ブック/g, "レシピブック"],
  [/インベントリ\s*管理/g, "インベントリ整理"],
  [/パフォーマンス\s*の?\s*向上/g, "パフォーマンス向上"],

  /* 動詞・言い回し（直訳くさい順） */
  [/[\u4e00-\u9faf]ことができる/g, "できる"],
  [/[\u4e00-\u9faf]ことができ、/g, "でき、"],
  [/させることができます/g, "させます"],
  [/させることができる/g, "させられます"],
  [/[\u4e00-\u9faf]ことができます/g, "できます"],
  [/[\u4e00-\u9faf]ことが可能です/g, "できます"],
  [/することができます/g, "できます"],
  [/することが可能です/g, "できます"],
  [/することができ、/g, "でき、"],
  [/することができます。/g, "できます。"],
  [/を行うことができます/g, "できます"],
  [/を行うことができ/g, "でき"],
  [/を提供します/g, "を追加します"],
  [/を提供する/g, "を追加する"],
  [/を提供しています/g, "を追加します"],
  [/を可能にします/g, "できるようにします"],
  [/を可能にする/g, "できるようにする"],
  [/することを可能にします/g, "できるようにします"],
  [/されていることを確認してください/g, "されているか確認してください"],
  [/してください/g, "してください"],
  [/に含まれています/g, "が入っています"],
  [/を含んでいます/g, "が入っています"],
  [/に基づいています/g, "をベースにしています"],
  [/に基づいて/g, "をもとに"],
  [/をはじめとする/g, "などの"],
  [/といった/g, "などの"],
  [/などなど/g, "など"],
  [/と言っても過言ではありません/g, ""],
  [/をご覧ください/g, "を見てください"],
  [/を参照してください/g, "を見てください"],
  [/を参照/g, "を確認"],
  [/することが推奨されています/g, "するのがおすすめです"],
  [/が推奨されています/g, "がおすすめです"],
  [/は推奨されません/g, "はおすすめしません"],
  [/(\w+)が付属しています/g, "$1も同梱されています"],
  [/が必要です/g, "が必要です"],
  [/このMODは/g, "このMODは"],
  [/このmodは/g, "このMODは"],
  [/のmodは/gi, "のMODは"],
  [/\bmods?\b/gi, "MOD"],
  [/\bMods?\b/g, "MOD"],
];

/** 訳文に残りがちな「カタカナになった固有名詞」 → 元の表記 */
const PROPER_NOUN_FIXES: [RegExp, string][] = [
  [/ナトリウム|ソディウム|ソジウム|ソデウム/g, "Sodium"],
  [/リチウム/g, "Lithium"],
  [/クリエイト|クリエート/g, "Create"],
  [/ファブリック|ファブリク/g, "Fabric"],
  [/ネオフォージ|ネオ・フォージ/g, "NeoForge"],
  [/クイルト?/g, "Quilt"],
  [/モドリン(?:ズ|ス|ツ|ト)/g, "Modrinth"],
  [/モドリン(?!グ)/g, "Modrinth"],
  [/カースフォージ|カース・フォージ/g, "CurseForge"],
  [/マイクラフト/g, "Minecraft"],
  [/マインクラフト/g, "Minecraft"],
  [/モジャング/g, "Mojang"],
  [/アイリス|イリス/g, "Iris"],
  [/ジェイイーアイ|ジェイ・イー・アイ/g, "JEI"],
  [/ジェイアイ|ジェイ・アイ/g, "JEI"],
  [/ディスクールド|ディスコード/g, "Discord"],
  [/ギットハブ/g, "GitHub"],
  [/パトロン/g, "Patreon"],
  [/ジャーニーマップ/g, "JourneyMap"],
  [/タウンズ?・?アンド・?タワーズ/g, "Towns and Towers"],
  [/ダンジョンズ・アンド・タバーンズ/g, "Dungeons and Taverns"],
];

/**
 * 訳し漏れたごく普通の英語（接続詞・前置詞・動詞）。
 * ここに載っている語は「専門用語」ではないので、残っていたら日本語に置き換える。
 * 長い語から順に当てる（"which" を "wh" より先に等）。
 */
const LEFTOVER_WORDS: [RegExp, string][] = [
  [/\bwhich\b/gi, "は"],
  [/\bthat\b/gi, ""],
  [/\bwith\b/gi, "と"],
  [/\band\b/gi, "と"],
  [/\bfor\b/gi, "向けの"],
  [/\bthe\b/gi, ""],
  [/\ba\b/gi, ""],
  [/\ban\b/gi, ""],
  [/\bof\b/gi, "の"],
  [/\bto\b/gi, ""],
  [/\bin\b/gi, ""],
  [/\bon\b/gi, ""],
  [/\bis\b/gi, "は"],
  [/\bare\b/gi, "は"],
  [/\bit\b/gi, "これ"],
  [/\bthis\b/gi, "この"],
  [/\bthese\b/gi, "これらの"],
  [/\bfrom\b/gi, "から"],
  [/\byou\b/gi, "あなた"],
  [/\byour\b/gi, "あなたの"],
  [/\bcan\b/gi, "できます"],
  [/\bwill\b/gi, ""],
  [/\bnot\b/gi, "ない"],
  [/\bif\b/gi, "もし"],
  [/\bor\b/gi, "または"],
  [/\bby\b/gi, ""],
  [/\bas\b/gi, "として"],
  [/\bat\b/gi, ""],
  [/\bwhen\b/gi, "とき"],
  [/\bwhile\b/gi, "しながら"],
  [/\bany\b/gi, "どの"],
  [/\ball\b/gi, "すべての"],
  [/\bmay\b/gi, ""],
  [/\bmight\b/gi, ""],
  [/\bshould\b/gi, ""],
  [/\bwould\b/gi, ""],
  [/\bhas\b/gi, "は"],
  [/\bhave\b/gi, "は"],
  [/\bbe\b/gi, ""],
  [/\bwas\b/gi, "は"],
  [/\bwere\b/gi, "は"],
];

/** 文末が「〜です。〜です。」と続いて単調になるところを軽く整える */
function smoothSentenceEndings(s: string): string {
  return s
    .replace(/。\s*。+/g, "。")
    .replace(/、\s*、+/g, "、")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^[ \t]+/gm, "");
}

/**
 * 原文を「訳してほしくない語」で保護する。
 * Google 翻訳は [[1]] のような角括弧トークンをそのまま残すことが多いので、
 * 訳文から元へ戻すときに使う。
 */
export function protectTerms(text: string): { text: string; terms: string[] } {
  const terms: string[] = [];
  let out = text;
  const put = (re: RegExp, term: string) => {
    out = out.replace(re, () => {
      terms.push(term);
      return `[[${terms.length - 1}]]`;
    });
  };
  /* 長い語から先に置換（"Cloth Config" を "Config" より先に） */
  const sorted = [...new Set(KEEP_TERMS)].sort((a, b) => b.length - a.length);
  for (const term of sorted) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    /* 大文字小文字を区別して探す（ふつうの書き方） */
    const exact = new RegExp(`\\b${escaped}\\b`, "g");
    if (exact.test(out)) {
      put(new RegExp(`\\b${escaped}\\b`, "g"), term);
      continue;
    }
    /* 大文字小文字違い（sodium / SODIUM）も保護する。
       ただし普通の英単語と衝突する語・短すぎる語は対象外 */
    if (CASE_SENSITIVE_ONLY.has(term) || term.length < 5) continue;
    const loose = new RegExp(`\\b${escaped}\\b`, "gi");
    if (loose.test(out)) put(new RegExp(`\\b${escaped}\\b`, "gi"), term);
  }
  return { text: out, terms };
}

/** 訳文の [[n]] トークンを元の語へ戻す（翻訳で崩れた表記も許容） */
export function restoreTerms(text: string, terms: string[]): string {
  return text.replace(/\[\[\s*(\d+)\s*\]\]/g, (m, n: string) => terms[Number(n)] ?? m);
}

/** 訳文全体を自然な日本語に寄せる */
export function polishJapanese(text: string): string {
  let s = text;
  for (const [re, to] of PHRASE_FIXES) s = s.replace(re, to);
  for (const [re, to] of PROPER_NOUN_FIXES) s = s.replace(re, to);
  /* 機械翻訳はカタカナ語間に空白を入れることが多い（レンダリング エンジン） */
  s = s.replace(/([\u3040-\u30ff\u4e00-\u9faf])\s+([\u3040-\u30ff\u4e00-\u9faf])/g, "$1$2");
  /* 訳し漏れの英語が多く残っているときだけ、ごく普通の語を日本語にする
     （専門用語まで消さないよう、残存率が高いとき＝明らかに失敗した訳だけ対象） */
  const latin = (s.match(/[A-Za-z]{2,}/g) ?? []).length;
  const words = (s.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) ?? []).length;
  if (latin > 3 && words < latin * 3) {
    for (const [re, to] of LEFTOVER_WORDS) s = s.replace(re, to);
    s = s.replace(/[ \t]{2,}/g, " ").replace(/^[ \t]+/gm, "");
  }
  s = smoothSentenceEndings(s);
  /* 行頭の「・」の前後の空白をそろえる（Markdown の箇条書きを引き継ぐ） */
  s = s.replace(/^・\s*/gm, "・");
  /* 固有名詞の前後に残った不要な空白を詰める（"Sodium は" → "Sodiumは"） */
  s = s.replace(/([\u3040-\u30ff\u4e00-\u9faf])\s+([A-Za-z])/g, "$1$2");
  s = s.replace(/([A-Za-z])\s+([\u3040-\u30ff\u4e00-\u9faf])/g, "$1$2");
  return s.trim();
}

/**
 * 訳文が「ほぼ英語のまま」「MOD名だけ」など明らかに失敗しているか。
 * 失敗していたら原文を出す方がましなので、UI 側はこれを見て切り替える。
 */
export function looksUntranslated(source: string, translated: string): boolean {
  if (!translated.trim()) return true;
  const jp = (translated.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) ?? []).length;
  const alpha = (translated.match(/[A-Za-z]/g) ?? []).length;
  /* 日本語が極端に少ない（英字の 1 割未満）＝ほとんど訳されていない */
  if (jp === 0 && alpha > 0) return true;
  if (alpha > 0 && jp / alpha < 0.1) return true;
  /* 原文とほぼ同じ文字列 */
  if (translated.trim() === source.trim()) return true;
  return false;
}

/** 原文保護 → （API）→ 復元 → 自然な日本語化 をまとめて行う */
export function finalizeTranslation(source: string, rawTranslated: string, terms: string[]): string {
  const restored = restoreTerms(rawTranslated, terms);
  const polished = polishJapanese(restored);
  return looksUntranslated(source, polished) ? "" : polished;
}
