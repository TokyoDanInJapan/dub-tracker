// Offline render with the real engine wasm and the real encoder.
// Usage: node tools/render.ts song.json|set.dubtracker.zip|--demo=KEY [-o out.wav] [--loops N] [--tail S] [--rate HZ] [--ghosts]
//        [--samples DIR]   find the song's samples in DIR by file name, checked against their hashes
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeSong } from "../web/src/model/encode.ts";
import { DEMOS, demoByKey, demoFile } from "../web/src/model/demos.ts";

const DEMO_KEYS = () => DEMOS.map((d) => `--demo=${d.key}`);
import type { Song } from "../web/src/model/song.ts";
import { analyse, encodeWav, renderOffline, type SampleData } from "../web/src/audio/wasm.ts";
import { decodeWav } from "../web/src/samples/wav.ts";
import { hashBytes } from "../web/src/samples/hash.ts";
import { openSongFile, type SetSample } from "../web/src/samples/set.ts";
import { songRows } from "../web/src/model/patternRows.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function findWasm(): string {
  // DUB_WASM pins a snapshot, so renders stay stable while the engine is rebuilt.
  const pinned = process.env.DUB_WASM;
  if (pinned) {
    if (existsSync(pinned)) return pinned;
    throw new Error(`DUB_WASM not found: ${pinned}`);
  }
  for (const p of ["engine/target/wasm32-unknown-unknown/release/dubtracker_engine.wasm", "web/public/engine.wasm"]) {
    const full = join(root, p);
    if (existsSync(full)) return full;
  }
  throw new Error("engine wasm not found: run `npm run build:engine`");
}

export const demoPath = (key: string) => join(root, "web/public", demoFile(key));

/** The samples of a set, by the slots of its song. */
const bySlot = (song: Song, packed: SetSample[]) => song.samples.flatMap((r) => packed.filter((x) => x.hash === r.hash).map(({ sample }) => ({ slot: r.slot, sample })));

/** A demo's song and samples, from its set. */
export async function loadDemo(key: string): Promise<{ song: Song; samples: { slot: number; sample: SampleData }[] }> {
  const { song, samples } = await openSongFile(new Uint8Array(readFileSync(demoPath(key))));
  return { song, samples: bySlot(song, samples) };
}

/** Find each of the song's samples under `dir` by file name, and check its hash. */
export async function resolveSamples(song: Song, dir: string): Promise<{ slot: number; sample: SampleData }[]> {
  const files = new Map<string, string[]>();
  for (const f of readdirSync(dir, { recursive: true }) as string[]) {
    const b = basename(f).toLowerCase();
    files.set(b, [...(files.get(b) ?? []), join(dir, f)]);
  }
  const out: { slot: number; sample: SampleData }[] = [];
  for (const ref of song.samples) {
    const candidates = files.get(basename(ref.name).toLowerCase()) ?? [];
    let found = false;
    for (const path of candidates) {
      const bytes = readFileSync(path);
      const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      if ((await hashBytes(ab)) !== ref.hash) continue;
      const d = decodeWav(bytes);
      out.push({ slot: ref.slot, sample: { data: d.data, channels: d.channels, rate: d.rate } });
      found = true;
      break;
    }
    if (!found) throw new Error(`sample ${ref.name} (${ref.hash}) not found under ${dir}`);
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    // The usage is the header comment at the top of this file.
    const head = readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//"));
    console.log(head.slice(1, 3).map((l) => l.replace(/^\/\/ ?(Usage: )?/, "")).join("\n"));
    console.log(`demos: ${DEMO_KEYS().join(", ")}`);
    return;
  }
  const known = new Set(["-o", "--loops", "--tail", "--rate", "--samples", "--ghosts"]);
  const unknown = args.filter((a) => a.startsWith("-") && !known.has(a) && !a.startsWith("--demo="));
  if (unknown.length) throw new Error(`unknown option ${unknown.join(", ")}: see --help`);
  const withValue = new Set(["-o", "--loops", "--tail", "--rate", "--samples"]);
  const opts = new Map<string, string>();
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (withValue.has(args[i])) opts.set(args[i], args[++i]);
    else if (args[i].startsWith("-")) opts.set(args[i], "1");
    else positional.push(args[i]);
  }
  const opt = (name: string, def: string) => opts.get(name) ?? def;
  const demoArg = args.find((a) => a.startsWith("--demo="));
  const demo = demoArg?.slice(7);
  if (demo !== undefined && !demoByKey(demo)) throw new Error(`no demo called ${demo}`);
  const input = demo !== undefined ? demoPath(demo) : positional[0];
  if (!input) throw new Error("name a song file, or a demo with --demo=KEY: see --help");
  const { song, samples: packed } = await openSongFile(new Uint8Array(readFileSync(input)));
  const out = opt("-o", "render.wav");
  const rate = Number(opt("--rate", "48000"));
  const loops = Number(opt("--loops", "1"));
  const tail = Number(opt("--tail", "6"));

  const wasmPath = findWasm();
  const module = new WebAssembly.Module(readFileSync(wasmPath));
  const blob = encodeSong(song, { mergeGhosts: args.includes("--ghosts") });
  const t0 = performance.now();
  const sampleDir = opts.get("--samples") ?? process.env.DUB_SAMPLES;
  const inSet = bySlot(song, packed);
  const complete = song.samples.length > 0 && inSet.length === song.samples.length;
  if (song.samples.length && !complete && !sampleDir) throw new Error(`the song uses ${song.samples.length} samples: pass --samples DIR`);
  const samples = complete ? inSet : sampleDir ? await resolveSamples(song, sampleDir) : [];
  const res = renderOffline(module, blob, { sampleRate: rate, bpm: song.bpm, rows: songRows(song), loops, tailSeconds: tail, samples });
  const ms = performance.now() - t0;
  const audioSeconds = res.left.length / rate;
  const stats = analyse(res.left, res.right);
  writeFileSync(out, Buffer.from(encodeWav(res.left, res.right, rate)));
  const db = (x: number) => (x > 0 ? (20 * Math.log10(x)).toFixed(1) : "-inf");
  console.log(`song      ${song.name} (${song.bpm} BPM, ${song.order.length} orders, ${blob.byteLength} byte blob)`);
  console.log(`wasm      ${wasmPath.replace(root + "/", "")}`);
  console.log(`rendered  ${audioSeconds.toFixed(1)} s in ${ms.toFixed(0)} ms (${(audioSeconds * 1000 / ms).toFixed(0)}x realtime)`);
  console.log(`level     peak ${db(stats.peak)} dBFS, rms ${db(stats.rms)} dBFS, dc ${stats.dcOffset.toExponential(1)}`);
  console.log(`nonfinite ${stats.nonFinite}`);
  console.log(`wrote     ${out}`);
  if (stats.nonFinite > 0 || stats.peak === 0) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(String(e));
    process.exit(1);
  });
}
