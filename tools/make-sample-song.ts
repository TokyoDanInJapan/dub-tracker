// Builds a song from the AADT dub techno sample pack in input/samples (not in git).
// The song stores only sample references: render it with
//   node tools/render.ts input/deep-station-samples.dubtracker.json --samples input/samples
// or open it in the app after importing the same folder in the Samples tab.
// Usage: node tools/make-sample-song.ts [samples dir] [-o out.json]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { INST_TYPE } from "../web/src/contract.gen.ts";
import { hashBytes } from "../web/src/samples/hash.ts";
import {
  cellAt, emptySong, newChannel, padChannels, newGlobals, newInstrument, newPattern, serialiseSong,
  type Cell, type Pattern, type SampleRef,
} from "../web/src/model/song.ts";

/** This song keeps the 16 channels it was written for. */
const CHANNEL_COUNT = 16;

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("-")) ?? "input/samples";
const out = args.includes("-o") ? args[args.indexOf("-o") + 1] : "input/deep-station-samples.dubtracker.json";
if (!existsSync(dir)) {
  console.error(`No sample folder at ${dir}.`);
  process.exit(1);
}
const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.toLowerCase().endsWith(".wav"));
const find = (name: string) => {
  const f = files.find((x) => basename(x) === name);
  if (!f) throw new Error(`${name} is not in ${dir}`);
  return join(dir, f);
};

const s = emptySong(CHANNEL_COUNT);
s.name = "Deep Station (samples)";
s.bpm = 110; // the pack's tempo: synced loops play at their own pitch
s.swing = 0;
s.seed = 110;

// Sample slots, with instruments that use them.
const KICK = 0, HAT = 1, PERC = 2, SUB = 3, STAB = 4, HATLOOP = 5, PAD = 6, FX = 7;
const picks: { slot: number; file: string; inst: string; params: Record<string, number> }[] = [
  { slot: 0, file: "DT_Bassdrum_01.wav", inst: "kick", params: { release: 0.05 } },
  { slot: 1, file: "DT_Hat_03.wav", inst: "hat", params: { release: 0.03 } },
  { slot: 2, file: "DT_Perc_02.wav", inst: "perc", params: { release: 0.05 } },
  { slot: 3, file: "DT_SubBass_01_F_110bpm.wav", inst: "sub loop", params: { syncBeats: 32, loop: 1, release: 0.05 } },
  { slot: 4, file: "DT_StabLoop_39_F_110bpm.wav", inst: "stab loop", params: { syncBeats: 16, loop: 1, release: 0.3 } },
  { slot: 5, file: "DT_HatLoop_02_110bpm.wav", inst: "hat loop", params: { syncBeats: 8, loop: 1, release: 0.05 } },
  { slot: 6, file: "DT_Pad_05_F_110bpm.wav", inst: "pad", params: { attack: 1.5, release: 4 } },
  { slot: 7, file: "DT_FxLoop_01_110bpm.wav", inst: "fx loop", params: { syncBeats: 16, loop: 1, release: 0.5 } },
];
const refs: SampleRef[] = [];
for (const p of picks) {
  const path = find(p.file);
  const bytes = readFileSync(path);
  const hash = await hashBytes(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  refs.push({ slot: p.slot, name: relative(dir, path), hash });
  s.instruments[p.slot] = newInstrument(INST_TYPE.sampler, p.inst, { sample: p.slot, ...p.params });
}
s.samples = refs;

s.globals = newGlobals({
  masterGain: 0.7, masterDrive: 0, outputTrim: 1.2,
  delayDivision: 5, delayFeedback: 0.62, delayHp: 260, delayLp: 5000, delayWow: 0.3, delayToReverb: 0.7,
  reverbDecay: 0.94, reverbDamping: 0.4, reverbPredelay: 0.012, reverbReturn: 0.8, duckDepth: 0.6, duckReturns: 0.2,
});
s.channels = padChannels([
  newChannel("kick", { defaultInstrument: KICK + 1, volume: 0.9 }),
  newChannel("hat", { defaultInstrument: HAT + 1, volume: 0.7, delaySend: 0.1, pan: 0.1 }),
  newChannel("perc", { defaultInstrument: PERC + 1, volume: 0.6, delaySend: 0.5, reverbSend: 0.5, pan: -0.25 }),
  newChannel("sub", { defaultInstrument: SUB + 1, volume: 0.8, duckAmount: 0.6 }),
  newChannel("stab", { defaultInstrument: STAB + 1, volume: 0.8, delaySend: 0.35, reverbSend: 0.45, duckAmount: 0.4 }),
  newChannel("hatloop", { defaultInstrument: HATLOOP + 1, volume: 0.45, pan: -0.1 }),
  newChannel("pad", { defaultInstrument: PAD + 1, volume: 0.6, reverbSend: 0.6, duckAmount: 0.3 }),
  newChannel("fx", { defaultInstrument: FX + 1, volume: 0.5, reverbSend: 0.3, duckAmount: 0.2 }),
], CHANNEL_COUNT);

const put = (p: Pattern, row: number, ch: number, c: Partial<Cell>) => Object.assign(cellAt(p, row, ch), c);
const T = "T".charCodeAt(0);
const kick = (p: Pattern) => { for (let r = 0; r < 64; r += 4) put(p, r, KICK, { note: 60 }); };
const hats = (p: Pattern) => { for (let r = 2; r < 64; r += 4) put(p, r, HAT, { note: 60, vol: r % 8 === 2 ? 44 : 36 }); };
const perc = (p: Pattern) => { for (const r of [12, 44, 60]) put(p, r, PERC, { note: 60, vol: 40, prob: r === 60 ? 60 : 100, ...(r === 60 ? { fx1c: T, fx1p: 0x80 } : {}) }); };
/** Patterns come in pairs: A starts the 8-bar loops (sub), B continues them. */
const pair = (name: string, a: (p: Pattern) => void, opts: { sub?: boolean } = {}) => {
  const A = newPattern(`${name} A`, CHANNEL_COUNT), B = newPattern(`${name} B`, CHANNEL_COUNT);
  for (const p of [A, B]) a(p);
  if (opts.sub) put(A, 0, SUB, { note: 60 });
  return [A, B];
};
const loop = (ch: number) => (p: Pattern) => put(p, 0, ch, { note: 60 });

const [introA, introB] = pair("intro", (p) => { kick(p); loop(FX)(p); });
put(introA, 0, PAD, { note: 60 });
const [grooveA, grooveB] = pair("groove", (p) => { kick(p); hats(p); loop(STAB)(p); loop(FX)(p); }, { sub: true });
const [peakA, peakB] = pair("peak", (p) => {
  kick(p); hats(p); perc(p); loop(STAB)(p);
  put(p, 0, HATLOOP, { note: 60 }); put(p, 32, HATLOOP, { note: 60 });
}, { sub: true });
put(peakA, 0, PAD, { note: 60 });
const [breakA, breakB] = pair("break", (p) => { loop(STAB)(p); loop(FX)(p); });
put(breakA, 0, PAD, { note: 60 });
put(breakA, 0, SUB, { note: 254 });
const outro = newPattern("outro", CHANNEL_COUNT);
kick(outro); loop(FX)(outro);
put(outro, 0, STAB, { note: 254 }); put(outro, 0, SUB, { note: 254 }); put(outro, 0, HATLOOP, { note: 254 });

s.patterns = [introA, introB, grooveA, grooveB, peakA, peakB, breakA, breakB, outro];
const rep = (n: number, ...xs: number[]) => Array.from({ length: n }, () => xs).flat();
s.order = [...rep(2, 0, 1), ...rep(4, 2, 3), ...rep(2, 4, 5), ...rep(2, 6, 7), ...rep(4, 4, 5), 2, 3, 8, 8];

writeFileSync(out, serialiseSong(s));
console.log(`wrote ${out}: ${s.order.length * 4} bars at ${s.bpm} BPM, ${refs.length} samples`);
