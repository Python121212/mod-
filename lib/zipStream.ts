/**
 * ストリーミング ZIP ライター（無圧縮 / STORE）。
 *
 * jar をまとめて返すときに「全ファイルをメモリに載せる」のを避けるための実装。
 * 各エントリはデータディスクリプタ（汎用フラグ bit3）付きで書くので、
 * サイズと CRC を後から書ける＝上流から届いた順にそのまま流せる。
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export class Crc32 {
  private c = 0xffffffff;
  update(bytes: Uint8Array): void {
    let c = this.c;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    this.c = c;
  }
  digest(): number {
    return (this.c ^ 0xffffffff) >>> 0;
  }
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.max(d.getFullYear(), 1980);
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const UTF8_FLAG = 0x0800;
const DATA_DESCRIPTOR_FLAG = 0x0008;

function concat(...parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export type StreamEntry = {
  /** アーカイブ内のパス（関数なら open() の後に評価する＝実ファイル名を使える） */
  name: string | (() => string);
  /** 中身を返す（呼ばれた時点で取得する） */
  open: () => Promise<ReadableStream<Uint8Array> | null>;
};

type CentralRecord = {
  nameBytes: Uint8Array;
  crc: number;
  size: number;
  offset: number;
};

/**
 * StreamEntry の並びから ZIP の ReadableStream を作る。
 * 途中で取得に失敗したエントリはスキップし、結果を onResult で通知する。
 */
export function createZipStream(
  entries: StreamEntry[],
  onResult?: (name: string, ok: boolean, error?: string) => void,
  when: Date = new Date()
): ReadableStream<Uint8Array> {
  const { time, date } = dosDateTime(when);
  const central: CentralRecord[] = [];
  let offset = 0;

  let index = 0;
  const encoder = new TextEncoder();

  /** セントラルディレクトリと EOCD を書き出して閉じる */
  const finish = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    const parts: Uint8Array[] = [];
    for (const rec of central) {
      const head = new Uint8Array(46);
      const dv = new DataView(head.buffer);
      dv.setUint32(0, 0x02014b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 20, true);
      dv.setUint16(8, UTF8_FLAG, true);
      dv.setUint16(10, 0, true);
      dv.setUint16(12, time, true);
      dv.setUint16(14, date, true);
      dv.setUint32(16, rec.crc, true);
      dv.setUint32(20, rec.size, true);
      dv.setUint32(24, rec.size, true);
      dv.setUint16(28, rec.nameBytes.length, true);
      dv.setUint16(30, 0, true);
      dv.setUint16(32, 0, true);
      dv.setUint16(34, 0, true);
      dv.setUint16(36, 0, true);
      dv.setUint32(38, 0, true);
      dv.setUint32(42, rec.offset, true);
      parts.push(head, rec.nameBytes);
    }
    const centralStart = offset;
    const centralSize = parts.reduce((s, p) => s + p.length, 0);

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, central.length, true);
    ev.setUint16(10, central.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralStart, true);
    ev.setUint16(20, 0, true);

    controller.enqueue(concat(...parts, eocd));
    controller.close();
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (index >= entries.length) {
        finish(controller);
        return;
      }

      /* 取得に失敗したエントリは読み飛ばす（エラーでストリームを止めない） */
      let entry: StreamEntry | null = null;
      let nameBytes = new Uint8Array(0);
      let stream: ReadableStream<Uint8Array> | null = null;
      let resolvedName = "";
      while (index < entries.length) {
        const candidate = entries[index++];
        let opened: ReadableStream<Uint8Array> | null = null;
        try {
          /* open() を先に呼ぶ：実ファイル名が決まってからヘッダーを書ける */
          opened = await candidate.open();
        } catch (err) {
          const label = typeof candidate.name === "string" ? candidate.name : "";
          onResult?.(label, false, err instanceof Error ? err.message : "取得失敗");
          continue;
        }
        if (!opened) {
          const label = typeof candidate.name === "string" ? candidate.name : "";
          onResult?.(label, false, "取得できませんでした");
          continue;
        }
        entry = candidate;
        resolvedName = (
          typeof candidate.name === "function" ? candidate.name() : candidate.name
        ).replace(/\\/g, "/");
        nameBytes = encoder.encode(resolvedName);
        stream = opened;
        break;
      }

      if (!entry || !stream) {
        finish(controller);
        return;
      }

      const entryOffset = offset;

      const head = new Uint8Array(30);
      const hv = new DataView(head.buffer);
      hv.setUint32(0, 0x04034b50, true);
      hv.setUint16(4, 20, true);
      hv.setUint16(6, UTF8_FLAG | DATA_DESCRIPTOR_FLAG, true);
      hv.setUint16(8, 0, true); // store
      hv.setUint16(10, time, true);
      hv.setUint16(12, date, true);
      hv.setUint32(14, 0, true); // crc（後でディスクリプタに書く）
      hv.setUint32(18, 0, true);
      hv.setUint32(22, 0, true);
      hv.setUint16(26, nameBytes.length, true);
      hv.setUint16(28, 0, true);

      offset += head.length + nameBytes.length;
      controller.enqueue(concat(head, nameBytes));

      const reader = stream.getReader();
      const crc = new Crc32();
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.length === 0) continue;
          crc.update(value);
          size += value.length;
          offset += value.length;
          controller.enqueue(value);
        }
      } catch (err) {
        await reader.cancel().catch(() => {});
        onResult?.(resolvedName, false, err instanceof Error ? err.message : "転送失敗");
        /* 壊れたエントリはセントラルディレクトリに載せない */
        offset = entryOffset;
        return;
      }

      /* --- データディスクリプタ --- */
      const desc = new Uint8Array(16);
      const dv = new DataView(desc.buffer);
      dv.setUint32(0, 0x08074b50, true);
      dv.setUint32(4, crc.digest(), true);
      dv.setUint32(8, size, true);
      dv.setUint32(12, size, true);
      offset += desc.length;
      controller.enqueue(desc);

      central.push({
        nameBytes,
        crc: crc.digest(),
        size,
        offset: entryOffset,
      });
      onResult?.(resolvedName, true);
    },
  });
}
