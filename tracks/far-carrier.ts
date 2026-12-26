// "Far Carrier": 136 BPM, A phrygian (A minor with a flat second), 256 bars. An original song, with no recorded audio in it.
//
// The idea: one mono line with one deep note and one open note a bar. The open note comes one 16th later every 16 bars, against a kick that never
// moves (openStep). Where it stands on a beat, every open note also opens the pad: bars 49, 113, 177, and 242 (step 17 of bar 241 is the downbeat
// of bar 242). At bar 145 it reaches the deep note, which moves to step 3, where the open note began. So the groove, and the wood with it, comes
// back from the break turned round by half a bar.
// The third landing is the high point: only there does the open note strike a whole chord with it, and Fmaj9 is heard. After it the song empties, and
// from bar 217 the places where the note landed come back one by one (5, 9, 13), each as one string with its own pitch, until the note itself takes the downbeat and all four beats are there.
// Steps are 16ths from 1, bars from 1. The chords are Am11, Bbmaj9#11 and Gm9 in unequal lengths over 16 bars.
//
// The parts:
// - Kick: a short sine drop under a click, with three beaters over one body, and a beat is left out only where the open note is about to move.
// - Deep note: a dark mono bass that slides, one note a bar between two kicks, which starts on the flat second and sinks to A.
// - Bass string: a muted double bass, modelled, that gives the deep note its wood.
// - Open note and its air: the note that wanders through the bar, half noise. One curve, TONE, sets its tone.
// - Pad: a slow unison, shut until the open note strikes it open. Bowed cellos, modelled, under two synth layers that waver at their own speeds.
// - Strings: steel strings, modelled: the chord of the third landing, and later the single notes that remember the landings: a different choice of the three in each bar.
// - Breath: two airy low pipes that never quite agree, one tone in five or six bars.
// - Carrier: a narrow band of noise that drifts between two notes, as from a far radio. It never stops, and is hardly there under the drums.
// - Wood, rim, shaker, clap: dry, dense loops on modelled wood, which change by section and leave the open note's step free. Only wood and shaker swing.
// - Ticks: a loop of 3 bars, so it falls differently in every bar of a block. Open hat: on 7 and 15 by turns.
// - Burst: noise one step long. It comes once in 16 bars, on the step where the open note goes next.
// - Throws: rare echoes. Only the line, its chord and the wood are thrown, into a dark echo of three 16ths.
import { CH, INST_TYPE } from "../web/src/contract.gen.ts";
import { newInsert } from "../web/src/model/inserts.ts";
import { channelId } from "../web/src/model/params.ts";
import type { SongLane } from "../web/src/model/songLanes.ts";
import { toNorm } from "../web/src/model/music.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Cell, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { barLanes, chSpec, db, dbv, fx, inRange, put } from "../web/src/model/songKit.ts";
import { add, audio, type Audio, filter, finish, gainOf, peakOf, room, warm, wow } from "../tools/instruments/dsp.ts";
import { type Kit, planKit, strum } from "../tools/instruments/kit.ts";
import { bowed, clap, hat, plucked, rim, shaker, wind, woodKnock } from "../tools/instruments/models.ts";
import { HASHES } from "./samples/far-carrier.ts";

const BARS = 256, TICKS = 12, NOTE_OFF = 254;
const CHANNEL_COUNT = 19, INSTRUMENT_SLOTS = 40;
const [KICK, DEEP, STRING, OPEN, AIR, PAD_LOW, PAD_MID, PAD_TOP, BREATH, CARRIER, WOOD, WOOD_LOW, RIM, SHAKER, TICK, HAT, CLAP, BURST, STRINGS] = Array.from({ length: CHANNEL_COUNT }, (_, i) => i);
const [I_KICK, I_DEEP, I_DEEP_SLIDE, I_STRING, I_OPEN, I_AIR, I_PAD_LOW, I_PAD_MID, I_PAD_TOP, I_BREATH, I_CARRIER, I_WOOD, I_WOOD_LOW, I_RIM, I_SHAKER, I_TICK, I_HAT, I_CLAP, I_BURST, I_KICK_SOFT, I_KICK_HARD, I_CHORD, I_MEMORY] = Array.from({ length: 23 }, (_, i) => i + 1);

const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
/** Send this hit into the echo. */
const thrown = (db: number) => ({ fx2c: fx("T"), fx2p: Math.round(255 * 10 ** (db / 20)) });
/** The bar in its block of 16, 1 to 16. */
const inBlock = (b: number) => ((b - 1) % 16) + 1;

// ------------------------------------------------------------------ the idea: where the two notes stand

/** The step of the open note: 3 in bars 17-32, then one later every 16 bars. In the last block it is 17, the first step of the next bar. */
const openStep = (b: number) => (b < 17 ? 3 : 3 + Math.floor((b - 17) / 16));
const landed = (b: number) => b >= 17 && openStep(b) % 4 === 1;
/** The deep note stands on 11 until the open note gets there, then on 3. */
const deepStep = (b: number) => (b < 145 ? 11 : 3);

type Points = [bar: number, value: number][];
/** A value that moves in straight lines between points. */
const curve = (points: Points) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};
/** How open the open note is, 0 to 1: its filter, colour, length and air all follow this one curve. */
const TONE = curve([[1, 0.12], [17, 0.15], [40, 0.35], [49, 0.7], [58, 0.85], [66, 0.5], [82, 0.25], [100, 0.4], [113, 0.75], [126, 1], [140, 0.8], [145, 0.35], [160, 0.5], [170, 0.45], [177, 0.8], [188, 1], [200, 0.55], [220, 0.4], [236, 0.3], [241, 0.5], [249, 0.6], [256, 0.2]]);

// ------------------------------------------------------------------ which bars have which parts

type Range = [from: number, to: number];
const PLAYS: Record<string, Range[]> = {
  kick: [[9, 124], [145, 248]], deep: [[17, 132], [145, 248]], open: [[17, 255]],
  wood: [[5, 80], [89, 124], [145, 192], [201, 232]], woodLow: [[25, 80], [97, 124], [145, 216], [225, 240]],
  shaker: [[33, 80], [97, 124], [161, 208]], rim: [[41, 124], [145, 216]], tick: [[1, 72], [81, 128], [145, 244]], hat: [[57, 80], [113, 124], [153, 200]], clap: [[161, 192]],
  pad: [[41, 72], [105, 144], [169, 200], [237, 254]], breath: [[105, 144], [177, 196]], carrier: [[1, 254]],
};
const plays = (part: string, b: number) => PLAYS[part].some(([x, y]) => inRange(b, x, y));

/** Beats that the kick leaves out, by bar: before the open note moves, but not every time. */
const KICK_OUT: Record<number, number[]> = { 32: [13], 48: [9, 13], 80: [13], 96: [5, 13], 112: [9, 13], 160: [13], 176: [9, 13], 208: [13], 224: [5], 240: [13] };

// ------------------------------------------------------------------ harmony

interface Harmony { name: string; /** The deep note. */ root: number; low: number[]; mid: number[]; top: number; /** The chord of the third landing, and the notes that remember the landings. */ strike: number[]; memory: [on5: number, on9: number, on13: number] }
const AM: Harmony = { name: "Am11", root: 33, low: [52, 57], mid: [60, 67], top: 74, strike: [52, 57, 62, 67], memory: [52, 57, 50] };
const BB: Harmony = { name: "Bbmaj9#11", root: 34, low: [50, 57], mid: [60, 65], top: 76, strike: [53, 57, 62, 64], memory: [53, 57, 50] };
const GM: Harmony = { name: "Gm9", root: 31, low: [50, 58], mid: [65, 69], top: 74, strike: [53, 58, 62, 69], memory: [50, 58, 50] };
const F_A: Harmony = { name: "Fmaj9 over A", root: 33, low: [53, 60], mid: [64, 69], top: 79, strike: [53, 57, 60, 64, 67], memory: [53, 57, 50] };
const STRIKES = [AM, BB, GM, F_A];
/** The first bar of each chord in a block of 16. */
const CHORDS: [number, Harmony][] = [[1, AM], [7, BB], [9, AM], [14, GM], [16, BB]];
/** The third landing: F comes in once. */
const CHORDS_THIRD: [number, Harmony][] = [[1, F_A], [7, BB], [9, AM], [13, GM], [16, BB]];
const chordsOf = (b: number) => (inRange(b, 177, 192) ? CHORDS_THIRD : CHORDS);
const harmonyAt = (b: number) => chordsOf(b).findLast(([x]) => x <= inBlock(b))![1];

/** The open note, bar by bar: [note, level in dB]. A louder note opens its filter further. Two versions, by turns. */
const OPEN_NOTES: Record<string, [number, number][]> = {
  "Am11": [[45, 0], [45, -6], [52, -3], [45, -1], [50, -8], [45, -4], [48, 0], [45, -7], [52, -1], [45, -3], [43, -5]],
  "Bbmaj9#11": [[50, -1], [53, -5], [46, -2], [53, 0]],
  "Gm9": [[50, 0], [46, -5], [53, -3]],
  "Fmaj9 over A": [[48, 0], [45, -5], [53, -1], [48, -4], [57, 0], [45, -3]],
};
const openNote = (b: number): [number, number] => {
  const h = harmonyAt(b).name, notes = OPEN_NOTES[h];
  let n = 0; for (let x = b - inBlock(b) + 1; x < b; x++) if (harmonyAt(x).name === h) n++;
  return notes[(n + 3 * (Math.floor((b - 1) / 16) % 2)) % notes.length];
};

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
/** Write a cell at a bar and step. A step may be past the end of its bar. */
const write = (b: number, step: number, ch: number, cell: Partial<Cell>) => { const row = (b - 1) * 16 + step - 1; if (row >= 0 && row < BARS * 16) put(patterns[Math.floor(row / 64)], row % 64, ch, cell); };
/** Swing: every second 16th comes late, in 96ths of a step. Only wood and shaker have it. */
const swing = (step: number, amount: number) => ({ micro: step % 2 === 0 ? amount : 0 });

// ------------------------------------------------------------------ the line

const THROWS = [3, 7, 13, 32, 47, 64, 80, 95, 112, 124, 132, 140, 144, 160, 176, 180, 184, 188, 192, 207, 215, 223, 228, 234, 240, 248, 252, 255];
const kick = (b: number) => {
  if (plays("kick", b)) for (const s of [1, 5, 9, 13]) if (!KICK_OUT[b]?.includes(s)) {
    const beat = (s - 1) / 4, turn = (b * 5 + beat * 3 + Math.floor(b / 4)) % 7; // which beater: no bar is quite the one before
    write(b, s, KICK, { note: 32, inst: turn < 2 ? I_KICK_SOFT : turn === 6 || (beat === 0 && b % 4 === 1) ? I_KICK_HARD : I_KICK, vol: [64, 63, 64, 62][beat], ...gate(3) });
  }
};
const line = (b: number) => {
  const { root } = harmonyAt(b), hint = [3, 7, 10, 13].includes(b);
  if (plays("deep", b)) {
    write(b, deepStep(b), DEEP, { note: root, inst: root === 33 ? I_DEEP_SLIDE : I_DEEP, vol: 64, ...gate(1.9) });
    write(b, deepStep(b), STRING, { note: root, inst: I_STRING, vol: dbv([0, -3, -1, -5][b % 4]), ...gate(2.2) });
  }
  if (!plays("open", b) && !hint) return;
  const [note, level] = openNote(b), tone = TONE(b), long = 0.9 + 1.9 * tone, fade = b >= 249 ? -1.5 * (b - 248) : 0;
  // At the third landing the line is steadier, so that its own chord does not cover it.
  const cell = { vol: dbv(level * (inRange(b, 177, 192) ? 0.22 : 0.55) + fade), ...gate(long), ...(THROWS.includes(b) ? thrown(-3) : {}) };
  write(b, openStep(b), OPEN, { note, inst: I_OPEN, ...cell });
  write(b, openStep(b), AIR, { note: 60 + (note - 45), inst: I_AIR, ...cell, ...gate(Math.min(1.6, long)) });
};
/** The chord that the open note strikes at the third landing: [bar of the block, dB]. */
const strikes = (b: number) => {
  if (!inRange(b, 177, 192)) return;
  const level = [0, -5, -2, -7, -1, -4, 0, -6, -1, -3, -7, 0, -2, -5, 0, -3][inBlock(b) - 1];
  write(b, openStep(b), STRINGS, { note: harmonyAt(b).strike[0], chord: STRIKES.findIndex((x) => x === harmonyAt(b)) + 9, flags: FLAG_SONG_CHORD, inst: I_CHORD, vol: dbv(level - 2), micro: 6, ...gate(14), ...(THROWS.includes(b) ? thrown(-4) : {}) });
};
/**
 * The landings remembered: a quiet string on the step where the note once landed, each landing with its own note. By bar from 217: which landings
 * (1 is step 5, 2 is step 9, 3 is step 13). No bar repeats the one before it once there are two, and all three meet only in bar 242.
 */
const MEMORY = "1 1 1 - 1 1 1 1  12 2 12 1 2 12 2 1  13 2 23 1 3 12 3 1  23 123 1 2 13 2 3 12".split(/ +/);
const memory = (b: number) => {
  for (const digit of MEMORY[b - 217]?.replace("-", "") ?? "") {
    const landing = Number(digit), step = 1 + 4 * landing;
    write(b, step, STRINGS, { note: harmonyAt(b).memory[landing - 1], inst: I_MEMORY, vol: dbv([0, -6, -3, -8, -1][(b * 2 + step) % 5]), micro: 4 + (b % 3) * 3, ...gate(3 + (b % 3)) });
  }
};
/** The burst shows where the open note goes next. */
const burst = (b: number) => { if (b >= 32 && b <= 240 && b % 16 === 0) write(b, openStep(b) + 1, BURST, { note: 60, inst: I_BURST, vol: 64, ...gate(1) }); };

// ------------------------------------------------------------------ pad, breath, carrier

const [LOW_AM, LOW_BB, LOW_GM, LOW_F, MID_AM, MID_BB, MID_GM, MID_F] = Array.from({ length: 8 }, (_, i) => i + 1);
const PAIRS: [number, number[]][] = [[LOW_AM, AM.low], [LOW_BB, BB.low], [LOW_GM, GM.low], [LOW_F, F_A.low], [MID_AM, AM.mid], [MID_BB, BB.mid], [MID_GM, GM.mid], [MID_F, F_A.mid]];
/** At most 8 letters: the app cuts names at 12. */
const CHORD_NAMES = ["Am11", "Bb#11", "Gm9", "F/A"];
const pair = (notes: number[]) => ({ note: notes[0], chord: PAIRS.find(([, x]) => x === notes)![0], flags: FLAG_SONG_CHORD });
/** The layers change chord on their own steps, so that one chord leans into the next. */
const pad = (b: number) => {
  const h = harmonyAt(b);
  if (!plays("pad", b)) { if (plays("pad", b - 1)) for (const ch of [PAD_LOW, PAD_MID, PAD_TOP]) write(b, 1, ch, { note: NOTE_OFF }); return; }
  if (plays("pad", b - 1) && chordsOf(b).every(([x]) => x !== inBlock(b))) return;
  write(b, 1, PAD_LOW, { ...pair(h.low), inst: I_PAD_LOW, vol: 64 });
  write(b, 7, PAD_MID, { ...pair(h.mid), inst: I_PAD_MID, vol: 64 });
  write(b, 12, PAD_TOP, { note: h.top, inst: I_PAD_TOP, vol: 64 });
};
/** Airy tones: [bar, step, note, bars long]. */
const BREATHS: [number, number, number, number][] = [[107, 6, 57, 2.5], [113, 14, 60, 3.5], [119, 10, 57, 3], [122, 7, 55, 3.5], [130, 4, 60, 3.5], [135, 12, 53, 1.2], [138, 6, 55, 4], [142, 15, 53, 2], [178, 6, 60, 3.5], [183, 10, 57, 2.5], [186, 3, 55, 2.5], [189, 14, 53, 2], [244, 6, 55, 3], [250, 9, 57, 4]];
const breath = (b: number) => { for (const [at, step, note, long] of BREATHS) if (at === b) { write(b, step, BREATH, { note, inst: I_BREATH, vol: 64 }); write(b, step + Math.round(long * 16), BREATH, { note: NOTE_OFF }); } };
const carrier = (b: number) => {
  if (plays("carrier", b) && !plays("carrier", b - 1)) write(b, 1, CARRIER, { note: 57, inst: I_CARRIER, vol: 64 });
  if (!plays("carrier", b) && plays("carrier", b - 1)) write(b, 1, CARRIER, { note: NOTE_OFF });
};

// ------------------------------------------------------------------ percussion

type Hits = [step: number, level: number][];
/** The wood loops, 4 bars each: [first bar of the section, wood, low wood]. From 145 on they stand half a bar later (turned), as the line does. */
const WOODS: [from: number, wood: Hits[], low: Hits[]][] = [
  [1, [[[4, 0], [15, -5]], [[2, -9], [10, -4]], [[4, -2], [9, -11], [14, -3]], [[7, -8], [12, 0]]], [[[7, -4]], [[8, 0], [16, -9]], [[6, -7]], [[2, -3], [15, -6]]]],
  [49, [[[4, -1], [12, -7]], [[7, 0]], [[2, -8], [4, -3], [15, 0]], [[10, -2], [11, -9]]], [[[8, -2]], [[15, -5]], [[8, 0], [10, -8]], [[3, -4]]]],
  [97, [[[2, -3], [7, -10], [15, 0]], [[4, -6]], [[12, 0], [14, -5]], [[2, -8], [6, -1], [16, -7]]], [[[6, 0]], [[3, -8], [14, -2]], [[7, -5]], [[11, -1]]]],
  [145, [[[4, 0], [15, -5]], [[2, -9], [10, -4]], [[4, -2], [9, -11], [14, -3]], [[7, -8], [12, 0]]], [[[7, -4]], [[8, 0], [16, -9]], [[6, -7]], [[2, -3], [15, -6]]]],
  [177, [[[7, -1]], [[4, -4], [15, -8]], [[10, 0]], [[2, -6], [4, 0], [12, -9]]], [[[2, -3]], [[8, 0]], [[14, -6]], [[7, -1], [16, -8]]]],
  [201, [[[4, -2]], [], [[14, 0], [15, -7]], [[7, -5]]], [[[8, -1]], [[6, -6]], [], [[2, -2]]]],
  [225, [[], [[12, -3]], [], [[7, -6]]], [[[11, 0]], [], [[11, -4], [14, -9]], [[11, -7]]]],
];
const turned = (b: number, s: number) => (b < 145 ? s : ((s + 7) % 16) + 1);
/** 48 steps, so it falls differently in every bar of a block. */
const TICK_LOOP: Hits = [[3, 0], [8, -6], [11, -2], [18, -4], [21, -9], [23, 0], [30, -5], [35, -1], [38, -8], [43, -3], [46, -6]];
const SHAKES = [[-8, -5, 0, -9, -10, -3, -1, -11, -7, -4, -2, -8, -12, -6, 0, -5], [-9, -3, -2, -10, -8, -6, 0, -7, -11, -5, -1, -9, -6, -4, -3, -12]];
const percussion = (b: number) => {
  const loop = (b - 1) % 4, [, wood, low] = WOODS.findLast(([from]) => from <= b)!;
  /** Nothing struck stands on the open note's step. */
  const free = (s: number) => b < 17 || (openStep(b) - 1) % 16 !== s - 1;
  if (plays("wood", b)) for (const [at, v] of wood[loop]) { const s = turned(b, at); if (free(s)) write(b, s, WOOD, { note: 60, inst: I_WOOD, vol: dbv(v), ...swing(s, 17), ...([88, 111, 159, 191, 232].includes(b + 1) && s > 9 ? thrown(-6) : {}) }); }
  if (plays("woodLow", b)) for (const [at, v] of low[loop]) { const s = turned(b, at); if (free(s)) write(b, s, WOOD_LOW, { note: 60, inst: I_WOOD_LOW, vol: dbv(v), ...swing(s, 17) }); }
  if (plays("shaker", b)) SHAKES[b % 2].forEach((v, i) => (inRange(b, 97, 124) && v < -7) || write(b, i + 1, SHAKER, { note: 60, inst: I_SHAKER, vol: dbv(v), ...swing(i + 1, 14), ...gate(0.9) }));
  if (plays("rim", b)) for (const [s, v] of (b % 8 === 3 ? [[13, 0], [16, -8]] : b % 8 === 6 ? [[10, -10], [13, -1]] : [[13, -(b % 3)]]) as Hits) if (free(s)) write(b, s, RIM, { note: 60, inst: I_RIM, vol: dbv(v) });
  if (plays("tick", b)) for (const [s, v] of TICK_LOOP) if (Math.floor((s - 1) / 16) === (b - 1) % 3) write(b, ((s - 1) % 16) + 1, TICK, { note: 60, inst: I_TICK, vol: dbv(v) });
  if (plays("hat", b)) write(b, b % 2 ? 7 : 15, HAT, { note: 60, inst: I_HAT, vol: dbv(b % 4 === 0 ? -4 : 0), ...gate(1.8) });
  if (plays("clap", b) && b % 2 === 0 && free(5)) write(b, 5, CLAP, { note: 60, inst: I_CLAP, vol: dbv(b % 8 === 0 ? -5 : 0) });
};

// ------------------------------------------------------------------ levels and slow changes

const VOL: Record<number, number> = {
  [KICK]: 1.35, [DEEP]: 0.95, [STRING]: 0.8, [OPEN]: 1.35, [AIR]: 0.9, [PAD_LOW]: 0.6, [PAD_MID]: 0.6, [PAD_TOP]: 0.45, [BREATH]: 0.4, [CARRIER]: 0.4,
  [WOOD]: 0.43, [WOOD_LOW]: 0.48, [RIM]: 0.5, [SHAKER]: 0.22, [TICK]: 0.28, [HAT]: 0.26, [CLAP]: 0.45, [BURST]: 0.5, [STRINGS]: 0.7,
};
/** How far the pad opens, 0 to 1. Without a landing it stays nearly shut. */
const PAD_OPEN = curve([[41, 0.05], [48, 0.12], [50, 0.6], [58, 1], [64, 0.8], [66, 0.25], [72, 0.05], [105, 0.05], [112, 0.15], [114, 0.7], [124, 1], [132, 0.8], [144, 0.3], [169, 0.05], [176, 0.15], [178, 0.75], [188, 1], [193, 0.4], [200, 0.05], [237, 0.05], [241, 0.3], [244, 0.8], [249, 1], [256, 0.4]]);
const PAD_DB = curve([[41, -8], [48, -4], [50, -1], [64, 0], [72, -6], [105, -7], [112, -3], [114, -1], [128, 1], [144, -3], [169, -6], [176, -3], [177, 1], [192, 1], [200, -6], [237, -7], [241, -3], [244, 0], [249, -1], [254, -5]]);
/** The pad is widest at the third landing. */
const PAD_WIDTH = curve([[41, 0.8], [64, 1], [176, 0.8], [178, 1.5], [190, 1.5], [196, 0.9], [241, 0.9], [252, 1.3]]);
/** The breath steps back where it is alone with the line, and at the third landing. */
const BREATH_DB = curve([[107, 0], [124, 0], [129, -2], [144, -2], [177, -4], [192, -4], [244, 0]]);
const CARRIER_DB = curve([[1, -8], [7, 2], [16, 0], [22, -12], [48, -15], [66, -15], [76, -5], [90, -11], [112, -15], [124, -10], [132, 0], [142, -1], [146, -12], [168, -15], [205, -13], [226, -9], [238, -2], [249, 1], [254, -8]]);
/** The kick is far off when it first comes in. */
const KICK_DB = curve([[9, -10], [16, -4], [17, 0]]);
/** The carrier drifts between E and F, in Hz, and never rests on either. */
const CARRIER_HZ = curve([[1, 1290], [6, 1360], [11, 1310], [16, 1405], [24, 1330], [37, 1400], [52, 1300], [65, 1390], [73, 1310], [84, 1370], [121, 1300], [129, 1400], [136, 1320], [146, 1390], [163, 1300], [180, 1395], [201, 1310], [214, 1385], [225, 1320], [236, 1395], [245, 1310], [253, 1360]]);

// ------------------------------------------------------------------ the instruments, modelled (tools/instruments)

/** A small, dead room: dry, but not without walls. */
const BOOTH = { t60: 0.16, size: 1.6, dark: 3200, seed: 21 };
const HALL = { t60: 2.4, size: 11, dark: 1900, seed: 22 };
/** Two sounds in one, the second `level` dB under the first. */
const both = (a: Audio, b: Audio, level: number): Audio => add(a, b, 0, (gainOf(level) * peakOf(a)) / peakOf(b));
/** Two low pipes on one tone. Neither is in tune with the other, each finds its pitch in its own time, and each has its own breath and drift. */
const twoPipes = (note: number, seconds: number, seed: number): Audio => {
  const pipe = (off: number, late: number, k: number): Audio => wow(wind(note + off - 0.3, 0.3 + 0.06 * k, seconds - late, seed + 7 * k, { reed: 0.3, air: 2, attack: 0.7 + 0.5 * k, release: 1.8, vibrato: 0.2 + 0.5 * k, swell: 5 + 3 * k, slideTo: 0.3, slideAt: 0.05 + 0.05 * k }), 13, 2, seed + k);
  const out = audio(seconds);
  add(out, pipe(-0.05, 0, 0), 0, 1, 0.5);
  return add(out, pipe(0.07, 0.45, 1), 0.45, 0.45, 0.9);
};
const kit = (): Kit => ({
  // Flesh over the strings: the note is hardly there, the box and the finger are.
  [I_STRING]: { name: "muted bass", takes: 2, half: true, width: 0.8, params: { gain: 0.8, release: 0.05 }, make: (h) => finish(warm(room(plucked([[h.notes[0]]], h.vel, 0.6, h.seed, { kind: "bass", mute: 0.8, place: 0.14, finger: 1.6 }), -16, BOOTH), 0.35), -3, 0.1) },
  [I_BREATH]: { name: "breath", share: 2, half: true, width: 1.4, params: { gain: 0.6, release: 1.4 }, make: (h) => finish(room(twoPipes(h.notes[0], 7.4, h.seed), -1, HALL), -4, 1, 0.1) },
  // Four cellos, near the bridge and hardly pressing: they fade in and out of each other for as long as the longest chord lasts.
  [I_PAD_LOW]: { name: "cellos", half: true, width: 1.4, params: { gain: 0.8, release: 1.2 }, make: (h) => finish(room(bowed([[h.notes[0]], [h.notes[1], 0.5, -2]], 0.35, 11.6, h.seed, { players: 4, low: 95, dark: 0.7, vibrato: 0.45, noise: 1.8, bite: 0.3, attack: 1.1, release: 1.5, swell: 3 }), -4, HALL), -4, 1) },
  // Steel strings, plucked softly near the middle and let ring in the hall.
  [I_CHORD]: { name: "strings", takes: 2, width: 1.5, params: { gain: 1, release: 0.7 }, make: (h) => finish(warm(room(plucked(strum(h, 0.012), 0.6, 3, h.seed, { kind: "steel", place: 0.33, mute: 0.04, finger: 1.4 }), -5, HALL), 0.3), -3, 0.8) },
  [I_MEMORY]: { name: "string", takes: 2, width: 1, params: { gain: 0.5, release: 0.5 }, make: (h) => finish(filter(room(plucked([[h.notes[0]]], 0.4, 1.8, h.seed, { kind: "steel", place: 0.13, mute: 0.2, finger: 2 }), -5, HALL), ["low", 260, 0.7, -8]), -3, 0.6, 0.0015) },
  [I_WOOD]: { name: "wood", drum: true, takes: 3, params: { gain: 1, release: 0.05 }, make: ({ seed }) => finish(warm(room(both(woodKnock(612, 0.7, seed, 0.25), woodKnock(371, 0.5, seed + 1, 0.25), -5), -15, BOOTH), 0.3)) },
  [I_WOOD_LOW]: { name: "low wood", drum: true, takes: 3, params: { gain: 1, release: 0.05 }, make: ({ seed }) => finish(warm(room(both(woodKnock(268, 0.8, seed, 0.3), shaker(0.5, seed + 2, { hz: 1500, sweep: 0.05, dark: 1, seconds: 0.3 }), -8), -14, BOOTH), 0.4)) },
  [I_RIM]: { name: "rim", drum: true, takes: 2, params: { gain: 1, release: 0.05 }, make: ({ seed }) => finish(warm(room(both(rim(0.6, seed, { hz: 438, seconds: 0.3 }), clap(0.4, seed + 1, { hands: 2, dark: 0.8, seconds: 0.3 }), -9), -13, BOOTH), 0.35)) },
  [I_SHAKER]: { name: "shaker", drum: true, takes: 3, params: { gain: 1, release: 0.03 }, make: ({ seed }) => finish(room(shaker(0.5, seed, { hz: 3900, sweep: 0.1, dark: 0.55, seconds: 0.2 }), -16, BOOTH)) },
  [I_TICK]: { name: "tick", drum: true, takes: 2, params: { gain: 1, release: 0.02 }, make: ({ seed }) => finish(filter(hat(0.4, seed, { open: 0, dark: 0.2, seconds: 0.09 }), ["hp", 4500])) },
  [I_HAT]: { name: "open hat", drum: true, width: 0.8, takes: 2, params: { gain: 1, release: 0.04 }, make: ({ seed }) => finish(room(hat(0.55, seed, { open: 0.3, dark: 0.5, seconds: 0.45 }), -16, BOOTH)) },
  [I_CLAP]: { name: "clap", drum: true, width: 0.8, takes: 2, params: { gain: 1, release: 0.05 }, make: ({ seed }) => finish(warm(room(clap(0.6, seed, { hands: 4, dark: 0.7, seconds: 0.35 }), -9, { t60: 0.3, size: 3, dark: 2600, seed: 23 }), 0.3)) },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "far-carrier", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Far Carrier";
  s.bpm = 136;
  s.ticksPerRow = TICKS;
  s.seed = 136;
  s.globals = newGlobals({
    masterGain: 1.3, masterDrive: 0.03, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.4, limiterReleaseMs: 30, duckDepth: 0,
    delayDivision: 2, delayFeedback: 0.7, delayReturn: 0.9, delayToReverb: 0.45, delayCrossfeed: 0.6, delayDrive: 0.15, delayWow: 0.25, delayFlutter: 0.1, delayLp: 1700, delayHp: 260,
    reverbModel: 1, reverbDecaySeconds: 3.6, reverbReturn: 0.9, reverbDampingHz: 2600, reverbHp: 220,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  // One body, three beaters.
  const body = { gain: 1, pitchEnv: 24, pitchDecay: 0.011, drive: 0.1, attack: 0.0008, decay: 0.34, sustain: 0, release: 0.04 };
  ins(I_KICK, INST_TYPE.kick, "kick", { ...body, click: 0.12, tone: 2400, knock: 0.05, knockHz: 900, knockDecay: 0.006 });
  ins(I_KICK_SOFT, INST_TYPE.kick, "kick soft", { ...body, click: 0.07, tone: 1700, knock: 0.035, knockHz: 720, knockDecay: 0.008 });
  ins(I_KICK_HARD, INST_TYPE.kick, "kick hard", { ...body, click: 0.17, tone: 3100, knock: 0.07, knockHz: 1080, knockDecay: 0.005 });
  const deep = { gain: 0.9, harmonics: 0.05, harmonic2: 0.12, drive: 0.15, lp: 320, attack: 0.004, decay: 0.32, sustain: 0.35, release: 0.05 };
  ins(I_DEEP, INST_TYPE.sub, "deep", deep);
  ins(I_DEEP_SLIDE, INST_TYPE.sub, "deep, from the flat second", { ...deep, pitchStart: 1, pitchEnd: 0, pitchHold: 0.03, pitchTime: 0.045 });
  ins(I_OPEN, INST_TYPE.stab, "open", { gain: 1.25, oscMix: 0.55, pulseWidth: 0.31, unison: 3, detune: 9, spread: 0.35, phaseVariation: 1, driftCents: 7, driftRateHz: 0.7, noise: 0.22, noiseGain: 8, filterSlope: 0, filterCutoff: 130, filterRes: 0.5, filterEnv: 36, filterDecay: 0.075, velocityToFilter: 14, attack: 0.002, decay: 0.2, sustain: 0.3, release: 0.09 });
  ins(I_AIR, INST_TYPE.hat, "air", { gain: 0.4, metallic: 0.05, hp: 1000, bp: 2300, bpQ: 0.7, attack: 0.002, decay: 0.09, sustain: 0.15, release: 0.05 });
  const slow = { oscMix: 0.25, pulseWidth: 0.4, unison: 4, spread: 1, phaseVariation: 1, filterSlope: 1, filterEnv: 0, noise: 0.3, noiseGain: 14, decay: 4, sustain: 0.7 };
  ins(I_PAD_MID, INST_TYPE.stab, "pad middle", { ...slow, gain: 0.7, detune: 13, driftCents: 10, driftRateHz: 0.8, filterCutoff: 3400, chordLevel2: -3, attack: 1.3, release: 1.5 });
  ins(I_PAD_TOP, INST_TYPE.stab, "pad top", { ...slow, gain: 0.5, detune: 16, driftCents: 10, driftRateHz: 1.1, filterCutoff: 2600, noise: 0.25, attack: 1.8, release: 1.7 });
  ins(I_CARRIER, INST_TYPE.stab, "carrier", { gain: 0.5, oscMix: 0, unison: 2, detune: 6, noise: 1, noiseGain: 14, filterCutoff: 6000, filterSlope: 1, filterEnv: 0, chordLevel1: 0, attack: 2, decay: 1, sustain: 1, release: 2 });
  ins(I_BURST, INST_TYPE.hat, "burst", { gain: 0.5, metallic: 0.05, hp: 1200, bp: 4200, bpQ: 0.6, attack: 0.001, decay: 0.3, sustain: 0.7, release: 0.01 });
  for (const [i, notes] of PAIRS) s.chords[i] = { name: `${i <= 4 ? "low" : "mid"} ${CHORD_NAMES[(i - 1) % 4]}`, intervals: notes.map((n) => n - notes[0]) };

  STRIKES.forEach((h, i) => (s.chords[9 + i] = { name: `all ${CHORD_NAMES[i]}`, intervals: h.strike.map((n) => n - h.strike[0]) }));

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  // Smooth random movement of the level, at a different speed in each pad layer.
  const waver = (rate: number, depth: number) => ({ lfoTarget: 4, lfoShape: 2, lfoRate: rate, lfoDepth: depth });
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("deep note", DEEP, I_DEEP), c("bass string", STRING, I_STRING, { hpHz: 85 }),
    c("open note", OPEN, I_OPEN, { hpHz: 140, resonance: 0.35, drive: 0.25, reverbSend: 0.1, width: 0.3, widthHz: 150, widthMs: 7 }), c("open air", AIR, I_AIR, { reverbSend: 0.1, width: 0.4, widthHz: 800, widthMs: 5 }),
    c("pad low", PAD_LOW, I_PAD_LOW, { hpHz: 130, width: 0.9, widthHz: 180, widthMs: 17, reverbSend: 0.25, ...waver(0.23, 0.55) }), c("pad middle", PAD_MID, I_PAD_MID, { hpHz: 180, width: 1.1, widthHz: 200, widthMs: 13, reverbSend: 0.35, ...waver(0.37, 0.65) }),
    c("pad top", PAD_TOP, I_PAD_TOP, { hpHz: 300, width: 1.3, widthHz: 300, widthMs: 21, reverbSend: 0.5, ...waver(0.61, 0.7) }),
    c("breath", BREATH, I_BREATH, { hpHz: 150, reverbSend: 0.5, delaySend: 0.2 }), c("carrier", CARRIER, I_CARRIER, { resonance: 0.9, hpHz: 700, width: 0.8, widthHz: 500, widthMs: 19, reverbSend: 0.3, ...waver(1.7, 0.5) }),
    c("wood", WOOD, I_WOOD, { pan: -0.15, reverbSend: 0.06 }), c("low wood", WOOD_LOW, I_WOOD_LOW, { pan: 0.18, reverbSend: 0.04 }), c("rim", RIM, I_RIM, { reverbSend: 0.1 }),
    c("shaker", SHAKER, I_SHAKER, { pan: 0.25 }), c("tick", TICK, I_TICK, { pan: -0.2, reverbSend: 0.1 }), c("open hat", HAT, I_HAT, { pan: 0.1 }), c("clap", CLAP, I_CLAP, { reverbSend: 0.05 }), c("burst", BURST, I_BURST, { width: 0.5, widthHz: 1500, widthMs: 9, reverbSend: 0.15 }),
    c("strings", STRINGS, I_CHORD, { hpHz: 120, reverbSend: 0.25 }),
  ], CHANNEL_COUNT);

  // The carrier is only a narrow band. Its own filter moves inside these two walls.
  s.channels[CARRIER].inserts[0] = newInsert(1, { shape: 3, hz: 1150, q: 0.8, slope: 1 });
  s.channels[CARRIER].inserts[1] = newInsert(1, { shape: 4, hz: 1560, q: 0.8, slope: 1 });

  patterns.length = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern(`bar ${first}`, CHANNEL_COUNT));
  for (let b = 1; b <= BARS; b++) for (const part of [kick, line, strikes, memory, burst, pad, breath, carrier, percussion]) part(b);
  // Patterns that are the same are kept once.
  const seen = new Map<string, number>();
  s.patterns = [];
  s.order = patterns.map((p) => { const key = JSON.stringify(p.cells); if (!seen.has(key)) { seen.set(key, s.patterns.length); s.patterns.push(p); } return seen.get(key)!; });

  const songLane = barLanes(BARS), vol = chSpec("volume"), cutoff = chSpec("cutoff"), ramp = () => true;
  /** The pad's low-pass: every open note throws it open, and it shuts again until the next. */
  const padFilter = (ch: number, shut: number, wide: number): SongLane => {
    const points: SongLane["points"] = [], point = (pos: number, hz: number) => { if (pos < BARS * 16 && pos > (points.at(-1)?.pos ?? -1)) points.push({ pos, value: toNorm(cutoff, hz) }); };
    point(0, shut);
    for (let b = 41; b <= BARS; b++) {
      if (!plays("pad", b) && !plays("pad", b - 1)) continue;
      const at = (b - 1) * 16 + openStep(b) - 1, open = PAD_OPEN(b) * (landed(b) || inRange(b, 125, 144) ? 1 : 0.5) * (1 + openNote(b)[1] / 24), top = shut * (wide / shut) ** open;
      point(at, shut * (top / shut) ** 0.12); point(at + 1, top); point(at + 4, shut * (top / shut) ** 0.7); point(at + 9, shut * (top / shut) ** 0.35);
    }
    return { target: channelId(ch, CH.cutoff), interp: 1, points };
  };
  s.songLanes = [
    songLane(channelId(KICK, CH.volume), vol, (b) => VOL[KICK] * db(KICK_DB(b)), (b) => b < 17),
    songLane(channelId(OPEN, CH.cutoff), cutoff, (b) => 700 * 10 ** TONE(b), ramp),
    songLane(channelId(OPEN, CH.eqHz), chSpec("eqHz"), (b) => 420 * 4.5 ** TONE(b), ramp),
    songLane(channelId(OPEN, CH.eqDb), chSpec("eqDb"), (b) => 3 + 4 * TONE(b), ramp),
    songLane(channelId(AIR, CH.volume), vol, (b) => VOL[AIR] * db(-14 + 14 * TONE(b)), ramp),
    padFilter(PAD_LOW, 300, 3200), padFilter(PAD_MID, 330, 4600), padFilter(PAD_TOP, 480, 6000),
    ...[PAD_LOW, PAD_MID, PAD_TOP].map((ch) => songLane(channelId(ch, CH.volume), vol, (b) => VOL[ch] * db(PAD_DB(b)), ramp)),
    ...[PAD_MID, PAD_TOP].map((ch) => songLane(channelId(ch, CH.width), chSpec("width"), PAD_WIDTH, ramp)),
    songLane(channelId(BREATH, CH.volume), vol, (b) => VOL[BREATH] * db(BREATH_DB(b)), ramp),
    songLane(channelId(CARRIER, CH.volume), vol, (b) => VOL[CARRIER] * db(CARRIER_DB(b)), ramp),
    songLane(channelId(CARRIER, CH.cutoff), cutoff, CARRIER_HZ, ramp),
  ];
  return s;
}
