// "Copper Rain": 126 BPM, D minor, 240 bars. An original song, with no recorded audio in it.
// A thumb-piano riff in 5 against 4. One curve, RAIN, moves everything about it: dry drops at first, a downpour at two thirds, then drops again.
//
// Steps are 16ths from 1, bars from 1. The instruments are modelled (tools/instruments): build their samples first, see that folder's README.
//   1-16 drops (the chords move from 25), 17-32 kick, 33-48 bass, 49-64 pads, 65-88 washes, 89-104 break, 105-136 main (from 129 hat, wash, brush and floor drum make room), 137-144 gap,
//   145-176 downpour (155-168 the bass moves to G, once), 177-184 no kick, 185-216 groove, parts leave, 217-240 end.
// The parts:
// - Drops (riff): a struck instrument, in a phrase of 20 steps against the bar's 16. RAIN moves its tone, hardness, length, density, level and room, and with the riff the shaker, the wash and the length of the reverb.
// - Copper caps: a buzz that comes with RAIN: bottle caps that rattle on the tines, a noise that follows each note's swing.
// - Tine (electric piano on the drops' gourd): a low answer to the riff, one note in every two cells.
// - Answer: one firm drop every 5 bars, whose repeats come at 3, 4, 5 and 7 steps, slower and slower, with one missing each time.
// - Wash: chords struck off the beat with a noisy wash, through a filter that follows RAIN.
// - Bed: held tones that swell by themselves, in three voices that change note at different times.
// - Bass: a soft voice with a filter that closes on every note. It never plays on the kick, over one held root that moves once.
// - Kick: a falling sine with odd beats left out. Knock: a short, noisy wooden hit.
// - Shaker: a noise on every 16th. Its accents leave the beat for the riff's groups of 5 in the downpour.
// - Hat: a loop of two bars that leans on 3, 7, 12 and 15. Floor drum and brush. Pull: a long brush stroke turned round, into a change. Bowl: a copper bowl at the large changes.
import { CH, G, INST_TYPE } from "../web/src/contract.gen.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { toNorm } from "../web/src/model/music.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Cell, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { barLanes, chSpec, db, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import { add, audio, Biquad, filter, finish, midiHz, peakOf, ring, Rng, room, SR, warm, wow, type Audio } from "../tools/instruments/dsp.ts";
import { planKit, type Kit } from "../tools/instruments/kit.ts";
import { bell, electricPiano, hat, shaker, snare, tom, woodKnock } from "../tools/instruments/models.ts";
import { HASHES } from "./samples/copper-rain.ts";

const BARS = 240, TICKS = 12, NOTE_OFF = 254;
const CHANNEL_COUNT = 19, INSTRUMENT_SLOTS = 40;
const [KICK, KNOCK, SHAKER, HAT, FLOOR, BRUSH, BASS, DROP_A, DROP_B, CAPS, TINE_A, TINE_B, ANSWERS, WASH, BED_LOW, BED_MID, BED_TOP, ACCENT, AIR] = Array.from({ length: CHANNEL_COUNT }, (_, i) => i);
const [I_KICK, I_BASS, I_BASS_SLIDE, I_WASH, I_BED, I_AIR, I_KNOCK, I_SHAKER, I_HAT, I_FLOOR, I_BRUSH, I_DROP_SOFT, I_DROP_MID, I_DROP_HARD, I_CAPS, I_TINE, I_BOWL, I_PULL] = Array.from({ length: 18 }, (_, i) => i + 1);

const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
/** Makes the end of this hit longer (over 1) or shorter. */
const ringOut = (times: number) => ({ fx2c: fx("E"), fx2p: Math.max(0, Math.min(255, Math.round(128 + 32 * Math.log2(times)))) });
type Curve = [number, number][];
/** A value that moves in straight lines between [bar, value] points. */
const curve = (points: Curve) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};
const between = (lo: number, hi: number, x: number) => lo + (hi - lo) * Math.max(0, Math.min(1, x));

// ------------------------------------------------------------------ the one knob

/** 0 is a few dry drops, 1 is the downpour. It climbs in steps of 8 bars from 49, holds its breath in the gap (137-144), jumps at 145 to the downpour, and falls again after 168. */
const RAIN: Curve = [[1, 0.02], [15, 0.04], [17, 0.11], [33, 0.16], [49, 0.2], [57, 0.24], [65, 0.29], [73, 0.33], [81, 0.38], [89, 0.42], [97, 0.46], [105, 0.5], [113, 0.53], [121, 0.57], [129, 0.6], [136, 0.6], [138, 0.48], [144, 0.4], [145, 0.9], [157, 1], [168, 1],
  [177, 0.62], [185, 0.42], [193, 0.33], [201, 0.23], [209, 0.17], [217, 0.1], [229, 0.03], [240, 0]];
const rain = curve(RAIN);

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
/** Write a cell at a row of the song, from 0. */
const writeRow = (row: number, ch: number, cell: Partial<Cell>) => { if (row >= 0 && row < BARS * 16) put(patterns[Math.floor(row / 64)], row % 64, ch, cell); };
/** Write a cell at a bar and step of the song. */
const write = (b: number, step: number, ch: number, cell: Partial<Cell>) => writeRow((b - 1) * 16 + step - 1, ch, cell);

// ------------------------------------------------------------------ harmony

type Chord = "Dm" | "Bb" | "Gm";
/** The bar on which each chord starts. The lengths are uneven, and the ends rest on D minor. */
const HARMONY: [number, Chord][] = [[1, "Dm"], [25, "Bb"], [29, "Dm"], [41, "Gm"], [45, "Dm"], [55, "Bb"], [59, "Gm"], [65, "Dm"], [71, "Bb"], [75, "Gm"], [81, "Dm"], [87, "Bb"], [93, "Gm"], [99, "Dm"], [111, "Bb"], [115, "Gm"], [121, "Dm"], [127, "Bb"], [131, "Gm"],
  [137, "Bb"], [143, "Dm"], [151, "Bb"], [155, "Gm"], [169, "Dm"], [177, "Bb"], [183, "Dm"], [191, "Bb"], [195, "Gm"], [201, "Dm"], [209, "Bb"], [213, "Dm"]];
const chordAt = (b: number) => HARMONY.findLast(([x]) => x <= b)![1];
/** The bars in which the bass leaves D for G. It happens once. */
const bassOnG = (b: number) => inRange(b, 155, 168);

// ------------------------------------------------------------------ drums

const kickOn = (b: number) => inRange(b, 17, 88) || inRange(b, 105, 136) || inRange(b, 145, 176) || inRange(b, 185, 232);
/** Beats left out, as [bar, step]. */
const NO_KICK = [[32, 13], [48, 9], [48, 13], [64, 13], [72, 5], [88, 13], [120, 1], [128, 13], [154, 9], [154, 13], [168, 13], [200, 5], [216, 9], [216, 13], [231, 13], [232, 5], [232, 13]];
const kick = (b: number) => { if (kickOn(b)) for (const s of [1, 5, 9, 13]) if (!NO_KICK.some(([x, y]) => x === b && y === s)) write(b, s, KICK, { note: 31, inst: I_KICK, vol: 64, ...gate(3.6) }); };

/** Levels in dB: [step, level, offset in 96ths of a step], for two bars. */
type Hits = [number, number, number][];
const KNOCKS: Hits[] = [[[4, 0, 5], [11, -5, 0], [16, -9, -4]], [[4, -2, 5], [7, -8, 0], [14, -1, 8]]];
/** The second half of every 8 bars. */
const KNOCKS_TURN: Hits[] = [[[4, -1, 5], [10, -3, 4], [15, -8, 0]], [[6, 0, 6], [14, -4, 0]]];
const FLOORS: Hits[] = [[[6, -2, 0]], [[6, -4, 0], [15, 0, 4], [16, -9, 0]]];
const HATS: Hits[] = [[[3, -3, 3], [7, 0, 3], [12, -6, 0], [15, -2, 3]], [[3, -2, 3], [6, -9, 0], [11, 0, 3], [16, -5, 0]]];
const play = (hits: Hits[], b: number, ch: number, inst: number, len: number) => { for (const [s, v, micro] of hits[(b - 1) % 2]) write(b, s, ch, { note: 60, inst, vol: dbv(v), micro, ...gate(len) }); };
/** Bars in which the light parts stay away, to make room before the downpour. */
const cleared = (b: number) => inRange(b, 129, 144);
const percussion = (b: number) => {
  if (inRange(b, 9, 88) || inRange(b, 101, 136) || inRange(b, 145, 176) || inRange(b, 181, 232)) if (b % 16 !== 0) play((b - 1) % 8 < 4 ? KNOCKS : KNOCKS_TURN, b, KNOCK, I_KNOCK, 2.6);
  if (inRange(b, 57, 88) || inRange(b, 113, 128) || inRange(b, 145, 216)) play(FLOORS, b, FLOOR, I_FLOOR, 2.8);
  if ((inRange(b, 57, 88) || inRange(b, 113, 128) || inRange(b, 145, 176) || inRange(b, 185, 208)) && b % 8 !== 0) play(HATS, b, HAT, I_HAT, 1.9);
  if ((inRange(b, 73, 88) || inRange(b, 121, 128) || inRange(b, 145, 200)) && b % 2 === 0) write(b, 13, BRUSH, { note: 60, inst: I_BRUSH, vol: dbv(b % 8 === 0 ? 0 : -3), micro: 6, ...gate(2.5) });
};
const SHAKE_4 = [-4, -11, -6, -9, -2, -12, -5, -8, -5, -10, -7, -11, -1, -9, -6, -8];
/** The shaker keeps the beat until RAIN is over 0.6, with its soft strokes missing while RAIN is low. Then its accents fall in the riff's groups of 5. */
const shakes = (b: number) => {
  if (!inRange(b, 41, 88) && !inRange(b, 109, 176) && !inRange(b, 185, 216)) return;
  const five = rain(b) > 0.6;
  for (let i = 0; i < 16; i++) {
    if (!five && SHAKE_4[i] < between(-5, -13, rain(b) / 0.5)) continue;
    const at = (b - 1) * 16 + i, level = five ? [-1, -10, -7, -3, -11][at % 5] : SHAKE_4[i] - (b % 2 && i === 12 ? 3 : 0);
    writeRow(at, SHAKER, { note: 60, inst: I_SHAKER, vol: dbv(level), micro: i % 2 ? 7 : 0, ...gate(0.9) });
  }
};

/** A pull into each large change, and a copper bowl just after it. */
const PULLS = [32, 64, 104, 144, 184], BOWLS: [number, number][] = [[33, -4], [65, -5], [89, 0], [137, -2], [155, 0], [177, 0], [217, -5], [233, -3]];
const accents = (b: number) => {
  if (PULLS.includes(b)) write(b, 9, ACCENT, { note: 60, inst: I_PULL, vol: 64 });
  for (const [x, v] of BOWLS) if (x === b) write(b, 6, ACCENT, { note: bassOnG(b) ? 55 : 50, inst: I_BOWL, vol: dbv(v) });
};
/** Dark moving noise in the open sections. */
const AIR_ON = [[1, 40], [87, 108], [135, 146], [175, 188], [215, 240]];
const air = (b: number) => { for (const [from, to] of AIR_ON) { if (b === from) write(b, 1, AIR, { note: 60, inst: I_AIR, vol: 64 }); if (b === to) write(b, b === BARS ? 9 : 16, AIR, { note: NOTE_OFF }); } };

// ------------------------------------------------------------------ bass

/** Four bars: [step, semitones over the root, length]. Never on a kick. */
const BASS_LINE: [number, number, number][][] = [[[3, 0, 3.2], [8, 7, 1.4], [10, 0, 2.7], [15, 10, 1.5]], [[3, 0, 3.2], [7, 3, 1.5], [11, 0, 4]], [[3, 0, 3.2], [8, 7, 1.4], [10, 0, 2.7], [15, 10, 1.5]], [[3, 0, 5.4], [11, 7, 1.7], [14, 12, 2.4]]];
const bass = (b: number) => {
  if (!inRange(b, 33, 88) && !inRange(b, 101, 136) && !inRange(b, 145, 176) && !inRange(b, 185, 216)) return;
  // On G the same line stands on the new root. Its minor third becomes Bb, and its seventh F.
  for (const [s, up, len] of BASS_LINE[(b - 1) % 4]) write(b, s, BASS, { note: (bassOnG(b) ? 31 : 26) + up, inst: up >= 10 ? I_BASS_SLIDE : I_BASS, vol: dbv(up ? -2 : 0), ...gate(len) });
};

// ------------------------------------------------------------------ the riff

/**
 * One phrase is 20 steps: four cells of five. Each slot: step from 0, the RAIN at which it starts to sound, its accent (0 to 1), and its note over each chord,
 * in the first and the second phrase of a pair. Leaps, not steps, on the strong places. The lowest note moves with the chord.
 */
type Two = [number, number];
const RIFF: [number, number, number, Record<Chord, Two>][] = [
  [0, 0, 1, { Dm: [57, 57], Bb: [58, 58], Gm: [55, 55] }], [8, 0, 0.6, { Dm: [67, 64], Bb: [65, 69], Gm: [65, 62] }], [15, 0, 0.8, { Dm: [64, 69], Bb: [60, 62], Gm: [62, 58] }],
  [3, 0.1, 0.5, { Dm: [72, 67], Bb: [72, 65], Gm: [69, 65] }], [10, 0.15, 0.9, { Dm: [62, 60], Bb: [69, 58], Gm: [58, 69] }], [18, 0.21, 0.4, { Dm: [69, 72], Bb: [65, 74], Gm: [69, 74] }],
  [5, 0.28, 0.7, { Dm: [62, 62], Bb: [62, 60], Gm: [62, 58] }], [13, 0.36, 0.5, { Dm: [74, 76], Bb: [74, 72], Gm: [74, 77] }], [12, 0.45, 0.2, { Dm: [60, 64], Bb: [58, 65], Gm: [65, 62] }],
  [2, 0.55, 0.3, { Dm: [67, 62], Bb: [69, 62], Gm: [62, 67] }], [17, 0.66, 0.3, { Dm: [76, 74], Bb: [72, 77], Gm: [77, 69] }], [7, 0.93, 0.2, { Dm: [64, 72], Bb: [77, 72], Gm: [69, 65] }],
];
const PHRASE = 20;
/** The tine answers low, one note in every two cells: [step, note over each chord, in the first and the second phrase of a pair]. */
const TINES: [number, Record<Chord, Two>][] = [[5, { Dm: [53, 57], Bb: [53, 58], Gm: [53, 50] }], [11, { Dm: [60, 53], Bb: [58, 60], Gm: [58, 53] }], [16, { Dm: [50, 50], Bb: [50, 53], Gm: [50, 55] }]];
/** Before the whole tine part comes in (bar 25), one note a phrase. */
const FIRST_TINES = [50, 53, 50, 60, 57];
/** A player's hand: every strike a little different. */
let hand = new Rng(126);
const drops = () => {
  hand = new Rng(126);
  let turn = 0;
  for (let phrase = 0; phrase * PHRASE < BARS * 16; phrase++) {
    for (const [step, from, accent, notes] of [...RIFF].sort((a, b) => a[0] - b[0])) {
      const row = phrase * PHRASE + step, b = Math.floor(row / 16) + 1, r = rain(b), gust = Math.sin((2 * Math.PI * phrase) / 7) * r, loose = hand.gauss() + 1.6 * gust, late = hand.gauss(), skip = hand.next();
      if (b > BARS || r < from || (b > 237 && step !== 0)) continue;
      // Every fourth phrase one drop falls out, another one each time.
      if (phrase % 4 === 3 && step === [8, 3, 15, 10, 5][(phrase >> 2) % 5]) continue;
      if (from > 0.3 && skip < 0.1 && r < 0.85) continue;
      // Even a downpour breathes: from bar 149, a cell of rest in one phrase out of five.
      if (r > 0.75 && b > 148 && Math.floor(step / 5) === [-1, 2, -1, -1, -1][phrase % 5]) continue;
      const ease = Math.min(1, (r - from) / 0.12 + (from ? 0.15 : 1)), hard = r * 0.85 + accent * 0.25 + loose * 0.07;
      const level = between(-7, 0, accent) + 9 * (ease - 1) + loose * 0.9, inst = hard < 0.4 ? I_DROP_SOFT : hard < 0.78 ? I_DROP_MID : I_DROP_HARD, note = notes[chordAt(b)][(phrase + (step > 8 && phrase % 8 > 3 ? 1 : 0)) % 2];
      const cell = { note, vol: dbv(level), micro: Math.round(Math.max(-9, Math.min(9, late * 3))) }, long = between(7, 3.4, 1.6 * r) * between(0.8, 1.15, accent);
      writeRow(row, DROP_A + (turn++ % 2), { ...cell, inst, ...gate(long), ...ringOut(between(0.7, 1.6, r)) });
      if (r > 0.18 && accent > (r > 0.75 ? 0.55 : 0.25)) writeRow(row, CAPS, { ...cell, inst: I_CAPS, ...gate(2) });
    }
    TINES.forEach(([step, notes], i) => {
      const row = phrase * PHRASE + step, b = Math.floor(row / 16) + 1, r = rain(b), loose = hand.gauss();
      if (!inRange(b, i ? 25 : 3, 228) || (i === 1 && r < 0.25) || (i === 2 && phrase % 2 && r < 0.5)) return;
      writeRow(row, i % 2 ? TINE_B : TINE_A, { note: b < 25 && i === 0 ? FIRST_TINES[phrase % FIRST_TINES.length] : notes[chordAt(b)][phrase % 2], inst: I_TINE, vol: dbv([-1, -4, 0][i] + loose), micro: 4, ...gate(between(7, 5, r)), ...ringOut(between(1, 1.6, r)) });
    });
  }
};
/** One answer every 5 bars, where the riff meets the bar line: a firm drop that falls again and again, slower and slower. [steps after it, dB] */
const REPEATS = [[0, 0], [3, -5], [7, -9], [12, -13], [19, -17]];
const ANSWER: Record<Chord, number> = { Dm: 67, Bb: 69, Gm: 65 };
const answer = () => {
  for (let b = 1, turn = 0; b <= BARS; b += 5) if (inRange(b, 73, 90) || inRange(b, 105, 128) || inRange(b, 145, 208)) {
    turn++;
    // The third or the last repeat stays away by turns. In the downpour only three are left.
    REPEATS.forEach(([after, v], i) => { if (i !== (turn % 2 ? 2 : 4) && !(inRange(b, 145, 176) && i > 2)) writeRow((b - 1) * 16 + 12 + after, ANSWERS, { note: ANSWER[chordAt(b + 1)], inst: I_DROP_MID, vol: dbv(v), ...gate(4) }); });
  }
};

// ------------------------------------------------------------------ pads

const CHORD_SLOT: Record<Chord, number> = { Dm: 1, Bb: 2, Gm: 3 };
/** Each wash chord: its lowest note, and the others in semitones over it. */
const WASHES: Record<Chord, [number, number[]]> = { Dm: [57, [0, 7, 10]], Bb: [58, [0, 7, 14]], Gm: [58, [0, 7, 11]] };
/** Where the wash is struck: 8 bars one way, 8 bars another. [bar of 4, step, dB, length] */
const STRIKES = [[[1, 4, 0, 18], [2, 12, -5, 12], [4, 7, -3, 10]], [[1, 6, -1, 14], [3, 15, -4, 7], [4, 10, 0, 7]]];
const wash = (b: number) => {
  if (!inRange(b, 65, 104) && !inRange(b, 113, 200) || cleared(b)) return;
  const change = HARMONY.find(([x]) => x > b)?.[0] ?? BARS + 1; // a wash stops where the next chord starts
  for (const [bar, s, v, len] of STRIKES[Math.floor((b - 1) / 8) % 2]) if (bar === ((b - 1) % 4) + 1) write(b, s, WASH, { note: WASHES[chordAt(b)][0], inst: I_WASH, chord: CHORD_SLOT[chordAt(b)], flags: FLAG_SONG_CHORD, vol: dbv(v), ...gate(Math.min(len, (change - b) * 16 - s + 0.5)) });
};
/** Three held voices. Each moves to the next chord at its own time, in steps after the chord starts. */
const BED: [number, number, Record<Chord, number>][] = [[BED_LOW, 10, { Dm: 53, Bb: 53, Gm: 55 }], [BED_MID, 0, { Dm: 60, Bb: 62, Gm: 58 }], [BED_TOP, 23, { Dm: 67, Bb: 69, Gm: 69 }]];
const bedSpans = (ch: number) => (ch === BED_TOP ? [[49, 136], [137, 144], [177, 232]] : [[49, 136], [137, 232]]); // the top voice makes room for the downpour
const bed = () => {
  for (const [ch, late, notes] of BED) for (const [from, to] of bedSpans(ch)) {
    let now = 0;
    for (const [start, chord] of [[from, chordAt(from)] as [number, Chord], ...HARMONY.filter(([x]) => x > from && x <= to)]) if (notes[chord] !== now) writeRow((start - 1) * 16 + late, ch, { note: (now = notes[chord]), inst: I_BED, vol: 64 });
    if (to !== 136) writeRow(to * 16 - 1, ch, { note: NOTE_OFF });
  }
};

// ------------------------------------------------------------------ levels and slow changes

const VOL: Record<number, number> = {
  [KICK]: 0.85, [KNOCK]: 0.75, [SHAKER]: 0.42, [HAT]: 0.3, [FLOOR]: 0.45, [BRUSH]: 0.75, [BASS]: 1, [DROP_A]: 0.85, [DROP_B]: 0.85, [CAPS]: 0.3,
  [TINE_A]: 0.52, [TINE_B]: 0.52, [ANSWERS]: 0.45, [WASH]: 1.12, [BED_LOW]: 1, [BED_MID]: 1, [BED_TOP]: 1, [ACCENT]: 0.5, [AIR]: 0.5,
};
const BED_DB: Curve = [[49, -14], [57, -6], [65, -2], [89, 0], [105, -3], [121, -4], [129, -1], [137, 1], [144, 0], [145, -7], [176, -7], [178, 2], [185, -2], [209, -4], [225, -10], [232, -18]];
const AIR_DB: Curve = [[1, 0], [16, 0], [40, -14], [86, -14], [92, 0], [104, -2], [108, -12], [134, -14], [140, -2], [146, -12], [174, -14], [179, -2], [188, -14], [214, -14], [222, -2], [240, 0]];

// ------------------------------------------------------------------ the instruments, modelled (tools/instruments)

/** Two ears of a box: each side holds back other tones, so that a note is never the same left and right. */
const uneven = (a: Audio, seed: number, spread: number): Audio => {
  const g = new Rng(seed);
  for (const x of [a.l, a.r]) for (let hz = 260; hz < 4200; hz *= 1.75) { const f = new Biquad("bell", hz * g.range(0.85, 1.2), 1.1, spread * g.range(-1, 1)); for (let i = 0; i < x.length; i++) x[i] = f.run(x[i]); }
  return a;
};
/**
 * A thumb piano on a hollow gourd. `hard` 0 is the soft of the thumb, 1 a nail. Under the tine is wood: a knock of many short tones and a breath of air
 * in the gourd at the note's own pitch, loudest under a soft strike. A magnet beside the tine bends its wave, so a hard stroke opens with overtones, which close as the tine settles.
 */
const thumbPiano = (note: number, hard: number, seconds: number, seed: number): Audio => {
  const a = audio(seconds), g = new Rng(seed), hz = midiHz(note), soft = Math.max(0, 1 - 2 * hard) ** 0.8, place = g.range(0.6, 1.4), life = g.range(0.8, 1.25) * (0.62 - 0.12 * hard);
  // The tine: ratio, level, seconds to fall 60 dB. Its overtones are out of tune, and each is a pair that beats.
  for (const [ratio, amp, t60] of [[1, 1, life], [2.03, 0.16 * place, life * 0.4], [2.94, 0.05 + 0.08 * hard, life * 0.3], [5.4, (0.05 + 0.16 * hard) / place, 0.12], [8.3, 0.1 * hard, 0.06]])
    for (const [cents, part] of [[0, 0.7], [g.range(6, 16), 0.3]]) { const p = g.range(0.35, 0.65); ring(a, 0, hz * ratio * 2 ** (cents / 1200), g.next() * 0.6, amp * part * 2 * p, amp * part * 2 * (1 - p), 6.91 / t60, 0.12, 6.91 / (t60 * 2.2), 0.0016 - 0.001 * hard); }
  const swing = electricPiano([[note]], 0.3 + 0.7 * hard, seconds, seed + 1, { bark: 0.6 + hard, tremolo: 0 });
  for (const x of [swing.l, swing.r]) for (let i = 0; i < x.length; i++) x[i] *= Math.exp(-i / SR / (0.05 + 0.04 * hard));
  add(a, swing, 0, (0.35 + 0.5 * hard) / peakOf(swing));
  // The gourd: a crowd of short low tones, never the same twice.
  for (let i = 0; i < 26; i++) { const f = 105 * 2 ** (g.next() ** 1.2 * 3.7), amp = (0.17 + 0.21 * soft) * g.gauss() * (1 + (f / (420 + 700 * hard)) ** 2) ** -0.6, p = g.range(0.3, 0.7); ring(a, 0, f, g.next() * 6.28, amp * 2 * p, amp * 2 * (1 - p), 6.91 / (g.range(0.07 + 0.03 * soft, 0.2 + 0.13 * soft) * (260 / (260 + f * 0.35))), 0, 1, 0.001); }
  for (const x of [a.l, a.r]) {
    const skin = new Biquad("bp", 700 + 1100 * hard, 0.6), air = [new Biquad("bp", hz, 5), new Biquad("bp", hz * 2.4, 1.4)]; let puff = 0;
    for (let i = 0; i < 0.6 * SR && i < x.length; i++) {
      const t = i / SR, n = g.gauss(); puff += (g.gauss() * 6 - puff) * 0.004;
      x[i] += skin.run(n) * (0.55 + 0.39 * soft) * Math.min(1, i / 50) * Math.exp(-t / 0.013) + (air[0].run(n) * (0.5 + 0.33 * soft) + air[1].run(n) * (0.24 + 0.23 * soft)) * Math.min(1, t / 0.004) * Math.exp(-t / 0.085) * Math.max(0.2, 1 + 0.5 * puff);
    }
    // The high part of the tine tires first: a low-pass that closes over the note.
    const tire = new Biquad("lp", 6000, 0.6); for (let i = 0; i < x.length; i++) { if (i % 64 === 0) tire.set("lp", 600 + (1500 + 2600 * hard) * Math.exp(-i / SR / (0.06 + 0.05 * hard)), 0.6); x[i] = tire.run(x[i]); }
  }
  return uneven(a, seed, 5);
};
/** Copper bottle caps, loose on the tines: they jump once in each swing, as long as the tine moves far enough. */
const copperCaps = (note: number, seconds: number, seed: number): Audio => {
  const out = audio(seconds), g = new Rng(seed), hz = midiHz(note);
  [out.l, out.r].forEach((x) => {
    const bands = [1240, 2150, 3300].map((f) => new Biquad("bp", f * g.range(0.95, 1.05), 1.6)), dull = new Biquad("lp", 4200); let jump = 0, last = 1;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR, swing = Math.exp(-t / 0.16), phase = (t * hz) % 1;
      if (phase < last && swing > 0.06) jump = (swing - 0.06) * g.range(0.35, 1.3); // each cap lands differently
      last = phase; jump *= 0.988; const n = g.gauss() * jump; x[i] = dull.run(bands[0].run(n) + 0.8 * bands[1].run(n) + 0.45 * bands[2].run(n)) * Math.min(1, t / 0.002);
    }
  });
  return out;
};
const HALL = { t60: 1.3, size: 6, dark: 2400, seed: 4 }, SMALL = { t60: 0.35, size: 3, dark: 3200, seed: 6 };
const drop = (name: string, hard: number, seconds: number) => ({
  name, share: 4, takes: 2, width: 1.7, params: { gain: 1, release: 0.18 },
  make: ({ notes, seed }: { notes: number[]; seed: number }) => finish(wow(warm(room(thumbPiano(notes[0], hard, seconds, seed), -16 + 5 * hard, SMALL), 0.2 + 0.4 * hard), 5, 1.5, seed), -3, 0.3),
});
/** The low answer: an electric piano whose bark dies first, on the same gourd as the drops. */
const lowTine = (note: number, vel: number, bark: number, seconds: number, seed: number): Audio => {
  const a = electricPiano([[note]], vel, seconds, seed, { bark, tremolo: 0.3, tremoloHz: 2.1 }), hz = midiHz(note), top = 1 / peakOf(a);
  for (const x of [a.l, a.r]) { const close = new Biquad("lp", 2000, 0.6); for (let i = 0; i < x.length; i++) { const t = i / SR; if (i % 64 === 0) close.set("lp", 0.75 * hz + 1500 * Math.exp(-t / 0.07), 0.6); x[i] = close.run(x[i]) * top * (0.78 * Math.exp(-t / 0.16) + 0.22 * Math.exp(-t / 0.42)); } }
  const wood = thumbPiano(note, 0.15, 1.2, seed + 7); add(a, wood, 0, 0.8 / peakOf(wood));
  return a;
};
const tine = (name: string, vel: number, bark: number) => ({
  name, share: 4, takes: 2, width: 1.5, half: true, params: { gain: 0.8, release: 0.16 },
  make: ({ notes, seed }: { notes: number[]; seed: number }) => finish(warm(room(lowTine(notes[0], vel, bark, 2, seed), -13, SMALL), 0.35), -3, 0.5),
});
const kit = (): Kit => ({
  // A dull, dense knock: two hollow boxes close together, and a slap of skin.
  [I_KNOCK]: { name: "knock", drum: true, takes: 3, params: { gain: 1, release: 0.04 }, make: ({ seed }) => { const a = woodKnock(236, 0.6, seed, 0.4); add(a, woodKnock(331, 0.5, seed + 1, 0.3), 0.006, 0.7); add(a, snare(0.4, seed + 2, { hz: 300, wires: 0.9, ring: 0.2, length: 0.05, dark: 0.55, seconds: 0.25 }), 0.002, 0.9); return finish(warm(room(a, -9, SMALL), 0.5)); } },
  [I_SHAKER]: { name: "shaker", drum: true, width: 0.8, takes: 3, params: { gain: 1, release: 0.012 }, make: ({ seed }) => finish(room(shaker(0.6, seed, { hz: 3600, sweep: 0.15, dark: 0.6, seconds: 0.25 }), -14, SMALL)) },
  [I_HAT]: { name: "hat", drum: true, width: 0.8, takes: 2, params: { gain: 1, release: 0.025 }, make: ({ seed }) => finish(filter(room(hat(0.6, seed, { open: 0.22, dark: 0.7, seconds: 0.45 }), -12, SMALL), ["lp", 8500])) },
  [I_FLOOR]: { name: "floor drum", drum: true, takes: 2, half: true, params: { gain: 1, release: 0.05 }, make: ({ seed }) => finish(warm(room(tom(147, 0.5, seed, { length: 0.4, felt: 0.75, seconds: 0.8 }), -10, HALL), 0.4)) },
  [I_BRUSH]: { name: "brush", drum: true, takes: 2, params: { gain: 1, release: 0.06 }, make: ({ seed }) => finish(room(snare(0.55, seed, { hz: 205, wires: 1.1, ring: 0.25, length: 0.13, brush: 0.7, dark: 0.75, seconds: 0.8 }), -7, HALL)) },
  [I_DROP_SOFT]: drop("drop soft", 0.1, 1.2),
  [I_DROP_MID]: drop("drop firm", 0.5, 1.2),
  [I_DROP_HARD]: drop("drop hard", 0.9, 1.2),
  [I_CAPS]: { name: "copper caps", share: 5, params: { gain: 1, release: 0.02 }, make: ({ notes, seed }) => finish(room(copperCaps(notes[0], 0.6, seed), -12, SMALL)) },
  [I_TINE]: tine("tine", 0.5, 0.5),
  [I_BOWL]: { name: "copper bowl", share: 5, half: true, params: { gain: 0.9, release: 0.6 }, make: ({ notes, seed }) => finish(room(bell([[notes[0]]], 0.5, 7, seed, { hard: 0.32, decay: 0.8 }), -8, { t60: 2.4, size: 9, dark: 2000, seed: 8 }), -4, 2) },
  // A long stroke of a brush, turned round, so that it stops on the change.
  [I_PULL]: { name: "pull", drum: true, width: 1, half: true, params: { gain: 0.8, release: 0.05 }, make: ({ seed }) => { const a = audio(0.952), g = new Rng(seed), n = a.l.length; for (const x of [a.l, a.r]) { const f = new Biquad("bp", 700, 0.7); for (let i = 0; i < n; i++) { const u = i / n; if (i % 64 === 0) f.set("bp", 420 * 2 ** (2.1 * u), 0.8); x[i] = f.run(g.gauss()) * u ** 2.5 * (1 + 0.3 * Math.sin(41 * u * u)); } } return finish(a, -3, 0.012); } },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "copper-rain", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Copper Rain";
  s.bpm = 126;
  s.ticksPerRow = TICKS;
  s.seed = 126;
  s.globals = newGlobals({
    masterGain: 0.9, masterDrive: 0.04, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.3, limiterReleaseMs: 25, duckDepth: 0,
    delayDivision: 2, delayFeedback: 0.45, delayReturn: 0.7, delayToReverb: 0.35, delayCrossfeed: 0.8, delayDrive: 0.1, delayWow: 0.25, delayFlutter: 0.1, delayLp: 2400, delayHp: 250,
    reverbModel: 1, reverbDecaySeconds: 3.4, reverbReturn: 0.8, reverbDampingHz: 3200, reverbHp: 200, reverbPredelay: 0.02,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_KICK, INST_TYPE.kick, "kick", { gain: 1.25, tune: -0.3, pitchEnv: 29, pitchDecay: 0.021, click: 0.35, drive: 0.14, tone: 3400, knock: 0.22, knockHz: 720, knockDecay: 0.011, decay: 0.4, sustain: 0, release: 0.03, tailLevel: 0.25, tailDecay: 0.32 });
  const soft = { gain: 1.3, oscMix: 0.45, pulseWidth: 0.42, detune: 0, spread: 0, filterCutoff: 190, filterRes: 0.2, filterEnv: 44, filterDecay: 0.14, attack: 0.006, decay: 2.2, sustain: 0.45, release: 0.03 };
  ins(I_BASS, INST_TYPE.stab, "bass", soft);
  ins(I_BASS_SLIDE, INST_TYPE.stab, "bass slide", { ...soft, filterEnv: 40, pitchStart: -5, pitchEnd: 0, pitchTime: 0.03 });
  ins(I_WASH, INST_TYPE.stab, "wash", { gain: 0.6, oscMix: 0.3, pulseWidth: 0.35, unison: 6, detune: 24, spread: 1, phaseVariation: 1, driftCents: 6, driftRateHz: 0.6, noise: 0.7, noiseGain: 12, filterCutoff: 300, filterRes: 0.12, filterEnv: 34, filterDecay: 0.7, velocityToFilter: 14, attack: 0.16, decay: 2.6, sustain: 0.15, release: 0.22, chordLevel1: -1, chordLevel2: -2, chordLevel3: -3 });
  ins(I_BED, INST_TYPE.stab, "bed", { gain: 0.6, oscMix: 0.3, pulseWidth: 0.4, unison: 5, detune: 11, spread: 1, phaseVariation: 1, driftCents: 5, driftRateHz: 0.15, noise: 0.8, noiseGain: 13, filterCutoff: 1700, filterRes: 0.1, filterEnv: 0, attack: 1.6, decay: 1, sustain: 1, release: 0.6 });
  ins(I_AIR, INST_TYPE.atmos, "air", { gain: 0.5, crackle: 0, hiss: 0, rain: 0.5, noiseModel: 1, noiseColor: -0.4, noiseHpHz: 180, noiseLpHz: 1500, noiseMotionHz: 0.16, noiseMotionOctaves: 0.9, width: 0.9, attack: 2, sustain: 1, release: 2.5 });
  for (const chord of ["Dm", "Bb", "Gm"] as const) s.chords[CHORD_SLOT[chord]] = { name: { Dm: "A E G", Bb: "Bb F C", Gm: "Bb F A" }[chord], intervals: WASHES[chord][1] };

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  /** Each held voice swells at its own slow rate. */
  const swell = (rate: number, depth: number) => ({ lfoTarget: 4, lfoShape: 0, lfoRate: rate, lfoDepth: depth, reverbSend: 0.25, hpHz: 130 });
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("knock", KNOCK, I_KNOCK, { reverbSend: 0.08 }), c("shaker", SHAKER, I_SHAKER, { pan: 0.12 }), c("hat", HAT, I_HAT, { pan: -0.12, reverbSend: 0.04 }), c("floor drum", FLOOR, I_FLOOR, { hpHz: 90, reverbSend: 0.15 }),
    c("brush", BRUSH, I_BRUSH, { hpHz: 180, reverbSend: 0.25 }), c("bass", BASS, I_BASS),
    c("drops A", DROP_A, I_DROP_SOFT, { pan: -0.22, hpHz: 90 }), c("drops B", DROP_B, I_DROP_SOFT, { pan: 0.22, hpHz: 90 }), c("copper caps", CAPS, I_CAPS, { hpHz: 500, reverbSend: 0.15 }),
    c("tine A", TINE_A, I_TINE, { pan: -0.1, hpHz: 110 }), c("tine B", TINE_B, I_TINE, { pan: 0.18, hpHz: 110 }), c("answer", ANSWERS, I_DROP_MID, { pan: 0.3, reverbSend: 0.5, delaySend: 0.2 }),
    c("wash", WASH, I_WASH, { width: 0.8, widthHz: 180, widthMs: 14, hpHz: 170, reverbSend: 0.3, delaySend: 0.35 }),
    c("bed low", BED_LOW, I_BED, { ...swell(0.071, 0.5), width: 0.8, widthHz: 150, widthMs: 17 }), c("bed middle", BED_MID, I_BED, { ...swell(0.113, 0.6), width: 0.8, widthHz: 200, widthMs: 13 }), c("bed top", BED_TOP, I_BED, { ...swell(0.163, 0.7), width: 0.9, widthHz: 200, widthMs: 11 }),
    c("bowl and pull", ACCENT, I_BOWL, { hpHz: 120, reverbSend: 0.35 }), c("air", AIR, I_AIR),
  ], CHANNEL_COUNT);

  patterns.length = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern(`bar ${first}`, CHANNEL_COUNT));
  drops(); answer(); bed();
  for (let b = 1; b <= BARS; b++) for (const part of [kick, percussion, shakes, accents, air, bass, wash]) part(b);
  s.patterns = [...patterns];
  s.order = patterns.map((_, i) => i);

  const songLane = barLanes(BARS), smooth = () => true;
  const lane = (ch: number, key: "volume" | "cutoff" | "reverbSend" | "delaySend", value: (b: number) => number) => songLane(channelId(ch, CH[key]), chSpec(key), value, smooth);
  const DROPS = [DROP_A, DROP_B], TINE = [TINE_A, TINE_B];
  s.songLanes = [
    // RAIN: the riff's tone, room, echo and level, the caps on it, the light in the washes, the shaker, and the size of the room for everything.
    ...[...DROPS, ...TINE].map((ch) => lane(ch, "cutoff", (b) => 1400 * 2 ** (1.3 * rain(b)))),
    ...[...DROPS, ...TINE].map((ch) => lane(ch, "reverbSend", (b) => between(0, 0.6, (rain(b) - 0.08) / 0.92))),
    ...DROPS.map((ch) => lane(ch, "volume", (b) => VOL[ch] * db(between(-1.6, 2.5, rain(b))))),
    ...DROPS.map((ch) => lane(ch, "delaySend", (b) => between(0, 0.32, (rain(b) - 0.2) / 0.8))),
    lane(CAPS, "volume", (b) => VOL[CAPS] * db(between(-12, 0, (rain(b) - 0.18) / 0.7))),
    lane(WASH, "cutoff", (b) => 1000 * 2 ** (2.4 * rain(b))),
    lane(SHAKER, "volume", (b) => VOL[SHAKER] * db(between(-4, 3, rain(b)))),
    songLane(globalId(G.reverbDecaySeconds), gSpec("reverbDecaySeconds"), (b) => between(0.8, 4.5, rain(b)), smooth),
    ...[BED_LOW, BED_MID, BED_TOP].map((ch) => lane(ch, "volume", (b) => VOL[ch] * db(curve(BED_DB)(b)))),
    // Each held voice opens and closes over its own number of bars.
    ...([[BED_LOW, 7], [BED_MID, 11], [BED_TOP, 13]] as const).map(([ch, period]) => lane(ch, "cutoff", (b) => 950 * 2 ** (1.3 * Math.sin((2 * Math.PI * b) / period)))),
    lane(KNOCK, "volume", (b) => VOL[KNOCK] * db(curve([[9, -10], [25, -1], [33, 0], [201, 0], [232, -7]])(b))),
    lane(KICK, "volume", (b) => VOL[KICK] * db(curve([[17, -5], [33, 0], [217, 0], [232, -5]])(b))),
    lane(AIR, "volume", (b) => VOL[AIR] * db(curve(AIR_DB)(b))),
  ];
  return s;
}
