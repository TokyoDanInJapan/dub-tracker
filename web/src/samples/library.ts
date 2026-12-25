// The sample library: decoded audio in IndexedDB, keyed by a hash of the source file.
// Songs store only { slot, name, hash }, so audio never enters song files or git.
import { decodeWav, type DecodedSample } from "./wav.ts";
import { hashBytes } from "./hash.ts";

export interface SampleMeta {
  hash: string;
  name: string;
  rate: number;
  channels: 1 | 2;
  frames: number;
  added: number;
}
export interface SampleRecord extends SampleMeta {
  data: Float32Array;
}

const DB = "dubtracker-samples";
const META = "meta";
const DATA = "data";

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META, { keyPath: "hash" });
      req.result.createObjectStore(DATA); // key: hash, value: Float32Array
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export { hashBytes } from "./hash.ts";

/** Decode a file: WAV keeps its own rate, and other formats go through the browser's decoder. */
export async function decodeFile(name: string, bytes: ArrayBuffer): Promise<DecodedSample> {
  if (/\.wave?$/i.test(name)) {
    try { return decodeWav(bytes); } catch { /* fall back to the browser decoder */ }
  }
  const ctx = new OfflineAudioContext(2, 1, 48000);
  const buf = await ctx.decodeAudioData(bytes.slice(0));
  const channels: 1 | 2 = buf.numberOfChannels >= 2 ? 2 : 1;
  const data = new Float32Array(buf.length * channels);
  const l = buf.getChannelData(0), r = channels === 2 ? buf.getChannelData(1) : l;
  for (let i = 0; i < buf.length; i++) {
    data[i * channels] = l[i];
    if (channels === 2) data[i * 2 + 1] = r[i];
  }
  return { data, channels, rate: buf.sampleRate, frames: buf.length };
}

/** Add a file to the library. Adding the same file again returns the existing entry. */
export async function addFile(file: File): Promise<SampleMeta> {
  return addBytes(file.webkitRelativePath || file.name, await file.arrayBuffer());
}

/** Add the bytes of an audio file, as addFile does. */
export async function addBytes(name: string, bytes: ArrayBuffer): Promise<SampleMeta> {
  const hash = await hashBytes(bytes);
  const existing = await getMeta(hash);
  if (existing) return existing;
  const d = await decodeFile(name, bytes);
  const meta: SampleMeta = { hash, name, rate: d.rate, channels: d.channels, frames: d.frames, added: Date.now() };
  const t = (await db()).transaction([META, DATA], "readwrite");
  t.objectStore(META).put(meta);
  t.objectStore(DATA).put(d.data, hash);
  await new Promise<void>((resolve, reject) => { t.oncomplete = () => resolve(); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error); });
  return meta;
}

export async function getMeta(hash: string): Promise<SampleMeta | undefined> {
  return done((await db()).transaction(META).objectStore(META).get(hash));
}

export async function getSample(hash: string): Promise<SampleRecord | undefined> {
  const t = (await db()).transaction([META, DATA]);
  const [meta, data] = await Promise.all([done(t.objectStore(META).get(hash)), done(t.objectStore(DATA).get(hash))]);
  return meta && data ? { ...meta, data } : undefined;
}

export async function listSamples(): Promise<SampleMeta[]> {
  const all: SampleMeta[] = await done((await db()).transaction(META).objectStore(META).getAll());
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

export async function removeSample(hash: string): Promise<void> {
  const t = (await db()).transaction([META, DATA], "readwrite");
  t.objectStore(META).delete(hash);
  t.objectStore(DATA).delete(hash);
  await new Promise<void>((resolve, reject) => { t.oncomplete = () => resolve(); t.onerror = () => reject(t.error); });
}
