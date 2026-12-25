// Fit a sound's params to the reference by rendering it with the real engine: a small evolution search over the
// third-octave envelope of the same hits in both. It suggests values and changes nothing. Check them in the mix.
// Usage: node tools/analysis/fitsound.ts REF.json SONG SPEC.json [EVALS=300]
//   REF.json   see refsong.py
//   SONG       a demo key, tracks/<key>.ts or a song file
//   SPEC.json  { "name": "snare", "stem": "drums44.f32", "ch": [1, 12], "entry": 16, "entries": 1,
//                "lo": 120, "hi": 12000, "floor": 30, "seconds": 42,
//                "groups": [{ "ref": [[65, 5], [65, 13]], "our": [[65, 5], [65, 13]], "ms": 200 }],
//                "params": { "inst.2.decay": [0.02, 0.4, 0.1, 1], "ch.1.volume": [0.1, 1, 0.5] },
//                "fixed": { "ch": { "1": { "pan": 0 } } } }
//     stem     44.1 kHz MONO float32 of the reference part, relative to SPEC.json:
//              ffmpeg -i drums.wav -af "pan=mono|c0=0.5*c0+0.5*c1" -ar 44100 -f f32le drums44.f32
//              Do not use -ac 1: it made ours 3 dB too loud, and every fitted level with it.
//     ch       the channels that make the sound (from 0). All others are removed
//     entry    the first order entry to render, and entries how many. The bars in "our" must be inside them
//     groups   [bar, step] of the same hits in the reference and in ours, and how long to compare
//     params   inst.SLOT.KEY (slots from 1), ch.CHANNEL.KEY or insert.CHANNEL.SLOT_PARAM: [low, high, start, log scale?]
//     floor    how far under the loudest band still counts, in dB (default 40). 22 to 30 suits short drums. More
//              fits quiet tails and tends to give long, broad sounds
//     also     nfft (1024), hop (441), perOct (3), seed (1), left (true: compare the left channel only)
// Song and pattern lanes are removed, so a part whose level is set by a lane is fitted at its fader and instrument level.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { G } from "../../web/src/contract.gen.ts";
import { sanitiseSong } from "../../web/src/model/song.ts";
import { applyPatch, cutSong } from "./demo-stem.ts";
import { args, openSong, startEngine } from "./songrun.ts";

type Hit = [bar: number, step: number];
type Group = { ref: Hit[]; our: Hit[]; ms: number };
type Range = [low: number, high: number, start: number, log?: number];
type Spec = {
  name: string; stem: string; ch: number[]; entry: number; entries?: number; lo: number; hi: number; groups: Group[];
  params: Record<string, Range>; fixed?: Parameters<typeof applyPatch>[1];
  floor?: number; seconds?: number; nfft?: number; hop?: number; perOct?: number; seed?: number; left?: boolean;
};

const [refPath, songRef, specPath, evalArg = "300"] = args(3, "usage: node tools/analysis/fitsound.ts REF.json SONG SPEC.json [EVALS=300]");
const cfg = JSON.parse(readFileSync(refPath, "utf8")) as { bpm: number; downs: [number, number][] };
const spec = JSON.parse(readFileSync(specPath, "utf8")) as Spec;
const evals = Number(evalArg), RATE = 44100, STEP = 60 / cfg.bpm / 4, ENTRY_BARS = 4, count = spec.entries ?? 1;

// ---- the reference and our hits as third-octave envelopes ----
const N = spec.nfft ?? 1024, HOP = spec.hop ?? 441;
const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
const cos = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos(-2 * Math.PI * i / N));
const sin = Float64Array.from({ length: N / 2 }, (_, i) => Math.sin(-2 * Math.PI * i / N));
const edges: number[] = [];
for (let f = spec.lo; f < spec.hi * 1.001; f *= 2 ** (1 / (spec.perOct ?? 3))) edges.push(f);

function fft(re: Float64Array, im: Float64Array): void {
  for (let i = 1, j = 0; i < N; i++) {
    let b = N >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const h = len >> 1, st = N / len;
    for (let i = 0; i < N; i += len) for (let k = 0; k < h; k++) {
      const c = cos[k * st], s = sin[k * st], a = i + k, j = a + h;
      const xr = re[j] * c - im[j] * s, xi = re[j] * s + im[j] * c;
      re[j] = re[a] - xr; im[j] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}

/** Mean energy per frame and band over hits that start at `starts` seconds. */
function envelope(x: Float32Array, starts: number[], ms: number): Float64Array {
  const frames = Math.round(ms / 1000 * RATE / HOP), bands = edges.length - 1, out = new Float64Array(frames * bands);
  for (const start of starts) for (let fr = 0; fr < frames; fr++) {
    const a = Math.round(start * RATE) + fr * HOP - N / 2, re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = (x[a + i] ?? 0) * win[i];
    fft(re, im);
    for (let b = 0; b < bands; b++) {
      const i0 = Math.max(1, Math.round(edges[b] * N / RATE)), i1 = Math.max(i0 + 1, Math.round(edges[b + 1] * N / RATE));
      let e = 0;
      for (let i = i0; i < i1; i++) e += re[i] * re[i] + im[i] * im[i];
      out[fr * bands + b] += e / starts.length;
    }
  }
  return out;
}

const seconds = ([bar, step]: Hit, bar1: number) => bar1 + ((bar - 1) * 16 + step - 1) * STEP;
const bar1Of = (bar: number) => cfg.downs.reduce((d, [first, t]) => (bar >= first ? t : d), cfg.downs[0][1]);
const raw = readFileSync(resolve(dirname(specPath), spec.stem));
const stem = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~3)));
for (const g of spec.groups) for (const [bar] of g.our) {
  const e = Math.floor((bar - 1) / ENTRY_BARS);
  if (e < spec.entry || e >= spec.entry + count) throw new Error(`group bar ${bar} is in order entry ${e}, outside ${spec.entry} to ${spec.entry + count - 1}`);
}
const groups = spec.groups.map((g) => ({ ...g, target: envelope(stem, g.ref.map((h) => seconds(h, bar1Of(h[0]))), g.ms) }));

// ---- our part alone: only its channels, cut to its entries, without lanes ----
const base = await openSong(songRef);
const width = base.channels.length;
base.songLanes = [];
base.macros = base.macros.map(() => null) as typeof base.macros;
for (const p of base.patterns) {
  p.cells = p.cells.filter((_, i) => spec.ch.includes(i % width));
  p.ghosts = p.cells.map(() => null);
  p.lanes = [];
}
base.channels = base.channels.filter((_, i) => spec.ch.includes(i));
const kept = Array.from({ length: width }, (_, i) => i).filter((i) => spec.ch.includes(i)); // new index -> song channel
cutSong(base, spec.entry, spec.entry + count);

const local = ([bar, step]: Hit): Hit => [bar - spec.entry * ENTRY_BARS, step];
const hits = groups.flatMap((g) => g.our.map(local));
const row0 = Math.max(0, Math.floor(Math.min(...hits.map(([b, s]) => (b - 1) * 16 + s - 1))) - 1);
const end = Math.max(...groups.flatMap((g) => g.our.map((h) => seconds(local(h), 0) + g.ms / 1000))) - row0 * STEP + N / RATE + 0.02;
const keys = Object.keys(spec.params), ranges = keys.map((k) => spec.params[k]);
const limit = 10 ** (-(spec.floor ?? 40) / 10);
let lastPeak = 0;

function error(values: number[]): number {
  const song = structuredClone(base);
  const patch = { inst: {}, ch: {} } as { inst: Record<string, Record<string, number>>; ch: Record<string, Record<string, number>> };
  if (spec.fixed) applyPatch(song, { ...spec.fixed, ch: Object.fromEntries(Object.entries(spec.fixed.ch ?? {}).map(([c, v]) => [kept.indexOf(Number(c)), v])) });
  keys.forEach((key, i) => {
    const [kind, id, param] = key.split(".");
    const ch = kept.indexOf(Number(id));
    if (kind === "inst") (patch.inst[id] ??= {})[param] = values[i];
    else if (ch < 0) throw new Error(`${key}: channel ${id} is not in "ch"`);
    else if (kind === "ch") (patch.ch[ch] ??= {})[param] = values[i];
    else if (kind === "insert") {
      const [slot, index] = param.split("_").map(Number);
      song.channels[ch].inserts[slot]!.params[index] = values[i];
    } else throw new Error(`${key}: use inst, ch or insert`);
  });
  applyPatch(song, patch);
  song.globals[G.outputTrim] /= 16; // keeps the limiter idle (its delay stays); scaled back below
  const e = startEngine(sanitiseSong(song), RATE);
  const total = Math.ceil(end * RATE), l = new Float32Array(total), r = new Float32Array(total), x = new Float32Array(total);
  e.ex.dt_play(0, row0);
  for (let at = 0; at < total; at += RATE) e.render(l, r, at, Math.min(RATE, total - at));
  lastPeak = 0;
  for (let i = 0; i < total; i++) {
    x[i] = 16 * (spec.left ? l[i] : (l[i] + r[i]) / 2);
    lastPeak = Math.max(lastPeak, 16 * Math.abs(l[i]), 16 * Math.abs(r[i]));
  }
  let sum = 0, weight = 0;
  for (const g of groups) {
    const ours = envelope(x, g.our.map((h) => seconds(local(h), 0) - row0 * STEP), g.ms);
    const floor = g.target.reduce((a, v) => Math.max(a, v), 0) * limit;
    for (let i = 0; i < ours.length; i++) {
      const a = 10 * Math.log10(g.target[i] + floor), b = 10 * Math.log10(ours[i] + floor);
      const w = 0.15 + (Math.max(a, b) - 10 * Math.log10(floor)) / (-10 * Math.log10(limit)); // loud parts count more
      sum += w * Math.abs(a - b); weight += w;
    }
  }
  return sum / weight;
}

// ---- the search, on params scaled to 0..1 ----
const toUnit = (v: number, [lo, hi, , log]: Range) => (log ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo));
const clamp = (u: number) => Math.min(1, Math.max(0, u));
const toValue = (u: number, [lo, hi, , log]: Range) => (log ? lo * (hi / lo) ** clamp(u) : lo + clamp(u) * (hi - lo));
const valuesOf = (u: number[]) => u.map((v, i) => toValue(v, ranges[i]));
let seed = spec.seed ?? 1;
const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());

let mean = ranges.map((r) => toUnit(r[2], r)), spread = ranges.map(() => 0.2), best = mean.slice();
let bestError = error(valuesOf(best)), n = 1;
const first = bestError, began = Date.now(), POPULATION = 14, ELITE = 5;
while (n < evals && Date.now() - began < (spec.seconds ?? 42) * 1000) {
  const tried: { e: number; u: number[] }[] = [];
  for (let i = 0; i < POPULATION; i++) {
    const near = i < 2; // two of them search close to the best so far
    const u = mean.map((m, j) => clamp((near ? best[j] : m) + spread[j] * gauss() * (near ? 0.4 : 1)));
    tried.push({ e: error(valuesOf(u)), u }); n++;
  }
  tried.sort((a, b) => a.e - b.e);
  if (tried[0].e < bestError) { bestError = tried[0].e; best = tried[0].u; }
  const elite = tried.slice(0, ELITE).map((t) => t.u);
  spread = spread.map((s, j) => Math.max(0.008, 0.65 * s + 0.35 * Math.sqrt(elite.reduce((a, u) => a + (u[j] - mean[j]) ** 2, 0) / ELITE)));
  mean = mean.map((_, j) => 0.8 * elite.reduce((a, u) => a + u[j], 0) / ELITE + 0.2 * best[j]);
}
error(valuesOf(best));
console.log(`${spec.name}: ${first.toFixed(2)} -> ${bestError.toFixed(2)} dB, ${n} renders, ${((Date.now() - began) / 1000).toFixed(0)} s`);
console.log(`peak of the part alone, before the limiter: ${(20 * Math.log10(lastPeak + 1e-9)).toFixed(1)} dBFS`);
console.log(JSON.stringify(Object.fromEntries(keys.map((k, i) => [k, Number(toValue(best[i], ranges[i]).toPrecision(4))]))));
