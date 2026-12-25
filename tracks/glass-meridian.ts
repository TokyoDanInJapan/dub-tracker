// "Glass Meridian": 172 BPM, B minor, 200 bars. An original song in the style of TPP 1 to 13. A mallet ensemble in a wooden room.
// The instruments are modelled (tools/instruments), and only the sine under the bass and the room's quiet air are synth sounds. No recorded audio.
//
// The idea: all but the snare counts in threes and fives. Steps are 16ths from 1.
//   1-32 intro, 33-46 drums without bass, 49-112 first drop, 113-136 breakdown, 137-184 second drop, 185-196 outro, 197-200 last chord.
//   No drums in 47-48, 95-96 and 167-168. The mallets rest in 81-94, where the pad and the arpeggio carry the drop.
// - Mallet chords: marimba and vibraphone together, soft yarn, slow motor. Strikes 3 or 5 eighths apart (steps 1 11 | 1 7 | 1 7 | 1 11,
//   turned round in 97-112, with a third strike in bars 2 and 3 of the second drop).
//   The bass climbs E F# G B for four bars and comes down G F# E B in the next four.
// - Bar partial: a glass bowl struck with each chord, an octave over its lowest note. In bars 1-8 and the breakdown, vibraphone bars played with a bow.
// - Kick: a felt beater. Now 1 3 7 9 | 5 11: a row of four (5 11 | 1 7) crossed by a pair (3 9), 6 steps apart under a backbeat.
// - Snare: a wooden drum with a cross stick and a brush on top. Ghost notes with brushes. Fills: a tom and loose snares.
// - Hats and shaker: small dark hats, and seeds in a gourd with an accent on every third step, in line with four of the six kicks.
// - Bass: a held sine that slides late, under a plucked double bass that strikes every note.
// - Arpeggio: nylon guitar, one string left and one right, in cells of 6 steps with a 3-step echo that crosses. In bars 1-16 the thumb plays its left notes an octave lower.
// - Answer: a dark clarinet, on 9ths and 11ths.
// - Pad: violas and cellos in a hall, on the three notes that all the chords share, with a 3-step pulse. It opens every 4 bars.
// - Reversed swells: the mallets turned round, three beats long.
// - Air puffs: brushes stirred and tapped on a skin. Roll: soft sticks on a floor drum, closing up. Throw: a cross stick whose echoes cross.
import { CH, INST_TYPE } from "../web/src/contract.gen.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { channelId } from "../web/src/model/params.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";
import { add, audio, Biquad, finish, midiHz, ring, Rng, room, SR, warm, type Audio } from "../tools/instruments/dsp.ts";
import { planKit, strum, type Kit } from "../tools/instruments/kit.ts";
import { bars, bowed, cymbal, hat, kick, plucked, rim, shaker, snare as snareDrum, tom, wind, type Struck } from "../tools/instruments/models.ts";
import { HASHES } from "./samples/glass-meridian.ts";
import { barLanes, chSpec, db, dbv, fx, inRange, put } from "../web/src/model/songKit.ts";

const BARS = 200, LAST = 197; // the last chord, then its tail
const CHANNEL_COUNT = 20, INSTRUMENT_SLOTS = 26;
const KICK = 0, SNARE = 1, SNARE_BODY = 2, SNARE_AIR = 3, HAT = 4, SHAKER = 5, FILL = 6, ROLL = 7, AIR = 8, WASH = 9, THROW = 10, BASS = 11, BASS_TOP = 12, MALLET = 13, BAR_TONE = 14, REV = 15, PAD = 16, ARP_L = 17, ARP_R = 18, ANSWER = 19;
const [I_KICK, I_SNARE, I_CROSS, I_BRUSH, I_GHOST, I_HAT, I_OPEN, I_SHAKER, I_TOM, I_PAPER, I_ROLL, I_ROLL_TAIL, I_CRASH, I_BASS, I_BASS_TOP, I_MALLET, I_LAST, I_GLASS, I_BOWED, I_REV, I_PAD, I_THUMB, I_ARP, I_ANSWER, I_STIR, I_FLOOR] = Array.from({ length: 26 }, (_, i) => i + 1);
const NOTE_OFF = 254, TICKS = 12;

type Part = (p: Pattern, b: number, o: number) => void;
const any = (b: number, ...ranges: [number, number][]) => ranges.some(([a, z]) => inRange(b, a, z));
const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
/** Glide to this note without a new attack. */
const slide = (steps: number) => ({ fx1c: fx("N"), fx1p: Math.max(1, Math.round(steps * TICKS)) });
/** The row and fine offset of a step that need not be whole. */
const fine = (o: number, step: number) => { const row = Math.round(step); return { row: o + row - 1, micro: Math.round((step - row) * 96) }; };
/** The bar in the 8-bar cycle, 1 to 8, and in its 4-bar half. */
const cyc = (b: number) => ((b - 1) % 8) + 1;
const half = (b: number) => ((b - 1) % 4) + 1;

// ------------------------------------------------------------------ where each part plays

const drumsOn = (b: number) => any(b, [33, 46], [49, 94], [97, 112], [137, 166], [169, 192]);
/** The thin loop: hats alone, quieter. */
const loopOn = (b: number) => any(b, [17, 32], [129, 134]);
const shakerOn = (b: number) => any(b, [65, 94], [97, 112], [137, 166], [169, 184]);
const airOn = (b: number) => any(b, [1, 16], [113, 128]);
const bassOn = (b: number) => any(b, [49, 112], [137, 166], [169, 184]);
const malletsOn = (b: number) => any(b, [9, 80], [95, 196]);
const arpOn = (b: number) => any(b, [1, 32], [47, 48], [81, 136], [153, 198]);
const answerOn = (b: number) => any(b, [33, 46], [65, 80], [97, 112], [113, 128], [153, 166], [169, 184]);
/** The pad stops half a bar before a new section, so that its release holds no voices there. */
const padOn = (b: number) => any(b, [17, 32], [81, 96], [113, 136], [167, 168], [185, 196]);
const swellOn = (b: number) => any(b, [9, 32], [49, 64], [97, 135], [169, 184], [193, 196]);
const secondDrop = (b: number) => inRange(b, 137, 196);
const breakdown = (b: number) => inRange(b, 113, 136);

// ------------------------------------------------------------------ harmony

const E3 = 52, FS3 = 54, G3 = 55, A3 = 57, B3 = 59, CS4 = 61, D4 = 62, E4 = 64, FS4 = 66, A4 = 69, B4 = 71, CS5 = 73, D5 = 74, E5 = 76, FS5 = 78, A5 = 81, B5 = 83;
/** Each chord without its root, which is in the bass: a low voicing, then a high one. */
const CHORDS: { name: string; notes: number[] }[] = [
  { name: "Em9", notes: [E3, G3, D4, FS4, B4] }, { name: "Em9 high", notes: [G3, D4, E4, B4, FS5] },
  { name: "F#m11", notes: [E3, A3, CS4, E4, B4] }, { name: "F#m11 high", notes: [A3, CS4, E4, B4, E5] },
  { name: "Gmaj9", notes: [G3, D4, FS4, A4, B4] }, { name: "Gmaj9 high", notes: [G3, B3, FS4, A4, D5] },
  { name: "Bm11", notes: [FS3, A3, D4, E4, CS5] }, { name: "Bm11 high", notes: [FS3, D4, A4, CS5, E5] },
];
const EM = 0, FSM = 2, GM = 4, BM = 6, HIGH = 1;
/** Song chords after the eight above. */
const PAD_CHORD = 8, SWELL_1 = 9, SWELL_3 = 10, LAST_CHORD = 11;
const chord = (note: number, i: number) => ({ note, chord: i, flags: FLAG_SONG_CHORD });

/** The chord of each bar, and the one that the last strike of the half takes early from the next half. */
const HALF_A = [EM, FSM, GM, BM, GM], HALF_B = [GM, FSM, EM, BM, EM];
/** The second drop turns the halves round. */
const isA = (b: number) => secondDrop(b) === cyc(b) > 4;

// ------------------------------------------------------------------ mallets

/** Each bar has a strike on 1 and a lighter one 10 or 6 steps later: [step, steps to the next]. The second drop adds a third where there is room. */
type Strike = [step: number, steps: number];
const STRIKES: Strike[][] = [[[1, 10], [11, 6]], [[1, 6], [7, 10]], [[1, 6], [7, 10]], [[1, 10], [11, 6]]];
/** Bars 97-112 turn the bars' two rhythms round. */
const STRIKES_TURNED: Strike[][] = [STRIKES[1], STRIKES[0], STRIKES[0], STRIKES[1]];
const STRIKES_2: Strike[][] = [[[1, 10], [11, 6]], [[1, 6], [7, 6], [13, 4]], [[1, 6], [7, 6], [13, 4]], [[1, 10], [11, 6]]];
/** The level of the strikes in a bar, in dB. */
const STRIKE_DB = [0, -4, -7];
/** A chord ends this much of a step before the next strike, so that the two never hold voices together. */
const LIFT = 0.25;
const mallets: Part = (p, b, o) => {
  if (b === LAST) {
    put(p, o, MALLET, { ...chord(E3, LAST_CHORD), inst: I_LAST, vol: 64 });
    put(p, o, BAR_TONE, { note: E3, inst: I_BOWED, vol: 64 });
  }
  if (b <= 8 && b % 2) put(p, o, BAR_TONE, { note: CHORDS[HALF_A[half(b) - 1]].notes[0], inst: I_BOWED, vol: dbv(-2) });
  if (!malletsOn(b)) return;
  if (breakdown(b)) { // Half the rate: one chord in two bars, let go just before the next.
    const c = cyc(b), i = (c <= 4 ? HALF_A[0 + (c - 1) / 2] : [GM, BM][(c - 5) / 2]) + (c > 4 ? HIGH : 0);
    if (b % 2) { put(p, o, MALLET, { ...chord(CHORDS[i].notes[0], i), inst: I_MALLET, vol: 64 }); put(p, o, BAR_TONE, { note: CHORDS[i].notes[0], inst: I_BOWED, vol: dbv(-3) }); }
    else put(p, o + 15, MALLET, { note: NOTE_OFF, micro: 48 });
    return;
  }
  const bar = half(b) - 1, line = isA(b) ? HALF_A : HALF_B;
  // Bars 65-80 turn the voicings round: high on 1, low after it.
  const highFirst = inRange(b, 65, 80) || inRange(b, 153, 166);
  (inRange(b, 137, 184) ? STRIKES_2 : inRange(b, 97, 112) ? STRIKES_TURNED : STRIKES)[bar].forEach(([step, steps], n) => {
    const root = bar === 3 && n === 1 ? line[4] : line[bar], i = root + ((n === 1) !== highFirst ? HIGH : 0);
    put(p, o + step - 1, MALLET, { ...chord(CHORDS[i].notes[0], i), inst: I_MALLET, vol: dbv(STRIKE_DB[n]), ...gate(steps - LIFT) });
    if (n < 2) put(p, o + step - 1, BAR_TONE, { note: CHORDS[i].notes[0], inst: I_GLASS, vol: dbv(STRIKE_DB[n] - n), ...gate(steps - LIFT) });
  });
};

/** Three notes played backwards into bars 1 and 3 of a half, on notes that both chords hold. The sample ends with its strike, where the next one falls. */
const SWELL_STEPS = 11.67;
const reversed: Part = (p, b, o) => {
  const into = half(b) === 4 ? SWELL_1 : half(b) === 2 ? SWELL_3 : 0;
  if (!swellOn(b) || !into || (breakdown(b) && half(b) === 2)) return;
  put(p, o + 4, REV, { ...chord(into === SWELL_1 ? E4 : B3, into), inst: I_REV, vol: 64, ...gate(SWELL_STEPS) });
};

// ------------------------------------------------------------------ bass

const E1 = 28, FS1 = 30, G1 = 31, A1 = 33, B1 = 35;
/** [bar of the half, step, note, steps to glide]: up in the first half, down in the second. */
const BASS_A = [[1, 1, E1, 0.5], [2, 1, FS1, 0.5], [3, 1, G1, 0.5], [4, 1, B1, 0.5]];
const BASS_B = [[1, 1, G1, 0.5], [2, 1, FS1, 0.5], [3, 1, E1, 0.5], [4, 1, B1, 0.5], [4, 11, A1, 2]];
const bass: Part = (p, b, o) => {
  if (b === LAST) for (const [ch, inst] of [[BASS, I_BASS], [BASS_TOP, I_BASS_TOP]]) put(p, o, ch, { note: E1, inst, vol: dbv(-3), ...gate(21) });
  if (!bassOn(b)) { if (bassOn(b - 1) && half(b) !== 1) for (const ch of [BASS, BASS_TOP]) put(p, o, ch, { note: NOTE_OFF }); return; }
  for (const [hb, s, note, glide] of isA(b) ? BASS_A : BASS_B) if (hb === half(b)) for (const [ch, inst] of [[BASS, I_BASS], [BASS_TOP, I_BASS_TOP]]) {
    // Each half strikes its first note again, so the sine always meets the kick in the same phase.
    if (hb === 1 && s === 1) put(p, o, ch, { note, inst, vol: 64 });
    else if (ch === BASS) put(p, o + s - 1, ch, { note, ...slide(glide) });
    else put(p, o + s - 1, ch, { note, inst, vol: dbv(-1.5) }); // the double bass plucks what the sine slides to
  }
  if (half(b) === 4) for (const ch of [BASS, BASS_TOP]) put(p, o + 15, ch, { note: NOTE_OFF, micro: 40 });
};

// ------------------------------------------------------------------ arpeggio

/** Cells of 6 steps with notes on the first and third, so that the 3-step echo falls between them. 0 is a rest, where the echo is alone.
 *  Four neighbours that fit every chord. Each keeps its side: E5 and A5 left, F#5 and B5 right. */
const ARP_1 = [[B5, FS5], [A5, FS5], [B5, E5], [A5, 0], [FS5, B5], [A5, FS5], [E5, A5], [B5, 0], [A5, FS5], [B5, E5], [FS5, 0]];
const ARP_2 = [[A5, E5], [B5, FS5], [A5, 0], [FS5, A5], [B5, E5], [0, FS5], [A5, B5], [FS5, 0], [E5, A5], [B5, FS5], [A5, 0]];
const arp: Part = (p, b, o) => {
  if (!arpOn(b)) return;
  for (let s = 0; s < 16; s += 2) {
    const t = (half(b) - 1) * 16 + s, cell = Math.floor(t / 6), place = (t % 6) / 2, note = place < 2 && (cyc(b) > 4 ? ARP_2 : ARP_1)[cell][place];
    if (!note) continue;
    // Written high, played an octave lower, and by the thumb another one lower while the guitar is nearly alone. No two notes are equally loud or quite in time.
    const left = note === E5 || note === A5, low = left && b <= 16, k = (cyc(b) * 16 + s) * 7 + note, uneven = [-1.6, 0.4, -0.6, 1, -2.4, 0, -1][k % 7], late = [2, 7, 0, 5, 9, 3][(k >> 1) % 6];
    put(p, o + s, left ? ARP_L : ARP_R, { note: note - (low ? 24 : 12), inst: low ? I_THUMB : I_ARP, vol: dbv((place ? -4 : [0, -2, -1][cell % 3]) + uneven - 1), micro: late, ...gate(left ? 8 : 6) });
  }
};

// ------------------------------------------------------------------ answer and pad

/** [bar of the half, step, note, steps, dB]. The breakdown holds G where the drops have F#m, so there it takes D5 for C#5. */
const ANSWER_A = [[1, 11, FS4, 9, -2], [2, 8, E4, 5, -4], [4, 3, CS5, 4, 0], [4, 10, B4, 6, -4]];
const ANSWER_B = [[1, 7, A4, 5, -3], [2, 3, CS5, 13, 0], [3, 7, B4, 4, -4], [4, 7, E5, 3, -3], [4, 11, B4, 12, 0]];
const answer: Part = (p, b, o) => {
  if (!answerOn(b)) return;
  for (const [hb, s, note, steps, v] of isA(b) ? ANSWER_A : ANSWER_B)
    if (hb === half(b)) put(p, o + s - 1, ANSWER, { note: breakdown(b) && hb === 2 && note === CS5 ? D5 : note, inst: I_ANSWER, vol: dbv(v), ...gate(steps) });
};
const pad: Part = (p, b, o) => {
  if (b === LAST) put(p, o, PAD, { note: NOTE_OFF });
  if (!padOn(b)) return;
  // New bows every 4 bars, over the end of the old ones.
  if (half(b) === 1 || !padOn(b - 1)) put(p, o, PAD, { ...chord(FS3, PAD_CHORD), inst: I_PAD, vol: 64 });
  if (!padOn(b + 1) && b !== 32 && b !== 196) put(p, o + 8, PAD, { note: NOTE_OFF });
};

// ------------------------------------------------------------------ drums

/** The drum, a cross stick and a brush together. */
const snare = (p: Pattern, row: number, v = 0) => {
  put(p, row, SNARE, { note: 60, inst: I_SNARE, vol: dbv(v) });
  put(p, row, SNARE_BODY, { note: 60, inst: I_CROSS, vol: dbv(v) });
  put(p, row, SNARE_AIR, { note: 60, inst: I_BRUSH, vol: dbv(v) });
};
/** Sixes in two rows that cross: 5 11, then 1 7 of the next pair of bars, and 3 9. The kick under the snare on 5 is softer, to leave the snare its top. */
const KICKS = [[1, 3, 7, 9], [5, 11]];
/** [step, dB], in odd and even bars. */
const HATS = [[[3, -4], [7, -5], [9, -1], [12, -8], [15, 0]], [[1, -3], [6, -8], [7, -4], [11, -2], [15, 0]]];
/** Soft brushes on the snare, for the space between. */
const GHOSTS = [[[16, -17]], [[8, -14], [11, -19]]];
const drums: Part = (p, b, o) => {
  const main = drumsOn(b), pair = (b - 1) % 2;
  if (!main && !loopOn(b)) return;
  for (const [s, v] of HATS[pair]) put(p, o + s - 1, HAT, { note: 60, inst: I_HAT, vol: dbv(main ? v : v - 8), ...gate(1.5) });
  if (pair) put(p, o + 8, HAT, { note: 60, inst: I_OPEN, vol: dbv(main ? -3 : -11), ...gate(2) });
  if (!main) return;
  const filling = b in FILLS;
  for (const s of KICKS[pair]) if (!filling || s < 9) put(p, o + s - 1, KICK, { note: 33, inst: I_KICK, vol: s === 5 ? dbv(-4) : 64, ...gate(2.2) });
  for (const s of [5, 13]) snare(p, o + s - 1);
  if (!filling) for (const [s, v] of GHOSTS[pair]) put(p, o + s - 1, SNARE_BODY, { note: 60, inst: I_GHOST, vol: dbv(v + 10) });
  if (shakerOn(b)) for (let s = 1; s <= 16; s++) put(p, o + s - 1, SHAKER, { note: 60, inst: I_SHAKER, vol: dbv([-8, -5, 0][(pair * 16 + s - 1) % 3]), micro: s % 2 ? 0 : 7, ...gate(0.6) });
};
/** Toms and loose snares in the last bar of a section, in threes: [step, dB]. A long fill, and a short one. */
const LONG_FILL = { toms: [[8, -4], [11, 0], [14, -3]], paper: [[14, -5], [16, -3]] }, SHORT_FILL = { toms: [[11, -2]], paper: [[14, -4], [16, -7]] };
const FILLS: Record<number, typeof LONG_FILL> = { 80: SHORT_FILL, 112: LONG_FILL, 184: LONG_FILL };
const fills: Part = (p, b, o) => {
  for (const [s, v] of FILLS[b]?.toms ?? []) put(p, o + s - 1, KICK, { note: 47, inst: I_TOM, vol: dbv(v), ...gate(2.7) });
  for (const [s, v] of FILLS[b]?.paper ?? []) put(p, o + s - 1, FILL, { note: 45, inst: I_PAPER, vol: dbv(v) });
};
/** Cross sticks whose echoes cross from side to side into an empty bar, and the crashes, which swell from the last step before a section. */
const accents: Part = (p, b, o) => {
  if ([46, 94, 166, 192].includes(b)) put(p, o + 12, THROW, { note: 48, inst: I_CROSS, vol: 64, ...gate(2.5) });
  if ([48, 96, 136, 168].includes(b)) put(p, o + 15, WASH, { note: 60, inst: I_CRASH, vol: 64 });
};
/** A brush stirred on beats 2 and 4, taps in threes, and the air of the room under them. */
const air: Part = (p, b, o) => {
  if (!airOn(b)) return;
  for (const s of [5, 13]) put(p, o + s - 1, AIR, { note: 60, inst: I_STIR, vol: 64, ...gate(5) });
  for (const s of [1, 4, 10]) put(p, o + s - 1, AIR, { note: 60, inst: I_GHOST, vol: dbv(s === 1 ? 0 : -4) });
  if (half(b) === 1) put(p, o, WASH, { note: 60, inst: I_FLOOR, vol: 64 });
  if (!airOn(b + 1)) put(p, o + 15, WASH, { note: NOTE_OFF });
};
/** Soft sticks on a floor drum. The hits close up, 3 steps apart, then 2, then 4/3, and each is louder. The last one rings on. */
const ROLL_STEPS = [1, 4, 7, 9, 11, 12.33, 13.67, 15];
const roll: Part = (p, b, o) => {
  const top = ({ 16: -9, 48: -5, 96: -5, 136: -5, 168: -5 } as Record<number, number>)[b];
  if (top === undefined) return;
  ROLL_STEPS.forEach((s, i) => { const { row, micro } = fine(o, s); put(p, row, ROLL, { note: 48, inst: i === 7 ? I_ROLL_TAIL : I_ROLL, vol: dbv(top - (i === 7 ? 0 : (6 - i) * 3.5)), micro, ...(i === 7 ? gate(21) : {}) }); });
};

const PARTS: Part[] = [drums, fills, accents, air, roll, bass, mallets, reversed, arp, answer, pad];

// ------------------------------------------------------------------ levels

const VOL: Record<number, number> = {
  [KICK]: 0.9, [SNARE]: 1, [SNARE_BODY]: 0.8, [SNARE_AIR]: 0.3, [HAT]: 0.95, [SHAKER]: 0.21, [FILL]: 0.8, [ROLL]: 0.42, [AIR]: 0.18, [WASH]: 0.7, [THROW]: 1.25,
  [BASS]: 0.29, [BASS_TOP]: 0.56, [MALLET]: 0.95, [BAR_TONE]: 0.32, [REV]: 1.1, [PAD]: 0.45, [ARP_L]: 0.46, [ARP_R]: 0.38, [ANSWER]: 0.6,
};
const songLane = barLanes(BARS);
/** The mallets' low-pass: opening over the intro, darker where the arpeggio leads. */
const malletLevel = (b: number) => (b < 17 ? -4 + 0.375 * Math.max(0, b - 9) : b < 33 ? -1 : inRange(b, 129, 136) ? 2 : 0);
/** The swells stand back where there are no drums. */
const swellLevel = (b: number) => (any(b, [1, 32], [113, 136]) ? -5 : inRange(b, 193, 196) ? -3 : 0);
const malletCutoff = (b: number) => (b < 17 ? 1000 + 75 * Math.max(0, b - 9) : b < 33 ? 1600 + 200 * (b - 17) : any(b, [47, 48], [95, 96], [167, 168]) ? 2000 : inRange(b, 129, 136) ? 2400 : 7000);
/** The arpeggio leads the breakdown and drains away at the end. */
const arpLevel = (b: number) => (b <= 8 ? 2 : b <= 32 ? -1 : inRange(b, 113, 136) ? 2 : b >= 196 ? -5 * (b - 195) : any(b, [81, 96]) ? 1.5 : -1.5);
const padLevel = (b: number) => (b <= 32 ? -8 + 0.4 * (b - 17) : inRange(b, 81, 96) ? 4 : 0);
/** Without the bass, the kick stands back. */
const kickLevel = (b: number) => (any(b, [33, 46], [185, 192]) ? -3 : 0);
/** Its filter opens over three bars and falls back in the fourth. */
const padCutoff = (b: number) => [1300, 1800, 2500, 3300][half(b) - 1];

/** The sections, by first bar. A pattern is named after the first section that plays it, with its bar. */
const SECTIONS: [number, string][] = [[1, "intro"], [17, "intro loop"], [33, "drums"], [47, "gap"], [49, "drop 1a"], [65, "drop 1b"], [81, "drop 1c"], [97, "drop 1d"], [113, "break"], [137, "drop 2a"], [153, "drop 2b"], [169, "drop 2c"], [185, "outro"], [197, "end"]];
const sectionName = (first: number) => `${SECTIONS.filter(([b]) => b <= first).at(-1)![1]} ${first}`;

// ------------------------------------------------------------------ the instruments, modelled (tools/instruments)

const STEP = 15 / 172, BAR = 16 * STEP;
/** One wooden room for the mallets, a smaller one for the guitar, a hall for the strings and a dry one for the drums. */
const STUDIO = { t60: 0.8, size: 4, dark: 2800, seed: 21 }, GUITAR_ROOM = { t60: 0.75, size: 2.5, dark: 3200, seed: 27 }, HALL = { t60: 2.8, size: 13, dark: 2300, seed: 24 }, DRUM_ROOM = { t60: 0.32, size: 3.5, dark: 3600, seed: 29 };
/** Marimba and vibraphone, two players with soft yarn: the wood gives the strike, the metal the ring. */
const ensemble = (notes: Struck, vel: number, seconds: number, seed: number, decay = 1): Audio => {
  const g = new Rng(seed), out = bars("marimba", notes, vel, seconds, seed, { hard: 0.45, decay: 0.75 * decay });
  // The second player is a few ms later, and leans on other notes.
  // Its bars end at F3. The lowest notes are the marimba's alone.
  return add(out, bars("vibraphone", notes.filter(([n]) => n >= 53).map(([n, late = 0, dB = 0]) => [n, late + 0.004 + 0.007 * g.next(), dB - 2.5 * g.next()]), vel, seconds, seed + 1, { hard: 0.45, decay, motor: 0.5, motorHz: 1.7 }), 0, 0.65);
};
/** Vibraphone bars played with a bass bow: they speak slowly, waver with the pressure, and ring on when the bow leaves. */
const bowedBar = (note: number, seconds: number, seed: number): Audio => {
  const out = audio(seconds), g = new Rng(seed), away = seconds * 0.5;
  for (const [n, level] of note < 53 ? [[note + 12, 1], [note + 24, 0.3]] : [[note, 1], [note + 12, 0.35]]) { // no bar is lower than F3
    const f0 = midiHz(n), up = g.range(0.22, 0.34), hair = [0, 1].map(() => new Biquad("bp", f0 * 4, 1.2)), x = audio(seconds), high = audio(seconds);
    for (const [r, a] of [[1, 1], [4.01, 0.45], [10.2, 0.15]]) for (const side of [0, 1]) ring(r === 1 ? x : high, 0, f0 * r + side * g.range(0.25, 0.7), g.next() * 6.28, a * (side ? 0.35 : 0.8), a * (side ? 0.55 : 0.7), 0);
    let pressure = 0;
    for (let i = 0; i < x.l.length; i++) {
      const t = i / SR; if (i % 64 === 0) pressure += (g.gauss() - pressure) * 0.02;
      const bow = (1 - Math.exp(-((t / up) ** 1.6))) * (1 + pressure), more = Math.max(0, 1 + 3 * pressure) * (t < away ? 1 : Math.exp(-(t - away) * 1.5)), env = t < away ? bow : bow * Math.exp(-(t - away) * 1.3), hiss = t < away ? 0.12 * bow : 0.12 * bow * Math.exp(-(t - away) / 0.03), w = 2 * Math.PI * 1.7 * t;
      out.l[i] += level * ((x.l[i] + high.l[i] * more) * env * (0.85 + 0.15 * Math.sin(w)) + hair[0].run(g.gauss()) * hiss); out.r[i] += level * ((x.r[i] + high.r[i] * more) * env * (0.85 + 0.15 * Math.sin(w + 0.9)) + hair[1].run(g.gauss()) * hiss);
    }
  }
  return out;
};
/** A brush drawn round on a coated skin: wires catching in the grain, faster in the middle of the stroke. */
const stir = (seconds: number, seed: number): Audio => {
  const out = audio(seconds), g = new Rng(seed), f = [0, 1].map(() => [new Biquad("hp", 260), new Biquad("lp", 2600, 0.6), new Biquad("bell", g.range(600, 800), 1, 5)]); let e = 0;
  for (let i = 0; i < out.l.length; i++) {
    const u = i / out.l.length, stroke = Math.sin(Math.PI * u ** 0.7) ** 1.6; if (g.next() < 0.004 + 0.02 * stroke) e = g.range(0.3, 1); e *= 0.997;
    [out.l, out.r].forEach((x, c) => { let y = g.gauss() * (0.3 + e) * stroke; for (const b of f[c]) y = b.run(y); x[i] = y; });
  }
  return out;
};
/** The players lean on the middle of the chord: the lowest and the highest note are softer. */
const leaning = (notes: Struck, top: number): Struck => notes.map(([n, late, dB = 0], i) => [n, late, dB + (i === 0 ? -3 : i === notes.length - 1 ? top : 0)]);
const drum = (a: Audio, wet = -14, grit = 0.2): Audio => finish(warm(room(a, wet, DRUM_ROOM), grit));
const kit = (): Kit => ({
  [I_KICK]: { name: "kick", drum: true, layers: [{ from: 0.8, vel: 0.8 }, { from: 0, vel: 0.45 }], params: { gain: 1.71, release: 0.05 }, make: ({ vel, seed }) => drum(kick(vel, seed, { hz: 52, fall: [17, 0.066], shell: 0.88, length: 0.26, beater: 0.55, ring: 1.4, seconds: 0.6 }), -17, 0.25) },
  [I_SNARE]: { name: "snare", drum: true, takes: 2, params: { gain: 1.45, release: 0.1 }, make: ({ seed }) => drum(snareDrum(0.8, seed, { hz: 172, wires: 0.6, ring: 1.1, length: 0.14, dark: 0.6, seconds: 0.45 }), -13, 0.4) },
  [I_CROSS]: { name: "cross stick", drum: true, params: { gain: 0.88, release: 0.1 }, make: ({ seed }) => drum(rim(0.6, seed, { hz: 470, seconds: 0.35 }), -13) },
  [I_BRUSH]: { name: "brush slap", drum: true, takes: 2, params: { gain: 1, release: 0.1 }, make: ({ seed }) => drum(snareDrum(0.65, seed, { hz: 240, wires: 1.3, ring: 0.25, length: 0.1, brush: 0.5, dark: 0.35, seconds: 0.4 }), -12) },
  [I_GHOST]: { name: "brush tap", drum: true, takes: 2, params: { gain: 0.67, release: 0.06 }, make: ({ seed }) => drum(snareDrum(0.3, seed, { hz: 212, wires: 0.7, ring: 0.6, length: 0.06, brush: 0.6, dark: 0.75, seconds: 0.25 }), -13) },
  [I_HAT]: { name: "hat", drum: true, takes: 2, layers: [{ from: 0.62, vel: 0.65 }, { from: 0, vel: 0.3 }], params: { gain: 0.98, release: 0.04 }, make: ({ vel, seed }) => drum(hat(vel, seed, { open: 0.07, dark: 0.6, seconds: 0.3 }), -14, 0) },
  [I_OPEN]: { name: "loose hat", drum: true, params: { gain: 0.95, release: 0.07 }, make: ({ seed }) => drum(hat(0.5, seed, { open: 0.4, dark: 0.65, seconds: 0.6 }), -14, 0) },
  [I_SHAKER]: { name: "gourd", drum: true, takes: 5, params: { gain: 1, release: 0.03 }, make: ({ seed }) => drum(shaker(0.55, seed, { hz: 3500, sweep: 0.08, seeds: 0.7, dark: 0.6, seconds: 0.2 }), -14, 0) },
  [I_TOM]: { name: "tom", drum: true, params: { gain: 0.72, release: 0.15 }, make: ({ seed }) => drum(tom(118, 0.7, seed, { length: 0.55, felt: 0.35, seconds: 0.8 }), -12) },
  [I_PAPER]: { name: "loose snare", drum: true, params: { gain: 1.09, release: 0.1 }, make: ({ seed }) => drum(snareDrum(0.55, seed, { hz: 172, wires: 1.3, ring: 0.5, length: 0.17, dark: 0.55, seconds: 0.5 }), -12) },
  [I_ROLL]: { name: "floor drum", drum: true, params: { gain: 0.87, release: 0.4 }, make: ({ seed }) => drum(tom(104, 0.5, seed, { length: 0.6, felt: 0.65, seconds: 1 }), -9) },
  [I_ROLL_TAIL]: { name: "floor drum last", drum: true, params: { gain: 0.84, release: 0.8 }, make: ({ seed }) => finish(room(tom(104, 0.75, seed, { length: 1.4, felt: 0.6, seconds: 2.6 }), -6, { t60: 1.8, size: 9, dark: 2200, seed: 24 }), -3, 0.6) },
  [I_CRASH]: { name: "cymbal swell", drum: true, params: { gain: 0.76, release: 1.5 }, make: ({ seed }) => finish(room(cymbal(0.6, seed, { crash: 1, dark: 0.85, seconds: 3.6 }), -9, HALL), -3, 1, 0.09) },
  [I_BASS_TOP]: { name: "double bass", share: 2, takes: 2, params: { gain: 1.41, release: 0.09 }, make: ({ notes, seed }) => finish(warm(room(plucked([[notes[0]]], 0.55, 2.2, seed, { kind: "bass", finger: 0.7, decay: 0.8 }), -16, STUDIO), 0.25), -3, 0.4) },
  [I_MALLET]: { name: "mallets", width: 1.4, params: { gain: 1.43, release: 0.14 }, make: (h) => finish(warm(room(ensemble(leaning(strum(h, 0.006), h.notes[h.notes.length - 1] > 71 ? -6 : -3), 0.5, 3.1, h.seed), -10, STUDIO), 0.15), -3, 0.5) },
  [I_LAST]: { name: "last mallets", width: 1.4, params: { gain: 1.28, release: 3 }, make: (h) => finish(room(ensemble(leaning(strum(h, 0.02), -7), 0.45, 8, h.seed, 0.8), -7, STUDIO), -3, 3) },
  [I_GLASS]: { name: "glass", share: 2, params: { gain: 0.87, release: 0.25 }, make: ({ notes, seed }) => finish(room(bars("glass", [[notes[0] + 12]], 0.6, 1.4, seed, { hard: 0.8 }), -8, STUDIO), -3, 0.3) },
  [I_BOWED]: { name: "bowed bar", share: 1, width: 1, params: { gain: 0.71, release: 0.6 }, make: ({ notes, seed }) => finish(room(bowedBar(notes[0], 3.6, seed), -5, HALL), -3, 0.8) },
  // Turned round after the room is added, so that the room swells first and the strike comes last.
  [I_REV]: { name: "mallets backwards", width: 1.4, params: { gain: 2, release: 0.03 }, make: (h) => { const a = room(ensemble(h.notes.map((n) => [n]), 0.6, SWELL_STEPS * STEP, h.seed, 1.8), -8, STUDIO); a.l.reverse(); a.r.reverse(); return finish(a, -3, 0.01, 0.15); } },
  [I_PAD]: { name: "violas and cellos", takes: 2, width: 1.4, half: true, params: { gain: 1.05, release: 2 }, make: (h) => finish(room(bowed(h.notes.map((n, i) => [n, 0.12 * i, [0, -1, -3][i]]), 0.3, 4 * BAR + 2, h.seed, { players: 3, low: 130, dark: 0.85, noise: 0.8, vibrato: 0.7, attack: 0.45, release: 1.6, swell: 2 }), -5, HALL), -3, 0.5) },
  [I_THUMB]: { name: "guitar thumb", takes: 2, width: 1.2, params: { gain: 1.13, release: 0.25 }, make: ({ notes, take, seed }) => finish(warm(room(plucked([[notes[0]]], 0.55 + 0.15 * take, 1.9, seed, { place: 0.2, decay: 0.8 }), -7, GUITAR_ROOM), 0.15), -3, 0.5) },
  [I_ARP]: { name: "guitar", takes: 2, width: 1.2, params: { gain: 1.13, release: 0.25 }, make: ({ notes, take, seed }) => finish(warm(room(plucked([[notes[0]]], 0.55 + 0.15 * take, 1.7, seed, { place: 0.17, decay: 0.7 }), -7, GUITAR_ROOM), 0.15), -3, 0.5) },
  [I_ANSWER]: { name: "clarinet", share: 2, params: { gain: 1.16, release: 0.18 }, make: ({ notes, seed }) => finish(room(wind(notes[0], 0.35, 1.9, seed, { reed: 0.78, air: 0.6, vibrato: 0.6, attack: 0.07, release: 0.5, swell: 4 }), -8, STUDIO), -3, 0.3) },
  [I_STIR]: { name: "brush stirred", drum: true, params: { gain: 0.67, release: 0.08 }, make: ({ seed }) => drum(stir(0.42, seed), -10, 0) },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "glass-meridian", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Glass Meridian";
  s.bpm = 172;
  s.ticksPerRow = TICKS;
  s.seed = 21;
  s.globals = newGlobals({
    masterGain: 1.3, masterDrive: 0.04, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.3, limiterReleaseMs: 25,
    // Three-step echoes that cross from side to side.
    delayDivision: 2, delayFeedback: 0.68, delayReturn: 1.1, delayToReverb: 0.25, delayWow: 0.05, delayFlutter: 0, delayDrive: 0, delayHp: 350, delayLp: 3500, delayCrossfeed: 1,
    reverbModel: 1, reverbDecaySeconds: 2.6, reverbDampingHz: 4500, reverbReturn: 1, duckDepth: 0,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  // The air of the room: low, dark and barely there.
  ins(I_FLOOR, INST_TYPE.hat, "air floor", { gain: 0.03, hp: 300, bp: 1100, bpQ: 0.8, metallic: 0, attack: 0.3, decay: 1, sustain: 1, release: 0.3 });
  ins(I_BASS, INST_TYPE.sub, "sine bass", { gain: 1, glide: 0.02, harmonics: 0.08, harmonic2: 0.12, lp: 400, attack: 0.006, decay: 1, sustain: 1, release: 0.03 });

  CHORDS.forEach(({ name, notes }, i) => { s.chords[i] = { name, intervals: notes.map((n) => n - notes[0]) }; });
  s.chords[PAD_CHORD] = { name: "F# B A", intervals: [0, 5, 15] };
  s.chords[SWELL_1] = { name: "swell into 1", intervals: [0, 2, 7] }; // E4 F#4 B4
  s.chords[SWELL_3] = { name: "swell into 3", intervals: [0, 7, 10] }; // B3 F#4 A4
  s.chords[LAST_CHORD] = { name: "last Em9", intervals: [0, 7, 10, 14, 19, 26] }; // E3 B3 D4 F#4 B4 F#5

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  const arpMix = { hpHz: 80, cutoff: 5000, delaySend: 0.32, reverbSend: 0.3 };
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("snare", SNARE, I_SNARE, { reverbSend: 0.06 }), c("cross stick", SNARE_BODY, I_CROSS), c("snare brush", SNARE_AIR, I_BRUSH, { reverbSend: 0.12 }),
    c("hats", HAT, I_HAT, { reverbSend: 0.1 }), c("shaker", SHAKER, I_SHAKER, { pan: 0.15 }), c("fill snare", FILL, I_PAPER, { reverbSend: 0.15 }),
    c("floor drum roll", ROLL, I_ROLL, { reverbSend: 0.3 }), c("brushes", AIR, I_STIR, { pan: -0.1 }),
    c("crash and room air", WASH, I_CRASH, { width: 0.8, widthHz: 1000 }), c("stick throw", THROW, I_CROSS, { pan: -0.45, delaySend: 1 }),
    c("bass", BASS, I_BASS), c("double bass", BASS_TOP, I_BASS_TOP, { hpHz: 70 }),
    c("mallets", MALLET, I_MALLET, { hpHz: 90, reverbSend: 0.18 }), c("glass and bowed bar", BAR_TONE, I_GLASS, { reverbSend: 0.3 }),
    c("mallets backwards", REV, I_REV, { hpHz: 150, reverbSend: 0.25 }),
    c("strings", PAD, I_PAD, { hpHz: 130, reverbSend: 0.2, lfoTarget: 4, lfoSync: 3, lfoShape: 0, lfoDepth: 0.25 }),
    c("guitar left", ARP_L, I_ARP, { ...arpMix, pan: -0.4 }), c("guitar right", ARP_R, I_ARP, { ...arpMix, pan: 0.4 }),
    c("clarinet", ANSWER, I_ANSWER, { hpHz: 140, cutoff: 1800, delaySend: 0.25, reverbSend: 0.25 }),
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
  s.patterns = patterns;
  const vol = chSpec("volume");
  const level = (ch: number, dB: (b: number) => number, ramp: (b: number) => boolean = () => false) => songLane(channelId(ch, CH.volume), vol, (b) => VOL[ch] * db(dB(b)), ramp);
  s.songLanes = [
    songLane(channelId(MALLET, CH.cutoff), chSpec("cutoff"), malletCutoff, (b) => b <= 32 && b !== 17),
    level(MALLET, malletLevel, (b) => inRange(b, 10, 17)),
    level(REV, swellLevel),
    ...[ARP_L, ARP_R].map((ch) => level(ch, arpLevel, (b) => b >= 196)),
    level(AIR, (b) => (b < 13 ? -10 + 0.8 * b : inRange(b, 113, 124) ? b - 125 : 0), (b) => b < 14 || inRange(b, 114, 125)),
    level(KICK, kickLevel),
    level(PAD, padLevel, (b) => inRange(b, 18, 32)),
    songLane(channelId(PAD, CH.cutoff), chSpec("cutoff"), padCutoff, () => true),
  ];
  return s;
}
