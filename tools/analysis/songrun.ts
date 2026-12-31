// Shared by checksong.ts, headroom.ts, voices.ts and fitsound.ts: load a song into the real engine and step through it.
import { readFileSync } from "node:fs";
import { LOAD_MODE, STATUS } from "../../web/src/contract.gen.ts";
import { EngineInstance, songSeconds, type SampleData } from "../../web/src/audio/wasm.ts";
import { encodeSong } from "../../web/src/model/encode.ts";
import { sanitiseSong, type Song } from "../../web/src/model/song.ts";
import { findWasm, resolveSamples } from "../render.ts";
import { load } from "./demo-stem.ts";
import { entryStarts } from "../../web/src/model/patternRows.ts";

let module: WebAssembly.Module | undefined;

/** Samples found so far, by hash. */
const loaded = new Map<string, SampleData>();

/** A song by demo key, module or file. Its samples are looked for in the DUB_SAMPLES folder. */
export async function openSong(ref: string): Promise<Song> {
  const song = sanitiseSong(await load(ref));
  if (song.samples.length) {
    const dir = process.env.DUB_SAMPLES;
    if (!dir) throw new Error(`${ref} uses samples: set DUB_SAMPLES to their folder`);
    const found = await resolveSamples(song, dir);
    for (const r of song.samples) loaded.set(r.hash, found.find((x) => x.slot === r.slot)!.sample);
  }
  return song;
}

export function startEngine(song: Song, rate: number): EngineInstance {
  module ??= new WebAssembly.Module(readFileSync(findWasm()));
  const samples = song.samples.map(({ slot, name, hash }) => {
    const sample = loaded.get(hash);
    if (!sample) throw new Error(`sample ${name} is not loaded: open the song with openSong()`);
    return { slot, sample };
  });
  const e = new EngineInstance(module, rate, samples.reduce((n, s) => n + s.sample.data.length, 0));
  for (const s of samples) if (e.uploadSample(s.slot, s.sample) !== 0) throw new Error(`the engine refused the sample in slot ${s.slot}`);
  const rc = e.load(encodeSong(song), LOAD_MODE.replace, 1);
  if (rc !== 0) throw new Error(`the engine refused the song (${rc})`);
  return e;
}

/** Play `song` on `e`, from order entry `start`, and visit each block of n frames in entries [from, to). It stops before the song loops. */
export function visit(song: Song, e: EngineInstance, rate: number, start: number, from: number, to: number, n: number, block: (entry: number, row: number, l: Float32Array, r: Float32Array) => void): void {
  const l = new Float32Array(n), r = new Float32Array(n);
  const starts = entryStarts(song);
  const blocks = Math.floor(songSeconds(song.bpm, starts[to] - starts[start]) * rate / n); // rows have a fixed length
  e.ex.dt_play(start, 0);
  for (let i = 0; i < blocks; i++) {
    e.render(l, r, 0, n);
    const entry = e.status[STATUS.orderIndex];
    if (entry >= from && entry < to) block(entry, e.status[STATUS.row], l, r);
  }
}

/** The arguments, or the usage text and exit 2. */
export function args(min: number, usage: string): string[] {
  const a = process.argv.slice(2);
  if (a.length < min) { console.error(usage); process.exit(2); }
  return a;
}

/** Order entries [from, to), checked against the song. */
export function entries(song: Song, a: string, b: string): [number, number] {
  const from = Number(a), to = Number(b);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > song.order.length) throw new Error(`order entries ${a} to ${b} are not in 0 to ${song.order.length}`);
  return [from, to];
}
