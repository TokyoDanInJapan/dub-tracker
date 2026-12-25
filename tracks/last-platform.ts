// "Last Platform": 130 BPM, C sharp minor, 144 bars and a tail. An original song in the style of TPP 1 to 13, with no audio in it.
// Steps are 16ths from 1, and bars count from 1. A late hit sits a third of a step after its 16th (x.33).
//
// Everything runs in 16-bar cycles: C#m9 (4 bars), Amaj9 (4), F#m11 (4), B6sus (2), G#m7 (2). The drums start and stop in the
// middle of a cycle, on the F#m11, and the bass gets there a beat before them.
//   1-16 piano, pad, bells | 17-40 bass, then the riff far away (no bass in 39-40) | 41-72 first drop, shaker from 57 |
//   73-80 lull | 81-104 second drop | 105-128 the turn: no drums, riff over the bass, both silent in 119-120, piano from 121 |
//   129-140 the opening again | 141-148 last chord and its echo.
//
// The players: a small band late at night, all modelled (tools/instruments). Only the sine bass and the quiet noise bed are synths.
// - Kick, clap, thump, knocks: a felted bass drum, a few people clapping in the room, a floor drum, knuckles on a wooden box. The pattern is
//   kick 1 11 | 1 8.33 11. In the second drop, thump, knocks and roll move to other places.
// - Hats and shaker: small dark hats, seeds in a gourd, with late steps. Roll: brushes on a snare drum.
// - Echo hit: one brushed snare, which the echo carries over a gap.
// - Bass: a sine, and over it a double bass, plucked, with a very soft bow under the pluck. The line reaches F#1 early and B1 late.
// - Pad: three low strings, close and dark. A second desk brings one late note over each chord.
// - Riff: a guitar with dark strings, the palm resting on them. Every string has its own channel. Plucks come 6 steps apart, from step 3,
//   through 3 bars before a gap, on three shapes a chord.
// - Strings: two nylon guitars that answer the riff in its gaps.
// - Piano: a worn electric piano through its old cabinet, one channel a finger. Three hands enter one after another. The chords are fuller where the pad is out.
// - Bells: a small cast bell far away, in an echo that crosses sides.
// - Held line: a soft, dark clarinet, whose notes lie across the chord changes and slide.
import { CH, INST_TYPE } from "../web/src/contract.gen.ts";
import { channelId } from "../web/src/model/params.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { barLanes, chSpec, db, dbv, fx, inRange, put } from "../web/src/model/songKit.ts";
import { add, filter, finish, peakOf, room, seedOf, warm, wow, type Audio } from "../tools/instruments/dsp.ts";
import { planKit, type Kit } from "../tools/instruments/kit.ts";
import { bell, bowed, clap as hands, electricPiano, hat, kick as bassDrum, piano as upright, plucked, shaker as gourd, snare, tom, wind, woodKnock } from "../tools/instruments/models.ts";
import { HASHES } from "./samples/last-platform.ts";
import { type Cell, emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";

const BARS = 148, TICKS = 12, CHANNEL_COUNT = 25, INSTRUMENT_SLOTS = 20;
const KICK = 0, CLAP = 1, HAT = 2, SHAKER = 3, THUMP = 4, KNOCK = 5, ECHO_HIT = 6, BASS = 7, BASS_TOP = 8, PAD = 9, PAD_LATE = 10, RIFF = 11, STRING_A = 12, STRING_B = 13,
  PIANO_LOW = 14, PIANO_MID = 15, PIANO_TOP = 16, BELLS = 17, HELD = 18, BED = 19, RIFF_2 = 20, RIFF_3 = 21, PIANO_LOW_2 = 22, PIANO_MID_2 = 23, PIANO_MID_3 = 24;
const I_KICK = 1, I_CLAP = 2, I_HAT = 3, I_SHAKER = 4, I_THUMP = 5, I_KNOCK = 6, I_ROLL = 7, I_ECHO_HIT = 8, I_BASS = 9, I_BASS_TOP = 10, I_PAD = 11, I_PAD_LATE = 12, I_RIFF = 13, I_STRING = 14,
  I_PIANO = 15, I_BELL = 17, I_HELD = 18, I_BED = 19, I_BASS_LOW = 20;
/** One channel for each string or finger, from the lowest note. */
const RIFFS = [RIFF, RIFF_2, RIFF_3], HANDS = [[PIANO_LOW, PIANO_LOW_2], [PIANO_MID, PIANO_MID_2, PIANO_MID_3], [PIANO_TOP]], PIANO = HANDS.flat(), STRINGS = [STRING_A, STRING_B];
const NOTE_OFF = 254;
const E1 = 28, Fs1 = 30, Gs1 = 32, A1 = 33, B1 = 35, Cs2 = 37, A2 = 45, Cs3 = 49, E3 = 52, Fs3 = 54, Gs3 = 56, A3 = 57, B3 = 59, Cs4 = 61, Ds4 = 63, E4 = 64, Fs4 = 66, Gs4 = 68, A4 = 69, B4 = 71,
  Cs5 = 73, Ds5 = 75, E5 = 76, Fs5 = 78, Gs5 = 80, B5 = 83, Cs6 = 85;

type Part = (p: Pattern, b: number, o: number) => void;
/** Place an event at a fractional step (from 1), using the cell's micro timing. */
function at(p: Pattern, o: number, step: number, ch: number, cell: Partial<Cell>) {
  const row = Math.round(step - 1);
  put(p, o + row, ch, { ...cell, micro: Math.max(-48, Math.min(48, Math.round((step - 1 - row) * 96))) });
}
const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
/** A chord played by hand, a channel a note: from the lowest, each a little late (`spread` steps) and not quite equally loud. Notes of the last chord stop. */
function byHand(p: Pattern, b: number, o: number, step: number, channels: number[], notes: number[], v: number, spread: number, cell: Partial<Cell>) {
  channels.forEach((ch, i) => {
    const chance = (k: number) => ((seedOf(`${of(b, 16)}/${step}/${i}/${k}`) >>> 0) % 1000) / 1000, s = step + (i ? spread * (i + 0.7 * chance(1)) : 0);
    at(p, o, s, ch, i < notes.length ? { note: notes[i], vol: dbv(v - 2.2 * chance(2)), ...cell } : { note: NOTE_OFF });
  });
}
/** Bar 1 to n of a cycle of n bars. */
const of = (b: number, n: number) => ((b - 1) % n) + 1;

// ------------------------------------------------------------------ harmony

/** Notes of one piano hand: [bar of the chord, step, notes, dB]. */
type Hand = [number, number, number[], number][];
type Harmony = { name: string; bars: number; pad: number[]; late: number; riff: [number[], number[], number[]]; piano: [Hand, Hand, Hand]; bare?: [Hand, Hand, Hand] };
/** pad: its chord. late: the pad's extra note. riff: its three shapes, the third with a 2nd or a 9th in it. piano: low, middle, top. bare: the piano where the pad is out, with more notes. */
const Cs_m9: Harmony = { name: "C#m9", bars: 4, pad: [E3, Gs3, B3, Ds4], late: Fs4, riff: [[Gs3, Cs4], [B3, Ds4], [Ds4, Fs4, B4]],
  piano: [[[1, 2.33, [Cs3, Gs3], 0]], [[1, 3.33, [B3, Ds4], -2]], [[1, 5.33, [Gs4], -1], [3, 10.33, [Fs4], -5]]] };
const A_maj9: Harmony = { name: "Amaj9", bars: 4, pad: [E3, Gs3, B3, Cs4], late: Gs4, riff: [[Gs3, Cs4], [B3, E4], [B3, Cs4, Gs4]],
  piano: [[[1, 2.33, [A2, E3], 0]], [[1, 4.33, [Cs4], 0], [3, 6.33, [E4, Gs4], -6]], [[1, 6.33, [B4], -2]]] };
const Fs_m11: Harmony = { name: "F#m11", bars: 4, pad: [E3, A3, B3, Cs4], late: E4, riff: [[A3, E4], [Cs4, Fs4], [A3, B3, E4]],
  piano: [[[1, 1.33, [Fs3], 0]], [[1, 3.33, [A3, E4], -2]], [[1, 7.33, [Cs5], -1], [3, 12.33, [B4], -5]]],
  bare: [[[1, 7.33, [Fs3, Cs4], -1]], [[1, 4.33, [A3, E4, Fs4], -2], [2, 11.33, [B3, E4], -6]], [[1, 1.33, [Cs5], -2], [3, 12.33, [B4], -5]]] };
const B_6sus: Harmony = { name: "B6sus", bars: 2, pad: [Fs3, Gs3, B3, E4], late: Cs4, riff: [[B3, E4], [Gs3, Cs4], [Cs4, E4, Fs4]],
  piano: [[[1, 2.33, [Fs3, Cs4], -1]], [[1, 4.33, [E4], -2]], []],
  bare: [[[1, 2.33, [Fs3, Cs4], -1]], [[1, 4.33, [E4, Gs4], -2]], [[1, 6.33, [B4], -4]]] };
const Gs_m7: Harmony = { name: "G#m7", bars: 2, pad: [Fs3, Gs3, B3, Ds4], late: Cs4, riff: [[B3, Ds4], [Fs3, Cs4], [Fs3, B3, Ds4]],
  piano: [[[1, 2.33, [Gs3], 0]], [[1, 3.33, [B3, Ds4], -3]], [[2, 9.33, [Cs5], -4]]],
  bare: [[[1, 2.33, [Gs3, Ds4], -1]], [[1, 3.33, [B3, Fs4], -3]], [[2, 9.33, [Cs5], -4]]] };
/** The chord of a bar, and which of its bars this is (from 1). */
function harmony(b: number): [Harmony, number] {
  const c = of(b, 16);
  return c <= 4 ? [Cs_m9, c] : c <= 8 ? [A_maj9, c - 4] : c <= 12 ? [Fs_m11, c - 8] : c <= 14 ? [B_6sus, c - 12] : [Gs_m7, c - 14];
}
const LAST = 141, LAST_CHORD = [Cs3, Gs3, B3, Ds4];

/** The song chords, one per shape. A chord is written as its notes, from the lowest. */
const SHAPES: { name: string; intervals: number[] }[] = [];
function chord(notes: number[]): Partial<Cell> {
  if (notes.length === 1) return { note: notes[0] };
  const intervals = notes.map((n) => n - notes[0]), same = (s: { intervals: number[] }) => s.intervals.join() === intervals.join();
  if (!SHAPES.some(same)) SHAPES.push({ name: intervals.slice(1).map((i) => `+${i}`).join(" "), intervals });
  return { note: notes[0], chord: SHAPES.findIndex(same), flags: FLAG_SONG_CHORD };
}

// ------------------------------------------------------------------ sections

const drop1 = (b: number) => inRange(b, 41, 72), drop2 = (b: number) => inRange(b, 81, 104), drums = (b: number) => drop1(b) || drop2(b);
/** The name of a pattern: its section, and its chord. */
const SECTIONS: [number, string][] = [[1, "opening"], [25, "riff far away"], [41, "drop 1"], [73, "lull"], [81, "drop 2"], [105, "turn"], [121, "turn, piano"], [137, "closing"], [141, "last chord"], [145, "echo"]];
const sectionName = (b: number) => SECTIONS.filter(([first]) => first <= b).at(-1)![1];

// ------------------------------------------------------------------ drums

/** [step, dB] */
type Hits = [number, number][];
const play = (p: Pattern, o: number, ch: number, inst: number, note: number, hits: Hits, cell: Partial<Cell> = {}) => {
  for (const [s, v] of hits) at(p, o, s, ch, { note, inst, vol: dbv(v), ...cell });
};
const kick: Part = (p, b, o) => {
  if (!drums(b)) return;
  const turn = drop2(b) && of(b, 4) === 4;
  play(p, o, KICK, I_KICK, 36, turn ? [[1, 0], [7, -1]] : b % 2 ? [[1, 0], [11, -0.5]] : [[1, 0], [8.33, -2.5], [11, -0.5]]);
};
const clap: Part = (p, b, o) => {
  // Late and far away: before the drums come in, and after they have gone.
  if (inRange(b, 9, 16) || inRange(b, 25, 38) || inRange(b, 113, 128) || inRange(b, 137, 140)) play(p, o, CLAP, I_CLAP, 51, b % 2 ? [[5.33, -13]] : [[5.33, -12], [13.33, -15]]);
  if (drums(b)) play(p, o, CLAP, I_CLAP, 48, [[5, 0], [13, b % 2 ? -1 : -2.5]]);
};
const HATS: Hits[] = [[[3, -2], [6.33, -7], [8.33, -4], [11.33, 0], [15, -3]], [[2.33, -8], [7, -2], [11.33, -1], [14.33, -5], [16.33, -8]]];
const hats: Part = (p, b, o) => { if (drums(b)) play(p, o, HAT, I_HAT, 60, HATS[(b - 1) % 2], gate(2)); };
const SHAKERS: Hits[] = [
  [[2.33, -9], [4.33, -3], [5, -6], [6.33, -12], [8.33, -5], [9, -9], [10.33, -11], [12.33, -4], [13, -3], [16.33, -8]],
  [[1, -7], [2.33, -13], [4.33, -4], [8.33, -7], [9, -6], [10.33, -5], [12.33, -11], [13, -2], [14.33, -9], [16.33, -5]],
];
/** Its fader lane brings it in half way through the first drop. */
const shaker: Part = (p, b, o) => { if (drums(b)) play(p, o, SHAKER, I_SHAKER, 60, SHAKERS[(b >> 1) % 2], gate(2)); };
/** The low thump and its knock, in the second drop only. */
const thump: Part = (p, b, o) => {
  if (!drop2(b)) return;
  if (b % 2) play(p, o, THUMP, I_THUMP, 48, [[9.33, 0]]);
  else if (of(b, 4) === 2) play(p, o, THUMP, I_THUMP, 45, [[14.33, -5]]);
};
/** Knocks in even bars, with a brushed roll in their place in one bar of 16. In the second drop they come early in the bar, and the roll is another one, four bars later. */
const knocks: Part = (p, b, o) => {
  if (!drums(b) || b % 2) return;
  if (drop2(b)) {
    if (of(b, 16) === 12) play(p, o, KNOCK, I_ROLL, 60, [[2.33, -10], [3, -9], [3.67, -6], [6, -9], [6.67, -2], [7.33, -8], [9, -4], [10.33, -10]]);
    else play(p, o, KNOCK, I_KNOCK, 48, of(b, 4) === 2 ? [[6.33, -4]] : [[2.6, -8], [3.67, -3]]);
  } else if (of(b, 16) === 8) play(p, o, KNOCK, I_ROLL, 60, [[7.6, -10], [8.2, -9], [9, -3], [9.8, -2], [11.15, -7], [12.5, -9], [13.55, -4], [14.2, -8], [15, -1]]);
  else play(p, o, KNOCK, I_KNOCK, 48, of(b, 4) === 2 ? [[10.33, -4]] : [[13.6, -8], [15, -3]]);
};
/** One noise hit where the drums stop. The echo carries it on. */
const echoHit: Part = (p, b, o) => {
  if (b === 73 || b === 105 || b === LAST) put(p, o, ECHO_HIT, { note: 46, inst: I_ECHO_HIT, vol: dbv(b === LAST ? -7 : 0), fx1c: fx("T"), fx1p: 170 });
};

// ------------------------------------------------------------------ bass

/** Where the bass plays, as positions in 16ths: [bar, step] to [bar, step]. It plays from the first bar with its fader down, so that the opening and the closing share patterns. */
const BASS_SPANS: [[number, number], [number, number]][] = [[[1, 1], [39, 1]], [[40, 13], [73, 9]], [[80, 11], [119, 1]], [[120, 13], [141, 1]]];
const position = (bar: number, s: number) => bar * 16 + s;
const bassOn = (b: number, s: number) => BASS_SPANS.some(([from, to]) => position(b, s) >= position(...from) && position(b, s) < position(...to));
/** [bar of the 16, step, note, struck]. A note glides from the last one, but a struck one starts again after a very short stop. That sets its phase
 *  against the kick: without it, some kicks lost up to 10 dB of low end. The G# comes 9 ms late (x.08) for the same reason. */
type BassNote = [number, number, number, "struck"?];
const BASS_LINE: BassNote[] = [[1, 1, Cs2, "struck"], [4, 11, E1], [5, 1, A1, "struck"], [8, 13, Fs1], [9, 1, Fs1, "struck"], [12, 1, Fs1, "struck"], [13, 3, B1, "struck"], [14, 11, Cs2], [15, 1.08, Gs1, "struck"], [16, 11, B1]];
/** In the second drop and the turn it dips to the fifth and back in bars 3 and 11. */
const BASS_LINE_2: BassNote[] = [...BASS_LINE, [3, 9.08, Gs1, "struck"], [4, 1, Cs2], [11, 9, Cs2]];
/** From the A to the last F# of the 16 bars the bass is tuned 10 cents down, for the same reason. */
const lowTuned = (bar: number, s: number) => inRange(position(bar, s), position(5, 1), position(13, 2));
const bass: Part = (p, b, o) => {
  for (const [bar, s] of BASS_SPANS.map((span) => span[1])) if (bar === b) for (const ch of [BASS, BASS_TOP]) put(p, o + s - 1, ch, { note: NOTE_OFF });
  for (const [bar, s, note, struck] of inRange(b, 81, 128) ? BASS_LINE_2 : BASS_LINE) {
    // The stop comes at the very end of the step before.
    const row = Math.floor(s), before = row === 1 ? { b: b + 1, s: 16 } : { b, s: row - 1 };
    if (struck && of(before.b, 16) === bar && bassOn(b, before.s) && bassOn(before.b, s)) put(p, o + before.s - 1, BASS, { note: NOTE_OFF, micro: 44 });
    if (bar !== of(b, 16) || !bassOn(b, s)) continue;
    at(p, o, s, BASS, { note, inst: note !== Cs2 && lowTuned(bar, s) ? I_BASS_LOW : I_BASS, vol: 64 });
    at(p, o, s, BASS_TOP, { note, inst: I_BASS_TOP, vol: struck ? 64 : dbv(-4) }); // the bass glides to a note that is not struck: a softer pluck
  }
  // One short root under the last chord.
  if (b === LAST) for (const [ch, inst] of [[BASS, I_BASS], [BASS_TOP, I_BASS_TOP]]) put(p, o, ch, { note: Cs2, inst, vol: 64, ...gate(7) });
};

// ------------------------------------------------------------------ pad, riff, strings

const padOn = (b: number) => b <= 38 || drop1(b) || inRange(b, 81, 88) || inRange(b, 97, 104) || inRange(b, 129, 140);
const pad: Part = (p, b, o) => {
  if (b === LAST) put(p, o, PAD, { ...chord(LAST_CHORD), inst: I_PAD, vol: 64 });
  if (b === BARS) put(p, o + 15, PAD, { note: NOTE_OFF });
  if (!padOn(b)) return;
  const [h, bar] = harmony(b), ends = bar === h.bars || !padOn(b + 1);
  if (bar === 1) put(p, o, PAD, { ...chord(h.pad), inst: I_PAD, vol: 64 });
  if (bar === 2) put(p, o + 8, PAD_LATE, { note: h.late, inst: I_PAD_LATE, vol: 64 });
  // They end just before the next chord. Where the riff plays they end sooner, to save voices.
  if (ends) { at(p, o, 14.8, PAD_LATE, { note: NOTE_OFF }); at(p, o, drums(b) || inRange(b, 24, 38) ? 15.6 : 16.3, PAD, { note: NOTE_OFF }); }
};

/** Every 6 steps from step 3, across the bar lines through three bars, then a gap with one late chord: [step, shape, dB]. */
type RiffBar = [number, 0 | 1 | 2, number][];
const RIFF_A: RiffBar[] = [[[3, 0, 0], [9, 0, -3], [15, 1, -1]], [[5, 0, -2], [11, 2, 0]], [[1, 1, -4], [7, 1, -1], [13, 0, -3]], [[4.33, 2, -2]]];
/** The gap comes first, and the chain ends the chord. */
const RIFF_B: RiffBar[] = [[[1, 2, 0], [9.33, 0, -4]], [[3, 0, -1], [9, 1, -3], [15, 0, -2]], [[5, 0, -4], [11, 2, 0]], [[1, 0, -2], [7, 1, -1], [13, 1, -6]]];
/** In the turn: the first chain with holes, where the strings answer. */
const RIFF_HOLES: RiffBar[] = [[[3, 0, 0], [15, 1, -1]], [[11, 2, 0]], [[1, 1, -3], [7, 1, -2]], [[4.33, 2, -2]]];
/** Half rate, every 12 steps, under the piano. */
const RIFF_SLOW: RiffBar[] = [[[3, 0, 0], [15, 1, -2]], [[11, 0, -1]], [[7, 2, 0]], [[3, 1, -3]]];
const riff: Part = (p, b, o) => {
  if (!inRange(b, 25, 38) && !drums(b) && !inRange(b, 105, 118) && !inRange(b, 121, 128)) return;
  const [h] = harmony(b), second = of(b, 16) > 8, line = b > 120 ? RIFF_SLOW : b > 108 ? RIFF_HOLES : drop2(b) !== second ? RIFF_B : RIFF_A;
  for (const [s, shape, v] of line[(b - 1) % 4]) byHand(p, b, o, s, RIFFS, h.riff[shape], v, 0.09, { inst: I_RIFF, ...gate(5.5) });
};

/** [bar of the 16, step, note, dB] */
type Line = [number, number, number, number][];
/** The two strings take turns, so each note rings under the next. */
const STRING_LINE: Line = [[2, 6.33, Ds4, -3], [3, 11.33, B3, -5], [4, 12.33, Fs4, 0], [6, 7.33, Cs4, -4], [7, 13.33, Gs4, -1], [8, 8.33, B3, -5], [10, 12.33, E4, -2], [11, 9.33, B3, -5],
  [12, 11.33, Gs4, 0], [13, 8.33, Cs4, -3], [14, 13, Gs3, -5], [16, 4.33, Fs4, -1], [16, 14.33, Cs4, -4]];
const strings: Part = (p, b, o) => {
  if (b === 119 || b === 105) for (const ch of STRINGS) put(p, o, ch, { note: NOTE_OFF });
  if (!drop2(b) && !inRange(b, 109, 118)) return;
  STRING_LINE.forEach(([bar, s, note, v], i) => { if (bar === of(b, 16)) at(p, o, s, STRINGS[i % 2], { note, inst: I_STRING, vol: dbv(v) }); });
};

// ------------------------------------------------------------------ piano, bells, held line

const pianoOn = (b: number) => b <= 40 || inRange(b, 73, 80) || inRange(b, 121, 140);
const piano: Part = (p, b, o) => {
  if (b === 40 || b === 80) for (const ch of PIANO) put(p, o + 15, ch, { note: NOTE_OFF });
  if (!pianoOn(b) && b !== LAST) return;
  const [h, bar] = harmony(b);
  const hands = (inRange(b, 73, 80) || inRange(b, 121, 128)) && h.bare ? h.bare : h.piano;
  hands.forEach((hand, i) => {
    for (const [at1, s, notes, v] of hand) if (at1 === bar) byHand(p, b, o, s, HANDS[i], notes, v, 0.12, { inst: I_PIANO });
  });
};

const BELLS_A: Line = [[2, 8.33, Ds5, -1], [2, 14, Gs5, -8], [4, 11.33, B4, -4], [6, 4.33, B5, -3], [7, 10.33, Fs5, -6], [8, 15, E5, -5], [10, 6.33, B5, -5], [11, 3, E5, -1], [13, 12.33, Cs6, -6], [14, 7, Fs5, -3], [15, 10.33, Cs5, -2]];
const BELLS_B: Line = [[3, 6.33, B4, -2], [3, 9.33, Fs5, -6], [6, 14.33, Gs5, -4], [11, 12.33, B4, -1], [14, 4.33, Gs5, -5], [16, 7, Ds5, -3]];
const bells: Part = (p, b, o) => {
  if (b === LAST) at(p, o, 9.33, BELLS, { note: Ds5, inst: I_BELL, vol: dbv(-3) });
  const line = b > 140 || inRange(b, 105, 112) ? [] : drums(b) ? BELLS_B : BELLS_A;
  for (const [bar, s, note, v] of line) if (bar === of(b, 16)) at(p, o, s, BELLS, { note, inst: I_BELL, vol: dbv(v) });
};

/** Long tones that begin late in one chord and slide after the next has come: [bar of the 16, step, note, length in steps, slide to, steps before the slide]. */
const HELD_LINE: [number, number, number, number, number?, number?][] = [[2, 13.33, Gs4, 58, B4, 44], [8, 9.33, Cs5, 40, A4, 26], [12, 11.33, Fs4, 34, E4, 22], [15, 9.33, Ds4, 20]];
const heldFrom = (b: number) => inRange(b, 72, 104) || inRange(b, 120, 128);
const held: Part = (p, b, o) => {
  for (const [bar, s, note, steps] of HELD_LINE) {
    const event = (step: number, cell: Partial<Cell>) => {
      const first = b - Math.floor((step - 1) / 16);
      if (of(first, 16) === bar && first > 0 && heldFrom(first)) at(p, o, ((step - 1) % 16) + 1, HELD, cell);
    };
    event(s, { note, inst: I_HELD, vol: 64 });
    event(Math.round(s + steps), { note: NOTE_OFF });
  }
};

/** The noise bed, struck again every 4 bars over its own tail. The lanes shape it. */
const bed: Part = (p, b, o) => {
  if (of(b, 4) === 1) put(p, o, BED, { note: 60, inst: I_BED, vol: 64 });
  if (b === BARS) put(p, o + 15, BED, { note: NOTE_OFF });
};

const PARTS: Part[] = [kick, clap, hats, shaker, thump, knocks, echoHit, bass, pad, riff, strings, piano, bells, held, bed];

// ------------------------------------------------------------------ levels over the song

const VOL: Record<number, number> = { [KICK]: 0.67, [CLAP]: 0.62, [HAT]: 0.75, [SHAKER]: 0.74, [THUMP]: 0.7, [KNOCK]: 0.58, [ECHO_HIT]: 0.68, [BASS]: 0.31, [BASS_TOP]: 0.2, [PAD]: 0.8, [PAD_LATE]: 0.52,
  [RIFF]: 0.7, [RIFF_2]: 0.7, [RIFF_3]: 0.7, [STRING_A]: 0.675, [STRING_B]: 0.675, ...Object.fromEntries(PIANO.map((ch) => [ch, 0.42])), [BELLS]: 0.86, [HELD]: 0.57, [BED]: 0.95 };
/** A value that moves in straight lines between [bar, value] points. */
const line = (points: [number, number][]) => (b: number) => {
  if (b <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    if (b <= x1) return y0 + ((y1 - y0) * (b - x0)) / (x1 - x0);
  }
  return points[points.length - 1][1];
};
const OFF = -60;
/** Fader lanes, in dB from the channel's level. */
const bassLevel = line([[16, OFF], [17, -5.5], [36, -2.5], [39, -2.5], [40, 0], [104, 0], [105, -4.5], [128, -5], [129, -6], [136, -9], [140, -15], [141, -5]]);
const pianoLevel = line([[40, 0], [73, 3], [80, 3], [121, 0], [140, -1], [141, 0]]);
const riffLevel = line([[25, -20], [36, -7], [38, -5], [41, 0], [104, 0], [105, 1], [118, 2], [121, -4], [128, -8]]);
const LEVELS: [number, (b: number) => number][] = [
  [SHAKER, (b) => (inRange(b, 57, 72) || drop2(b) ? 0 : OFF)],
  [BASS, bassLevel], [BASS_TOP, bassLevel],
  [PAD, line([[1, -8], [12, -3], [38, 0], [41, -1], [104, -1], [129, -8], [136, -1], [141, 0], [143, -2], [146, -14], [148, -30]])],
  ...RIFFS.map((ch): [number, (b: number) => number] => [ch, riffLevel]),
  ...PIANO.map((ch): [number, (b: number) => number] => [ch, pianoLevel]),
  ...STRINGS.map((ch): [number, (b: number) => number] => [ch, (b) => (b < 105 ? 3 : 5)]),
  [HELD, (b) => (inRange(b, 72, 80) ? 3 : drop2(b) ? 6 : 0)],
  [BED, line([[1, -3], [14, 0], [17, -4], [34, -3], [40, 3], [41, -7], [72, -6], [73, -4], [77, -10], [80, 3], [81, -7], [104, -6], [105, -6], [112, -8], [118, -3], [120, 1], [121, -9], [140, -5], [144, -9], [148, -24]])],
];
/** The riff's send to the echo opens in the turn, where the drums leave room for it. */
const riffEcho = line([[104, 0.16], [105, 0.3], [118, 0.42], [121, 0.3], [128, 0.3]]);
/** Under about 1000 Hz this closes the riff. In the turn it sinks away and comes back before the stop. */
const riffCutoff = line([[25, 500], [38, 1000], [41, 1500], [104, 1800], [105, 1200], [110, 450], [113, 700], [118, 1600], [121, 1500], [128, 800]]);
const bedCutoff = line([[1, 1500], [14, 2500], [17, 1500], [36, 1800], [40, 6500], [41, 3000], [72, 3000], [73, 5000], [76, 1200], [80, 7000], [81, 3000], [105, 3500], [112, 1300], [119, 4500], [121, 2000], [144, 900]]);
/** Bars where a level jumps instead of moving in a line. */
const JUMPS = [17, 41, 57, 73, 81, 89, 105, 121, 129, 141];

const BASS_SOUND = { gain: 0.9, glide: 0.06, harmonics: 0, harmonic2: 0.3, lp: 400, attack: 0.012, decay: 1, sustain: 1, release: 0.06 };

// ------------------------------------------------------------------ the instruments, modelled (tools/instruments)

const STEP = 15 / 130;
/** A small club with curtains and low light. The drums stand close, the strings and the clarinet at the back. */
const CLUB = { t60: 0.55, size: 4, dark: 2800, seed: 21 }, BACK = { t60: 1.3, size: 6, dark: 2300, seed: 23 };
/** `b` under `a`, by `level` dB from peak to peak. */
const under = (a: Audio, b: Audio, level: number): Audio => add(a, b, 0, (peakOf(a) / (peakOf(b) || 1)) * db(level));
/** A worn electric piano, its keys knocking, in a small wooden cabinet, and far under it the same note on a felted upright that has not been
 *  tuned lately. The tines alone are nearly sines. The upright's strings make the ring uneven. */
const oldElectric = (note: number, vel: number, seconds: number, seed: number): Audio => {
  const tines = under(electricPiano([[note]], vel, seconds, seed, { bark: 0.45, tremolo: 0 }), filter(woodKnock(118, 0.3, seed + 1, seconds), ["lp", 700]), -17);
  const both = under(tines, upright([[note]], 0.35, seconds, seed + 2, { felt: 0.95, detune: 2.5, knock: 1, halo: 1 }), -6);
  return wow(room(filter(warm(both, 0.5), ["hp", 70], ["bell", 240, 0.8, 2.5], ["bell", 1300, 0.9, -2], ["lp", 2600, 0.6]), -11, CLUB), 4, 0.8, seed);
};
const kit = (): Kit => ({
  [I_KICK]: { name: "felt kick", drum: true, takes: 2, params: { gain: 1.44, release: 0.05 }, make: ({ seed }) => finish(warm(room(bassDrum(0.7, seed, { hz: 49, fall: [21, 0.06], shell: 0.8, length: 0.4, beater: 0.7, ring: 1.2, seconds: 0.7 }), -18, CLUB), 0.3)) },
  [I_CLAP]: { name: "hands", drum: true, width: 1, takes: 3, params: { gain: 1.48, release: 0.1 }, make: ({ seed }) => finish(room(hands(0.6, seed, { hands: 6, dark: 0.7, seconds: 0.6 }), -7, CLUB)) },
  [I_HAT]: { name: "hat", drum: true, takes: 2, layers: [{ from: 0.6, vel: 0.65 }, { from: 0, vel: 0.3 }], params: { gain: 1.08, release: 0.04 }, make: ({ vel, seed }) => finish(room(hat(vel, seed, { open: 0, dark: 0.55, seconds: 0.2 }), -14, CLUB)) },
  [I_SHAKER]: { name: "gourd", drum: true, takes: 5, params: { gain: 0.79, release: 0.04 }, make: ({ seed }) => finish(room(gourd(0.55, seed, { hz: 4000, sweep: 0.25, dark: 0.55, seconds: 0.28 }), -14, CLUB)) },
  [I_THUMP]: { name: "floor drum", share: 3, params: { gain: 0.93, release: 0.1 }, make: ({ seed }) => finish(room(tom(112, 0.6, seed, { length: 0.45, felt: 0.8, seconds: 0.7 }), -12, CLUB)) },
  [I_KNOCK]: { name: "wood knock", drum: true, takes: 2, params: { gain: 1.94, release: 0.1 }, make: ({ seed }) => finish(room(woodKnock(430, 0.5, seed, 0.4), -9, CLUB)) },
  [I_ROLL]: { name: "brushes", drum: true, takes: 2, params: { gain: 1.04, release: 0.06 }, make: ({ seed }) => finish(room(snare(0.4, seed, { hz: 205, wires: 0.9, ring: 0.3, length: 0.09, brush: 0.9, dark: 0.7, seconds: 0.35 }), -11, CLUB)) },
  [I_ECHO_HIT]: { name: "brushed snare", drum: true, params: { gain: 1.18, release: 0.2 }, make: ({ seed }) => finish(room(snare(0.65, seed, { hz: 178, wires: 1, ring: 0.5, length: 0.2, brush: 0.5, dark: 0.7, seconds: 0.8 }), -7, BACK)) },
  // The bow keeps the bass audible after the pluck has died, where the sine is only felt.
  [I_BASS_TOP]: { name: "double bass", share: 2, half: true, params: { gain: 0.81, release: 0.12 }, make: ({ notes: [n], seed }) => { const seconds = n >= 33 ? 7.9 : 5.6; return finish(room(under(plucked([[n]], 0.55, seconds, seed, { kind: "bass" }), bowed([[n]], 0.3, seconds, seed, { players: 1, body: 4, low: 55, dark: 0.95, vibrato: 0.2, noise: 0.7, attack: 0.6, release: 0.8, swell: 2 }), -9), -15, CLUB), -3, 0.5); } },
  [I_PAD]: { name: "low strings", width: 1.3, half: true, params: { gain: 0.85, release: 0.22 }, make: ({ notes, seed }) => {
    const seconds = notes[0] === Cs3 ? 11 : notes[0] === Fs3 ? 32 * STEP + 0.2 : 64 * STEP + 0.2; // the last chord; B6sus and G#m7; the 4-bar chords
    return finish(room(filter(bowed(notes.map((n, i) => [n, 0, i === 0 ? -3 : i === 3 ? -2 : 0]), 0.3, seconds, seed, { players: 3, low: 130, dark: 0.95, vibrato: 0.6, noise: 0.8, attack: 0.3, release: notes[0] === Cs3 ? 6.5 : 0.5, swell: 3 }), ["lp", 900, 0.6]), -8, BACK), -3, 0.1);
  } },
  [I_PAD_LATE]: { name: "late string", share: 3, half: true, params: { gain: 0.78, release: 0.3 }, make: ({ notes: [n], seed }) => finish(room(bowed([[n]], 0.25, 44 * STEP, seed, { players: 3, dark: 0.95, vibrato: 0.9, noise: 0.8, attack: 0.5, release: 0.6, swell: 3 }), -5, BACK), -3, 0.2) },
  // The palm rests on the strings near the bridge. Soft notes are played nearer to the neck.
  [I_RIFF]: { name: "palmed guitar", share: 2, width: 1, takes: 2, layers: [{ from: 0.68, vel: 0.7 }, { from: 0, vel: 0.4 }], params: { gain: 1.19, release: 0.12 }, make: ({ notes: [n], vel, seed }) => finish(warm(room(filter(plucked([[n]], vel, 0.95, seed, { kind: "steel", mute: 0.25, place: vel > 0.5 ? 0.14 : 0.22, finger: 1.6 }), ["lp", 5000]), -13, CLUB), 0.2), -3, 0.2) },
  [I_STRING]: { name: "nylon", share: 2, width: 1.3, params: { gain: 0.97, release: 0.4 }, make: ({ notes: [n], seed }) => finish(room(plucked([[n]], 0.45, 2.6, seed, { kind: "nylon", place: 0.26, finger: 0.8 }), -10, CLUB), -3, 0.8) },
  [I_PIANO]: { name: "electric piano", share: 2, width: 1.3, half: true, params: { gain: 1.28, release: 0.25 }, make: ({ notes: [n], seed }) => finish(oldElectric(n, 0.55, n < 60 ? 8.4 : 6, seed), -3, 1.2) },
  [I_BELL]: { name: "far bell", share: 4, width: 1.3, params: { gain: 0.57, release: 0.5 }, make: ({ notes: [n], seed }) => finish(room(bell([[n]], 0.35, 2.4, seed, { hard: 0.12, decay: 1.4 }), -3, BACK), -3, 1) },
  [I_HELD]: { name: "clarinet", width: 1.2, half: true, params: { gain: 0.49, release: 0.4 }, make: ({ notes: [n], seed }) => {
    const [, , , steps, to, after] = HELD_LINE.find((x) => x[2] === n)!, seconds = steps * STEP + 0.3;
    return finish(room(filter(wind(n, 0.3, seconds, seed, { reed: 0.65, air: 0.9, swell: 4, vibrato: 0.6, attack: 0.3, release: 0.9, slideTo: to ? to - n : 0, slideAt: to ? (after! * STEP) / seconds : 0.6 }), ["lp", 2400, 0.6]), -5, BACK), -3, 0.2);
  } },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "last-platform", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Last Platform";
  s.bpm = 130;
  s.ticksPerRow = TICKS;
  s.seed = 144;
  s.globals = newGlobals({
    masterGain: 1.72, masterDrive: 0.04, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.3, limiterReleaseMs: 25, duckSource: 64,
    // Three steps. Each repeat crosses to the other side, darker than the last.
    delayDivision: 2, delayFeedback: 0.7, delayCrossfeed: 1, delayWow: 0.2, delayFlutter: 0.08, delayDrive: 0.1, delayHp: 250, delayLp: 1800, delayToReverb: 0.25, delayReturn: 0.8, delayDuckAmount: 0,
    reverbReturn: 1, reverbModel: 1, reverbDecaySeconds: 3.4, reverbDampingHz: 3300, reverbDuckAmount: 0,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_BASS, INST_TYPE.sub, "bass", BASS_SOUND);
  s.instruments[I_BASS_LOW - 1] = newInstrument(INST_TYPE.sub, "bass, 10 cents down", { ...BASS_SOUND, tune: -0.1 });
  ins(I_BED, INST_TYPE.atmos, "noise bed", { gain: 0.9, crackle: 0, hiss: 0, rain: 1, noiseModel: 1, noiseColor: -0.2, noiseHpHz: 300, noiseLpHz: 3500, noiseMotionHz: 0.3, noiseMotionOctaves: 0.6, width: 1, attack: 0.4, sustain: 1, release: 0.4 });

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  // The electric piano's own tremolo, slow and shallow, the same for all its notes.
  const rhodes = { lfoTarget: 3, lfoDepth: 0.45, lfoRate: 3.3, reverbSend: 0.3 };
  const nylon = { hpHz: 110, delaySend: 0.18, reverbSend: 0.25 }, guitar = { hpHz: 110, delaySend: 0.16, reverbSend: 0.22 };
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("clap", CLAP, I_CLAP, { hpHz: 250, reverbSend: 0.2 }), c("hats", HAT, I_HAT, { pan: 0.12, reverbSend: 0.06 }), c("shaker", SHAKER, I_SHAKER, { pan: -0.2, reverbSend: 0.04 }),
    c("floor drum", THUMP, I_THUMP, { reverbSend: 0.08 }), c("knocks and brushes", KNOCK, I_KNOCK, { pan: 0.15, reverbSend: 0.12 }), c("echo hit", ECHO_HIT, I_ECHO_HIT, { reverbSend: 0.3 }),
    c("bass", BASS, I_BASS), c("double bass", BASS_TOP, I_BASS_TOP, { hpHz: 60 }),
    c("low strings", PAD, I_PAD, { hpHz: 110, reverbSend: 0.2 }), c("strings, late note", PAD_LATE, I_PAD_LATE, { hpHz: 150, reverbSend: 0.3 }),
    c("guitar low", RIFF, I_RIFF, { ...guitar, pan: -0.3 }), c("nylon A", STRING_A, I_STRING, { ...nylon, pan: -0.35 }), c("nylon B", STRING_B, I_STRING, { ...nylon, pan: 0.35 }),
    c("piano low", PIANO_LOW, I_PIANO, rhodes), c("piano middle", PIANO_MID, I_PIANO, rhodes), c("piano top", PIANO_TOP, I_PIANO, { ...rhodes, delaySend: 0.1 }),
    c("bells", BELLS, I_BELL, { hpHz: 200, delaySend: 0.36, reverbSend: 0.55 }),
    c("clarinet", HELD, I_HELD, { hpHz: 200, pan: -0.12, reverbSend: 0.45, delaySend: 0.1 }), c("noise bed", BED, I_BED, { hpHz: 250, lfoTarget: 4, lfoShape: 2, lfoRate: 5, lfoDepth: 0.35 }),
    c("guitar middle", RIFF_2, I_RIFF, guitar), c("guitar high", RIFF_3, I_RIFF, { ...guitar, pan: 0.3 }),
    c("piano low 2", PIANO_LOW_2, I_PIANO, rhodes), c("piano middle 2", PIANO_MID_2, I_PIANO, rhodes), c("piano middle 3", PIANO_MID_3, I_PIANO, rhodes),
  ], CHANNEL_COUNT);

  const patterns: Pattern[] = [], seen = new Map<string, number>();
  s.order = [];
  for (let first = 1; first <= BARS; first += 4) {
    const p = newPattern(`${sectionName(first)}, ${harmony(first)[0].name}${of(first, 16) === 13 ? " G#m7" : ""}`, CHANNEL_COUNT);
    for (let i = 0; i < 4; i++) for (const part of PARTS) part(p, first + i, i * 16);
    const key = JSON.stringify(p.cells);
    if (!seen.has(key)) { seen.set(key, patterns.length); patterns.push(p); }
    s.order.push(seen.get(key)!);
  }
  // Two versions of one section and chord get a number.
  for (const [i, p] of patterns.entries()) { const before = patterns.slice(0, i).filter((q) => q.name.replace(/ \(\d\)$/, "") === p.name).length; if (before) p.name += ` (${before + 1})`; }
  s.patterns = patterns;
  SHAPES.forEach((shape, i) => { s.chords[i] = shape; });
  const lane = barLanes(BARS), always = () => true;
  s.songLanes = [
    ...LEVELS.map(([ch, level]) => lane(channelId(ch, CH.volume), chSpec("volume"), (b) => VOL[ch] * db(level(b)), (b) => !JUMPS.includes(b))),
    ...RIFFS.map((ch) => lane(channelId(ch, CH.cutoff), chSpec("cutoff"), riffCutoff, always)),
    ...RIFFS.map((ch) => lane(channelId(ch, CH.delaySend), chSpec("delaySend"), riffEcho, always)),
    lane(channelId(CLAP, CH.cutoff), chSpec("cutoff"), (b) => (drums(b) ? 12000 : 1700), () => false), // without the drums, the clap is in the next room
    lane(channelId(BED, CH.cutoff), chSpec("cutoff"), bedCutoff, (b) => !JUMPS.includes(b)),
  ];
  return s;
}
