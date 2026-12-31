// "Last Platform", the station at three in the morning: 118 BPM, C sharp minor, 160 bars. An original song, with no recorded audio in it.
// Old synths through tape that is failing. Steps are 16ths from 1, bars from 1.
//
// One curve, WEAR, is the state of the tape: how far the pitch wanders, how hard the tape is driven, how long the echo feeds itself.
// Another, OPEN, is the filter of the arpeggio and everything that follows it.
//
// The harmony is a 16-bar cycle: C#m (6 bars), F#m (2), C#m (2), A minor (4), G# sus with a flat 9 (2). A minor is the wrong door: its C natural
// stands against the key's C#, and the lead leans on it.
//   1-16 the arpeggio in hiss, the pad from 9 | 17-32 bass and sub, kick from 25 | 33-64 the machine: the lead states the tune, then varies it |
//   65-80 the tape slips: no drums, the arpeggio at half speed, and of the tune only G# up to A, with no way back | 81-96 back in, part by part |
//   97-128 the peak: a second arpeggio an octave up, a second lead an octave down, driven; from 113 an open hat and a clap of noise |
//   129-144 parts leave, and the tune loses its end | 145-152 the arpeggio at half speed, with holes, over the pad and a drone | 153-160 one chord and the hiss.
//
// The parts:
// - Arpeggio: a resonant synth pluck in 8ths. Its figure is 6 notes long, so it comes round against the bar every 3 bars, and its accents come every 5 notes.
// - Lead: one plain voice. The tune is G# up a semitone to A and back, then down to E, and over A minor up to C. Semitone moves slide.
// - Pad: a string machine, four notes a chord, slow to speak.
// - Bass: a filtered saw in 8ths on the root. Sub: a sine between the kicks. Drone: a sine under the parts that have no bass.
// - Drums: a soft drum machine. Kick on every beat, a noise snare on beat 4 (and on beat 2 in every fourth bar of the peak), hats that count the beat, toms at the ends of phrases.
// - Call: two notes falling a minor third (F#, D#), far away in the echo, at the end of some cycles.
// - Hiss: tape noise and crackle, always there.
import { CH, G, INST_TYPE } from "../web/src/contract.gen.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Cell, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { barLanes, chSpec, db, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import { planKit } from "../tools/instruments/kit.ts";
import { HASHES } from "./samples/last-platform.ts";

const BARS = 160, TICKS = 12, NOTE_OFF = 254;
const CHANNEL_COUNT = 16, INSTRUMENT_SLOTS = 18;
const [KICK, SNARE, HAT, OPEN_HAT, TOM, BASS, SUB, ARP, ARP_HIGH, LEAD, LEAD_LOW, PAD, CALL, HISS, CLAP, DRONE] = Array.from({ length: CHANNEL_COUNT }, (_, i) => i);
const [I_KICK, I_SNARE, I_HAT, I_OPEN_HAT, I_TOM, I_BASS, I_SUB, I_ARP_SOFT, I_ARP_MID, I_ARP_HARD, I_LEAD, I_LEAD_LOW, I_PAD, I_CALL, I_HISS, I_CLAP, I_DRONE] = Array.from({ length: 17 }, (_, i) => i + 1);

const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
const slide = (steps: number) => ({ fx1c: fx("N"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });
type Curve = [number, number][];
/** A value that moves in straight lines between [bar, value] points. */
const curve = (points: Curve) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};
const between = (lo: number, hi: number, x: number) => lo + (hi - lo) * Math.max(0, Math.min(1, x));

// ------------------------------------------------------------------ the two knobs

/** The filter: 0 is shut, 1 is the peak. It falls back in the slip (65-80) and climbs to 113. */
const OPEN = curve([[1, 0.12], [16, 0.18], [17, 0.2], [32, 0.3], [33, 0.38], [48, 0.44], [49, 0.5], [64, 0.56], [65, 0.3], [72, 0.16], [80, 0.24], [81, 0.4], [96, 0.62], [97, 0.8], [112, 0.9], [113, 1], [128, 1],
  [129, 0.6], [144, 0.34], [145, 0.26], [152, 0.1], [160, 0.02]]);
/** The tape: 0 is sound, 1 is failing. It is worst in the slip and at the end, and it is driven hardest at the peak. */
const WEAR = curve([[1, 0.45], [16, 0.35], [33, 0.25], [64, 0.3], [65, 0.75], [72, 1], [80, 0.8], [81, 0.4], [96, 0.35], [97, 0.5], [128, 0.6], [129, 0.4], [144, 0.6], [152, 0.9], [160, 1]]);

// ------------------------------------------------------------------ sections

const slip = (b: number) => inRange(b, 65, 80), peak = (b: number) => inRange(b, 97, 128), last = (b: number) => b >= 153;
const kickOn = (b: number) => inRange(b, 25, 64) || inRange(b, 81, 136);
const machineOn = (b: number) => inRange(b, 33, 64) || inRange(b, 89, 128);
const bassOn = (b: number) => inRange(b, 17, 64) || inRange(b, 85, 144);
/** Where the bass and the sub play 8ths. Elsewhere they play one note a bar. */
const bassRuns = (b: number) => inRange(b, 33, 64) || inRange(b, 89, 128);

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
const writeRow = (row: number, ch: number, cell: Partial<Cell>) => { if (row >= 0 && row < BARS * 16) put(patterns[Math.floor(row / 64)], row % 64, ch, cell); };
/** Write a cell at a bar and step of the song. */
const write = (b: number, step: number, ch: number, cell: Partial<Cell>) => writeRow((b - 1) * 16 + step - 1, ch, cell);

// ------------------------------------------------------------------ harmony

type Chord = "C#m" | "F#m" | "Am" | "G#sus";
/** Bar 1 to n of a cycle of n bars. */
const of = (b: number, n: number) => ((b - 1) % n) + 1;
const chordAt = (b: number): Chord => { const c = of(b, 16); return last(b) ? "C#m" : c <= 6 ? "C#m" : c <= 8 ? "F#m" : c <= 10 ? "C#m" : c <= 14 ? "Am" : "G#sus"; };
/** The arpeggio's six notes over each chord. The lowest stays close to C#, so the hand hardly moves: C#, C#, C natural, D#. */
const ARP_NOTES: Record<Chord, number[]> = { "C#m": [49, 56, 64, 61, 56, 63], "F#m": [49, 57, 66, 61, 57, 64], "Am": [48, 57, 64, 60, 57, 59], "G#sus": [51, 56, 63, 61, 56, 57] };
/** The bass's root. */
const ROOT: Record<Chord, number> = { "C#m": 37, "F#m": 42, "Am": 33, "G#sus": 32 };
/** The pad's chords: the lowest note, and the others in semitones over it. Song chord slots 1 to 4. */
const PADS: Record<Chord, [number, number[]]> = { "C#m": [56, [0, 5, 7, 8]], "F#m": [54, [0, 7, 10, 15]], "Am": [57, [0, 3, 7, 14]], "G#sus": [56, [0, 5, 7, 13]] };
const CHORD_SLOT: Record<Chord, number> = { "C#m": 1, "F#m": 2, "Am": 3, "G#sus": 4 };

// ------------------------------------------------------------------ drums

/** Beats left out, as [bar, step]: the bar before a change takes a breath. */
const NO_KICK = [[32, 13], [48, 13], [64, 9], [64, 13], [96, 13], [112, 13], [128, 9], [128, 13]];
const drums = (b: number) => {
  if (kickOn(b)) for (const s of [1, 5, 9, 13]) if (!NO_KICK.some(([x, y]) => x === b && y === s)) write(b, s, KICK, { note: 32, inst: I_KICK, vol: dbv(s === 1 ? 0 : -1), ...gate(3.4) });
  if (machineOn(b)) {
    // The snare is on beat 4 only, a slow backbeat. In the peak the fourth bar of a phrase has one on beat 2 as well.
    write(b, 13, SNARE, { note: 60, inst: I_SNARE, vol: 64, ...gate(2.5) });
    if (peak(b) && of(b, 4) === 4) write(b, 5, SNARE, { note: 60, inst: I_SNARE, vol: dbv(-3), ...gate(2.5) });
    // 8ths at first, 16ths from bar 49, the beats the loudest, as a machine counts them. Every fourth bar loses its last beat.
    const levels = [-2, -13, -7, -14, -4, -13, -8, -12, -2, -13, -7, -14, -3, -12, -8, -10];
    for (let i = 0; i < 16; i++) if (!(of(b, 4) === 4 && i >= 12) && (b >= 49 || i % 2 === 0)) write(b, i + 1, HAT, { note: 60, inst: I_HAT, vol: dbv(levels[i]), ...gate(0.8) });
  }
  // The peak's second half: one open hat a bar, off the beat, and a clap of noise with the snare.
  if (inRange(b, 113, 128)) {
    write(b, 11, OPEN_HAT, { note: 60, inst: I_OPEN_HAT, vol: 64, ...gate(1.8) });
    write(b, 13, CLAP, { note: 60, inst: I_CLAP, vol: 64, ...gate(2.5) });
  }
  // Toms at the end of every 8 bars of the machine, falling. In the peak a low one also answers the snare.
  if (machineOn(b) && of(b, 8) === 8) for (const [s, n, v] of [[11, 62, -4], [14, 59, -2], [15, 59, -7], [16, 55, 0]]) write(b, s, TOM, { note: n, inst: I_TOM, vol: dbv(v), ...gate(2.6) });
  else if (peak(b) && b % 2 === 0) write(b, 8, TOM, { note: 55, inst: I_TOM, vol: dbv(-5), ...gate(2.6) });
};

// ------------------------------------------------------------------ bass

const bass = (b: number) => {
  if (!bassOn(b)) return;
  const root = ROOT[chordAt(b)], sub = root;
  if (!bassRuns(b)) {
    // One long note a bar, and its fifth before the bar line in every fourth bar.
    write(b, 1, BASS, { note: root, inst: I_BASS, vol: dbv(-1), ...gate(9) });
    if (of(b, 4) === 4) write(b, 13, BASS, { note: root + 7, inst: I_BASS, vol: dbv(-5), ...gate(2.5) });
    // With the kick, the sub plays between its beats. Without it, one long note.
    if (kickOn(b)) for (const s of [3, 11]) write(b, s, SUB, { note: sub, inst: I_SUB, vol: dbv(s === 11 ? -2 : 0), ...gate(1.8) });
    else write(b, 1, SUB, { note: sub, inst: I_SUB, vol: 64, ...gate(12) });
    return;
  }
  // 8ths on the root. The last of every fourth bar goes up a fifth. No octaves.
  const levels = [0, -5, -2, -6, -1, -5, -3, -4];
  for (let i = 0; i < 8; i++) {
    const note = i === 7 && of(b, 4) === 4 ? root + 7 : root;
    write(b, 2 * i + 1, BASS, { note, inst: I_BASS, vol: dbv(levels[i]), ...gate(i % 2 ? 1.3 : 1.7) });
    // The denser second half of the peak: a 16th before beat 4.
    if (inRange(b, 113, 128) && i === 5) write(b, 2 * i + 2, BASS, { note: root, inst: I_BASS, vol: dbv(-7), ...gate(0.8) });
  }
  // The sub plays between the kicks, so the two never meet.
  for (const s of [3, 7, 11, 15]) write(b, s, SUB, { note: sub, inst: I_SUB, vol: dbv(s === 15 ? -2 : 0), ...gate(1.8) });
};
/** A held note far under the slip and the ending, where there is no bass: C#, which sinks to A under A minor and to G# under the last chord of the cycle. */
const DRONE_NOTE: Record<Chord, number> = { "C#m": 37, "F#m": 37, "Am": 33, "G#sus": 32 };
const drone = (b: number) => {
  if (!(slip(b) || inRange(b, 145, 156))) return;
  const note = DRONE_NOTE[chordAt(b)];
  // A new note while the last is held glides to it.
  if (b === 65 || b === 145 || DRONE_NOTE[chordAt(b - 1)] !== note) write(b, 1, DRONE, { note, inst: I_DRONE, vol: 64 });
  if (b === 80 || b === 156) write(b, 16, DRONE, { note: NOTE_OFF });
};

// ------------------------------------------------------------------ the arpeggio

/** Its accents come every 5 notes: dB. */
const ACCENT = [0, -6, -3, -8, -5];
const arp = () => {
  for (let i = 0; i * 2 < BARS * 16; i++) {
    const row = i * 2, b = Math.floor(row / 16) + 1, open = OPEN(b), notes = ARP_NOTES[chordAt(b)], note = notes[i % 6], level = ACCENT[i % 5];
    if (last(b)) break;
    // Half speed in the slip and at the end: every other note, so the figure of 6 becomes one of 3.
    const slow = slip(b) || b >= 145;
    if (slow && i % 2) continue;
    // From bar 149 notes fall out of it, more and more.
    if (b >= 149 && [1, 0, 0, 1, 0, 1, 1, 0][(i >> 1) % 8] && (b >= 151 || i % 4 === 0)) continue;
    const hard = open + (level + 4) * 0.03, inst = hard < 0.3 ? I_ARP_SOFT : hard < 0.66 ? I_ARP_MID : I_ARP_HARD;
    writeRow(row, ARP, { note, inst, vol: dbv(level), ...gate(slow ? 3 : between(1.5, 1.9, open)), fx2c: fx("E"), fx2p: Math.round(128 + 32 * Math.log2(between(0.8, 1.5, open) * (slow ? 1.5 : 1))) });
    // The second arpeggio, in the peak: the same place in the figure an octave up, one 8th behind, with every third note left out. It takes the chord of the bar it sounds in.
    const then = Math.floor((row + 2) / 16) + 1;
    if (peak(then) && i % 3 !== 2) writeRow(row + 2, ARP_HIGH, { note: ARP_NOTES[chordAt(then)][i % 6] + 12, inst: I_ARP_MID, vol: dbv(level - 3), ...gate(1.2) });
  }
};

// ------------------------------------------------------------------ the lead

/** The tune, over the 16 bars: [bar of the cycle, step, note, "slide" where it moves by a semitone without a new attack]. The last entry of a line is where it stops. */
type Tune = [number, number, number, "slide"?][];
const STOP = 0;
/** G# to A and back, down to E. Over F#m: F#, A. Then G#, and over A minor C, B, A. Home by G# and D#. */
const TUNE: Tune = [[1, 1, 68], [3, 1, 69, "slide"], [4, 1, 68, "slide"], [5, 9, 64], [6, 15, STOP], [7, 1, 66], [8, 1, 69], [8, 13, STOP],
  [9, 1, 68], [10, 13, STOP], [11, 1, 72], [13, 1, 71, "slide"], [14, 1, 69], [14, 13, STOP], [15, 1, 68], [16, 5, 63], [16, 13, STOP]];
/** The second time: it reaches D# over the first chord, waits longer over F#m, and climbs to E over A minor before it falls. */
const TUNE_2: Tune = [[1, 1, 68], [3, 1, 69, "slide"], [4, 1, 68, "slide"], [5, 1, 75], [5, 13, 73], [6, 9, 68], [6, 15, STOP], [7, 9, 69], [8, 9, 66], [8, 15, STOP],
  [9, 1, 68], [10, 13, STOP], [11, 1, 72], [12, 9, 76], [13, 1, 72], [14, 1, 71, "slide"], [14, 13, STOP], [15, 1, 68], [16, 5, 63], [16, 13, STOP]];
/** What is left of it: the first three notes. */
const TUNE_CELL: Tune = [[1, 1, 68], [3, 1, 69, "slide"], [4, 1, 68, "slide"], [5, 9, STOP]];
/** In the slip, and after the first three notes when the parts leave, it does not come back: G# up to A as the wrong chord arrives, and there it stops. G# sounds alone two bars later. */
const TUNE_LOST: Tune = [[9, 1, 68], [11, 1, 69, "slide"], [12, 13, STOP], [15, 1, 68], [16, 9, STOP]];
/** The second half only, when it comes back. */
const TUNE_BACK: Tune = TUNE.filter(([bar]) => bar >= 9);
const tuneAt = (b: number): Tune | undefined =>
  inRange(b, 33, 48) ? TUNE : inRange(b, 49, 64) ? TUNE_2 : inRange(b, 65, 80) ? TUNE_LOST
    : inRange(b, 81, 96) ? TUNE_BACK : inRange(b, 97, 112) ? TUNE : inRange(b, 113, 128) ? TUNE_2 : inRange(b, 129, 144) ? [...TUNE_CELL, ...TUNE_LOST] : undefined;
const lead = (b: number) => {
  for (const [bar, s, note, how] of tuneAt(b) ?? []) {
    if (bar !== of(b, 16)) continue;
    const cell = note === STOP ? { note: NOTE_OFF } : how ? { note, ...slide(3) } : { note, inst: I_LEAD, vol: 64 };
    write(b, s, LEAD, cell);
    // In the peak a second voice an octave down, under the same line.
    if (peak(b)) write(b, s, LEAD_LOW, note === STOP ? cell : how ? { note: note - 12, ...slide(3) } : { note: note - 12, inst: I_LEAD_LOW, vol: 64 });
  }
};

// ------------------------------------------------------------------ pad, call, hiss

/** The pad speaks from bar 9. A chord is held until the next one, and struck again every 4 bars at most, where it stays. */
const pad = (b: number) => {
  if (b < 9 || b > 157) return;
  const chord = chordAt(b), changed = b === 9 || chordAt(b - 1) !== chord, again = !changed && [5, 13].includes(of(b, 16));
  if (changed || (again && !last(b))) write(b, 1, PAD, { note: PADS[chord][0], inst: I_PAD, chord: CHORD_SLOT[chord], flags: FLAG_SONG_CHORD, vol: 64 });
  if (b === 157) write(b, 16, PAD, { note: NOTE_OFF });
};
/** Two notes, F# down to D#, at the end of some cycles: under G# sus they are its 7th and its 5th. */
const CALLS = [16, 48, 80, 96, 144];
const call = (b: number) => {
  if (!CALLS.includes(b)) return;
  write(b, 5, CALL, { note: 78, inst: I_CALL, vol: 64, ...gate(3) });
  write(b, 9, CALL, { note: 75, inst: I_CALL, vol: dbv(-1), ...gate(6) });
};
const hiss = (b: number) => {
  if (of(b, 4) === 1) write(b, 1, HISS, { note: 60, inst: I_HISS, vol: 64 });
  if (b === BARS) write(b, 16, HISS, { note: NOTE_OFF });
};

// ------------------------------------------------------------------ levels

const VOL: Record<number, number> = { [KICK]: 0.8, [SNARE]: 0.9, [HAT]: 1.2, [OPEN_HAT]: 0.9, [TOM]: 0.45, [BASS]: 1.2, [SUB]: 0.55, [ARP]: 1.1, [ARP_HIGH]: 1, [LEAD]: 0.8, [LEAD_LOW]: 0.4, [PAD]: 0.8, [CALL]: 0.4, [HISS]: 1,
  [CLAP]: 0.32, [DRONE]: 0.25 };
const OFF = -60;
const LEVELS: [number, Curve][] = [
  [ARP, [[1, 2], [16, 2], [33, 0], [64, 0], [65, -2], [80, -2], [97, -3.5], [128, -3.5], [129, 0], [145, -1], [152, -5]]],
  [PAD, [[9, -12], [16, -4], [33, -4.5], [64, -2.5], [65, 0], [80, 0], [81, -2], [97, -5], [128, -4.5], [129, -1], [145, 0], [153, 2], [156, 0], [158, -12]]],
  [KICK, [[25, -6], [33, 0], [64, 0], [81, -5], [89, 0], [96, 0], [97, 1.5], [128, 1.5], [129, -2], [136, -6]]],
  [BASS, [[17, -9], [25, -5], [33, 0], [64, 0], [85, -6], [89, 0], [128, 0], [129, -2], [144, -8]]],
  [SUB, [[17, -8], [25, -4], [33, 0], [64, 0], [85, -4], [89, 0], [97, 0.5], [128, 0.5], [129, -1], [144, -6]]],
  [LEAD, [[33, -1], [49, 0], [64, 0], [73, -4], [81, -2], [97, -3], [128, -3], [129, -3], [137, -6], [144, -8]]],
  [HISS, [[1, 0], [16, -2], [33, -8], [64, -8], [65, -2], [80, -2], [81, -8], [128, -9], [129, -6], [145, -2], [153, 0], [160, 2]]],
  [HAT, [[33, -3], [49, 0], [64, 0], [89, -2], [97, 0], [113, 1.5], [128, 1.5]]],
  [SNARE, [[33, -2], [49, 0], [64, 0], [89, -1], [97, 0.5], [128, 1]]],
];

/** The whole mix, in dB: the first full part is held back, so that the peak is larger. */
const MASTER = 1.6, RIDE = curve([[32, 0], [33, -1], [64, -1], [65, 0], [88, 0], [89, -0.5], [96, -0.5], [97, 0.4], [128, 0.4], [129, 0]]);

export const plan = () => planKit(compose(), "last-platform", {}, HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Last Platform";
  s.bpm = 118;
  s.ticksPerRow = TICKS;
  s.seed = 318;
  s.globals = newGlobals({
    masterGain: MASTER, masterDrive: 0.1, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.8, limiterReleaseMs: 40, duckDepth: 0,
    // A tape echo of three 16ths, bent as the tape slips. Each repeat is duller and more driven than the last.
    delayDivision: 2, delayTimeMode: 1, delayFeedback: 0.5, delayReturn: 0.7, delayToReverb: 0.3, delayCrossfeed: 0.6, delayDrive: 0.3, delayWow: 0.3, delayFlutter: 0.12, delayLp: 1700, delayHp: 250,
    reverbModel: 1, reverbDecaySeconds: 4.2, reverbReturn: 0.8, reverbDampingHz: 2200, reverbHp: 220, reverbPredelay: 0.02,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_KICK, INST_TYPE.kick, "kick", { gain: 1.2, pitchEnv: 22, pitchDecay: 0.028, click: 0.1, drive: 0.12, tone: 1300, decay: 0.36, sustain: 0, release: 0.03, tailLevel: 0.25, tailDecay: 0.28 });
  ins(I_SNARE, INST_TYPE.rim, "noise snare", { gain: 1.1, decay: 0.12, sustain: 0, release: 0.04, tone1: 520, tone2: 210, noise: 0.5, q: 4, body: 0.8, bodyDecay: 0.11, bodyHp: 700 });
  ins(I_HAT, INST_TYPE.hat, "hat", { gain: 1.4, decay: 0.03, sustain: 0, release: 0.02, hp: 5500, bp: 7000, bpQ: 1.4, metallic: 0.35 });
  ins(I_OPEN_HAT, INST_TYPE.hat, "open hat", { gain: 0.9, decay: 0.2, sustain: 0, release: 0.06, hp: 5000, bp: 6500, bpQ: 1.2, metallic: 0.45 });
  ins(I_TOM, INST_TYPE.kick, "tom", { gain: 0.9, tune: -17, pitchEnv: 8, pitchDecay: 0.05, click: 0.04, drive: 0.2, tone: 900, decay: 0.24, sustain: 0, release: 0.04 });
  ins(I_CLAP, INST_TYPE.hat, "noise clap", { gain: 1.4, attack: 0.002, decay: 0.16, sustain: 0, release: 0.05, hp: 1000, bp: 2000, bpQ: 1.6, metallic: 0 });
  ins(I_BASS, INST_TYPE.stab, "bass", { gain: 1.5, oscMix: 0.2, pulseWidth: 0.4, detune: 7, spread: 0, unison: 2, driftCents: 5, driftRateHz: 0.3, filterCutoff: 180, filterRes: 0.4, filterEnv: 30, filterDecay: 0.12, velocityToFilter: 10, attack: 0.004, decay: 0.9, sustain: 0.4, release: 0.04 });
  ins(I_SUB, INST_TYPE.sub, "sub", { gain: 0.9, harmonics: 0.08, harmonic2: 0.2, drive: 0.15, lp: 400, attack: 0.006, decay: 0.7, sustain: 0.8, release: 0.06 });
  ins(I_DRONE, INST_TYPE.sub, "drone", { gain: 0.8, glide: 0.4, harmonics: 0.2, harmonic2: 0.3, drive: 0.3, lp: 500, attack: 1.5, decay: 1, sustain: 1, release: 2 });
  const pluck = { gain: 2, oscMix: 0.6, pulseWidth: 0.42, unison: 2, detune: 9, spread: 0.4, phaseVariation: 1, driftCents: 9, driftRateHz: 0.35, noise: 0.1, noiseGain: 6, velocityToFilter: 12, attack: 0.002, decay: 0.3, sustain: 0.08, release: 0.16 };
  ins(I_ARP_SOFT, INST_TYPE.stab, "arpeggio shut", { ...pluck, filterCutoff: 200, filterRes: 0.5, filterEnv: 18, filterDecay: 0.08 });
  ins(I_ARP_MID, INST_TYPE.stab, "arpeggio", { ...pluck, filterCutoff: 260, filterRes: 0.62, filterEnv: 28, filterDecay: 0.12 });
  ins(I_ARP_HARD, INST_TYPE.stab, "arpeggio open", { ...pluck, filterCutoff: 330, filterRes: 0.72, filterEnv: 36, filterDecay: 0.16 });
  const voice = { oscMix: 0.25, pulseWidth: 0.45, unison: 2, detune: 11, spread: 0.2, phaseVariation: 1, driftCents: 10, driftRateHz: 0.3, filterRes: 0.28, filterEnv: 14, filterDecay: 0.7, attack: 0.07, decay: 2.5, sustain: 0.75, release: 0.45 };
  ins(I_LEAD, INST_TYPE.stab, "lead", { ...voice, gain: 1.4, filterCutoff: 700 });
  ins(I_LEAD_LOW, INST_TYPE.stab, "lead, low", { ...voice, gain: 1.4, oscMix: 0.6, detune: 16, filterCutoff: 420, filterRes: 0.4 });
  ins(I_PAD, INST_TYPE.stab, "string machine", { gain: 0.6, oscMix: 0.35, pulseWidth: 0.4, unison: 6, detune: 18, spread: 1, phaseVariation: 1, driftCents: 8, driftRateHz: 0.2, noise: 0.5, noiseGain: 10, filterCutoff: 2000, filterRes: 0.1, filterEnv: 0, attack: 1.3, decay: 1, sustain: 1, release: 2.2, chordLevel1: -1, chordLevel4: -3 });
  ins(I_CALL, INST_TYPE.stab, "call", { gain: 1.2, oscMix: 1, pulseWidth: 0.5, unison: 2, detune: 5, spread: 0.2, driftCents: 8, driftRateHz: 0.5, filterCutoff: 1500, filterRes: 0.2, filterEnv: 0, attack: 0.01, decay: 0.6, sustain: 0.6, release: 0.3 });
  ins(I_HISS, INST_TYPE.atmos, "tape hiss", { gain: 0.6, crackle: 0.35, crackleRateHz: 14, crackleDecayMs: 1.5, hiss: 0.3, rain: 0.6, noiseModel: 1, noiseColor: -0.3, noiseHpHz: 250, noiseLpHz: 2600, noiseMotionHz: 0.2, noiseMotionOctaves: 0.7, width: 0.9, attack: 1, sustain: 1, release: 2.5 });
  for (const chord of Object.keys(PADS) as Chord[]) s.chords[CHORD_SLOT[chord]] = { name: chord, intervals: PADS[chord][1] };

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  /** The pitch wanders, slowly and at random, as on a tape that does not run true. */
  const wander = (rate: number, depth: number) => ({ lfoTarget: 5, lfoShape: 2, lfoRate: rate, lfoDepth: depth });
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("snare", SNARE, I_SNARE, { hpHz: 150, reverbSend: 0.14 }), c("hat", HAT, I_HAT, { pan: 0.15 }), c("open hat", OPEN_HAT, I_OPEN_HAT, { pan: -0.15, reverbSend: 0.06 }),
    c("toms", TOM, I_TOM, { hpHz: 80, reverbSend: 0.2, pan: -0.1 }), c("bass", BASS, I_BASS, { hpHz: 45 }), c("sub", SUB, I_SUB),
    c("arpeggio", ARP, I_ARP_MID, { hpHz: 100, pan: -0.1, delaySend: 0.2, reverbSend: 0.15, ...wander(0.45, 0.01) }),
    c("arpeggio high", ARP_HIGH, I_ARP_MID, { hpHz: 200, pan: 0.3, delaySend: 0.3, reverbSend: 0.2, ...wander(0.6, 0.012) }),
    c("lead", LEAD, I_LEAD, { hpHz: 160, pan: 0.06, delaySend: 0.22, reverbSend: 0.32, ...wander(0.7, 0.014) }),
    c("lead low", LEAD_LOW, I_LEAD_LOW, { hpHz: 120, pan: -0.12, drive: 0.5, delaySend: 0.1, reverbSend: 0.2, ...wander(0.5, 0.012) }),
    c("pad", PAD, I_PAD, { hpHz: 140, width: 0.8, widthHz: 200, widthMs: 14, reverbSend: 0.3, delaySend: 0.05, ...wander(0.25, 0.012) }),
    c("call", CALL, I_CALL, { hpHz: 300, cutoff: 2000, pan: 0.35, delaySend: 0.7, reverbSend: 0.6, ...wander(0.9, 0.02) }),
    c("tape hiss", HISS, I_HISS, { hpHz: 200 }), c("noise clap", CLAP, I_CLAP, { hpHz: 250, reverbSend: 0.25 }), c("drone", DRONE, I_DRONE, { hpHz: 40, reverbSend: 0.1 }),
  ], CHANNEL_COUNT);

  patterns.length = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern(`bar ${first}, ${chordAt(first)}`, CHANNEL_COUNT));
  arp();
  for (let b = 1; b <= BARS; b++) for (const part of [drums, bass, drone, lead, pad, call, hiss]) part(b);
  s.patterns = [...patterns];
  s.order = patterns.map((_, i) => i);

  const songLane = barLanes(BARS), smooth = () => true;
  const lane = (ch: number, key: "volume" | "cutoff" | "resonance" | "reverbSend" | "delaySend" | "drive" | "lfoDepth", value: (b: number) => number) => songLane(channelId(ch, CH[key]), chSpec(key), value, smooth);
  const global = (key: keyof typeof G, value: (b: number) => number) => songLane(globalId(G[key]), gSpec(key), value, smooth);
  s.songLanes = [
    ...LEVELS.map(([ch, points]) => lane(ch, "volume", (b) => VOL[ch] * db(curve(points)(b)))),
    // OPEN: the arpeggio's filter and room, the bass's filter, the pad's filter, and how hard the arpeggio and the lead are driven.
    lane(ARP, "cutoff", (b) => 700 * 2 ** (2.6 * OPEN(b))),
    lane(ARP, "drive", (b) => between(0, 0.55, (OPEN(b) - 0.5) / 0.5)),
    lane(ARP, "reverbSend", (b) => between(0.3, 0.12, OPEN(b) / 0.5)),
    lane(ARP_HIGH, "cutoff", (b) => 900 * 2 ** (1.6 * OPEN(b))),
    lane(BASS, "cutoff", (b) => 380 * 2 ** (2.2 * OPEN(b))),
    lane(BASS, "drive", (b) => between(0, 0.45, (OPEN(b) - 0.5) / 0.5)),
    lane(PAD, "cutoff", (b) => (slip(b) ? 1500 : 500 * 2 ** (1.9 * OPEN(b)))),
    lane(LEAD, "cutoff", (b) => 1500 * 2 ** (1.3 * OPEN(b))),
    lane(LEAD, "drive", (b) => between(0, 0.5, (OPEN(b) - 0.6) / 0.4)),
    // WEAR: the wander of the arpeggio, the lead and the pad, the echo's wow, flutter and feedback, the arpeggio's send to it, and the drive of the whole tape.
    ...([[ARP, 0.006, 0.03], [LEAD, 0.008, 0.03], [PAD, 0.006, 0.028]] as const).map(([ch, lo, hi]) => lane(ch, "lfoDepth", (b) => between(lo, hi, WEAR(b)))),
    lane(ARP, "delaySend", (b) => between(0.12, 0.5, WEAR(b))),
    global("masterGain", (b) => MASTER * db(RIDE(b))),
    global("delayWow", (b) => between(0.15, 0.8, WEAR(b))),
    global("delayFlutter", (b) => between(0.06, 0.4, WEAR(b))),
    global("delayFeedback", (b) => between(0.4, 0.7, WEAR(b))),
    global("masterDrive", (b) => between(0.06, 0.2, WEAR(b)) + between(0, 0.22, (OPEN(b) - 0.6) / 0.4)),
  ];
  if (s.chords.length > 16) throw new Error("too many song chords");
  return s;
}
