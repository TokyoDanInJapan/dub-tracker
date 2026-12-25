// "Long Exposure": 174 BPM, B flat minor / D flat major, 208 bars. An original song. Its kinds of part, sounds and shape come from the
// TPP tracks (tpp01.ts to tpp13.ts); its notes, bass line and drum loops are its own. Steps are 16ths from 1, and bars count from 1.
//
// The first half moves in half time and holds back: a low voice floats on 3rds and 5ths of the chords, and the sub, which has the roots, comes late
// and quiet. In bar 95 Gbmaj9 is struck two bars early. It is held for six bars, and the two-step arrives under it at bar 97.
//   1-32 intro | 33-94 half time, sub from 65 | 95-96 gap | 97-142 first drop | 143-160 gap and breakdown | 161-190 second drop |
//   191-192 gap | 193-200 half time again, losing parts | 201-208 last chord.
//
// The kinds of part come from the TPP tracks. All the sounds are modelled samples of a chamber group and two drum kits (tools/instruments),
// except the sine sub and a very quiet noise bed:
// - Half-time kit (TPP 10 and TPP 3): a loose kit in a big room. Felt bass drum, floor tom, brush sweeps, side stick, shaker, and a backbeat of
//   hands on 9 and then a slack snare on 11, in a lopsided 2-bar loop.
// - Two-step (TPP 2, TPP 9): a tight kit in a small room. Three snare layers: the drum, a deeper drum, and the wires as the room hears them. The loop is 1 11 | 1 8 11.
// - Bass: the sine (TPP 13), and in the drops an octave above it a double bass, plucked, with a second one bowed under it (TPP 4's overtones).
// - Low voice (TPP 1): a solo cello on lines that avoid the roots. In the build a second cello joins, and both press harder.
// - Keys (TPP 13, TPP 5): an electric piano, played softly. Its two hands swing slowly from side to side, in 4ths and 5ths.
// - Pad (TPP 2): strings that swell on each chord. Three players a note with little bow, then five with more from bar 81. They come early in the second drop.
// - Late notes (TPP 4): a solo viola enters late over each chord, on notes that the chord does not have.
// - Shimmer (TPP 4) and high bed (TPP 13), on one channel: the rims of glasses, bowed, and very quiet high strings that change bow every two bars.
// - Bells (TPP 1): a vibraphone with soft mallets, on two sides. In the drops the mallets are harder, and a small cast bell is struck with it. Echoes cross over.
// - Pluck and wash (TPP 2): a harp in a two-bar cell of nine notes, with a late and a short version. The wash is the same harp in a very long room.
// - Rise and crash (TPP 2, TPP 4): soft mallets rolling on a cymbal, then a dark crash.
import { CH, G, INST_TYPE } from "../web/src/contract.gen.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { add, audio, Biquad, Body, clamp, filter, finish, gainOf, midiHz, Rng, room, SR, warm, type Audio } from "../tools/instruments/dsp.ts";
import { planKit, strum, type Kit } from "../tools/instruments/kit.ts";
import { bars, bell, bowed, clap, cymbal, electricPiano, hat, kick, plucked, rim, shaker, snare, tom, type BowOpts } from "../tools/instruments/models.ts";
import { HASHES } from "./samples/long-exposure.ts";
import { barLanes, chSpec, db, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import { type Cell, emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";

const BARS = 208, CHANNEL_COUNT = 20, INSTRUMENT_SLOTS = 30, TICKS = 12, NOTE_OFF = 254;
const KICK = 0, SNARE = 1, SNARE_BODY = 2, SNARE_TOP = 3, HAT = 4, SHAKER = 5, CLAP = 6, KNOCK = 7, BASS = 8, LOW = 9, KEYS_LO = 10, KEYS_HI = 11,
  PAD = 12, LATE = 13, HIGH = 14, BELL_L = 15, BELL_R = 16, PLUCK = 17, AIR = 18, BED = 19;
const I_KICK_SLOW = 1, I_KICK = 2, I_SNARE = 3, I_SNARE_BODY = 4, I_SNARE_TOP = 5, I_HAT = 6, I_SHAKER = 7, I_CLAP = 8, I_SLACK = 9, I_TOM = 10, I_SWEEP = 11, I_TICK = 12,
  I_LOW_MORE = 13, I_BASS = 14, I_LOW = 15, I_KEYS = 16, I_PAD = 17, I_LATE = 18, I_SHIMMER = 19, I_HIGH = 20, I_BELL = 21, I_BELL_SOFT = 22, I_PLUCK = 23, I_WASH = 24, I_RISER = 25,
  I_CRASH = 26, I_BED = 27, I_LAST = 28, I_THROB = 29, I_PAD_FULL = 30;
const Eb1 = 27, F1 = 29, Gb1 = 30, Ab1 = 32, Bb1 = 34, F2 = 41, Gb2 = 42, Ab2 = 44, Bb2 = 46, Db3 = 49, Eb3 = 51, F3 = 53, Gb3 = 54, Ab3 = 56, Bb3 = 58, Db4 = 61, Eb4 = 63, F4 = 65,
  Ab4 = 68, Bb4 = 70, C5 = 72, Eb5 = 75, F5 = 77, Ab5 = 80, Bb5 = 82, C6 = 84, Db6 = 85, Eb6 = 87, F6 = 89;

// ------------------------------------------------------------------ helpers

type Part = (p: Pattern, b: number, o: number) => void;
type Hit = [step: number, db: number];
const any = (b: number, ...ranges: [number, number][]) => ranges.some(([a, z]) => inRange(b, a, z));
/** The bar in the 8-bar cycle, 1 to 8. */
const cyc = (b: number) => ((b - 1) % 8) + 1;
/** Place an event at a fractional step (from 1), with the cell's micro timing. */
function at(p: Pattern, o: number, step: number, ch: number, cell: Partial<Cell>) {
  const row = Math.ceil(step - 1.5); // a half step belongs to the row before it
  put(p, o + row, ch, { ...cell, micro: Math.max(-48, Math.min(48, Math.round((step - 1 - row) * 96))) });
}
const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
const hits = (p: Pattern, o: number, ch: number, inst: number, note: number, list: Hit[], more: Partial<Cell> = {}) => {
  for (const [s, v] of list) at(p, o, s, ch, { note, inst, vol: dbv(v), ...more });
};
/** A held part that rests is let go at the start of every pattern, so that equal bars stay equal patterns. */
const rest = (p: Pattern, b: number, o: number, ch: number) => { if (b % 4 === 1) put(p, o, ch, { note: NOTE_OFF }); };
const songChord = (note: number, chord: number) => ({ note, chord, flags: FLAG_SONG_CHORD });

// ------------------------------------------------------------------ where each part plays

/** The two bars before a new section have no drums, and the bass takes its turn there. */
const GAPS = [95, 127, 143, 191];
const slowDrums = (b: number) => any(b, [33, 94], [193, 200]);
const slowKick = (b: number) => any(b, [49, 94], [193, 198]);
const fastDrums = (b: number) => any(b, [97, 126], [129, 142], [161, 190]);
const bassOn = (b: number) => any(b, [65, 94], [97, 144], [161, 196]);
const lowOn = (b: number) => any(b, [25, 96], [145, 160], [193, 200]);
const slowKeysOn = (b: number) => any(b, [17, 48], [65, 80], [145, 160], [193, 200]);
const fastKeysOn = (b: number) => any(b, [113, 128], [161, 192]);
const padOn = (b: number) => any(b, [1, 24], [49, 64], [81, 128], [153, 176]);
const lateOn = (b: number) => any(b, [49, 64], [113, 128], [177, 192]);
const shimmerOn = (b: number) => any(b, [1, 32], [145, 158]);
const highOn = (b: number) => any(b, [129, 142], [177, 190]);
const bellsOn = (b: number) => any(b, [9, 80], [113, 144], [145, 160], [177, 200]);
const pluckOn = (b: number) => any(b, [81, 112], [129, 144], [153, 176]);
/** The wash is the pluck's cell over the last two bars of a cycle, where the pluck itself rests. */
const washOn = (b: number) => any(b, [113, 128], [177, 192]) && cyc(b) > 6;

// ------------------------------------------------------------------ drums

/** Half time, two bars. The backbeat falls on 9, then late, on 11. */
const SLOW = {
  kick: [[[1, 0]], [[1, -1], [8.2, -8]]] as Hit[][],
  clap: [[[9, 0]], [[11, -1]]] as Hit[][],
  sweep: [[[13.2, -2]], [[4.1, -7], [7.1, 0]]] as Hit[][],
  tom: [[[6.3, -3]], [[14.6, -6], [16.2, -1]]] as Hit[][],
  tick: [[[3, -5], [12, -2]], [[2.3, -7], [9, -1], [13, -6]]] as Hit[][],
};
/** A swung shaker in bar 6 of the cycle, and two hits that lead out of bar 8. */
const SWUNG_HITS: Hit[] = [[2.3, -6], [4.3, -1], [7, -8], [8.3, -3], [10.3, -9]];
const PICK_UP: Hit[] = [[15, -6], [16.3, -2]];
const slow: Part = (p, b, o) => {
  // Before the drums, one tick a bar in the distance.
  if (inRange(b, 17, 24)) hits(p, o, SHAKER, I_TICK, 60, [b % 2 ? [7, -1] : [15.2, -4]]);
  if (!slowDrums(b)) return;
  const half = b % 2 ? 0 : 1, c = cyc(b);
  if (slowKick(b)) hits(p, o, KICK, I_KICK_SLOW, 36, SLOW.kick[half]);
  hits(p, o, HAT, I_SWEEP, 60, SLOW.sweep[half].map(([s, v]): Hit => [s - 0.45, v]));
  hits(p, o, CLAP, half ? I_SLACK : I_CLAP, 48, SLOW.clap[half]);
  hits(p, o, KNOCK, I_TOM, 48, SLOW.tom[half]);
  if (c === 6 && b > 64) hits(p, o, SHAKER, I_SHAKER, 60, SWUNG_HITS);
  else hits(p, o, SHAKER, I_TICK, 60, SLOW.tick[half]);
  if (c === 8) hits(p, o, SHAKER, I_SHAKER, 60, PICK_UP);
};

/** The two-step, two bars. The second drop adds a kick on 3 and the first half's clap: both tempos at once. */
const FAST = {
  kick: [[[1, 0], [11, 0]], [[1, 0], [8, -3], [11, 0]]] as Hit[][],
  hat: [[[3, -2], [7, 0], [9, -6], [15, -1]], [[1, -5], [3, -3], [6, -8], [7, 0], [11, -4], [15, -2]]] as Hit[][],
  shaker: [[[2.2, -5], [4.2, -2], [8.2, 0], [10.2, -4], [12.2, -7], [16.2, -2]], [[2.2, -6], [4.2, -3], [8.2, -1], [12.2, 0], [14.2, -7], [16.2, -4]]] as Hit[][],
};
const fast: Part = (p, b, o) => {
  if (!fastDrums(b)) return;
  const half = b % 2 ? 0 : 1, again = b >= 161;
  hits(p, o, KICK, I_KICK, 34, again && !half ? [...FAST.kick[0], [3, -2]] : FAST.kick[half]);
  // The last bar before a gap has an extra, softer snare.
  const back: Hit[] = [[5, 0], [13, 0], ...(GAPS.includes(b + 1) ? [[16, -8] as Hit] : [])];
  hits(p, o, SNARE, I_SNARE, 48, back); hits(p, o, SNARE_BODY, I_SNARE_BODY, 29, back); hits(p, o, SNARE_TOP, I_SNARE_TOP, 36, back);
  hits(p, o, HAT, I_HAT, 60, FAST.hat[half]);
  hits(p, o, SHAKER, I_SHAKER, 60, FAST.shaker[half]);
  if (again) hits(p, o, CLAP, half ? I_SLACK : I_CLAP, 48, [[half ? 11 : 9, -9]]);
};

// ------------------------------------------------------------------ harmony

const GB = 0, DB_F = 1, EB = 2, AB = 3, BB = 4;
/** Name and notes of each pad chord. The bass has the roots Gb, F, Eb, Ab and Bb. */
const CHORDS: [name: string, notes: number[]][] = [
  ["Gbmaj9", [Gb3, Bb3, Db4, F4, Ab4]], ["Db add9 on F", [F3, Ab3, Db4, Eb4, Ab4]], ["Ebm11", [Gb3, Db4, Eb4, Ab4, Bb4]], ["Ab13sus", [Gb3, Bb3, Db4, F4]], ["Bbm9", [Ab3, Db4, F4, C5]],
];
/** One 8-bar cycle: [cycle bar, step, chord]. Ebm11 and Bbm9 come a beat after their bass note. */
const CHANGES: [number, number, number][] = [[1, 1, GB], [3, 1, DB_F], [5, 5, EB], [7, 1, AB], [8, 5, BB]];
/** The turn: Gbmaj9 comes two bars early, and is held for six bars under the change of drums. */
const HELD = { from: 95, to: 100 };
const chordAt = (b: number, step: number) => {
  if (inRange(b, HELD.from, HELD.to)) return GB;
  let now = BB;
  for (const [cb, s, i] of CHANGES) if (cb * 16 + s <= cyc(b) * 16 + step) now = i;
  return now;
};

/** Bowed notes speak late, so they start a little before the step. */
const EARLY_BOW = 0.45;
/** From this bar the strings and the cello have more players. */
const FULL_FROM = 81;
const pad: Part = (p, b, o) => {
  if (!padOn(b)) { if (b < 201) rest(p, b, o, PAD); return; }
  // In the second drop each chord of the cycle after the first is struck two steps early.
  const early = b >= 161 ? 2 : 0;
  const strike = (step: number, i: number) => {
    at(p, o, step - EARLY_BOW, PAD, { ...songChord(CHORDS[i][1][0], i), inst: b < FULL_FROM ? I_PAD : I_PAD_FULL, vol: 64 });
    // The chord before it is let go a step earlier, so that the two do not hold voices together.
    if (step > 1) at(p, o, step - 1, PAD, { note: NOTE_OFF });
  };
  if (b === HELD.from) strike(1, GB);
  // The strings hold this chord by changing bow every two bars.
  if (inRange(b, HELD.from, HELD.to)) { if (b > HELD.from && (b - HELD.from) % 2 === 0) strike(1, GB); return; }
  for (const [cb, s, i] of CHANGES) {
    if (cb === cyc(b) && (s > early || cb === 1)) strike(Math.max(1, s - early), i);
    if (s <= early && cb === cyc(b) + 1) strike(16 + s - early, i);
  }
  const next = b + 1;
  if ((padOn(next) || cyc(b) === 8) && (!early || cyc(b) === 8) && (next === HELD.from || (!inRange(next, HELD.from, HELD.to) && CHANGES.some(([cb, s]) => cb === cyc(next) && s === 1)))) put(p, o + 15, PAD, { note: NOTE_OFF });
};

// Bass: [cycle bar, step, note]. A note slides to the next, and each cycle starts with a new attack.
// Bb comes a step early, and under the two-step Ab comes a third of a step late: on the beat they met the kick in the opposite phase.
type Tone = [bar: number, step: number, note: number];
const BASS_LINE: Tone[] = [[1, 1, Gb1], [3, 1, F1], [5, 1, Eb1], [7, 1, Ab1], [7, 16, Bb1]];
const AB_LATE = 0.33;
/** The last four bars before a gap: the line moves on early, and its turn falls where the drums are silent. */
const BASS_TURN: Tone[] = [[5, 1, Eb1], [6, 9, Bb1], [7, 1, Ab1], [8, 5, Bb1], [8, 13, F1]];
const turning = (b: number) => GAPS.some((g) => g > 95 && inRange(b, g - 2, g + 1));
const bass: Part = (p, b, o) => {
  if (!bassOn(b)) { if (b < 201 && (b % 4 === 1 || b === 95)) put(p, o, BASS, { note: NOTE_OFF }); return; }
  if (!inRange(b, 98, HELD.to)) for (const [cb, s, note] of turning(b) ? BASS_TURN : BASS_LINE) if (cb === cyc(b)) {
    const step = s + (note === Ab1 && fastDrums(b) ? AB_LATE : 0);
    at(p, o, step, BASS, { note, inst: I_BASS, vol: 64 });
    // In the drops the low voice rests, and its channel has the double bass, an octave above the sine.
    if (!lowOn(b)) at(p, o, step, LOW, { note: note + 12, inst: I_THROB, vol: 64 });
  }
  // The sub holds Gb for four bars here. The double bass plays it again half way.
  if (b === HELD.to - 1) put(p, o, LOW, { note: Gb1 + 12, inst: I_THROB, vol: dbv(-2) });
  if (cyc(b) === 8) at(p, o, 16.5, BASS, { note: NOTE_OFF });
};
/** The low voice. Alone, it lies on 3rds and 5ths of the chords and falls to F2. Over the sub it moves among three tones, none of them the root under it. */
const LOW_ALONE: Tone[] = [[1, 1, Gb2], [3, 1, Ab2], [5, 1, Bb2], [7, 1, Ab2], [8, 5, F2]];
const LOW_OVER: Tone[] = [[1, 1, Db3], [3, 5, Eb3], [5, 1, Bb2], [7, 5, Db3]];
const low: Part = (p, b, o) => {
  if (!lowOn(b)) { if (!bassOn(b)) rest(p, b, o, LOW); return; }
  // In the gap it goes down to Gb, the root of the chord that is already there.
  if (b >= HELD.from && b < 97) { if (b === HELD.from) put(p, o, LOW, { note: Gb2, inst: I_LOW, vol: 64 }); return; }
  for (const [cb, s, note] of any(b, [65, 94], [193, 200]) ? LOW_OVER : LOW_ALONE) if (cb === cyc(b)) at(p, o, s - EARLY_BOW, LOW, { note, inst: inRange(b, FULL_FROM, 94) ? I_LOW_MORE : I_LOW, vol: 64 });
};

/** The keys: two hands, each with two notes of the chord, which swing to opposite sides. */
const HANDS: [lo: [number, number], hi: [number, number]][] = [[[Gb3, Db4], [F4, Bb4]], [[Ab3, Eb4], [Eb4, Bb4]], [[Bb3, Eb4], [F4, Ab4]], [[Gb3, Db4], [Eb4, Bb4]], [[Ab3, Db4], [F4, C5]]];
const LO = 0, HI = 1;
type KeyHit = [bar: number, step: number, hand: number, db: number, steps: number];
const KEYS_SLOW: KeyHit[] = [
  [1, 4, LO, 0, 18], [1, 11.3, HI, -3, 17], [2, 14, HI, -8, 12], [3, 8, LO, -1, 18], [3, 10.1, HI, -4, 20], [5, 7.4, HI, -1, 18], [5, 12, LO, -2, 18],
  [6, 12, HI, -7, 14], [7, 6, LO, -1, 14], [7, 11, HI, -4, 14], [8, 8, HI, 0, 9], [8, 13.2, LO, -4, 4],
];
const KEYS_FAST: KeyHit[] = [
  [1, 4, HI, 0, 8], [1, 14, LO, -3, 9], [2, 10, HI, -6, 7], [3, 6, LO, 0, 9], [3, 12, HI, -2, 8], [4, 8, HI, -7, 7],
  [5, 8, HI, 0, 9], [6, 2, LO, -2, 9], [6, 12, HI, -5, 7], [7, 4, LO, -1, 9], [7, 10, HI, -2, 7], [8, 7, HI, 0, 8], [8, 14, LO, -4, 3],
];
const INTERVAL_CHORD: Record<number, number> = { 3: 8, 5: 9, 7: 10 };
const keys: Part = (p, b, o) => {
  const line = slowKeysOn(b) ? KEYS_SLOW : fastKeysOn(b) ? KEYS_FAST : [];
  for (const [cb, s, hand, v, steps] of line) if (cb === cyc(b)) {
    const [a, z] = HANDS[chordAt(b, s)][hand];
    at(p, o, s, hand ? KEYS_HI : KEYS_LO, { ...songChord(a, INTERVAL_CHORD[z - a]), inst: I_KEYS, vol: dbv(v), ...gate(steps) });
  }
};

/** One more note over each chord, late, which the pad does not have. */
const LATE_NOTES: Tone[] = [[1, 13, C5], [3, 11, Bb4], [5, 13, F4], [7, 9, Eb5], [8, 11, Eb5]];
const late: Part = (p, b, o) => {
  if (!lateOn(b)) { rest(p, b, o, LATE); return; }
  for (const [cb, s, note] of LATE_NOTES) if (cb === cyc(b)) at(p, o, s - EARLY_BOW, LATE, { note, inst: I_LATE, vol: 64 });
};

// Tones that every chord of the cycle shares, held. The shimmer swells every two bars; the high strings change bow as often.
const SHIMMER_CHORD = 5, HIGH_CHORD = 6, LAST_CHORD = 7;
const high: Part = (p, b, o) => {
  if (shimmerOn(b)) { if (b % 2) put(p, o, HIGH, { ...songChord(Bb4, SHIMMER_CHORD), inst: I_SHIMMER, vol: 64 }); return; }
  if (highOn(b)) { if (b % 2) put(p, o, HIGH, { ...songChord(Ab4, HIGH_CHORD), inst: I_HIGH, vol: 64 }); return; }
  if (b % 4 === 1 || highOn(b - 1) || shimmerOn(b - 1)) put(p, o, HIGH, { note: NOTE_OFF });
};
/** The last chord: Bbm9 with its 11th, struck once. The sub leaves it after two bars, and one bell crosses it. */
const last: Part = (p, b, o) => {
  if (b === 201) put(p, o, PAD, { ...songChord(Bb3, LAST_CHORD), inst: I_LAST, vol: 64 });
  if (b === 201) put(p, o, BASS, { note: Bb1, inst: I_BASS, vol: 64 });
  if (b === 201) put(p, o + 10, BELL_L, { note: F6, inst: I_BELL_SOFT, vol: dbv(-4) });
  if (b === 203) put(p, o, BASS, { note: NOTE_OFF });
  if (b === 207) put(p, o, PAD, { note: NOTE_OFF });
};

// ------------------------------------------------------------------ bells and pluck

/** [cycle bar, step, note, dB] */
type Note = [bar: number, step: number, note: number, db: number];
/** Groups of bells, with rests between. A group stays on one side, and the delay answers from the other. */
const BELLS_ONE: Note[][] = [
  [[1, 7.1, Ab5, -3], [1, 10.3, Eb6, -8], [1, 14.9, Ab5, -11], [2, 3.2, F6, -7]], [[5, 12.1, Db6, -2]], [[7, 5.8, Bb5, -4], [7, 7.1, F6, -9], [8, 2.2, C6, -5], [8, 3.9, Eb6, -12]],
];
const BELLS_TWO: Note[][] = [[[3, 10.1, Ab4, 0], [3, 11, Eb5, -5], [3, 15.8, Ab5, -8], [4, 7, Bb5, -9]], [[6, 14.1, F5, -4], [7, 4.1, F6, -9]], [[8, 12.1, Eb5, -2]]];
/** At full speed: a falling group seven steps apart, against an echo of three, and one that rises in level off that grid. */
const BELLS_FAST: Note[][] = [
  [[1, 4, Ab5, -1], [1, 11, F5, -5], [2, 2, Eb6, -7], [2, 9, Ab5, -10]], [[4, 14, Eb5, -5], [5, 6.4, Bb5, -1], [5, 12, F5, -7]], [[7, 10.2, Bb5, -3], [8, 3, C6, -6], [8, 10, Eb6, -10]],
];
/** The same with fewer notes, a bar late, for the bars where the pluck and the high bed play too. */
const BELLS_THIN: Note[][] = [[[2, 6, F5, -2], [2, 11.2, Ab5, -6]], [[4, 14, Eb5, -5], [5, 6.4, Bb5, -1], [5, 12, F5, -7]], [[7, 4, Bb5, -4], [8, 10, Eb6, -9]]];
const bells: Part = (p, b, o) => {
  if (!bellsOn(b)) return;
  const running = any(b, [113, 144], [177, 192]), line = inRange(b, 129, 144) ? BELLS_THIN : running ? BELLS_FAST : any(b, [17, 24], [49, 64], [153, 160]) ? BELLS_TWO : BELLS_ONE;
  const inst = running || inRange(b, 153, 160) ? I_BELL : I_BELL_SOFT;
  line.forEach((group, i) => {
    for (const [cb, s, note, v] of group) if (cb === cyc(b)) at(p, o, s, i % 2 ? BELL_R : BELL_L, { note, inst, vol: dbv(v) });
  });
};

/** The two-bar cell: [bar of two, step, which of the four tones, dB]. The holes are where the echo and the reverb are heard. */
type CellHit = [half: number, step: number, tone: number, db: number];
const CELL: CellHit[] = [
  [1, 3, 0, 0], [1, 6, 1, -4], [1, 8, 2, -2], [1, 13, 0, -1], [1, 16, 3, -7], [2, 3, 2, -3], [2, 7, 1, -5], [2, 10, 0, -1], [2, 12, 3, -6],
];
/** In bars 3 and 4 of the cycle it stumbles, and its last note comes late. In bars 7 and 8 it breaks off, and the echo finishes it. */
const CELL_LATE: CellHit[] = [[1, 3, 0, 0], [1, 6, 1, -4], [1, 8, 2, -2], [1, 13, 0, -1], [2, 4, 2, -3], [2, 6, 1, -6], [2, 10, 0, -2], [2, 15, 3, -5]];
const CELL_SHORT = CELL.filter(([half, s]) => half === 1 || s < 10);
const cellOf = (c: number) => (c === 3 || c === 4 ? CELL_LATE : c > 6 ? CELL_SHORT : CELL);
/** The cell's four tones on each chord. Most stay; one or two move. */
const TONES: number[][] = [[F4, Ab4, Db4, Bb3], [F4, Ab4, Eb4, Db4], [Eb4, Bb4, Db4, Bb3], [F4, Ab4, Eb4, Bb3], [F4, Ab4, Db4, Ab3]];
const pluck: Part = (p, b, o) => {
  if (!pluckOn(b) && !washOn(b)) return;
  for (const [half, s, tone, v] of cellOf(cyc(b))) if (half === (b % 2 ? 1 : 2)) {
    at(p, o, s, PLUCK, { note: TONES[chordAt(b, s)][tone], inst: washOn(b) ? I_WASH : I_PLUCK, vol: dbv(v) });
  }
};

// ------------------------------------------------------------------ noise

/** Bars in which the riser climbs, two at a time, each into a crash. */
const RISES = [95, 159];
const air: Part = (p, b, o) => {
  if (RISES.includes(b)) put(p, o, AIR, { note: 60, inst: I_RISER, vol: 64 });
  if (b === 97 || any(b, [161, 176]) && cyc(b) === 1) put(p, o, AIR, { note: 60, inst: I_CRASH, vol: 64 });
};
/** Struck every 4 bars over its own tail, so that playback can start anywhere. */
const bed: Part = (p, b, o) => {
  if (b <= 201 && b % 4 === 1) put(p, o, BED, { note: 60, inst: I_BED, vol: 64 });
  if (b === 206) put(p, o, BED, { note: NOTE_OFF });
};

const PARTS: Part[] = [slow, fast, pad, bass, low, keys, late, high, last, bells, pluck, air, bed];

// ------------------------------------------------------------------ levels

const VOL: Record<number, number> = {
  [KICK]: 0.9, [SNARE]: 0.82, [SNARE_BODY]: 0.85, [SNARE_TOP]: 0.86, [HAT]: 1.02, [SHAKER]: 0.6, [CLAP]: 0.78, [KNOCK]: 0.8, [BASS]: 0.47, [LOW]: 1.2, [KEYS_LO]: 0.75, [KEYS_HI]: 0.75,
  [PAD]: 0.95, [LATE]: 0.6, [HIGH]: 0.42, [BELL_L]: 0.85, [BELL_R]: 0.85, [PLUCK]: 1.35, [AIR]: 0.4, [BED]: 0.3,
};
const firstHalf = (b: number) => b < 97;
const breakdown = (b: number) => inRange(b, 145, 160);
/** The build, bars 62 to 94: how far it has grown, from 0 to 1. The players, their pressure and the filters follow it. */
const grown = (b: number) => clamp((b - 62) / 32, 0, 1);
const build = (b: number) => inRange(b, 63, 94);
/** How far the strings' filter is open, bar by bar. */
const padCutoff = (b: number) => (b <= 32 ? 700 + b * 30 : b <= 62 ? 1700 : b <= 97 ? 1700 * 2 ** (1.3 * grown(b)) : b <= 128 ? 4200 : b <= 160 ? 1500 + Math.max(0, b - 152) * 250 : b <= 192 ? 4600 : 3000);
const padDb = (b: number) => (b < FULL_FROM ? -2 : b <= 96 ? -2 + 4 * ((Math.min(b, 94) - FULL_FROM) / 13) : b <= 112 ? 2 : b > 200 ? 1 : 0);
/** The pluck comes out from behind its filter over bars 81 to 97, and again in the breakdown. */
const pluckCutoff = (b: number) => (washOn(b) ? 5000 : b <= 97 ? 1100 * 2 ** (Math.max(0, b - 81) / 7.5) : breakdown(b) ? 1200 * 2 ** (Math.max(0, b - 153) / 3.5) : 4800);
const bedDb = (b: number) => (inRange(b, 33, 94) ? -9 : -6);


/** The level of the double bass, on the cello's channel. */
const THROB_DB = 0;
/** Section names for the patterns: [first bar, name]. */
const SECTIONS: [number, string][] = [[1, "opening"], [9, "opening, bells"], [17, "intro keys"], [25, "intro, low voice"], [33, "half time a, no kick"], [49, "half time b, kick and pad"], [65, "half time c, sub"],
  [81, "half time d, pluck"], [93, "gap, chord comes early"], [97, "drop 1a, held chord"], [101, "drop 1a"], [113, "drop 1b, keys"], [129, "drop 1c, high bed"], [145, "breakdown"], [161, "drop 2a, early chords"], [177, "drop 2b"],
  [193, "half time again"], [201, "last chord"]];

// ------------------------------------------------------------------ the instruments, modelled (tools/instruments)

const BAR = 240 / 174;
/** A wooden room for the players, a big live room for the slow kit, and a small one for the fast kit. */
const HALL = { t60: 1.3, size: 7, dark: 3600, seed: 57 }, LIVE = { t60: 0.8, size: 6, dark: 3200, seed: 42 }, BOOTH = { t60: 0.25, size: 2.5, dark: 3600, seed: 43 };
const bow = (notes: number[], vel: number, seconds: number, seed: number, wet: number, o: BowOpts): Audio => room(bowed(notes.map((n, i) => [n, 0, i ? 0 : -1.5]), vel, seconds, seed, o), wet, HALL);
/** Glasses rubbed on the rim: nearly pure tones that waver as the finger goes round, with a little of its friction. Two glasses a note. */
function rubbedGlass(notes: number[], seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed);
  notes.forEach((n, k) => [-1, 1].forEach((side) => {
    const f = midiHz(n) * 2 ** ((side * g.range(1, 3)) / 1200), turn = g.range(0.9, 1.5), late = g.range(0, 0.25), up = g.range(0.6, 0.9), p = [g.next(), g.next(), g.next()].map((x) => x * 6.283), skin = new Biquad("bp", f, 25), gl = 0.5 - 0.32 * side, level = 0.1 * gainOf([0, -2, -5][k] ?? -6);
    let flutter = 0;
    for (let i = Math.round(late * SR); i < out.l.length; i++) {
      const t = Math.max(0, i / SR - late), left = seconds - i / SR, w = 2 * Math.PI * f * t; flutter += (g.gauss() - flutter) * 0.0012;
      const env = (1 - Math.exp(-((t / up) ** 1.6) * 2)) * Math.min(1, left / 0.9) ** 1.3 * (1 + 0.22 * Math.sin(2 * Math.PI * turn * t + p[0]) + 2.5 * flutter);
      const x = level * env * (Math.sin(w + p[1]) + 0.13 * env * Math.sin(2 * w + p[2]) + 0.05 * env * Math.sin(3.01 * w) + 0.5 * skin.run(g.gauss()));
      out.l[i] += x * gl; out.r[i] += x * (1 - gl);
    }
  }));
  return out;
}
/** A brush drawn over a drum skin: a soft push of many wires, with the hollow of the drum under it. */
function sweep(seed: number, seconds: number): Audio {
  const out = audio(seconds), g = new Rng(seed), head = new Body(61, 4); let grain = 0;
  const bands = [0, 1].map(() => [240, 520, 1150, 2300, 3900].map((hz, i) => ({ f: new Biquad("bp", hz * g.range(0.95, 1.05), 0.9), a: [0.7, 1, 1, 0.45, 0.12][i] * head.gain(hz, 0) })));
  for (let i = 0; i < out.l.length; i++) {
    const t = i / SR; grain = Math.max(grain * 0.985, g.next() < 0.02 ? g.next() : 0);
    const env = (t < 0.07 ? (t / 0.07) ** 1.7 : Math.exp(-(t - 0.07) / 0.075)) * (0.5 + 0.8 * grain);
    [out.l, out.r].forEach((x, c) => { let y = 0; const n = g.gauss(); for (const b of bands[c]) y += b.f.run(n) * b.a; x[i] = y * env; });
  }
  return out;
}
/** Soft mallets rolling on a cymbal, faster and harder until it is choked. */
function roll(seed: number, seconds: number): Audio {
  const out = audio(seconds), g = new Rng(seed), strokes = [0, 1, 2].map((i) => cymbal(0.4, seed + i, { crash: 1, dark: 0.95, seconds: 2 }));
  for (let t = 0, i = 0; t < seconds - 0.05; i++) { const u = t / seconds; add(out, strokes[i % 3], t, gainOf(-30 + 30 * u ** 0.8 + g.gauss())); t += (0.13 - 0.05 * u) * g.range(0.9, 1.1); }
  return filter(out, ["hp", 420], ["lp", 5200]);
}
/** How many steps each pad chord lasts, by its notes. */
const PAD_STEPS: Record<string, number> = { [CHORDS[GB][1].join()]: 32, [CHORDS[DB_F][1].join()]: 36, [CHORDS[EB][1].join()]: 28, [CHORDS[AB][1].join()]: 20, [CHORDS[BB][1].join()]: 14 };
const padSeconds = (notes: number[]) => ((PAD_STEPS[notes.join()] + 1) / 16) * BAR + 0.3;

const kit = (): Kit => ({
  [I_KICK_SLOW]: { name: "felt kick", drum: true, width: 0.5, params: { gain: 1.07, release: 0.1 }, make: ({ seed }) => finish(warm(room(kick(0.6, seed, { hz: 48.2, fall: [22, 0.072], shell: 0.75, length: 0.42, beater: 0.3, ring: 0.8, seconds: 0.9 }), -13, LIVE), 0.2)) },
  [I_KICK]: { name: "kick", drum: true, params: { gain: 1.31, release: 0.05 }, make: ({ seed }) => finish(warm(room(kick(0.85, seed, { hz: 58.3, fall: [14, 0.054], shell: 1.05, length: 0.27, beater: 0.6, ring: 0.5, seconds: 0.5 }), -18, BOOTH), 0.35)) },
  [I_SNARE]: { name: "snare", drum: true, takes: 2, params: { gain: 0.97, release: 0.1 }, make: ({ seed }) => finish(warm(room(snare(0.8, seed, { hz: 190, wires: 0.9, ring: 0.75, length: 0.1, dark: 0.55, seconds: 0.35 }), -15, BOOTH), 0.4)) },
  [I_SNARE_BODY]: { name: "deeper snare", drum: true, params: { gain: 0.8, release: 0.1 }, make: ({ seed }) => finish(warm(room(snare(0.7, seed, { hz: 168, wires: 0.45, ring: 0.8, length: 0.1, dark: 0.9, seconds: 0.4 }), -14, BOOTH), 0.4)) },
  [I_SNARE_TOP]: { name: "snare in the room", drum: true, width: 0.8, params: { gain: 0.76, release: 0.1 }, make: ({ seed }) => finish(room(snare(0.6, seed, { hz: 190, wires: 1, ring: 0.3, length: 0.12, brush: 0.3, dark: 0.6, seconds: 0.5 }), 3, { ...LIVE, t60: 0.45 })) },
  [I_HAT]: { name: "hat", drum: true, takes: 2, params: { gain: 0.96, release: 0.04 }, make: ({ seed }) => finish(room(hat(0.55, seed, { open: 0.08, dark: 0.6, seconds: 0.3 }), -14, BOOTH)) },
  [I_SHAKER]: { name: "shaker", drum: true, takes: 2, params: { gain: 0.6, release: 0.03 }, make: ({ seed }) => finish(room(shaker(0.6, seed, { hz: 3700, sweep: 0.25, dark: 0.5, seconds: 0.28 }), -14, BOOTH)) },
  [I_CLAP]: { name: "hands", drum: true, width: 0.7, params: { gain: 1.5, release: 0.1 }, make: ({ seed }) => finish(room(clap(0.7, seed, { hands: 4, dark: 0.6, seconds: 0.8 }), -5, LIVE)) },
  [I_SLACK]: { name: "slack snare", drum: true, width: 0.6, params: { gain: 1.66, release: 0.1 }, make: ({ seed }) => finish(warm(room(snare(0.6, seed, { hz: 152, wires: 0.9, ring: 0.9, length: 0.16, brush: 0.25, dark: 0.65, seconds: 0.8 }), -9, LIVE), 0.25)) },
  [I_TOM]: { name: "floor tom", drum: true, width: 0.6, params: { gain: 0.85, release: 0.1 }, make: ({ seed }) => finish(room(tom(116.5, 0.6, seed, { length: 0.45, felt: 0.5, seconds: 0.9 }), -11, LIVE)) },
  [I_SWEEP]: { name: "brush sweep", drum: true, width: 0.7, params: { gain: 0.64, release: 0.1 }, make: ({ seed }) => finish(filter(room(sweep(seed, 0.6), -9, LIVE), ["lp", 6000])) },
  [I_TICK]: { name: "side stick", drum: true, width: 0.6, params: { gain: 0.42, release: 0.05 }, make: ({ seed }) => finish(room(rim(0.4, seed, { hz: 380, seconds: 0.6 }), -8, LIVE)) },
  [I_LOW]: { name: "cello", share: 2, params: { gain: 0.52, release: 0.2 }, make: ({ notes, seed }) => finish(bow(notes, 0.55, 3.2, seed, -10, { players: 1, body: 3, low: 95, wait: 0.6, dark: 0.5, vibrato: 1, noise: 1, attack: 0.16, release: 0.3, swell: 3 }), -3, 0.2) },
  [I_LOW_MORE]: { name: "two cellos", share: 2, params: { gain: 0.46, release: 0.2 }, make: ({ notes, seed }) => finish(bow(notes, 0.9, 3.2, seed, -10, { players: 2, body: 3, low: 95, dark: 0.45, vibrato: 1.1, noise: 1, attack: 0.13, release: 0.3, swell: 3 }), -3, 0.2) },
  // The plucked bass gives the note its start, and the bowed one keeps it there.
  [I_THROB]: {
    name: "double bass", share: 3, half: true, params: { gain: 0.64, release: 0.12 }, make: ({ notes, seed }) => {
      const a = plucked([[notes[0]]], 0.6, 3, seed, { kind: "bass", finger: 0.7 }), b = bowed([[notes[0]]], 0.4, 3, seed, { players: 1, body: 4, low: 55, dark: 0.9, vibrato: 0.3, noise: 0.7, attack: 0.3, release: 0.3, swell: 2 });
      return finish(room(mix(a, b, -7), -16, { t60: 0.6, size: 4, dark: 2500, seed: 44 }), -3, 0.2);
    },
  },
  [I_KEYS]: { name: "electric piano", width: 1.3, params: { gain: 0.74, release: 0.18 }, make: (h) => finish(warm(room(electricPiano(strum(h, 0.012), 0.7, 1.95, h.seed, { bark: 0.65, tremolo: 0 }), -15, HALL), 0.25), -3, 0.25) },
  [I_PAD]: { name: "few strings", width: 1.4, params: { gain: 0.48, release: 0.45 }, make: ({ notes, seed }) => finish(bow(notes, 0.25, padSeconds(notes), seed, -9, { players: 3, dark: 0.85, vibrato: 0.6, noise: 0.8, attack: 0.18, release: 0.5, swell: 3 }), -3, 0.3) },
  [I_PAD_FULL]: { name: "strings", width: 1.4, params: { gain: 0.55, release: 0.45 }, make: ({ notes, seed }) => finish(bow(notes, 0.7, padSeconds(notes), seed, -9, { players: 5, dark: 0.5, vibrato: 1, noise: 0.8, attack: 0.12, release: 0.5, swell: 2.5 }), -3, 0.3) },
  [I_LATE]: { name: "viola", share: 2, params: { gain: 0.77, release: 0.4 }, make: ({ notes, seed }) => finish(bow(notes, 0.45, 3.1, seed, -7, { players: 1, body: 9, wait: 0.5, dark: 0.65, vibrato: 1, noise: 0.6, attack: 0.25, release: 0.5, swell: 2.5 }), -3, 0.3) },
  [I_SHIMMER]: { name: "glasses", params: { gain: 0.86, release: 0.9 }, make: ({ notes, seed }) => finish(room(rubbedGlass(notes, 3.5, seed), -4, HALL), -3, 0.4) },
  [I_HIGH]: { name: "high strings", params: { gain: 0.89, release: 0.9 }, make: ({ notes, seed }) => finish(bow(notes, 0.15, 3.5, seed, -3, { players: 3, dark: 0.95, vibrato: 0.5, noise: 0.5, attack: 0.7, release: 0.9, swell: 3 }), -3, 0.4) },
  [I_BELL_SOFT]: { name: "vibraphone", share: 4, params: { gain: 0.83, release: 0.6 }, make: (h) => finish(room(bars("vibraphone", [[h.notes[0]]], 0.5, 2.3, h.seed, { hard: 0.85, motor: 0.25, motorHz: 2.4 }), -9, HALL), -3, 0.8) },
  [I_BELL]: { name: "vibraphone and bell", share: 5, params: { gain: 0.65, release: 0.6 }, make: (h) => finish(room(mix(bars("vibraphone", [[h.notes[0]]], 0.65, 2.2, h.seed, { hard: 0.75, motor: 0.2, motorHz: 2.4 }), bell([[h.notes[0]]], 0.45, 2.2, h.seed, { hard: 0.3 }), -8), -10, HALL), -3, 0.8) },
  [I_PLUCK]: { name: "harp", share: 2, width: 1.3, takes: 2, params: { gain: 0.31, release: 0.45 }, make: (h) => finish(room(plucked([[h.notes[0]]], 0.75, 1.5, h.seed, { kind: "harp", place: 0.24, finger: 1.4 }), -12, HALL), -3, 0.5) },
  [I_WASH]: { name: "harp far away", share: 4, params: { gain: 0.24, release: 0.9 }, make: (h) => finish(room(plucked([[h.notes[0]]], 0.7, 2.4, h.seed, { kind: "harp", place: 0.24, finger: 1.2 }), 4, { t60: 3.2, size: 18, dark: 3000, seed: 45 }), -3, 0.8) },
  [I_RISER]: { name: "cymbal roll", drum: true, width: 0.8, params: { gain: 1.61, release: 0.3 }, make: ({ seed }) => finish(room(roll(seed, 2 * BAR), -8, HALL), -3, 0.04) },
  [I_CRASH]: { name: "crash", drum: true, width: 0.8, params: { gain: 1.71, release: 0.8 }, make: ({ seed }) => finish(filter(room(cymbal(0.65, seed, { crash: 1, dark: 0.85, seconds: 3.2 }), -9, HALL), ["hp", 350]), -3, 1.2) },
  // Struck keys, and strings that fade out by themselves.
  [I_LAST]: {
    name: "last chord", width: 1.4, half: true, params: { gain: 0.75, release: 2 }, make: (h) => {
      const a = electricPiano(strum(h, 0.03), 0.45, 9, h.seed, { bark: 0.2, tremolo: 0.2, tremoloHz: 1.5 }), b = bowed(h.notes.map((n) => [n]), 0.35, 9, h.seed, { players: 3, dark: 0.8, vibrato: 0.7, noise: 0.8, attack: 0.5, release: 6.5, swell: 0 });
      return finish(room(mix(a, b, -1), -5, HALL), -3, 3);
    },
  },
});
/** Two sounds as one, the second at `db` against the first by their peaks. */
function mix(a: Audio, b: Audio, db2: number): Audio {
  const peak = (x: Audio) => x.l.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9);
  return add(a, b, 0, (gainOf(db2) * peak(a)) / peak(b));
}

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "long-exposure", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Long Exposure";
  s.bpm = 174;
  s.ticksPerRow = TICKS;
  s.seed = 97;
  s.globals = newGlobals({
    masterGain: 1.6, masterDrive: 0.04, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.5, limiterReleaseMs: 25, duckSource: 64,
    delayDivision: 5, delayFeedback: 0.68, delayCrossfeed: 1, delayReturn: 0.8, delayWow: 0.08, delayFlutter: 0, delayDrive: 0, delayHp: 250, delayLp: 4500, delayToReverb: 0.2, delayDuckAmount: 0,
    reverbReturn: 1.2, reverbModel: 1, reverbDecaySeconds: 4, reverbDampingHz: 4500, reverbHp: 200, reverbDuckAmount: 0,
  });

  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_BASS, INST_TYPE.sub, "sine bass", { gain: 0.9, glide: 0.03, harmonics: 0.55, harmonic2: 1, lp: 600, attack: 0.006, decay: 3, sustain: 0.8, release: 0.03 });
  ins(I_BED, INST_TYPE.atmos, "noise bed", { gain: 1, crackle: 0, hiss: 0, rain: 0.5, noiseModel: 1, noiseColor: 0, noiseHpHz: 300, noiseLpHz: 1800, noiseMotionHz: 0.25, noiseMotionOctaves: 0.6, bedGain: 6, width: 0.6, attack: 0.5, decay: 1, sustain: 1, release: 0.4 });

  CHORDS.forEach(([name, notes], i) => { s.chords[i] = { name, intervals: notes.map((n) => n - notes[0]) }; });
  s.chords[SHIMMER_CHORD] = { name: "Bb Eb Ab", intervals: [0, 5, 10] };
  s.chords[HIGH_CHORD] = { name: "Ab F Eb", intervals: [0, 9, 19] };
  s.chords[LAST_CHORD] = { name: "Bbm11", intervals: [0, 3, 7, 10, 14, 17] };
  for (const [n, name] of [[3, "min 3rd"], [5, "4th"], [7, "5th"]] as [number, string][]) s.chords[INTERVAL_CHORD[n]] = { name, intervals: [0, n] };

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  const swing = { lfoTarget: 3, lfoSync: 5, lfoDepth: 0.4, lfoShape: 0, reverbSend: 0.25, delaySend: 0.1 }, bells2 = { reverbSend: 0.4, delaySend: 0.6 };
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("snare", SNARE, I_SNARE, { reverbSend: 0.05 }), c("deeper snare", SNARE_BODY, I_SNARE_BODY), c("snare in the room", SNARE_TOP, I_SNARE_TOP),
    c("hats and sweeps", HAT, I_HAT, { pan: -0.12 }), c("shaker and stick", SHAKER, I_SHAKER, { pan: 0.18 }), c("hands and slack snare", CLAP, I_CLAP, { reverbSend: 0.15 }), c("floor tom", KNOCK, I_TOM, { pan: 0.12, reverbSend: 0.12 }),
    c("bass", BASS, I_BASS), c("cello, double bass", LOW, I_LOW, { reverbSend: 0.15 }), c("keys low", KEYS_LO, I_KEYS, swing), c("keys high", KEYS_HI, I_KEYS, { ...swing, lfoPhase: 0.5 }),
    c("strings", PAD, I_PAD, { hpHz: 110, reverbSend: 0.3 }), c("viola", LATE, I_LATE, { hpHz: 160, pan: 0.2, reverbSend: 0.4 }), c("glasses and high strings", HIGH, I_HIGH, { hpHz: 250, reverbSend: 0.4 }),
    c("vibraphone left", BELL_L, I_BELL, { ...bells2, pan: -0.45 }), c("vibraphone right", BELL_R, I_BELL, { ...bells2, pan: 0.45 }), c("harp", PLUCK, I_PLUCK, { delaySend: 0.3, reverbSend: 0.5 }),
    c("roll and crash", AIR, I_RISER, { reverbSend: 0.15 }), c("noise bed", BED, I_BED),
  ], CHANNEL_COUNT);

  // One pattern for each different 4 bars, named by the section in which it first plays.
  const patterns: Pattern[] = [], seen = new Map<string, number>(), count = new Map<string, number>();
  s.order = [];
  for (let first = 1; first <= BARS; first += 4) {
    const section = SECTIONS.filter(([b]) => b <= first).at(-1)![1], p = newPattern(section, CHANNEL_COUNT);
    for (let i = 0; i < 4; i++) for (const part of PARTS) part(p, first + i, i * 16);
    const key = JSON.stringify(p.cells);
    if (!seen.has(key)) {
      const n = (count.get(section) ?? 0) + 1;
      count.set(section, n);
      p.name = `${section} ${n}`;
      seen.set(key, patterns.length);
      patterns.push(p);
    }
    s.order.push(seen.get(key)!);
  }
  s.patterns = patterns;

  const lane = barLanes(BARS), always = () => true, level = chSpec("volume"), cutoff = chSpec("cutoff");
  const volume = (ch: number, value: (b: number) => number, ramp?: (b: number) => boolean) => lane(channelId(ch, CH.volume), level, (b) => Math.min(1.5, VOL[ch] * db(value(b))), ramp);
  s.songLanes = [
    lane(channelId(PAD, CH.cutoff), cutoff, padCutoff, (b) => !inRange(b, 201, 208)),
    lane(channelId(PAD, CH.reverbSend), chSpec("reverbSend"), (b) => (b > 200 ? 0.6 : 0.3)),
    volume(PAD, padDb, build),
    lane(channelId(PLUCK, CH.cutoff), cutoff, pluckCutoff, (b) => b <= 97 || breakdown(b - 1)),
    lane(channelId(PLUCK, CH.hpHz), chSpec("hpHz"), (b) => (washOn(b) ? 500 : 110)),
    lane(channelId(PLUCK, CH.reverbSend), chSpec("reverbSend"), (b) => (washOn(b) || breakdown(b) ? 1 : 0.7)),
    volume(BED, bedDb),
    // The first half holds back: its kick and sub are quieter than the drop's. At the end the sub is only a floor.
    volume(KICK, (b) => (slowDrums(b) ? -2 : 0)),
    ...[HAT, SHAKER, CLAP, KNOCK].map((ch) => volume(ch, (b) => (inRange(b, 49, 94) ? 1.5 * grown(b) : 0), build)),
    volume(BASS, (b) => (firstHalf(b) ? -4 : b > 200 ? -9 : b > 192 ? -2 : 0)),
    // The low voice has its own bottom until the sub comes in, and again in the gap before the drop.
    lane(channelId(LOW, CH.hpHz), chSpec("hpHz"), (b) => (!lowOn(b) ? 60 : bassOn(b) ? 130 : breakdown(b) ? 90 : 40)),
    volume(LOW, (b) => (!lowOn(b) ? THROB_DB : inRange(b, 62, 94) ? -5 + 3.5 * grown(b) : bassOn(b) ? -5 : breakdown(b) ? -1.5 : 0), build),
    volume(HIGH, (b) => (breakdown(b) ? 4 : shimmerOn(b) ? 2 : 0)),
    // The echo: dotted quarters while the song is slow, dotted 8ths when it runs. It changes where the bells are silent.
    lane(globalId(G.delayDivision), gSpec("delayDivision"), (b) => (inRange(b, 81, 144) || inRange(b, 161, 192) ? 2 : 5)),
    // More room in the opening, the breakdown and at the end.
    lane(globalId(G.reverbReturn), gSpec("reverbReturn"), (b) => (b <= 32 || inRange(b, 143, 160) || b > 200 ? 1.5 : 1.1), always),
  ];
  return s;
}
