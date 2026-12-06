"use client";

/**
 * MOD メモの共有リンク。
 *
 * サーバーに何も保存せず、データを丸ごと URL の `#s=` に詰め込む。
 * フラグメント（# 以降）はブラウザからサーバーへ送信されないため、
 * メモの内容がホスティング側のアクセスログにも残らない。
 *
 * 形式: https://mod-memo.vercel.app/#s=<lz-string 圧縮データ>
 */

import LZString from "lz-string";
import type { MemoData, ModEntry, ModPack } from "./types";

/** 共有リンクを生成したときのデータ形式バージョン */
const SHARE_VERSION = 1;

/** 1本のリンクに載せる実用上の上限（文字数） */
export const SHARE_URL_SOFT_LIMIT = 16000;

type SharePayload = {
  v: number;
  /** 参加 MOD の配列（メモの id / 文体をそのまま保持） */
  m: ModEntry[];
  /** 参加パック */
  p: ModPack[];
};

function toShareMod(m: ModEntry): ModEntry {
  /* ローカル専用の状態（導入済み・お気に入り）は相手に押し付けない */
  return { ...m, installed: false, favorite: false };
}

/** JSON → 共有用の文字列（URL の # に載せられる形） */
export function encodeShare(
  data: MemoData,
  opts: { modIds?: string[]; packIds?: string[] } = {}
): string {
  const modIdSet = opts.modIds ? new Set(opts.modIds) : null;
  const packIdSet = opts.packIds ? new Set(opts.packIds) : null;

  const mods = data.mods.filter((m) => (modIdSet ? modIdSet.has(m.id) : true)).map(toShareMod);
  const packs = data.packs.filter((p) => (packIdSet ? packIdSet.has(p.id) : true));

  const payload: SharePayload = { v: SHARE_VERSION, m: mods, p: packs };
  return LZString.compressToEncodedURIComponent(JSON.stringify(payload));
}

/** 共有リンクを組み立てる（本番・プレビューどちらでも現在のオリジンを使う） */
export function buildShareUrl(
  data: MemoData,
  opts: { modIds?: string[]; packIds?: string[] } = {}
): { url: string; modCount: number; packCount: number; tooLong: boolean } {
  const token = encodeShare(data, opts);
  const base =
    typeof window === "undefined"
      ? ""
      : `${window.location.origin}${window.location.pathname}`;
  const url = `${base}#s=${token}`;
  const modCount = opts.modIds ? opts.modIds.length : data.mods.length;
  const packCount = opts.packIds ? opts.packIds.length : data.packs.length;
  return { url, modCount, packCount, tooLong: url.length > SHARE_URL_SOFT_LIMIT };
}

/** 現在の URL から共有データを読み取る（無ければ null） */
export function readShareFromLocation(
  hash?: string
): { mods: ModEntry[]; packs: ModPack[] } | null {
  const h = hash ?? (typeof window === "undefined" ? "" : window.location.hash);
  if (!h) return null;
  const m = /[#&]s=([^&]+)/.exec(h);
  if (!m) return null;
  return decodeShareToken(m[1]);
}

export function decodeShareToken(token: string): { mods: ModEntry[]; packs: ModPack[] } | null {
  try {
    const json = LZString.decompressFromEncodedURIComponent(token);
    if (!json) return null;
    const parsed = JSON.parse(json) as Partial<SharePayload>;
    if (!parsed || typeof parsed !== "object") return null;
    const mods = Array.isArray(parsed.m) ? parsed.m.filter(isModLike) : [];
    const packs = Array.isArray(parsed.p) ? parsed.p.filter(isPackLike) : [];
    if (mods.length === 0 && packs.length === 0) return null;
    return { mods, packs };
  } catch {
    return null;
  }
}

function isModLike(raw: unknown): raw is ModEntry {
  return !!raw && typeof raw === "object" && typeof (raw as ModEntry).id === "string";
}
function isPackLike(raw: unknown): raw is ModPack {
  return !!raw && typeof raw === "object" && typeof (raw as ModPack).id === "string";
}

/** 取り込むときに衝突しない ID に付け替える（既存データは壊さない） */
export function remapIds(
  incoming: { mods: ModEntry[]; packs: ModPack[] },
  existing: MemoData
): { mods: ModEntry[]; packs: ModPack[] } {
  const usedModIds = new Set(existing.mods.map((m) => m.id));
  const usedPackIds = new Set(existing.packs.map((p) => p.id));
  const idMap = new Map<string, string>();
  const stamp = Date.now().toString(36).slice(-5);
  let n = 0;

  const mods = incoming.mods.map((m) => {
    let id = m.id;
    if (usedModIds.has(id)) {
      /* 既に同じ ID がある＝取り込み済み。別物として複製する */
      do {
        n += 1;
        id = `${m.id}-copy${stamp}${n}`;
      } while (usedModIds.has(id));
    }
    usedModIds.add(id);
    idMap.set(m.id, id);
    return { ...m, id };
  });

  const packModIdSet = new Set(mods.map((m) => m.id));
  const existingPackKeys = new Set(
    existing.packs.map((p) => `${p.name}\u0000${p.mcVersion}\u0000${p.loader}`)
  );

  const packs = incoming.packs
    .filter((p) => !usedPackIds.has(p.id) && !existingPackKeys.has(`${p.name}\u0000${p.mcVersion}\u0000${p.loader}`))
    .map((p) => {
    let id = p.id;
    if (usedPackIds.has(id)) {
      let k = 0;
      do {
        k += 1;
        id = `${p.id}-copy${stamp}${k}`;
      } while (usedPackIds.has(id));
    }
    usedPackIds.add(id);
    return {
      ...p,
      id,
      mods: p.mods
        .map((pm) => ({ ...pm, memoModId: idMap.get(pm.memoModId) ?? pm.memoModId }))
        /* 共有対象に含まれていない MOD への参照は落とす */
        .filter((pm) => packModIdSet.has(pm.memoModId)),
    };
  });

  return { mods, packs };
}
