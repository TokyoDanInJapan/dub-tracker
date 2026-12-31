// The voices each channel holds at each 16th, to see what to gate or shorten. Each channel is played alone, with the other
// channels' notes removed. The engine has 32 voices for the whole song.
// Usage: node tools/analysis/voices.ts SONG FROM TO      (order entries, TO not included)
//   Each digit is the most voices at that row of the entry, over the entries read (+ for 10 or more).
import { STATUS } from "../../web/src/contract.gen.ts";
import { emptyCell } from "../../web/src/model/song.ts";
import { args, entries, openSong, startEngine, visit } from "./songrun.ts";

const [ref, a, b] = args(3, "usage: node tools/analysis/voices.ts SONG FROM TO");
const song = await openSong(ref);
const [from, to] = entries(song, a, b);
const width = song.channels.length, sum = Array<number>(64).fill(0);
for (let ch = 0; ch < width; ch++) {
  const s = structuredClone(song);
  for (const p of s.patterns) p.cells = p.cells.map((c, i) => (i % width === ch ? c : emptyCell()));
  const e = startEngine(s, 22050), most = Array<number>(64).fill(0);
  visit(s, e, 22050, Math.max(0, from - 1), from, to, 128, (_, row) => { most[row] = Math.max(most[row], e.status[STATUS.activeVoices]); });
  most.forEach((v, i) => { sum[i] += v; });
  console.log(`${String(ch).padStart(2)} ${song.channels[ch].name.padEnd(14)} most ${String(Math.max(...most)).padStart(2)}  ${most.map((v) => (v > 9 ? "+" : v)).join("").replace(/(.{16})/g, "$1 ")}`);
}
console.log(`sum of the channels, most ${Math.max(...sum)}: ${sum.join(" ")}`);
