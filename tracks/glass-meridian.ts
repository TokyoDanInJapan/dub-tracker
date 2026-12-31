// "Glass Meridian": 172 BPM in half time, B minor, 208 bars. An original song: a low mallet tune over half-time drums and tuned toms, with strings and horns behind it.
// The mallets, strings, horns, snare and toms are CC0 recordings (tools/instruments), and the kick's body is a model. The sub, the bass, the pulse and the room's air are synth sounds.
// Steps are 16ths from 1.
//
//   1-16 bowed bars, air and the pulse; strings from 9 | 17-32 the tune, far away, over a few toms | 33-46 drums without bass | 49-80 first drop (hats from 65) |
//   81-94 the mallets rest and a French horn leads | 97-112 the tune again, deeper in the echo, over the pulse: no strings until 105 | 113-136 breakdown | 137-166 peak: all the toms, and from 153 the horn under the tune |
//   169-184 no bass, and the tune loses its notes | 185-204 no drums | 205-208 last chord. In 47-48, 95-96 and 167-168 the drums stop, but for a roll on the floor drum.
// - Harmony: Bm for two bars, E minor for four (first without its third, then with it), F#m for two. The bass goes B, E, F#. There is no major chord in it.
// - Tune: marimba and vibraphone together, damped, in the octave under middle C and a little over it. Three notes climb and two fall. Each phrase starts
//   on F#3 or G3, and after 16 bars it falls and comes to rest on B3. Two channels take turns, so that each note rings under the next. The recordings are
//   run through worn tape: the pitch drifts, and nothing is left over 3 kHz.
// - Strings: cellos and violas, from soft to firm and back in every chord, with two French horns inside. No violins.
// - Horn: one French horn, a note a bar. It leads where the mallets rest, and in the peak it plays under the tune.
// - Drums: half time. One snare a bar, on 9: a wooden drum with a cross stick and a brush on top. Kicks 1 4 | 1 7 15. Three toms on E, F# and B play between them.
// - Bass: a sine with the kicks on 1 and 7, and a soft filtered synth voice an octave higher, for small speakers.
// - Pulse: a filtered synth pluck that walks through the chord every 3 steps, left and right by turns. It plays where there is room for it.
// - Bowed vibraphone bars in the intro, the breakdown and the end. Brushes stirred and tapped on a skin. Roll: soft sticks on a floor drum, closing up.
//   Throw: a cross stick whose echoes cross.
import { CH, INST_TYPE, LIMITS } from "../web/src/contract.gen.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { channelId } from "../web/src/model/params.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";
import { add, filter, finish, Rng, room, SR, warm, wow, type Audio } from "../tools/instruments/dsp.ts";
import { planKit, strum, type Kit } from "../tools/instruments/kit.ts";
import { kick, type Struck } from "../tools/instruments/models.ts";
import { BANKS, bright, brushStir, closedHat, damped, kickDrum, malletTom, played, shakerStroke, sideStick, snareBrush, snareDrum, swelled, under } from "../tools/instruments/recorded.ts";
import { HASHES } from "./samples/glass-meridian.ts";
import { barLanes, chSpec, db, dbv, fx, inRange, put } from "../web/src/model/songKit.ts";

const BARS = 208, LAST = 205; // the last chord, then its tail
const CHANNEL_COUNT = 21, INSTRUMENT_SLOTS = 26;
const KICK = 0, SNARE = 1, SNARE_BODY = 2, SNARE_AIR = 3, HAT = 4, SHAKER = 5, FILL = 6, ROLL = 7, AIR = 8, FLOOR = 9, THROW = 10, BASS = 11, BASS_TOP = 12, MALLET = 13, MALLET_2 = 14, BOWED = 15, STRINGS = 16, PULSE_L = 17, PULSE_R = 18, HORN = 19, TOMS = 20;
const [I_KICK, I_SNARE, I_CROSS, I_BRUSH, I_GHOST, I_HAT, I_SHAKER, I_TOM_LOW, I_TOM_MID, I_TOM_HIGH, I_PAPER, I_ROLL, I_ROLL_TAIL, I_BASS, I_BASS_TOP, I_MALLET, I_LAST, I_BOWED, I_STRINGS, I_PULSE, I_HORN, I_STIR, I_FLOOR] = Array.from({ length: 23 }, (_, i) => i + 1);
const NOTE_OFF = 254, TICKS = 12;

type Part = (p: Pattern, b: number, o: number) => void;
const any = (b: number, ...ranges: [number, number][]) => ranges.some(([a, z]) => inRange(b, a, z));
/** Let this hit go after so many steps. A gate holds 255 ticks at most, which is 21 steps. */
const gate = (steps: number) => { if (steps * TICKS > 255) throw new Error(`glass-meridian: a gate of ${steps} steps is too long`); return { fx1c: fx("G"), fx1p: Math.max(1, Math.round(steps * TICKS)) }; };
/** The row and fine offset of a step that need not be whole. */
const fine = (o: number, step: number) => { const row = Math.round(step); return { row: o + row - 1, micro: Math.round((step - row) * 96) }; };
/** The bar in the 8-bar cycle, 1 to 8. */
const cyc = (b: number) => ((b - 1) % 8) + 1;
const half = (b: number) => ((b - 1) % 4) + 1;

// ------------------------------------------------------------------ where each part plays

const drumsOn = (b: number) => any(b, [33, 46], [49, 94], [97, 112], [137, 166], [169, 184]);
const peak = (b: number) => inRange(b, 137, 166);
const hatsOn = (b: number) => any(b, [65, 94], [97, 112], [137, 166]);
const shakerOn = (b: number) => inRange(b, 153, 166);
/** All the toms, and where only their firm strokes are there. */
const tomsFull = (b: number) => any(b, [33, 46], [65, 80], [97, 112], [137, 166], [169, 176]);
const tomsThin = (b: number) => any(b, [17, 32], [49, 64], [81, 94], [129, 134], [177, 184]);
const airOn = (b: number) => any(b, [1, 16], [113, 128]);
const bassOn = (b: number) => any(b, [49, 94], [97, 112], [137, 166]);
const tuneOn = (b: number) => any(b, [17, 80], [97, 128], [137, 166], [169, 184]);
/** Far away, the second bar of each phrase keeps only its first note. */
const tuneFar = (b: number) => any(b, [17, 32], [113, 128]);
/** The horn, and the bar in which its 16 bars start. */
const hornFrom = (b: number) => (inRange(b, 81, 94) ? 81 : inRange(b, 153, 166) ? 153 : 0);
const stringsOn = (b: number) => any(b, [9, 46], [49, 94], [105, 166], [169, 204]);
const pulseOn = (b: number) => any(b, [1, 32], [81, 94], [97, 136], [169, 204]);
const bowedOn = (b: number) => any(b, [1, 16], [113, 128], [185, 204]);

// ------------------------------------------------------------------ harmony

/** Bm, Em9 without its third, Em7, F#m, two bars each: the strings' notes from the bass up. The upper notes hardly move. */
const CHORDS = [[47, 54, 59, 62, 66], [40, 52, 59, 62, 66], [40, 55, 59, 62, 64], [42, 54, 57, 61, 66]];
/** The same chords as the pulse walks them. */
const WALK = [[47, 54, 59, 62], [52, 59, 62, 66], [52, 55, 59, 64], [54, 57, 61, 59]];
/** B1, E2, E2, F#2: none is under 60 Hz. */
const ROOTS = [35, 40, 40, 42];
/** Which chord a bar has. The last one is home. */
const at = (b: number) => (b === LAST ? 0 : (cyc(b) - 1) >> 1);
/** The song's chords, one per shape. */
const SHAPES: number[][] = [];
const chord = (notes: number[]) => {
  const shape = notes.map((n) => n - notes[0]); let i = SHAPES.findIndex((x) => x.join() === shape.join());
  if (i < 0) i = SHAPES.push(shape) - 1;
  if (i >= LIMITS.songChords) throw new Error("too many chord shapes: another one would play the wrong notes");
  return { note: notes[0], flags: FLAG_SONG_CHORD, chord: i };
};

// ------------------------------------------------------------------ the tune

/**
 * [bar of 16, step, note, dB]. In the first bar of each chord three notes climb, on 1, 7 and 11, and in its second bar one or two fall.
 * F#3 B3 D4 | C#4 B3, F#3 B3 E4 | D4 A3, G3 B3 E4 | D4 B3, F#3 A3 C#4 | B3. The second time the third phrase reaches F#4, the highest note,
 * and the last one falls, C#4 A3 F#3, and rests on B3.
 */
const TUNE: number[][] = [
  [1, 1, 54, -2], [1, 7, 59, -3], [1, 11, 62, 0], [2, 1, 61, -3], [2, 7, 59, -2],
  [3, 1, 54, -2], [3, 7, 59, -3], [3, 11, 64, 0], [4, 1, 62, -2], [4, 7, 57, -3],
  [5, 1, 55, -2], [5, 7, 59, -3], [5, 11, 64, 0], [6, 1, 62, -2], [6, 7, 59, -4],
  [7, 1, 54, -2], [7, 7, 57, -3], [7, 11, 61, 0], [8, 1, 59, -2],
  [9, 1, 54, -2], [9, 7, 59, -3], [9, 11, 62, 0], [10, 1, 61, -3], [10, 7, 59, -2], [10, 13, 57, -6],
  [11, 1, 54, -2], [11, 7, 59, -3], [11, 11, 64, 0], [12, 1, 62, -2], [12, 7, 57, -3],
  [13, 1, 55, -2], [13, 7, 59, -3], [13, 11, 66, 0], [14, 1, 64, -2], [14, 7, 62, -3],
  [15, 1, 61, -1], [15, 7, 57, -3], [15, 11, 54, -2], [16, 5, 59, -2],
];
/** The bar of the tune. The breakdown is 24 bars long, so the peak starts it again 8 bars early. */
const tuneBar = (b: number) => ((b - (b >= 137 ? 9 : 1)) % 16) + 1;
/** The second player's note: the chord's nearest note at least a third under the tune. */
const lower = (n: number, i: number) => { for (let k = n - 3; ; k--) if (CHORDS[i].some((x) => (x - k) % 12 === 0)) return k; };
const mallets: Part = (p, b, o) => {
  if (b === LAST) {
    for (const ch of [MALLET_2, HORN]) put(p, o, ch, { note: NOTE_OFF });
    put(p, o, MALLET, { ...chord([47, 54, 59, 62, 66]), inst: I_LAST, vol: 64 });
  }
  if (!tuneOn(b)) return;
  // Far away the second bar of a phrase keeps only its first note. At the end the tune loses its notes: first the ones that fall, then all but the first of each phrase.
  const plays = ([bar, s]: number[]) => !(tuneFar(b) && bar % 2 === 0 && s > 1) && !(b >= 169 && (bar % 2 === 0 || (b >= 177 && s > 1)));
  // The two channels take turns, by the notes that sound in this pass of the tune, so that each note rings under the next one.
  let turn = TUNE.filter((x) => x[0] < tuneBar(b) && plays(x)).length;
  TUNE.forEach((x, k) => {
    const [bar, s, note, v] = x;
    if (bar !== tuneBar(b) || !plays(x)) return;
    // The second player joins on the third note of each phrase, but not where the horn plays under the tune.
    const both = s === 11 && b >= 49 && b < 169 && !hornFrom(b), late = [0, 4, 2, 6, 1][k % 5];
    put(p, o + s - 1, turn++ % 2 ? MALLET_2 : MALLET, { ...(both ? chord([lower(note, at(b)), note]) : { note }), inst: I_MALLET, vol: dbv(v), micro: late });
  });
};
const bowedBars: Part = (p, b, o) => {
  if ((bowedOn(b) && b % 2) || b === LAST) put(p, o, BOWED, { note: b === LAST ? 59 : CHORDS[at(b)][1], inst: I_BOWED, vol: dbv(-2) });
};

// ------------------------------------------------------------------ bass, strings, horn, pulse

const bass: Part = (p, b, o) => {
  // It plays with the kicks on 1 and 7, and strikes again each time, so the sine always meets the kick in the same phase.
  const hits = b === LAST ? [[1, -3, 21]] : !bassOn(b) ? [] : b % 2 ? [[1, 0, 15.5]] : [[1, 0, 5.5], [7, -1, 7.5]];
  for (const [s, v, steps] of hits) for (const [ch, inst, up] of [[BASS, I_BASS, 0], [BASS_TOP, I_BASS_TOP, 12]]) put(p, o + s - 1, ch, { note: ROOTS[at(b)] + up, inst, vol: dbv(v), ...gate(steps) });
};
const strings: Part = (p, b, o) => {
  if ((stringsOn(b) && b % 2) || b === LAST) put(p, o, STRINGS, { ...chord(CHORDS[at(b)]), inst: I_STRINGS, vol: 64 });
  // A chord is two bars long, which is more than a gate can hold.
  if (stringsOn(b) && b % 2 === 0) put(p, o + 15, STRINGS, { note: NOTE_OFF });
};
/** The horn: the notes of each bar of the cycle of 8, the first time and the second. One note is a whole bar, two are half a bar each. It plays 14 bars, so the last two of the second cycle are for a longer section. */
const HORN_LINE = [[[54], [59], [62], [57], [59], [55], [57], [54]], [[54], [59], [64], [62], [64], [62, 59], [61], [54]]];
const horn: Part = (p, b, o) => {
  const from = hornFrom(b);
  if (!from) return;
  const notes = HORN_LINE[Math.floor((b - from) / 8) % 2][cyc(b) - 1];
  notes.forEach((note, i) => put(p, o + 8 * i, HORN, { note, inst: I_HORN, vol: dbv(-i), ...gate(notes.length > 1 ? 7.7 : 15.5) }));
};
/** A note every 3 steps, up and down the chord's four notes, and from the start again where the chord changes. Its accents go round in six notes. */
const pulse: Part = (p, b, o) => {
  if (!pulseOn(b)) return;
  const from = b % 2 ? 0 : 16;
  for (let s = 0; s < 16; s++) {
    if ((from + s) % 3) continue;
    const i = (from + s) / 3;
    put(p, o + s, i % 2 ? PULSE_R : PULSE_L, { note: WALK[at(b)][[0, 1, 2, 3, 2, 1][i % 6]], inst: I_PULSE, vol: dbv([-2, -6, -4, -1, -7, -4][i % 6]), ...gate(2.4) });
  }
};

// ------------------------------------------------------------------ drums

/** The drum, a cross stick and a brush together. */
const snare = (p: Pattern, row: number, v = 0) => {
  put(p, row, SNARE, { note: 60, inst: I_SNARE, vol: dbv(v) });
  put(p, row, SNARE_BODY, { note: 60, inst: I_CROSS, vol: dbv(v) });
  put(p, row, SNARE_AIR, { note: 60, inst: I_BRUSH, vol: dbv(v) });
};
/** In odd and even bars. The ones on 4 and 15 are soft, and lead to the next hit. */
const KICKS = [[1, 4], [1, 7, 15]];
/** [step, dB], in odd and even bars. */
const HATS = [[[3, -5], [7, -8], [13, -1], [15, -7]], [[3, -6], [5, -1], [11, -6], [13, -3]]];
/** Soft brushes on the snare, for the space between. */
const GHOSTS = [[[14, -7]], [[6, -6], [12, -9]]];
/** The toms, in odd and even bars: [step, tom, dB]. None is on a kick or on the snare. */
const TOM_INST = [I_TOM_LOW, I_TOM_MID, I_TOM_HIGH];
const TOM_HITS = [[[6, 1, -5], [7, 0, 0], [12, 1, -6], [14, 0, -2], [15, 2, -5]], [[4, 0, -2], [11, 1, -5], [12, 0, -1], [14, 2, -4]]];
const drums: Part = (p, b, o) => {
  const main = drumsOn(b), pair = (b - 1) % 2, filling = b in FILLS;
  if (!filling && (tomsFull(b) || tomsThin(b))) for (const [s, tom, v] of TOM_HITS[pair]) if (tomsFull(b) || v >= -2) put(p, o + s - 1, TOMS, { note: 60, inst: TOM_INST[tom], vol: dbv(v), ...gate(2.7) });
  if (!main) return;
  if (hatsOn(b)) for (const [s, v] of HATS[pair]) put(p, o + s - 1, HAT, { note: 60, inst: I_HAT, vol: dbv(v), ...gate(1.5) });
  for (const s of KICKS[pair]) if (!filling || s < 9) put(p, o + s - 1, KICK, { note: 33, inst: I_KICK, vol: s === 4 || s === 15 ? dbv(-4) : 64, ...gate(2.2) });
  snare(p, o + 8);
  if (!filling) for (const [s, v] of GHOSTS[pair]) put(p, o + s - 1, SNARE_BODY, { note: 60, inst: I_GHOST, vol: dbv(v) });
  if (shakerOn(b)) for (let s = 1; s <= 16; s++) put(p, o + s - 1, SHAKER, { note: 60, inst: I_SHAKER, vol: dbv([-5, -9, 0, -8][(s - 1) % 4]), micro: s % 2 ? 0 : 7, ...gate(0.6) });
};
/** Toms and loose snares in the last bar of a section, in threes: [step, tom, dB] and [step, dB]. A long fill, and a short one. */
const LONG_FILL = { toms: [[8, 2, -4], [11, 1, 0], [14, 0, -1], [16, 0, -3]], paper: [[14, -5], [16, -3]] }, SHORT_FILL = { toms: [[11, 1, -2], [14, 0, 0]], paper: [[16, -7]] };
const FILLS: Record<number, typeof LONG_FILL> = { 80: SHORT_FILL, 112: LONG_FILL, 152: SHORT_FILL, 184: LONG_FILL };
const fills: Part = (p, b, o) => {
  for (const [s, tom, v] of FILLS[b]?.toms ?? []) put(p, o + s - 1, TOMS, { note: 60, inst: TOM_INST[tom], vol: dbv(v), ...gate(2.7) });
  for (const [s, v] of FILLS[b]?.paper ?? []) put(p, o + s - 1, FILL, { note: 45, inst: I_PAPER, vol: dbv(v) });
};
/** Cross sticks whose echoes cross from side to side into an empty bar. */
const accents: Part = (p, b, o) => {
  if ([46, 94, 166, 184].includes(b)) put(p, o + 12, THROW, { note: 48, inst: I_CROSS, vol: 64, ...gate(2.5) });
};
/** A brush stirred where the snare will be, two taps, and the air of the room under them. */
const air: Part = (p, b, o) => {
  if (!airOn(b)) return;
  put(p, o + 8, AIR, { note: 60, inst: I_STIR, vol: 64, ...gate(5) });
  for (const s of [1, 4]) put(p, o + s - 1, AIR, { note: 60, inst: I_GHOST, vol: dbv(s === 1 ? 0 : -4) });
  if (half(b) === 1) put(p, o, FLOOR, { note: 60, inst: I_FLOOR, vol: 64 });
  if (!airOn(b + 1)) put(p, o + 15, FLOOR, { note: NOTE_OFF });
};
/** Soft sticks on a floor drum. The hits close up, 3 steps apart, then 2, then 4/3, and each is louder. The last one rings on. */
const ROLL_STEPS = [1, 4, 7, 9, 11, 12.33, 13.67, 15];
const roll: Part = (p, b, o) => {
  const top = ({ 16: -9, 48: -5, 96: -5, 136: -3, 168: -6 } as Record<number, number>)[b];
  if (top === undefined) return;
  ROLL_STEPS.forEach((s, i) => { const { row, micro } = fine(o, s); put(p, row, ROLL, { note: 48, inst: i === 7 ? I_ROLL_TAIL : I_ROLL, vol: dbv(top - (i === 7 ? 0 : (6 - i) * 3.5)), micro, ...(i === 7 ? gate(21) : {}) }); });
};

const PARTS: Part[] = [drums, fills, accents, air, roll, bass, mallets, bowedBars, strings, horn, pulse];

// ------------------------------------------------------------------ levels

const VOL: Record<number, number> = {
  [KICK]: 0.9, [SNARE]: 0.95, [SNARE_BODY]: 0.8, [SNARE_AIR]: 0.25, [HAT]: 0.6, [SHAKER]: 0.3, [FILL]: 0.7, [ROLL]: 0.45, [AIR]: 0.18, [FLOOR]: 0.7, [THROW]: 1.25,
  [BASS]: 0.5, [BASS_TOP]: 1.35, [MALLET]: 0.8, [MALLET_2]: 0.8, [BOWED]: 0.6, [STRINGS]: 0.62, [PULSE_L]: 1.0, [PULSE_R]: 1.0, [HORN]: 0.7, [TOMS]: 1.0,
};
const songLane = barLanes(BARS);
/** The tune comes nearer over the intro, stands back in the breakdown, and is nearest in the peak. */
const tuneLevel = (b: number) => (b < 33 ? -5 + 0.25 * (b - 17) : inRange(b, 113, 128) ? -1.5 : peak(b) ? 1 : inRange(b, 169, 184) ? -0.4 * (b - 168) : 0);
/** The tape lets less through when the tune is far, and closes at the end. */
const tuneCutoff = (b: number) => (b < 33 ? 900 + 70 * Math.max(0, b - 17) : any(b, [47, 48]) ? 1400 : inRange(b, 113, 128) ? 1500 : peak(b) ? 3600 : inRange(b, 169, 184) ? 2800 - 110 * (b - 168) : 2800);
const tuneEcho = (b: number) => (b < 33 || inRange(b, 113, 128) || inRange(b, 169, 184) ? 0.55 : inRange(b, 97, 112) ? 0.5 : 0.4);
/** The strings are firm but under the tune, and a little lower still under the horn. They are nearest in the breakdown and in the peak. */
const stringsLevel = (b: number) => (b < 17 ? -14 + Math.max(0, b - 9) : b < 33 ? -6 + 0.25 * (b - 17) : hornFrom(b) === 81 ? -2.5 : inRange(b, 113, 136) ? -1.5 : peak(b) ? -1 : b >= 185 && b < LAST ? -2 - 0.2 * (b - 185) : b === LAST ? 0 : -2);
/** The horn leads the first time, and stands under the tune the second. */
const hornLevel = (b: number) => (hornFrom(b) === 153 ? -3 : 0);
/** The pulse leads the breakdown, stands back under the tune and the horn, and drains away at the end. A channel's volume stops at 1.5. */
const pulseLevel = (b: number) => (b <= 16 ? -9 + 0.4 * (b - 1) : b <= 32 ? -4 : inRange(b, 81, 112) ? -3 : inRange(b, 113, 136) ? 3.5 : b >= 185 ? -0.5 * (b - 185) : -3);
/** It opens and closes by itself, over 13 bars. */
const pulseCutoff = (b: number) => 1000 * 2 ** (0.7 * Math.sin((2 * Math.PI * b) / 13));
/** Without the bass, the kick stands back. In the peak it and the bass are firmer. */
const kickLevel = (b: number) => (any(b, [33, 46], [169, 184]) ? -3 : peak(b) ? 0 : -1);
const bassLevel = (b: number) => (peak(b) ? 0 : -1.5);
const tomsLevel = (b: number) => (b < 33 ? -8 + 0.4 * (b - 17) : inRange(b, 129, 134) ? -6 + (b - 129) : peak(b) ? 0 : b >= 169 ? -2 - 0.4 * (b - 169) : -3);

/** The sections, by first bar. A pattern is named after the first section that plays it, with its bar. */
const SECTIONS: [number, string][] = [[1, "intro"], [17, "tune, far"], [33, "drums"], [47, "gap"], [49, "drop 1a"], [65, "drop 1b"], [81, "horn"], [97, "drop 1c"], [113, "break"], [137, "peak a"], [153, "peak b"], [169, "no bass"], [185, "no drums"], [205, "end"]];
const sectionName = (first: number) => `${SECTIONS.filter(([b]) => b <= first).at(-1)![1]} ${first}`;

// ------------------------------------------------------------------ the instruments (tools/instruments)

const STEP = 15 / 172, BAR = 16 * STEP;
/** One wooden room for the mallets, a hall for the strings and a dry room for the drums. */
const STUDIO = { t60: 0.8, size: 4, dark: 2400, seed: 21 }, HALL = { t60: 2.8, size: 13, dark: 2000, seed: 24 }, DRUM_ROOM = { t60: 0.32, size: 3.5, dark: 3200, seed: 29 };
/** Marimba and vibraphone, two players with soft mallets: the wood gives the strike, the metal the ring. The vibraphone's motor turns slowly. */
const ensemble = (notes: Struck, seconds: number, seed: number): Audio => {
  // The second player is a few ms later, and leans on other notes. Its bars end at F3. The lowest notes are the marimba's alone.
  const g = new Rng(seed), metal = played(BANKS.vibesFirm, notes.filter(([n]) => n >= 53).map(([n, late = 0, dB = 0]) => [n, late + 0.004 + 0.007 * g.next(), dB - 2.5 * g.next()]), seconds);
  for (let i = 0; i < metal.l.length; i++) { const w = 2 * Math.PI * 1.7 * (i / SR); metal.l[i] *= 0.85 + 0.15 * Math.sin(w); metal.r[i] *= 0.85 + 0.15 * Math.sin(w + 0.9); }
  return under(played(BANKS.marimba, notes, seconds), metal, -2);
};
/** Worn tape: the pitch drifts, the top is gone and the loud parts are pressed. */
const tape = (a: Audio, seed: number, top = 3000): Audio => warm(filter(wow(a, 9, 2.5, seed), ["lp", top], ["bell", 330, 0.8, -2]), 0.4);
const drum = (a: Audio, wet = -14, grit = 0.2): Audio => finish(warm(room(a, wet, DRUM_ROOM), grit));
const tom = (hz: number, name: string) => ({ name, drum: true, takes: 2, params: { gain: 0.9, release: 0.15 }, make: ({ take }: { take: number }) => drum(filter(malletTom(5, take, 0.9, hz), ["high", 2500, 0.7, -5]), -11, 0.3) });
const kit = (): Kit => ({
  [I_KICK]: { name: "kick", drum: true, layers: [{ from: 0.8, vel: 0.8 }, { from: 0, vel: 0.45 }], params: { gain: 1.71, release: 0.05 }, make: ({ vel, seed }) => drum(under(kick(vel, seed, { hz: 52, fall: [17, 0.066], shell: 0.88, length: 0.26, beater: 0.35, ring: 0.9, seconds: 0.6 }), filter(kickDrum(vel > 0.6 ? 11 : 8, 0, 0.6), ["hp", 220], ["hp", 220], ["high", 1800, 0.7, 2]), vel > 0.6 ? -9 : -13), -17, 0.3) },
  [I_SNARE]: { name: "snare", drum: true, takes: 2, params: { gain: 1.15, release: 0.1 }, make: ({ take }) => drum(filter(snareDrum("center", 8, take, 0.45, -3), ["hp", 130], ["bell", 800, 0.8, 3], ["high", 2400, 0.7, -3]), -12, 0.45) },
  [I_CROSS]: { name: "cross stick", drum: true, params: { gain: 0.62, release: 0.1 }, make: ({ take }) => drum(filter(sideStick(3, take, 0.35), ["bell", 420, 0.9, 7], ["bell", 1000, 0.8, 5], ["high", 2200, 0.7, -8]), -13) },
  [I_BRUSH]: { name: "brush slap", drum: true, takes: 2, params: { gain: 1.1, release: 0.1 }, make: ({ take }) => drum(filter(bright(snareBrush(8, take, 0.4, 0)), ["high", 6000, 0.7, -5]), -12) },
  [I_GHOST]: { name: "brush tap", drum: true, takes: 2, params: { gain: 0.78, release: 0.06 }, make: ({ take }) => drum(filter(bright(snareBrush(4, take, 0.25)), ["high", 6000, 0.7, -4]), -13) },
  [I_HAT]: { name: "hat", drum: true, takes: 2, layers: [{ from: 0.65, vel: 0.65 }, { from: 0, vel: 0.3 }], params: { gain: 1.6, release: 0.04 }, make: ({ vel, take }) => drum(filter(closedHat(vel > 0.5 ? 5 : 3, take, 0.3, -3), ["hp", 500], ["hp", 500], ["lp", 7500]), -14, 0) },
  [I_SHAKER]: { name: "shaker", drum: true, takes: 5, params: { gain: 0.47, release: 0.03 }, make: ({ take }) => drum(filter(shakerStroke(take, 0.2, -3), ["high", 6000, 0.7, -5]), -14, 0) },
  // The toms are tuned to E2, F#2 and B2.
  [I_TOM_LOW]: tom(82.4, "tom low"), [I_TOM_MID]: tom(92.5, "tom middle"), [I_TOM_HIGH]: tom(123.5, "tom high"),
  [I_PAPER]: { name: "loose snare", drum: true, params: { gain: 0.72, release: 0.1 }, make: ({ take }) => drum(filter(bright(under(snareDrum("center", 7, take + 1, 0.5, -4), snareBrush(7, take, 0.5, -4), -4)), ["high", 5000, 0.7, -4]), -12) },
  [I_ROLL]: { name: "floor drum", drum: true, params: { gain: 0.95, release: 0.4 }, make: ({ take }) => drum(malletTom(4, take, 1, 92.5), -9) },
  [I_ROLL_TAIL]: { name: "floor drum last", drum: true, params: { gain: 1.15, release: 0.8 }, make: ({ take }) => finish(room(malletTom(5, take, 2.6, 92.5), -6, { t60: 1.8, size: 9, dark: 2000, seed: 24 }), -3, 0.6) },
  [I_MALLET]: { name: "mallets", width: 1.2, params: { gain: 1.43, release: 0.3 }, make: (h) => { const top = h.notes.length - 1, notes: Struck = h.notes.map((n, i) => [n, i === top ? 0 : 0.012, i === top ? 0 : -5]); return finish(room(tape(damped(under(ensemble(notes, 2.6, h.seed), played(BANKS.vibesHard, notes, 2.6), -10), 0.75), h.seed), -11, STUDIO), -3, 0.5); } },
  [I_LAST]: { name: "last mallets", width: 1.4, params: { gain: 1.14, release: 3 }, make: (h) => finish(room(tape(ensemble(strum(h, 0.03), 8, h.seed), h.seed, 2600), -7, STUDIO), -3, 3) },
  [I_BOWED]: { name: "bowed bar", share: 2, width: 1, params: { gain: 0.71, release: 0.6 }, make: ({ notes, seed }) => finish(room(tape(played(BANKS.vibesBowed, [[notes[0]], [notes[0] + 12, 0, -13]], 3.6), seed, 3600), -5, HALL), -3, 0.8) },
  [I_STRINGS]: { name: "strings and horns", width: 1.5, params: { gain: 1.4, release: 0.5 }, make: (h) => {
    const len = 2 * BAR + 0.6, low: Struck = h.notes.slice(0, 2).map((n, i) => [n, 0, i ? -2 : 0]), high: Struck = h.notes.slice(2).map((n, i) => [n, 0.03 * i, -1 - i]);
    const both = add(swelled(played(BANKS.cellos, low, len), played(BANKS.cellosFirm, low, len), 5), swelled(played(BANKS.violas, high, len), played(BANKS.violasFirm, high, len), 5));
    // Two horns inside the chord, a little behind the bows.
    const inner: Struck = h.notes.slice(1, 3).map((n) => [n, 0.06]);
    add(both, swelled(played(BANKS.hornSoft, inner, len), played(BANKS.hornFirm, inner, len), 5), 0, 1);
    return finish(room(filter(both, ["bell", 300, 0.8, -3], ["high", 2400, 0.7, -4]), -7, HALL), -3, 0.4, 0.05);
  } },
  [I_HORN]: { name: "horn", width: 0.8, params: { gain: 1.2, release: 0.35 }, make: ({ notes: [n] }) => { const len = BAR + 0.5; return finish(room(filter(swelled(played(BANKS.hornSoft, [[n]], len), played(BANKS.hornFirm, [[n]], len), 5), ["high", 3000, 0.7, -3]), -6, HALL), -3, 0.3, 0.04); } },
  [I_STIR]: { name: "brush stirred", drum: true, params: { gain: 1.47, release: 0.08 }, make: ({ take }) => drum(filter(brushStir(take, 0.42), ["high", 6000, 0.7, -4]), -10, 0) },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "glass-meridian", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  SHAPES.length = 0;
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Glass Meridian";
  s.bpm = 172;
  s.ticksPerRow = TICKS;
  s.seed = 21;
  s.globals = newGlobals({
    masterGain: 1.2, masterDrive: 0.05, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.6, limiterReleaseMs: 25,
    // Three-step echoes that cross from side to side, through worn tape.
    delayDivision: 2, delayFeedback: 0.64, delayReturn: 1, delayToReverb: 0.3, delayWow: 0.3, delayFlutter: 0.1, delayDrive: 0.3, delayHp: 300, delayLp: 2000, delayCrossfeed: 1,
    reverbModel: 1, reverbDecaySeconds: 3, reverbDampingHz: 3000, reverbHp: 200, reverbReturn: 1, duckDepth: 0,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  // The air of the room: low, dark and barely there.
  ins(I_FLOOR, INST_TYPE.hat, "air floor", { gain: 0.03, hp: 1000, bp: 2000, bpQ: 0.8, metallic: 0, attack: 0.3, decay: 1, sustain: 1, release: 0.3 });
  ins(I_BASS, INST_TYPE.sub, "sine bass", { gain: 1, glide: 0.02, harmonics: 0.1, harmonic2: 0.16, drive: 0.15, lp: 400, attack: 0.006, decay: 1, sustain: 1, release: 0.03 });
  ins(I_BASS_TOP, INST_TYPE.stab, "bass", { gain: 1.3, oscMix: 0.45, pulseWidth: 0.42, detune: 9, spread: 0, unison: 2, filterCutoff: 220, filterRes: 0.45, filterEnv: 40, filterDecay: 0.16, attack: 0.006, decay: 2.2, sustain: 0.45, release: 0.04 });
  ins(I_PULSE, INST_TYPE.stab, "pulse", { gain: 2, oscMix: 0.85, pulseWidth: 0.46, unison: 2, detune: 7, spread: 0.5, phaseVariation: 1, driftCents: 7, driftRateHz: 0.4, noise: 0.12, noiseGain: 6, filterCutoff: 260, filterRes: 0.5, filterEnv: 24, filterDecay: 0.09, attack: 0.001, decay: 0.3, sustain: 0, release: 0.12 });

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  const pulseMix = { hpHz: 90, delaySend: 0.3, reverbSend: 0.3 }, malletMix = { hpHz: 90, reverbSend: 0.22, delaySend: 0.4 };
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("snare", SNARE, I_SNARE, { reverbSend: 0.08 }), c("cross stick", SNARE_BODY, I_CROSS), c("snare brush", SNARE_AIR, I_BRUSH, { reverbSend: 0.12 }),
    c("hats", HAT, I_HAT, { reverbSend: 0.1 }), c("shaker", SHAKER, I_SHAKER, { pan: 0.15 }), c("fill snare", FILL, I_PAPER, { reverbSend: 0.15 }),
    c("floor drum roll", ROLL, I_ROLL, { reverbSend: 0.3 }), c("brushes", AIR, I_STIR, { pan: -0.1 }),
    c("room air", FLOOR, I_FLOOR, { width: 0.8, widthHz: 1000 }), c("stick throw", THROW, I_CROSS, { pan: -0.45, delaySend: 1 }),
    c("sub", BASS, I_BASS), c("bass", BASS_TOP, I_BASS_TOP, { hpHz: 60 }),
    c("mallets", MALLET, I_MALLET, { ...malletMix, pan: -0.12 }), c("mallets, second hand", MALLET_2, I_MALLET, { ...malletMix, pan: 0.12 }),
    c("bowed bars", BOWED, I_BOWED, { reverbSend: 0.3 }), c("strings and horns", STRINGS, I_STRINGS, { hpHz: 80, reverbSend: 0.25 }),
    c("pulse left", PULSE_L, I_PULSE, { ...pulseMix, pan: -0.35 }), c("pulse right", PULSE_R, I_PULSE, { ...pulseMix, pan: 0.35 }),
    c("horn", HORN, I_HORN, { hpHz: 100, reverbSend: 0.35, delaySend: 0.15 }),
    c("toms", TOMS, I_TOM_LOW, { hpHz: 50, pan: 0.08, reverbSend: 0.14 }),
  ], CHANNEL_COUNT);

  const patterns: Pattern[] = [], seen = new Map<string, number>();
  s.order = [];
  for (let first = 1; first <= BARS; first += 4) {
    const p = newPattern(sectionName(first), CHANNEL_COUNT);
    for (let i = 0; i < 4; i++) for (const part of PARTS) part(p, first + i, i * 16);
    const key = JSON.stringify(p.cells);
    if (!seen.has(key)) { seen.set(key, patterns.length); patterns.push(p); }
    s.order.push(seen.get(key)!);
  }
  if (patterns.length > LIMITS.maxPatterns) throw new Error(`glass-meridian: ${patterns.length} patterns`);
  s.patterns = patterns;
  SHAPES.forEach((intervals, i) => { s.chords[i] = { name: `chord ${i + 1}`, intervals }; });
  const vol = chSpec("volume");
  const level = (ch: number, dB: (b: number) => number, ramp: (b: number) => boolean = () => false) => songLane(channelId(ch, CH.volume), vol, (b) => Math.min(1.5, VOL[ch] * db(dB(b))), ramp);
  const lane = (ch: number, key: "cutoff" | "delaySend", value: (b: number) => number, ramp: (b: number) => boolean = () => false) => songLane(channelId(ch, CH[key]), chSpec(key), value, ramp);
  const tuneRamp = (b: number) => inRange(b, 18, 32) || inRange(b, 170, 184);
  s.songLanes = [
    ...[MALLET, MALLET_2].flatMap((ch) => [level(ch, tuneLevel, tuneRamp), lane(ch, "cutoff", tuneCutoff, tuneRamp), lane(ch, "delaySend", tuneEcho)]),
    level(STRINGS, stringsLevel, (b) => inRange(b, 10, 32) || inRange(b, 186, 204)),
    level(HORN, hornLevel),
    ...[PULSE_L, PULSE_R].flatMap((ch) => [level(ch, pulseLevel, (b) => inRange(b, 2, 16) || b >= 186), lane(ch, "cutoff", pulseCutoff, () => true)]),
    level(AIR, (b) => (b < 13 ? -10 + 0.8 * b : inRange(b, 113, 124) ? b - 125 : 0), (b) => b < 14 || inRange(b, 114, 125)),
    level(KICK, kickLevel), level(BASS, bassLevel), level(BASS_TOP, bassLevel),
    level(TOMS, tomsLevel, (b) => inRange(b, 18, 32) || inRange(b, 130, 134) || inRange(b, 170, 184)),
  ];
  return s;
}
