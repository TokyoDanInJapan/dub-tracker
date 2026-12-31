// "Iron Tide": 132 BPM, E phrygian (E minor with F natural), 224 bars. An original song, with no recorded audio in it.
// Two pieces of iron are struck in cycles that ignore the bar: one every 5 steps, one every 7, against a straight kick.
// The three come together on a downbeat only every 35 bars. Those meetings are the form: six tides of 35 bars, each from the second begun by a low gong.
// A drone rises through the whole song like a tide. One of its voices climbs a step at each meeting: E, F, G, A, B. Then it falls back.
//
// Steps are 16ths from 1, bars from 1.
//   1-35 tide 1: drone, the iron in 7, kick from 9, rumble from 17 | 36-70 tide 2: the iron in 5, sub, hats, the line from 45 |
//   71-105 tide 3: the first full part | 106-140 tide 4: no kick to 121, the iron rings long, then the kick returns |
//   141-175 tide 5: the peak, where a low drum joins every 3 steps | 176-210 tide 6: the ebb | 211-224 the iron in 7 alone, over the last of the drone.
// The iron, the gong and the scrape are modelled (tools/instruments). Everything else is the app's synths.
// - Line (the motif): an acid line of two bars, one saw through a filter close to whistling: E E F~E E D B~E, then E E G~F E~F D B. It never plays on a kick.
//   An LFO closes its filter every 3 steps, across the kick, and goes deeper as the tide rises.
// - Rumble: a dull low E on the three 16ths after each kick. Sub: E2 on the off-beats, which leans to F at the end of every fourth bar.
// - Stab: E, B and F together, once in two bars, thrown into the echo.
import { CH, G, INST_TYPE } from "../web/src/contract.gen.ts";
import { newInsert } from "../web/src/model/inserts.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { type Cell, emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { barLanes, chSpec, db, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import { type Audio, audio, Biquad, cents, finish, gainOf, midiHz, ring, Rng, room, SR, warm } from "../tools/instruments/dsp.ts";
import { type Kit, planKit } from "../tools/instruments/kit.ts";
import { HASHES } from "./samples/iron-tide.ts";

const BARS = 224, TICKS = 12, BPM = 132, BAR = 240 / BPM, NOTE_OFF = 254, INSTRUMENT_SLOTS = 20;
/** The channels, in order, with their levels. */
const LEVEL = {
  "kick": 0.85, "sub": 0.6, "rumble": 1.4, "line": 1.0, "iron in 5": 1.0, "iron in 7": 1.0, "drone low": 1.2, "drone high": 1.0, "drone rising": 1.2, "stab": 1.3,
  "hat": 0.6, "open hat": 0.36, "clap": 0.27, "low tom": 0.47, "gong": 0.9, "scrape": 0.5, "air": 1.2,
};
type Name = keyof typeof LEVEL;
const NAMES = Object.keys(LEVEL) as Name[], ch = (n: Name) => NAMES.indexOf(n);
const [I_KICK, I_SUB, I_RUMBLE, I_LINE, I_DRONE, I_STAB, I_HAT, I_OPEN_HAT, I_CLAP, I_TOM, I_AIR, I_PIPE, I_PLATE, I_GONG, I_SCRAPE] = Array.from({ length: 15 }, (_, i) => i + 1);

const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
type Curve = [bar: number, value: number][];
/** A value per bar, straight between the points. */
const curve = (points: Curve) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};
const between = (lo: number, hi: number, x: number) => lo + (hi - lo) * Math.max(0, Math.min(1, x));
/** Bar 1 to n of a cycle of n bars. */
const of = (b: number, n: number) => ((b - 1) % n) + 1;

// ------------------------------------------------------------------ the plan

/** The bars in which the cycles of 5 and 7 steps meet on a downbeat: every 35 bars. */
const TIDES = [1, 36, 71, 106, 141, 176, 211];
/** Which tide a bar is in, from 0. */
const tideOf = (b: number) => TIDES.findLastIndex((x) => x <= b);
const TIDE_NAMES = ["tide 1", "tide 2", "tide 3, full", "tide 4, break and return", "tide 5, peak", "tide 6, ebb", "the iron alone"];
/** The height of the water, 0 to 1. Each tide comes in further than the last and draws back a little at its end. After the fifth it goes out. */
const SURGE = curve([[1, 0.04], [35, 0.26], [36, 0.18], [70, 0.46], [71, 0.4], [105, 0.62], [106, 0.7], [121, 0.86], [122, 0.6], [140, 0.82], [141, 0.86], [175, 1], [176, 0.6], [210, 0.2], [224, 0.03]]);
/** How much of the line plays: each of its notes has a level of this at which it comes in. */
const DENSITY = curve([[44, 0], [48, 0.12], [52, 0.3], [70, 0.4], [71, 0.55], [105, 0.6], [106, 0.04], [117, 0.04], [122, 0.2], [140, 0.5], [141, 0.8], [175, 0.9], [176, 0.5], [190, 0.3], [199, 0.1], [210, 0.03]]);
const kickOn = (b: number) => inRange(b, 9, 105) || inRange(b, 122, 210);
const full = (b: number) => inRange(b, 71, 105) || inRange(b, 141, 175);

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
/** Write a cell at a row of the song, from 0. */
const writeRow = (row: number, n: Name, cell: Partial<Cell>) => { if (row >= 0 && row < BARS * 16) put(patterns[Math.floor(row / 64)], row % 64, ch(n), { vol: 64, ...cell }); };
/** Write a cell at a bar and step of the song. */
const write = (b: number, step: number, n: Name, cell: Partial<Cell>) => writeRow((b - 1) * 16 + step - 1, n, cell);
type Hits = [step: number, dB: number][];
const hits = (b: number, n: Name, inst: number, list: Hits, cell: Partial<Cell> = {}) => { for (const [s, v] of list) write(b, s, n, { note: 60, inst, vol: dbv(v), ...cell }); };

// ------------------------------------------------------------------ drums

/** Beats left out before a meeting, as [bar, step]. */
const NO_KICK = [[35, 13], [70, 9], [70, 13], [140, 5], [140, 9], [140, 13], [175, 13], [210, 9], [210, 13]];
const kick = (b: number) => { if (kickOn(b)) for (const s of [1, 5, 9, 13]) if (!NO_KICK.some(([x, y]) => x === b && y === s)) write(b, s, "kick", { note: 31, inst: I_KICK, ...gate(3.4) }); };
const subOn = (b: number) => inRange(b, 36, 105) || inRange(b, 130, 198);
/** The rumble: the three 16ths after each kick. It thins out at the end of the ebb. */
const rumble = (b: number) => {
  if (!inRange(b, 17, 105) && !inRange(b, 122, 204)) return;
  const leans = of(b, 4) === 4 && subOn(b); // the sub's F stands alone
  for (let beat = 0; beat < 4; beat++) [-7, -2, -4].forEach((v, i) => { if ((b < 199 || i === 1) && !(leans && beat === 3 && i > 0)) write(b, beat * 4 + i + 2, "rumble", { note: 28, inst: I_RUMBLE, vol: dbv(v - (beat === 3 && i === 2 ? 3 : 0)), ...gate(0.8) }); });
};
/** The sub: E2 on the off-beats. In the second bar of four it dips to D, and at the end of the fourth it leans to F. */
const sub = (b: number) => {
  if (!subOn(b)) return;
  for (const s of [3, 7, 11, 15]) write(b, s, "sub", { note: of(b, 4) === 4 && s === 15 ? 41 : of(b, 4) === 2 && s === 11 ? 38 : 40, inst: I_SUB, vol: dbv(s === 3 || s === 11 ? 0 : -2), ...gate(1.7) });
};
const HAT_DB = [-9, -15, -2, -12];
/** The first of every four strokes falls on a kick, so it is the softest. */
const THREE_DB = [-8, -2, -5, 0];
const TOMS: Hits[] = [[[4, -3], [7, 0], [15, -5]], [[7, -1], [10, -6], [12, -3], [15, 0]]];
const percussion = (b: number) => {
  const leans = of(b, 4) === 4 && subOn(b); // the low drum steps back under the sub's F
  if (inRange(b, 36, 105) || inRange(b, 122, 198)) for (let s = 1; s <= 16; s++) { if (of(b, 8) === 8 && s > 12) continue; write(b, s, "hat", { note: 60, inst: I_HAT, vol: dbv(HAT_DB[(s - 1) % 4] - (s === 8 ? 3 : 0)), micro: s % 2 ? 0 : 4 }); }
  if (inRange(b, 53, 105) || inRange(b, 141, 190)) hits(b, "open hat", I_OPEN_HAT, b % 2 ? [[3, -3], [7, 0], [11, -4], [15, -1]] : [[3, -2], [7, -5], [11, 0]]);
  if (full(b) && b !== 105 && b !== 175) hits(b, "clap", I_CLAP, of(b, 4) === 4 ? [[5, -2], [13, 0], [16, -8]] : [[5, -2], [13, 0]], gate(2.5));
  // In the peak the low drum plays every 3 steps: 3, 5 and 7 against the kick's 4.
  if (inRange(b, 141, 175)) { for (let s = 1; s <= 16; s++) { const at = (b - 1) * 16 + s - 1; if (at % 3 === 0 && !(b === 175 && s > 12)) write(b, s, "low tom", { note: 60, inst: I_TOM, vol: dbv(THREE_DB[(at / 3) % 4] - (leans && s === 15 ? 5 : 0)), ...gate(2.4) }); } }
  else if ((inRange(b, 71, 105) || inRange(b, 122, 198)) && b !== 140) hits(b, "low tom", I_TOM, TOMS[(b - 1) % 2].map(([s, v]) => [s, v - (leans && s === 15 ? 5 : 0)] as [number, number]), gate(2.8));
};
/** A low gong at each meeting, and a scrape on iron for two bars into it. */
const accents = (b: number) => {
  if (TIDES.includes(b) && b > 1) write(b, 1, "gong", { note: 40, inst: I_GONG, vol: dbv(b === 211 ? -3 : b === 36 ? -4 : 0) });
  if (TIDES.includes(b + 2)) write(b, 1, "scrape", { note: 60, inst: I_SCRAPE, vol: dbv(b < 36 ? -5 : 0) });
  if (of(b, 8) === 1) write(b, 1, "air", { note: 60, inst: I_AIR });
  if (b === BARS) write(b, 9, "air", { note: NOTE_OFF });
};

// ------------------------------------------------------------------ iron in cycles

/** Seconds that the iron rings without a command. The E command scales it for each hit. */
const IRON_DECAY = 1.4;
const rings = (seconds: number) => ({ fx1c: fx("E"), fx1p: Math.max(1, Math.min(255, Math.round(128 + 32 * Math.log2(seconds / IRON_DECAY)))) });
const E3 = 52, F3 = 53, G3 = 55, A3 = 57, B3 = 59, B2 = 47, D3 = 50;
/** The pipe, every 5 steps: its notes come round every 3 strokes, and its levels every 4. In the peak only (141-175) the third note is F, not B. */
const FIVE_DB = [0, -5, -2, -7];
/** The plate, every 7 steps: B and D by turns. The B plate has E over it and the D plate A: no F sharp, which would fight the F of the mode. */
const SEVEN_DB = [0, -4, -1, -6, -3];
const iron = () => {
  for (let row = 0; row < BARS * 16; row++) {
    const b = Math.floor(row / 16) + 1, s = SURGE(b), still = inRange(b, 106, 121);
    if (row % 5 === 0 && inRange(b, 36, 210)) { const i = row / 5; writeRow(row, "iron in 5", { note: i % 3 === 2 ? (b >= 141 && b <= 175 ? F3 : B3) : E3, inst: I_PIPE, vol: dbv(FIVE_DB[i % 4] - (still ? 4 : 0)), ...rings(still ? 1.2 : 0.14 + 0.4 * s) }); }
    if (row % 7 === 0 && b <= 221) { const i = row / 7; writeRow(row, "iron in 7", { note: i % 2 ? D3 : B2, inst: I_PLATE, vol: dbv(SEVEN_DB[i % 5] - (still ? 3 : 0)), ...rings(b > 216 ? 4 : still ? 3.5 : 0.25 + 1.6 * s * s) }); }
  }
};

// ------------------------------------------------------------------ the line

/**
 * Two bars. Each slot: step from 0 in the 32, the DENSITY at which it comes in, its accent (0 to 1), its note, its note in the peak's second phrase, and whether it slides from the note before.
 * No note stands on a kick.
 */
const LINE: [number, number, number, number, number, boolean][] = [
  [2, 0, 1, E3, E3, false], [3, 0.35, 0.3, E3, E3, false], [6, 0, 0.8, F3, F3, false], [7, 0.2, 0.5, E3, E3, true], [9, 0.1, 0.5, E3, E3, false], [11, 0.2, 0.4, D3, D3, false], [14, 0.05, 1, B2, B2, false], [15, 0.3, 0.5, E3, E3, true],
  [18, 0, 1, E3, E3, false], [19, 0.35, 0.3, E3, E3, false], [22, 0.08, 1, G3, A3, false], [23, 0.25, 0.5, F3, G3, true], [26, 0.1, 0.6, E3, F3, false], [27, 0.45, 0.5, F3, E3, true], [29, 0.2, 0.4, D3, E3, false], [31, 0.15, 0.8, B2, D3, false],
];
const line = () => {
  for (let phrase = 0; phrase * 32 < BARS * 16; phrase++) for (const [step, from, accent, plain, peak, slide] of LINE) {
    const row = phrase * 32 + step, b = Math.floor(row / 16) + 1, d = DENSITY(b);
    if (!inRange(b, 44, 210) || d < from || (d < 0.05 && step > 6)) continue;
    // Bars 89-96: the repeated E stays away, and every second answer is a rest.
    if (inRange(b, 89, 96) && (step % 16 === 3 || (step >= 16 && phrase % 2 === 1))) continue;
    const note = phrase % 2 === 1 && inRange(b, 141, 175) ? peak : plain, ease = Math.min(1, (d - from) / 0.1 + (from ? 0.25 : 1));
    // The notes grow longer and shorter over 9 bars.
    const long = between(1.8, 3.6, accent) * (1 + 0.3 * Math.sin((2 * Math.PI * b) / 9));
    if (slide) writeRow(row, "line", { note, inst: I_LINE, vol: dbv(-4), fx1c: fx("N"), fx1p: 7 });
    else writeRow(row, "line", { note, inst: I_LINE, vol: dbv(between(-7, 0, accent) + 6 * (ease - 1)), ...gate(step === 22 ? 2.2 : long) });
  }
};
/** The stab: E, B and F, once in two bars, into the echo. */
const stabs = (b: number) => {
  if (!inRange(b, 71, 105) && !inRange(b, 110, 121) && !inRange(b, 141, 198)) return;
  if (b % 2 === 0) write(b, 11, "stab", { note: E3, chord: 1, flags: FLAG_SONG_CHORD, inst: I_STAB, vol: dbv(of(b, 8) === 8 ? 0 : -3), ...gate(2), fx2c: fx("T"), fx2p: Math.round(255 * db(-2)) });
};

// ------------------------------------------------------------------ the drone

/** The note of the rising voice in each tide. */
const RISING = [E3, F3, G3, A3, B3, E3, E3];
/** Three parts, each struck again every 7 bars, in its own bar, so that it fades in under the end of its last note. At a meeting the rising voice slides to its new note. */
const drone = (b: number) => {
  const t = tideOf(b), bar = b - TIDES[t];
  if (b <= 220 && bar % 7 === 0) write(b, 1, "drone low", { note: B2, chord: 2, flags: FLAG_SONG_CHORD, inst: I_DRONE });
  if (inRange(b, 36, 210) && bar % 7 === 3) write(b, 1, "drone high", { note: B3, chord: 2, flags: FLAG_SONG_CHORD, inst: I_DRONE });
  if (b <= 216 && bar % 7 === 5) write(b, 1, "drone rising", { note: RISING[t], inst: I_DRONE });
  if (bar === 0 && b > 1 && b < 211) write(b, 1, "drone rising", { note: RISING[t], inst: I_DRONE, fx1c: fx("N"), fx1p: 255 });
  if (b === 211) write(b, 1, "drone high", { note: NOTE_OFF });
  if (b === 221) for (const n of ["drone low", "drone rising"] as const) write(b, 9, n, { note: NOTE_OFF });
};

// ------------------------------------------------------------------ iron, modelled

/** Tuned iron. Every tone is a close pair that beats, and dies slowly. Over it lie pairs in no key that beat faster, each with its own decay, and a dense clang, most of which dies at once. */
function struckIron(notes: number[], vel: number, seconds: number, seed: number, o: { lead?: number; hard?: number; clang?: number; body?: number; length?: number } = {}): Audio {
  const { lead = 0, hard = 0.4, clang = 1, body = 1, length = 1 } = o, out = audio(seconds), g = new Rng(seed), fixed = new Rng(notes[0] * 7 + notes.length), top = 700 + 2200 * hard * (0.5 + vel);
  const tilt = (f: number) => (1 + (f / top) ** 2) ** -0.9;
  notes.forEach((n, i) => {
    const f = midiHz(n), pan = fixed.range(0.25, 0.75), beat = fixed.range(0.35, 1.3), t = 8 * length * (300 / f) ** 0.45 * fixed.range(0.75, 1.3);
    const a = 0.24 * gainOf(i === lead % notes.length ? 0 : -g.range(3, 11)) * tilt(f);
    ring(out, 0, f, g.next(), a * 2 * pan, a * 2 * (1 - pan), 6.91 / t, 0, 1, 0.0025);
    ring(out, 0, f + beat, g.next() * 6.28, a * 1.4 * (1 - pan), a * 1.4 * pan, 6.91 / (t * 1.15), 0, 1, 0.12 + 0.25 * fixed.next());
    for (const [r, x, s] of [[2.005, 0.16, 0.5], [2.757, 0.34, 0.5], [3.41, 0.26, 0.42], [4.27, 0.24, 0.34], [5.404, 0.26, 0.26], [8.93, 0.09, 0.09]]) {
      const h = f * r * cents(fixed.gauss() * 28), p = g.range(0.2, 0.8), b = 0.24 * x * tilt(h) * 1.6 * g.range(0.5, 1.3), slow = 6.91 / (t * s * fixed.range(0.6, 1.4));
      ring(out, 0, h, g.next() * 6.28, b * 2 * p, b * 2 * (1 - p), slow, 0, 1, 0.0008);
      ring(out, 0, h + fixed.range(0.8, 4), g.next() * 6.28, b * 1.3 * (1 - p), b * 1.3 * p, slow * 0.9, 0, 1, 0.02);
    }
  });
  // The clang of the whole piece, thick from 180 Hz up.
  for (let i = 0; i < 130; i++) {
    const f = 180 * 2 ** (4.4 * ((i + g.next()) / 130)), p = g.next(), a = 0.05 * clang * tilt(f) * Math.abs(g.gauss());
    ring(out, 0, f, g.next() * 6.28, a * (0.4 + p), a * (1.4 - p), 6.91 / (g.range(0.12, 0.5) * (i % 5 ? 1 : 7 * length) * (400 / f) ** 0.35), 0, 1, 0.0006);
  }
  // What it lies on: a dull thump, and a loose bolt that rattles while the iron moves most.
  for (const [f, a, t] of [[132, 0.3, 0.14], [197, 0.22, 0.1], [288, 0.14, 0.07]]) ring(out, 0, f * cents(g.gauss() * 25), g.next(), a * body, a * body, 6.91 / t, 0, 1, 0.0012);
  const lp = new Biquad("lp", 900 + 1500 * hard), bolt = [new Biquad("bp", 1150, 1.2), new Biquad("bp", 1400, 1.2)], w = (2 * Math.PI * midiHz(notes[0])) / SR;
  for (let i = 0; i < Math.min(out.l.length, 0.6 * SR); i++) {
    const t = i / SR, thump = lp.run(g.gauss()) * 0.55 * body * Math.exp(-t / 0.007), buzz = Math.max(0, Math.sin(w * i)) ** 6 * 0.2 * clang * (1 - Math.exp(-t / 0.01)) * Math.exp(-t / 0.11), n = g.gauss();
    out.l[i] += thump + bolt[0].run(n) * buzz; out.r[i] += thump + bolt[1].run(n) * buzz;
  }
  return out;
}
/** A big flat gong: the low tones come first, and the shimmer climbs out of them during the first second. */
function lowGong(note: number, seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed), f0 = midiHz(note);
  for (const [r, a, t, up] of [[0.75, 0.5, 10, 0.02], [1, 1, 11, 0.01], [1.006, 0.6, 11, 0.4], [1.5, 0.45, 8, 0.15], [1.51, 0.3, 8, 0.6], [2.24, 0.25, 6, 0.5], [2.99, 0.16, 5, 0.7]]) { const p = g.range(0.3, 0.7); ring(out, 0, f0 * r, g.next() * 6, 0.3 * a * 2 * p, 0.3 * a * 2 * (1 - p), 6.91 / t, 0, 1, up); }
  for (let i = 0; i < 160; i++) { const f = 300 * 2 ** (3.1 * g.next()), p = g.next(), a = 0.022 * Math.abs(g.gauss()) * (1 + (f / 900) ** 2) ** -0.8; ring(out, 0, f, g.next() * 6.28, a * (0.3 + p), a * (1.3 - p), 6.91 / (g.range(1.5, 4) * (600 / f) ** 0.5), 0, 1, 0.15 + 0.5 * (f / 2500) * g.range(0.5, 1.5)); }
  const lp = new Biquad("lp", 420); for (let i = 0; i < 0.08 * SR; i++) { const x = lp.run(g.gauss()) * 1.1 * Math.exp(-i / (0.012 * SR)); out.l[i] += x; out.r[i] += x; }
  return out;
}
/** Iron dragged over iron, faster and faster: noise in small jerks through two resonances that climb. It stops dead at its end. */
function scrape(seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed), bands = [0, 1].map((c) => [new Biquad("bp", 300, 5), new Biquad("bp", 700, 6 + c), new Biquad("bp", 500, 0.7)]); let jerk = 0, wait = 0;
  for (let i = 0; i < out.l.length; i++) {
    const u = i / out.l.length;
    if (i % 64 === 0) bands.forEach((b, c) => { b[0].set("bp", 260 * 2 ** (1.5 * u * u) * (1 + 0.02 * c), 5); b[1].set("bp", 620 * 2 ** (1.3 * u * u) * (1 - 0.03 * c), 6); });
    if (--wait < 0) { jerk = g.range(0.5, 1); wait = (SR / (14 + 45 * u)) * g.range(0.5, 1.6); } jerk *= 0.9988;
    const e = u ** 2.2 * (0.35 + jerk);
    [out.l, out.r].forEach((x, c) => { const n = g.gauss(), [a, b, d] = bands[c]; x[i] = (a.run(n) + 0.7 * b.run(n) + 0.35 * d.run(n)) * e; });
  }
  return out;
}

const HALL = { t60: 2.2, size: 9, dark: 2200, seed: 41 }, SHED = { t60: 0.45, size: 4, dark: 2600, seed: 42 };
const kit = (): Kit => ({
  // A pipe: its note, and a second tone in no key over it, another one in each take.
  [I_PIPE]: { name: "iron pipe", takes: 4, width: 0.7, half: true, params: { gain: 1.4, sustain: 0, decay: IRON_DECAY, release: 0.08 }, make: ({ notes: [n], seed, take }) => finish(warm(room(struckIron([n, n + [13.3, 8.6, 17.2, 11.1][take]], 0.6, 1.8, seed, { lead: 0, hard: [0.5, 0.3, 0.6, 0.4][take], clang: [1.6, 1.2, 2, 1.4][take], body: [1.3, 1.6, 1, 1.4][take], length: 0.3 }), -13, SHED), 0.5), -3, 0.2) },
  [I_PLATE]: { name: "iron plate", takes: 2, width: 1.3, half: true, params: { gain: 1.3, sustain: 0, decay: IRON_DECAY, release: 0.3 }, make: ({ notes: [n], seed, take }) => finish(warm(room(struckIron([n, n === B2 ? n + 5 : n + 7], 0.6, 5, seed, { lead: take, hard: 0.35, clang: 1.3, length: 1.2 }), -11, SHED), 0.4), -3, 0.8) },
  [I_GONG]: { name: "low gong", width: 1.3, half: true, params: { gain: 1.3, release: 2 }, make: ({ notes: [n], seed }) => finish(room(lowGong(n, 9, seed), -9, HALL), -3, 2.5) },
  [I_SCRAPE]: { name: "scrape", drum: true, width: 1.3, half: true, params: { gain: 1.5, release: 0.05 }, make: ({ seed }) => finish(room(scrape(2 * BAR, seed), -8, SHED), -3, 0.03) },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "iron-tide", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(NAMES.length, INSTRUMENT_SLOTS);
  s.name = "Iron Tide";
  s.bpm = BPM;
  s.ticksPerRow = TICKS;
  s.seed = 35;
  s.globals = newGlobals({
    masterGain: 1.25, masterDrive: 0.1, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.6, limiterReleaseMs: 25, duckDepth: 0,
    delayDivision: 2, delayFeedback: 0.5, delayReturn: 0.7, delayToReverb: 0.4, delayCrossfeed: 0.8, delayDrive: 0.4, delayWow: 0.3, delayFlutter: 0.12, delayLp: 1500, delayHp: 280,
    reverbModel: 1, reverbDecaySeconds: 3, reverbReturn: 0.8, reverbDampingHz: 2000, reverbHp: 220, reverbPredelay: 0.02,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_KICK, INST_TYPE.kick, "kick", { gain: 1.3, tune: -0.3, pitchEnv: 31, pitchDecay: 0.018, click: 0.4, drive: 0.3, tone: 2600, knock: 0.3, knockHz: 520, knockDecay: 0.012, decay: 0.36, sustain: 0, release: 0.03, tailLevel: 0.2, tailDecay: 0.25 });
  ins(I_SUB, INST_TYPE.sub, "sub", { gain: 0.9, harmonics: 0.12, harmonic2: 0.2, drive: 0.25, lp: 400, attack: 0.004, decay: 0.6, sustain: 0.75, release: 0.05, glide: 0.03 });
  ins(I_RUMBLE, INST_TYPE.stab, "rumble", { gain: 1.4, oscMix: 0.5, pulseWidth: 0.45, unison: 2, detune: 12, spread: 0, phaseVariation: 1, noise: 0.3, noiseGain: 8, filterCutoff: 130, filterRes: 0.3, filterEnv: 24, filterDecay: 0.09, attack: 0.004, decay: 0.16, sustain: 0.2, release: 0.06 });
  ins(I_LINE, INST_TYPE.stab, "line", { gain: 1.9, oscMix: 0, unison: 2, detune: 0, spread: 0, phaseVariation: 0, driftCents: 2, driftRateHz: 0.4, filterCutoff: 160, filterRes: 0.95, filterEnv: 46, filterDecay: 0.24, velocityToFilter: 32, attack: 0.002, decay: 0.5, sustain: 0.4, release: 0.06 });
  ins(I_DRONE, INST_TYPE.stab, "drone", { gain: 0.6, oscMix: 0.45, pulseWidth: 0.36, unison: 6, detune: 17, spread: 1, phaseVariation: 1, driftCents: 8, driftRateHz: 0.2, noise: 0.7, noiseGain: 12, filterCutoff: 1700, filterRes: 0.2, filterEnv: 0, attack: 1.3, decay: 1, sustain: 1, release: 2.5, chordLevel2: -2 });
  ins(I_STAB, INST_TYPE.stab, "stab", { gain: 2, oscMix: 0.4, pulseWidth: 0.35, unison: 4, detune: 16, spread: 0.7, phaseVariation: 1, driftCents: 6, driftRateHz: 0.4, noise: 0.3, noiseGain: 9, filterCutoff: 300, filterRes: 0.5, filterEnv: 30, filterDecay: 0.12, attack: 0.002, decay: 0.3, sustain: 0.05, release: 0.12, chordLevel3: -3 });
  ins(I_HAT, INST_TYPE.hat, "hat", { gain: 2, attack: 0.001, decay: 0.03, sustain: 0, release: 0.02, hp: 4200, bp: 6200, bpQ: 1.4, metallic: 0.35 });
  ins(I_OPEN_HAT, INST_TYPE.hat, "open hat", { gain: 2, attack: 0.002, decay: 0.13, sustain: 0, release: 0.05, hp: 3600, bp: 5200, bpQ: 1, metallic: 0.55 });
  ins(I_CLAP, INST_TYPE.hat, "noise clap", { gain: 1.4, attack: 0.002, decay: 0.16, sustain: 0, release: 0.05, hp: 1000, bp: 2000, bpQ: 1.6, metallic: 0 });
  ins(I_TOM, INST_TYPE.kick, "low tom", { gain: 0.9, tune: -17, pitchEnv: 9, pitchDecay: 0.05, click: 0.05, drive: 0.3, tone: 900, decay: 0.24, sustain: 0, release: 0.04 });
  ins(I_AIR, INST_TYPE.atmos, "air", { gain: 0.5, crackle: 0.05, crackleRateHz: 3, hiss: 0, rain: 0.6, noiseModel: 1, noiseColor: -0.5, noiseHpHz: 160, noiseLpHz: 1300, noiseMotionHz: 0.11, noiseMotionOctaves: 1.1, width: 0.9, attack: 2, sustain: 1, release: 2.5 });
  s.chords[1] = { name: "E B F", intervals: [0, 7, 13] };
  s.chords[2] = { name: "fourth", intervals: [0, 5] };

  const c = (n: Name, inst: number, params: Record<string, number> = {}) => newChannel(n, { defaultInstrument: inst, volume: LEVEL[n], ...params });
  /** Each drone part swells at its own slow rate. */
  const swell = (rate: number, depth: number) => ({ lfoTarget: 4, lfoShape: 0, lfoRate: rate, lfoDepth: depth, drive: 0.3 });
  s.channels = padChannels([
    c("kick", I_KICK), c("sub", I_SUB), c("rumble", I_RUMBLE, { reverbSend: 0.12, drive: 0.3 }),
    c("line", I_LINE, { hpHz: 80, drive: 0.7, pan: 0.05, lfoTarget: 0, lfoShape: 3, lfoSync: 3, lfoDepth: 0.2 }),
    c("iron in 5", I_PIPE, { pan: -0.3, hpHz: 170, drive: 0.25, delaySend: 0.08 }), c("iron in 7", I_PLATE, { pan: 0.3, hpHz: 110, drive: 0.2, delaySend: 0.1 }),
    c("drone low", I_DRONE, { ...swell(0.061, 0.4), hpHz: 100, width: 0.8, widthHz: 150, widthMs: 17, reverbSend: 0.2 }), c("drone high", I_DRONE, { ...swell(0.097, 0.6), hpHz: 180, width: 0.9, widthHz: 200, widthMs: 13, reverbSend: 0.3 }),
    c("drone rising", I_DRONE, { ...swell(0.139, 0.5), hpHz: 120, width: 0.7, widthHz: 200, widthMs: 11, reverbSend: 0.3 }),
    c("stab", I_STAB, { width: 0.6, widthHz: 200, widthMs: 12, hpHz: 170, reverbSend: 0.3, delaySend: 0.2 }),
    c("hat", I_HAT, { pan: 0.1 }), c("open hat", I_OPEN_HAT, { pan: -0.15, reverbSend: 0.06 }), c("clap", I_CLAP, { hpHz: 180, reverbSend: 0.35 }), c("low tom", I_TOM, { hpHz: 90, pan: -0.1, reverbSend: 0.18 }),
    c("gong", I_GONG, { hpHz: 60, reverbSend: 0.3 }), c("scrape", I_SCRAPE, { hpHz: 200, reverbSend: 0.25 }), c("air", I_AIR),
  ], NAMES.length);
  // The drones, the rumble and the air dip on each kick, and swell back before the next one (type 2, the compressor, listening to the kick).
  for (const n of ["drone low", "drone high", "drone rising", "air", "rumble"] as const) s.channels[ch(n)].inserts[0] = newInsert(2, { threshold: n === "rumble" ? -16 : -22, ratio: 2.6, attack: 0.003, release: 0.07, knee: 6, makeup: 2.5, source: ch("kick") });

  patterns.length = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern(`${TIDE_NAMES[tideOf(first)]} ${first}`, NAMES.length));
  iron(); line();
  for (let b = 1; b <= BARS; b++) for (const part of [kick, rumble, sub, percussion, accents, stabs, drone]) part(b);
  s.patterns = [...patterns];
  s.order = patterns.map((_, i) => i);

  const songLane = barLanes(BARS), smooth = () => true;
  const lane = (n: Name, key: "volume" | "cutoff" | "resonance" | "lfoDepth" | "reverbSend" | "delaySend", value: (b: number) => number) => songLane(channelId(ch(n), CH[key]), chSpec(key), value, smooth);
  const level = (n: Name, points: Curve) => lane(n, "volume", (b) => LEVEL[n] * db(curve(points)(b)));
  const DRONES: Name[] = ["drone low", "drone high", "drone rising"], IRON: Name[] = ["iron in 5", "iron in 7"];
  s.songLanes = [
    // The tide: the drone grows and opens through the whole song.
    ...DRONES.map((n) => lane(n, "volume", (b) => LEVEL[n] * db(between(-14, -3, SURGE(b)) + (inRange(b, 106, 121) ? 3 : 0)))),
    ...DRONES.map((n, i) => lane(n, "cutoff", (b) => 300 * 2 ** (2.5 * SURGE(b) + 0.35 * Math.sin((2 * Math.PI * b) / [9, 13, 11][i])))),
    // The iron opens, rings longer (in its notes) and moves back into the room.
    ...IRON.map((n) => lane(n, "cutoff", (b) => 1300 * 2 ** (1.7 * SURGE(b)))),
    ...IRON.map((n) => lane(n, "reverbSend", (b) => 0.05 + 0.35 * SURGE(b) + (inRange(b, 106, 121) ? 0.2 : 0))),
    level("iron in 7", [[1, 0], [36, -1], [71, -2], [106, 0], [122, -2], [176, -1], [211, 1], [221, 0]]),
    level("iron in 5", [[36, -6], [44, -1], [71, -2], [106, -1], [122, -2], [141, -1], [176, -2], [199, -4], [210, -9]]),
    // The line opens with the tide, its filter rings more, and the LFO in threes moves it further.
    lane("line", "cutoff", (b) => 900 * 2 ** (2 * SURGE(b) + 0.5 * Math.sin((2 * Math.PI * b) / 7))),
    lane("line", "lfoDepth", (b) => between(0.3, 0.7, SURGE(b))),
    lane("line", "resonance", (b) => between(0.45, 0.78, SURGE(b))),
    lane("line", "delaySend", (b) => (inRange(b, 106, 121) ? 0.5 : between(0, 0.3, (SURGE(b) - 0.3) / 0.7))),
    lane("line", "reverbSend", (b) => between(0.03, 0.3, SURGE(b))),
    level("line", [[44, -7.6], [52, -3.6], [71, -3.6], [105, -3.6], [106, -5.6], [122, -4.6], [141, -1.6], [175, -1.6], [176, -3.6], [199, -6.6], [210, -10.6]]),
    lane("rumble", "cutoff", (b) => 240 * 2 ** (1.3 * SURGE(b))),
    level("rumble", [[17, -6], [25, -1], [36, 0], [105, 0], [122, -3], [130, 0], [175, 0.5], [176, 0], [204, -4]]),
    level("kick", [[9, -8], [17, -2], [36, -1], [71, -1.2], [105, -1.2], [122, -5], [130, -1], [141, 0], [198, 0], [210, -5]]),
    level("sub", [[36, -2], [71, -1.7], [105, -1.7], [130, -2], [141, 0], [175, 0], [176, -1], [198, -3]]),
    level("hat", [[36, -8], [44, -2], [71, 0], [105, 0], [122, -5], [141, 1.5], [175, 1.5], [176, -2], [198, -8]]),
    level("low tom", [[71, -2], [105, 0], [122, -6], [141, 0], [175, 0], [198, -6]]),
    level("stab", [[71, -3], [105, 0], [110, -2], [141, 0], [175, 1], [176, -3], [198, -9]]),
    level("air", [[1, -2], [36, -8], [105, -9], [106, -2], [121, 0], [122, -9], [175, -9], [176, -6], [211, -2], [224, -6]]),
    songLane(globalId(G.reverbDecaySeconds), gSpec("reverbDecaySeconds"), (b) => between(1.4, 4.2, SURGE(b)) + (inRange(b, 106, 121) ? 1.5 : 0), smooth),
    songLane(globalId(G.delayFeedback), gSpec("delayFeedback"), (b) => between(0.35, 0.66, SURGE(b)), smooth),
  ];
  return s;
}
