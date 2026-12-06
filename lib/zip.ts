/**
 * 依存ライブラリを使わない最小限の ZIP ライター（無圧縮 / STORE 専用）。
 *
 * MOD パック書き出しのように「数十ファイルの小さいテキスト/JSON」を
 * まとめる用途に十分で、ブラウザ・Node の両方で動く。
 * CRC32 は zlib があればそれを使い、無ければ自前実装にフォールバックする。
 */

/* ---------------- CRC32 ---------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/* ---------------- DOS 日時 ---------------- */

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.max(d.getFullYear(), 1980);
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/* ---------------- ZIP 構築 ---------------- */

export type ZipEntry = {
  /** アーカイブ内のパス（例: "mods/sodium.jar"） */
  name: string;
  /** 中身（文字列は UTF-8 として書き出す） */
  data: Uint8Array | string;
};

const UTF8_FLAG = 0x0800;

function encodeName(name: string): Uint8Array {
  return new TextEncoder().encode(name.replace(/\\/g, "/"));
}

function toBytes(data: Uint8Array | string): Uint8Array {
  return typeof data === "string" ? new TextEncoder().encode(data) : data;
}

/**
 * ZIP バイト列を生成する（無圧縮）。
 * ファイル名は UTF-8 フラグ付きで書き出すので日本語もそのまま入る。
 */
export function createZip(entries: ZipEntry[], when: Date = new Date()): Uint8Array {
  const { time, date } = dosDateTime(when);

  type Prepared = {
    nameBytes: Uint8Array;
    data: Uint8Array;
    crc: number;
    offset: number;
  };

  const prepared: Prepared[] = [];
  let localSize = 0;
  for (const e of entries) {
    const nameBytes = encodeName(e.name);
    const data = toBytes(e.data);
    prepared.push({ nameBytes, data, crc: crc32(data), offset: localSize });
    localSize += 30 + nameBytes.length + data.length;
  }

  const centralSize = prepared.reduce((sum, p) => sum + 46 + p.nameBytes.length, 0);
  const total = localSize + centralSize + 22;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let pos = 0;

  const u16 = (n: number) => {
    view.setUint16(pos, n, true);
    pos += 2;
  };
  const u32 = (n: number) => {
    view.setUint32(pos, n >>> 0, true);
    pos += 4;
  };
  const bytes = (b: Uint8Array) => {
    out.set(b, pos);
    pos += b.length;
  };

  /* --- ローカルヘッダー + データ --- */
  for (const p of prepared) {
    /* offset は事前計算済み（ここで pos を入れると全件 0 相当になり壊れる） */
    u32(0x04034b50); // signature
    u16(20); // version needed
    u16(UTF8_FLAG); // flags
    u16(0); // method: store
    u16(time);
    u16(date);
    u32(p.crc);
    u32(p.data.length); // compressed size
    u32(p.data.length); // uncompressed size
    u16(p.nameBytes.length);
    u16(0); /* extra field length */
    bytes(p.nameBytes);
    bytes(p.data);
  }

  /* --- セントラルディレクトリ --- */
  const centralStart = pos;
  for (const p of prepared) {
    u32(0x02014b50); // signature
    u16(20); // version made by
    u16(20); // version needed
    u16(UTF8_FLAG);
    u16(0); // method
    u16(time);
    u16(date);
    u32(p.crc);
    u32(p.data.length);
    u32(p.data.length);
    u16(p.nameBytes.length);
    u16(0); // extra
    u16(0); // comment
    u16(0); // disk number
    u16(0); // internal attrs
    u32(0); // external attrs
    u32(p.offset);
    bytes(p.nameBytes);
  }

  /* --- EOCD --- */
  const writtenCentralSize = pos - centralStart; // ← EOCD を書く前に確定させる
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(prepared.length);
  u16(prepared.length);
  u32(writtenCentralSize);
  u32(centralStart);
  u16(0);

  return out;
}

/** テスト用に中身を取り出す（無圧縮 ZIP 専用） */
export function readZipEntry(zip: Uint8Array, name: string): Uint8Array | null {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder();
  let pos = 0;
  while (pos + 30 <= zip.length) {
    if (view.getUint32(pos, true) !== 0x04034b50) return null;
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const size = view.getUint32(pos + 18, true);
    const entryName = decoder.decode(zip.subarray(pos + 30, pos + 30 + nameLen));
    const start = pos + 30 + nameLen + extraLen;
    if (entryName === name) return zip.subarray(start, start + size);
    pos = start + size;
  }
  return null;
}
