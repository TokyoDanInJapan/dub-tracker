// "Long Exposure": 174 BPM, B flat minor, 240 bars. An original song.
// Steps are 16ths from 1, and bars count from 1.
//
// The idea is the old one: a long first part in half time that holds back, a chord that is struck two bars early, and a two-step that opens under it.
// It is darker now. The harmony stays on B flat minor (Bbm9, Gb with a sharp 11th, Ebm9, Fm7: the dominant is minor), and the wait is longer:
// 14 bars over a low F that plays less and less, with G flat above it, before the chord comes at bar 111 and the two-step at bar 113.
//   1-16 room, drone, the lead's three notes | 17-32 the sequence, the bass and the pad come in | 33-64 half time, the three notes again from 49 | 65-96 half time, toms and sequence |
//   97-110 the wait, on F | 111-112 the chord comes early: one tom, then nothing | 113-144 two-step | 145-160 break | 161-208 two-step, everybody | 209-224 half time again |
//   225-240 the last chord.
//
// One motif: F, G flat, F. The lead states it in five places, far apart. It moves to C in the wait, grows into a tune once, at 177, and is left with the three notes at the end.
// The snare, the hats and the cymbals are CC0 recordings (tools/instruments). The rest are synths:
// - Lead: a dark saw and pulse that drifts. Pad: seven detuned oscillators, for the wait, the break, the peak and the last chord only. Bell: a soft pluck that answers three times.
// - Kick, sub and a soft bass an octave over the sub, which never play on the same step as the kick.
// - Sequence: a filtered pluck on every third 16th, in four tones and five loudnesses, with one in seven left out. Its filter opens with TENSION.
// - Dub chord: short chords without a major triad in them, thrown into the echo.
// - Drone: B flat and F, held. Air: dark noise. Rim and low tom: drum machine sounds. The kick stands on B flat and the tom on F.
import { CH, G, INST_TYPE } from "../web/src/contract.gen.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { type Cell, emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { barLanes, chSpec, db, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import { add, filter, finish, room, warm } from "../tools/instruments/dsp.ts";
import { type Kit, planKit } from "../tools/instruments/kit.ts";
import type { Struck } from "../tools/instruments/models.ts";
import { BANKS, bright, claps, closedHat, cymbalRoll, fullCrash, played, snareDrum, swelled, under, vibrato } from "../tools/instruments/recorded.ts";
import { HASHES } from "./samples/long-exposure.ts";

const BARS = 240, TICKS = 12, BPM = 174, BAR = 240 / BPM, NOTE_OFF = 254, INSTRUMENT_SLOTS = 24;
/** The channels, in order, with their levels. Each has the instrument of the same number, counted from 1. */
const LEVEL = {
  "kick": 1.05, "sub": 0.55, "bass": 1.1, "lead": 0.62, "pad": 0.4, "bell": 0.5, "sequence": 1.2, "dub chord": 0.59, "drone": 1.2,
  "snare": 1.3, "rim": 1.4, "low tom": 0.45, "hats": 0.62, "air": 0.5, "cymbals": 0.55,
};
type Name = keyof typeof LEVEL;
const NAMES = Object.keys(LEVEL) as Name[], ch = (n: Name) => NAMES.indexOf(n), slot = (n: Name) => ch(n) + 1;

/** Release a note after so many steps. The effect holds 255 ticks, 21 steps: a longer note needs no gate, and ends with its sample or at the next note. */
const gate = (steps: number) => { const ticks = Math.round(steps * TICKS); if (ticks > 255) throw new Error(`long-exposure: a gate of ${steps} steps is too long`); return { fx1c: fx("G"), fx1p: Math.max(1, ticks) }; };
/** Send this hit into the echo. */
const thrown = (dB: number) => ({ fx2c: fx("T"), fx2p: Math.max(1, Math.round(255 * db(dB))) });
/** Bar 1 to n of a cycle of n bars. */
const of = (b: number, n: number) => ((b - 1) % n) + 1;
type Points = [bar: number, value: number][];
/** A value that moves in straight lines between points. */
const curve = (points: Points) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};

// ------------------------------------------------------------------ sections

const SECTIONS: [number, string][] = [[1, "room"], [9, "three notes"], [17, "sequence and pad"], [33, "half time"], [49, "half time, three notes"], [65, "half time, toms"], [81, "half time, pad"], [97, "the wait"],
  [109, "flat ninth, the chord at 111"], [113, "two-step"], [121, "two-step, three notes"], [145, "break"], [153, "break, rising"], [161, "two-step, everybody"], [177, "two-step, the tune"], [193, "two-step, last"],
  [209, "half time again"], [225, "last chord"]];
const half = (b: number) => inRange(b, 33, 96) || inRange(b, 209, 224);
const waiting = (b: number) => inRange(b, 97, 110);
const two = (b: number) => inRange(b, 113, 144) || inRange(b, 161, 208);
const breakdown = (b: number) => inRange(b, 145, 160);
/** The second two-step: the toms come back. */
const everybody = (b: number) => inRange(b, 161, 208);

// ------------------------------------------------------------------ harmony

/**
 * held: three notes of the pad, without the root. stab: a short chord with no major triad in it. tones: the four tones of the sequence. fifth and turn: the bass's other notes.
 * Under G flat they are both B flat and not D flat, which with the stab would spell a G flat major triad. Under F they are both E flat, for the same reason. The roots E flat and F are an octave up, at 78 and 87 Hz.
 */
interface Harmony { name: string; root: number; fifth: number; turn: number; held: number[]; stab: number[]; tones: number[] }
const BB: Harmony = { name: "Bbm9", root: 34, fifth: 41, turn: 32, held: [53, 60, 68], stab: [58, 60, 61, 65], tones: [58, 53, 56, 60] };
const GB: Harmony = { name: "Gbmaj7#11", root: 30, fifth: 34, turn: 34, held: [49, 58, 65], stab: [54, 58, 60, 65], tones: [58, 54, 53, 60] };
const EB: Harmony = { name: "Ebm9", root: 39, fifth: 34, turn: 37, held: [46, 54, 65], stab: [54, 58, 63, 65], tones: [58, 54, 51, 61] };
const FM: Harmony = { name: "Fm7", root: 41, fifth: 39, turn: 39, held: [48, 56, 60], stab: [53, 56, 58, 63], tones: [56, 53, 51, 60] };
/** The wait: the bass stays on its lowest F. Twice the chord over it is G flat, and the pad has no F under it. */
const FM_LOW: Harmony = { ...FM, root: 29 }, GB_F: Harmony = { ...GB, name: "Gbmaj7#11 over F", root: 29, held: [49, 54, 60] };
const WAIT = [FM_LOW, FM_LOW, FM_LOW, FM_LOW, GB_F, GB_F, FM_LOW, FM_LOW, FM_LOW, FM_LOW, GB_F, GB_F, FM_LOW, FM_LOW];
const harmonyAt = (b: number): Harmony => b < 17 || b > 224 ? BB : waiting(b) ? WAIT[b - 97] : inRange(b, 111, 116) ? BB : [BB, GB, EB, FM][(of(b, 8) - 1) >> 1];

const SHAPES: number[][] = [];
/** A chord from its notes. A song holds 16 chords, and a higher number would play another one. */
function chord(notes: number[]): Partial<Cell> {
  const intervals = notes.map((n) => n - notes[0]);
  let i = SHAPES.findIndex((x) => x.join() === intervals.join());
  if (i < 0) i = SHAPES.push(intervals) - 1;
  if (i > 15) throw new Error("long-exposure: more than 16 chords");
  return { note: notes[0], chord: i, flags: FLAG_SONG_CHORD };
}

// ------------------------------------------------------------------ the tune

/** [bar of the 8, step, note, length in steps] */
type Tune = [number, number, number, number][];
/** The motif: F, G flat, F. It stands on bars 1 and 5 of a cycle. */
const CELL: Tune = [[1, 1, 65, 10], [1, 11, 66, 6], [2, 1, 65, 12], [5, 1, 65, 10], [5, 11, 66, 6], [6, 1, 65, 12]];
/** The tune that grows from it, heard once, at the peak. Its second and fourth phrases go down, to A flat and to F. */
const TURNED: Tune = [[1, 1, 65, 10], [1, 11, 66, 6], [2, 1, 65, 6], [2, 7, 61, 4], [2, 11, 63, 6], [3, 1, 60, 6], [3, 7, 61, 4], [3, 11, 58, 6], [4, 3, 56, 10],
  [5, 1, 65, 10], [5, 11, 68, 6], [6, 1, 66, 8], [6, 9, 65, 4], [6, 13, 61, 4], [7, 1, 63, 8], [7, 9, 60, 8], [8, 5, 53, 10]];
/** The wait, by bar: the motif on C, the fifth of F minor. Then G flat, the flat ninth, held until the chord comes. */
const WAITING: Record<number, [number, number, number][]> = {
  97: [[1, 60, 10], [11, 61, 6]], 98: [[1, 60, 12]], 101: [[1, 65, 14]], 103: [[1, 60, 10], [11, 61, 6]], 104: [[1, 60, 12]], 105: [[1, 60, 6], [7, 61, 4], [11, 60, 6]], 106: [[1, 63, 12]],
  107: [[1, 65, 14]], 108: [[1, 65, 10]], 109: [[1, 66, 15]], 110: [[1, 66, 13]], 111: [[1, 65, 16]],
};
/** The lead has the motif in five places, and the tune in one. */
const leadTune = (b: number): Tune | null =>
  inRange(b, 9, 16) || inRange(b, 49, 56) || inRange(b, 121, 128) || inRange(b, 145, 152) || inRange(b, 193, 200) ? CELL : inRange(b, 177, 184) ? TURNED : null;

// ------------------------------------------------------------------ parts

type Write = (step: number, n: Name, cell: Partial<Cell>) => void;
type Part = (at: Write, b: number) => void;
type Hits = [step: number, level: number][];
/** Unpitched hits. `late` moves the even steps, in 96ths of a step. */
const hits = (at: Write, n: Name, list: Hits, cell: Partial<Cell> = {}, late = 0) => { for (const [s, v] of list) at(s, n, { note: 60, vol: dbv(v), micro: s % 2 ? 0 : late, ...cell }); };

const KICK = { note: 34, ...gate(3) };
const drums: Part = (at, b) => {
  const odd = b % 2 === 1, last = of(b, 8) === 8, four = of(b, 4);
  if (half(b)) {
    const thin = b > 216;
    // Half time: the kick on 1, the snare on 9. The snare waits until bar 41.
    if (!thin || odd) hits(at, "kick", thin ? [[1, 0]] : last ? [[1, 0], [14, -5]] : odd ? [[1, 0]] : [[1, 0], [8, -6]], KICK);
    if (inRange(b, 41, 96) || inRange(b, 209, 216)) hits(at, "snare", last ? [[9, 0], [13, -11], [15, -8], [16, -5]] : odd ? [[9, 0]] : [[9, 0], [16, -13]]);
    hits(at, "hats", b >= 65 && !thin ? [[3, -5], [5, -10], [7, -1], [11, -6], [13, -10], [15, -2]] : [[3, -5], [7, -1], [11, -6], [15, -2]]);
  }
  if (waiting(b)) {
    // No kick, and no snare but three soft strokes at the end of bar 110. The hats keep the time. The toms are few at first and crowd in from bar 105.
    hits(at, "hats", [[3, -5], [5, -10], [7, -1], [11, -6], [13, -10], [15, -2]]);
    if (b === 110) hits(at, "snare", [[13, -12], [15, -8], [16, -4]]);
  }
  if (two(b)) {
    const thin = b > 206 || inRange(b, 143, 144);
    if (!thin) hits(at, "kick", four === 4 ? [[1, 0], [8, -5], [11, -1]] : [[1, 0], [11, -1]], KICK);
    else if (odd) hits(at, "kick", [[1, 0]], KICK);
    if (!thin) hits(at, "snare", last ? [[5, 0], [13, 0], [10, -10], [15, -7], [16, -4]] : odd ? [[5, 0], [13, 0], [8, -13]] : [[5, 0], [13, 0], [10, -12], [16, -13]]);
    hits(at, "hats", [[1, -7], [3, -1], [5, -8], [7, -2], [9, -7], [11, -3], [13, -8], [15, -1], ...(odd ? [[10, -11]] : [[4, -11], [14, -10]]) as Hits], {}, 8);
  }
  // The rim: one or two knocks in a bar, in a loop of 4 bars.
  if (inRange(b, 25, 110) || two(b) || inRange(b, 209, 224)) {
    const quiet = b < 33 || b > 216;
    hits(at, "rim", quiet ? (odd ? [[12, -4]] : [[7, -7]]) : ([[[4, -3], [15, -7]], [[6, -5], [12, -2]], [[4, -4], [10, -8]], [[7, -3], [12, -4], [15, -9]]] as Hits[])[four - 1], gate(2.5));
  }
  // Low toms from bar 65, and again in the second two-step.
  if (inRange(b, 65, 96)) hits(at, "low tom", odd ? [[6, -3], [14, -6]] : [[11, -2], [14, -5], [16, -1]], gate(2.8));
  if (waiting(b)) hits(at, "low tom", b < 105 ? (odd ? [[6, -3]] : [[14, -5], [16, -1]]) : odd ? [[1, -2], [6, -3], [11, -5], [14, -3]] : [[3, -4], [6, -2], [11, -2], [14, -4], [16, -1]], gate(2.8));
  if (b === 111) hits(at, "low tom", [[1, 0]], gate(4));
  if (inRange(b, 161, 206)) hits(at, "low tom", odd ? [[7, -3], [10, -7]] : [[4, -6], [7, -2], [15, -3], [16, -7]], gate(2.8));
};
/** A crash on each two-step. A cymbal with soft mallets swells for 2 bars into both, and is loudest on the downbeat. */
const cymbals: Part = (at, b) => {
  if (b === 113 || b === 161) at(1, "cymbals", { note: 60, vol: dbv(b === 113 ? -3 : 0) });
  if (b === 111 || b === 159) at(1, "cymbals", { note: 62, vol: dbv(b === 111 ? -2 : 0) });
};
/** The sub, and a soft bass an octave over it. Neither plays on a step that has a kick. */
const bass: Part = (at, b) => {
  const { root: r, fifth, turn } = harmonyAt(b), odd = b % 2 === 1;
  const line: [step: number, note: number, steps: number][] =
    inRange(b, 25, 32) || inRange(b, 153, 160) ? (odd ? [[1, r, 14]] : [])
    : half(b) ? (b > 216 ? (odd ? [[3, r, 9]] : []) : odd ? [[3, r, 9], [14, r, 2.5]] : [[3, r, 5], [11, fifth, 3], [15, r, 2]])
    // The wait: one low F, shorter and rarer as the bars go by, and none in the bar before the chord.
    : waiting(b) ? (b < 105 ? (odd ? [[1, r, 12]] : [[1, r, 8]]) : b === 110 || !odd ? [] : [[1, r, b === 109 ? 12 : 10]])
    // Every fourth bar has a kick on 8, and the bass leaves its fifth out there.
    : two(b) ? (b > 206 || b > 142 && b < 145 ? (odd ? [[3, r, 12]] : []) : odd ? [[3, r, 7], [13, r, 3.5]] : of(b, 4) === 4 ? [[3, r, 4.5], [13, turn, 1.6], [15, r, 2]] : [[3, r, 3.75], [7, fifth, 3], [13, turn, 1.6], [15, r, 2]])
    : b === 225 || b === 227 ? [[1, r, 16]] : [];
  for (const [s, note, steps] of line) { at(s, "sub", { note, ...gate(steps * 0.95) }); at(s, "bass", { note: note + 12, vol: dbv(note === r ? 0 : -2), ...gate(steps * 0.9) }); }
};
const pad: Part = (at, b) => {
  const on = (x: number) => inRange(x, 25, 32) || inRange(x, 81, 112) || inRange(x, 137, 160) || inRange(x, 177, 208) || inRange(x, 225, 228);
  // A chord lasts two bars, and the next one takes its place. The one that comes early, at 111, stops where the two-step starts.
  if (on(b)) { if (b % 2) at(1, "pad", chord(harmonyAt(b).held)); } else if (on(b - 1)) at(1, "pad", { note: NOTE_OFF, inst: 0 });
};
const tune: Part = (at, b) => {
  const line = leadTune(b), c = of(b, 8);
  if (line) for (const [bar, s, note, steps] of line) if (bar === c) {
    const v = s === 1 ? 0 : -2;
    at(s, "lead", { note, vol: dbv(v), ...gate(steps) });
  }
  for (const [s, note, steps] of WAITING[b] ?? []) at(s, "lead", { note, vol: dbv(s === 1 ? 0 : -2), ...gate(steps) });
  // Three times a pluck answers with the motif, far away.
  if (inRange(b, 73, 80) || inRange(b, 161, 168) || inRange(b, 217, 224)) for (const [bar, s, note, steps] of CELL) if (bar === c) at(s, "bell", { note, vol: dbv(s === 1 ? -5 : -7), ...gate(steps), ...thrown(-2) });
  // The end: the three notes, twice as slow, and one bell over the last chord.
  if (b >= 225) for (const [bar, note] of [[225, 65], [227, 66], [229, 65]]) if (bar === b) at(1, "lead", { note, vol: dbv(bar === 229 ? -2 : -1), ...(bar === 229 ? gate(16) : {}) });
  if (b === 233) at(5, "bell", { note: 72, vol: dbv(-3), ...thrown(-2) });
};
/** A pluck on every third 16th of the song: three against four. Four tones and five loudnesses turn against each other, and one pluck in seven is left out. */
const sequence: Part = (at, b) => {
  if (!inRange(b, 25, 224)) return;
  const { tones } = harmonyAt(b);
  for (let s = 1; s <= 16; s++) {
    const g = (b - 1) * 16 + s - 1; if (g % 3) continue;
    const k = g / 3;
    if (k % 7 === 5 || (breakdown(b) && b < 153 && k % 2) || (b > 216 && k % 2)) continue;
    at(s, "sequence", { note: tones[k % 4], vol: dbv([0, -6, -3, -8, -4][k % 5]), ...gate(1.7) });
  }
};
const chords: Part = (at, b) => {
  const { stab } = harmonyAt(b), odd = b % 2 === 1;
  if ([5, 13, 21, 29].includes(b) || (breakdown(b) && of(b, 4) === 1) || b === 225) at(4, "dub chord", { ...chord(b < 17 ? BB.stab : stab), vol: dbv(-2), ...gate(3), ...thrown(0) });
  if (half(b) || two(b)) {
    if (odd) at(4, "dub chord", { ...chord(stab), vol: dbv(0), ...gate(2.4), ...thrown(-3) });
    else if (b >= 65 && !everybody(b)) at(11, "dub chord", { ...chord(stab), vol: dbv(-4), ...gate(2), ...thrown(-6) });
  }
  // In the wait a chord in every bar, more of it into the echo each time.
  if (waiting(b)) at(odd ? 4 : 11, "dub chord", { ...chord(stab), vol: dbv(odd ? 0 : -3), ...gate(2.4), ...thrown(-6 + (6 * (b - 97)) / 13) });
};
const held: Part = (at, b) => {
  // Struck again where a section starts, so that playback can start in any section.
  if ([1, 33, 97, 113, 145, 161, 209, 225].includes(b)) { at(1, "drone", chord([46, 53])); at(1, "air", { note: 60 }); }
  if (b === BARS) { at(9, "drone", { note: NOTE_OFF, inst: 0 }); at(9, "air", { note: NOTE_OFF, inst: 0 }); }
};
const PARTS: Part[] = [drums, cymbals, bass, pad, tune, sequence, chords, held];

// ------------------------------------------------------------------ slow changes

/** 0 is closed and far, 1 is open. It climbs through the half time and the wait, drops a little when the two-step comes, and is highest in the second two-step. */
const TENSION = curve([[25, 0], [33, 0.12], [65, 0.3], [97, 0.5], [110, 0.85], [113, 0.7], [144, 0.78], [145, 0.35], [152, 0.3], [160, 0.75], [161, 0.85], [192, 1], [208, 1], [209, 0.5], [224, 0.1]]);
const PAD_DB = curve([[17, -8], [25, -4], [33, -5], [65, -2], [96, -2], [97, -5], [110, 1], [113, -1.5], [144, -1.5], [145, -3], [153, -2], [160, 2], [161, 1], [208, 1.5], [209, -1], [224, -4], [225, 0], [228, -2]]);
const PAD_HZ = curve([[17, 700], [33, 1500], [65, 2600], [97, 2000], [110, 4500], [113, 4500], [144, 5000], [145, 1600], [153, 2000], [160, 4500], [161, 5500], [208, 5500], [209, 3500], [224, 1500], [228, 1200]]);
/** The drone and the air are heard where the drums are not. */
const DRONE_DB = curve([[1, -2], [16, 0], [25, -4], [33, -12], [96, -12], [98, -6], [110, -3], [113, -14], [144, -14], [146, -1], [158, -3], [161, -15], [208, -15], [210, -9], [225, -3], [236, -4], [240, -12]]);
const DRONE_HZ = curve([[1, 300], [16, 700], [33, 500], [97, 600], [110, 1600], [113, 500], [145, 900], [160, 1500], [161, 500], [209, 700], [225, 900], [240, 250]]);
const AIR_DB = curve([[1, -1], [16, -3], [33, -12], [96, -12], [98, -6], [110, -2], [113, -14], [144, -14], [146, -3], [160, -4], [161, -14], [208, -14], [210, -8], [225, -2], [240, -1]]);
/** The first half holds back: its kick and sub are under the two-step's. In the wait the low F is lower still, and the first two-step is a little under the second. */
const LOW_DB = (b: number) => (b < 97 ? -2 : waiting(b) ? -3 : inRange(b, 113, 144) ? -1 : 0);
const LEAD_DB = curve([[9, -4], [17, -1], [33, 0], [97, -1], [110, 1.5], [113, 0], [145, -1], [161, 1], [208, 1], [209, -2], [225, -3], [232, -6]]);
/** More of the echo's own sound comes back in the wait and in the break. */
const FEEDBACK = curve([[1, 0.62], [33, 0.52], [97, 0.55], [110, 0.74], [113, 0.5], [144, 0.5], [146, 0.7], [160, 0.7], [161, 0.5], [208, 0.5], [209, 0.62], [240, 0.7]]);

// ------------------------------------------------------------------ the instruments (tools/instruments)

const HALL = { t60: 2.2, size: 10, dark: 2200, seed: 62 }, COLD = { t60: 0.9, size: 7, dark: 3000, seed: 63 };
const kit = (): Kit => ({
  // A rimshot a tone low, with hands under it, in a cold room.
  [slot("snare")]: { name: "snare", drum: true, takes: 2, params: { gain: 1, release: 0.1 }, make: ({ take }) => finish(warm(room(under(bright(snareDrum("rimshot", 6, take, 0.7, -2)), filter(claps(take, 0.6), ["hp", 300]), -6), -9, COLD), 0.3)) },
  [slot("hats")]: { name: "hat", drum: true, takes: 2, params: { gain: 1, release: 0.02 }, make: ({ take }) => finish(filter(closedHat(4, take, 0.14), ["hp", 1500], ["lp", 9000])) },
  // Note 60 is the crash, and 62 the swell.
  [slot("cymbals")]: { name: "cymbal", width: 1.2, params: { gain: 1, release: 0.5 }, make: ({ notes: [n] }) => n === 60 ? finish(filter(fullCrash(0, 5), ["high", 6500, 0.7, -3]), -3, 1.5) : finish(filter(cymbalRoll(2 * BAR, 4.6), ["hp", 250]), -3, 1) },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "long-exposure", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  SHAPES.length = 0;
  const s = emptySong(NAMES.length, INSTRUMENT_SLOTS);
  s.name = "Long Exposure";
  s.bpm = BPM;
  s.ticksPerRow = TICKS;
  s.seed = 174;
  s.globals = newGlobals({
    masterGain: 1.3, masterDrive: 0.04, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.6, limiterReleaseMs: 30, duckDepth: 0,
    delayDivision: 2, delayFeedback: 0.55, delayReturn: 0.85, delayToReverb: 0.4, delayCrossfeed: 0.8, delayDrive: 0.2, delayWow: 0.22, delayFlutter: 0.08, delayLp: 2200, delayHp: 260,
    reverbModel: 1, reverbDecaySeconds: 3.6, reverbReturn: 0.9, reverbDampingHz: 2800, reverbHp: 220, reverbPredelay: 0.02,
  });
  const ins = (n: Name, type: number, params: Record<string, number>) => { s.instruments[slot(n) - 1] = newInstrument(type, n, params); };
  ins("kick", INST_TYPE.kick, { gain: 1.2, pitchEnv: 26, pitchDecay: 0.014, drive: 0.14, attack: 0.0008, decay: 0.32, sustain: 0, release: 0.04, click: 0.2, tone: 2800, knock: 0.12, knockHz: 800, knockDecay: 0.008 });
  ins("sub", INST_TYPE.sub, { gain: 0.9, harmonics: 0.12, harmonic2: 0.25, drive: 0.2, lp: 420, attack: 0.005, decay: 0.7, sustain: 0.75, release: 0.05, glide: 0.04 });
  ins("bass", INST_TYPE.stab, { gain: 1.3, oscMix: 0.45, pulseWidth: 0.42, detune: 9, spread: 0, unison: 2, filterCutoff: 230, filterRes: 0.4, filterEnv: 40, filterDecay: 0.16, attack: 0.006, decay: 2.2, sustain: 0.45, release: 0.04 });
  ins("sequence", INST_TYPE.stab, { gain: 2, oscMix: 0.85, pulseWidth: 0.46, unison: 2, detune: 7, spread: 0.5, phaseVariation: 1, driftCents: 5, driftRateHz: 0.4, noise: 0.12, noiseGain: 6, filterCutoff: 270, filterRes: 0.62, filterEnv: 28, filterDecay: 0.09, velocityToFilter: 16, attack: 0.001, decay: 0.24, sustain: 0, release: 0.12 });
  ins("dub chord", INST_TYPE.stab, { gain: 2, oscMix: 0.35, pulseWidth: 0.4, unison: 4, detune: 14, spread: 0.7, phaseVariation: 1, driftCents: 5, driftRateHz: 0.4, noise: 0.25, noiseGain: 8, filterCutoff: 280, filterRes: 0.42, filterEnv: 28, filterDecay: 0.13, attack: 0.002, decay: 0.32, sustain: 0.05, release: 0.12 });
  ins("drone", INST_TYPE.stab, { gain: 0.6, oscMix: 0.3, pulseWidth: 0.4, unison: 5, detune: 11, spread: 1, phaseVariation: 1, driftCents: 6, driftRateHz: 0.15, noise: 0.6, noiseGain: 12, filterCutoff: 1700, filterRes: 0.1, filterEnv: 0, attack: 1.6, decay: 1, sustain: 1, release: 1.5 });
  ins("lead", INST_TYPE.stab, { gain: 1.2, oscMix: 0.7, pulseWidth: 0.36, unison: 2, detune: 8, spread: 0.25, phaseVariation: 1, driftCents: 9, driftRateHz: 0.35, filterCutoff: 480, filterRes: 0.3, filterEnv: 12, filterDecay: 0.5, attack: 0.05, decay: 1.4, sustain: 0.7, release: 0.5 });
  ins("pad", INST_TYPE.stab, { gain: 0.7, oscMix: 0.25, pulseWidth: 0.4, unison: 7, detune: 19, spread: 1, phaseVariation: 1, driftCents: 8, driftRateHz: 0.12, noise: 0.4, noiseGain: 8, filterCutoff: 1100, filterRes: 0.12, filterEnv: 0, attack: 0.9, decay: 1, sustain: 1, release: 1.2 });
  ins("bell", INST_TYPE.stab, { gain: 1.4, oscMix: 1, pulseWidth: 0.5, unison: 2, detune: 5, spread: 0.3, driftCents: 8, driftRateHz: 0.5, filterCutoff: 420, filterRes: 0.45, filterEnv: 24, filterDecay: 0.18, attack: 0.002, decay: 0.7, sustain: 0, release: 0.4 });
  ins("rim", INST_TYPE.rim, { gain: 1.2, decay: 0.07, sustain: 0, release: 0.03, tone1: 1150, tone2: 620, noise: 0.25, q: 11, body: 0.35, bodyDecay: 0.09, bodyHp: 300 });
  ins("low tom", INST_TYPE.kick, { gain: 0.9, tune: -19, pitchEnv: 9, pitchDecay: 0.05, click: 0.05, drive: 0.2, tone: 900, decay: 0.24, sustain: 0, release: 0.04 });
  ins("air", INST_TYPE.atmos, { gain: 0.5, crackle: 0.04, hiss: 0, rain: 0.5, noiseModel: 1, noiseColor: -0.4, noiseHpHz: 180, noiseLpHz: 1800, noiseMotionHz: 0.13, noiseMotionOctaves: 0.9, crackleRateHz: 3, width: 0.9, attack: 2, sustain: 1, release: 2.5 });

  const MIX: Partial<Record<Name, Record<string, number>>> = {
    "lead": { hpHz: 150, reverbSend: 0.35, delaySend: 0.3 }, "pad": { hpHz: 130, width: 0.6, widthHz: 200, widthMs: 14, reverbSend: 0.3 }, "bell": { hpHz: 150, pan: 0.15, reverbSend: 0.3, delaySend: 0.3 },
    "sequence": { hpHz: 100, pan: -0.12, reverbSend: 0.2, delaySend: 0.2 }, "dub chord": { hpHz: 160, width: 0.6, widthHz: 200, widthMs: 12, reverbSend: 0.3, delaySend: 0.2 },
    "drone": { hpHz: 90, width: 0.8, widthHz: 150, widthMs: 17, reverbSend: 0.3, lfoTarget: 4, lfoShape: 0, lfoRate: 0.07, lfoDepth: 0.4 },
    "snare": { reverbSend: 0.2 }, "rim": { pan: -0.15, reverbSend: 0.12, delaySend: 0.08 }, "low tom": { hpHz: 80, pan: 0.12, reverbSend: 0.15 }, "hats": { pan: -0.12, reverbSend: 0.04 },
    "cymbals": { hpHz: 200, reverbSend: 0.12 },
  };
  s.channels = padChannels(NAMES.map((n) => newChannel(n, { defaultInstrument: slot(n), volume: LEVEL[n], ...MIX[n] })), NAMES.length);

  const patterns: Pattern[] = [], seen = new Map<string, number>();
  s.order = [];
  for (let first = 1; first <= BARS; first += 4) {
    const p = newPattern(SECTIONS.findLast(([b]) => b <= first)![1], NAMES.length);
    for (let i = 0; i < 4; i++) for (const part of PARTS) part((step, n, cell) => put(p, i * 16 + step - 1, ch(n), { inst: slot(n), vol: 64, ...cell }), first + i);
    // Patterns that are the same are kept once.
    const key = JSON.stringify(p.cells);
    if (!seen.has(key)) { seen.set(key, patterns.length); patterns.push(p); }
    s.order.push(seen.get(key)!);
  }
  if (patterns.length > 64) throw new Error(`long-exposure: ${patterns.length} patterns, and a song holds 64`);
  s.patterns = patterns;
  SHAPES.forEach((intervals, i) => { s.chords[i] = { name: `chord ${i + 1}`, intervals }; });

  const lane = barLanes(BARS), ramp = () => true;
  /** A level that moves smoothly, but jumps where a section starts. */
  const jumps = (b: number) => ![33, 97, 113, 145, 161, 209, 225].includes(b);
  const level = (n: Name, dB: (b: number) => number, r: (b: number) => boolean = jumps) => lane(channelId(ch(n), CH.volume), chSpec("volume"), (b) => Math.min(1.5, LEVEL[n] * db(dB(b))), r);
  const set = (n: Name, key: "cutoff" | "reverbSend" | "delaySend" | "resonance", value: (b: number) => number, r: (b: number) => boolean = ramp) => lane(channelId(ch(n), CH[key]), chSpec(key), value, r);
  s.songLanes = [
    // TENSION: the sequence's tone, level, echo and room, and how hard the dub chord is thrown about.
    set("sequence", "cutoff", (b) => 520 * 2 ** (2.9 * TENSION(b))),
    set("sequence", "resonance", (b) => 0.15 + 0.3 * TENSION(b)),
    set("sequence", "delaySend", (b) => (breakdown(b) ? 0.55 : 0.12 + 0.2 * TENSION(b))),
    set("sequence", "reverbSend", (b) => (breakdown(b) ? 0.5 : 0.3 - 0.15 * TENSION(b))),
    level("sequence", (b) => -9 + 9 * TENSION(b) + (breakdown(b) ? 3 : 0)),
    level("dub chord", (b) => (b < 33 ? -4 : -5 + 5 * TENSION(b) - (everybody(b) ? 1 : 0))),
    set("dub chord", "cutoff", (b) => 900 * 2 ** (2.6 * TENSION(b))),
    level("pad", PAD_DB), set("pad", "cutoff", PAD_HZ),
    level("drone", DRONE_DB, ramp), set("drone", "cutoff", DRONE_HZ), level("air", AIR_DB, ramp),
    level("lead", LEAD_DB), set("lead", "reverbSend", (b) => (b < 33 || breakdown(b) || b > 208 ? 0.55 : 0.32)),
    level("kick", LOW_DB), level("sub", LOW_DB), level("bass", LOW_DB),
    level("low tom", (b) => (waiting(b) ? -5 + (6 * (b - 97)) / 13 : 0), ramp),
    lane(globalId(G.delayFeedback), gSpec("delayFeedback"), FEEDBACK, ramp),
    lane(globalId(G.reverbDecaySeconds), gSpec("reverbDecaySeconds"), (b) => (b < 33 || breakdown(b) || b > 224 ? 5 : waiting(b) ? 3.6 + (1.4 * (b - 97)) / 13 : 3), ramp),
  ];
  return s;
}
