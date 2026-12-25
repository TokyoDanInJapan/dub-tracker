// "Cold Relay": 174 BPM, F minor, 192 bars and a tail. An original song in the style of TPP 1 to 13, with no recorded audio in it:
// a string orchestra in a cold hall, over a dry drum kit. The strings hold one chord, Fm9(11), and the bass moves under it. Once, in
// bars 169-176, they change places: the strings move to Dbmaj9 and the bass stays on F.
//
// Steps are 16ths from 1. The bass and the melodic lines run in 8-bar cycles.
//   1-32 intro (drum loop from 17), 33-96 first drop (65-80 without the string chord), 97-128 breakdown,
//   129-176 second drop, 177-192 outro, 193-196 tail.
// Bars 129-144 play the patterns of 81-96, and 177-184 those of 17-24 (see REPEATS), but in 129-144 the strings play the chord in
// short bows, a dotted 8th apart. 145-160 play 65-80 with two notes of the chord in short bows added, in threes in front of the
// guitar. Then come another kick loop (161-168) and the turn (169-176).
//
// Every sound but the sine, the riser's swell and the faint air is an instrument modelled in tools/instruments (see kit() below):
// - Kick: a dry bass drum with a felt beater, tuned to the sine under it.
// - Snare: a tight snare with short wires. Between its hits, ghost notes with the tip of the stick and with a brush.
// - Fills: brush slaps, and a stick across the rim.
// - Hat: shut hats, hard and soft. 16ths: the tip of a stick on a dark ride, damped by the other hand.
// - Bass: a sine that slides, and an octave above it two bowed double basses, which take a new bow for each note.
// - Strings: a large, dark section. Each chord starts dark, and a second, brighter group leans into the string after it.
// - Cello: one player, on the plain note inside the chord. It follows the bass, off the beat.
// - Clarinet: long, low notes. It slides into the second and third note of a line.
// - Guitar: steel strings, damped by the palm, one note at a time into the echo.
// - Ring: two hands on a vibraphone in 16ths, over a bowed glass. A second, quieter one answers it on the other side.
// - Wash: a felted piano at the far end of a very long room.
// - Air: a faint noise floor, and brush sweeps on 2 and 4 before the drums. Riser: a roll on a cymbal with soft mallets.
import { CH, INST_TYPE } from "../web/src/contract.gen.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { newInsert } from "../web/src/model/inserts.ts";
import { channelId, insertId, insertTypeSpec } from "../web/src/model/params.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";
import { filter, finish, add, audio, peakOf, Rng, room, scale, warm, type Audio } from "../tools/instruments/dsp.ts";
import { planKit, strum, type Kit } from "../tools/instruments/kit.ts";
import { bars, bowed, cymbal, hat, kick as bassDrum, piano, plucked, rim, snare as snareDrum, wind, type BowOpts, type Struck } from "../tools/instruments/models.ts";
import { HASHES } from "./samples/cold-relay.ts";
import { barLanes, chSpec, db, dbv, fx, inRange, put } from "../web/src/model/songKit.ts";

const BARS = 196; // 192, and 4 for the tail
const CHANNEL_COUNT = 16, INSTRUMENT_SLOTS = 30;
const [KICK, SNARE, BRUSH, HAT, RIDE, BASS, BOWED, PAD, CELLO, LEAD, ANSWER, RING_L, RING_R, WASH, AIR, RISER] = Array.from({ length: CHANNEL_COUNT }, (_, i) => i);
const [I_BASS, I_FLOOR, I_KICK, I_SNARE, I_GHOST, I_BRUSH, I_RIM, I_SWEEP, I_HAT, I_RIDE, I_BOWED, I_PAD, I_PAD_WIDE, I_PAD_MOVED, I_PAD_LAST, I_STROKE, I_RELAY, I_CELLO, I_LEAD, I_LEAD_UP, I_LEAD_DOWN,
  I_ANSWER, I_RING, I_WASH, I_ROLL] = Array.from({ length: 25 }, (_, i) => i + 1);
/** The drum loop that the intro and the breakdown play through a high-pass. */
const LOOP = [SNARE, BRUSH, HAT];
const NOTE_OFF = 254, TICKS = 12;
const Db1 = 25, Eb1 = 27, F1 = 29, Gb1 = 30, Ab1 = 32;
const F3 = 53, Ab3 = 56, Bb3 = 58, C4 = 60, Db4 = 61, Eb4 = 63, F4 = 65, G4 = 67, Ab4 = 68, Bb4 = 70, C5 = 72, Eb5 = 75, F5 = 77, G5 = 79, Ab5 = 80;

type Part = (p: Pattern, b: number, o: number) => void;
const any = (b: number, ...ranges: [number, number][]) => ranges.some(([a, z]) => inRange(b, a, z));
/** The bar in the 8-bar cycle, 1 to 8. */
const cyc = (b: number) => ((b - 1) % 8) + 1;
/** The bar in a loop of 4 or 2 bars, from 1. */
const loopBar = (b: number, length: number) => ((b - 1) % length) + 1;
/** True in the second half of each 16 bars. */
const secondHalf = (b: number) => (b - 1) % 16 >= 8;
const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
/** Glide to this note without a new attack. */
const slide = (steps: number) => ({ fx1c: fx("N"), fx1p: Math.max(1, Math.round(steps * TICKS)) });

// ------------------------------------------------------------------ where each part plays

/** Sections that play earlier patterns again: [first bar, last bar, first bar of the original]. */
const REPEATS = [[129, 144, 81], [145, 160, 65], [177, 184, 17]];
/** The bar whose patterns bar `b` plays. The parts below only see these bars. */
const original = (b: number) => { const r = REPEATS.find(([a, z]) => inRange(b, a, z)); return r ? b - r[0] + r[2] : b; };
const SECTIONS: [number, string][] = [[1, "intro 1"], [17, "intro 2, outro 1"], [25, "intro 2, lead"], [33, "drop 1a"], [49, "drop 1b"], [65, "drop 1c"], [81, "drop 1d"], [97, "break, pad"], [105, "break, answers"], [113, "break, lead"],
  [121, "break, loop"], [129, "drop 2a"], [145, "drop 2b"], [161, "drop 2c"], [169, "the turn"], [185, "outro 2"], [193, "tail"]];
const patternName = (b: number) => { const s = SECTIONS.filter(([a]) => a <= b).at(-1)!; return `${s[1]} (${(b - s[0]) / 4 + 1})`; };

const turn = (b: number) => inRange(b, 169, 176);
const dropOn = (b: number) => any(b, [33, 94], [161, 176]);
/** The loop alone, through a high-pass. */
const loopOnly = (b: number) => any(b, [17, 31], [121, 127]);
const loopOn = (b: number) => dropOn(b) || loopOnly(b);
/** The last step the drums play in a bar. */
const lastStep = (b: number) => (b === 64 || b === 168 ? 8 : 16);
const bassOn = (b: number) => any(b, [33, 96], [113, 126], [161, 176]);
const padOn = (b: number) => any(b, [1, 64], [81, 128], [161, 193]);

// ------------------------------------------------------------------ drums

const hit = (p: Pattern, row: number, ch: number, inst: number, v: number) => put(p, row, ch, { note: 60, inst, vol: dbv(v) });
/** The kick's steps in the first and second bar of its loop. The second loop plays from bar 161. */
const KICKS_1 = [[1, 11], [1, 7, 11]], KICKS_2 = [[1, 7, 10], [3, 11]];
type Hits = [step: number, dB: number][];
/** Ghost notes by bar of 4, with the stick and with the brush. */
const GHOSTS: { stick: Hits; brush: Hits }[] = [{ stick: [[15, -20]], brush: [[8, -17]] }, { stick: [], brush: [[10, -15]] }, { stick: [[4, -21]], brush: [[8, -16]] }, { stick: [[12, -21], [16, -13]], brush: [[10, -16]] }];
const HATS: Hits[] = [[[1, -6], [3, -2], [7, 0], [10, -4], [11, -2], [15, -1]], [[3, -3], [7, -1], [9, -4], [11, -6], [14, -3], [15, -7]]];
/** The 16th hat, by bar of 2. */
const SIXTEENTHS: Hits[] = [
  [[2, -2], [4, -5], [6, 0], [8, -3], [9, -5], [12, -1], [14, -4], [16, -2]],
  [[2, -4], [4, -1], [6, -3], [7, -6], [8, 0], [10, -4], [11, -6], [12, -2], [15, -5], [16, -1]],
];
/** Fills in the last bar of a section: brush slaps, some on the rim. */
const FILLS: Record<number, { brush: Hits; rim: Hits }> = {
  48: { rim: [[8, -8]], brush: [[14, -6], [16, -3]] },
  80: { rim: [[4, -8], [7, -6]], brush: [[11, -3], [14, -3], [16, 0]] },
  176: { rim: [[8, -6]], brush: [[14, -3], [15, -8], [16, -2]] },
};
const drums: Part = (p, b, o) => {
  if (!loopOn(b)) return;
  const inBar = (hits: Hits) => hits.filter(([s]) => s <= lastStep(b));
  if (inRange(b, 169, 172)) { // the turn opens in half time, without the 16ths
    hit(p, o, KICK, I_KICK, 0);
    if (b % 2 === 0) hit(p, o + 6, KICK, I_KICK, -1.5);
    hit(p, o + 8, SNARE, I_SNARE, 0);
    for (const [s, v] of b % 2 ? [[7, -4], [15, -1]] : [[3, -6], [11, -3]]) hit(p, o + s - 1, HAT, I_HAT, v);
    return;
  }
  if (!loopOnly(b)) for (const s of (b >= 161 ? KICKS_2 : KICKS_1)[loopBar(b, 2) - 1]) if (s <= lastStep(b)) hit(p, o + s - 1, KICK, I_KICK, s === 7 ? -1.5 : 0);
  for (const [s, v] of inBar([[5, 0], [13, b % 2 ? -0.6 : 0]])) hit(p, o + s - 1, SNARE, I_SNARE, v);
  for (const [s, v] of inBar(HATS[loopBar(b, 2) - 1])) hit(p, o + s - 1, HAT, I_HAT, v);
  const fill = FILLS[b], ghosts = GHOSTS[loopBar(b, 4) - 1];
  for (const [s, v] of inBar(fill ? [] : ghosts.stick)) hit(p, o + s - 1, BRUSH, I_GHOST, v);
  for (const [s, v] of inBar(fill?.brush ?? ghosts.brush)) hit(p, o + s - 1, BRUSH, I_BRUSH, v);
  for (const [s, v] of fill?.rim ?? []) hit(p, o + s - 1, BRUSH, I_RIM, v);
  // The 16ths rest in the last two bars before a section changes.
  if (dropOn(b) && !fill && !(b + 1 in FILLS) && b < 175 && lastStep(b) === 16) for (const [s, v] of SIXTEENTHS[loopBar(b, 2) - 1]) hit(p, o + s - 1, RIDE, I_RIDE, v);
};

// ------------------------------------------------------------------ bass

type Line = [bar: number, step: number, note: number, glide: number][];
/** Two 8-bar halves of one line. Each starts with a new attack, which sets the sine's phase against the kick. */
const BASS_A: Line = [[1, 1, F1, 0], [3, 11, Ab1, 1.5], [5, 1, Db1, 2], [8, 3, Gb1, 2], [8, 15, NOTE_OFF, 0]];
const BASS_B: Line = [[1, 1, F1, 0], [3, 3, Db1, 2], [4, 13, Eb1, 1], [6, 7, Gb1, 2], [8, 15, NOTE_OFF, 0]];
/** Under the turn the bass stays where it is. */
const BASS_HELD: Line = [[1, 1, F1, 0], [8, 15, NOTE_OFF, 0]];
const bass: Part = (p, b, o) => {
  if (!bassOn(b)) { if (bassOn(b - 1)) for (const ch of [BASS, BOWED]) put(p, o, ch, { note: NOTE_OFF }); return; }
  for (const [cb, s, note, glide] of turn(b) ? BASS_HELD : secondHalf(b) ? BASS_B : BASS_A) {
    if (cb !== cyc(b)) continue;
    put(p, o + s - 1, BASS, note === NOTE_OFF ? { note } : glide ? { note, ...slide(glide) } : { note, inst: I_BASS, vol: 64 });
    put(p, o + s - 1, BOWED, note === NOTE_OFF ? { note } : { note: note + 12, inst: I_BOWED, vol: 64, micro: -40 }); // a bow speaks late
  }
  if (turn(b) && [3, 5, 7].includes(cyc(b))) put(p, o, BOWED, { note: F1 + 12, inst: I_BOWED, vol: 60, micro: -40 }); // a new bow on the held note
};

// ------------------------------------------------------------------ pad: one chord, struck again and again

const CLOSE = 0, WIDE = 1, MOVED = 2, THIRD = 3, FOURTH = 4, FIFTH = 5, SIXTH = 6;
const chord = (note: number, i: number) => ({ note, chord: i, flags: FLAG_SONG_CHORD });
type Strikes = [bar: number, step: number, length: number][];
/** Strikes in loops of 2 and 4 bars. The second one always comes early. */
const STEADY: Strikes = [[1, 1, 13.7], [1, 15, 17.7]];
const RESTLESS: Strikes = [[1, 1, 13.7], [1, 15, 17.7], [3, 1, 10.4], [3, 12, 10.4], [4, 7, 9.4]];
/** Struck and stopped, with silence between, and struck once and left to ring. */
const STOPPED: Strikes = [[1, 1, 11], [2, 11, 4]], RINGING: Strikes = [[1, 1, 21], [2, 11, 6]];
const pad: Part = (p, b, o) => {
  if (!padOn(b)) return;
  if (b === 193) { // the last chord rings out
    put(p, o, PAD, { ...chord(F3, CLOSE), inst: I_PAD_LAST, vol: 64 });
    return;
  }
  const restless = any(b, [81, 96], [161, 168]), wide = any(b, [81, 96], [113, 128], [161, 168]);
  const strikes = restless ? RESTLESS : inRange(b, 97, 112) ? STOPPED : turn(b) ? RINGING : STEADY;
  const shape = turn(b) ? chord(F3, MOVED) : wide ? chord(Ab3, WIDE) : chord(F3, CLOSE);
  for (const [pb, s, steps] of strikes) if (pb === loopBar(b, restless ? 4 : 2) && b !== 168) // bar 168 leaves a space before the turn
    put(p, o + s - 1, PAD, { ...shape, inst: turn(b) ? I_PAD_MOVED : wide ? I_PAD_WIDE : I_PAD, vol: dbv(s === 1 ? 0 : -1.5), ...gate(steps) });
};
/** The plain note inside the chord follows the bass: [cycle bar, step, note, length in steps]. */
type Tones = [bar: number, step: number, note: number, length: number][];
const TONE_A: Tones = [[1, 2, C4, 20], [3, 12, Ab3, 17], [5, 4, Eb4, 21], [7, 6, C4, 19]];
const TONE_B: Tones = [[1, 6, C4, 18], [3, 4, Eb4, 21], [5, 2, Bb3, 16], [6, 8, Bb3, 21]];
const TONE_TURN: Tones = [[1, 3, Db4, 21], [3, 9, Eb4, 20], [5, 3, Db4, 21], [7, 5, Ab3, 20]];
const tone: Part = (p, b, o) => {
  if (!any(b, [9, 96], [105, 192])) return;
  for (const [cb, s, note, steps] of turn(b) ? TONE_TURN : secondHalf(b) ? TONE_B : TONE_A) if (cb === cyc(b)) put(p, o + s - 1, CELLO, { note, inst: I_CELLO, vol: 64, ...gate(steps) });
};

// ------------------------------------------------------------------ lead: long notes that slide

/** The last number is how long the slide into the note lasts. The sample makes the slide (see SLID). */
const LEAD_A: Line = [[3, 11, Bb4, 0], [5, 3, C5, 1.5], [6, 7, G4, 2], [8, 9, NOTE_OFF, 0]]; // the bass's Gb slides in under the G
const LEAD_B: Line = [[5, 7, Eb5, 0], [7, 3, C5, 2], [8, 5, NOTE_OFF, 0]];
/** Over the turn: the 3rd of the new chord, its 9th and its 5th. */
const LEAD_TURN: Line = [[2, 7, F5, 0], [4, 11, Eb5, 1.5], [6, 3, Ab4, 3], [7, 13, NOTE_OFF, 0]];
const leadOn = (b: number) => any(b, [25, 32], [49, 64], [81, 96], [113, 128], [169, 176]);
const lead: Part = (p, b, o) => {
  if (!leadOn(b)) return; // an octave under the names above: the clarinet's low register
  for (const [cb, s, note, glide] of turn(b) ? LEAD_TURN : secondHalf(b) ? LEAD_B : LEAD_A)
    if (cb === cyc(b)) put(p, o + s - 1, LEAD, note === NOTE_OFF ? { note } : { note: note - 12, inst: glide === 0 ? I_LEAD : note === C5 && !secondHalf(b) ? I_LEAD_UP : I_LEAD_DOWN, vol: 64 });
};

// ------------------------------------------------------------------ answers: single notes on the guitar, into the echo

type Notes = [bar: number, step: number, note: number, dB: number][];
const ANSWER_A: Notes = [[2, 7, G4, 0], [2, 12, C5, -5], [4, 4, Eb5, -2], [5, 10, Ab4, -1], [6, 15, C5, -4], [8, 6, F4, 0], [8, 11, Bb4, -4]];
const ANSWER_B: Notes = [[1, 12, Bb4, -2], [3, 10, C5, 0], [5, 3, G4, -3], [6, 10, F4, 0], [7, 4, Bb4, -3], [7, 15, F5, -5]];
const answers: Part = (p, b, o) => {
  if (!any(b, [65, 80], [105, 112], [185, 192])) return;
  for (const [cb, s, note, v] of secondHalf(b) ? ANSWER_B : ANSWER_A) if (cb === cyc(b)) put(p, o + s - 1, ANSWER, { note, inst: I_ANSWER, vol: dbv(v), ...gate(5) });
};

// ------------------------------------------------------------------ short bows: the whole chord, and two notes of it at a time

/** Levels in dB, five to a round against the threes, so that no two bars are alike. */
const BOW_LEVELS = [0, -3, -1, -5, -2];
/** Bars 129-144: the wide chord, a dotted 8th apart, in place of the long bows of 81-96. */
const strokes: Part = (p, b, o) => {
  if (!inRange(b, 129, 144)) return;
  for (let s = 1; s <= 16; s++) { const n = (b - 129) * 16 + s - 1; if (n % 3 === 0) put(p, o + s - 1, PAD, { ...chord(Ab3, WIDE), inst: I_STROKE, vol: dbv(BOW_LEVELS[(n / 3) % 5]), micro: -12, ...gate(2.4) }); }
};
/** From [cycle bar, step] on: the lowest note, and the song chord over it. They follow the bass. */
type Pairs = [bar: number, step: number, note: number, chord: number][];
const RELAY_A: Pairs = [[1, 1, Eb4, THIRD], [3, 11, C4, FIFTH], [5, 1, C4, FOURTH], [8, 3, Bb3, FIFTH]];
const RELAY_B: Pairs = [[1, 1, C4, FIFTH], [3, 3, C4, FOURTH], [4, 13, Bb3, FIFTH], [6, 7, Ab3, SIXTH]];
/** Bars 145-160 only, on the strings' channel. */
const relay: Part = (p, b, o) => {
  if (!inRange(b, 145, 160)) return;
  for (let s = 1; s <= 16; s++) {
    const n = (b - 145) * 16 + s - 1; // steps from bar 145
    if (n % 3 || (cyc(b) % 4 === 0 && s > 8)) continue; // half a bar of rest closes each 4 bars
    const [, , note, i] = (secondHalf(b) ? RELAY_B : RELAY_A).filter(([cb, from]) => cb < cyc(b) || (cb === cyc(b) && from <= s)).at(-1)!;
    put(p, o + s - 1, PAD, { ...chord(note, i), inst: I_RELAY, vol: dbv(BOW_LEVELS[(n / 3) % 5]), micro: -12, ...gate(2.2) });
  }
};

// ------------------------------------------------------------------ ring, wash, air

/** First bars of the ring, bars 7 and 8 of each 16. It fades over 2 bars. */
const RINGS = [7, 23, 39, 55, 71, 87, 119];
const ring: Part = (p, b, o) => {
  if (RINGS.includes(b)) { put(p, o, RING_L, { note: Eb5, inst: I_RING, vol: 64 }); put(p, o + 6, RING_R, { note: Eb5, inst: I_RING, vol: 64 }); }
  if (RINGS.includes(b - 1)) for (const ch of [RING_L, RING_R]) put(p, o + 15, ch, { note: NOTE_OFF });
};

const WASHES = [15, 31, 63, 79, 95, 111, 127, 175, 191];
/** A line in threes over 2 bars. It is heard from far away. */
const WASH_LINE: Notes = [[1, 4, Bb4, -10], [1, 7, F5, -7], [1, 10, Eb5, -5], [1, 13, G5, -3], [1, 16, C5, -3], [2, 3, Eb5, 0], [2, 6, Bb4, -1], [2, 9, G5, 0], [2, 12, F5, -2]];
/** The same rhythm on the notes of the turn's chord. */
const WASH_TURN = [Ab4, F5, Eb5, Ab5, C5, Eb5, Ab4, Ab5, F5];
const wash: Part = (p, b, o) => {
  for (const [i, [pb, s, line, v]] of WASH_LINE.entries()) if (WASHES.includes(b - pb + 1)) {
    const note = turn(b) ? WASH_TURN[i] : line; put(p, o + s - 1, WASH, { note, inst: I_WASH, vol: dbv(v) });
  }
};

const airOn = (b: number) => any(b, [1, 32], [97, 128], [177, 194]);
const RISERS = [32, 128];
const air: Part = (p, b, o) => {
  if (airOn(b) && (b % 4 === 1 || !airOn(b - 1))) put(p, o, AIR, { note: 60, inst: I_FLOOR, vol: 64 });
  // Both end inside their last bar, because a repeated section may follow, and it holds no note-off for them.
  if (airOn(b) && !airOn(b + 1)) put(p, o + 15, AIR, { note: NOTE_OFF });
  // Brush sweeps on beats 2 and 4 before the drums and in the breakdown.
  if (any(b, [5, 16], [105, 120])) for (const s of [5, 13]) hit(p, o + s - 1, BRUSH, I_SWEEP, s === 5 ? 0 : -3);
  if (RISERS.includes(b)) put(p, o, RISER, { note: 60, inst: I_ROLL, vol: 64 });
  if (RISERS.includes(b)) put(p, o + 15, RISER, { note: NOTE_OFF });
};

const PARTS: Part[] = [drums, bass, pad, tone, lead, answers, ring, wash, air];

// ------------------------------------------------------------------ levels

const VOL: Record<number, number> = {
  [KICK]: 1.15, [SNARE]: 1.1, [BRUSH]: 0.8, [HAT]: 0.6, [RIDE]: 0.3, [BASS]: 0.52, [BOWED]: 0.7,
  [PAD]: 0.76, [CELLO]: 0.5, [LEAD]: 0.7, [ANSWER]: 0.95, [RING_L]: 0.7, [RING_R]: 0.4, [WASH]: 0.9, [AIR]: 0.7, [RISER]: 0.7,
};
/** The loop's high-pass in Hz. It climbs before the second drop. */
const loopFilter = (b: number) => (inRange(b, 121, 128) ? 400 + (b - 121) * 170 : 440);
/** The strings' high-pass opens downwards over the intro, and closes again at the end. */
const padHighPass = (b: number) => (b <= 16 ? 520 - 24 * (b - 1) : b < 185 ? 130 : 130 + 30 * (b - 185));
/** The strings come from behind a door in the breakdown, and go back there in the outro. */
const padCutoff = (b: number) => (inRange(b, 97, 112) ? 900 * 2 ** ((b - 97) / 11) : b >= 177 ? Math.max(1100, 2400 - 90 * (b - 177)) : 2400);
/** The strings' level in dB. */
const padLevel = (b: number) => (b <= 16 ? 2 : b <= 32 ? 0 : inRange(b, 97, 104) ? 2.5 : inRange(b, 105, 128) ? 2 : turn(b) ? 2 : inRange(b, 177, 184) ? -2 : b >= 185 ? -0.4 * (b - 185) : 0);

// ------------------------------------------------------------------ the instruments, modelled (tools/instruments)

const STEP = 15 / 174;
/** The hall of the strings: large, cold and dark. The drums stand in a small dry room. */
const HALL = { t60: 2.6, size: 14, dark: 2300, seed: 41 }, BOOTH = { t60: 0.22, size: 2.5, dark: 3800, seed: 42 };
const mix = (...parts: [Audio, number][]): Audio => { const out = audio(parts[0][0].l.length / 44100); for (const [a, db0] of parts) add(out, a, 0, db(db0) / (peakOf(a) || 1)); return out; };
const loud = (notes: number[]): Struck => notes.map((n, i) => [n, 0, i ? 0 : -2]);
/** A chord of long bows. The dark group speaks at once. The brighter one leans in over the next second. */
const section = (notes: number[], seconds: number, seed: number, o: { attack?: number; lean?: number; bright?: number; release?: number } = {}): Audio => {
  const { attack = 0.3, lean = 1.3, bright = -3, release = 0.5 } = o;
  return finish(room(mix([bowed(loud(notes), 0.35, seconds, seed, { players: 5, dark: 0.95, noise: 0.7, attack, release, swell: 1.5 }), 0], [bowed(loud(notes), 0.65, seconds, seed + 1, { players: 4, dark: 0.6, noise: 0.7, attack: lean, release, swell: 2 }), bright]), -8, HALL), -3, 0.3);
};
/** A short bow from the same players. No two are the same length. */
const short = (notes: number[], vel: number, seed: number, players: number): Audio =>
  finish(room(bowed(loud(notes), vel, 0.4 + 0.25 * new Rng(seed * 7 + 1).next(), seed, { players, dark: 0.75, noise: 1, bite: 2, attack: 0.03, release: 0.3, swell: 0, vibrato: 0.3 }), -12, HALL), -3, 0.1);
/** The model's beater, skin and shell over a low head whose fall in pitch is fixed, so that its wave stays in step with the sub in
 *  every bar. 45 Hz, 138 Hz and 57 ms follow the kick that the bass line was tuned to. The limit keeps the start a thud, not a sweep. */
const tunedKick = (seed: number): Audio => {
  const out = bassDrum(0.8, seed, { hz: 45, drop: 1.4, shell: 1.12, length: 0.02, beater: 0.85, ring: 0.6, seconds: 0.45 }); let phase = 0;
  scale(out, 1.7);
  for (let i = 0; i < out.l.length; i++) {
    const t = i / 44100; phase += Math.min(119.5, 45 + 138 * Math.exp(-t / 0.057)) / 44100;
    const x = Math.sin(2 * Math.PI * phase) * Math.exp(-((t / 0.26) ** 1.25) * 2.4) * (1 - Math.exp(-t / 0.0015)); out.l[i] += x; out.r[i] += x;
  }
  return out;
};
/** A hand on the plate: the sound falls to a third in `seconds`. */
const damped = (a: Audio, seconds: number): Audio => { for (const x of [a.l, a.r]) for (let i = 0; i < x.length; i++) x[i] *= Math.exp(-i / (seconds * 44100)); return a; };
/** The clarinet's slides down: how many semitones above each note they start. */
const SLID: Record<number, number> = { [G4 - 12]: 2, [C5 - 12]: 2, [Eb5 - 12]: 2, [Ab4 - 12]: 2 };
const clarinet = (note: number, from: number, seconds: number, seed: number): Audio =>
  finish(filter(room(wind(note + from, 0.6, seconds, seed, { reed: 0.9, air: 0.6, vibrato: 0.2, attack: from ? 0.07 : 0.2, release: 0.4, slideTo: -from, slideAt: 0.05 }), -9, HALL), ["low", 260, 0.7, 2]), -3, 0.2);
const kit = (): Kit => ({
  [I_KICK]: { name: "kick", drum: true, params: { gain: 1.79, release: 0.05 }, make: ({ seed }) => finish(warm(room(tunedKick(seed), -20, BOOTH), 0.25)) },
  [I_SNARE]: { name: "snare", drum: true, takes: 3, params: { gain: 1.63, release: 0.08 }, make: ({ seed }) => finish(warm(room(snareDrum(0.8, seed, { hz: 222, wires: 1.1, ring: 0.4, length: 0.05, dark: 0.6, seconds: 0.3 }), -17, BOOTH), 0.8)) },
  [I_GHOST]: { name: "ghost", drum: true, takes: 2, params: { gain: 1.21, release: 0.08 }, make: ({ seed }) => finish(room(snareDrum(0.15, seed, { hz: 222, wires: 0.8, ring: 0.5, length: 0.07, dark: 0.7, seconds: 0.28 }), -15, BOOTH)) },
  [I_BRUSH]: { name: "brush", drum: true, takes: 2, params: { gain: 1.47, release: 0.08 }, make: ({ seed }) => finish(room(snareDrum(0.55, seed, { hz: 222, wires: 1, ring: 0.45, length: 0.1, brush: 0.55, dark: 0.65, seconds: 0.36 }), -15, BOOTH)) },
  [I_RIM]: { name: "rim", drum: true, params: { gain: 1.31, release: 0.08 }, make: ({ seed }) => finish(room(rim(0.6, seed, { hz: 380 }), -13, BOOTH)) },
  [I_SWEEP]: { name: "brush sweep", drum: true, params: { gain: 0.91, release: 0.1 }, make: ({ seed }) => finish(room(snareDrum(0.3, seed, { hz: 222, wires: 1, ring: 0.2, length: 0.22, brush: 1, dark: 0.85, seconds: 0.7 }), -10, HALL)) },
  [I_HAT]: { name: "hat", drum: true, takes: 2, layers: [{ from: 0.85, vel: 0.65 }, { from: 0, vel: 0.3 }], params: { gain: 1.04, release: 0.04 }, make: ({ vel, seed }) => finish(room(hat(vel, seed, { open: 0.03, dark: 0.5, seconds: 0.26 }), -16, BOOTH)) },
  [I_RIDE]: { name: "damped ride", drum: true, takes: 3, params: { gain: 0.74, release: 0.12 }, make: ({ seed }) => finish(room(damped(cymbal(0.3, seed, { crash: 0, dark: 0.55, seconds: 0.3 }), 0.045), -18, BOOTH), -3, 0.1) },
  [I_BOWED]: { name: "bowed bass", share: 2, half: true, params: { gain: 1.19, release: 0.18 }, make: ({ notes, seed }) => finish(room(bowed([[notes[0]]], 0.5, 4.4, seed, { players: 2, body: 4, low: 55, dark: 0.75, vibrato: 0.3, noise: 0.7, attack: 0.07, release: 0.4, swell: 1.5 }), -14, HALL), -3, 0.2) },
  [I_PAD]: { name: "strings", takes: 2, width: 1.4, params: { gain: 1.22, release: 0.35 }, make: (h) => section(h.notes, 2.2, h.seed) },
  [I_PAD_WIDE]: { name: "strings wide", takes: 2, width: 1.5, params: { gain: 1.31, release: 0.35 }, make: (h) => section(h.notes, 2.2, h.seed) },
  [I_PAD_MOVED]: { name: "strings turn", width: 1.4, params: { gain: 1.24, release: 0.5 }, make: (h) => section(h.notes, 2.6, h.seed, { attack: 0.1, lean: 0.9, bright: -2 }) },
  [I_PAD_LAST]: { name: "last strings", width: 1.4, half: true, params: { gain: 1.37, release: 1 }, make: (h) => section(h.notes, 6, h.seed, { attack: 0.4, bright: -8, release: 4 }) },
  [I_STROKE]: { name: "short bows", takes: 4, layers: [{ from: 0.8, vel: 0.75 }, { from: 0, vel: 0.45 }], width: 1.3, params: { gain: 1.54, release: 0.12 }, make: (h) => short(h.notes, h.vel, h.seed, 4) },
  [I_RELAY]: { name: "pair", takes: 2, params: { gain: 1.44, release: 0.12 }, make: (h) => short(h.notes, 0.55, h.seed, 6) },
  [I_CELLO]: { name: "cello", share: 2, takes: 2, params: { gain: 1.1, release: 0.4 }, make: ({ notes, seed }) => finish(room(bowed([[notes[0]]], 0.45, 2.5, seed, { players: 1, body: 7, low: 95, dark: 0.95, vibrato: 1, noise: 0.9, attack: 0.2, release: 0.5, swell: 2 }), -9, HALL), -3, 0.3) },
  [I_LEAD]: { name: "clarinet", share: 2, params: { gain: 1.39, release: 0.16 }, make: ({ notes, seed }) => clarinet(notes[0], 0, 3.8, seed) },
  [I_LEAD_UP]: { name: "clarinet up", params: { gain: 1.44, release: 0.16 }, make: ({ notes, seed }) => clarinet(notes[0], -2, 2.1, seed) },
  [I_LEAD_DOWN]: { name: "clarinet down", params: { gain: 1.26, release: 0.16 }, make: ({ notes, seed }) => clarinet(notes[0], SLID[notes[0]], notes[0] === G4 - 12 ? 3.3 : 3, seed) },
  [I_ANSWER]: { name: "guitar", share: 3, takes: 2, params: { gain: 1.34, release: 0.25 }, make: ({ notes, seed }) => finish(room(plucked([[notes[0]]], 0.5, 1.6, seed, { kind: "steel", mute: 0.2, place: 0.32, finger: 0.5 }), -12, HALL), -3, 0.3) },
  [I_RING]: { name: "vibraphone", params: { gain: 0.92, release: 0.8 }, make: ({ notes: [n], seed }) => {
    const g = new Rng(seed), one = audio(34 * STEP + 0.6);
    // Two hands in 16ths, never even, falling away. The other hand plays the fifth.
    for (let i = 0; i < 32; i++) add(one, bars("vibraphone", [[i % 2 ? n + 7 : n]], 0.3 + 0.3 * g.next(), 1.2, seed + i, { hard: 0.4, decay: 14 }), i * STEP + 0.006 * g.next(), db(-0.25 * i - (i % 2 ? 5 : 0) - 3 * g.next()));
    return finish(room(mix([one, 0], [bars("glass", [[n]], 0.2, 34 * STEP + 0.6, seed, { hard: 0, decay: 0.6 }), -17]), -10, HALL), -3, 0.6);
  } },
  [I_WASH]: { name: "far piano", share: 3, width: 1.4, params: { gain: 0.88, release: 0.9 }, make: (h) => finish(room(piano(strum(h), 0.3, 3, h.seed, { felt: 1, detune: 1, halo: 1.5, body: 17 }), 3, { t60: 4, size: 18, dark: 1800, seed: 43 }), -3, 0.8) },
  // Soft mallets, about 13 strokes a second, from nothing.
  [I_ROLL]: { name: "cymbal roll", drum: true, params: { gain: 0.74, release: 0.9 }, make: ({ seed }) => {
    const g = new Rng(seed), out = audio(2.2);
    for (let i = 0; i < 19; i++) add(out, cymbal(0.1 + 0.03 * i, seed + i, { crash: 0.9, dark: 0.95, seconds: 1.6 }), i * 0.074 + 0.008 * g.next(), db(-26 + 1.4 * i));
    return finish(room(out, -8, HALL), -3, 0.7);
  } },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "cold-relay", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Cold Relay";
  s.bpm = 174;
  s.ticksPerRow = TICKS;
  s.seed = 23;
  s.globals = newGlobals({
    masterGain: 1.1, masterDrive: 0.04, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.4, limiterReleaseMs: 25,
    // Half-note echoes that cross sides.
    delayDivision: 6, delayFeedback: 0.6, delayReturn: 1, delayHp: 300, delayLp: 2600, delayWow: 0.08, delayFlutter: 0, delayDrive: 0.05, delayToReverb: 0.25, delayCrossfeed: 0.7,
    reverbModel: 1, reverbDecaySeconds: 4, reverbDampingHz: 4000, reverbHp: 230, reverbReturn: 1, duckDepth: 0,
  });
  s.chords[CLOSE] = { name: "Fm9(11)", intervals: [0, 3, 5, 10, 14] }; // F3 Ab3 Bb3 Eb4 G4, with C4 in the tone
  s.chords[WIDE] = { name: "Fm9(11) wide", intervals: [0, 7, 11, 14, 21] }; // Ab3 Eb4 G4 Bb4 F5, with C4 in the tone
  s.chords[MOVED] = { name: "Dbmaj9/F", intervals: [0, 8, 15, 19, 22] }; // F3 Db4 Ab4 C5 Eb5
  for (const [i, name, semitones] of [[THIRD, "third", 4], [FOURTH, "fourth", 5], [FIFTH, "fifth", 7], [SIXTH, "sixth", 9]] as const) s.chords[i] = { name, intervals: [0, semitones] };

  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_BASS, INST_TYPE.sub, "sub", { gain: 1, harmonics: 0.01, harmonic2: 0.12, lp: 300, attack: 0.006, decay: 1, sustain: 1, release: 0.04 });
  ins(I_FLOOR, INST_TYPE.hat, "noise floor", { gain: 0.02, hp: 1000, bp: 2200, bpQ: 1.2, metallic: 0, attack: 0.6, decay: 1, sustain: 1, release: 1 });

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("snare", SNARE, I_SNARE, { reverbSend: 0.05 }), c("brush and rim", BRUSH, I_BRUSH, { reverbSend: 0.12 }), c("hat", HAT, I_HAT, { pan: -0.1 }), c("ride", RIDE, I_RIDE, { hpHz: 1200, pan: 0.15 }),
    c("sub", BASS, I_BASS), c("bowed bass", BOWED, I_BOWED, { hpHz: 70, cutoff: 900 }),
    c("strings", PAD, I_PAD, { reverbSend: 0.25 }), c("cello", CELLO, I_CELLO, { hpHz: 100, cutoff: 1800, pan: 0.12, reverbSend: 0.3 }),
    c("clarinet", LEAD, I_LEAD, { hpHz: 120, pan: -0.12, delaySend: 0.4, reverbSend: 0.3 }), c("guitar", ANSWER, I_ANSWER, { hpHz: 120, cutoff: 4500, delaySend: 0.5, reverbSend: 0.35 }),
    c("vibes left", RING_L, I_RING, { hpHz: 250, pan: -0.35, reverbSend: 0.5 }), c("vibes right", RING_R, I_RING, { hpHz: 250, pan: 0.5, reverbSend: 0.6 }),
    c("far piano", WASH, I_WASH, { hpHz: 250, cutoff: 3000, delaySend: 0.2, reverbSend: 0.7 }), c("air", AIR, I_FLOOR, { width: 0.8, widthHz: 600 }), c("riser", RISER, I_ROLL, { hpHz: 200, reverbSend: 0.2 }),
  ], CHANNEL_COUNT);
  // The high-pass on the drum loop, 24 dB an octave. The song lanes switch it on and move it.
  for (const ch of LOOP) s.channels[ch].inserts[0] = newInsert(1, { on: 0, shape: 3, hz: 440, slope: 1 });

  const patterns: Pattern[] = [], seen = new Map<string, number>();
  s.order = [];
  for (let first = 1; first <= BARS; first += 4) {
    const p = newPattern(patternName(inRange(first, 129, 160) ? first : original(first)), CHANNEL_COUNT);
    for (let i = 0; i < 4; i++) for (const part of PARTS) if (part !== pad || !inRange(first, 129, 160)) part(p, original(first + i), i * 16);
    for (let i = 0; i < 4; i++) for (const part of [strokes, relay]) part(p, first + i, i * 16); // what a repeated section adds
    const key = JSON.stringify(p.cells);
    if (!seen.has(key)) { seen.set(key, patterns.length); patterns.push(p); }
    s.order.push(seen.get(key)!);
  }
  s.patterns = patterns;

  const songLane = barLanes(BARS), vol = chSpec("volume"), eq = insertTypeSpec(1)!.params;
  const ON = eq.find((x) => x.key === "on")!, HZ = eq.find((x) => x.key === "hz")!;
  s.songLanes = [
    ...LOOP.map((ch) => songLane(insertId(ch, 0, ON.index), ON, (b) => (loopOnly(original(b)) ? 1 : 0))),
    ...LOOP.map((ch) => songLane(insertId(ch, 0, HZ.index), HZ, loopFilter, (b) => inRange(b, 122, 128))),
    songLane(channelId(PAD, CH.hpHz), chSpec("hpHz"), padHighPass, (b) => b <= 16 || b > 185),
    songLane(channelId(PAD, CH.cutoff), chSpec("cutoff"), padCutoff, (b) => inRange(b, 98, 112) || b > 177),
    songLane(channelId(PAD, CH.volume), vol, (b) => VOL[PAD] * db(inRange(b, 129, 160) ? 1 : padLevel(b)), (b) => b > 185),
    // The filtered loop stays behind the pad.
    ...LOOP.map((ch) => songLane(channelId(ch, CH.volume), vol, (b) => VOL[ch] * db(!loopOnly(original(b)) ? 0 : inRange(b, 121, 127) ? -7 : -5))),
    // In the breakdown the bass line plays without its sub.
    songLane(channelId(BASS, CH.volume), vol, (b) => (inRange(b, 113, 128) ? 0 : VOL[BASS])),
    songLane(channelId(BOWED, CH.volume), vol, (b) => VOL[BOWED] * db(inRange(b, 113, 128) ? 4 : 0)),
    // In bars 145-160 the answers step back behind the short bows.
    songLane(channelId(ANSWER, CH.volume), vol, (b) => VOL[ANSWER] * db(inRange(b, 145, 160) ? -5 : 0)),
    // Without the string chord, the cello inside it comes forward.
    songLane(channelId(CELLO, CH.volume), vol, (b) => VOL[CELLO] * db(any(b, [65, 80], [145, 160]) ? 3 : 0)),
  ];
  return s;
}
