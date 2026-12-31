// "Paper Moons": 128 BPM, straight, B flat minor, 200 bars. An original song, with no recorded audio in it.
// The chord that came apart is now a sequence that never stops. Its five notes (F, D flat, C, B flat, and A flat above) come one every 3 steps,
// so the figure is 15 steps long and starts a 16th earlier in each bar. A second, rounder voice plays three notes (B flat, C, G flat), one every 5 steps.
// The two meet once in 15 steps, on C in octaves. HELD says how many of the notes play: the sequence loses notes and gets them back through the whole song,
// in waves of 11 and 7 bars, and its filter, its ring and its echo move all the time. The harmony does not move, but for one place where the bass goes to E flat.
//
// Steps are 16ths from 1, bars from 1.
//   1-16 drone and two notes of the sequence | 17-32 kick, the low voice from 25 | 33-48 sub, hats and rim, the second voice from 42 | 49-80 the first full part, the chord from 57 |
//   81-96 break: no kick or bass, the lead over the drone and what is left of the sequence | 97-104 the kick returns | 105-120 full | 121-136 the bass on E flat, the lead again | 137-152 peak: every note, 16th hats (but in the last beat of 144 and 152), the clap that began in 122 |
//   153-184 the parts leave | 185-200 two notes, the lead's first three notes, the drone.
// Everything is the app's synths.
// - Lead: a slow, lonely line of 8 bars that drifts like worn tape: F, up to G flat and back, D flat, C, A flat, B flat. Over E flat it starts on G flat.
// - Drone: B flat in octaves low, and C and F over it. Where the lead plays the upper pair is B flat and E flat. Over E flat the low pair is E flat and B flat. The low pair moves to E flat and B flat with the bass.
// - Sub: B flat on the off-beats, which leans down to A flat at the end of every fourth bar. Low voice: three short notes a bar an octave over it, never on a kick.
// - Chord: F, B flat, C and D flat, struck short into the echo. Over E flat it is E flat, B flat and D flat.
import { CH, G, INST_TYPE } from "../web/src/contract.gen.ts";
import { newInsert } from "../web/src/model/inserts.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { type Cell, emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { barLanes, chSpec, db, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import { type Kit, planKit } from "../tools/instruments/kit.ts";
import { HASHES } from "./samples/paper-moons.ts";

const BARS = 200, TICKS = 12, BPM = 128, NOTE_OFF = 254, INSTRUMENT_SLOTS = 20;
/** The channels, in order, with their levels. Each has the instrument of the same number, counted from 1. */
const LEVEL = {
  "kick": 0.85, "sub": 0.72, "low voice": 1.3, "five": 1.0, "three": 0.8, "lead": 0.8, "drone low": 1.4, "drone high": 1.2, "chord": 1.2,
  "hat": 0.6, "open hat": 0.36, "rim": 1.15, "low tom": 0.42, "clap": 0.27, "air": 1.5,
};
type Name = keyof typeof LEVEL;
const NAMES = Object.keys(LEVEL) as Name[], ch = (n: Name) => NAMES.indexOf(n), slot = (n: Name) => ch(n) + 1;

/** The longest gate is 21.25 steps: a longer note needs a note-off. */
const gate = (steps: number) => { if (steps * TICKS > 255) throw new Error(`paper-moons: a gate of ${steps} steps`); return { fx1c: fx("G"), fx1p: Math.max(1, Math.round(steps * TICKS)) }; };
/** Makes the end of this hit longer (over 1) or shorter. */
const ringOut = (times: number) => ({ fx2c: fx("E"), fx2p: Math.max(0, Math.min(255, Math.round(128 + 32 * Math.log2(times)))) });
type Curve = [bar: number, value: number][];
/** A value per bar, straight between the points. */
const curve = (points: Curve) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};
const between = (lo: number, hi: number, x: number) => lo + (hi - lo) * Math.max(0, Math.min(1, x));
const wave = (b: number, bars: number) => Math.sin((2 * Math.PI * b) / bars);
/** Bar 1 to n of a cycle of n bars. */
const of = (b: number, n: number) => ((b - 1) % n) + 1;

// ------------------------------------------------------------------ the plan

const SECTIONS: [number, string][] = [[1, "drone"], [17, "kick"], [33, "sub and hats"], [49, "full"], [81, "break"], [97, "return"], [105, "full again"], [121, "on E flat"], [137, "peak"], [153, "leaving"], [185, "two notes"]];
/** The tension, 0 to 1: it opens the filters, lengthens the notes and the room, and feeds the echo. */
const TENSION = curve([[1, 0.05], [16, 0.2], [17, 0.25], [48, 0.45], [49, 0.5], [80, 0.65], [81, 0.5], [88, 0.55], [96, 0.8], [97, 0.7], [105, 0.8], [120, 0.85], [121, 0.8], [136, 0.9], [137, 0.95], [152, 1], [153, 0.7], [168, 0.5], [184, 0.25], [200, 0.05]]);
/** How many of the five notes are held, before the wave of 11 bars. */
const HELD_5 = curve([[1, 0.02], [9, 0.12], [17, 0.3], [33, 0.45], [49, 0.6], [65, 0.8], [80, 0.8], [81, 0.2], [89, 0.3], [96, 0.5], [97, 0.6], [105, 0.6], [120, 0.6], [121, 0.62], [136, 0.66], [137, 1], [152, 1], [153, 0.6], [169, 0.4], [185, 0.15], [196, 0.02]]);
/** How many of the three notes are held, before the wave of 7 bars. */
const HELD_3 = curve([[41, 0.05], [49, 0.35], [65, 0.6], [96, 0.4], [97, 0.45], [105, 0.7], [137, 0.8], [152, 0.8], [153, 0.5], [169, 0.35], [185, 0.1], [193, 0]]);
const held5 = (b: number) => HELD_5(b) + (b < 137 || b > 152 ? 0.1 * wave(b, 11) : 0);
const held3 = (b: number) => HELD_3(b) + 0.12 * wave(b, 7);
const kickOn = (b: number) => inRange(b, 17, 80) || inRange(b, 97, 184);
const subOn = (b: number) => inRange(b, 33, 80) || inRange(b, 97, 176);
const peak = (b: number) => inRange(b, 137, 152);
/** The one place where the bass leaves B flat. */
const onEb = (b: number) => inRange(b, 121, 136);

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
/** Write a cell at a row of the song, from 0. Two notes in one place are a mistake. */
const writeRow = (row: number, n: Name, cell: Partial<Cell>) => {
  if (row < 0 || row >= BARS * 16) throw new Error(`paper-moons: row ${row} is outside the song`);
  const p = patterns[Math.floor(row / 64)], at = p.cells[(row % 64) * NAMES.length + ch(n)];
  if (at.note) throw new Error(`paper-moons: two notes on ${n} in bar ${Math.floor(row / 16) + 1}, step ${(row % 16) + 1}`);
  put(p, row % 64, ch(n), { inst: slot(n), vol: 64, ...cell });
};
/** Write a cell at a bar and step of the song. */
const write = (b: number, step: number, n: Name, cell: Partial<Cell>) => writeRow((b - 1) * 16 + step - 1, n, cell);
type Hits = [step: number, dB: number][];
/** Hits of one bar. `steps` is how long each rings: a hit ends before the next one in the bar. */
const hits = (b: number, n: Name, list: Hits, cell: Partial<Cell> = {}, steps = 0) => list.forEach(([s, v], i) => write(b, s, n, { note: 60, vol: dbv(v), ...cell, ...(steps ? gate(Math.min(steps, (list[i + 1]?.[0] ?? 99) - s - 0.1)) : {}) }));

// ------------------------------------------------------------------ drums and bass

/** Beats left out before a change, as [bar, step]. */
const NO_KICK = [[32, 13], [48, 13], [80, 9], [80, 13], [120, 13], [136, 13], [152, 9], [152, 13], [168, 13], [184, 13]];
const kick = (b: number) => { if (kickOn(b)) for (const s of [1, 5, 9, 13]) if (!NO_KICK.some(([x, y]) => x === b && y === s)) write(b, s, "kick", { note: 31, ...gate(3.4) }); };
const Bb1 = 34, Eb2 = 39;
/** The sub on the off-beats. At the end of every fourth bar it leans down a tone. */
const sub = (b: number) => {
  if (!subOn(b)) return;
  const root = onEb(b) ? Eb2 : Bb1;
  for (const s of [3, 7, 11, 15]) write(b, s, "sub", { note: of(b, 4) === 4 && s === 15 ? root - 2 : root, vol: dbv(s === 3 || s === 11 ? 0 : -2), ...gate(1.7) });
};
/** The low voice: three short notes a bar, an octave over the sub, in two bars that differ. */
const LOW: Hits[] = [[[4, -3], [10, 0], [16, -5]], [[4, -2], [8, -6], [10, 0]]];
const lowVoice = (b: number) => {
  if (!inRange(b, 25, 80) && !inRange(b, 97, 180)) return;
  hits(b, "low voice", LOW[(b - 1) % 2], { note: (onEb(b) ? Eb2 : Bb1) + 12 }, 1.6);
};
const TOMS: Hits[] = [[[7, 0], [10, -6]], [[7, -2], [15, 0], [16, -8]]];
const RIMS: Hits[] = [[[4, 0], [11, -5]], [[7, -4], [14, -1], [16, -9]]];
const percussion = (b: number) => {
  const turn = of(b, 8) === 8;
  // Off-beat hats. In the peak every 16th has one.
  if (inRange(b, 33, 80) || inRange(b, 93, 176)) for (let s = 1; s <= 16; s++) {
    const off = s % 4 === 3;
    if (!off && !peak(b)) continue;
    if (turn && s > 12) continue;
    write(b, s, "hat", { note: 60, vol: dbv(off ? (s === 11 ? 0 : -2) : s % 2 ? -14 : -9), micro: s % 2 ? 0 : 4 });
  }
  if (inRange(b, 57, 80) || inRange(b, 105, 168)) hits(b, "open hat", b % 2 ? [[7, -2], [15, 0]] : [[7, 0], [11, -6]]);
  if (inRange(b, 33, 80) || inRange(b, 89, 184)) hits(b, "rim", RIMS[(b - 1) % 2], {}, 2.4);
  if ((inRange(b, 49, 80) || inRange(b, 97, 176)) && !turn) hits(b, "low tom", TOMS[(b - 1) % 2], {}, 2.8);
  if (turn && (inRange(b, 49, 80) || inRange(b, 97, 176))) hits(b, "low tom", [[7, -2], [10, -4], [13, -2], [15, 0], [16, -4]], {}, 2.4);
  if (inRange(b, 121, 152) && b % 2 === 0) hits(b, "clap", [[13, 0]], {}, 2.5);
};
const air = (b: number) => { if (b === 1) write(b, 1, "air", { note: 60 }); if (b === BARS) write(b, 13, "air", { note: NOTE_OFF }); };

// ------------------------------------------------------------------ the sequence

const F3 = 53, Db3 = 49, C3 = 48, Bb2 = 46, Ab3 = 56, Bb3 = 58, C4 = 60, Gb3 = 54;
/** Every 3 steps: [note, the HELD at which it plays]. The chord from the top down, then up to the seventh. */
const FIVE: [number, number][] = [[F3, 0], [Db3, 0.25], [C3, 0.42], [Bb2, 0.1], [Ab3, 0.58]];
/** Its levels come round every 4 notes, so each note is the loud one in turn. */
const FIVE_DB = [0, -5, -2, -7];
/** Every 5 steps, from the second step of the song: [note, the HELD at which it plays]. Its C falls on the C of the five. */
const THREE: [number, number][] = [[Bb3, 0.02], [C4, 0.3], [Gb3, 0.5]];
const THREE_DB = [-1, -5, 0, -3];
const sequence = () => {
  for (let row = 0; row < BARS * 16; row++) {
    const b = Math.floor(row / 16) + 1, t = TENSION(b);
    if (row % 3 === 0 && b <= 196) {
      const i = row / 3, [note, from] = FIVE[i % 5], d = held5(b);
      // A note that has just come in is soft. The notes grow longer and shorter over 9 bars.
      if (d >= from) writeRow(row, "five", { note, vol: dbv(FIVE_DB[i % 4] + Math.min(0, (d - from - 0.08) * 40)), ...gate(between(1.3, 2.5, 0.5 + 0.5 * wave(b, 9))), ...ringOut(between(0.7, 1.5, t)) });
    }
    if (row % 5 === 1 && inRange(b, 41, 193)) {
      const i = (row - 1) / 5, [note, from] = THREE[i % 3], d = held3(b);
      if (d >= from) writeRow(row, "three", { note, vol: dbv(THREE_DB[i % 4] + Math.min(0, (d - from - 0.08) * 40)), ...gate(between(2, 3.6, 0.5 + 0.5 * wave(b, 13))), ...ringOut(between(0.8, 1.6, t)) });
    }
  }
};

// ------------------------------------------------------------------ lead, chord and drone

/** [bar of the 8, step, note, length]. The last note of each line ends before the next line could start. */
type Line = [number, number, number, number][];
const LEAD: Line = [[1, 1, 65, 20], [2, 7, 66, 6], [2, 13, 65, 18], [4, 1, 61, 14], [5, 1, 60, 20], [6, 9, 56, 8], [7, 1, 58, 21]];
/** Over E flat the line is turned over: G flat, down to F and back, E flat, D flat, B flat, C. */
const LEAD_EB: Line = [[1, 1, 66, 20], [2, 7, 65, 6], [2, 13, 66, 18], [4, 1, 63, 14], [5, 1, 61, 20], [6, 9, 58, 8], [7, 1, 60, 21]];
/** Where the lead plays: [first bar, line, how many of its notes]. */
const LEADS: [number, Line, number][] = [[81, LEAD, 7], [89, LEAD, 7], [121, LEAD_EB, 7], [129, LEAD_EB, 7], [185, LEAD, 3]];
const lead = (b: number) => {
  for (const [first, line, count] of LEADS) for (const [bar, s, note, steps] of line.slice(0, count)) if (first + bar - 1 === b) write(b, s, "lead", { note, vol: dbv(steps < 10 ? -3 : 0), ...gate(steps) });
};
const CHORD = [F3, Bb3, C4, 61], CHORD_EB = [51, Bb3, 61];
const chords = (b: number) => {
  if (!inRange(b, 57, 80) && !inRange(b, 85, 96) && !inRange(b, 105, 160)) return;
  const notes = onEb(b) ? CHORD_EB : CHORD, cell = { note: notes[0], chord: onEb(b) ? 2 : 1, flags: FLAG_SONG_CHORD };
  if (b % 2) write(b, 7, "chord", { ...cell, vol: dbv(-1), ...gate(2), fx2c: fx("T"), fx2p: Math.round(255 * db(-2)) });
  else if (of(b, 4) === 4 && kickOn(b)) write(b, 14, "chord", { ...cell, vol: dbv(-4), ...gate(1.5), fx2c: fx("T"), fx2p: Math.round(255 * db(-6)) });
};
/** The drone is struck again every 8 bars, each pair in its own bar, so that it fades in under the end of its last note. */
const drone = (b: number) => {
  // Low: B flat in octaves, with no F, which would lie next to the G flat of the second voice. Over E flat: E flat and B flat.
  if (b <= 193 && of(b, 8) === 1) write(b, 1, "drone low", { note: onEb(b) ? 51 : Bb2, chord: onEb(b) ? 3 : 5, flags: FLAG_SONG_CHORD });
  // High: C and F. Where the lead plays, or is about to, B flat and E flat, which leave its F, G flat, D flat and C alone.
  if (inRange(b, 49, 184) && of(b, 8) === 5) write(b, 1, "drone high", { note: [77, 85, 93, 117, 125, 133, 181].includes(b) ? Bb3 : C4, chord: 4, flags: FLAG_SONG_CHORD });
  if (b === 189) write(b, 1, "drone high", { note: NOTE_OFF });
  if (b === BARS) write(b, 9, "drone low", { note: NOTE_OFF });
};

/** There are no samples in it. */
const kit = (): Kit => ({});
/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "paper-moons", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(NAMES.length, INSTRUMENT_SLOTS);
  s.name = "Paper Moons";
  s.bpm = BPM;
  s.ticksPerRow = TICKS;
  s.seed = 15;
  s.globals = newGlobals({
    masterGain: 1.35, masterDrive: 0.1, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.6, limiterReleaseMs: 25, duckDepth: 0,
    delayDivision: 2, delayFeedback: 0.5, delayReturn: 0.7, delayToReverb: 0.4, delayCrossfeed: 0.8, delayDrive: 0.4, delayWow: 0.35, delayFlutter: 0.14, delayLp: 1500, delayHp: 280,
    reverbModel: 1, reverbDecaySeconds: 3, reverbReturn: 0.8, reverbDampingHz: 2000, reverbHp: 220, reverbPredelay: 0.02,
  });
  const ins = (n: Name, type: number, params: Record<string, number>) => { s.instruments[slot(n) - 1] = newInstrument(type, n, params); };
  ins("kick", INST_TYPE.kick, { gain: 1.3, tune: -0.3, pitchEnv: 31, pitchDecay: 0.018, click: 0.35, drive: 0.3, tone: 2400, knock: 0.3, knockHz: 520, knockDecay: 0.012, decay: 0.36, sustain: 0, release: 0.03, tailLevel: 0.2, tailDecay: 0.25 });
  ins("sub", INST_TYPE.sub, { gain: 0.9, harmonics: 0.12, harmonic2: 0.2, drive: 0.25, lp: 400, attack: 0.004, decay: 0.6, sustain: 0.75, release: 0.05, glide: 0.03 });
  ins("low voice", INST_TYPE.stab, { gain: 2, oscMix: 0.5, pulseWidth: 0.45, unison: 2, detune: 10, spread: 0, phaseVariation: 1, noise: 0.2, noiseGain: 8, filterCutoff: 150, filterRes: 0.35, filterEnv: 26, filterDecay: 0.1, attack: 0.004, decay: 0.2, sustain: 0.2, release: 0.06 });
  ins("five", INST_TYPE.stab, { gain: 2, oscMix: 0.9, pulseWidth: 0.4, unison: 2, detune: 7, spread: 0.2, phaseVariation: 1, driftCents: 7, driftRateHz: 0.4, filterCutoff: 190, filterRes: 0.78, filterEnv: 36, filterDecay: 0.11, velocityToFilter: 16, attack: 0.002, decay: 0.24, sustain: 0.15, release: 0.09 });
  ins("three", INST_TYPE.stab, { gain: 1.6, oscMix: 0.7, pulseWidth: 0.5, unison: 2, detune: 6, spread: 0.3, phaseVariation: 1, driftCents: 7, driftRateHz: 0.3, filterCutoff: 200, filterRes: 0.55, filterEnv: 26, filterDecay: 0.18, velocityToFilter: 10, attack: 0.003, decay: 0.5, sustain: 0.05, release: 0.2 });
  ins("lead", INST_TYPE.stab, { gain: 1.2, oscMix: 0.55, pulseWidth: 0.3, unison: 3, detune: 13, spread: 0.5, phaseVariation: 1, driftCents: 10, driftRateHz: 0.3, noise: 0.15, noiseGain: 6, filterCutoff: 700, filterRes: 0.3, filterEnv: 10, filterDecay: 0.6, attack: 0.09, decay: 1.5, sustain: 0.75, release: 0.7 });
  const droneTone = { gain: 0.6, oscMix: 0.45, pulseWidth: 0.36, unison: 6, detune: 17, spread: 1, phaseVariation: 1, driftCents: 8, driftRateHz: 0.2, noise: 0.7, noiseGain: 12, filterCutoff: 1700, filterRes: 0.2, filterEnv: 0, attack: 1.3, decay: 1, sustain: 1, release: 2.5, chordLevel2: -2 };
  ins("drone low", INST_TYPE.stab, droneTone);
  ins("drone high", INST_TYPE.stab, droneTone);
  ins("chord", INST_TYPE.stab, { gain: 2, oscMix: 0.4, pulseWidth: 0.35, unison: 4, detune: 16, spread: 0.7, phaseVariation: 1, driftCents: 6, driftRateHz: 0.4, noise: 0.3, noiseGain: 9, filterCutoff: 280, filterRes: 0.45, filterEnv: 30, filterDecay: 0.13, attack: 0.002, decay: 0.3, sustain: 0.05, release: 0.12, chordLevel4: -3 });
  ins("hat", INST_TYPE.hat, { gain: 2, attack: 0.001, decay: 0.035, sustain: 0, release: 0.02, hp: 3800, bp: 5600, bpQ: 1.4, metallic: 0.3 });
  ins("open hat", INST_TYPE.hat, { gain: 2, attack: 0.002, decay: 0.12, sustain: 0, release: 0.05, hp: 3200, bp: 4800, bpQ: 1, metallic: 0.5 });
  ins("rim", INST_TYPE.rim, { gain: 1.2, decay: 0.07, sustain: 0, release: 0.03, tone1: 1050, tone2: 560, noise: 0.25, q: 11, body: 0.35, bodyDecay: 0.09, bodyHp: 300 });
  ins("low tom", INST_TYPE.kick, { gain: 0.9, tune: -19, pitchEnv: 9, pitchDecay: 0.05, click: 0.05, drive: 0.3, tone: 900, decay: 0.24, sustain: 0, release: 0.04 });
  ins("clap", INST_TYPE.hat, { gain: 1.4, attack: 0.002, decay: 0.16, sustain: 0, release: 0.05, hp: 1000, bp: 2000, bpQ: 1.6, metallic: 0 });
  ins("air", INST_TYPE.atmos, { gain: 0.5, crackle: 0.06, crackleRateHz: 3, hiss: 0, rain: 0.6, noiseModel: 1, noiseColor: -0.5, noiseHpHz: 160, noiseLpHz: 1400, noiseMotionHz: 0.11, noiseMotionOctaves: 1.1, width: 0.9, attack: 2, sustain: 1, release: 2.5 });
  s.chords[1] = { name: "F Bb C Db", intervals: CHORD.map((n) => n - CHORD[0]) };
  s.chords[2] = { name: "Eb Bb Db", intervals: CHORD_EB.map((n) => n - CHORD_EB[0]) };
  s.chords[3] = { name: "fifth", intervals: [0, 7] };
  s.chords[4] = { name: "fourth", intervals: [0, 5] };
  s.chords[5] = { name: "octave", intervals: [0, 12] };

  /** Each drone pair swells at its own slow rate. */
  const swell = (rate: number, depth: number) => ({ lfoTarget: 4, lfoShape: 0, lfoRate: rate, lfoDepth: depth, drive: 0.3 });
  const MIX: Partial<Record<Name, Record<string, number>>> = {
    "low voice": { hpHz: 70, reverbSend: 0.1, drive: 0.3 }, "five": { hpHz: 90, drive: 0.35, pan: -0.12 }, "three": { hpHz: 120, pan: 0.3, drive: 0.2, delaySend: 0.2 },
    "lead": { hpHz: 160, pan: -0.05, reverbSend: 0.4, delaySend: 0.35, drive: 0.25, cutoff: 2600 },
    "drone low": { ...swell(0.061, 0.4), hpHz: 100, width: 0.8, widthHz: 150, widthMs: 17, reverbSend: 0.2 }, "drone high": { ...swell(0.097, 0.55), hpHz: 150, width: 0.9, widthHz: 200, widthMs: 13, reverbSend: 0.3 },
    "chord": { width: 0.6, widthHz: 200, widthMs: 12, hpHz: 170, reverbSend: 0.3, delaySend: 0.2 },
    "hat": { pan: 0.1 }, "open hat": { pan: -0.15, reverbSend: 0.06 }, "rim": { pan: -0.25, reverbSend: 0.1 }, "low tom": { hpHz: 90, pan: 0.12, reverbSend: 0.18 }, "clap": { hpHz: 180, reverbSend: 0.35 },
  };
  s.channels = padChannels(NAMES.map((n) => newChannel(n, { defaultInstrument: slot(n), volume: LEVEL[n], ...MIX[n] })), NAMES.length);
  // The lead wobbles like worn tape, and the drones and the chord are wide and slow (type 3, the chorus).
  s.channels[ch("lead")].inserts[0] = newInsert(3, { mode: 1, rate: 0.5, depth: 2.6, delay: 5, spread: 0.1 });
  for (const n of ["drone low", "drone high", "chord"] as const) s.channels[ch(n)].inserts[0] = newInsert(3, { mode: 0, rate: 0.16, depth: 4, delay: 9, feedback: 0, spread: 1, lowCut: 200 });

  patterns.length = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern(`${SECTIONS.findLast(([b]) => b <= first)![1]} ${first}`, NAMES.length));
  sequence();
  for (let b = 1; b <= BARS; b++) for (const part of [kick, sub, lowVoice, percussion, air, lead, chords, drone]) part(b);
  s.patterns = [...patterns];
  s.order = patterns.map((_, i) => i);
  if (s.patterns.length > 64) throw new Error("paper-moons: more than 64 patterns");

  const songLane = barLanes(BARS), smooth = () => true;
  const lane = (n: Name, key: "volume" | "cutoff" | "resonance" | "reverbSend" | "delaySend", value: (b: number) => number) => songLane(channelId(ch(n), CH[key]), chSpec(key), value, smooth);
  const level = (n: Name, points: Curve) => lane(n, "volume", (b) => Math.min(1.5, LEVEL[n] * db(curve(points)(b))));
  const DRONES: Name[] = ["drone low", "drone high"], inBreak = (b: number) => inRange(b, 81, 96);
  s.songLanes = [
    // The sequence: its filter opens with the tension and breathes over 7 and 11 bars, it rings more, and it moves back into the room and the echo.
    lane("five", "cutoff", (b) => 520 * 2 ** (2.3 * TENSION(b) + 0.3 * wave(b, 7))),
    lane("five", "resonance", (b) => between(0.1, 0.5, TENSION(b))),
    lane("five", "delaySend", (b) => (inBreak(b) ? 0.45 : between(0, 0.28, (TENSION(b) - 0.3) / 0.7))),
    lane("five", "reverbSend", (b) => between(0.04, 0.3, TENSION(b)) + (b > 184 ? 0.2 : 0)),
    level("five", [[1, 0], [17, -1], [49, 0], [80, 0], [81, -3], [97, -1], [105, 0], [137, 1], [152, 1], [153, -1], [185, -3], [196, -6]]),
    lane("three", "cutoff", (b) => 700 * 2 ** (1.8 * TENSION(b) + 0.35 * wave(b, 11))),
    lane("three", "reverbSend", (b) => between(0.1, 0.35, TENSION(b))),
    level("three", [[41, -6], [49, -1], [80, 0], [81, 1], [96, 1], [97, -1], [137, 0], [152, 0], [153, -2], [193, -8]]),
    // The drone grows and opens through the song.
    ...DRONES.map((n) => lane(n, "volume", (b) => Math.min(1.5, LEVEL[n] * db(between(-7, -3, TENSION(b)) + (inBreak(b) ? 3 : 0) + (b > 184 ? 4 : 0) - (kickOn(b) && b >= 49 ? 1.5 : 0))))),
    ...DRONES.map((n, i) => lane(n, "cutoff", (b) => 320 * 2 ** (2.3 * TENSION(b) + 0.35 * wave(b, [9, 13][i])))),
    lane("low voice", "cutoff", (b) => 260 * 2 ** (1.3 * TENSION(b))),
    level("low voice", [[25, -6], [33, 0], [152, 0], [180, -5]]),
    level("kick", [[17, -7], [25, -2.5], [49, -2.5], [80, -2.5], [97, -4], [105, -1], [137, 0], [152, 0], [153, -1], [176, -2], [184, -6]]),
    level("sub", [[33, -2.5], [49, -2.5], [80, -2.5], [97, -2], [105, -1], [137, 0], [152, 0], [153, -1], [176, -4]]),
    level("hat", [[33, -6], [41, -1], [80, 0], [93, -8], [105, 0], [137, 1], [152, 1], [153, -2], [176, -8]]),
    level("chord", [[57, -4], [65, 0], [80, 0], [85, -4], [96, -1], [105, 0], [152, 1], [153, -3], [160, -8]]),
    level("lead", [[81, -2], [89, 0], [96, 0], [121, -2], [136, -1], [185, -4]]),
    level("air", [[1, 0], [17, -3], [33, -8], [80, -9], [81, -2], [96, 0], [97, -9], [176, -9], [185, -2], [200, -5]]),
    songLane(globalId(G.reverbDecaySeconds), gSpec("reverbDecaySeconds"), (b) => between(1.4, 4.2, TENSION(b)) + (inBreak(b) ? 1.5 : 0), smooth),
    songLane(globalId(G.delayFeedback), gSpec("delayFeedback"), (b) => between(0.35, 0.64, TENSION(b)) + (inBreak(b) ? 0.06 : 0), smooth),
  ];
  return s;
}
