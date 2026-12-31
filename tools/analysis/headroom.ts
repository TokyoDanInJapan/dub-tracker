// How far a mix runs over full scale before the limiter hides it, per 16th step, at 44.1 kHz. It renders three times: as is;
// with the limiter idle (outputTrim 24 dB down, which sits after the drive); and clean (masterGain 24 dB down, before it).
// Each is scaled back, and the levels are compared.
// Usage: node tools/analysis/headroom.ts SONG FROM TO [CHANNELS=all]
//   FROM/TO are order entries, TO not included. The render starts 2 entries earlier, so held notes and tails count.
import { CH, G } from "../../web/src/contract.gen.ts";
import { args, entries, openSong, startEngine, visit } from "./songrun.ts";

const [ref, a, b, channels = "all"] = args(3, "usage: node tools/analysis/headroom.ts SONG FROM TO [CHANNELS=all]");
const song = await openSong(ref);
const [from, to] = entries(song, a, b);
if (channels !== "all") {
  const keep = new Set(channels.split(",").map(Number));
  song.channels.forEach((c, i) => { if (!keep.has(i)) c.params[CH.mute] = 1; });
}
for (const lane of song.songLanes) {
  const t = JSON.stringify(lane.target);
  for (const [name, param] of [["outputTrim", G.outputTrim], ["masterGain", G.masterGain]] as const) {
    if (t.includes('"global"') && t.includes(`"param":${param}`)) console.log(`NOTE: a song lane sets ${name}, so its reading is not valid`);
  }
}

function run(param: number | null) {
  const s = structuredClone(song), q = param === null ? 1 : 16;
  if (param !== null) s.globals[param] /= q;
  const peak = Array<number>(16).fill(0), energy = Array<number>(16).fill(0);
  visit(s, startEngine(s, 44100), 44100, Math.max(0, from - 2), from, to, 64, (_, row, l, r) => {
    const k = row % 16;
    for (let i = 0; i < l.length; i++) {
      peak[k] = Math.max(peak[k], q * Math.abs(l[i]), q * Math.abs(r[i]));
      energy[k] += q * q * (l[i] ** 2 + r[i] ** 2);
    }
  });
  return { peak, energy };
}
const asIs = run(null), noLimiter = run(G.outputTrim), clean = run(G.masterGain);
const db = (v: number) => (20 * Math.log10(v + 1e-9)).toFixed(1);
const loss = (x: number, y: number) => (10 * Math.log10((x + 1e-12) / (y + 1e-12))).toFixed(1);
console.log(`peak dBFS: clean ${db(Math.max(...clean.peak))}, after the drive ${db(Math.max(...noLimiter.peak))}, after the limiter ${db(Math.max(...asIs.peak))}`);
console.log("step: clean peak dBFS / dB lost to drive and limiter / of which the limiter");
console.log(clean.peak.map((p, i) => `${i + 1}: ${db(p)}/${loss(clean.energy[i], asIs.energy[i])}/${loss(noLimiter.energy[i], asIs.energy[i])}`).join("  "));
