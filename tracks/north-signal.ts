// "North Signal": 126 BPM, F sharp minor, 208 bars. An original song, with no recorded audio in it. Bars and steps (16ths) count from 1.
//
// The main idea is the same: one low voice is held, and a narrow band of resonance walks over its overtones. Here the walk never stops. It has seven places and
// moves every eighth note, so it takes 14 steps against the bar's 16 and comes home every 7 bars. Under it a round, resonant line goes round in 5 steps, and
// the toms in 3. The harmony stays on F# minor. Only in bars 89-112 the held voice sinks to E2, so that the same walk gives E, B, D and F# over a B minor colour.
// The tune is a slow line of six notes (C# D C# A G# B), on a worn synth. The top drone has its last two notes from the start, before the line comes.
//   1-16 the voice closes to one tone, drone | 17-32 the line in 5, toms from 25 | 33-40 broken kick and sub | 41-88 first full part: the tune at 49, 57 and 81, and four bars without kick from 69 |
//   89-112 no kick: the voice on E2, the tune a step lower | 113-160 the peak: the walk reaches C#6, the tune has more notes; the line gets its fifth note and the clap its second beat at 129, and bar 144 has no kick | 161-184 parts leave | 185-208 the first three notes of the tune
//
// How to edit it: HEAT is the one curve that opens the filters and thins the hats. REACH has the tones of the walk, CELLS the notes of the line in 5, TUNES the tune.
// The parts:
// - Voice: a held saw voice with a band that opens to each new overtone and closes on it (two steep filters, moved by song lanes).
// - Line: a resonant synth, low, in cells of 5 sixteenths. Its notes change from part to part, and its filter, resonance and decay never stand still.
// - Tune: two drifting saws through a soft filter, into a worn echo.
// - Drone: F#3 and C#4, and one higher tone. Sub: long notes in the gaps of the kick.
// - Drums: a broken kick (1, 7, 11), a clap of noise on 4, a rim, hats whose accents follow the walk's 7, three toms in 3.
import { CH, G, INST_TYPE } from "../web/src/contract.gen.ts";
import { newInsert } from "../web/src/model/inserts.ts";
import { toNorm } from "../web/src/model/music.ts";
import { channelId, globalId, insertId, insertTypeSpec } from "../web/src/model/params.ts";
import { type Cell, emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { barLanes, chSpec, db, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import type { SongLane } from "../web/src/model/songLanes.ts";
import { midiHz } from "../tools/instruments/dsp.ts";
import { planKit, type Kit } from "../tools/instruments/kit.ts";
import { HASHES } from "./samples/north-signal.ts";

const BPM = 126, BARS = 208, TICKS = 12, NOTE_OFF = 254, INSTRUMENT_SLOTS = 24;
const NAMES = ["kick", "sub", "voice", "line in 5", "tune", "drone low", "drone high", "hat", "rim", "clap", "toms", "bed", "low sine"];
const CHANNEL_COUNT = NAMES.length;
const [KICK, SUB, VOICE, LINE, TUNE, DRONE_LOW, DRONE_HIGH, HAT, RIM, CLAP, TOMS, BED, LOW] = NAMES.map((_, i) => i);
const [I_KICK, I_SUB, I_VOICE, I_VOICE_SLOW, I_LINE, I_TUNE, I_DRONE_LOW, I_DRONE_HIGH, I_HAT, I_RIM, I_CLAP, I_TOM, I_BED, I_LOW] = Array.from({ length: 14 }, (_, i) => i + 1);
const E2 = 40, Fs2 = 42;

type Curve = [number, number][];
/** A value that moves in straight lines between [bar, value] points. The same bar twice is a jump. */
const curve = (points: Curve) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next || next[0] === x0 ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};
const between = (lo: number, hi: number, x: number) => lo + (hi - lo) * Math.max(0, Math.min(1, x));
const any = (b: number, spans: [number, number][]) => spans.some(([from, to]) => inRange(b, from, to));
const wave = (b: number, period: number, phase = 0) => Math.sin((2 * Math.PI * (b + phase)) / period);

// ------------------------------------------------------------------ the song plan

/** 0 is closed and dry, 1 is the peak. */
const HEAT: Curve = [[1, 0.05], [17, 0.15], [33, 0.35], [41, 0.5], [72, 0.6], [73, 0.66], [88, 0.74], [89, 0.42], [104, 0.5], [112, 0.7], [113, 0.9], [145, 1], [160, 0.95], [161, 0.65], [184, 0.4], [208, 0.05]];
const heat = curve(HEAT);
/** The bars in which the held voice is on E2. */
const LOW_ROOT: [number, number] = [89, 112];
const KICK_ON: [number, number][] = [[33, 68], [73, 88], [113, 143], [145, 176]];
const SUB_ON: [number, number][] = [[33, 68], [73, 88], [113, 143], [145, 168]];

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
/** Write a cell at a row of the song, from 0. */
const writeRow = (row: number, ch: number, cell: Partial<Cell>) => { if (row >= 0 && row < BARS * 16) put(patterns[Math.floor(row / 64)], row % 64, ch, cell); };
/** Write a cell at a bar and step of the song. */
const write = (b: number, step: number, ch: number, cell: Partial<Cell>) => writeRow((b - 1) * 16 + step - 1, ch, cell);
const barOf = (row: number) => Math.floor(row / 16) + 1;
const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
const glide = (steps: number) => ({ fx1c: fx("N"), fx1p: Math.round(steps * TICKS) });
/** Makes the end of this hit longer (over 1) or shorter. */
const ringOut = (times: number) => ({ fx2c: fx("E"), fx2p: Math.max(0, Math.min(255, Math.round(128 + 32 * Math.log2(times)))) });

// ------------------------------------------------------------------ the voice: a walk in seven

/** The note under the voice at a song step (from 0). */
const rootAt = (at: number) => (inRange(barOf(at), ...LOW_ROOT) ? E2 : Fs2);
/** The glides of the held note: 12 steps down from bar 89, 3 steps up from bar 113. The band moves with them. */
const GLIDE_DOWN = 12, GLIDE_UP = 3;
const rootHz = (at: number) => {
  const down = (at - (LOW_ROOT[0] - 1) * 16) / GLIDE_DOWN, up = (at - LOW_ROOT[1] * 16) / GLIDE_UP;
  return midiHz(up >= 0 ? E2 + 2 * Math.min(1, up) : down >= 0 ? Fs2 - 2 * Math.min(1, down) : Fs2);
};
/**
 * The seven tones of the walk, from each bar on, as overtones of the held note. F#2 has 3 = C#4, 4 = F#4, 6 = C#5, 7 = E5, 8 = F#5, 9 = G#5, 12 = C#6.
 * E2 has 3 = B3, 4 = E4, 6 = B4, 7 = D5, 8 = E5, 9 = F#5. The 5th and 10th are never used: over F# they are A#.
 */
const REACH: [number, number[]][] = [
  [1, [4, 4, 6, 4, 6, 6, 3]], [17, [4, 6, 6, 7, 6, 4, 3]], [41, [4, 6, 8, 7, 9, 6, 3]], [73, [4, 6, 8, 7, 9, 8, 6]], [89, [4, 6, 8, 7, 9, 6, 3]],
  [113, [4, 6, 8, 7, 9, 12, 6]], [161, [4, 6, 8, 7, 9, 6, 3]], [185, [4, 6, 6, 7, 6, 4, 3]], [197, [4, 4, 6, 4, 6, 6, 3]],
];
/** The level of each place, in dB. The first leans, and the hats lean with it. */
const PLACE_DB = [0, -4, -2, -5, -1, -4, -6], WALK_STEP = 2, WALK_FROM = 65, WALK_TO = 204;
/** One step of the voice: the song step it starts on (from 0), its length, the overtone and a level in dB. After the `last` step the voice shuts. */
interface Step { at: number; length: number; overtone: number; db: number; last: boolean }
function voiceSteps(): Step[] {
  // The song starts with the band wide open. It closes on F#4 over four bars, and then the walk begins.
  const out: Step[] = [{ at: 0, length: WALK_FROM - 1, overtone: 4, db: 0, last: false }];
  for (let at = WALK_FROM - 1, place = 0; at < WALK_TO * 16; at += WALK_STEP, place++) {
    const b = barOf(at), reach = REACH.findLast(([x]) => x <= b)![1];
    out.push({ at, length: WALK_STEP, overtone: reach[place % 7], db: PLACE_DB[place % 7] + 1.5 * wave(b, 11), last: false });
  }
  out.push({ at: WALK_TO * 16, length: 40, overtone: 4, db: 0, last: true });
  return out;
}
const VOICE_STEPS = voiceSteps();
/** A step falls away in stairs of one 16th, in dB. */
const FALL: [number, number][] = [[0, 0], [1, -4], [2, -7], [4, -10], [8, -14], [16, -19], [28, -26]];
/** The held note, struck again every 8 bars. It glides down to E2 at bar 89 and back up at bar 113. */
const voice = (b: number) => {
  if (b === LOW_ROOT[0]) write(b, 1, VOICE, { note: E2, ...glide(GLIDE_DOWN) });
  else if (b === LOW_ROOT[1] + 1) write(b, 1, VOICE, { note: Fs2, ...glide(GLIDE_UP) });
  else if (b % 8 === 1 && b <= 201) write(b, 1, VOICE, { note: rootAt((b - 1) * 16), inst: b === 1 ? I_VOICE_SLOW : I_VOICE, vol: 64 });
  if (b === 207) write(b, 9, VOICE, { note: NOTE_OFF });
};

// ------------------------------------------------------------------ the line in 5

/** The cell of 5 sixteenths, from each bar on: F#2, A2, B2, C#3 and E3 only. 0 is a rest. Its notes change, and never its length. */
const CELLS: [number, number[]][] = [
  [17, [42, 0, 49, 0, 0]], [33, [42, 0, 49, 45, 0]], [65, [42, 0, 49, 45, 52]], [89, [42, 0, 47, 45, 52]], [113, [42, 0, 49, 45, 52]], [129, [42, 47, 49, 45, 52]], [161, [42, 0, 49, 45, 0]], [185, [42, 0, 49, 0, 0]],
];
const LINE_TO = 200;
/** The bars in which the tune holds D4. There the line plays B2 and not C#3, so that the D has no C# under it but the drone's, which is soft. */
const TUNE_ON_D = new Set<number>();
const line = () => {
  for (let at = 16 * 16; at < LINE_TO * 16; at++) {
    const b = barOf(at), cell = CELLS.findLast(([x]) => x <= b)![1][at % 5], note = cell === 49 && TUNE_ON_D.has(b) ? 47 : cell;
    if (!note) continue;
    // The accents go round in 3, and the length of the notes swells and sinks over 9 bars.
    writeRow(at, LINE, { note, inst: I_LINE, vol: dbv([0, -5, -3][at % 3] - (at % 5 === 0 ? 0 : 1.5)), ...gate(1.6), ...ringOut(2 ** (0.7 * wave(b, 9) + 0.5 * heat(b) - 0.3)) });
  }
};

// ------------------------------------------------------------------ the tune

/** Each tune is 8 bars: [bar, step, note]. A note of 0 ends the last one. */
type Tune = [number, number, number][];
/** C#4, up to D4 and back, down to A3 and G#3, and B3 to turn it round. */
const TUNE_FIRST: Tune = [[1, 1, 61], [3, 1, 62], [4, 1, 61], [5, 1, 57], [7, 1, 56], [8, 1, 59], [8, 15, 0]];
/** The same, but its last note falls to F#3. */
const TUNE_CLOSED: Tune = [[1, 1, 61], [3, 1, 62], [4, 1, 61], [5, 1, 57], [7, 1, 56], [8, 1, 54], [8, 15, 0]];
/** Over the voice on E2, a step lower: B3 C#4 B3, A3, F#3 A3. */
const TUNE_LOW: Tune = [[1, 1, 59], [3, 1, 61], [4, 1, 59], [5, 1, 57], [7, 1, 54], [8, 1, 57], [8, 15, 0]];
/** At the peak, two more notes lead into the changes: E4 before the D4, and B3 before the G#3. */
const TUNE_PEAK: Tune = [[1, 1, 61], [2, 11, 64], [3, 1, 62], [4, 1, 61], [5, 1, 57], [6, 11, 59], [7, 1, 56], [8, 1, 59], [8, 15, 0]];
const TUNE_PEAK_CLOSED: Tune = [[1, 1, 61], [2, 11, 64], [3, 1, 62], [4, 1, 61], [5, 1, 57], [6, 11, 59], [7, 1, 56], [8, 1, 54], [8, 15, 0]];
/** The first three notes, and the first alone. */
const TUNE_THREE: Tune = [[1, 1, 61], [3, 1, 62], [4, 1, 61], [6, 1, 0]], TUNE_ONE: Tune = [[1, 1, 61], [3, 9, 0]];
/** The bar on which each tune starts. */
const TUNES: [number, Tune][] = [[49, TUNE_FIRST], [57, TUNE_CLOSED], [81, TUNE_FIRST], [97, TUNE_LOW], [105, TUNE_LOW], [121, TUNE_PEAK], [129, TUNE_PEAK_CLOSED], [145, TUNE_PEAK], [153, TUNE_PEAK_CLOSED], [169, TUNE_CLOSED], [185, TUNE_THREE], [193, TUNE_THREE], [201, TUNE_ONE]];
for (const [first, notes] of TUNES) notes.forEach(([bar, , note], i) => { if (note === 62) for (let b = first + bar - 1; b < first + notes[i + 1][0] - 1; b++) TUNE_ON_D.add(b); });
const tune = () => { for (const [first, notes] of TUNES) for (const [bar, s, note] of notes) write(first + bar - 1, s, TUNE, note ? { note, inst: I_TUNE, vol: dbv(s === 1 ? 0 : -3) } : { note: NOTE_OFF }); };

// ------------------------------------------------------------------ drone

/** The top tone of the drone in each bar of 8: A4, and the tune's last two notes an octave higher. Over the voice on E2 it is D4, with F#4 and A4, and F#4 also in the third bar, where the tune has C#4. */
const droneHigh = (b: number) => (inRange(b, ...LOW_ROOT) ? [62, 62, 66, 62, 62, 62, 66, 69] : [69, 69, 69, 69, 69, 69, 68, 71])[(b - 1) % 8];
const drone = (b: number) => {
  if (b > 204) { if (b === 205) for (const ch of [DRONE_LOW, DRONE_HIGH]) write(b, 9, ch, { note: NOTE_OFF }); return; }
  // The low layer is a fifth: F#3 and C#4, or B2 and F#3 under the voice on E2.
  if (b === 1 || b === LOW_ROOT[0] || b === LOW_ROOT[1] + 1 || b % 16 === 1) write(b, 1, DRONE_LOW, { note: inRange(b, ...LOW_ROOT) ? 47 : 54, chord: 1, flags: FLAG_SONG_CHORD, inst: I_DRONE_LOW, vol: 64 });
  if (b >= 9 && (b === 9 || droneHigh(b) !== droneHigh(b - 1))) write(b, 1, DRONE_HIGH, { note: droneHigh(b), inst: I_DRONE_HIGH, vol: 64 });
};

// ------------------------------------------------------------------ low end and drums

/** Two bars of the broken kick: [step, dB]. In bars 161-176 only 1 and 11 are left. */
const KICKS: [number, number][][] = [[[1, 0], [7, -1], [11, 0]], [[1, 0], [7, -1], [11, 0], [16, -7]]];
const NO_KICK: [number, number][] = [[40, 11], [68, 11], [68, 16], [88, 7], [88, 11], [88, 16], [128, 11], [128, 16], [160, 11], [160, 16], [176, 11]];
const kick = (b: number) => {
  if (!any(b, KICK_ON)) return;
  for (const [s, v] of KICKS[(b - 1) % 2]) if (!(b > 160 && s !== 1 && s !== 11) && !NO_KICK.some(([x, y]) => x === b && y === s)) write(b, s, KICK, { note: 30, inst: I_KICK, vol: dbv(v), ...gate(3) });
};
/** The sub: F#1, long, in the gaps of the kick. */
const sub = (b: number) => { if (any(b, SUB_ON)) for (const [s, length, v] of b % 2 ? [[3, 3.7, 0], [13, 3.6, -1]] : [[3, 3.7, 0], [13, 2.7, -1]]) write(b, s, SUB, { note: 30, inst: I_SUB, vol: dbv(v), ...gate(length) }); };
const lowSine = (b: number) => { for (const [from, to] of [[89, 112], [185, 204]]) { if (b === from) write(b, 1, LOW, { note: 30, inst: I_LOW, vol: 64 }); if (b === to) write(b, 13, LOW, { note: NOTE_OFF }); } };

/** The hats: a level for each of the walk's 14 steps. The soft ones stay away while HEAT is low. */
const HAT_DB = [0, -9, -5, -11, -3, -9, -6, -12, -4, -9, -7, -11, -2, -10];
const hats = () => { for (let at = 8 * 16; at < 192 * 16; at++) { const b = barOf(at), v = HAT_DB[(at + 64 * 14 - (WALK_FROM - 1)) % 14]; if (v >= between(-4, -13, heat(b) / 0.6)) writeRow(at, HAT, { note: 60, inst: I_HAT, vol: dbv(v), ...gate(0.9) }); } };
/** The toms: one every 3 sixteenths. The notes (F#2, F#2, E3, C#3) go round in 4 and the levels in 5. Thin: only every second one. */
const TOM_NOTES = [42, 42, 52, 49], TOM_DB = [0, -6, -3, -8, -4];
const TOMS_ON: [number, number][] = [[25, 184]], TOMS_FULL: [number, number][] = [[41, 88], [105, 160]];
const toms = () => { for (let at = 0, n = 0; at < BARS * 16; at += 3, n++) { const b = barOf(at); if (any(b, TOMS_ON) && (any(b, TOMS_FULL) || n % 2 === 0)) writeRow(at, TOMS, { note: TOM_NOTES[n % 4], inst: I_TOM, vol: dbv(TOM_DB[n % 5]), ...gate(2.5) }); } };
const RIMS: [number, number][][] = [[[4, 0], [10, -5]], [[4, -2], [15, -1]], [[4, 0], [10, -6], [14, -8]], [[6, -3], [15, 0]]];
const drums = (b: number) => {
  if (any(b, [[33, 88], [105, 176]])) for (const [s, v] of RIMS[(b - 1) % 4]) write(b, s, RIM, { note: 60, inst: I_RIM, vol: dbv(v), ...gate(2) });
  // The clap is on 4. From 129 to 160 a softer one is on 2 as well.
  if (any(b, [[41, 88], [113, 176]]) && b % 16 !== 0) write(b, 13, CLAP, { note: 60, inst: I_CLAP, vol: 64, ...gate(2.6) });
  if (inRange(b, 129, 160)) write(b, 5, CLAP, { note: 60, inst: I_CLAP, vol: dbv(-5), ...gate(2.2) });
};
const bed = (b: number) => { if (b === 1) write(b, 1, BED, { note: 60, inst: I_BED, vol: 64 }); if (b === 207) write(b, 1, BED, { note: NOTE_OFF }); };

// ------------------------------------------------------------------ levels

const VOL: Record<number, number> = {
  [KICK]: 1.0, [SUB]: 0.75, [VOICE]: 0.4, [LINE]: 1.5, [TUNE]: 0.9, [DRONE_LOW]: 0.8, [DRONE_HIGH]: 0.85, [HAT]: 0.9, [RIM]: 1.5, [CLAP]: 0.45, [TOMS]: 1.2, [BED]: 0.35, [LOW]: 0.3,
};
/** Fades, in dB over the level above: [bar, dB]. */
const LEVELS: [number, Curve][] = [
  [KICK, [[33, -4], [41, 0], [112, 0], [113, 0.5], [160, 0.5], [176, -4]]],
  [SUB, [[33, -5], [41, 0], [160, 0], [168, -5]]],
  [LINE, [[17, -10], [33, -3], [41, -1], [72, -1], [73, 0], [88, 0], [89, -3], [104, -3], [112, -1], [113, -1.5], [128, -1.5], [129, -2.5], [160, -2.5], [161, -1], [184, -3], [200, -12]]],
  [TUNE, [[49, 0], [112, 0], [121, 1.5], [160, 1.5], [169, 0], [185, -1], [201, -4], [208, -8]]],
  [DRONE_LOW, [[1, -12], [9, -2], [33, -2], [41, -3], [88, -3], [89, 0], [112, 0], [113, -2], [160, -2], [185, 0], [198, -3], [206, -16]]],
  [DRONE_HIGH, [[9, -10], [25, -2], [41, -3], [88, -3], [89, 0], [112, 0], [113, -1], [160, -1], [185, 0], [198, -4], [206, -18]]],
  [HAT, [[9, -8], [33, -2], [41, 0], [88, 0], [89, -3], [112, -1], [113, 1], [160, 1], [176, -4], [192, -12]]],
  [TOMS, [[25, -8], [41, -3], [72, -2], [73, 0], [88, 0], [89, -2], [105, -1], [112, 1.5], [113, 1], [160, 1], [161, -2], [184, -10]]],
  [RIM, [[33, -3], [41, 0], [160, 0], [176, -6]]],
  [BED, [[1, -8], [9, 0], [33, -4], [88, -6], [90, 0], [112, 0], [114, -8], [160, -8], [185, 0], [200, 0], [208, -10]]],
  [LOW, [[89, -8], [93, 0], [108, 0], [112, -6], [185, -8], [189, 0], [198, -2], [204, -14]]],
];
/** The level of the voice from bar to bar: the top of each of its steps. */
const VOICE_LEVEL: Curve = [[1, -6], [5, -2], [17, 0], [41, -1], [88, -1], [89, 0], [112, 0], [113, 0], [160, 0], [185, 1], [198, -2], [205, -6]];

// ------------------------------------------------------------------ the song

const kit = (): Kit => ({});
/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. This version has none. */
export const plan = () => planKit(compose(), "north-signal", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "North Signal";
  s.bpm = BPM;
  s.ticksPerRow = TICKS;
  s.seed = 126;
  s.globals = newGlobals({
    masterGain: 1.1, masterDrive: 0.06, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.6, limiterReleaseMs: 40, duckDepth: 0,
    delayDivision: 2, delayFeedback: 0.58, delayReturn: 0.75, delayToReverb: 0.45, delayCrossfeed: 0.8, delayDrive: 0.4, delayWow: 0.45, delayFlutter: 0.18, delayLp: 1500, delayHp: 300,
    reverbModel: 1, reverbDecaySeconds: 3.8, reverbReturn: 0.85, reverbDampingHz: 2100, reverbHp: 220, reverbPredelay: 0.03,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_KICK, INST_TYPE.kick, "kick", { gain: 1.25, pitchEnv: 27, pitchDecay: 0.024, click: 0.3, drive: 0.2, tone: 2600, knock: 0.25, knockHz: 650, knockDecay: 0.012, decay: 0.3, sustain: 0, release: 0.03, tailLevel: 0.2, tailDecay: 0.25 });
  ins(I_SUB, INST_TYPE.sub, "sub", { gain: 1, harmonics: 0.22, harmonic2: 0.35, drive: 0.25, lp: 480, attack: 0.008, decay: 0.9, sustain: 0.8, release: 0.06 });
  ins(I_LOW, INST_TYPE.sub, "low sine", { gain: 1, harmonics: 0.05, harmonic2: 0.2, lp: 300, attack: 1.5, decay: 1, sustain: 1, release: 0.4 });
  // The held voice: saws that drift apart, so that every overtone beats at its own speed, with some breath.
  const held = { gain: 0.7, oscMix: 0, unison: 3, detune: 7, spread: 0.35, phaseVariation: 1, driftCents: 5, driftRateHz: 0.35, noise: 0.25, noiseGain: 12, filterCutoff: 2600, filterRes: 0, filterEnv: 0, attack: 0.05, decay: 1, sustain: 1, release: 0.8 };
  ins(I_VOICE, INST_TYPE.stab, "voice", held);
  ins(I_VOICE_SLOW, INST_TYPE.stab, "voice, slow start", { ...held, attack: 0.4 });
  ins(I_LINE, INST_TYPE.stab, "line", { gain: 2, oscMix: 0.7, pulseWidth: 0.45, unison: 2, detune: 5, spread: 0.3, phaseVariation: 1, driftCents: 4, driftRateHz: 0.4, filterCutoff: 240, filterRes: 0.68, filterEnv: 30, filterDecay: 0.1, velocityToFilter: 16, attack: 0.002, decay: 0.24, sustain: 0, release: 0.1 });
  ins(I_TUNE, INST_TYPE.stab, "tune", { gain: 1.4, oscMix: 0.2, pulseWidth: 0.4, unison: 2, detune: 11, spread: 0.5, phaseVariation: 1, driftCents: 10, driftRateHz: 0.3, noise: 0.15, noiseGain: 8, filterCutoff: 700, filterRes: 0.25, filterEnv: 12, filterDecay: 0.9, filterSlope: 1, attack: 0.09, decay: 2.5, sustain: 0.7, release: 0.7 });
  const haze = { oscMix: 0, phaseVariation: 1, driftCents: 8, filterRes: 0.08, filterEnv: 0, filterSlope: 1, decay: 8 };
  ins(I_DRONE_LOW, INST_TYPE.stab, "drone low", { ...haze, oscMix: 0.5, pulseWidth: 0.3, gain: 1.7, unison: 4, detune: 15, spread: 0.9, driftRateHz: 0.2, noise: 0.25, noiseGain: 14, filterCutoff: 1400, attack: 1.6, sustain: 0.7, release: 1.2, chordLevel2: -8 });
  ins(I_DRONE_HIGH, INST_TYPE.stab, "drone high", { ...haze, gain: 1.5, unison: 5, detune: 20, spread: 0.8, driftRateHz: 0.33, noise: 0.4, noiseGain: 18, filterCutoff: 2200, attack: 1.4, sustain: 0.6, release: 1.4 });
  ins(I_HAT, INST_TYPE.hat, "hat", { gain: 2, decay: 0.03, sustain: 0, release: 0.02, hp: 4500, bp: 7000, bpQ: 1.4, metallic: 0.3 });
  ins(I_RIM, INST_TYPE.rim, "rim", { gain: 2, decay: 0.06, sustain: 0, release: 0.03, tone1: 1350, tone2: 760, noise: 0.2, q: 13, body: 0.3, bodyDecay: 0.07, bodyHp: 350 });
  ins(I_CLAP, INST_TYPE.hat, "noise clap", { gain: 1.4, attack: 0.002, decay: 0.17, sustain: 0, release: 0.05, hp: 1000, bp: 2000, bpQ: 1.5, metallic: 0 });
  ins(I_TOM, INST_TYPE.membrane, "tom", { gain: 1.2, decay: 0.32, sustain: 0, release: 0.08, ring: 0.2, damping: 1.4, strike: 0.25, strikeTone: 1400, pitchStart: 3, pitchEnd: 0, pitchTime: 0.03, level5: 0.15, level6: 0.1 });
  ins(I_BED, INST_TYPE.atmos, "bed", { gain: 1, crackle: 0.12, hiss: 0.05, rain: 1, noiseColor: 0.2, noiseHpHz: 140, noiseLpHz: 2000, noiseMotionHz: 0.09, noiseMotionOctaves: 0.8, crackleRateHz: 6, width: 0.9, attack: 2, release: 3 });
  s.chords[1] = { name: "fifth", intervals: [0, 7] };

  /** Slow random movement of a channel's level. */
  const wander = (rate: number, depth: number) => ({ lfoTarget: 4, lfoShape: 2, lfoRate: rate, lfoDepth: depth });
  const STRIPS: [number, number, Record<string, number>][] = [
    [KICK, I_KICK, {}], [SUB, I_SUB, {}],
    [VOICE, I_VOICE, { hpHz: 130, width: 0.5, widthHz: 300, widthMs: 9, reverbSend: 0.3, delaySend: 0.1 }],
    [LINE, I_LINE, { cutoff: 900, resonance: 0.3, hpHz: 85, pan: 0.06, reverbSend: 0.12, delaySend: 0.08 }],
    [TUNE, I_TUNE, { cutoff: 2000, hpHz: 150, pan: -0.1, width: 0.4, widthHz: 300, widthMs: 14, reverbSend: 0.4, delaySend: 0.35 }],
    [DRONE_LOW, I_DRONE_LOW, { hpHz: 120, width: 0.7, widthHz: 150, widthMs: 13, reverbSend: 0.2, ...wander(0.27, 0.3) }],
    [DRONE_HIGH, I_DRONE_HIGH, { hpHz: 200, width: 0.8, widthHz: 200, widthMs: 17, reverbSend: 0.35, ...wander(0.41, 0.4) }],
    [HAT, I_HAT, { cutoff: 8000, pan: 0.12, reverbSend: 0.05 }], [RIM, I_RIM, { pan: -0.2, reverbSend: 0.14, delaySend: 0.12 }], [CLAP, I_CLAP, { cutoff: 2600, hpHz: 180, reverbSend: 0.25 }],
    [TOMS, I_TOM, { cutoff: 1800, hpHz: 80, pan: 0.15, reverbSend: 0.16, delaySend: 0.05 }], [BED, I_BED, {}], [LOW, I_LOW, {}],
  ];
  s.channels = padChannels(STRIPS.map(([ch, inst, params]) => newChannel(NAMES[ch], { defaultInstrument: inst, volume: VOL[ch], ...params })), CHANNEL_COUNT);
  // The resonance: a steep low-pass and a steep high-pass that move together. Between them stands one overtone, with its neighbours far below.
  // A part of the plain voice goes past them (`mix`). Two notches take out the 5th and 10th overtones of F#2, which are A#: the key has A.
  s.channels[VOICE].inserts[0] = newInsert(1, { shape: 4, hz: 300, q: 4.5, slope: 1, mix: 0.6 });
  s.channels[VOICE].inserts[1] = newInsert(1, { shape: 3, hz: 300, q: 4.5, slope: 1, mix: 0.35 });
  s.channels[VOICE].inserts[2] = newInsert(1, { shape: 5, hz: midiHz(Fs2) * 5, q: 5 });
  s.channels[VOICE].inserts[3] = newInsert(1, { shape: 5, hz: midiHz(Fs2) * 10, q: 6 });

  patterns.length = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern(`bar ${first}`, CHANNEL_COUNT));
  for (let b = 1; b <= BARS; b++) for (const part of [voice, drone, kick, sub, lowSine, drums, bed]) part(b);
  line(); tune(); hats(); toms();
  s.patterns = [...patterns];
  s.order = patterns.map((_, i) => i);
  if (s.patterns.length > 64) throw new Error(`${s.patterns.length} patterns: the limit is 64`);

  const volume = chSpec("volume"), hz = insertTypeSpec(1)!.params.find((x) => x.key === "hz")!;
  const voiceLevel = curve(VOICE_LEVEL), SHUT = -70;
  /** The volume of the voice: stairs that fall from each step. After the last step the voice is shut. */
  const stairs: SongLane = { target: channelId(VOICE, CH.volume), interp: 0, points: VOICE_STEPS.flatMap((x) =>
    [...FALL.filter(([k]) => k < x.length), ...(x.last ? [[x.length - 2, -45], [x.length - 1, SHUT]] : [])].map(([k, v]) => ({ pos: x.at + k, value: toNorm(volume, Math.min(1.5, VOL[VOICE] * db(x.db + (v <= -45 ? v : v * (x.length > 8 ? 0.6 : 1)) + voiceLevel(x.at / 16 + 1)))) }))) };
  /** One edge of the band: the low-pass is the upper edge, the high-pass the lower. A step begins with the band open from the last tone to the new one, and closes on the new one. */
  const edge = (slot: 0 | 1): SongLane => {
    const further = slot === 0 ? Math.max : Math.min, tone = (x: Step, at: number) => rootHz(at) * x.overtone;
    const points = VOICE_STEPS.flatMap((x, i) => [[x.at, further(tone(x, x.at), i ? tone(VOICE_STEPS[i - 1], x.at) : midiHz(Fs2) * (slot === 0 ? 12 : 3))], [x.at + Math.max(1, Math.round(x.length * 0.7)), tone(x, x.at + Math.max(1, Math.round(x.length * 0.7)))]]);
    return { target: insertId(VOICE, slot, hz.index), interp: 1, points: points.map(([pos, f]) => ({ pos, value: toNorm(hz, f) })) };
  };
  for (const lane of [stairs, edge(0), edge(1)]) if (lane.points.length > 4096 || lane.points.some((p, i) => i && p.pos <= lane.points[i - 1].pos)) throw new Error(`a voice lane has too many points (${lane.points.length}), or points out of order`);

  const songLane = barLanes(BARS), smooth = () => true;
  const lane = (ch: number, key: "volume" | "cutoff" | "resonance" | "reverbSend" | "delaySend" | "pan", value: (b: number) => number) => songLane(channelId(ch, CH[key]), chSpec(key), value, smooth);
  /** The echo feeds itself more in the two bars before each change, and while the kick is away. */
  const feedback = (b: number) => ([39, 40, 87, 88, 111, 112, 159, 160, 183, 184].includes(b) ? 0.76 : inRange(b, ...LOW_ROOT) || b > 184 ? 0.68 : 0.56);
  s.songLanes = [
    stairs, edge(0), edge(1),
    ...LEVELS.map(([ch, points]) => lane(ch, "volume", (b) => Math.min(1.5, VOL[ch] * db(curve(points)(b))))),
    // The line in 5: its filter follows HEAT and also turns over 13 bars, and its resonance over 9. Neither comes round with the walk's 7.
    lane(LINE, "cutoff", (b) => 420 * 2 ** (2.1 * heat(b) + 0.45 * wave(b, 13))),
    lane(LINE, "resonance", (b) => 0.32 + 0.18 * wave(b, 9, 2)),
    lane(LINE, "delaySend", (b) => between(0.04, 0.16, heat(b)) + (inRange(b, ...LOW_ROOT) ? 0.12 : 0)),
    lane(TUNE, "cutoff", (b) => 1300 * 2 ** (0.9 * heat(b))),
    lane(TOMS, "cutoff", (b) => 1100 * 2 ** (1.2 * heat(b) + 0.4 * wave(b, 5))),
    lane(TOMS, "reverbSend", (b) => (inRange(b, ...LOW_ROOT) ? 0.35 : 0.14)),
    lane(HAT, "cutoff", (b) => between(6000, 9500, heat(b))),
    lane(VOICE, "reverbSend", (b) => between(0.45, 0.24, heat(b))),
    // The drone: each layer opens and closes over its own number of bars, and the two cross from side to side.
    lane(DRONE_LOW, "cutoff", (b) => between(420, 950, heat(b)) * 2 ** (0.6 * wave(b, 7))),
    lane(DRONE_HIGH, "cutoff", (b) => between(520, 1700, heat(b)) * 2 ** (0.8 * wave(b, 11, 3))),
    lane(DRONE_LOW, "pan", (b) => 0.35 * wave(b, 13)),
    lane(DRONE_HIGH, "pan", (b) => -0.4 * wave(b, 17, 4)),
    songLane(globalId(G.delayFeedback), gSpec("delayFeedback"), feedback, smooth),
    songLane(globalId(G.reverbDecaySeconds), gSpec("reverbDecaySeconds"), (b) => (inRange(b, ...LOW_ROOT) || b > 184 ? 5.5 : between(4.4, 2.8, heat(b))), smooth),
  ];
  return s;
}
