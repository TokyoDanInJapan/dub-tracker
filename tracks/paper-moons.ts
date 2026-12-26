// "Paper Moons": 130 BPM, B flat minor, 240 bars. An original song, with no recorded audio in it.
//
// The idea: chords that turn inside out. A wide chord is struck with a breath, and its five notes leave one by one, another one first each time.
// A harp with paper between its strings plucks most of them as they go. The one that is left is held on into the next chord. In the "gather" cycles it is the
// other way round: the notes arrive one by one, and all but one are blown out together.
//
// Everything runs in 16-bar cycles: Bbm9 (5 bars), Ebm11 (4.5), Gbmaj9 (3.5), Abadd9 over C (3). In bars 129-208 the last
// chord is Cbmaj9, which sinks a semitone into Bbm9. Bars and steps count from 1. SECTIONS is the bar map.
// The parts:
// - Pad, five channels: a noisy strike that falls into long tones that overlap. Every note has its own channel, length, swell and exit.
// - Breath (modelled): it breathes in before a chord and out after it.
// - Paper harp (modelled): it marks the notes that leave. The order turns at every use, so it has no fixed tune.
// - Bass, a sine under a modelled bowed double bass: a 16-bar line with glides, which follows chords of unequal length.
// - Bass swell (modelled): a backwards note that brings the next chord's root into the chord.
// - Low line (modelled): one tune for two instruments: a reed in the first half, bowed strings in the second, always off the beat.
// - Whoosh (modelled): paper, played backwards into beat 3.
// - Kick: a sine that falls and holds. Paper loop, wood, brush, hats, floor drum (modelled): worn loops of 2, 3 and 4 bars, so they drift past each other.
// - moon(): one curve for the light in the pad, breath, harp and bow. It climbs twice, over bars 33-96 and 129-192, and the pad level climbs with it.
import { CH, INST_TYPE } from "../web/src/contract.gen.ts";
import { channelId } from "../web/src/model/params.ts";
import type { SongLane } from "../web/src/model/songLanes.ts";
import { toNorm } from "../web/src/model/music.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Cell, type Pattern, type Song } from "../web/src/model/song.ts";
import { add, audio, Biquad, filter, finish, peakOf, Rng, room, scale, SR, warm, wow, type Audio } from "../tools/instruments/dsp.ts";
import { planKit, type Kit } from "../tools/instruments/kit.ts";
import { bowed, hat, plucked, snare, tom, wind, woodKnock } from "../tools/instruments/models.ts";
import { HASHES } from "./samples/paper-moons.ts";
import { barLanes, chSpec, db, dbv, fx, inRange, put } from "../web/src/model/songKit.ts";

const BPM = 130, BARS = 240, TICKS = 12, NOTE_OFF = 254, STEP = 60 / BPM / 4;
const CHANNEL_COUNT = 20, INSTRUMENT_SLOTS = 24;
const [KICK, BRUSH, HAT, OPEN, PAPER, WOOD, WHOOSH, FLOOR, SUB, BOW, BREATH, PAD, , , , , HARP, HARP_2, LINE, BED] = Array.from({ length: CHANNEL_COUNT }, (_, i) => i); // PAD is the first of five
const [I_KICK, I_BRUSH, I_HAT, I_OPEN, I_PAPER, I_WOOD, I_WHOOSH, I_FLOOR, I_IN, I_OUT, I_HARP, I_REED, I_STRINGS, I_BED, I_SWELL, I_PAD] = Array.from({ length: 16 }, (_, i) => i + 1); // I_PAD to I_PAD + 2
const I_SUB = 19, I_BOW = 22; // one of each per bass shape

// ------------------------------------------------------------------ the song plan

type Way = "leave" | "gather" | "end";
interface Section { name: string; from: number; to: number; parts: string }
const SECTIONS: Section[] = [
  { name: "one light", from: 1, to: 8, parts: "" },
  { name: "paper", from: 9, to: 16, parts: "paper" },
  { name: "beat", from: 17, to: 24, parts: "kick, paper" },
  { name: "beat", from: 25, to: 32, parts: "kick, paper, harp" },
  { name: "bass", from: 33, to: 48, parts: "kick, paper, harp, bass, wood" },
  { name: "whoosh", from: 49, to: 56, parts: "kick, paper, harp, bass, wood, whoosh" },
  { name: "whoosh", from: 57, to: 64, parts: "kick, paper, harp, bass, wood, whoosh, hat" },
  { name: "brush", from: 65, to: 80, parts: "kick, paper, harp, bass, wood, whoosh, hat, brush, floor" },
  { name: "reed", from: 81, to: 96, parts: "kick, paper, harp, bass, whoosh, hat, open, brush, floor, line" },
  { name: "thin", from: 97, to: 104, parts: "kick, paper, harp, bass, whoosh, wood" },
  { name: "no beat", from: 105, to: 112, parts: "harp, bass, wood" },
  { name: "break", from: 113, to: 120, parts: "harp, bass" },
  { name: "break", from: 121, to: 128, parts: "harp, paper" },
  { name: "return", from: 129, to: 136, parts: "kick, paper, harp, bass, wood, whoosh, hat" },
  { name: "return", from: 137, to: 144, parts: "kick, paper, harp, bass, wood, whoosh, hat, brush" },
  { name: "floor", from: 145, to: 152, parts: "kick, paper, harp, bass, wood, whoosh, hat, brush, floor" },
  { name: "open", from: 153, to: 160, parts: "kick, paper, harp, bass, wood, whoosh, hat, brush, open, floor" },
  { name: "strings", from: 161, to: 176, parts: "kick, paper, harp, bass, whoosh, hat, open, floor, line" },
  { name: "full", from: 177, to: 192, parts: "kick, paper, harp, bass, wood, whoosh, hat, open, brush, floor" },
  { name: "waning", from: 193, to: 200, parts: "kick, paper, harp, bass, wood, whoosh, hat, brush" },
  { name: "waning", from: 201, to: 208, parts: "kick, paper, harp, bass, wood, whoosh" },
  { name: "thin out", from: 209, to: 216, parts: "kick, paper, harp, bass" },
  { name: "thin out", from: 217, to: 224, parts: "kick, paper, harp" },
  { name: "last light", from: 225, to: 240, parts: "harp" },
];
/** One per 16 bars: the voicing, which leaving order, and whether the notes leave or gather. The low line needs voicing B: it meets no semitone there. */
const CYCLES: [voicing: "A" | "B", order: 0 | 1, way: Way][] = [
  ["A", 0, "leave"], ["B", 0, "leave"], ["A", 1, "leave"], ["B", 1, "leave"], ["A", 0, "leave"], ["B", 0, "leave"], ["A", 1, "leave"], ["B", 0, "gather"],
  ["A", 0, "leave"], ["A", 0, "leave"], ["B", 1, "leave"], ["A", 0, "gather"], ["B", 0, "leave"], ["A", 0, "leave"], ["A", 0, "end"],
];
/** Where the last chord is Cbmaj9 in place of Abadd9 over C. */
const darkLast = (b: number) => inRange(b, 129, 208);
/** How open the pad, the breath and the harp are, in Hz: [bar, Hz], with straight lines (in octaves) between. */
const MOON: [number, number][] = [[1, 800], [33, 850], [65, 1600], [96, 4000], [104, 1500], [113, 1300], [128, 3800], [129, 1200], [161, 2300], [185, 5200], [193, 3200], [224, 1200], [240, 800]];
const moon = (b: number) => {
  const i = Math.max(0, MOON.findLastIndex(([bar]) => bar <= b)), [a, x] = MOON[i], [c, y] = MOON[i + 1] ?? [a + 1, x];
  return x * (y / x) ** Math.min(1, (b - a) / (c - a));
};

const sectionAt = (b: number) => SECTIONS.find((x) => inRange(b, x.from, x.to));
const has = (b: number, part: string) => sectionAt(b)?.parts.split(", ").includes(part) ?? false;
const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
/** The bar in the 16-bar cycle, 1 to 16. */
const cyc = (b: number) => ((b - 1) % 16) + 1;

const patterns: Pattern[] = [];
/** Write a cell at a row of the song, from 0. */
const writeRow = (row: number, ch: number, cell: Partial<Cell>) => { if (row >= 0 && row < BARS * 16) put(patterns[Math.floor(row / 64)], row % 64, ch, cell); };
/** Write a cell at a bar and step of the song. */
const write = (b: number, step: number, ch: number, cell: Partial<Cell>) => writeRow((b - 1) * 16 + step - 1, ch, cell);

// ------------------------------------------------------------------ drums

/** Beats that the kick leaves out, per bar. */
const KICK_OUT: Record<number, number[]> = { 32: [4], 48: [3], 64: [3, 4], 79: [1, 2, 3, 4], 80: [1, 2, 3, 4], 96: [2, 4], 104: [4], 144: [4], 160: [2, 3], 175: [3, 4], 176: [1, 2, 3, 4], 192: [4], 208: [4], 224: [3, 4] };
const kick = (b: number) => {
  if (has(b, "kick")) for (const beat of [1, 2, 3, 4]) if (!KICK_OUT[b]?.includes(beat)) write(b, beat * 4 - 3, KICK, { note: 31, inst: I_KICK, vol: 64 });
};
/** Each loop: per bar, [step, dB, 96ths of a step late]. They have 2, 3 and 4 bars, so they line up only every 12 bars. */
type Hits = [number, number, number][];
const PAPER_LOOP: Hits[] = [
  [[2, -7, 6], [3, -1, 0], [6, -10, 10], [8, -4, -6], [11, 0, 4], [12, -9, 0], [15, -5, 12]],
  [[2, -4, 0], [5, -11, 8], [7, -2, 5], [10, -8, 0], [11, -3, -4], [14, 0, 8], [16, -9, 0]],
];
const WOOD_LOOP: Hits[] = [[[4, -1, 0], [7, -7, 10]], [[10, 0, 6], [12, -9, 0], [15, -3, 14]], [[6, -5, 8]]];
const FLOOR_LOOP: Hits[] = [[[12, -3, 0]], [], [[7, -6, 8], [12, 0, 0]], [[16, -5, -10]]];
const HAT_LOOP: Hits[] = [[[3, -1, 0], [7, -4, 6], [10, -11, 0], [11, 0, 4], [15, -3, 0]], [[3, -3, 5], [7, 0, 0], [11, -2, 0], [14, -10, 6], [15, -1, 4]]];
const loop = (hits: Hits[], b: number, ch: number, inst: number, extra: Partial<Cell> = {}) => {
  for (const [s, v, micro] of hits[(b - 1) % hits.length]) write(b, s, ch, { note: 60, inst, vol: dbv(v), micro, ...extra });
};
const drums = (b: number) => {
  if (has(b, "paper")) loop(PAPER_LOOP, b, PAPER, I_PAPER);
  if (has(b, "wood")) loop(WOOD_LOOP, b, WOOD, I_WOOD);
  if (has(b, "floor")) loop(FLOOR_LOOP, b, FLOOR, I_FLOOR);
  if (has(b, "hat")) loop(HAT_LOOP, b, HAT, I_HAT);
  if (has(b, "open")) for (const s of b % 2 ? [7] : [3, 15]) write(b, s, OPEN, { note: 60, inst: I_OPEN, vol: dbv(s === 3 ? -4 : 0), ...gate(2.4) });
  if (has(b, "brush")) for (const [s, v] of b % 4 === 0 ? [[5, 0], [12, -9], [13, -1]] : b % 4 === 2 ? [[5, -1], [13, 0], [16, -11]] : [[5, 0], [13, -1]]) write(b, s, BRUSH, { note: 60, inst: I_BRUSH, vol: dbv(v), micro: 4 });
  // The sample is two steps long and ends on the beat.
  if (has(b, "whoosh") && b !== 79) for (const [s, v] of b % 2 ? [[7, 0]] : [[7, -3], [15, -1]]) if (!KICK_OUT[b]?.includes(s === 7 ? 3 : 1)) write(b, s, WHOOSH, { note: 60, inst: I_WHOOSH, vol: dbv(v), ...gate(2) });
};

// ------------------------------------------------------------------ bass

/** How a note starts, as an exponential pitch glide: from this many semitones away, with this time constant in seconds. */
const SHAPES = { flat: [0, 0.05], rise: [-5, 0.06], fall: [7, 0.075] } as const;
type Shape = keyof typeof SHAPES;
const SHAPE_NAMES = Object.keys(SHAPES) as Shape[];
/** [cycle bar, step, note, length in steps, shape, dB]. The roots are Bb1, Eb2, Gb1 and C2. */
type Bass = [number, number, number, number, Shape, number];
const BASS_LINE: Bass[] = [
  [1, 4, 34, 4.6, "flat", 0], [1, 11, 34, 2, "flat", -4], [1, 14, 41, 2.6, "rise", -2], [2, 3, 34, 6, "fall", 0], [2, 14, 34, 1.4, "flat", -5],
  [3, 4, 34, 3.2, "flat", -1], [3, 10, 37, 2.6, "rise", -2], [3, 14, 34, 2.2, "flat", -3], [4, 6, 34, 7, "fall", 0], [5, 3, 34, 3.4, "flat", -1],
  [6, 4, 39, 5, "flat", 0], [6, 12, 34, 2.6, "fall", -2], [6, 15, 39, 2.6, "rise", -3], [7, 3, 39, 6, "flat", 0], [7, 14, 34, 1.8, "flat", -3],
  [8, 6, 39, 4.6, "rise", -1], [8, 12, 34, 3.4, "fall", -1], [9, 3, 39, 3.4, "flat", 0], [9, 10, 39, 1.6, "flat", -5], [10, 3, 39, 3, "flat", -1],
  [10, 12, 30, 4.4, "fall", 0], [11, 4, 30, 5, "flat", 0], [11, 12, 30, 2, "flat", -4], [11, 15, 37, 2.8, "rise", -2], [12, 6, 30, 5.5, "fall", 0], [12, 14, 34, 2, "rise", -3], [13, 3, 30, 4.2, "flat", -1],
  [14, 4, 36, 5, "flat", 0], [14, 12, 36, 2, "flat", -4], [14, 15, 39, 2.8, "rise", -2], [15, 6, 36, 4, "fall", 0], [15, 11, 32, 3.6, "flat", -1], [16, 3, 36, 3.4, "flat", -1],
];
/** These bars have a second version, with fewer notes, further apart. Eb falls an octave, below the staff, once. */
const SECOND_LINE: Bass[] = [
  [3, 3, 41, 2.4, "fall", -2], [3, 7, 34, 6.5, "fall", 0], [7, 6, 39, 3.6, "rise", -1], [7, 11, 27, 5.5, "fall", 0],
  [11, 3, 30, 3, "flat", -1], [11, 7, 37, 2.4, "rise", -2], [11, 11, 30, 4.5, "fall", 0], [15, 3, 36, 2.6, "flat", -1], [15, 7, 32, 7, "fall", 0],
];
const secondLine = (b: number) => b >= 129 || inRange(b, 49, 64) || inRange(b, 81, 96);
/** Bars where the bass rests, so that the last chord before a change is heard to empty. */
const bassRests = (b: number) => inRange(b, 79, 80) || inRange(b, 175, 176);
const bassLine = (b: number): Bass[] => {
  if (!has(b, "bass") || bassRests(b)) return [];
  const list = (secondLine(b) && [3, 7, 11, 15].includes(cyc(b)) ? SECOND_LINE : BASS_LINE).filter(([bar]) => bar === cyc(b));
  // Under Cbmaj9 the root is Cb2, and the low note is Gb1.
  return list.map(([bar, s, note, ...rest]) => [bar, s, darkLast(b) && bar >= 14 ? ({ 36: 35, 32: 30 }[note] ?? note) : note, ...rest]);
};
/** Backwards notes of 8 steps: [cycle bar that they lead out of, root of the next chord]. */
const SWELLS = [[5, 39], [13, 36], [16, 34]];
/** Where each bowed note starts and how far its tone opens, in Hz. No two neighbours are alike. */
const bows: { row: number; open: number }[] = [];
const BOW_OPEN = [1900, 1000, 1500, 700, 2400, 1200, 850];
const bass = (b: number) => {
  for (const [, s, note, len, shape, v] of bassLine(b)) {
    const k = SHAPE_NAMES.indexOf(shape);
    if (has(b, "kick") || s < 9) write(b, s, SUB, { note, inst: I_SUB + k, vol: dbv(v), ...gate(len) }); // without the kick the sine only marks the first half of the bar
    write(b, s, BOW, { note, inst: I_BOW + k, vol: dbv(v), ...gate(len + 0.4) });
    bows.push({ row: (b - 1) * 16 + s - 1, open: BOW_OPEN[bows.length % BOW_OPEN.length] });
  }
  if (has(b, "bass") || has(b + 1, "bass") || b === 128) for (const [bar, note] of SWELLS) if (bar === cyc(b)) { write(b, 9, BOW, { note: note === 36 && darkLast(b) ? 35 : note, inst: I_SWELL, vol: 64, ...gate(8) }); bows.push({ row: (b - 1) * 16 + 8, open: 0 }); }
};

// ------------------------------------------------------------------ the chords

/** Lengths in rows, and when the first four notes leave, counted from the chord. */
const LENGTHS = [80, 72, 56, 48];
const EXITS = [[[27, 42, 55, 65], [23, 33, 50, 59], [19, 30, 37, 45], [14, 22, 29, 37]], [[21, 35, 58, 67], [29, 38, 47, 61], [15, 26, 41, 46], [11, 25, 30, 39]]];
/** Five notes per chord. `order` is the two orders in which four of them leave. The fifth, `stays`, is also in the next chord, at the same pitch.
 *  The notes that leave are mostly Ab3 or higher: lower ones cannot be heard to go under the bass. */
interface Chord { name: string; notes: number[]; order: number[][]; stays: number }
/** Four chords, then the Cbmaj9 that stands in for the last. */
const VOICINGS: Record<"A" | "B", Chord[]> = {
  A: [
    { name: "Bbm9", notes: [58, 61, 68, 72, 77], order: [[72, 58, 77, 68], [77, 68, 58, 72]], stays: 61 },
    { name: "Ebm11", notes: [58, 61, 66, 68, 75], order: [[75, 58, 68, 61], [58, 75, 61, 68]], stays: 66 },
    { name: "Gbmaj9", notes: [56, 61, 66, 70, 77], order: [[66, 77, 61, 70], [77, 61, 70, 66]], stays: 56 },
    { name: "Abadd9/C", notes: [56, 63, 70, 72, 75], order: [[70, 56, 75, 63], [75, 63, 56, 70]], stays: 72 },
    { name: "Cbmaj9", notes: [56, 61, 66, 68, 75], order: [[66, 56, 75, 61], [61, 75, 66, 56]], stays: 68 },
  ],
  B: [
    { name: "Bbm9", notes: [49, 60, 65, 68, 72], order: [[65, 72, 60, 68], [72, 60, 68, 65]], stays: 49 },
    { name: "Ebm9", notes: [49, 58, 63, 65, 70], order: [[65, 49, 70, 63], [70, 63, 49, 65]], stays: 58 },
    { name: "Gbmaj9", notes: [58, 61, 65, 68, 73], order: [[73, 58, 65, 61], [61, 73, 58, 65]], stays: 68 },
    { name: "Abadd9/C", notes: [60, 63, 68, 70, 75], order: [[63, 75, 60, 70], [75, 60, 70, 63]], stays: 68 },
    { name: "Cbmaj9", notes: [58, 63, 66, 68, 73], order: [[73, 63, 58, 66], [58, 66, 73, 63]], stays: 68 },
  ],
};
/** The last three chords. The last one empties to a single Bb. */
const ENDING: Chord[] = [VOICINGS.A[0], { ...VOICINGS.A[1], order: [[75, 58, 66, 61]], stays: 68 }, { name: "Bbm9", notes: VOICINGS.A[0].notes, order: [[77, 61, 72, 68]], stays: 58 }];
const ENDING_LENGTHS = [80, 72, 104], ENDING_EXITS = [EXITS[0][0], EXITS[0][1], [18, 37, 55, 78]];
/** One pad note, from its first row to the row where it is let go. */
interface Tone { ch: number; note: number; from: number; to: number }
const tones: Tone[] = [];
let harpTurn = 0;
/** How often each voicing has been used: the leaving order turns by one each time. */
const uses = { A: 0, B: 0 };
/** The two harp channels take turns, so that a string rings on under the next. */
const pluck = (row: number, note: number, v: number) => {
  const b = Math.floor(row / 16) + 1; if (!has(b, "harp")) return;
  writeRow(row, harpTurn++ % 2 ? HARP_2 : HARP, { note, inst: I_HARP, vol: dbv(v), ...gate(8) });
};
const chords = () => {
  let row = 0, held: Tone | undefined;
  uses.A = uses.B = 0;
  CYCLES.forEach(([voicing, order, way]) => {
    const use = uses[voicing]++, all = VOICINGS[voicing], final = darkLast(Math.floor(row / 16) + 1) ? all[4] : all[3];
    const list = way === "end" ? ENDING : [all[0], all[1], all[2], final], lengths = way === "end" ? ENDING_LENGTHS : LENGTHS;
    list.forEach((chord, i) => {
      const last = way === "end" && i === 2, start = row, end = row + lengths[i], turn = way === "end" ? 0 : (use + i) % 4, first = chord.order[order], leaving = [...first.slice(turn), ...first.slice(0, turn)];
      const exits = way === "end" ? ENDING_EXITS[i] : EXITS[(order + (use >> 1) + i) % 2][i].map((x, k) => x + [0, 2, -1, 1][(use + k) % 4]);
      /** One note in four goes without the harp, another one each time. */
      const silent = (use * 3 + i * 2 + 1) % 4;
      const free = [2, 0, 4, 1, 3].map((k) => PAD + k).filter((ch) => ch !== held?.ch);
      const mine = new Map<number, Tone>();
      if (held) mine.set(held.note, held);
      for (const note of chord.notes) if (!mine.has(note)) { const t = { ch: free.shift()!, note, from: start, to: end }; mine.set(note, t); tones.push(t); }
      leaving.forEach((note, k) => {
        const t = mine.get(note)!;
        if (way === "gather") {
          // Turned round: the last to leave is the first to come. All go together, just before the next chord.
          if (t !== held) t.from = start + lengths[i] - exits[3 - k] - (k === 0 ? 4 : 0);
          t.to = end - 5; if (k !== silent) pluck(t.from, note, k % 2 ? -3 : 0);
        } else { t.to = start + exits[k]; if (k !== silent) pluck(t.to, note, [-2, 0, -4, -1][(k + use) % 4]); }
      });
      const next = mine.get(chord.stays)!;
      if (way === "gather" && next !== held) next.from = start; // the note that will stay is there from the start
      if (way === "leave" && (use + i) % 3 === 0) pluck(end - [3, 6, 2, 5][(use + i) % 4], chord.stays, -7); // now and then the harp calls the next chord
      // The breath: in for 6 rows, out for 14.
      if (start) writeRow(start - 6, BREATH, { note: 60, inst: I_IN, vol: dbv(way === "gather" ? 0 : -4), ...gate(6) });
      writeRow(start, BREATH, { note: 60, inst: I_OUT, vol: dbv(way === "gather" ? -6 : [0, -2, -1, -3][i]), ...gate(20) });
      next.to = last ? BARS * 16 - 20 : 0; held = next; row = end;
    });
  });
  for (const t of tones) { writeRow(t.from, t.ch, { note: t.note, inst: I_PAD + (t.note < 57 ? 0 : t.note < 67 ? 1 : 2), vol: dbv(t.note < 57 ? -1 : t.note >= 72 ? -3 : 0) }); writeRow(t.to, t.ch, { note: NOTE_OFF }); }
};

// ------------------------------------------------------------------ the low line

/** [cycle bar, step, note, length in steps]. Every note starts off the beat. */
const TUNE = [[1, 7, 53, 21], [3, 4, 60, 17], [4, 11, 56, 15], [6, 6, 61, 19], [7, 14, 56, 14], [8, 15, 54, 17], [10, 12, 58, 20], [12, 7, 61, 14], [14, 7, 51, 18], [15, 12, 60, 14]];
const line = (b: number) => {
  if (has(b, "line")) for (const [bar, s, note, len] of TUNE) if (bar === cyc(b)) write(b, s, LINE, { note: note === 60 && bar > 13 && darkLast(b) ? 58 : note, inst: b < 129 ? I_REED : I_STRINGS, vol: dbv(note === 60 ? -2 : 0), ...gate(len) });
};
/** A quiet, dark bed of moving air. */
const bed = (b: number) => { if ([1, 65, 129, 193].includes(b)) write(b, 1, BED, { note: 60, inst: I_BED, vol: 64 }); if (b === 238) write(b, 1, BED, { note: NOTE_OFF }); };

// ------------------------------------------------------------------ levels

const VOL: Record<number, number> = {
  [KICK]: 0.86, [BRUSH]: 0.42, [HAT]: 0.31, [OPEN]: 0.21, [PAPER]: 0.37, [WOOD]: 0.76, [WHOOSH]: 0.3, [FLOOR]: 0.42, [SUB]: 0.82, [BOW]: 0.72, [BREATH]: 0.3, [PAD]: 0.6, [HARP]: 0.6, [HARP_2]: 0.6, [LINE]: 0.5, [BED]: 0.3,
};
/** dB on all five pad channels, per bar: louder where there is no kick, and quieter where the low line plays. */
const padLevel = (b: number) => (b <= 16 ? 1 : inRange(b, 33, 96) ? -2 + (4 * (b - 33)) / 63 : inRange(b, 105, 128) ? 3 : b >= 225 ? 1 : has(b, "line") && b < 129 ? 0.5 : inRange(b, 177, 192) ? 3 : inRange(b, 129, 176) ? -2.5 + (4 * (b - 129)) / 47 : 0);

// ------------------------------------------------------------------ the instruments, modelled (tools/instruments)

const DARK_ROOM = { t60: 1.4, size: 6, dark: 2200, seed: 21 }, SMALL_ROOM = { t60: 0.35, size: 3, dark: 3200, seed: 23 };
const backwards = (a: Audio): Audio => { a.l.reverse(); a.r.reverse(); return a; };
/** Play a sound with a gliding pitch, as a hand slides on a string: from `from` semitones away, closing exponentially. */
function glide(a: Audio, from: number, time: number): Audio {
  if (!from) return a;
  const one = (x: Float32Array) => { let t = 0; return x.map((_, i) => { const k = Math.floor(t), u = t - k, y = k + 1 < x.length ? x[k] * (1 - u) + x[k + 1] * u : 0; t += 2 ** ((from * Math.exp(-i / SR / time)) / 12); return y; }); };
  return { l: one(a.l), r: one(a.r) };
}
/** The bow lifts: a low-pass that closes inside each note, from `from` to `to` Hz. */
function close(a: Audio, from: number, to: number, time: number): Audio {
  for (const x of [a.l, a.r]) { const lp = new Biquad("lp", from); for (let i = 0; i < x.length; i++) { if (i % 64 === 0) lp.set("lp", to + (from - to) * Math.exp(-i / SR / time)); x[i] = lp.run(x[i]); } }
  return a;
}
/** A harp with a strip of paper woven through its strings. The paper rattles only while the string swings wide enough to hit it, once in each swing. */
function paperHarp(note: number, vel: number, seconds: number, seed: number, paper: number): Audio {
  const a = plucked([[note]], vel, seconds, seed, { kind: "harp", decay: 1.5, place: 0.3, finger: 0.8 }), p = peakOf(a) || 1, g = new Rng(seed + 1);
  const sides = [a.l, a.r].map((x) => ({ x, bp: new Biquad("bp", 1500 + 300 * g.next(), 0.7), lp: new Biquad("lp", 2900) }));
  let swing = 0;
  for (let i = 0; i < a.l.length; i++) {
    const m = (a.l[i] + a.r[i]) / 2 / p; swing = Math.max(Math.abs(m), swing * 0.9997);
    const touch = Math.max(0, m - 0.12 - 0.25 * swing), shared = g.gauss();
    for (const { x, bp, lp } of sides) x[i] += lp.run(bp.run((0.7 * shared + 0.7 * g.gauss()) * touch ** 0.7)) * paper * p;
  }
  return a;
}
/** Breath through a loose mouth: noise in two wide bands that move. Out: it starts at once and sinks. In: it grows and rises, and stops. */
function breath(way: "in" | "out", seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed), n = out.l.length;
  for (const x of [out.l, out.r]) {
    const low = new Biquad("bp", 500, 0.8), high = new Biquad("bp", 1300, 1.1), hp = new Biquad("hp", 180); let puff = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n, open = way === "in" ? u ** 1.4 : (1 - u) ** 1.6;
      if (i % 64 === 0) { low.set("bp", 260 + 420 * open, 0.8); high.set("bp", 700 + 1500 * open, 1.1); puff += (g.gauss() - puff) * 0.02; }
      const env = way === "in" ? u ** 2.2 * Math.min(1, (n - i) / (0.012 * SR)) : Math.min(1, i / (0.012 * SR)) * Math.exp(-u * 3.4) * (1 - u), w = g.gauss();
      x[i] = hp.run(low.run(w) + 0.6 * high.run(w)) * env * (1 + 1.2 * puff);
    }
  }
  return out;
}
/** Paper rubbed by a hand: a short stroke made of many small creases. */
function paper(vel: number, seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed), f = [980, 1900, 1350, 2500][(seed >>> 0) % 4] * g.range(0.92, 1.08), peak = g.range(0.008, 0.022), fall = g.range(0.022, 0.045);
  const sides = [out.l, out.r].map((x) => ({ x, a: new Biquad("bp", f * g.range(0.97, 1.03), 2.6), b: new Biquad("bp", f * 2.3, 3), lp: new Biquad("lp", 5200) })); let crease = 0;
  for (let i = 0; i < out.l.length; i++) {
    const t = i / SR, hand = t < peak ? (t / peak) ** 1.5 : Math.exp(-(t - peak) / fall);
    if (g.next() < 0.012) crease = g.range(0.3, 1) ** 2 * 2.2; crease *= 0.994;
    const w = g.gauss(); for (const { x, a, b, lp } of sides) { const n = (0.6 * w + 0.7 * g.gauss()) * hand * (0.25 + crease); x[i] = lp.run(a.run(n) + 0.45 * b.run(n)) * vel; }
  }
  return out;
}
const kit = (): Kit => ({
  [I_BRUSH]: { name: "brush", drum: true, takes: 3, params: { release: 0.08 }, make: ({ seed }) => finish(warm(room(snare(0.55, seed, { hz: 196, wires: 0.7, ring: 0.8, length: 0.13, brush: 0.35, dark: 0.95, seconds: 0.45 }), -11, SMALL_ROOM), 0.35)) },
  [I_HAT]: { name: "hat", drum: true, takes: 3, half: true, params: { release: 0.03 }, make: ({ seed }) => finish(room(hat(0.5, seed, { open: 0.03, dark: 0.75, seconds: 0.22 }), -13, SMALL_ROOM)) },
  [I_OPEN]: { name: "open hat", drum: true, takes: 2, params: { release: 0.05 }, make: ({ seed }) => finish(room(hat(0.55, seed, { open: 0.4, dark: 0.75, seconds: 0.5 }), -12, SMALL_ROOM)) },
  [I_PAPER]: { name: "paper", drum: true, takes: 4, width: 0.7, half: true, make: ({ seed }) => finish(room(paper(1, 0.24, seed), -14, SMALL_ROOM)) },
  [I_WOOD]: { name: "wood", drum: true, takes: 4, half: true, params: { release: 0.05 }, make: ({ seed, take }) => finish(warm(room(add(woodKnock([622, 554, 660, 587][take], 0.7, seed, 0.5), paper(0.5, 0.2, seed + 5), 0, 0.25), -7, SMALL_ROOM), 0.3)) },
  [I_WHOOSH]: { name: "whoosh", drum: true, takes: 2, half: true, params: { release: 0.006 }, make: ({ seed }) => finish(filter(add(breath("in", 2 * STEP, seed), backwards(paper(0.9, 2 * STEP, seed + 3)), 0, 0.5), ["lp", 1800]), -3, 0.004) },
  [I_FLOOR]: { name: "floor drum", drum: true, takes: 3, half: true, params: { release: 0.1 }, make: ({ seed }) => finish(warm(room(tom(104, 0.5, seed, { length: 0.4, felt: 0.85, seconds: 0.6 }), -11, SMALL_ROOM), 0.4)) },
  [I_IN]: { name: "breath in", drum: true, takes: 1, width: 1.6, half: true, params: { release: 0.02 }, make: ({ seed }) => finish(room(breath("in", 6 * STEP, seed), -8, DARK_ROOM), -3, 0.01) },
  [I_OUT]: { name: "breath out", drum: true, takes: 2, width: 1.6, half: true, params: { release: 0.4 }, make: ({ seed }) => finish(room(breath("out", 20 * STEP, seed), -6, DARK_ROOM), -3, 0.3) },
  [I_HARP]: { name: "paper harp", share: 4, width: 1.3, params: { release: 0.5 }, make: ({ notes, seed }) => finish(wow(warm(room(paperHarp(notes[0], 0.5, 2.6, seed, 1.2), -8, DARK_ROOM), 0.3), 5, 1.2, seed), -3, 0.6) },
  [I_REED]: { name: "low reed", share: 4, half: true, params: { release: 0.5 }, make: ({ notes, seed }) => finish(room(wow(wind(notes[0], 0.4, 3, seed, { reed: 0.6, air: 1.8, attack: 0.35, release: 0.9, vibrato: 1.1, swell: 8 }), 14, 3, seed), -4, DARK_ROOM), -3, 0.5) },
  [I_STRINGS]: { name: "low strings", share: 4, half: true, width: 1.4, params: { release: 0.6 }, make: ({ notes, seed }) => finish(room(bowed([[notes[0]]], 0.35, 2.8, seed, { players: 4, low: 95, dark: 0.85, noise: 1.3, attack: 0.4, release: 0.8, swell: 5 }), -6, DARK_ROOM), -3, 0.5) },
  [I_SWELL]: { name: "bass swell", share: 0, half: true, params: { release: 0.01 }, make: ({ notes, seed }) => {
    const a = backwards(plucked([[notes[0]]], 0.6, 8 * STEP, seed, { kind: "bass", decay: 1.6 })), b = bowed([[notes[0]]], 0.5, 8 * STEP, seed, { players: 2, body: 4, low: 55, dark: 0.8, attack: 0.8, release: 0.02, swell: 2 });
    return finish(warm(add(scale(a, 1 / peakOf(a)), b, 0, 0.7 / peakOf(b)), 0.3), -3, 0.012, 0.1);
  } },
  // Two double basses for the overtones. The sine under them glides in the same way.
  ...Object.fromEntries(SHAPE_NAMES.map((shape, i) => [I_BOW + i, { name: `bowed bass ${shape}`, share: 5, takes: shape === "flat" ? 2 : 1, half: true, params: { release: 0.12 }, make: ({ notes, seed }) =>
    finish(warm(room(close(glide(bowed([[notes[0]]], 0.6, 1.5, seed, { players: 2, body: 4, low: 55, dark: 0.7, vibrato: 0.4, noise: 1, attack: 0.03, release: 0.4, swell: 0, bite: 1.3 }), SHAPES[shape][0], SHAPES[shape][1]), 1800, 330, 0.25), -15, { t60: 0.6, seed: 9 }), 0.4), -3, 0.2) }])),
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "paper-moons", kit(), HASHES);
export const make = (): Song => plan().song;

// ------------------------------------------------------------------ song

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Paper Moons";
  s.bpm = BPM;
  s.ticksPerRow = TICKS;
  s.seed = 21;
  s.globals = newGlobals({
    masterGain: 0.8, masterDrive: 0.04, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.3, limiterReleaseMs: 25, duckDepth: 0,
    delayDivision: 2, delayFeedback: 0.5, delayReturn: 0.8, delayToReverb: 0.4, delayCrossfeed: 0.8, delayDrive: 0.1, delayWow: 0.25, delayFlutter: 0.1, delayLp: 2200, delayHp: 250,
    reverbModel: 1, reverbDecaySeconds: 3.6, reverbReturn: 0.8, reverbDampingHz: 3000, reverbHp: 220,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_KICK, INST_TYPE.kick, "kick", { gain: 1.9, pitchEnv: 27, pitchDecay: 0.021, click: 0.13, drive: 0.04, tone: 2200, decay: 0.4, sustain: 0, release: 0.03, tailLevel: 0.5, tailDecay: 0.09, knock: 0.05, knockHz: 520, knockDecay: 0.01 });
  SHAPE_NAMES.forEach((shape, i) => ins(I_SUB + i, INST_TYPE.sub, `sub ${shape}`, { gain: 0.8, attack: 0.006, decay: 0.8, sustain: 0.35, release: 0.04, harmonics: 0.02, harmonic2: 0.06, lp: 400, pitchStart: SHAPES[shape][0], pitchEnd: 0, pitchHold: 0, pitchTime: SHAPES[shape][1] }));
  // Three pad sounds, for low, middle and high notes: many loose oscillators and as much noise, with a filter that falls after the strike.
  const pad = { gain: 0.8, oscMix: 0.25, pulseWidth: 0.42, unison: 8, spread: 1, phaseVariation: 1, driftCents: 9, noise: 0.62, filterRes: 0.1, attack: 0.05, decay: 5, sustain: 0.55, release: 0.9 };
  ins(I_PAD, INST_TYPE.stab, "pad low", { ...pad, detune: 27, driftRateHz: 0.45, noiseGain: 14, filterCutoff: 1500, filterEnv: 20, filterDecay: 0.6 });
  ins(I_PAD + 1, INST_TYPE.stab, "pad middle", { ...pad, detune: 31, driftRateHz: 0.7, noiseGain: 13, filterCutoff: 2100, filterEnv: 16, filterDecay: 0.8 });
  ins(I_PAD + 2, INST_TYPE.stab, "pad high", { ...pad, detune: 35, driftRateHz: 1, noiseGain: 12, filterCutoff: 2800, filterEnv: 12, filterDecay: 1 });
  ins(I_BED, INST_TYPE.atmos, "air", { gain: 0.5, crackle: 0.05, hiss: 0, rain: 0.6, noiseColor: -0.4, noiseHpHz: 250, noiseLpHz: 3200, noiseMotionHz: 0.15, noiseMotionOctaves: 1, crackleRateHz: 3, width: 1, attack: 2, release: 3 });

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("brush", BRUSH, I_BRUSH, { reverbSend: 0.12 }), c("hat", HAT, I_HAT, { pan: 0.12 }), c("open hat", OPEN, I_OPEN, { pan: -0.1, reverbSend: 0.08 }),
    c("paper loop", PAPER, I_PAPER, { pan: -0.15, reverbSend: 0.1 }), c("wood", WOOD, I_WOOD, { pan: 0.2, reverbSend: 0.2, delaySend: 0.3 }), c("whoosh", WHOOSH, I_WHOOSH), c("floor drum", FLOOR, I_FLOOR, { reverbSend: 0.15 }),
    c("sub", SUB, I_SUB), c("bowed bass", BOW, I_BOW, { hpHz: 85, reverbSend: 0.05 }), c("breath", BREATH, I_OUT, { reverbSend: 0.35 }),
    ...[-0.45, 0.4, 0, -0.25, 0.3].map((pan, i) => c(`pad ${i + 1}`, PAD + i, I_PAD, { volume: VOL[PAD], pan, width: 1, widthHz: 160, widthMs: 9 + 4 * i, hpHz: 110, resonance: 0.4, reverbSend: 0.3, delaySend: 0.15 })),
    c("harp", HARP, I_HARP, { pan: -0.3, delaySend: 0.45, reverbSend: 0.4 }), c("harp 2", HARP_2, I_HARP, { pan: 0.3, delaySend: 0.45, reverbSend: 0.4 }),
    c("low line", LINE, I_REED, { hpHz: 110, reverbSend: 0.45, delaySend: 0.15 }), c("air", BED, I_BED),
  ], CHANNEL_COUNT);

  patterns.length = tones.length = bows.length = harpTurn = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern("", CHANNEL_COUNT));
  chords();
  for (let b = 1; b <= BARS; b++) for (const part of [kick, drums, bass, line, bed]) part(b);
  // Patterns that are the same are kept once. Each is named after its section.
  const seen = new Map<string, number>();
  s.patterns = [];
  s.order = patterns.map((p, i) => {
    const key = JSON.stringify(p.cells);
    if (!seen.has(key)) { const x = sectionAt(i * 4 + 1)!; seen.set(key, s.patterns.length); s.patterns.push({ ...p, name: `${x.name} ${s.patterns.filter((q) => q.name.startsWith(x.name)).length + 1}` }); }
    return seen.get(key)!;
  });

  const songLane = barLanes(BARS), vol = chSpec("volume"), cutoff = chSpec("cutoff");
  /** How each pad note moves: it opens slowly after the strike and shuts again, with a slow and a quick wander of its own. In its last 10 rows it grows and opens, also when it is left alone before the next chord. */
  const move = (ch: number, row: number) => {
    const t = tones.find((x) => x.ch === ch && row >= x.from && row <= x.to + 12), k = ch - PAD, wave = (rows: number, turn: number) => Math.sin((2 * Math.PI * row) / rows + turn * (k + 1));
    const slow = 0.6 * wave([37, 53, 43, 61, 31][k], 1.7) + 0.4 * wave([97, 83, 113, 71, 127][k], 1), quick = 0.6 * wave([11, 17, 13, 9, 15][k], 2.3) + 0.4 * wave([7.3, 5.9, 6.7, 8.3, 5.3][k], 0.9);
    const leave = t ? Math.max(0, Math.min(1, 1 - (t.to - row) / 10)) : 0, age = t ? row - t.from : 0, bloom = Math.sin(Math.PI * Math.min(1, age / 44));
    return { db: 2 * slow + 1.2 * quick + 3 * leave, octaves: -0.75 + 0.6 * slow + 0.4 * quick + 0.9 * bloom + 0.9 * leave };
  };
  const rowLane = (ch: number, spec: typeof vol, value: (row: number) => number, every = 2): SongLane => ({ target: channelId(ch, spec === vol ? CH.volume : CH.cutoff), interp: 1, points: Array.from({ length: (BARS * 16) / every }, (_, i) => ({ pos: i * every, value: toNorm(spec, value(i * every)) })) });
  /** The tone of the bowed bass: each note opens to its own place and shuts. Where a low pad note leaves, the bow steps back and gives it room. */
  const bowTone = (row: number) => {
    const n = bows.findLast((x) => x.row <= row), low = tones.some((t) => t.note < 60 && row >= t.to - 6 && row <= t.to + 12);
    return Math.min(low ? 420 : 9000, n?.open === 0 ? 2500 : n ? 420 + n.open * Math.exp(-(row - n.row) / 2.2) * (moon(barOf(row)) / 2000) ** 0.5 : 420);
  };
  /** The low line opens and shuts inside each note, not twice in the same way. */
  const lineTone = (row: number) => {
    const more = row >= 128 * 16 ? 1.5 : 1; // the strings are darker than the reed
    const c = row % 256, i = TUNE.findLastIndex(([bar, s]) => (bar - 1) * 16 + s - 1 <= c), [bar, s, , len] = TUNE[Math.max(0, i)], u = (c - (bar - 1) * 16 - s + 1) / len;
    return 480 + more * (i < 0 || u > 1.3 ? 0 : [900, 1500, 1100, 1900, 800, 1300][i % 6] * Math.sin(Math.PI * Math.min(1, u / 1.3) ** [0.8, 1.3, 1][i % 3]) * (1 + 0.22 * Math.sin(row * 1.9 + i)));
  };
  const barOf = (row: number) => row / 16 + 1;
  s.songLanes = [
    ...[0, 1, 2, 3, 4].flatMap((k) => [
      rowLane(PAD + k, vol, (r) => VOL[PAD] * db(padLevel(Math.floor(barOf(r))) + move(PAD + k, r).db)),
      rowLane(PAD + k, cutoff, (r) => moon(barOf(r)) * 2 ** move(PAD + k, r).octaves),
    ]),
    rowLane(BOW, cutoff, bowTone, 1), rowLane(LINE, cutoff, lineTone),
    ...[HARP, HARP_2].map((ch) => songLane(channelId(ch, CH.cutoff), cutoff, (b) => moon(b) * 1.5, () => true)),
    songLane(channelId(BED, CH.volume), vol, (b) => VOL[BED] * db(b <= 16 || b >= 225 ? 8 : inRange(b, 105, 128) ? 6 : 0), () => true),
    songLane(channelId(BREATH, CH.volume), vol, (b) => VOL[BREATH] * db(b <= 16 || b >= 225 ? -4 : inRange(b, 105, 128) ? -2 : 0)),
    songLane(channelId(BREATH, CH.cutoff), cutoff, (b) => moon(b) * 1.6, () => true),
  ];
  return s;
}
