// "Far Carrier": 128 BPM, A phrygian (A minor with a flat second), 176 bars. An original song, with no recorded audio in it: every sound is one of the app's synths.
// Steps are 16ths from 1, and bars count from 1.
//
// The carrier is the subject. An acid line of two bars turns about E and F, the two notes between which the carrier drifts, over a held A.
// It never stops and never repeats exactly: one curve, DRIFT, moves how many of its notes sound, its filter, its lengths, the echo and the room, and its accents turn in 5.
// Under it low toms turn in 3 and a hand drum in 5, against a soft kick in 4. The harmony does not move, but for 8 bars where the bass stands on B flat.
//   1-16 carrier, tone and four notes of the line; toms from 9 | 17-32 kick and sub, the whole line | 33-64 hand drum, shaker, bed; dub chord from 41, hat from 49 |
//   65-80 no kick: the line's second bar climbs, the tone and the carrier come forward | 81-112 again, more open, the climb every fourth time |
//   113-128 the tone again, and the line leaves for four bars and returns as four notes; 121-128 the bass on B flat, and two bars without a kick | 129-152 everything, with a clap of noise and the line's high notes |
//   153-168 parts leave | 169-176 four notes, the tone and the carrier.
//
// - Line: A A E F~E B flat | A A C B flat A G. The F slides down to E. Its second bar can climb instead: A A C D E F. Nothing in it is higher than A3.
// - Tone: one held note, E4, that leans up to F and comes back, once in 8 bars. Carrier: a narrow band of noise that drifts between the same two notes, two octaves higher.
// - Sub: A between the kicks, with one G at the end of two bars. Kick: a soft falling sine on every beat, with some beats left out.
// - Toms: a low drum every third 16th, on A, E, G and E. Over B flat they are B flat, F, G and F, and softer. Hand drum: a frame drum every fifth 16th. Rim, shaker of noise, dark hat, clap of noise.
// - Bed: a held A, E and A. Dub chord: A, D and E, short, into the echo. Over B flat it is B flat, C and E, and the bed falls back. There is no major chord anywhere.
import { CH, G, INST_TYPE } from "../web/src/contract.gen.ts";
import { newInsert } from "../web/src/model/inserts.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { type Cell, emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { barLanes, chSpec, db, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import { type Kit, planKit } from "../tools/instruments/kit.ts";
import { HASHES } from "./samples/far-carrier.ts";

const BARS = 176, TICKS = 12, BPM = 128, NOTE_OFF = 254;
/** The channels, in order, with their levels. Each has the instrument of the same number, counted from 1. */
const LEVEL = {
  "kick": 0.85, "sub": 0.66, "line": 1.2, "tone": 0.4, "toms": 0.75, "hand drum": 1.1, "rim": 1.2, "shaker": 0.5, "hat": 0.65, "clap": 0.37, "bed": 1.3, "dub chord": 0.8, "carrier": 1.0, "air": 1.0,
};
type Name = keyof typeof LEVEL;
const NAMES = Object.keys(LEVEL) as Name[], ch = (n: Name) => NAMES.indexOf(n), slot = (n: Name) => ch(n) + 1;

/** Let this hit go after so many steps. A gate holds 255 ticks at most: a longer note needs a note-off. */
const gate = (steps: number) => { if (steps * TICKS > 255) throw new Error(`far-carrier: a gate of ${steps} steps is too long`); return { fx1c: fx("G"), fx1p: Math.max(1, Math.round(steps * TICKS)) }; };
/** Send this hit into the echo. */
const thrown = (dB: number) => ({ fx2c: fx("T"), fx2p: Math.round(255 * db(dB)) });
/** Makes the end of this hit longer (over 1) or shorter. */
const ringOut = (times: number) => ({ fx2c: fx("E"), fx2p: Math.max(0, Math.min(255, Math.round(128 + 32 * Math.log2(times)))) });
/** The held voice of this channel slides to the note, without a new attack. */
const slideTo = (note: number, ticks: number): Partial<Cell> => ({ note, fx1c: fx("N"), fx1p: Math.max(1, Math.min(255, Math.round(ticks))) });
type Points = [bar: number, value: number][];
/** A value that moves in straight lines between points. */
const curve = (points: Points) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};
const between = (lo: number, hi: number, x: number) => lo + (hi - lo) * Math.max(0, Math.min(1, x));

// ------------------------------------------------------------------ the one knob

/** 0 is four shut notes, 1 is the whole line, open. It falls back in the passage without a kick, and its top is at 145-152. */
const drift = curve([[1, 0.05], [16, 0.08], [17, 0.2], [33, 0.38], [49, 0.48], [64, 0.55], [65, 0.36], [80, 0.46], [81, 0.6], [97, 0.66], [113, 0.7], [128, 0.8], [129, 0.93], [145, 1], [152, 1], [153, 0.7], [161, 0.45], [168, 0.2], [169, 0.09], [176, 0.04]]);

// ------------------------------------------------------------------ sections

const kickOn = (b: number) => inRange(b, 17, 64) || inRange(b, 81, 126) || inRange(b, 129, 168);
/** Beats left out, as [bar, step]. */
const NO_KICK = [[32, 13], [48, 13], [64, 9], [64, 13], [96, 13], [112, 9], [112, 13], [144, 13], [152, 9], [152, 13], [160, 13], [168, 5], [168, 13]];
const climbing = (b: number) => inRange(b, 65, 80);
/** The line leaves for four bars, and comes back as its four first notes for four more, shut. Then the bass moves. */
const lineAway = (b: number) => inRange(b, 113, 116);
const lineDrift = (b: number) => (lineAway(b) ? 0.05 : inRange(b, 117, 120) ? 0.08 : drift(b));
const onBFlat = (b: number) => inRange(b, 121, 128);
const top = (b: number) => inRange(b, 129, 152);
const toneOn: [number, number][] = [[1, 16], [65, 80], [113, 128], [161, 176]];

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
/** Write a cell at a row of the song, from 0. A note takes the channel's instrument and full level unless the cell says more. A note-off or a slide is written as it is. */
const writeRow = (row: number, n: Name, cell: Partial<Cell>) => {
  if (row < 0 || row >= BARS * 16) return;
  put(patterns[Math.floor(row / 64)], row % 64, ch(n), cell.note === NOTE_OFF || cell.fx1c === fx("N") ? cell : { inst: slot(n), vol: 64, ...cell });
};
/** Write a cell at a bar and step of the song. */
const write = (b: number, step: number, n: Name, cell: Partial<Cell>) => writeRow((b - 1) * 16 + step - 1, n, cell);

// ------------------------------------------------------------------ the line

/**
 * One phrase is two bars. Each slot: step from 0, the DRIFT at which it starts to sound, its accent (0 to 1), its note, and its note when the second bar climbs.
 * The first four are the whole line at the start and at the end. The F of step 8 is held, and slides down to E on step 10.
 */
const LINE: [step: number, from: number, accent: number, note: number, climb?: number][] = [
  [0, 0, 1, 45], [6, 0, 0.8, 52], [16, 0, 1, 45], [22, 0, 0.8, 48],
  [8, 0.1, 0.7, 53], [14, 0.1, 0.6, 46], [24, 0.1, 0.7, 46, 50], [30, 0.15, 0.6, 43, 53], [3, 0.18, 0.5, 45], [19, 0.18, 0.5, 45], [27, 0.18, 0.5, 45, 52],
  [12, 0.45, 0.3, 50], [28, 0.52, 0.35, 52, 52], [5, 0.62, 0.2, 45], [21, 0.64, 0.2, 45], [18, 0.86, 0.3, 57], [2, 0.92, 0.25, 57],
];
/** Five levels and five lengths that turn under the line, so that the same note is not the same twice in a row. */
/** Notes that the one before them slides into, as [step, the step before]. They have no attack of their own. */
const SLIDES = new Map([[24, 22], [6, 5], [28, 27]]);
const TURN_DB = [0, -3, -1, -4, -2], TURN_RING = [1, 0.7, 1.15, 0.8, 1.4];
const line = () => {
  let turn = 0;
  const length = (held: boolean, d: number, accent: number) => (held ? 5 : between(1.7, 2.8, d) * between(0.85, 1.2, accent));
  for (let phrase = 0; phrase * 32 < BARS * 16; phrase++) {
    const first = phrase * 2 + 1, climb = climbing(first) || (inRange(first, 81, 152) && phrase % 4 === 3);
    for (const [step, from, accent, falls, climbs] of [...LINE].sort((a, b) => a[0] - b[0])) {
      const row = phrase * 32 + step, b = Math.floor(row / 16) + 1, d = lineDrift(b);
      if (d < from || lineAway(b)) continue;
      // In a climbing bar the extra E of step 28 would be the same note as the one before it.
      if (climb && step === 28) continue;
      const note = climb && climbs ? climbs : falls, held = step === 8, t = turn++ % 5;
      // A note that has just come in is soft at first.
      const ease = Math.min(1, (d - from) / 0.1 + (from ? 0.2 : 1)), level = between(-6, 0, accent) + 7 * (ease - 1) + TURN_DB[t];
      const before = SLIDES.get(step), into = [...SLIDES].find(([, x]) => x === step)?.[0], sounds = (x: number) => d >= LINE.find(([y]) => y === x)![1] && !(climb && x === 28);
      if (before !== undefined && sounds(before)) { writeRow(row, "line", slideTo(note, 0.7 * TICKS)); continue; }
      writeRow(row, "line", { note, vol: dbv(level), ...gate(length(held, d, accent) + (into !== undefined && sounds(into) ? into - step : 0)), ...ringOut(TURN_RING[t] * between(0.8, 1.3, d)) });
      if (held) writeRow(row + 2, "line", slideTo(52, TICKS));
    }
  }
};
/** The tone: E4, which leans up to F over almost two bars at the seventh bar of 8, and falls back in the eighth. */
const tone = () => {
  for (const [from, to] of toneOn) {
    write(from, 1, "tone", { note: 64 });
    for (let b = from; b <= to; b++) {
      if ((b - from) % 8 === 6) write(b, 1, "tone", slideTo(65, 255));
      if ((b - from) % 8 === 7) write(b, 8, "tone", slideTo(64, 7 * TICKS));
    }
    write(to, 16, "tone", { note: NOTE_OFF });
  }
};

// ------------------------------------------------------------------ bass, chords, noise

const bass = (b: number) => {
  const r = onBFlat(b) ? 34 : 33;
  if (inRange(b, 65, 80)) { if (b % 2) write(b, 1, "sub", { note: r, ...gate(20) }); return; }
  if (b === 127) { write(b, 1, "sub", { note: r, ...gate(20) }); return; }
  if (!kickOn(b)) return;
  // Between the kicks. The second bar ends a tone lower, or on A when the root is B flat.
  for (const s of [3, 7, 11]) write(b, s, "sub", { note: r, vol: dbv(s === 3 ? 0 : -2), ...gate(1.9) });
  write(b, 15, "sub", { note: b % 2 ? r : r === 34 ? 33 : 31, vol: dbv(-2), ...gate(1.6) });
};
const CHORD = { bed: 1, dub: 2, dubOnBFlat: 3 };
const chords = (b: number) => {
  const cell = onBFlat(b) ? { note: 58, chord: CHORD.dubOnBFlat } : { note: 57, chord: CHORD.dub };
  if (!inRange(b, 41, 160)) return;
  const open = !kickOn(b);
  if (b % 2) write(b, 4, "dub chord", { ...cell, flags: FLAG_SONG_CHORD, vol: dbv(-2), ...gate(2.4), ...thrown(open ? 0 : -3) });
  if (b % 4 === 0 && !open && drift(b) > 0.5) write(b, 11, "dub chord", { ...cell, flags: FLAG_SONG_CHORD, vol: dbv(-6), ...gate(2), ...thrown(-6) });
};
const held = (b: number) => {
  if (b === 1) write(b, 1, "carrier", { note: 57 });
  if (b === BARS) write(b, 9, "carrier", { note: NOTE_OFF });
  if (b === 33) write(b, 1, "bed", { note: 45, chord: CHORD.bed, flags: FLAG_SONG_CHORD });
  if (b === 168) write(b, 16, "bed", { note: NOTE_OFF });
  for (const [from, to] of [[1, 24], [63, 84], [111, 132], [159, 176]]) { if (b === from) write(b, 1, "air", { note: 60 }); if (b === to) write(b, b === BARS ? 9 : 16, "air", { note: NOTE_OFF }); }
};

// ------------------------------------------------------------------ drums

const kick = (b: number) => { if (kickOn(b)) for (const s of [1, 5, 9, 13]) if (!NO_KICK.some(([x, y]) => x === b && y === s)) write(b, s, "kick", { note: 31, ...gate(3.6) }); };
/** The toms turn in 3: a hit every third 16th of the whole song, in a cycle of four notes, so the same bar comes back after three. */
const TOM_NOTES = [45, 40, 43, 40], TOM_NOTES_B_FLAT = [46, 41, 43, 41], TOM_DB = [0, -7, -3, -10];
/** The hand drum turns in 5, in a cycle of three hits. */
const HAND_NOTES = [57, 57, 55], HAND_DB = [0, -7, -3];
const turning = () => {
  for (let row = 0, i = 0; row < BARS * 16; row += 3, i++) {
    const b = Math.floor(row / 16) + 1;
    if (!inRange(b, 9, 126) && !inRange(b, 129, 172)) continue;
    // With few parts about, the softest tom of the four stays away.
    if (i % 4 === 3 && drift(b) < 0.3) continue;
    writeRow(row, "toms", { note: (onBFlat(b) ? TOM_NOTES_B_FLAT : TOM_NOTES)[i % 4], vol: dbv(TOM_DB[i % 4]), ...gate(2.6) });
  }
  for (let row = 0, i = 0; row < BARS * 16; row += 5, i++) {
    const b = Math.floor(row / 16) + 1;
    if (!inRange(b, 33, 120) && !inRange(b, 129, 160)) continue;
    writeRow(row, "hand drum", { note: HAND_NOTES[i % 3], vol: dbv(HAND_DB[i % 3]), micro: 5, ...gate(3) });
  }
};
type Hits = [step: number, dB: number, micro: number][];
const RIM: Hits[] = [[[7, -2, 4], [12, -7, 0]], [[4, -5, 4], [7, 0, 4], [15, -6, 0]]];
const SHAKE = [-9, -13, -2, -11, -8, -14, -3, -12, -9, -13, -1, -11, -7, -14, -3, -10];
const percussion = (b: number) => {
  if ((inRange(b, 17, 126) || inRange(b, 129, 164)) && b % 16 !== 0) for (const [s, v, micro] of RIM[(b - 1) % 2]) write(b, s, "rim", { note: 60, vol: dbv(v), micro, ...gate(2.6) });
  if (inRange(b, 33, 64) || inRange(b, 73, 126) || inRange(b, 129, 160)) {
    // The soft strokes of the shaker come in as DRIFT climbs.
    for (let i = 0; i < 16; i++) if (SHAKE[i] >= between(-6, -14, (drift(b) - 0.3) / 0.4)) write(b, i + 1, "shaker", { note: 60, vol: dbv(SHAKE[i]), micro: i % 2 ? 7 : 0, ...gate(0.9) });
  }
  if ((inRange(b, 49, 64) || inRange(b, 97, 112) || top(b)) && b % 8 !== 0) for (const [s, v] of b % 2 ? [[3, -3], [7, 0], [11, -4], [15, -1]] : [[3, -2], [7, -1], [11, 0], [14, -8], [15, -3]]) write(b, s, "hat", { note: 60, vol: dbv(v), micro: 3, ...gate(1.6) });
  if (top(b)) { write(b, 13, "clap", { note: 60, vol: dbv(b % 2 ? -2 : 0), micro: 5, ...gate(2.5) }); if (b % 4 === 0) write(b, 16, "clap", { note: 60, vol: dbv(-9), ...gate(2) }); }
};

// ------------------------------------------------------------------ slow changes

const TOMS_DB = curve([[9, -12], [17, -5], [33, -2], [64, -1], [65, -3], [80, -2], [81, -1], [120, 0], [121, -2], [126, -2], [129, 1.5], [152, 1.5], [161, -2], [172, -10]]);
const HAND_DB_LANE = curve([[33, -8], [41, -2], [64, -1], [65, -2], [80, -1], [81, -1], [120, 0], [129, 1], [152, 1], [160, -6]]);
const BED_DB = curve([[33, -12], [41, -4], [64, -2], [65, 1], [80, 2], [81, -3], [113, -1], [120, -1], [121, -7], [128, -7], [129, -2], [152, -1], [160, -4], [168, -14]]);
const CARRIER_DB = curve([[1, 0], [16, -2], [17, -9], [33, -14], [64, -14], [66, -4], [72, 0], [80, -4], [81, -14], [112, -14], [114, -5], [124, -1], [128, -3], [129, -13], [152, -13], [161, -6], [169, -1], [176, 1]]);
/** The carrier drifts between E and F, in Hz, and never rests on either. */
const CARRIER_HZ = curve([[1, 1295], [6, 1365], [11, 1310], [16, 1400], [28, 1330], [65, 1395], [70, 1310], [76, 1390], [81, 1335], [113, 1300], [119, 1400], [124, 1315], [128, 1390], [161, 1380], [167, 1305], [172, 1385], [176, 1340]]);
const TONE_DB = curve([[1, -8], [9, -2], [16, -4], [65, -6], [69, 0], [80, -2], [113, -5], [121, 0], [128, 1], [161, -4], [169, 0], [176, -3]]);
const AIR_DB = curve([[1, 0], [16, -2], [24, -14], [63, -14], [67, -2], [80, -3], [84, -14], [111, -14], [116, -3], [128, -2], [132, -14], [159, -14], [166, -2], [176, 0]]);
/** The echo's feedback climbs where the kick is away, and before the top. */
const ECHO = curve([[1, 0.66], [16, 0.7], [17, 0.55], [62, 0.56], [64, 0.7], [65, 0.72], [78, 0.82], [80, 0.76], [81, 0.55], [112, 0.58], [120, 0.66], [126, 0.84], [128, 0.8], [129, 0.55], [152, 0.58], [160, 0.7], [176, 0.78]]);

/** The song: every sound is a synth, so there are no samples to make. The empty kit keeps the file in the same form as the others. */
const kit = (): Kit => ({});
export const plan = () => planKit(compose(), "far-carrier", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(NAMES.length, NAMES.length);
  s.name = "Far Carrier";
  s.bpm = BPM;
  s.ticksPerRow = TICKS;
  s.seed = 128;
  s.globals = newGlobals({
    masterGain: 1.27, masterDrive: 0.05, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.6, limiterReleaseMs: 25, duckDepth: 0,
    delayDivision: 2, delayFeedback: 0.55, delayReturn: 0.75, delayToReverb: 0.4, delayCrossfeed: 0.8, delayDrive: 0.28, delayWow: 0.3, delayFlutter: 0.12, delayLp: 1700, delayHp: 240,
    reverbModel: 1, reverbDecaySeconds: 3, reverbReturn: 0.8, reverbDampingHz: 2200, reverbHp: 200, reverbPredelay: 0.02,
  });
  const ins = (n: Name, type: number, params: Record<string, number>) => { s.instruments[slot(n) - 1] = newInstrument(type, n, params); };
  ins("kick", INST_TYPE.kick, { gain: 1.25, tune: -0.3, pitchEnv: 29, pitchDecay: 0.021, click: 0.3, drive: 0.14, tone: 3000, knock: 0.2, knockHz: 720, knockDecay: 0.011, decay: 0.4, sustain: 0, release: 0.03, tailLevel: 0.25, tailDecay: 0.32 });
  ins("sub", INST_TYPE.sub, { gain: 0.9, harmonics: 0.2, harmonic2: 0.28, drive: 0.25, lp: 480, attack: 0.004, decay: 0.7, sustain: 0.75, release: 0.05, glide: 0.04 });
  // The line: one saw through a filter that is close to whistling, and closes on every note. A harder hit opens it much further.
  ins("line", INST_TYPE.stab, { gain: 1.9, oscMix: 0, unison: 2, detune: 0, spread: 0, phaseVariation: 0, driftCents: 2, driftRateHz: 0.4, filterCutoff: 170, filterRes: 0.9, filterEnv: 42, filterDecay: 0.19, velocityToFilter: 28, attack: 0.002, decay: 0.5, sustain: 0.4, release: 0.06 });
  ins("tone", INST_TYPE.stab, { gain: 1, oscMix: 0.9, pulseWidth: 0.5, unison: 2, detune: 5, spread: 0.6, phaseVariation: 1, driftCents: 9, driftRateHz: 0.11, filterCutoff: 420, filterRes: 0.7, filterEnv: 0, attack: 2.5, decay: 1, sustain: 1, release: 2.5 });
  ins("toms", INST_TYPE.kick, { gain: 0.9, pitchEnv: 8, pitchDecay: 0.05, click: 0.06, drive: 0.2, tone: 900, decay: 0.22, sustain: 0, release: 0.04 });
  ins("hand drum", INST_TYPE.membrane, { gain: 2, decay: 0.4, sustain: 0, release: 0.1, ring: 0.14, damping: 1.4, strike: 0.45, strikeTone: 2600, pitchStart: 1.5, pitchEnd: 0, pitchTime: 0.02, level2: 0.5, level3: 0.3, level4: 0.25, level5: 0.15, level6: 0.1 });
  ins("rim", INST_TYPE.rim, { gain: 2, decay: 0.07, sustain: 0, release: 0.03, tone1: 1150, tone2: 620, noise: 0.25, q: 11, body: 0.35, bodyDecay: 0.09, bodyHp: 300 });
  ins("shaker", INST_TYPE.hat, { gain: 2, attack: 0.004, decay: 0.03, sustain: 0, release: 0.02, hp: 3000, bp: 4600, bpQ: 1.1, metallic: 0 });
  ins("hat", INST_TYPE.hat, { gain: 2, attack: 0.001, decay: 0.035, sustain: 0, release: 0.02, hp: 4000, bp: 6000, bpQ: 1.4, metallic: 0.3 });
  ins("clap", INST_TYPE.hat, { gain: 1.4, attack: 0.002, decay: 0.16, sustain: 0, release: 0.05, hp: 1000, bp: 2000, bpQ: 1.6, metallic: 0 });
  ins("bed", INST_TYPE.stab, { gain: 0.6, oscMix: 0.3, pulseWidth: 0.4, unison: 5, detune: 13, spread: 1, phaseVariation: 1, driftCents: 6, driftRateHz: 0.15, noise: 0.8, noiseGain: 13, filterCutoff: 1700, filterRes: 0.1, filterEnv: 0, attack: 1.6, decay: 1, sustain: 1, release: 1.5 });
  ins("dub chord", INST_TYPE.stab, { gain: 2, oscMix: 0.35, pulseWidth: 0.4, unison: 4, detune: 14, spread: 0.7, phaseVariation: 1, driftCents: 5, driftRateHz: 0.4, noise: 0.25, noiseGain: 8, filterCutoff: 280, filterRes: 0.42, filterEnv: 28, filterDecay: 0.13, attack: 0.002, decay: 0.32, sustain: 0.05, release: 0.12 });
  ins("carrier", INST_TYPE.stab, { gain: 0.5, oscMix: 0, unison: 2, detune: 6, noise: 1, noiseGain: 14, filterCutoff: 6000, filterSlope: 1, filterEnv: 0, chordLevel1: 0, attack: 2, decay: 1, sustain: 1, release: 2 });
  ins("air", INST_TYPE.atmos, { gain: 0.5, crackle: 0.04, crackleRateHz: 3, hiss: 0, rain: 0.5, noiseModel: 1, noiseColor: -0.5, noiseHpHz: 160, noiseLpHz: 1400, noiseMotionHz: 0.12, noiseMotionOctaves: 1, width: 0.9, attack: 2, sustain: 1, release: 2.5 });
  s.chords[CHORD.bed] = { name: "A E A", intervals: [0, 7, 12] };
  s.chords[CHORD.dub] = { name: "A D E", intervals: [0, 5, 7] };
  s.chords[CHORD.dubOnBFlat] = { name: "Bb C E", intervals: [0, 2, 6] };

  const MIX: Partial<Record<Name, Record<string, number>>> = {
    "line": { hpHz: 80, resonance: 0.3, drive: 0.5, reverbSend: 0.1, delaySend: 0.1 }, "tone": { hpHz: 200, width: 0.7, widthHz: 250, widthMs: 14, reverbSend: 0.4, delaySend: 0.2 },
    "toms": { hpHz: 60, pan: -0.12, reverbSend: 0.12 }, "hand drum": { hpHz: 110, pan: 0.2, reverbSend: 0.2, delaySend: 0.08 }, "rim": { pan: -0.2, reverbSend: 0.1, delaySend: 0.06 },
    "shaker": { pan: 0.15 }, "hat": { pan: -0.1, reverbSend: 0.04 }, "clap": { hpHz: 180, reverbSend: 0.3 },
    "bed": { hpHz: 110, width: 0.8, widthHz: 160, widthMs: 16, reverbSend: 0.25, lfoTarget: 4, lfoShape: 0, lfoRate: 0.083, lfoDepth: 0.5 },
    "dub chord": { hpHz: 160, pan: 0.1, width: 0.6, widthHz: 200, widthMs: 12, reverbSend: 0.25, delaySend: 0.2 },
    "carrier": { resonance: 0.9, hpHz: 700, width: 0.8, widthHz: 500, widthMs: 19, reverbSend: 0.3, lfoTarget: 4, lfoShape: 2, lfoRate: 1.7, lfoDepth: 0.5 },
  };
  s.channels = padChannels(NAMES.map((n) => newChannel(n, { defaultInstrument: slot(n), volume: LEVEL[n], ...MIX[n] })), NAMES.length);
  // The carrier is only a narrow band. Its own filter moves inside these two walls.
  s.channels[ch("carrier")].inserts[0] = newInsert(1, { shape: 3, hz: 1150, q: 0.8, slope: 1 });
  s.channels[ch("carrier")].inserts[1] = newInsert(1, { shape: 4, hz: 1560, q: 0.8, slope: 1 });

  patterns.length = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern(`bar ${first}`, NAMES.length));
  if (patterns.length > 64) throw new Error(`far-carrier: ${patterns.length} patterns`);
  line(); tone(); turning();
  for (let b = 1; b <= BARS; b++) for (const part of [kick, bass, chords, held, percussion]) part(b);
  s.patterns = [...patterns];
  s.order = patterns.map((_, i) => i);

  const songLane = barLanes(BARS), smooth = () => true;
  const lane = (n: Name, key: "volume" | "cutoff" | "resonance" | "reverbSend" | "delaySend", value: (b: number) => number) => songLane(channelId(ch(n), CH[key]), chSpec(key), value, smooth);
  const level = (n: Name, dB: (b: number) => number) => lane(n, "volume", (b) => Math.min(1.5, LEVEL[n] * db(dB(b))));
  s.songLanes = [
    // DRIFT: the line's filter, resonance, echo, room and level. The filter also breathes by itself over 7 bars.
    lane("line", "cutoff", (b) => 1000 * 2 ** (2.2 * lineDrift(b) + 0.22 * Math.sin((2 * Math.PI * b) / 7))),
    lane("line", "resonance", (b) => between(0.25, 0.55, lineDrift(b)) + (onBFlat(b) ? 0.12 : 0)),
    lane("line", "delaySend", (b) => between(0.04, 0.26, lineDrift(b)) + (kickOn(b) ? 0 : 0.12)),
    lane("line", "reverbSend", (b) => between(0.05, 0.3, lineDrift(b))),
    level("line", (b) => between(-0.8, -2.9, lineDrift(b))),
    level("shaker", (b) => between(-5, 2, drift(b))),
    lane("dub chord", "cutoff", (b) => 1100 * 2 ** (0.9 * drift(b) + 0.3 * Math.sin((2 * Math.PI * b) / 13))),
    songLane(globalId(G.reverbDecaySeconds), gSpec("reverbDecaySeconds"), (b) => between(2.2, 4.4, drift(b)) + (kickOn(b) ? 0 : 1), smooth),
    songLane(globalId(G.delayFeedback), gSpec("delayFeedback"), ECHO, smooth),
    level("toms", TOMS_DB), level("hand drum", HAND_DB_LANE), level("bed", BED_DB), lane("bed", "cutoff", (b) => 620 * 2 ** (0.9 * Math.sin((2 * Math.PI * b) / 11) + 0.5 * drift(b))),
    level("carrier", CARRIER_DB), lane("carrier", "cutoff", CARRIER_HZ), level("tone", TONE_DB), level("air", AIR_DB),
    // The kick and the sub hold a little back until the top.
    level("kick", curve([[17, -4], [25, -1.2], [128, -1.2], [129, 0], [152, 0], [153, -1], [161, -1], [168, -5]])), level("sub", (b) => (top(b) ? 1 : inRange(b, 65, 80) ? -3 : -1)),
  ];
  return s;
}
