// Song sets: one file with a song and the samples that it plays. It is a ZIP with the extension .dubtracker.zip:
//   set.json               { format: "dubtracker-set", version: 1, song: "song.dubtracker.json", samples: [{ hash, name, file }] }
//   song.dubtracker.json   the song, exactly as "Save JSON" writes it
//   samples/*.wav          one file for each different sample. Its hash is the hash in the song's references
// The song format does not change, so a song taken out of a set is an ordinary song.
import type { SampleData } from "../audio/wasm.ts";
import { cloneSong, parseSong, serialiseSong, type Song } from "../model/song.ts";
import { hashBytes } from "./hash.ts";
import { decodeWav, encodeSampleWav } from "./wav.ts";
import { isZip, readZip, writeZip, type ZipEntry } from "./zip.ts";

export const SET_FORMAT = "dubtracker-set", SET_VERSION = 1, SET_EXTENSION = ".dubtracker.zip";
const MANIFEST = "set.json", SONG = "song.dubtracker.json";
/** Set version 1 as written to set.json. */
interface Manifest { format: typeof SET_FORMAT; version: number; song: string; samples: { hash: string; name: string; file: string }[] }

const buffer = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
/** A file name that every system accepts. */
const safe = (name: string) => name.replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[\u0000-\u001f<>:"|?*]/g, "_").replace(/[. ]+$/, "").slice(0, 100) || "sample";

/**
 * Put a song and its samples in one file. `find` gives the audio of a hash. Samples that it does not have are listed in `missing`,
 * and stay references in the song. The library keeps decoded audio, so a sample that was not a plain WAV is encoded again: its hash
 * changes, in the packed song too.
 */
export async function packSet(song: Song, find: (hash: string) => Promise<SampleData | undefined>): Promise<{ bytes: Uint8Array<ArrayBuffer>; missing: string[] }> {
  const s = cloneSong(song), missing: string[] = [], files: ZipEntry[] = [], samples: Manifest["samples"] = [], used = new Set<string>(), done = new Map<string, string>();
  for (const ref of s.samples) {
    const before = ref.hash;
    if (!done.has(before)) {
      const found = await find(before);
      if (!found) { missing.push(ref.name); continue; }
      const wav = encodeSampleWav(found), hash = await hashBytes(wav);
      done.set(before, hash);
      if (!samples.some((x) => x.hash === hash)) {
        const base = safe(ref.name);
        let file = `samples/${base}.wav`;
        for (let i = 2; used.has(file.toLowerCase()); i++) file = `samples/${base} (${i}).wav`;
        used.add(file.toLowerCase());
        samples.push({ hash, name: ref.name, file });
        files.push({ name: file, bytes: new Uint8Array(wav) });
      }
    }
    ref.hash = done.get(before)!;
  }
  const text = (x: string) => new TextEncoder().encode(x), manifest: Manifest = { format: SET_FORMAT, version: SET_VERSION, song: SONG, samples };
  return { bytes: writeZip([{ name: MANIFEST, bytes: text(JSON.stringify(manifest, null, 1)) }, { name: SONG, bytes: text(serialiseSong(s)) }, ...files]), missing };
}

export interface SetSample { hash: string; name: string; bytes: ArrayBuffer; sample: SampleData }

/** Open a song file: a set, or a plain song (which has no samples with it). Every sample is checked against its hash. `progress` hears of each one. */
export async function openSongFile(bytes: Uint8Array<ArrayBuffer>, progress?: (n: number, total: number) => void): Promise<{ song: Song; samples: SetSample[] }> {
  if (!isZip(bytes)) return { song: parseSong(new TextDecoder().decode(bytes)), samples: [] };
  const entries = new Map((await readZip(bytes, (n) => n === MANIFEST || n === SONG || /^samples\/.*\.wav$/i.test(n))).map((e) => [e.name, e.bytes]));
  const read = (name: string) => { const b = entries.get(name); if (!b) throw new Error(`the set has no ${name}`); return b; };
  const m = JSON.parse(new TextDecoder().decode(read(MANIFEST))) as Partial<Manifest> | null;
  if (m?.format !== SET_FORMAT) throw new Error("not a Dubtracker set");
  if (typeof m.version !== "number" || m.version > SET_VERSION) throw new Error(`the set has version ${m.version}, and this build reads up to ${SET_VERSION}`);
  const song = parseSong(new TextDecoder().decode(read(String(m.song)))), samples: SetSample[] = [];
  const listed = Array.isArray(m.samples) ? m.samples : [];
  for (const x of listed) {
    const b = buffer(read(String(x.file))), hash = await hashBytes(b);
    if (hash !== x.hash) throw new Error(`${x.file} is not the sample that the set lists`);
    const d = decodeWav(b);
    samples.push({ hash, name: String(x.name ?? x.file), bytes: b, sample: { data: d.data, channels: d.channels, rate: d.rate } });
    progress?.(samples.length, listed.length);
  }
  return { song, samples };
}
