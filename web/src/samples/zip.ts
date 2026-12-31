// A small ZIP reader and writer for song sets (set.ts). It writes stored entries, since WAV hardly compresses, and reads stored
// and deflated ones, so a set that was unpacked and zipped again by another program still opens. No ZIP64 and no encryption.
// It runs in Node and in the browser.

export interface ZipEntry { name: string; bytes: Uint8Array }

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50, UTF8 = 0x800, DATE = 0x21; // 1 January 1980, so the same set gives the same file
const MAX_ENTRIES = 1000;

export function writeZip(entries: readonly ZipEntry[]): Uint8Array<ArrayBuffer> {
  const items = entries.map((e) => ({ name: new TextEncoder().encode(e.name), bytes: e.bytes, crc: crc32(e.bytes), at: 0 }));
  const size = items.reduce((n, e) => n + 30 + 46 + 2 * e.name.length + e.bytes.length, 22);
  if (size > 0xffffffff || items.length > MAX_ENTRIES) throw new Error("the set is too big for one file");
  const out = new Uint8Array(size), v = new DataView(out.buffer);
  let o = 0;
  /** The fields that the local and the central header share. */
  const common = (e: (typeof items)[number]) => {
    v.setUint16(o, 20, true); v.setUint16(o + 2, UTF8, true); v.setUint16(o + 4, 0, true); v.setUint16(o + 8, DATE, true);
    v.setUint32(o + 10, e.crc, true); v.setUint32(o + 14, e.bytes.length, true); v.setUint32(o + 18, e.bytes.length, true); v.setUint16(o + 22, e.name.length, true);
  };
  for (const e of items) {
    e.at = o;
    v.setUint32(o, LOCAL, true); o += 4; common(e); o += 26;
    out.set(e.name, o); o += e.name.length; out.set(e.bytes, o); o += e.bytes.length;
  }
  const start = o;
  for (const e of items) {
    v.setUint32(o, CENTRAL, true); v.setUint16(o + 4, 20, true); o += 6; common(e); o += 36;
    v.setUint32(o, e.at, true); o += 4; out.set(e.name, o); o += e.name.length;
  }
  v.setUint32(o, END, true); v.setUint16(o + 8, items.length, true); v.setUint16(o + 10, items.length, true); v.setUint32(o + 12, o - start, true); v.setUint32(o + 16, start, true);
  return out;
}

export const isZip = (b: Uint8Array) => b.length >= 22 && b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6));

async function inflate(b: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(size), reader = new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.length > size) { void reader.cancel().catch(() => {}); throw new Error("an entry is longer than it says"); }
    out.set(value, n); n += value.length;
  }
  if (n !== size) throw new Error("an entry is shorter than it says");
  return out;
}

/** The files in a ZIP whose names pass `want`, checked against their CRCs. `maxBytes` limits their total size unpacked. */
export async function readZip(b: Uint8Array<ArrayBuffer>, want: (name: string) => boolean = () => true, maxBytes = 1 << 30): Promise<ZipEntry[]> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = b.length - 22;
  while (end >= 0 && end > b.length - 22 - 65536 && v.getUint32(end, true) !== END) end--;
  if (end < 0 || v.getUint32(end, true) !== END) throw new Error("the ZIP file is damaged or cut short");
  const count = v.getUint16(end + 10, true), out: ZipEntry[] = [];
  let o = v.getUint32(end + 16, true), total = 0;
  if (count > MAX_ENTRIES) throw new Error("the ZIP file has too many entries");
  for (let i = 0; i < count; i++) {
    if (o + 46 > b.length || v.getUint32(o, true) !== CENTRAL) throw new Error("the ZIP file is damaged");
    const flags = v.getUint16(o + 8, true), method = v.getUint16(o + 10, true), crc = v.getUint32(o + 16, true), packed = v.getUint32(o + 20, true), size = v.getUint32(o + 24, true);
    const nameLength = v.getUint16(o + 28, true), at = v.getUint32(o + 42, true), name = new TextDecoder().decode(b.subarray(o + 46, o + 46 + nameLength));
    o += 46 + nameLength + v.getUint16(o + 30, true) + v.getUint16(o + 32, true);
    if (name.endsWith("/") || !want(name)) continue;
    if (flags & 1) throw new Error(`${name} is encrypted`);
    if (at + 30 > b.length || v.getUint32(at, true) !== LOCAL) throw new Error("the ZIP file is damaged");
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = b.subarray(from, from + packed);
    if (raw.length !== packed) throw new Error("the ZIP file is cut short");
    if ((total += size) > maxBytes) throw new Error("the ZIP file is too big");
    if (method !== 0 && method !== 8) throw new Error(`${name} is packed in a way that is not supported`);
    if (method === 0 && size !== packed) throw new Error("the ZIP file is damaged");
    const bytes = method === 0 ? raw : await inflate(raw, size);
    if (crc32(bytes) !== crc) throw new Error(`${name} is damaged`);
    out.push({ name, bytes });
  }
  return out;
}
