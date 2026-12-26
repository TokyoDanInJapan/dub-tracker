// "North Signal": 131 BPM, F sharp minor, 288 bars. An original song, with no recorded audio in it. Bars and steps (16ths) count from 1.
//
// The main idea: one low voice is held, and a narrow band of resonance walks over its overtones. Each step opens the band from the last overtone to the new one,
// and then closes it on the new one. The walks take 7 bars, over pads that turn round in 8, and no two neighbours have the same shape. For half of the song the
// voice stays on F#2. In bars 153-184 and 217-248 it follows the chords (F#2, D2, E2), so the same steps give new tones. Bowed glass keeps the tones that the voice holds.
//   1-32 the whole voice closes to one tone; pads | 33-88 a low sine creeps in under them | 89-112 kick and bass | 113-116 only the kick, the rim, the voice and the pads | 117-136 all the drums |
//   137-152 the second voice alone, from 149 without the bass, while the top pad opens | 153-184 the voice moves with the chords | 185-216 no kick; bars 209-216 have the one Gmaj7(#11) |
//   217-248 everything | 249-268 the kick loses its beats | 269-288 glass
//
// How to edit it: the notes run in whole blocks of 8 bars, and the volume lanes bring the parts in and out (LEVELS below, one lane for each channel).
// If a part has notes but is silent, its volume lane is shut there.
//
// The parts:
// - Kick: a body that lasts, tuned to the F# of the song. It loses its beats one at a time at the end.
// - Bass: dying sines, in an 8-bar line that never strikes on a beat, in the gaps of the kick. The skin on it is a modelled felt drum.
// - Low sine: one held note that glides with the chords, and fades in over 50 bars.
// - Voice: an arpeggio by resonance. It is a held voice with a band that opens and closes, seven overtones,
//   eight walks of 3 or 7 bars, and a root that moves.
// - Second voice: a saw that steps down its harmonics, held on B1, below the first. It answers the first voice's long tones, four steps down.
// - Pads: wide saws with haze, in three layers that enter one after another, on chords of 3.5, 2.5 and 2 bars.
// - Glass: modelled, rubbed and not struck. It takes its notes from the voice.
// - Hats, shaker, burst, knock and rim: modelled hits with several takes, in 8-bar loops.
// - Swell: a felt drum turned round, which ends where the chord changes. Whoosh: one, into every fourth bar.
import { CH, INST_TYPE } from "../web/src/contract.gen.ts";
import { newInsert } from "../web/src/model/inserts.ts";
import { toNorm } from "../web/src/model/music.ts";
import { channelId, insertId, insertTypeSpec } from "../web/src/model/params.ts";
import { type Cell, emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { chSpec, db, dbv, fx, inRange, put } from "../web/src/model/songKit.ts";
import type { SongLane } from "../web/src/model/songLanes.ts";
import { add, audio, Biquad, filter, finish, midiHz, cents, Rng, room, scale, SR, peakOf, warm, type Audio } from "../tools/instruments/dsp.ts";
import { planKit, type Kit } from "../tools/instruments/kit.ts";
import { clap, hat, rim, shaker, tom, woodKnock } from "../tools/instruments/models.ts";
import { HASHES } from "./samples/north-signal.ts";

const BPM = 131, BARS = 288, TICKS = 12, NOTE_OFF = 254, INSTRUMENT_SLOTS = 41;
const NAMES = ["kick", "bass", "skin on bass", "low sine", "voice", "second voice", "pad low", "pad middle", "pad top", "glass 1", "glass 2", "hat", "shaker", "knock", "rim", "burst", "low drum", "swell", "whoosh", "bed"];
const CHANNEL_COUNT = NAMES.length;
const [KICK, BASS, SKIN, LOW, VOICE, VOICE_2, PAD_LOW, PAD_MID, PAD_TOP, GLASS_1, GLASS_2, HAT, SHAKER, KNOCK, RIM, BURST, DRUM, SWELL, WHOOSH, BED] = NAMES.map((_, i) => i);
const [I_KICK, I_BASS, I_LOW, I_VOICE, I_VOICE_2, I_PAD_LOW, I_PAD_MID, I_PAD_TOP, I_WHOOSH, I_BED, I_SKIN, I_GLASS, I_HAT, I_HAT_OPEN, I_SHAKER, I_KNOCK, I_RIM, I_BURST, I_DRUM, I_SWELL, I_VOICE_SLOW] = Array.from({ length: 21 }, (_, i) => i + 1);
const D1 = 26, E1 = 28, Fs1 = 30, G1 = 31, A1 = 33, B1 = 35, Fs2 = 42;

// ------------------------------------------------------------------ the song plan

/** The bars in which each part has notes, from and to. LEVELS, further down, says how loud they are. */
const PLAYS: Record<string, [number, number][]> = {
  voice: [[1, 208], [217, 280]],
  voice2: [[89, 184], [217, 248]],
  padLow: [[1, 272]],
  padMid: [[1, 264]],
  padTop: [[41, 264]],
  glass: [[22, 48], [185, 204], [249, 280]],
  low: [[33, 88], [185, 216], [265, 274]],
  bass: [[89, 184], [217, 264]],
  kick: [[89, 184], [217, 268]],
  hat: [[49, 184], [217, 264]],
  openHat: [[117, 136], [169, 184], [233, 248]],
  shaker: [[49, 184], [217, 264]],
  knock: [[49, 184], [217, 264]],
  rim: [[89, 184], [217, 264]],
  burst: [[89, 184], [217, 264]],
  drum: [[117, 136], [153, 184], [233, 248]],
  swell: [[41, 264]],
  whoosh: [[89, 184], [217, 264]],
  bed: [[1, 88], [185, 216], [257, 284]],
};
export const on = (part: string, b: number) => PLAYS[part].some(([from, to]) => inRange(b, from, to));

/** Points [bar, value], joined by straight lines. The same bar twice is a jump. */
type Curve = [number, number][];
const along = (points: Curve, b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
/** Write a cell at a bar and step of the song. The step may be a fraction, and may run past the bar. */
function write(b: number, step: number, ch: number, cell: Partial<Cell>) {
  const at = (b - 1) * 16 + step - 1, row = Math.round(at);
  if (row < 0 || row >= BARS * 16) return;
  put(patterns[Math.floor(row / 64)], row % 64, ch, { micro: Math.round((at - row) * 96), ...cell });
}
const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
const glide = (steps: number) => ({ fx1c: fx("N"), fx1p: Math.round(steps * TICKS) });
/** The bar in the 8-bar cycle, 1 to 8. */
const cyc = (b: number) => ((b - 1) % 8) + 1;

// ------------------------------------------------------------------ the voice: a band of resonance that walks over the overtones of a held note

/** The note under the voice, by song step (from 0): F#2, or the root of each chord in the bars of ROOT_MOVES. */
const ROOT_MOVES: [number, number][] = [[153, 184], [217, 248]], D2 = 38, E2 = 40;
const rootMoves = (b: number) => ROOT_MOVES.some(([from, to]) => inRange(b, from, to));
export const rootAt = (at: number) => (!rootMoves(Math.floor(at / 16) + 1) || at % 128 < 56 ? Fs2 : at % 128 < 96 ? D2 : E2);

/** How long each step lasts, in 16ths. One step is held (`held` is its place in the list): it fades slowly. The first step starts after `wait`. */
interface Walk { steps: number[]; held: number; wait?: number }
/** The start of the song: the band is wide open, and closes over two bars. Then three slow steps. */
const OPENING: Walk = { steps: [44, 14, 9, 27], held: 0 };
const SPARSE: Walk = { steps: [11, 8, 30, 6, 9, 13], held: 2, wait: 6 };
const SLOW: Walk = { steps: [9, 7, 6, 5, 5, 4, 3, 3, 2, 2, 3, 4, 6, 7, 26], held: 14 };
const TURNS: Walk = { steps: [6, 5, 4, 3, 3, 2, 2, 1, 1, 1, 2, 1, 1, 2, 3, 3, 5, 3, 2, 2, 1, 1, 1, 1, 1, 2, 3, 4, 18], held: 28 };
const QUICK: Walk = { steps: [3, 3, 2, 2, 1, 1, 1, 1, 2, 1, 1, 1, 1, 2, 3, 5, 3, 2, 1, 1, 1, 1, 1, 1, 2, 1, 1, 2, 2, 3, 2, 1, 1, 1, 1, 1, 2, 3, 4, 12], held: 39 };
/** Quick at first, and slower from step to step. */
const SLOWING: Walk = { steps: [1, 1, 2, 1, 1, 2, 2, 3, 2, 3, 4, 3, 5, 6, 8, 40], held: 15 };
/** The long tone is in the middle, and the end just runs out. */
const MIDDLE: Walk = { steps: [6, 4, 3, 2, 2, 1, 1, 2, 34, 2, 1, 1, 1, 2, 3, 4, 6, 8], held: 8, wait: 9 };
/** Three bars, with one tone that rings into a silence. */
const LAST_TONE: Walk = { steps: [2, 3, 3, 4, 36], held: 4 };
/** The walks, one every 7 bars, counted from each of these bars. After LAST_TONE the voice is silent up to the next bar in the list. */
const WALKS: [number, Walk[]][] = [
  [1, [OPENING, SPARSE, SLOW, MIDDLE, SLOW, SLOWING, TURNS, MIDDLE, SLOWING, TURNS, SLOW, MIDDLE, TURNS, QUICK, SLOWING, TURNS, MIDDLE, QUICK, SLOWING, LAST_TONE]],
  [153, [TURNS, MIDDLE, QUICK, SLOWING, SLOW, SPARSE, MIDDLE, LAST_TONE]],
  [217, [QUICK, TURNS, SLOWING, QUICK, MIDDLE, SLOW, SLOWING, SPARSE, LAST_TONE]],
];
/** The way over the overtones, by their place in the list below. Two up and one back, with a leap or two. It has 13 places and goes round for the whole song. */
const PATH = [0, 2, 1, 3, 5, 4, 2, 3, 0, 1, 4, 3, 2];
/** The overtones within reach, from each bar on. On F# the 5th and the 10th are A#, which the key does not have, so they are left out. */
const REACH: [number, number[]][] = [
  [1, [3, 4, 6]], [8, [3, 4, 6, 7]], [43, [3, 4, 6, 7, 8]], [78, [3, 4, 6, 7, 8, 9]], [153, [4, 6, 7, 8, 9, 3]], [181, [3, 4, 6, 8, 9]], [217, [4, 6, 7, 8, 9, 12]], [249, [3, 4, 6, 8]], [266, [3, 4, 6]],
];

/** Overtones that would clash, and what takes their place. On D2, the 4th and 8th are a D against the C# of Dmaj7, and the 7th is a C. On E2 the 7th is a D. */
const INSTEAD_ON_D: Record<number, number> = { 4: 3, 7: 6, 8: 9 }, INSTEAD_ON_E: Record<number, number> = { 7: 6 };

/** The overtone that the first voice's notch takes out, for each root: A#4 over F#2, C5 over D2, D5 over E2. */
const NOTCH_AT: Record<number, number> = { [Fs2]: 5, [D2]: 7, [E2]: 7 };

/** One step of a voice: the song step it starts on (from 0), its length, the overtone and a level in dB. After a `last` step the voice shuts. */
interface Step { at: number; length: number; overtone: number; db: number; held: boolean; last: boolean }
function voiceSteps(): Step[] {
  const out: Step[] = [];
  let place = 0;
  for (const [from, walks] of WALKS) walks.forEach(({ steps, held, wait = 0 }, turn) => {
    const first = from + turn * 7, reach = REACH.findLast(([b]) => b <= first)![1];
    let at = (first - 1) * 16 + wait;
    steps.forEach((length, i) => {
      const roots = [rootAt(at), rootAt(at + length - 1)], tone = reach[PATH[place % PATH.length] % reach.length];
      const overtone = (roots.includes(D2) ? INSTEAD_ON_D[tone] : roots.includes(E2) ? INSTEAD_ON_E[tone] : 0) || tone;
      // Quick steps are softer. The level also leans to and fro over 5 steps, so that no two rounds have the same accents.
      out.push({ at, length, overtone, db: (length < 2 ? -4 : length < 3 ? -2 : 0) - [0, 3, 1, 4.5, 2][place % 5], held: i === held, last: i === steps.length - 1 });
      at += length; place++;
    });
  });
  return out;
}
export const VOICE_STEPS = voiceSteps();

/** The second voice answers: 8 steps after the first voice begins a long tone, it goes down over C#5 B4 F#4 B3 (overtones of B1). Each answer begins one place further on. */
const ANSWER = [7, 10, 14, 20], ANSWER_WAIT = 8, REACH_2 = [9, 8, 6, 4], PATH_2 = [0, 1, 2, 3, 1, 2, 3];
/** In bars 137-152 the first voice is silent, and the second goes down by itself, more slowly: [bar, step]. */
const ALONE: [number, number][] = [[139, 1], [144, 9], [149, 3]], ALONE_STEPS = [12, 9, 16, 22];
/** The bars in which it is heard. */
const ANSWERS_IN: [number, number][] = [[121, 136], [153, 180], [217, 244]];
function answers(): Step[] {
  const out: Step[] = [], heard = VOICE_STEPS.filter((x) => x.held && ANSWERS_IN.some(([from, to]) => inRange(Math.floor(x.at / 16) + 1, from, to)));
  const starts = [...heard.map((x) => ({ at: x.at + ANSWER_WAIT, steps: ANSWER })), ...ALONE.map(([b, s]) => ({ at: (b - 1) * 16 + s - 1, steps: ALONE_STEPS }))].sort((x, y) => x.at - y.at);
  let place = 0;
  starts.forEach(({ at, steps }) => steps.forEach((length, i) => {
    out.push({ at, length, overtone: REACH_2[PATH_2[place % PATH_2.length]], db: -[0, 3, 1, 4.5, 2][place % 5], held: false, last: i === steps.length - 1 });
    at += length; place++;
  }));
  return out;
}
export const VOICE_2_STEPS = answers();
/** A step falls away in stairs of one 16th, in dB: quickly at first, then slowly. */
const FALL: [number, number][] = [[0, 0], [1, -4], [2, -8], [3, -11], [5, -15], [8, -19], [12, -23], [16, -27], [20, -32]];

/** The held notes under the resonance, struck again every 8 bars. In bar 1 the first voice comes up slowly; later strikes are quick, so that the tone does not duck. The first voice glides to the roots of the chords. */
const voices = (b: number) => {
  for (const [part, ch, note, inst] of [["voice", VOICE, Fs2, I_VOICE], ["voice2", VOICE_2, B1, I_VOICE_2]] as const) {
    if (on(part, b) && (!on(part, b - 1) || b % 8 === 1)) write(b, 1, ch, { note, inst: b === 1 && ch === VOICE ? I_VOICE_SLOW : inst, vol: 64 });
    if (!on(part, b) && on(part, b - 1)) write(b, 1, ch, { note: NOTE_OFF });
  }
  if (rootMoves(b) && cyc(b) === 4) write(b, 9, VOICE, { note: D2, ...glide(1) });
  if (rootMoves(b) && cyc(b) === 7) write(b, 1, VOICE, { note: E2, ...glide(1) });
};

// ------------------------------------------------------------------ pads

/** The three chords of the 8-bar cycle, and the one that comes once. Each layer has its own notes, and enters some steps after the chord changes. */
const CHORDS = [
  { name: "F#m9", at: 0, low: [54, 7], mid: [57, 7, 11], top: [73, 7] }, // F#3 C#4 | A3 E4 G#4 | C#5 G#5
  { name: "Dmaj7", at: 56, low: [50, 7], mid: [61, 5, 8], top: [73, 5] }, // D3 A3 | C#4 F#4 A4 | C#5 F#5
  { name: "E6/9", at: 96, low: [52, 7], mid: [61, 5, 7], top: [71, 5] }, // E3 B3 | C#4 F#4 G#4 | B4 E5
];
const ONCE = { name: "Gmaj7(#11)", at: 0, low: [50, 5], mid: [59, 7, 14], top: [73, 5] }; // D3 G3 | B3 F#4 C#5 | C#5 F#5
const ONCE_BARS = [209, 216];
const LAYERS = [["padLow", PAD_LOW, "low", 0, I_PAD_LOW], ["padMid", PAD_MID, "mid", 5, I_PAD_MID], ["padTop", PAD_TOP, "top", 14, I_PAD_TOP]] as const;
const pads = (b: number) => {
  LAYERS.forEach(([part, ch, key, late, inst], layer) => {
    if (!on(part, b)) { if (on(part, b - 1)) write(b, 1 + late, ch, { note: NOTE_OFF }); return; }
    const strike = (i: number, chord: (typeof CHORDS)[number], at: number) => write(b - cyc(b) + 1, at + late + 1, ch, { note: chord[key][0], chord: i * 3 + layer + 1, flags: FLAG_SONG_CHORD, inst, vol: 64 });
    if (inRange(b, ...(ONCE_BARS as [number, number]))) { if (b === ONCE_BARS[0]) strike(3, ONCE, 0); return; }
    CHORDS.forEach((chord, i) => { if (Math.floor(chord.at / 16) + 1 === cyc(b)) strike(i, chord, chord.at); });
  });
};

// ------------------------------------------------------------------ glass

/** Where the voice holds, the glass takes up its tone a little later, on two sides by turns. */
const glassFromVoice = () => {
  let side = 0;
  for (const { at, overtone, held } of VOICE_STEPS) {
    const b = Math.floor(at / 16) + 1, note = Math.round(Fs2 + 12 * Math.log2(overtone));
    if (held && on("glass", b) && on("voice", b)) write(b, (at % 16) + 6, side++ % 2 ? GLASS_2 : GLASS_1, { note: note < 66 ? note + 12 : note, inst: I_GLASS, vol: dbv(-2) });
  }
};
/** Its own notes: in the break, and at the end, where it is all that is left. [bar, step, note, dB] */
const GLASS: [number, number, number, number][] = [
  [205, 4, 80, -4], [207, 11, 73, -1], [209, 9, 78, 0], [211, 15, 73, -2], [213, 12, 71, -3],
  [267, 7, 73, -4], [269, 13, 80, -3], [271, 4, 66, -1], [273, 14, 76, -2], [275, 3, 73, 0], [276, 15, 80, -5], [278, 9, 66, -2], [280, 5, 78, -7], [282, 4, 73, -5], [284, 9, 66, -8], [285, 11, 80, -14],
];
const glassAlone = () => GLASS.forEach(([b, s, note, v], i) => write(b, s, i % 2 ? GLASS_2 : GLASS_1, { note, inst: I_GLASS, vol: dbv(v) }));

// ------------------------------------------------------------------ low end

/** Near the end the kick loses its beats one after another: [bar, beats]. (Before that it rests in KICK_GAPS, in its volume lane.) */
const KICK_RESTS: Record<number, number[]> = {
  250: [4], 252: [2], 254: [4], 256: [2, 4], 257: [4], 258: [2, 4], 259: [2], 260: [2, 4], 261: [2, 3], 262: [2, 4], 263: [2, 3, 4], 264: [2, 4], 265: [2, 3, 4], 266: [1, 2, 4], 267: [2, 3, 4], 268: [1, 2, 4],
};
const kick = (b: number) => { if (on("kick", b)) for (const beat of [1, 2, 3, 4]) if (!KICK_RESTS[b]?.includes(beat)) write(b, beat * 4 - 3, KICK, { note: Fs1, inst: I_KICK, vol: 64, ...gate(3.2) }); };
/** The bass line, 8 bars: [step, note, length in steps, dB]. It keeps off the beats, where the kick is. The roots change with the chords, in bars 4, 5 and 7. */
const LINE: [number, number, number, number][][] = [
  [[3, Fs1, 2, 0], [7, Fs1, 1.8, -3], [15, E1, 1.8, -5]],
  [[4, Fs1, 1.2, -2], [10, A1, 2.6, -3]],
  [[3, Fs1, 2, 0], [8, Fs1, 1.2, -4], [11, Fs1, 1.8, -2]],
  [[3, Fs1, 2, 0], [11, D1, 2, 0], [16, D1, 1, -5]],
  [[3, D1, 2, 0], [7, D1, 1.8, -3], [14, B1, 1.2, -6]],
  [[4, D1, 1.2, -1], [10, A1, 2.6, -2]],
  [[3, Fs1, 2, 0], [7, E1, 1.8, -2], [15, Fs1, 1.8, -4]],
  [[3, Fs1, 2, 0], [10, B1, 2.6, -3], [15, E1, 1.8, -3]],
];
const bass = (b: number) => {
  if (on("bass", b)) for (const [s, note, length, v] of LINE[cyc(b) - 1]) {
    write(b, s, BASS, { note, inst: I_BASS, vol: dbv(v), ...gate(length) });
    write(b, s, SKIN, { note: note + 12, inst: I_SKIN, vol: dbv(v - (s % 2 ? 0 : 4)) });
  }
};
/** One held sine. It glides to each root a little after the chord. */
const lowSine = (b: number) => {
  if (!on("low", b)) { if (b === 275) write(b, 1, LOW, { note: NOTE_OFF }); return; }
  if (b === 88) { write(b, 12, LOW, { note: NOTE_OFF }); return; } // out of the way of the first kick
  if (b === 216) { write(b, 9, LOW, { note: NOTE_OFF }); return; }
  if (!on("low", b - 1)) write(b, 1, LOW, { note: Fs1, inst: I_LOW, vol: 64 });
  else if (b === 209) write(b, 1, LOW, { note: G1, ...glide(12) });
  else if (b < 209 || b > 216) { if (cyc(b) === 4) write(b, 9, LOW, { note: D1, ...glide(8) }); if (cyc(b) === 7) write(b, 1, LOW, { note: Fs1, ...glide(8) }); }
};
/** A felt drum played backwards, which ends where the chord changes: into the first chord, and from the kick on also into Dmaj7. */
const SWELL_STEPS = 14;
const swell = (b: number) => {
  if (!on("swell", b)) return;
  const into = (step: number, note: number, v: number) => write(b, step - SWELL_STEPS, SWELL, { note, inst: I_SWELL, vol: dbv(v), ...gate(SWELL_STEPS) });
  if (cyc(b) === 8) into(17, b === 208 ? 43 : Fs2, 0);
  if (cyc(b) === 4 && b > 88) into(9, 38, -4);
};

// ------------------------------------------------------------------ drums

/** Loops of 8 bars, in dB: [step, level], one list per bar. A step may be a fraction: some hits drag. Bars 5-8 are never quite bars 1-4. */
type Loop = [number, number][][];
const HAT_A: Loop[0] = [[3, 0], [7, -3], [10, -9], [11, -2], [15, -1]], HAT_B: Loop[0] = [[3, -1], [6, -10], [7, -2], [11, 0], [15, -4], [16, -8]];
const HATS: Loop = [HAT_A, HAT_B, HAT_A, HAT_B, HAT_A, HAT_B, [[3, 0], [7, -4], [11, -1], [14, -9], [15, -2]], [[3, -1], [6, -8], [7, -2], [15, 0], [16, -7]]];
const OPEN: Loop = [[[15, 0]], [[7, -4]], [[15, -1]], [], [[15, 0]], [], [[7, -3]], [[15, -2]]];
const SHAKES: Loop = [[-4, -10, -2, -7, -6, -9, 0, -8, -5, -8, -3, -6, -7, -10, -1, -5], [-3, -9, -1, -8, -7, -8, -2, -6, -4, -10, 0, -7, -6, -9, -3, -4]].map((bar) => bar.map((v, i): [number, number] => [i + 1 + (i % 2 ? 0.12 : 0), v]));
const KNOCKS: Loop = [[[4, 0], [14.15, -3]], [[3, -8], [12, -1]], [[4, 0], [11, -7], [14.15, -2]], [[7, -5], [12, 0], [13, -9]], [[4, 0], [14.15, -3]], [[12, -1]], [[4, -1], [11, -6], [14.15, -2]], [[7, -4], [10.15, -8], [13, 0]]];
const RIMS: Loop = [[[6, -4], [16, -1]], [[9.2, -6]], [[6, -2], [11, -5]], [[2, -7], [16, -2]], [[6, -4], [16, -1]], [[9.2, -5]], [], [[2, -6], [16, -2]]];
const BURSTS: Loop = [[], [[13, -1]], [], [[13, 0], [16, -8]], [[13, -3]], [], [], [[5, -6], [13, 0]]];
const DRUMS: Loop = [[], [[16, -4]], [], [[14, 0], [16, -5]], [], [[16, -4]], [], [[10, -7], [14, 0], [16, -5]]];
const drums = (b: number) => {
  const play = (part: string, ch: number, inst: number, loop: Loop, length = 0) => { if (on(part, b)) for (const [s, v] of loop[(b - 1) % loop.length]) write(b, s, ch, { note: 60, inst, vol: dbv(v), ...(length ? gate(length) : {}) }); };
  play("hat", HAT, I_HAT, b < 89 ? HATS.map((bar) => bar.filter(([s]) => s % 4 === 3)) : HATS);
  play("openHat", HAT, I_HAT_OPEN, OPEN, 1.9);
  play("shaker", SHAKER, I_SHAKER, SHAKES);
  play("knock", KNOCK, I_KNOCK, KNOCKS);
  play("rim", RIM, I_RIM, RIMS);
  play("burst", BURST, I_BURST, BURSTS, 1.2);
  play("drum", DRUM, I_DRUM, DRUMS);
  if (on("whoosh", b) && b % 4 === 0) write(b, 15, WHOOSH, { note: 60, inst: I_WHOOSH, vol: dbv(b % 8 ? -4 : 0), ...gate(2) });
};
const bed = (b: number) => { if (on("bed", b) !== on("bed", b - 1)) write(b, 1, BED, on("bed", b) ? { note: 60, inst: I_BED, vol: 64 } : { note: NOTE_OFF }); };

// ------------------------------------------------------------------ levels and slow curves

const VOL: Record<number, number> = {
  [KICK]: 0.8, [BASS]: 0.8, [SKIN]: 0.4, [LOW]: 0.7, [VOICE]: 0.7, [VOICE_2]: 0.36, [PAD_LOW]: 0.8, [PAD_MID]: 0.8, [PAD_TOP]: 0.7, [GLASS_1]: 1.25, [GLASS_2]: 1.25,
  [HAT]: 0.55, [SHAKER]: 0.42, [KNOCK]: 0.75, [RIM]: 0.6, [BURST]: 0.65, [DRUM]: 0.6, [SWELL]: 0.7, [WHOOSH]: 0.3, [BED]: 0.3,
};
const SHUT = -70;
/** The kick rests from this beat to the end of the bar, before a change: [bar, beat]. Its lane shuts and opens a step early, while no kick sounds. */
const KICK_GAPS: [number, number][] = [[104, 4], [112, 3], [128, 4], [136, 3], [152, 3], [184, 3], [232, 4], [248, 3]];
const kickGaps: Curve = KICK_GAPS.flatMap(([b, beat]): Curve => { const from = b + (beat * 4 - 5) / 16, to = b + 15 / 16; return [[from, 0], [from, SHUT], [to, SHUT], [to, 0]]; });
/** The volume lane of each channel: [bar, dB], in straight lines. Two points in the same bar are a jump. SHUT is silence. */
const LEVELS: [number, Curve][] = [
  [KICK, [[89, 0], ...kickGaps, [252, 0], [260, -3], [268, -12]]],
  [BASS, [[89, -5], [97, 0], [113, 0], [113, SHUT], [117, SHUT], [117, 0], [149, 0], [149, SHUT], [153, SHUT], [153, 0], [248, 0], [256, -3], [264, -14]]],
  [SKIN, [[89, -5], [97, 0], [113, 0], [113, SHUT], [117, SHUT], [117, 0], [149, 0], [149, SHUT], [153, SHUT], [153, 0], [241, 0], [256, -9], [264, -24]]],
  [LOW, [[33, -48], [57, -24], [73, -13], [87, -5], [89, -5], [184, -40], [185, -40], [201, -14], [209, -6], [216, -4], [217, -8], [265, -8], [274, -40]]],
  [PAD_LOW, [[1, -14], [9, -14], [25, -4], [33, -1], [88, -1], [89, -7], [112, -9], [113, -3], [116, -3], [118, -9], [136, -9], [141, -5], [151, -5], [153, -9], [184, -9], [189, -8], [204, -8], [209, 0], [216, -2], [217, -9], [240, -9], [248, -7], [260, -3], [272, -14]]],
  [PAD_MID, [[1, -16], [17, -16], [32, -5], [41, -2], [88, -2], [89, -7], [112, -8], [113, -2], [116, -2], [118, -8], [136, -8], [141, -5], [151, -5], [153, -8], [169, -10], [184, -10], [189, -9], [204, -9], [209, 0], [216, -2], [217, -10], [240, -10], [248, -8], [264, -14]]],
  [PAD_TOP, [[41, -10], [53, 0], [61, 0], [69, -13], [77, -12], [89, -4], [112, -4], [114, -30], [114, SHUT], [121, SHUT], [121, -4], [136, -4], [138, -30], [138, SHUT], [145, SHUT], [145, -20], [149, 0], [152, 3], [153, -30], [153, SHUT], [169, SHUT], [169, -4], [184, -4], [189, 0], [216, 0], [218, -30], [218, SHUT], [233, SHUT], [233, -4], [248, -4], [258, -24], [258, SHUT]]],
  [HAT, [[49, -20], [81, -6], [89, -9], [113, 0], [113, SHUT], [117, SHUT], [117, 0], [137, 0], [137, -5], [151, -5], [153, 0], [184, 0], [217, -6], [225, 0], [248, 0], [257, -14], [257, SHUT]]],
  [SHAKER, [[49, SHUT], [73, SHUT], [73, -18], [88, -4], [89, -4], [89, SHUT], [105, SHUT], [105, -8], [113, -5], [113, SHUT], [117, SHUT], [117, -3], [121, 0], [248, 0], [260, -16], [260, SHUT]]],
  [KNOCK, [[49, SHUT], [57, SHUT], [57, -14], [81, -2], [89, 0], [113, 0], [113, SHUT], [117, SHUT], [117, 0], [248, 0], [260, -10], [264, -18]]],
  [RIM, [[89, SHUT], [105, SHUT], [105, 0], [137, 0], [137, SHUT], [153, SHUT], [153, 0], [249, 0], [249, SHUT]]],
  [BURST, [[89, SHUT], [117, SHUT], [117, 0], [137, 0], [137, SHUT], [169, SHUT], [169, 0], [241, 0], [241, SHUT]]],
  [SWELL, [[41, SHUT], [65, SHUT], [65, -10], [88, 0]]],
  [WHOOSH, [[89, 0], [249, 0], [249, SHUT]]],
  [BED, [[1, -20], [5, -4], [17, 0], [185, 0], [257, 0], [276, -4], [284, -20]]],
];
/** These two are the level of every step of the voices, so their volume lanes follow the steps and not these lines alone. */
const VOICE_LEVEL: Curve = [[1, -7], [17, -2], [88, 0], [89, -4], [112, -4], [113, 1], [116, 1], [117, -3], [136, -3], [153, -3], [161, -1], [184, 0], [189, 3], [204, 3], [217, 0], [249, 0], [263, -5], [271, -7], [279, -16]];
const VOICE_2_LEVEL: Curve = [[121, -14], [137, -2], [152, -2], [153, -4], [184, -4], [217, -6], [240, -6], [248, -14]];
/** How far the pads' filters stand open, in Hz. The breath below multiplies it. */
const PAD_OPEN: Curve = [[1, 560], [17, 700], [41, 1200], [81, 1600], [89, 1200], [121, 1600], [137, 1000], [145, 1000], [152, 2600], [153, 1100], [169, 1500], [184, 1900], [208, 2300], [216, 3200], [217, 1700], [240, 1900], [264, 700], [272, 450]];
/** One breath in 8 bars, a point per half bar: it opens inside each chord and nearly shuts at the changes. It is not the same for the two layers. */
const BREATH_LOW = [0.6, 0.8, 1.05, 1.3, 1.3, 1, 0.75, 0.6, 0.9, 1.25, 1.1, 0.8, 0.65, 0.95, 1.1, 0.8], BREATH_MID = [0.5, 0.65, 0.95, 1.35, 1.6, 1.4, 1, 0.65, 0.6, 1, 1.5, 1.2, 0.75, 0.7, 1.15, 0.9];

// ------------------------------------------------------------------ modelled instruments

const BAR = 240 / BPM;
/**
 * A wine glass, rubbed at the rim. The finger sticks and slips, so there is breath round the tone, and as the hand goes round the glass swells and
 * sinks about once a second. Two glasses per note are never quite in tune.
 */
function rubbedGlass(note: number, seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed), N = out.l.length;
  for (let k = 0; k < 2; k++) {
    const f0 = midiHz(note) * cents(k ? g.range(4, 8) : g.range(-3, 0)), turn = g.range(0.7, 1.25), p0 = g.next() * 6.28, pan = k ? 0.68 : 0.32, up = g.range(0.55, 0.9), late = k ? g.range(0.2, 0.7) : 0;
    const skin = new Biquad("bp", f0, 14), skin2 = new Biquad("bp", f0 * 2.32, 12), low = new Biquad("bp", 420, 0.6), ph = [0, 0, 0, 0];
    let lean = 0, wander = 0;
    for (let i = 0; i < N; i++) {
      const t = i / SR - late; if (t < 0) continue;
      if (i % 64 === 0) { lean += (g.gauss() * 6 - lean) * 0.01; wander += (g.gauss() * 16 - wander) * 0.006; }
      const env = (1 - Math.exp(-((t / up) ** 2))) * Math.exp(-Math.max(0, t - seconds * 0.45) / (seconds * 0.2)), hand = 0.55 + 0.45 * Math.sin(2 * Math.PI * turn * t + p0 + 0.8 * Math.sin(0.9 * t)), a = env * hand * Math.max(0.3, 1 + 0.28 * lean);
      const f = f0 * cents(3 * wander - 22 * Math.exp(-t / 0.5)); // the tone comes up to its pitch as the glass begins to ring
      let x = 0; [[1, 1], [2, 0.1], [3, 0.03], [2.32, 0.03]].forEach(([r, w], j) => { ph[j] = (ph[j] + (f * r) / SR) % 1; x += w * a ** (1 + 0.5 * j) * Math.sin(2 * Math.PI * ph[j]); });
      const w = g.gauss(); x = 0.11 * x + a * (0.8 * skin.run(w) + 0.06 * skin2.run(w) + 0.12 * low.run(w));
      out.l[i] += x * (1 - pan); out.r[i] += x * pan;
    }
  }
  return out;
}
/** An open hat, mostly breath: a little of the plate under two soft bands of noise that die in 75 ms. */
function softHat(seed: number): Audio {
  const plate = scale(hat(0.35, seed, { open: 0.16, dark: 0.95, seconds: 0.26 }), 0.5), breath = audio(0.26), g = new Rng(seed + 9);
  for (const side of [breath.l, breath.r]) {
    const low = new Biquad("bp", 3600, 0.7), high = new Biquad("bp", 5600, 0.8);
    let grain = 0.7;
    for (let i = 0; i < side.length; i++) {
      if (i % 300 === 0) grain = g.range(0.45, 1);
      const t = i / SR, w = g.gauss() * grain * (1 - Math.exp(-t / 0.004)) * Math.exp(-t / 0.075);
      side[i] = 0.35 * (low.run(w) + 0.6 * high.run(w));
    }
  }
  return add(plate, breath);
}
const backwards = (a: Audio): Audio => { a.l.reverse(); a.r.reverse(); return a; };
/** A knock with cloth over it: wood under a short breath of noise, so that it is a blob and not a tone. */
const blob = (a: Audio, breath: Audio, amount: number) => add(a, scale(breath, (amount * peakOf(a)) / peakOf(breath)));
const HALL = { t60: 3.2, size: 9, dark: 2400, seed: 21 }, SHED = { t60: 0.5, size: 4, dark: 2600, seed: 22 };
const kit = (): Kit => ({
  [I_SKIN]: { name: "skin", share: 4, width: 0.3, params: { gain: 0.7, release: 0.08 }, make: ({ notes, seed }) => finish(warm(room(tom(midiHz(notes[0]), 0.5, seed, { length: 0.3, felt: 0.75, seconds: 0.32 }), -16, SHED), 0.35)) },
  [I_GLASS]: { name: "glass", share: 2, width: 1.5, half: true, params: { gain: 0.6, release: 1.5 }, make: ({ notes, seed }) => finish(room(rubbedGlass(notes[0], 7.2, seed), -4, HALL), -3, 1.5) },
  [I_HAT]: { name: "hat", drum: true, width: 0.7, takes: 4, params: { gain: 1, release: 0.05 }, make: ({ seed }) => finish(room(hat(0.45, seed, { open: 0.03, dark: 0.7, seconds: 0.11 }), -13, SHED)) },
  [I_HAT_OPEN]: { name: "open hat", drum: true, width: 0.9, takes: 2, params: { gain: 1, release: 0.06 }, make: ({ seed }) => finish(room(softHat(seed), -13, SHED)) },
  [I_SHAKER]: { name: "shaker", drum: true, width: 0.8, takes: 5, params: { gain: 1, release: 0.03 }, make: ({ seed }) => finish(room(shaker(0.5, seed, { hz: 3300, sweep: 0.2, dark: 0.75, seconds: 0.11 }), -14, SHED)) },
  [I_KNOCK]: { name: "knock", drum: true, takes: 3, params: { gain: 1, release: 0.1 }, make: ({ seed }) => finish(warm(room(blob(woodKnock(236, 0.55, seed, 0.28), clap(0.4, seed + 1, { hands: 2, dark: 0.95, seconds: 0.28 }), 0.4), -9, SHED), 0.5)) },
  [I_RIM]: { name: "rim", drum: true, takes: 3, params: { gain: 1, release: 0.1 }, make: ({ seed }) => finish(warm(room(filter(rim(0.45, seed, { hz: 455, seconds: 0.22 }), ["lp", 2600]), -8, SHED), 0.4)) },
  [I_BURST]: { name: "burst", drum: true, width: 0.8, takes: 3, params: { gain: 1, release: 0.04 }, make: ({ seed }) => finish(room(filter(clap(0.6, seed, { hands: 9, dark: 0.7, seconds: 0.24 }), ["hp", 700], ["lp", 4200]), -5, SHED)) },
  [I_DRUM]: { name: "low drum", drum: true, takes: 2, params: { gain: 1, release: 0.2 }, make: ({ seed }) => finish(warm(room(tom(139, 0.6, seed, { length: 0.4, felt: 0.6, seconds: 0.45 }), -8, SHED), 0.4)) },
  [I_SWELL]: { name: "drum backwards", width: 0.6, half: true, params: { gain: 1, release: 0.02 }, make: ({ notes, seed }) => { const n = (SWELL_STEPS / 16) * BAR; return finish(backwards(warm(room(tom(midiHz(notes[0]), 0.6, seed, { length: 1.5, felt: 0.8, seconds: n }), -7, { t60: 1.8, size: 6, dark: 1500, seed: 23 }), 0.6)), -3, 0.01, 0.2); } },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "north-signal", kit(), HASHES);
export const make = (): Song => plan().song;

// ------------------------------------------------------------------ the song

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "North Signal";
  s.bpm = BPM;
  s.ticksPerRow = TICKS;
  s.seed = 131;
  s.globals = newGlobals({
    masterGain: 1, masterDrive: 0.03, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.3, limiterReleaseMs: 40, duckDepth: 0,
    delayDivision: 2, delayFeedback: 0.55, delayReturn: 0.8, delayToReverb: 0.4, delayCrossfeed: 0.8, delayDrive: 0.1, delayWow: 0.3, delayFlutter: 0.1, delayLp: 1900, delayHp: 300,
    reverbModel: 1, reverbDecaySeconds: 5, reverbReturn: 0.9, reverbDampingHz: 3000, reverbHp: 220, reverbPredelay: 0.03,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_KICK, INST_TYPE.kick, "kick", { gain: 1.55, pitchEnv: 31, pitchDecay: 0.03, click: 0.05, drive: 0.05, tone: 1500, attack: 0.001, decay: 0.42, sustain: 0, release: 0.05 });
  ins(I_BASS, INST_TYPE.sub, "bass", { gain: 1.65, harmonics: 0.05, harmonic2: 0.12, lp: 420, attack: 0.006, decay: 0.5, sustain: 0, release: 0.03, pitchStart: 4, pitchTime: 0.018 });
  ins(I_LOW, INST_TYPE.sub, "low sine", { gain: 1, harmonics: 0.02, harmonic2: 0.06, lp: 300, attack: 1.5, decay: 1, sustain: 1, release: 0.25 });
  // The held voices: saws that drift apart, so that every overtone beats at its own speed, with some breath.
  const held = { oscMix: 0, unison: 3, phaseVariation: 1, driftCents: 5, driftRateHz: 0.35, filterCutoff: 2600, filterRes: 0, filterEnv: 0, attack: 0.05, decay: 1, sustain: 1, release: 0.6 };
  const voice = { ...held, gain: 0.7, detune: 7, spread: 0.35, noise: 0.25, noiseGain: 12 };
  ins(I_VOICE, INST_TYPE.stab, "voice", voice);
  ins(I_VOICE_SLOW, INST_TYPE.stab, "voice, slow start", { ...voice, attack: 0.4 });
  ins(I_VOICE_2, INST_TYPE.stab, "second voice", { ...held, gain: 0.95, unison: 5, detune: 13, spread: 1, noise: 0.2, noiseGain: 12 });
  const haze = { oscMix: 0, phaseVariation: 1, driftCents: 6, filterRes: 0.05, filterEnv: 0, filterSlope: 1, decay: 8 };
  ins(I_PAD_LOW, INST_TYPE.stab, "pad low", { ...haze, gain: 1.7, unison: 4, detune: 15, spread: 0.9, driftRateHz: 0.23, noise: 0.2, noiseGain: 14, filterCutoff: 900, attack: 1.3, sustain: 0.55, release: 0.6, chordLevel2: -3 });
  ins(I_PAD_MID, INST_TYPE.stab, "pad middle", { ...haze, gain: 1.6, unison: 5, detune: 22, spread: 0.8, driftRateHz: 0.41, noise: 0.35, noiseGain: 18, filterCutoff: 2200, attack: 1.7, sustain: 0.45, release: 0.7, chordLevel1: -1, chordLevel3: -4 });
  ins(I_PAD_TOP, INST_TYPE.stab, "pad top", { ...haze, gain: 1, unison: 6, detune: 26, spread: 0.8, driftRateHz: 0.6, noise: 0.5, noiseGain: 20, filterCutoff: 1900, attack: 2.6, sustain: 0.4, release: 0.8, chordLevel2: -5 });
  ins(I_WHOOSH, INST_TYPE.stab, "whoosh", { gain: 1.2, noise: 1, noiseGain: 30, detune: 0, spread: 0.6, filterCutoff: 420, filterRes: 0.5, filterEnv: 0, filterSweep: 28, filterSweepTime: 0.2, attack: 0.16, decay: 4, sustain: 1, release: 0.01 });
  ins(I_BED, INST_TYPE.atmos, "bed", { gain: 1, crackle: 0, hiss: 0, rain: 1, noiseColor: 0.2, noiseHpHz: 130, noiseLpHz: 2200, noiseMotionHz: 0.11, noiseMotionOctaves: 0.7, width: 0.9, attack: 2, release: 3 });
  [...CHORDS, ONCE].forEach((c, i) => [c.low, c.mid, c.top].forEach((notes, layer) => { s.chords[i * 3 + layer + 1] = { name: `${c.name} ${["low", "mid", "top"][layer]}`, intervals: [0, ...notes.slice(1)] }; }));

  /** Slow random movement of a channel's level or tone. */
  const wander = (target: "tone" | "level", rate: number, depth: number) => ({ lfoTarget: target === "tone" ? 0 : 4, lfoShape: 2, lfoRate: rate, lfoDepth: depth });
  const STRIPS: [number, number, Record<string, number>][] = [
    [KICK, I_KICK, {}], [BASS, I_BASS, {}], [SKIN, I_SKIN, { hpHz: 90, reverbSend: 0.08 }], [LOW, I_LOW, wander("level", 0.12, 0.25)],
    [VOICE, I_VOICE, { hpHz: 130, width: 0.5, widthHz: 300, widthMs: 9, reverbSend: 0.3, delaySend: 0.12, ...wander("level", 5, 0.35) }],
    [VOICE_2, I_VOICE_2, { hpHz: 200, width: 1.2, widthHz: 250, widthMs: 15, reverbSend: 0.4, ...wander("level", 3, 0.4) }],
    [PAD_LOW, I_PAD_LOW, { hpHz: 120, width: 0.6, widthHz: 150, widthMs: 13, reverbSend: 0.15, ...wander("level", 0.31, 0.35) }],
    [PAD_MID, I_PAD_MID, { hpHz: 190, width: 0.5, widthHz: 200, widthMs: 17, reverbSend: 0.25, ...wander("level", 0.47, 0.45) }],
    [PAD_TOP, I_PAD_TOP, { hpHz: 380, width: 0.4, widthHz: 300, widthMs: 11, reverbSend: 0.4, ...wander("level", 0.23, 0.6) }],
    [GLASS_1, I_GLASS, { pan: -0.35, hpHz: 200, reverbSend: 0.45, delaySend: 0.1 }], [GLASS_2, I_GLASS, { pan: 0.4, hpHz: 200, reverbSend: 0.45, delaySend: 0.1 }],
    [HAT, I_HAT, { pan: 0.08, reverbSend: 0.04, ...wander("level", 0.7, 0.25) }], [SHAKER, I_SHAKER, { pan: -0.15, reverbSend: 0.05, ...wander("level", 0.4, 0.3) }],
    [KNOCK, I_KNOCK, { reverbSend: 0.12, delaySend: 0.05, ...wander("tone", 0.3, 0) }], [RIM, I_RIM, { pan: 0.2, reverbSend: 0.15, delaySend: 0.15 }], [BURST, I_BURST, { pan: -0.05, reverbSend: 0.12 }],
    [DRUM, I_DRUM, { pan: -0.2, reverbSend: 0.15 }], [SWELL, I_SWELL, { reverbSend: 0.1 }], [WHOOSH, I_WHOOSH, { reverbSend: 0.1 }], [BED, I_BED, {}],
  ];
  s.channels = padChannels(STRIPS.map(([ch, inst, params]) => newChannel(NAMES[ch], { defaultInstrument: inst, volume: VOL[ch], ...params })), CHANNEL_COUNT);
  // The resonance: a steep low-pass and a steep high-pass that move together. Between them stands one overtone, with its neighbours far below.
  // A part of the plain voice goes past them (`mix`): its lowest tones, and a little of the highest, 20 to 30 dB down.
  for (const [ch, q, mix] of [[VOICE, 4.5, 0.35], [VOICE_2, 4.2, 0.5]]) {
    s.channels[ch].inserts[0] = newInsert(1, { shape: 4, hz: 300, q, slope: 1, mix: 0.6 });
    s.channels[ch].inserts[1] = newInsert(1, { shape: 3, hz: 300, q, slope: 1, mix });
  }
  // The open band also lets through overtones that nobody wrote. A notch takes out the worst one: NOTCH_AT for the first voice, D#4 for the second.
  s.channels[VOICE].inserts[2] = newInsert(1, { shape: 5, hz: midiHz(Fs2) * NOTCH_AT[Fs2], q: 5 });
  s.channels[VOICE_2].inserts[2] = newInsert(1, { shape: 5, hz: midiHz(B1) * 5, q: 5 });

  patterns.length = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern("", CHANNEL_COUNT));
  for (let b = 1; b <= BARS; b++) for (const part of [voices, pads, kick, bass, lowSine, swell, drums, bed]) part(b);
  glassFromVoice();
  glassAlone();
  const seen = new Map<string, number>();
  s.patterns = [];
  s.order = patterns.map((p, i) => {
    const key = JSON.stringify(p.cells);
    if (!seen.has(key)) { seen.set(key, s.patterns.length); s.patterns.push({ ...p, name: `bar ${i * 4 + 1}` }); }
    return seen.get(key)!;
  });

  const volume = chSpec("volume"), cutoff = chSpec("cutoff"), hz = insertTypeSpec(1)!.params.find((x) => x.key === "hz")!;
  /** The volume of a voice: stairs that fall from each step. Before its first step and after the last step of a walk, the voice is shut. */
  const stairs = (ch: number, steps: Step[], level: Curve): SongLane => ({ target: channelId(ch, CH.volume), interp: 0, points: [...(steps[0].at ? [{ pos: 0, value: toNorm(volume, VOL[ch] * db(SHUT)) }] : []), ...steps.flatMap((x) =>
    [...FALL.filter(([k]) => k < x.length), ...(x.last ? [[x.length, -45], [x.length + 2, SHUT]] : [])].map(([k, v]) => ({ pos: x.at + k, value: toNorm(volume, VOL[ch] * db(x.db + v * (x.held ? 0.6 : 1) + along(level, x.at / 16 + 1))) })))] });
  /**
   * One edge of the band: the low-pass is the upper edge, the high-pass the lower. A step begins with the band open from the last overtone to the new one,
   * and closes on the new one over 70 % of its length. If the root glides during a step, the band goes with it. The song starts with the band wide open.
   */
  const edge = (ch: number, slot: 0 | 1, steps: Step[], root: (at: number) => number): SongLane => {
    const wide = slot === 0 ? 9 : 3, further = slot === 0 ? Math.max : Math.min;
    const points = steps.flatMap((x, i) => {
      const tone = (at: number) => midiHz(root(at)) * x.overtone, was = i ? midiHz(root(steps[i - 1].at)) * steps[i - 1].overtone : midiHz(root(0)) * wide;
      if (x.length < 2) return [[x.at, tone(x.at)]];
      const closed = x.at + Math.max(1, Math.round(x.length * 0.7)), end = x.at + x.length - 1, turns: number[][] = [];
      for (let at = closed + 1; at <= end; at++) if (root(at) !== root(at - 1)) turns.push([at - 1, tone(at - 1)], [at, tone(at)]);
      return [[x.at, further(tone(x.at), was)], [closed, tone(closed)], ...turns, [end, tone(end)]];
    });
    return { target: insertId(ch, slot, hz.index), interp: 1, points: points.filter(([at], i) => !i || at > points[i - 1][0]).map(([pos, f]) => ({ pos, value: toNorm(hz, f) })) };
  };
  /** The first voice's notch jumps with the root (NOTCH_AT). */
  const notchLane = (): SongLane => {
    const points: SongLane["points"] = [];
    for (let at = 0; at < BARS * 16; at++) if (!at || rootAt(at) !== rootAt(at - 1)) points.push({ pos: at, value: toNorm(hz, midiHz(rootAt(at)) * NOTCH_AT[rootAt(at)]) });
    return { target: insertId(VOICE, 2, hz.index), interp: 0, points };
  };
  const voiceLanes = (ch: number, steps: Step[], level: Curve, root: (at: number) => number) => [stairs(ch, steps, level), edge(ch, 0, steps, root), edge(ch, 1, steps, root)];
  /** A volume lane from LEVELS. A jump is two points, one step apart. */
  const levelLane = (ch: number, curve: Curve): SongLane => ({ target: channelId(ch, CH.volume), interp: 1, points: curve.map(([b, v], i) => ({ pos: Math.round((b - 1) * 16) - (curve[i + 1]?.[0] === b ? 1 : 0), value: toNorm(volume, VOL[ch] * db(v)) })).filter((p) => p.pos >= 0) });
  const breath = (ch: number, shape: number[], open: number): SongLane => ({ target: channelId(ch, CH.cutoff), interp: 1, points: Array.from({ length: BARS * 2 }, (_, i) => ({ pos: i * 8, value: toNorm(cutoff, open * shape[i % 16] * along(PAD_OPEN, i / 2 + 1)) })) });
  s.songLanes = [
    ...voiceLanes(VOICE, VOICE_STEPS, VOICE_LEVEL, rootAt), ...voiceLanes(VOICE_2, VOICE_2_STEPS, VOICE_2_LEVEL, () => B1), notchLane(),
    ...LEVELS.map(([ch, curve]) => levelLane(ch, curve)),
    breath(PAD_LOW, BREATH_LOW, 0.8), breath(PAD_MID, BREATH_MID, 1.25),
  ];
  return s;
}
