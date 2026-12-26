// "Iron Tide": 128 BPM, E minor, 240 bars. An original song, with no recorded audio in it.
// Iron plates, a low gong and a prepared string are struck off the beat, and what rings after each hit is the harmony.
// One curve, RING, sets how long the iron rings: 0.2 s at the start, 18 s in the break, where the hits merge into one beating chord, then dry again.
//
// Chords, 16 bars: Em9 for 7 bars, Cmaj7#11 for 5, Am6 for 4. The bass line is 3 bars long, so the two meet in the same way only every 48 bars.
// Steps are 16ths from 1. The sections are in SECTIONS. The instruments are modelled (tools/instruments): build their samples first.
// The parts:
// - Kick: a tuned sine drop. The last beat is left out before a change.
// - Bass: a tuned drum that dies by itself: a modelled skin, a 3-bar line that never falls on a downbeat, notes that lean to the chord.
// - Pipe: a knock on every bass note: an iron pipe two octaves and a fifth above the bass.
// - Plates: ringing lines off the beat. They are tuned to the chords, with untuned tones that beat on top. Each strike brings out other
//   notes, and RING moves them. In the break a felt mallet strikes the open plate softly, on both plate channels by turns, so that the strikes melt together.
// - String: a piano string with a bolt in it.
// - Gong, bowed iron: the plates' own notes, slow. Pad: slow tones that drift one by one, blurred by a wide unison and noise.
// - Loop: a quiet worn loop of 4 bars, with dull knocks and scrap iron.
// - Chain: a figure of three beats with rests, which runs on against the bar, and another figure in every fourth bar. Hat and iron sheet mark time.
// - Swell: a noise that breathes into the kick, and a scrape on iron before each change.
// - Low bow: a bowed double bass in the break. Glints: single high strikes thrown into the echo. Air: quiet noise.
import { CH, INST_TYPE } from "../web/src/contract.gen.ts";
import { channelId } from "../web/src/model/params.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Cell, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { audio, Biquad, cents, filter, finish, gainOf, midiHz, ring, Rng, room, SR, warm, wow, type Audio } from "../tools/instruments/dsp.ts";
import { planKit, type Hit, type Kit } from "../tools/instruments/kit.ts";
import { bowed, hat, shaker, woodKnock } from "../tools/instruments/models.ts";
import { HASHES } from "./samples/iron-tide.ts";
import { barLanes, chSpec, db, dbv, fx, inRange, put } from "../web/src/model/songKit.ts";

const BARS = 240, TICKS = 12, NOTE_OFF = 254;
const CHANNEL_COUNT = 18, INSTRUMENT_SLOTS = 48;
const [KICK, BASS, PIPE, PLATE_A, PLATE_B, GONG, STRING, BOWED_IRON, LOW_BOW, PAD_LOW, PAD_HIGH, LOOP, CHAIN, HAT, SHEET, AIR, SWELL, GLINT] = Array.from({ length: CHANNEL_COUNT }, (_, i) => i);
const [I_KICK, I_BASS, I_PIPE, I_PLATE_A, I_PLATE_B, I_GONG, I_STRING, I_BOWED_IRON, I_LOW_BOW, I_PAD_LOW, I_PAD_HIGH, I_DULL, I_SCRAP, I_CHAIN, I_HAT, I_SHEET, I_AIR, I_BREATH, I_SCRAPE, I_GLINT, I_OPEN_PLATE] = Array.from({ length: 21 }, (_, i) => i + 1);

type Curve = [bar: number, value: number][];
/** A value per bar, straight between the points. */
const curve = (points: Curve) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};

// ------------------------------------------------------------------ the main idea: how long the iron rings

/** Seconds until a strike has fallen by 43 dB. Change this one curve to move the tide. */
const RING: Curve = [[1, 0.2], [16, 0.3], [33, 0.45], [49, 0.75], [65, 1.3], [81, 2.1], [97, 3.4], [113, 6], [121, 9], [129, 18], [142, 18], [148, 9], [152, 5], [160, 3], [176, 1.7], [192, 0.9], [208, 0.5], [224, 0.3], [240, 0.25]];
const ringAt = curve(RING);
/** The same as 0 (dry) to 1 (merged): it also opens the plates' filter and room. */
const tide = (b: number) => Math.min(1, Math.log2(ringAt(b) / 0.2) / Math.log2(50));
/** The decay that the iron instruments have without a command. The E command scales it for each hit. */
const IRON_DECAY = 1.4;
const rings = (seconds: number) => ({ fx1c: fx("E"), fx1p: Math.max(1, Math.min(255, Math.round(128 + 32 * Math.log2(seconds / IRON_DECAY)))) });
const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });

// ------------------------------------------------------------------ the song plan

interface Section { name: string; from: number; to: number; parts: string }
const SECTIONS: Section[] = [
  { name: "dry iron", from: 1, to: 8, parts: "plate" },
  { name: "loop", from: 9, to: 16, parts: "plate, loop" },
  { name: "kick in", from: 17, to: 24, parts: "plate, loop, kick, pipe, pad" },
  { name: "string", from: 25, to: 32, parts: "plate, loop, kick, pipe, pad, string" },
  { name: "bass in", from: 33, to: 48, parts: "plate, loop, kick, pipe, pad, string, bass" },
  { name: "plate B", from: 49, to: 64, parts: "plate, answer, loop, kick, pipe, pad, string, bass, chain" },
  { name: "hats", from: 65, to: 72, parts: "plate, answer, loop, kick, pipe, pad, string, bass, chain, hat" },
  { name: "string out", from: 73, to: 80, parts: "plate, answer, loop, kick, pipe, pad, bass, chain, hat" },
  { name: "bowed iron", from: 81, to: 96, parts: "plate, answer, loop, kick, pipe, pad, bass, chain, hat, sheet, bowed, gong" },
  { name: "full 1", from: 97, to: 112, parts: "plate, answer, loop, kick, pipe, pad, bass, chain, hat, sheet, bowed, gong" },
  { name: "merge", from: 113, to: 120, parts: "plate, answer, kick, pipe, pad, bass, chain, hat, bowed, gong" },
  { name: "hats out", from: 121, to: 128, parts: "plate, answer, kick, pad, bass, bowed, gong" },
  { name: "break", from: 129, to: 144, parts: "merged plate, pad, bowed, gong" },
  { name: "drying", from: 145, to: 152, parts: "slow plate, answer, pad, bowed, loop" },
  { name: "ebb", from: 153, to: 160, parts: "turned plate, answer, loop, kick, pipe, pad, bass, chain, bowed" },
  { name: "string back", from: 161, to: 168, parts: "turned plate, answer, loop, kick, pipe, pad, bass, chain, bowed, string, hat" },
  { name: "full 2", from: 169, to: 184, parts: "turned plate, answer, loop, kick, pipe, pad, bass, chain, hat, sheet, bowed, string" },
  { name: "bow out", from: 185, to: 192, parts: "turned plate, answer, loop, kick, pipe, pad, bass, chain, hat, string" },
  { name: "answer out", from: 193, to: 200, parts: "turned plate, loop, kick, pipe, pad, bass, chain, hat, string" },
  { name: "thin", from: 201, to: 208, parts: "turned plate, loop, kick, pipe, pad, thin bass, hat, string" },
  { name: "thinner", from: 209, to: 216, parts: "turned plate, loop, kick, pipe, thin bass, string" },
  { name: "bare", from: 217, to: 228, parts: "turned plate, loop, kick, pipe" },
  { name: "end", from: 229, to: 236, parts: "plate, loop" },
  { name: "last ring", from: 237, to: 240, parts: "" },
];
const sectionAt = (b: number) => SECTIONS.find((x) => inRange(b, x.from, x.to));
const has = (b: number, part: string) => sectionAt(b)?.parts.split(", ").includes(part) ?? false;

const EM9 = 0, CMAJ = 1, AM6 = 2;
/** The bar in the 16-bar chord cycle, from 1, and its chord. */
const cyc = (b: number) => ((b - 1) % 16) + 1;
const chordAt = (b: number) => (cyc(b) <= 7 ? EM9 : cyc(b) <= 12 ? CMAJ : AM6);
/** Song chord numbers: the notes of each part for Em9, Cmaj7#11 and Am6. Nothing under C3 but the bass. */
const VOICES = {
  plateA: [[52, 55, 59, 62, 66], [48, 55, 59, 64, 66], [52, 57, 60, 66]],
  plateB: [[62, 66, 71], [64, 71, 74], [64, 69, 72]],
  bowed: [[59, 66, 71, 74], [59, 64, 71, 78], [60, 66, 69, 76]],
  padLow: [[52, 59], [48, 55], [52, 57]],
};
/** The pad has one high note over each chord. */
const PAD_TOP = [74, 71, 76];
type Voice = keyof typeof VOICES;
const chordNumber = (voice: Voice, chord: number) => Object.keys(VOICES).indexOf(voice) * 3 + chord + 1;
const play = (voice: Voice, chord: number) => ({ note: VOICES[voice][chord][0], chord: chordNumber(voice, chord), flags: FLAG_SONG_CHORD });

const patterns: Pattern[] = [];
/** Write a cell at a bar and step of the song. A step over 16 runs into the next bar. */
const write = (b: number, step: number, ch: number, cell: Partial<Cell>) => {
  const row = (b - 1) * 16 + step - 1;
  if (row >= 0 && row < BARS * 16) put(patterns[Math.floor(row / 64)], row % 64, ch, cell);
};

// ------------------------------------------------------------------ drums

/** The last beat is left out before a change. */
const NO_LAST_BEAT = [32, 64, 96, 112, 168, 184, 200];
const kick = (b: number) => {
  if (has(b, "kick")) for (const s of [1, 5, 9, 13]) if (s < 13 || !NO_LAST_BEAT.includes(b)) write(b, s, KICK, { note: 31, inst: I_KICK, vol: s === 9 ? dbv(-0.7) : 64, ...gate(3.7) });
};
/** The worn loop, four bars: [step, dB]. The number of hits is odd, so that the two takes change places each time round. */
const DULL = [[[2, -2], [5, -7], [11, 0], [13, -8]], [[2, -3], [7, 0], [8, -9], [15, -4]], [[2, -2], [5, -7], [11, 0], [13, -8]], [[7, 0], [8, -9], [15, -4]]];
const SCRAP = [[[4, -3], [12, -8], [16, 0]], [[5, -9], [11, -1], [14, -6]], [[4, -3], [16, 0]], [[2, -8], [7, -5], [12, 0]]];
const loop = (b: number) => {
  if (!has(b, "loop")) return;
  for (const [s, v] of DULL[(b - 1) % 4]) write(b, s, LOOP, { note: 60, inst: I_DULL, vol: dbv(v) });
  for (const [s, v] of SCRAP[(b - 1) % 4]) write(b, s, LOOP, { note: 60, inst: I_SCRAP, vol: dbv(v) });
};
/** A chain shaken on 16ths with rests (null), in dB. Three bars of four take a figure of three beats that runs on against the bar, so that its accents wander. The fourth has its own. */
const CHAIN_DB = [-7, -3, -10, 0, -8, null, -2, -9, -5, null, -4, -7];
const CHAIN_FOURTH_BAR = [-6, -2, null, -4, -9, 0, -7, null, null, -3, -10, -1, null, -8, -5, -11];
const chain = (b: number) => {
  if (has(b, "chain")) for (let s = 1; s <= 16; s++) {
    const v = b % 4 ? CHAIN_DB[(b * 16 + s) % 12] : CHAIN_FOURTH_BAR[s - 1];
    if (v !== null) write(b, s, CHAIN, { note: 60, inst: I_CHAIN, vol: dbv(v), ...gate(0.7), micro: s % 2 ? 0 : 5 });
  }
};
const HATS = [[[3, 0], [7, -5], [15, -2]], [[3, -3], [8, -9], [11, 0], [15, -6]]];
const hats = (b: number) => { if (has(b, "hat")) for (const [s, v] of HATS[(b - 1) % 2]) write(b, s, HAT, { note: 60, inst: I_HAT, vol: dbv(v) }); };
const sheet = (b: number) => { if (has(b, "sheet")) for (const [s, v] of b % 2 ? [[13, 0]] : [[5, -2], [14, -5]]) write(b, s, SHEET, { note: 60, inst: I_SHEET, vol: dbv(v) }); };

// ------------------------------------------------------------------ bass drum line, and the pipe on each note

const E1 = 28, G1 = 31, D1 = 26, B0 = 23, C1 = 24, A1 = 33;
/** Three bars: [bar, step, note, length in steps, dB]. The hand stops the skin after the length. */
const BASS_LINE = [[0, 3, E1, 5, 0], [0, 8, E1, 3, -8], [0, 12, G1, 5, -2], [1, 4, D1, 6, 0], [1, 11, E1, 5.6, -1], [2, 2, G1, 4, -4], [2, 7, B0, 6, 0], [2, 14, D1, 2.7, -3]];
/** Under two of the chords, some notes lean to a chord tone. */
const LEAN: Record<number, number>[] = [{}, { [B0]: C1 }, { [B0]: C1, [G1]: A1 }];
/** The pipe: a fifth and two octaves over the bass, but B stays B. Over Am6 its B gives way to C. */
const PIPE_OF: Record<number, number> = { [E1]: 59, [G1]: 62, [D1]: 57, [B0]: 59, [C1]: 55, [A1]: 64 };
const bass = (b: number) => {
  const bar = (b - 1) % 3, turn = Math.floor((b - 1) / 3), thin = has(b, "thin bass");
  for (const [at, s, written, len, v] of BASS_LINE) {
    if (at !== bar || (v === -8 && turn % 2 === 0)) continue; // the soft note comes every second time
    const note = LEAN[chordAt(b)][written] ?? written, on = has(b, "bass") || (thin && bar !== 1);
    if (on) write(b, s, BASS, { note, inst: I_BASS, vol: dbv(v), ...gate(len) });
    if (has(b, "pipe") && !(thin && bar === 1)) write(b, s, PIPE, { note: note === E1 && chordAt(b) === AM6 ? 60 : PIPE_OF[note], inst: I_PIPE, vol: dbv(v - (turn % 4 === 3 ? 3 : 0)), ...rings(0.16 + 0.22 * tide(b) + (at === 2 && s === 7 ? 0.12 : 0)) });
  }
};

// ------------------------------------------------------------------ struck iron

/** Two 4-bar phrases by turns, all off the beat: [bar, step, dB, times RING]. A few strikes ring longer: the hand comes late to the plate. */
const PHRASES = [
  [[0, 3, 0, 1], [0, 14, -7, 0.7], [1, 8, -2, 1], [2, 4, -5, 0.8], [2, 11, 0, 2.4], [3, 7, -3, 1], [3, 16, -9, 0.7]],
  [[0, 6, -1, 1], [1, 3, -6, 0.8], [1, 15, 0, 1.2], [2, 10, -4, 0.9], [3, 2, -8, 0.7], [3, 12, 0, 1.8]],
];
/** The strikes of the break, 8 bars: [16th from 0, dB]. Soft, on an open plate, on the two plate channels by turns, so that each rings on through the next two or three. */
const MERGED = [[2, -3], [11, -8], [22, -5], [31, -9], [41, -4], [53, -7], [62, -5], [71, -9], [83, -4], [93, -7], [102, -5], [113, -8], [123, -6]];
/** The strikes after it, over 8 bars. */
const SLOW_PHRASE = [[0, 3, 0, 1], [1, 12, -5, 1], [3, 7, -2, 1], [4, 15, -6, 1], [6, 4, -1, 1], [7, 10, -4, 1]];
/** The answer from the smaller plate, over 5 bars. */
const ANSWER = [[0, 10, 0, 1], [1, 15, -5, 0.8], [2, 7, -2, 1.3], [3, 14, 0, 1], [4, 4, -6, 0.7]];
/** After the break the phrase runs backwards inside each bar. Off-beats stay off the beat. */
const mirrored = (step: number) => 18 - step;
const LAST_STRIKE = 236;
const strike = (b: number, s: number, ch: number, voice: Voice, inst: number, v: number, longer: number) =>
  write(b, s, ch, { ...play(voice, chordAt(b)), inst, vol: dbv(v), ...rings(ringAt(b) * longer) });
const plates = (b: number) => {
  if (b === LAST_STRIKE) { strike(b, 3, PLATE_A, "plateA", I_PLATE_A, 0, 12 / ringAt(b)); return; }
  const turned = has(b, "turned plate");
  if (has(b, "merged plate")) MERGED.forEach(([at, v], i) => { if (Math.floor(at / 16) === (b - 1) % 8) strike(b, (at % 16) + 1, i % 2 ? PLATE_B : PLATE_A, "plateA", I_OPEN_PLATE, v, 1); });
  if (has(b, "slow plate")) for (const [at, s, v, x] of SLOW_PHRASE) { if (at === (b - 1) % 8) strike(b, s, PLATE_A, "plateA", I_PLATE_A, v, x); }
  if (has(b, "plate") || turned) for (const [at, s, v, x] of PHRASES[Math.floor((b - 1) / 4) % 2]) if (at === (b - 1) % 4) strike(b, turned ? mirrored(s) : s, PLATE_A, "plateA", I_PLATE_A, v, x);
  if (has(b, "answer")) for (const [at, s, v, x] of ANSWER) if (at === (b - 1) % 5) strike(b, s, PLATE_B, "plateB", I_PLATE_B, v, x);
};
/** The gong: twice in 16 bars, always the E that all three chords share. */
const gong = (b: number) => { if (has(b, "gong")) { if (cyc(b) === 2) write(b, 7, GONG, { note: 52, inst: I_GONG, vol: 64 }); if (cyc(b) === 11) write(b, 11, GONG, { note: 52, inst: I_GONG, vol: dbv(-4) }); } };

/** The prepared string goes with the bass: three bars, [bar, step, which note of the chord, dB]. */
const STRING_LINE = [[0, 7, 1, 0], [0, 10, 0, -6], [1, 16, 2, -2], [2, 6, 0, -4], [2, 12, 1, -1]];
const STRING_NOTES = [[47, 52, 55], [48, 52, 59], [48, 52, 57]];
let lastString = 0;
const string = (b: number) => {
  if (!has(b, "string")) return;
  const turn = Math.floor((b - 1) / 3);
  STRING_LINE.forEach(([at, s, which, v], i) => {
    if (at !== (b - 1) % 3 || i === (turn * 2) % 7) return; // another note is left out each time
    const notes = STRING_NOTES[chordAt(b)], next = notes[(which + turn) % 3], note = next === lastString ? notes[(which + turn + 1) % 3] : next; // never the same note twice in a row
    lastString = note;
    write(b, s, STRING, { note, inst: I_STRING, vol: dbv(v), ...rings(Math.min(1.6, 0.5 + ringAt(b) * 0.8)) });
  });
};
/** Single high strikes, thrown into the echo: [bar, step, note]. */
const GLINTS = [[99, 11, 83], [107, 6, 78], [110, 15, 81], [118, 4, 76], [131, 14, 83], [139, 7, 78], [163, 15, 83], [172, 11, 78], [178, 6, 83], [195, 7, 78]];
const glints = (b: number) => { for (const [at, s, note] of GLINTS) if (at === b) write(b, s, GLINT, { note, inst: I_GLINT, vol: 64 }); };

// ------------------------------------------------------------------ what is held

/** The bow on the plate, over the 16 bars: [bar of the cycle, step]. The chord is always drawn a little after it has been struck. */
const BOW_STROKES = [[1, 6], [4, 11], [8, 7], [10, 12], [13, 6]];
const bowedIron = (b: number) => {
  if (!has(b, "bowed")) { if (has(b - 1, "bowed")) write(b, 1, BOWED_IRON, { note: NOTE_OFF }); return; }
  for (const [at, s] of BOW_STROKES) if (at === cyc(b)) write(b, s, BOWED_IRON, { ...play("bowed", chordAt(b)), inst: I_BOWED_IRON, vol: at === 4 || at === 10 ? dbv(-2) : 64 });
};
const pad = (b: number) => {
  const off = (ch: number, step: number) => write(b, step, ch, { note: NOTE_OFF });
  if (!has(b, "pad")) { if (has(b - 1, "pad")) { off(PAD_LOW, 1); off(PAD_HIGH, 9); } return; }
  // Outside the break each chord lets go a beat before the next.
  if ([7, 12, 16].includes(cyc(b)) && !has(b, "merged plate")) { off(PAD_LOW, 13); if (has(b + 1, "pad")) write(b + 1, 5, PAD_HIGH, { note: NOTE_OFF }); }
  if ([1, 8, 13].includes(cyc(b)) || !has(b - 1, "pad")) { // the high notes change half a bar after the low ones
    write(b, 1, PAD_LOW, { ...play("padLow", chordAt(b)), inst: I_PAD_LOW, vol: 64 });
    write(b, 9, PAD_HIGH, { note: PAD_TOP[chordAt(b)], inst: I_PAD_HIGH, vol: 64 });
  }
};
/** The bowed double bass: [bar, step, note, bar and step where it ends]. */
const E2 = 40, D2 = 38, C2 = 36, B1 = 35;
const LOW_BOWS = [
  [121, 11, E2, 123, 7], [125, 7, A1, 127, 11],
  [130, 7, E2, 132, 11], [133, 3, B1, 135, 9], [136, 7, C2, 139, 1], [139, 9, D2, 140, 13], [141, 11, A1, 144, 3], [145, 1, B1, 146, 3], [146, 7, E1, 149, 3], [150, 3, G1, 151, 15],
  [170, 3, E2, 172, 5], [173, 7, A1, 176, 3], [177, 11, B1, 179, 13], [181, 11, E2, 183, 13],
];
const lowBow = (b: number) => {
  for (const [from, s, note, to, end] of LOW_BOWS) {
    if (from === b) write(b, s, LOW_BOW, { note, inst: I_LOW_BOW, vol: 64 });
    if (to === b) write(b, end, LOW_BOW, { note: NOTE_OFF });
  }
};

// ------------------------------------------------------------------ noise

/** A scrape over two bars into each of these bars, and a short breath into the kick every fourth bar. */
const SCRAPES_INTO = [17, 33, 65, 97, 129, 153, 169, 201];
const noises = (b: number) => {
  if (cyc(b) === 1) write(b, 1, AIR, { note: 60, inst: I_AIR, vol: 64 });
  if (b === BARS) write(b, 1, AIR, { note: NOTE_OFF });
  if (SCRAPES_INTO.includes(b + 2)) write(b, 1, SWELL, { note: 60, inst: I_SCRAPE, vol: 64 });
  else if (has(b, "kick") && b % 4 === 0 && !SCRAPES_INTO.includes(b + 1) && has(b + 1, "kick")) write(b, 14, SWELL, { note: 60, inst: I_BREATH, vol: b % 8 ? dbv(-4) : 64 });
};

// ------------------------------------------------------------------ levels

const VOL: Record<number, number> = {
  [KICK]: 0.8, [BASS]: 0.8, [PIPE]: 0.5, [PLATE_A]: 0.8, [PLATE_B]: 0.6, [GONG]: 0.6, [STRING]: 0.6, [BOWED_IRON]: 0.6, [LOW_BOW]: 0.7, [PAD_LOW]: 0.5, [PAD_HIGH]: 0.45,
  [LOOP]: 0.5, [CHAIN]: 0.35, [HAT]: 0.35, [SHEET]: 0.5, [AIR]: 0.4, [SWELL]: 0.45, [GLINT]: 0.4,
};
/** Levels in dB over the song. */
const LEVELS: [number, Curve][] = [
  [PAD_LOW, [[17, -14], [33, -8], [65, -4], [97, 0], [152, 0], [160, -4], [200, -8], [208, -14]]],
  [PAD_HIGH, [[17, -18], [33, -12], [65, -6], [97, 0], [152, 0], [160, -4], [200, -10], [208, -16]]],
  [BOWED_IRON, [[81, -16], [97, -6], [113, 0], [144, 0], [152, -4], [153, -7], [184, -12]]],
  [LOOP, [[1, -10], [9, -10], [17, -3], [33, 0], [128, 0], [145, -14], [152, -5], [153, 0], [216, 0], [228, -2], [236, -12]]],
  [CHAIN, [[49, -12], [57, -4], [65, 0], [113, -2], [120, -10], [153, -8], [161, 0], [192, -2], [200, -12]]],
  [AIR, [[1, -5], [17, -8], [33, -10], [113, -10], [129, -7], [152, -7], [153, -10], [216, -10], [229, -7], [236, -7], [240, -20]]],
  [PIPE, [[17, 0], [33, -2], [97, -4], [153, -3], [201, 0]]],
  [LOW_BOW, [[121, -3], [129, 0], [152, 0], [169, -5], [184, -5]]],
  // The strikes step back as their ringing fills the space.
  [PLATE_A, [[1, 0], [49, 0], [97, -2], [125, -2], [153, -2], [200, 0]]],
  [PLATE_B, [[49, -6], [57, 0], [97, -1], [125, -2], [153, -2], [192, -6]]],
];

/** The two pads swell and sink in turns of 6 and 7 bars, so they drift apart, in dB. */
const breathing = (ch: number, b: number) => (ch === PAD_LOW ? 4 * Math.sin((2 * Math.PI * b) / 6) : ch === PAD_HIGH ? 4.5 * Math.sin((2 * Math.PI * b) / 7) : 0);

// ------------------------------------------------------------------ iron, modelled

/** Tuned iron. Every tone is a close pair that beats, and dies slowly. Over it lie pairs in no key that beat faster, each with its own decay, and a dense clang, most of which dies at once:
 *  so a stopped plate knocks, and an open one sings the chord with metal in it. */
function iron(notes: number[], vel: number, seconds: number, seed: number, o: { lead?: number; hard?: number; clang?: number; body?: number; length?: number; /** Seconds for the tones to rise: a soft mallet. */ soft?: number } = {}): Audio {
  const { lead = 0, hard = 0.4, clang = 1, body = 1, length = 1, soft = 0 } = o, out = audio(seconds), g = new Rng(seed), fixed = new Rng(notes[0] * 7 + notes.length), top = 700 + 2200 * hard * (0.5 + vel);
  const tilt = (f: number) => (1 + (f / top) ** 2) ** -0.9;
  notes.forEach((n, i) => {
    const f = midiHz(n), pan = fixed.range(0.25, 0.75), beat = fixed.range(0.35, 1.3), t = 8 * length * (300 / f) ** 0.45 * fixed.range(0.75, 1.3);
    const a = 0.24 * gainOf(i === lead % notes.length ? 0 : -g.range(3, 11)) * tilt(f); // each strike lands elsewhere and wakes other tones
    ring(out, 0, f, g.next(), a * 2 * pan, a * 2 * (1 - pan), 6.91 / t, 0, 1, 0.0025 + soft);
    ring(out, 0, f + beat, g.next() * 6.28, a * 1.4 * (1 - pan), a * 1.4 * pan, 6.91 / (t * 1.15), 0, 1, 0.12 + 0.25 * fixed.next()); // the second one wakes late
    for (const [r, x, s] of [[2.005, 0.16, 0.5], [2.757, 0.34, 0.5], [3.41, 0.26, 0.42], [4.27, 0.24, 0.34], [5.404, 0.26, 0.26], [8.93, 0.09, 0.09]]) {
      const h = f * r * cents(fixed.gauss() * 28), p = g.range(0.2, 0.8), b = 0.24 * x * tilt(h) * 1.6 * g.range(0.5, 1.3), slow = 6.91 / (t * s * fixed.range(0.6, 1.4));
      ring(out, 0, h, g.next() * 6.28, b * 2 * p, b * 2 * (1 - p), slow, 0, 1, 0.0008 + soft * 0.6);
      ring(out, 0, h + fixed.range(0.8, 4), g.next() * 6.28, b * 1.3 * (1 - p), b * 1.3 * p, slow * 0.9, 0, 1, 0.02 + soft); // it beats too, faster than the notes
    }
  });
  // The clang of the whole plate, thick from 180 Hz up.
  for (let i = 0; i < 130; i++) {
    const f = 180 * 2 ** (4.4 * ((i + g.next()) / 130)), p = g.next(), a = 0.05 * clang * tilt(f) * Math.abs(g.gauss());
    ring(out, 0, f, g.next() * 6.28, a * (0.4 + p), a * (1.4 - p), 6.91 / (g.range(0.12, 0.5) * (i % 5 ? 1 : 7 * length) * (400 / f) ** 0.35), 0, 1, 0.0006 + soft * 0.5); // every fifth one rings on
  }
  // What it lies on: a dull thump, and a loose bolt that rattles while the plate moves most.
  for (const [f, a, t] of [[132, 0.3, 0.14], [197, 0.22, 0.1], [288, 0.14, 0.07]]) ring(out, 0, f * cents(g.gauss() * 25), g.next(), a * body, a * body, 6.91 / t, 0, 1, 0.0012);
  const lp = new Biquad("lp", 900 + 1500 * hard), bolt = [new Biquad("bp", 1150, 1.2), new Biquad("bp", 1400, 1.2)], w = (2 * Math.PI * midiHz(notes[0])) / SR;
  for (let i = 0; i < Math.min(out.l.length, 0.6 * SR); i++) {
    const t = i / SR, thump = lp.run(g.gauss()) * 0.55 * body * Math.exp(-t / 0.007), buzz = Math.max(0, Math.sin(w * i)) ** 6 * 0.2 * clang * (1 - Math.exp(-t / 0.01)) * Math.exp(-t / 0.11), n = g.gauss();
    out.l[i] += thump + bolt[0].run(n) * buzz; out.r[i] += thump + bolt[1].run(n) * buzz;
  }
  return out;
}
/** A big flat gong: the low tones come first, and the shimmer climbs out of them during the first second. */
function lowGong(note: number, seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed), f0 = midiHz(note);
  for (const [r, a, t, up] of [[0.75, 0.5, 10, 0.02], [1, 1, 11, 0.01], [1.006, 0.6, 11, 0.4], [1.5, 0.45, 8, 0.15], [1.51, 0.3, 8, 0.6], [2.24, 0.25, 6, 0.5], [2.99, 0.16, 5, 0.7]]) { const p = g.range(0.3, 0.7); ring(out, 0, f0 * r, g.next() * 6, 0.3 * a * 2 * p, 0.3 * a * 2 * (1 - p), 6.91 / t, 0, 1, up); }
  for (let i = 0; i < 160; i++) { const f = 300 * 2 ** (3.1 * g.next()), p = g.next(), a = 0.022 * Math.abs(g.gauss()) * (1 + (f / 900) ** 2) ** -0.8; ring(out, 0, f, g.next() * 6.28, a * (0.3 + p), a * (1.3 - p), 6.91 / (g.range(1.5, 4) * (600 / f) ** 0.5), 0, 1, 0.15 + 0.5 * (f / 2500) * g.range(0.5, 1.5)); }
  const lp = new Biquad("lp", 420); for (let i = 0; i < 0.08 * SR; i++) { const x = lp.run(g.gauss()) * 1.1 * Math.exp(-i / (0.012 * SR)); out.l[i] += x; out.r[i] += x; }
  return out;
}
/** A piano string with an iron bolt between the wires: the bolt pulls its overtones out of tune, stops some of them, and buzzes on the string. */
function preparedString(note: number, vel: number, seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed), f0 = midiHz(note), top = 500 + 1500 * vel;
  for (let k = 1; k < 16; k++) {
    const pull = Math.sin(Math.PI * k * 0.29) ** 2, f = f0 * k * Math.sqrt(1 + 3e-4 * k * k) * cents(-55 * pull + 9 * g.gauss()), a = (0.32 * (0.25 + 0.75 * Math.abs(Math.sin(Math.PI * k * 0.13))) * (1 + (f / top) ** 2) ** -0.8) / k ** 0.35, t = (3.4 * (1 - 0.75 * pull)) / (1 + 0.16 * k), p = g.range(0.3, 0.7);
    ring(out, 0, f, g.next(), a * 2 * p, a * 2 * (1 - p), 6.91 / t, 0, 1, 0.0015); ring(out, 0, f * cents(5 + 4 * g.next()), g.next() * 6, a * 0.7, a * 0.7, 6.91 / (t * 1.3), 0, 1, 0.03);
  }
  const bolt = new Biquad("bp", 780, 0.9), wood = new Biquad("lp", 520);
  for (let i = 0; i < Math.min(out.l.length, 0.9 * SR); i++) {
    const t = i / SR, x = bolt.run(g.gauss()) * 0.5 * Math.max(0, Math.sin((2 * Math.PI * f0 * i) / SR)) ** 4 * Math.exp(-t / 0.16) * (1 - Math.exp(-t / 0.004)) + wood.run(g.gauss()) * 0.9 * Math.exp(-t / 0.01);
    out.l[i] += x; out.r[i] += x;
  }
  return out;
}
/** The plate with a bow on its edge: each tone and its beating twin swell and flicker on their own, under the grain of the bow. */
function bowedPlate(notes: number[], seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed), fixed = new Rng(notes[0] * 7 + notes.length);
  const grain = [0, 1].map(() => notes.map((n) => new Biquad("bp", midiHz(n) * 2, 3))), noise = [0, 0];
  for (const n of notes) for (const [r, level] of [[1, 1], [2.005, 0.2], [3.02, 0.07]]) {
    const f = midiHz(n) * r, beat = fixed.range(0.35, 1.3), pan = fixed.range(0.1, 0.9), up = g.range(0.5, 1.7), slow = g.range(0.12, 0.35), p0 = g.next() * 6.28, turn = g.next() * 6.28;
    let a = 0, push = 0, x = p0, y = g.next() * 6.28;
    for (let i = 0; i < out.l.length; i++) {
      if (i % 64 === 0) { const t = i / SR; push += (g.gauss() * 4 - push) * 0.01; a = 0.11 * level * (1 - Math.exp(-((t / up) ** 1.6))) * Math.min(1, (seconds - t) / 1.6) * Math.max(0.15, 1 + 0.35 * push + 0.45 * Math.sin(2 * Math.PI * slow * t + turn)) * (1 + (f / 800) ** 2) ** -0.5; }
      x += (2 * Math.PI * f) / SR; y += (2 * Math.PI * (f + beat)) / SR; const s = Math.sin(x) * a, q = Math.sin(y) * a * 0.75;
      out.l[i] += s * pan + q * (1 - pan); out.r[i] += s * (1 - pan) + q * pan;
    }
  }
  let press = 0;
  for (let i = 0; i < out.l.length; i++) {
    const t = i / SR; if (i % 64 === 0) press += (g.gauss() * 4 - press) * 0.02;
    const e = 0.05 * (1 - Math.exp(-t / 0.5)) * Math.min(1, (seconds - t) / 1.2) * Math.max(0.1, 1 + 0.5 * press);
    for (const c of [0, 1]) { const n = g.gauss(); noise[c] = 0; for (const f of grain[c]) noise[c] += f.run(n); }
    out.l[i] += noise[0] * e; out.r[i] += noise[1] * e;
  }
  return out;
}
/** A deep drum with a tight skin and a felt beater: a tone that drops into its note, the skin's own overtones, and a soft thud. */
function tunedDrum(note: number, vel: number, seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed), f0 = midiHz(note); let phase = 0;
  for (let i = 0; i < out.l.length; i++) {
    const t = i / SR, f = f0 * (1 + 1.1 * vel * Math.exp(-t / 0.014) + 0.05 * Math.exp(-t / 0.12)); phase += (2 * Math.PI * f) / SR;
    const x = (Math.sin(phase) + 0.34 * Math.exp(-t / 0.22) * Math.sin(2 * phase + 0.4) + 0.12 * Math.exp(-t / 0.12) * Math.sin(3 * phase)) * Math.exp(-t / 0.24) * (1 - Math.exp(-t / 0.002)); out.l[i] = out.r[i] = x;
  }
  for (const [r, a, t] of [[2.44, 0.16, 0.3], [3.5, 0.13, 0.22], [4.9, 0.1, 0.16], [6.4, 0.07, 0.1], [8.3, 0.05, 0.07]]) ring(out, 0, f0 * r * cents(g.gauss() * 15), g.next() * 6, a, a, 6.91 / t, 0, 1, 0.0012);
  const lp = new Biquad("lp", 650); for (let i = 0; i < 0.06 * SR; i++) { const x = lp.run(g.gauss()) * 0.9 * Math.exp(-i / (0.006 * SR)); out.l[i] += x; out.r[i] += x; }
  return warm(out, 0.35);
}
/** A cluster of short tones with crumpling noise: `lo` to `hi` Hz, `t` seconds. */
function scrapIron(lo: number, hi: number, t: number, seconds: number, seed: number, crumple = 1): Audio {
  const out = audio(seconds), g = new Rng(seed);
  for (let i = 0; i < 70; i++) { const f = lo * (hi / lo) ** g.next(), p = g.next(), a = 0.09 * Math.abs(g.gauss()) * (lo / f) ** 0.4; ring(out, g.next() * 0.006 * SR, f, g.next() * 6.28, a * (0.4 + p), a * (1.4 - p), 6.91 / (t * g.range(0.5, 1.6)), 0, 1, 0.0008); }
  const bp = [0, 1].map(() => new Biquad("bp", Math.sqrt(lo * hi), 0.7)); let e = 0;
  for (let i = 0; i < out.l.length; i++) { const s = i / SR; if (g.next() < 0.004) e = g.next(); e *= 0.996; const a = crumple * 0.5 * Math.exp(-s / (t * 0.3)) * (0.45 + e) * Math.min(1, s / 0.0015); out.l[i] += bp[0].run(g.gauss()) * a; out.r[i] += bp[1].run(g.gauss()) * a; }
  return out;
}
/** Iron dragged over iron, faster and faster: noise in small jerks through two resonances that climb. It stops dead at its end. */
function scrape(seconds: number, seed: number): Audio {
  const out = audio(seconds), g = new Rng(seed), bands = [0, 1].map((c) => [new Biquad("bp", 300, 5), new Biquad("bp", 700, 6 + c), new Biquad("bp", 500, 0.7)]); let jerk = 0, wait = 0;
  for (let i = 0; i < out.l.length; i++) {
    const u = i / out.l.length;
    if (i % 64 === 0) bands.forEach((b, c) => { b[0].set("bp", 260 * 2 ** (1.5 * u * u) * (1 + 0.02 * c), 5); b[1].set("bp", 620 * 2 ** (1.3 * u * u) * (1 - 0.03 * c), 6); });
    if (--wait < 0) { jerk = g.range(0.5, 1); wait = (SR / (14 + 45 * u)) * g.range(0.5, 1.6); } jerk *= 0.9988;
    const e = u ** 2.2 * (0.35 + jerk);
    [out.l, out.r].forEach((x, c) => { const n = g.gauss(), [a, b, d] = bands[c]; x[i] = (a.run(n) + 0.7 * b.run(n) + 0.35 * d.run(n)) * e; });
  }
  return out;
}

const HALL = { t60: 2.2, size: 9, dark: 2200, seed: 21 }, SHED = { t60: 0.45, size: 4, dark: 2600, seed: 22 };
/** Through an old tape machine: no lows, few highs, a little bent. */
const worn = (a: Audio) => filter(warm(a, 0.7), ["hp", 130], ["lp", 3000, 0.6]);
const kit = (): Kit => ({
  [I_BASS]: { name: "tuned drum", share: 2, width: 0, half: true, params: { gain: 0.95, release: 0.06 }, make: ({ notes, seed }: Hit) => finish(room(tunedDrum(notes[0], 0.7, 1.3, seed), -24, SHED), -3, 0.2) },
  [I_PIPE]: { name: "iron pipe", share: 5, takes: 4, width: 0.6, half: true, params: { gain: 1.5, sustain: 0, decay: IRON_DECAY, release: 0.05 }, make: ({ notes, seed, take }) => finish(room(iron([notes[0], notes[0] + [13.3, 8.6, 17.2, 11.1][take]], 0.6, 0.9, seed, { lead: take, hard: [0.5, 0.3, 0.6, 0.4][take], clang: [1.6, 1.2, 2, 1.4][take], body: [1.3, 1.6, 1, 1.4][take], length: 0.25 }), -13, SHED), -3, 0.2) },
  [I_PLATE_A]: { name: "plate", takes: 3, width: 1.4, half: true, params: { gain: 1.25, sustain: 0, decay: IRON_DECAY, release: 0.45 }, make: ({ notes, seed, take }) => finish(wow(warm(room(iron(notes, 0.6, notes[0] === 48 ? 8 : 4.5, seed, { lead: [1, 3, 2][take], hard: 0.35, length: 1.5 }), -12, SHED), 0.3), 5, 0, seed), -3, notes[0] === 48 ? 1.5 : 0.7) },
  // The same plate in the break, under a felt mallet. Its release is long, so that no strike stops another.
  [I_OPEN_PLATE]: { name: "open plate", takes: 2, width: 1.5, half: true, params: { gain: 1.25, sustain: 0, decay: IRON_DECAY, release: 0.9 }, make: ({ notes, seed, take }) => finish(wow(warm(room(iron(notes, 0.45, 6.5, seed, { lead: [3, 1][take], hard: 0.3, clang: 0.5, body: 0.25, length: 2.4, soft: 0.05 }), -8, HALL), 0.3), 5, 0, seed), -3, 1.5) },
  [I_PLATE_B]: { name: "small plate", takes: 2, width: 1.4, half: true, params: { gain: 1.15, sustain: 0, decay: IRON_DECAY, release: 0.25 }, make: ({ notes, seed, take }) => finish(wow(warm(room(iron(notes, 0.5, 3.8, seed, { lead: take, hard: 0.3, body: 0.7 }), -10, SHED), 0.3), 5, 0, seed), -3, 0.6) },
  [I_GONG]: { name: "low gong", width: 1.3, half: true, params: { gain: 1.3, release: 2 }, make: ({ notes, seed }) => finish(room(lowGong(notes[0], 8, seed), -10, HALL), -3, 2.5) },
  [I_STRING]: { name: "bolted string", share: 4, width: 0.8, half: true, params: { gain: 0.95, sustain: 0, decay: IRON_DECAY, release: 0.25 }, make: ({ notes, seed }) => finish(room(preparedString(notes[0], 0.5, 2.6, seed), -13, { t60: 0.8, size: 5, dark: 2200, seed: 23 }), -3, 0.5) },
  [I_BOWED_IRON]: { name: "bowed iron", width: 1.5, half: true, params: { gain: 0.8, release: 0.8 }, make: ({ notes, seed }) => finish(room(bowedPlate(notes, 7.5, seed), -6, HALL), -3, 1) },
  [I_LOW_BOW]: { name: "bowed double bass", share: 3, width: 0.5, half: true, params: { gain: 0.65, release: 1.4 }, make: ({ notes, seed }) => finish(filter(room(bowed([[notes[0]]], 0.3, 6.4, seed, { players: 1, body: 4, low: 55, dark: 1, vibrato: 0.7, noise: 2.2, attack: 1.1, release: 1.4, swell: 9, bite: 0.3 }), -7, HALL), ["lp", 750, 0.6]), -3, 0.8) },
  [I_DULL]: { name: "loop knock", drum: true, takes: 2, params: { gain: 1.1, release: 0.015 }, make: ({ seed }) => finish(worn(room(woodKnock(205, 0.4, seed, 0.35), -8, SHED))) },
  [I_SCRAP]: { name: "loop scrap", drum: true, takes: 2, width: 0.7, params: { gain: 0.75, release: 0.015 }, make: ({ seed }) => finish(worn(room(scrapIron(420, 2600, 0.12, 0.35, seed), -9, SHED))) },
  [I_CHAIN]: { name: "chain", drum: true, takes: 3, width: 0.8, half: true, params: { gain: 1.35, release: 0.012 }, make: ({ seed }) => finish(room(shaker(0.5, seed, { hz: 3100, sweep: 0.2, seeds: 0.6, dark: 0.8, seconds: 0.22 }), -13, SHED)) },
  [I_HAT]: { name: "hat", drum: true, takes: 2, width: 0.7, params: { gain: 1.35, release: 0.04 }, make: ({ seed, take }) => finish(room(hat(0.5, seed, { open: 0.07 + 0.06 * take, dark: 0.6, seconds: 0.32 }), -14, SHED)) },
  [I_SHEET]: { name: "sheet slap", drum: true, takes: 2, width: 1, params: { gain: 1.1, release: 0.08 }, make: ({ seed }) => finish(room(scrapIron(350, 4200, 0.2, 0.6, seed, 2.2), -7, { t60: 0.7, size: 6, dark: 2600, seed: 24 })) },
  [I_BREATH]: { name: "breath", drum: true, width: 1, half: true, params: { gain: 1.5, release: 0.03 }, make: ({ seed }) => finish(scrape(0.36, seed), -3, 0.015) },
  [I_SCRAPE]: { name: "scrape", drum: true, width: 1.3, half: true, params: { gain: 1.5, release: 0.05 }, make: ({ seed }) => finish(room(scrape(3.75, seed), -8, SHED), -3, 0.03) },
  [I_GLINT]: { name: "glint", share: 7, width: 1, half: true, params: { gain: 0.9, release: 0.8 }, make: ({ notes, seed }) => finish(room(iron([notes[0]], 0.4, 3, seed, { hard: 0.6, clang: 0.5, body: 0.2, length: 0.6 }), -4, HALL), -6, 1) },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "iron-tide", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Iron Tide";
  s.bpm = 128;
  s.ticksPerRow = TICKS;
  s.seed = 28;
  s.globals = newGlobals({
    masterGain: 1.25, masterDrive: 0.04, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.3, limiterReleaseMs: 25, duckDepth: 0,
    delayDivision: 5, delayFeedback: 0.42, delayReturn: 0.7, delayToReverb: 0.4, delayCrossfeed: 1, delayDrive: 0.15, delayWow: 0.3, delayFlutter: 0.1, delayHp: 300, delayLp: 2000,
    reverbModel: 1, reverbDecaySeconds: 3.4, reverbReturn: 0.8, reverbDampingHz: 2600, reverbHp: 200,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_KICK, INST_TYPE.kick, "kick", { gain: 1.1, tune: 0.2, pitchEnv: 30, pitchDecay: 0.016, click: 0.07, drive: 0.08, tone: 1500, decay: 0.42, tailLevel: 0.3, tailDecay: 0.12, sustain: 0, release: 0.04, knock: 0.12, knockHz: 420, knockDecay: 0.012 });
  // Seven voices to a note, each with its own quick drift, and noise that the filter shapes, so that no line stands still.
  const tone = { oscMix: 0.6, pulseWidth: 0.5, unison: 7, detune: 42, filterRes: 0.05, filterEnv: 0, spread: 1, attack: 1.2, decay: 4, sustain: 1, release: 0.5, phaseVariation: 1, driftCents: 10, driftRateHz: 0.9, noise: 0.5, noiseGain: 22 };
  ins(I_PAD_LOW, INST_TYPE.stab, "pad low", { ...tone, gain: 0.48, filterCutoff: 900, chordLevel2: -2 });
  ins(I_PAD_HIGH, INST_TYPE.stab, "pad high", { ...tone, gain: 0.55, filterCutoff: 1300, driftRateHz: 1.4 });
  ins(I_AIR, INST_TYPE.atmos, "air", { gain: 0.3, attack: 1.5, decay: 1, sustain: 1, release: 2, crackle: 0.1, crackleRateHz: 4, hiss: 0, rain: 1, bedGain: 10, noiseColor: -0.4, noiseHpHz: 150, noiseLpHz: 1000, noiseMotionHz: 0.13, noiseMotionOctaves: 1.2, width: 0.9 });
  for (const voice of Object.keys(VOICES) as Voice[]) VOICES[voice].forEach((notes, i) => { s.chords[chordNumber(voice, i)] = { name: `${voice} ${["Em9", "C", "Am6"][i]}`, intervals: notes.map((n) => n - notes[0]) }; });

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("tuned drum", BASS, I_BASS), c("iron pipe", PIPE, I_PIPE, { hpHz: 180, reverbSend: 0.08 }),
    c("plate A", PLATE_A, I_PLATE_A, { pan: -0.12, hpHz: 110, delaySend: 0.08 }), c("plate B", PLATE_B, I_PLATE_B, { pan: 0.3, hpHz: 200, delaySend: 0.2 }), c("gong", GONG, I_GONG, { hpHz: 90, reverbSend: 0.3 }),
    c("bolted string", STRING, I_STRING, { pan: 0.15, hpHz: 110, reverbSend: 0.15, delaySend: 0.12 }), c("bowed iron", BOWED_IRON, I_BOWED_IRON, { hpHz: 130, reverbSend: 0.4 }), c("low bow", LOW_BOW, I_LOW_BOW, { reverbSend: 0.12 }),
    c("pad low", PAD_LOW, I_PAD_LOW, { hpHz: 120, width: 1.1, widthHz: 200, widthMs: 19, reverbSend: 0.25, lfoTarget: 0, lfoShape: 2, lfoRate: 0.37, lfoDepth: 0.7 }),
    c("pad high", PAD_HIGH, I_PAD_HIGH, { hpHz: 200, width: 1.2, widthHz: 200, widthMs: 13, reverbSend: 0.35, lfoTarget: 0, lfoShape: 2, lfoRate: 0.6, lfoDepth: 0.75 }),
    c("worn loop", LOOP, I_DULL, { drive: 0.2, pan: 0.08, lfoTarget: 5, lfoShape: 2, lfoRate: 0.6, lfoDepth: 0.02 }), c("chain", CHAIN, I_CHAIN, { pan: -0.2, lfoTarget: 3, lfoShape: 2, lfoRate: 0.4, lfoDepth: 0.3 }), c("hat", HAT, I_HAT, { pan: 0.12, reverbSend: 0.05 }),
    c("sheet", SHEET, I_SHEET, { hpHz: 250, reverbSend: 0.2 }), c("air", AIR, I_AIR), c("scrape", SWELL, I_SCRAPE, { hpHz: 200, reverbSend: 0.25 }), c("glint", GLINT, I_GLINT, { pan: -0.3, hpHz: 300, reverbSend: 0.4, delaySend: 0.7 }),
  ], CHANNEL_COUNT);

  patterns.length = lastString = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern(`${sectionAt(first)!.name} ${first}`, CHANNEL_COUNT));
  for (let b = 1; b <= BARS; b++) for (const part of [kick, loop, chain, hats, sheet, bass, plates, gong, string, glints, bowedIron, pad, lowBow, noises]) part(b);
  const seen = new Map<string, number>();
  s.patterns = [];
  s.order = patterns.map((p) => {
    const key = JSON.stringify(p.cells);
    if (!seen.has(key)) { seen.set(key, s.patterns.length); s.patterns.push(p); }
    return seen.get(key)!;
  });

  const songLane = barLanes(BARS), always = () => true;
  s.songLanes = [
    ...LEVELS.map(([ch, points]) => { const at = curve(points); return songLane(channelId(ch, CH.volume), chSpec("volume"), (b) => VOL[ch] * db(at(b) + breathing(ch, b)), always); }),
    // The tide: as the iron rings longer, the plates open and move back into the hall.
    ...[PLATE_A, PLATE_B].map((ch) => songLane(channelId(ch, CH.cutoff), chSpec("cutoff"), (b) => 1700 * 2 ** (1.8 * tide(b)), always)),
    ...[PLATE_A, PLATE_B, STRING].map((ch) => songLane(channelId(ch, CH.reverbSend), chSpec("reverbSend"), (b) => 0.08 + 0.4 * tide(b), always)),
    ...[PAD_LOW, PAD_HIGH].map((ch) => songLane(channelId(ch, CH.cutoff), chSpec("cutoff"), (b) => 420 * 2 ** (2 * tide(b)), always)),
  ];
  return s;
}
