// Write a song with all but some channels muted, optionally cut to a range of order entries and
// with params patched, to render an isolated stem or a variant of our own track. An .f32 output
// also renders it, ready for the Python tools. A cut of a few sections renders in 5 to 8 s.
// Usage: node tools/analysis/demo-stem.ts SONG OUT CHANNELS [FROM_ORDER TO_ORDER] [options]
//   SONG      a demo key (slack-water), a track module (tracks/<key>.ts) or a song file (.json)
//   OUT       OUT.json writes the song only. OUT.wav also renders it (44.1 kHz). OUT.f32 renders it
//             and converts it with ffmpeg to 22.05 kHz stereo float32, the format of tools/analysis
//   CHANNELS  comma-separated channel indices from 0 to keep, for example 3,7, or "all"
//   FROM/TO   order entries to keep, TO exclusive (each entry is usually 4 bars). Bar 1 of the cut
//             is the first bar of entry FROM: give the Python tools DOWN 0@BAR, BAR being that
//             entry's bar in the full song (for 4-bar entries, FROM x 4 + 1)
// Options:
//   --patch JSON     change params, for example '{"inst":{"2":{"decay":0.1}},"ch":{"1":{"volume":0.5}},
//                    "g":{"delayFeedback":0.5}}'. Instrument slots count from 1, channels from 0, and
//                    the keys are those in web/src/contract.gen.ts. A lane that sets the same param wins
//   --chase          render the song from its start up to entry TO and keep only the audio from
//                    entry FROM: everything that sounds across the cut (held notes with their gates,
//                    decays, delay and reverb tails) is exactly as in uninterrupted playback. It
//                    costs the render time of the entries before the cut. Not for OUT.json
//   --tail S         seconds rendered after the end (default 0)
//   --rate HZ        render rate (default 44100)
//   --samples DIR    find the song's samples in DIR, as in tools/render.ts (default: the DUB_SAMPLES variable)
// A cut without --chase keeps each song lane's points with their entries, and sets the value each
// lane had at the cut at its first row. It starts silent: notes struck before the cut, decays and
// delay and reverb tails are missing. Use --chase when they matter.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { BLOB, CH, CHANNEL_PARAMS, GLOBAL_PARAMS, LIMITS } from "../../web/src/contract.gen.ts";
import { demoByKey } from "../../web/src/model/demos.ts";
import { encodeSong } from "../../web/src/model/encode.ts";
import { cellIndex, instrumentType, parseSong, sanitiseSong, serialiseSong, type Cell, type Song } from "../../web/src/model/song.ts";
import { remapEntries } from "../../web/src/model/songLanes.ts";
import { encodeWav, renderOffline, songSeconds } from "../../web/src/audio/wasm.ts";
import { findWasm, loadDemo, resolveSamples } from "../render.ts";
import { entryStarts, songRows } from "../../web/src/model/patternRows.ts";

const ROWS = LIMITS.rows;
const NOTE_OFF = 254;

/** A song by demo key, track module (.ts) or song file (.json). */
export async function load(ref: string): Promise<Song> {
  if (ref.endsWith(".json")) return parseSong(readFileSync(ref, "utf8"));
  if (ref.endsWith(".ts")) {
    const mod = await import(pathToFileURL(resolve(ref)).href);
    return sanitiseSong((mod.make ?? mod.default)());
  }
  if (!demoByKey(ref)) throw new Error(`no demo, track module or song file: ${ref}`);
  return (await loadDemo(ref)).song;
}

type Patch = { inst?: Record<string, Record<string, number>>; ch?: Record<string, Record<string, number>>; g?: Record<string, number> };

function index(specs: readonly { key: string; index: number }[], key: string, what: string): number {
  const p = specs.find((s) => s.key === key);
  if (!p) throw new Error(`--patch: no ${what} param "${key}" (have ${specs.map((s) => s.key).join(", ")})`);
  return p.index;
}

/** Set params by key: instrument slots from 1, channels from 0, globals. */
export function applyPatch(song: Song, patch: Patch): void {
  for (const [slot, kv] of Object.entries(patch.inst ?? {})) {
    const ins = song.instruments[Number(slot) - 1];
    if (!ins) throw new Error(`--patch: instrument slot ${slot} is empty`);
    const type = instrumentType(ins.type)!;
    for (const [k, v] of Object.entries(kv)) ins.params[index(type.params, k, `${type.key} instrument`)] = v;
  }
  for (const [ch, kv] of Object.entries(patch.ch ?? {})) {
    const c = song.channels[Number(ch)];
    if (!c) throw new Error(`--patch: no channel ${ch}`);
    for (const [k, v] of Object.entries(kv)) c.params[index(CHANNEL_PARAMS, k, "channel")] = v;
  }
  for (const [k, v] of Object.entries(patch.g ?? {})) song.globals[index(GLOBAL_PARAMS, k, "global")] = v;
}

/** The value a song lane has at a song position, or null before its first point. */
function laneValue(points: readonly { pos: number; value: number }[], interp: number, pos: number): number | null {
  let prev: { pos: number; value: number } | undefined;
  for (const p of points) {
    if (p.pos === pos) return p.value;
    if (p.pos > pos) {
      if (!prev) return null;
      return interp === 1 ? prev.value + (p.value - prev.value) * (pos - prev.pos) / (p.pos - prev.pos) : prev.value;
    }
    prev = p;
  }
  return prev ? prev.value : null;
}

/**
 * Keep order entries [from, to). Song lanes move with their entries and start at the value they
 * had at the cut.
 */
export function cutSong(song: Song, from: number, to: number): void {
  const start = from * ROWS;
  const lanes = remapEntries(song.songLanes, (e) => (e >= from && e < to ? e - from : null));
  song.songLanes = lanes.map((l, i) => {
    const v = laneValue(song.songLanes[i].points, l.interp, start);
    return v === null || l.points[0]?.pos === 0 ? l : { ...l, points: [{ pos: 0, value: v }, ...l.points] };
  });
  song.order = song.order.slice(from, to);
  // Drop the patterns the cut no longer plays.
  const used = [...new Set(song.order)].sort((a, b) => a - b);
  const map = new Map(used.map((p, i) => [p, i]));
  song.patterns = used.map((p) => song.patterns[p]);
  song.order = song.order.map((p) => map.get(p)!);
}

/** For --chase: keep order entries [0, to), with song lanes on the entries that remain. */
export function prefixSong(song: Song, to: number): void {
  song.songLanes = remapEntries(song.songLanes, (e) => (e < to ? e : null));
  song.order = song.order.slice(0, to);
}

/** The first frame of order entry `from` in a render at `rate` (patterns can differ in length). */
export function entryFrame(song: Song, from: number, rate: number): number {
  return Math.round(songSeconds(song.bpm, entryStarts(song)[from]) * rate);
}

async function render(song: Song, out: string, opts: Map<string, string>, skipEntries = 0): Promise<void> {
  const rate = Number(opts.get("--rate") ?? 44100);
  const tail = Number(opts.get("--tail") ?? 0);
  const dir = opts.get("--samples") ?? process.env.DUB_SAMPLES;
  if (song.samples.length && !dir) throw new Error(`the song uses ${song.samples.length} samples: pass --samples DIR`);
  const samples = dir ? await resolveSamples(song, dir) : [];
  const module = new WebAssembly.Module(readFileSync(findWasm()));
  const res = renderOffline(module, encodeSong(song), { sampleRate: rate, bpm: song.bpm, rows: songRows(song), tailSeconds: tail, samples });
  const skip = entryFrame(song, skipEntries, rate);
  const wav = Buffer.from(encodeWav(res.left.subarray(skip), res.right.subarray(skip), rate));
  if (out.endsWith(".wav")) { writeFileSync(out, wav); return; }
  const tmp = mkdtempSync(join(tmpdir(), "demo-stem-"));
  try {
    writeFileSync(join(tmp, "x.wav"), wav);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", join(tmp, "x.wav"), "-ac", "2", "-ar", "22050", "-f", "f32le", out]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const opts = new Map<string, string>();
  const pos: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--chase")) opts.set("--chase", "1");
    else if (a.startsWith("--")) opts.set(a, args[++i]);
    else pos.push(a);
  }
  const [key, out, channels, from, to] = pos;
  if (!key || !out || !channels) {
    console.error("usage: node tools/analysis/demo-stem.ts SONG OUT.json|OUT.f32|OUT.wav CHANNELS|all [FROM_ORDER TO_ORDER] [--patch JSON] [--chase] [--tail S] [--rate HZ] [--samples DIR]");
    process.exit(2);
  }
  const song = await load(key);
  const keep = channels === "all" ? null : new Set(channels.split(",").map(Number));
  if (keep) song.channels.forEach((c, i) => { if (!keep.has(i)) c.params[CH.mute] = 1; });
  if (opts.has("--patch")) applyPatch(song, JSON.parse(opts.get("--patch")!) as Patch);
  const chase = opts.has("--chase");
  if (chase && from === undefined) throw new Error("--chase needs FROM_ORDER");
  if (chase && out.endsWith(".json")) throw new Error("--chase renders from the song's start, so it needs OUT.wav or OUT.f32");
  const first = from === undefined ? 0 : Number(from);
  const last = to === undefined ? song.order.length : Number(to);
  if (from !== undefined) {
    if (chase) prefixSong(song, last);
    else cutSong(song, first, last);
  }
  const text = serialiseSong(sanitiseSong(song));
  const desc = `${song.name}, channels ${keep ? [...keep].join(",") : "all"}, ` +
    (chase ? `order entries ${first} to ${last - 1}, rendered from the start` : `${song.order.length} order entries`);
  if (out.endsWith(".json")) {
    writeFileSync(out, text);
    console.log(`wrote ${out}: ${desc}`);
    return;
  }
  await render(parseSong(text), out, opts, chase ? first : 0);
  console.log(`rendered ${out}: ${desc}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(String(e instanceof Error ? e.message : e));
    process.exit(1);
  });
}
