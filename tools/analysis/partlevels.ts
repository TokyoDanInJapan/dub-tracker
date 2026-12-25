// Compare two versions of a song part by part: every channel alone, in up to 3 different
// 4-bar entries, those where it plays the most notes in the new version. Use it after changing instruments, to give
// each part the level it had. Levels are K-weighted (as heard, roughly), over the loudest 30% of 100 ms blocks.
// Usage: node tools/analysis/partlevels.ts OLD NEW [CHANNELS]      (as in songrun.ts; samples come from DUB_SAMPLES)
// Columns: old and new level in dB, the difference, the old and new crest (peak over level), and old > new share of energy in dB in
// 20-150, 150-500, 500-1500, 1500-5000 and 5000-11000 Hz. "fader x" is what to multiply the channel's volume by.
import { CH } from "../../web/src/contract.gen.ts";
import type { Song } from "../../web/src/model/song.ts";
import { Biquad } from "../instruments/dsp.ts";
import { args, openSong, startEngine, visit } from "./songrun.ts";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const RATE = 44100, EDGES = [20, 150, 500, 1500, 5000, 11000];
interface Figures { level: number; crest: number; shares: number[] }
function busiest(song: Song, ch: number): number[] {
  const seen = new Set<number>(), notes = (p: number) => song.patterns[p].cells.filter((c, i) => i % song.channels.length === ch && c.note > 0 && c.note < 128).length;
  return song.order.map((p, entry) => ({ p, entry, n: notes(p) })).filter((x) => x.n && !seen.has(x.p) && seen.add(x.p)).sort((a, b) => b.n - a.n).slice(0, 3).map((x) => x.entry).sort((a, b) => a - b);
}
function measure(song: Song, ch: number, entries: number[]): Figures {
  const s = structuredClone(song); s.channels.forEach((c, i) => { if (i !== ch) c.params[CH.mute] = 1; });
  const e = startEngine(s, RATE), blocks: number[] = [], n = 128, per = Math.round(RATE / 10 / n);
  const shelf = [0, 1].map(() => new Biquad("high", 1500, 0.71, 4)), low = [0, 1].map(() => new Biquad("hp", 38, 0.5));
  const bands = EDGES.slice(1).map((hi, i) => [new Biquad("hp", EDGES[i]), new Biquad("lp", hi)]), power = bands.map(() => 0);
  let sum = 0, count = 0, peak = 0;
  for (const entry of entries) visit(s, e, RATE, entry, entry, entry + 1, n, (_e, _r, l, r) => {
    for (let i = 0; i < n; i++) {
      const a = low[0].run(shelf[0].run(l[i])), b = low[1].run(shelf[1].run(r[i])), m = l[i] + r[i]; sum += a * a + b * b; peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
      bands.forEach(([h, t], k) => { const y = t.run(h.run(m)); power[k] += y * y; });
    }
    if (++count === per) { blocks.push(sum / (per * n)); sum = count = 0; }
  });
  blocks.sort((a, b) => b - a); const live = blocks.filter((x) => x > 1e-9), top = live.slice(0, Math.max(1, Math.ceil(live.length * 0.3))), db = (x: number) => 10 * Math.log10(x + 1e-12), all = power.reduce((a, b) => a + b, 1e-12);
  const level = db(top.reduce((a, b) => a + b, 0) / top.length); return { level, crest: 2 * db(peak) - level, shares: power.map((x) => db(x / all)) };
}
const [oldRef, newRef, list] = isMainThread ? args(2, "usage: node tools/analysis/partlevels.ts OLD NEW [CHANNELS]") : (workerData as string[]);
const songs = [await openSong(oldRef), await openSong(newRef)];
if (!isMainThread) parentPort!.on("message", (ch: number) => parentPort!.postMessage({ ch, f: songs.map((s) => measure(s, ch, busiest(songs[1], ch))) }));
else {
  const chs = list ? list.split(",").map(Number) : songs[1].channels.map((_, i) => i), queue = [...chs], got = new Map<number, Figures[]>();
  await Promise.all([0, 1, 2, 3].map(() => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: [oldRef, newRef] }), next = () => { const c = queue.shift(); if (c === undefined) { void w.terminate(); done(); } else w.postMessage(c); };
    w.on("message", (m: { ch: number; f: Figures[] }) => { got.set(m.ch, m.f); next(); }); w.on("error", fail); next();
  })));
  for (const ch of chs) {
    const [a, b] = got.get(ch)!, d = b.level - a.level, f = (x: number) => x.toFixed(1).padStart(6);
    console.log(`${String(ch).padStart(2)} ${songs[1].channels[ch].name.padEnd(16)}${f(a.level)}${f(b.level)}  ${d >= 0 ? "+" : ""}${d.toFixed(1)} dB  fader x${(10 ** (-d / 20)).toFixed(2)}  crest${f(a.crest)}${f(b.crest)}  ${a.shares.map((x, i) => `${Math.max(-60, x).toFixed(0)}>${Math.max(-60, b.shares[i]).toFixed(0)}`).join("  ")}`);
  }
}
