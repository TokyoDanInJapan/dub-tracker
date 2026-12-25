// "Slack Water": 174 BPM, D minor / F major, 200 bars. An original song in the style of TPP 1 to 13, with no audio in it.
// A dark piano phrase and its own reversal answer each other like a tide. In the second drop they run at the same time.
//
// Everything runs in 8-bar cycles: Gm9 | Dm9 over F | Bbmaj9 | C6/9sus, Am11. Steps are 16ths from 1.
//   1-16 intro, 17-32 piano, 33-40 drums, 41-104 first drop, 105-128 breakdown, 129-184 second drop (161-168 without drums),
//   185-200 outro.
// The ideas for the parts come from TPP 1, 4, 6, 8 and 12, with new chords, lines and rhythms. The instruments are modelled
// (tools/instruments): build their samples first, see that folder's README.
// - Piano: an old upright with felt on its hammers, in a dark room. Each chord is one sample, so its strings ring together.
// - Reversed piano: notes of the same piano turned round and cut to the length they fill. In the washed sections they are in a
//   much bigger room, behind a few very soft bows.
// - Line: the same piano, softer, into an echo that crosses sides at a dotted 8th. It is there in 10 of the 25 cycles.
// - Pad: four bowed strings to a note. Late tone: a low flute, one more note over each chord.
// - Bass: a gliding synth sine, under two bowed double basses that carry its overtones.
// - Drums: a real kit in a small room, with a brush over the snare. Several takes of each, so that no two neighbours are the same.
// - Air: a little synth noise in the quiet sections, and a rise into each drop.
import { CH, INST_TYPE } from "../web/src/contract.gen.ts";
import { channelId } from "../web/src/model/params.ts";
import type { SongLane } from "../web/src/model/songLanes.ts";
import { toNorm } from "../web/src/model/music.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Cell, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { add, peakOf, audio, finish, room, warm, wow, type Audio } from "../tools/instruments/dsp.ts";
import { planKit, strum, type Kit } from "../tools/instruments/kit.ts";
import { bowed, cymbal, hat, kick, piano as upright, shaker, snare, wind, type Struck, rim } from "../tools/instruments/models.ts";
import { HASHES } from "./samples/slack-water.ts";
import { barLanes, chSpec, db, dbv, fx, inRange, put } from "../web/src/model/songKit.ts";

const BARS = 200, TICKS = 12, NOTE_OFF = 254;
const CHANNEL_COUNT = 17, INSTRUMENT_SLOTS = 40;
const [KICK, SNARE, SNARE_TOP, HAT, SHAKER, CRASH, AIR, BASS, THROB, PIANO, HELD, LINE, REV_LOW, REV_MID, REV_TOP, PAD, LATE] = Array.from({ length: CHANNEL_COUNT }, (_, i) => i);
const [I_KICK, I_SNARE, I_SNARE_TOP, I_HAT, I_SHAKER, I_CRASH, I_AIR, I_AIR_RISE, I_BASS, I_THROB, I_PIANO, I_HELD, I_LAST, I_LINE, I_WASHED_LOW, I_WASHED_MID, I_WASHED_TOP, I_PAD, I_LATE, I_REV] = Array.from({ length: 20 }, (_, i) => i + 1);

/** The bar in the 8-bar cycle, 1 to 8. */
const cyc = (b: number) => ((b - 1) % 8) + 1;
const gate = (steps: number) => ({ fx1c: fx("G"), fx1p: Math.max(1, Math.min(255, Math.round(steps * TICKS))) });

// ------------------------------------------------------------------ the song plan

/** How a chord plays: struck, backwards, backwards and washed out, or struck while the next chord swells backwards under it. */
type Way = "struck" | "back" | "washed" | "both" | "none";
const all = (w: Way): Way[] => [w, w, w, w];
interface Section { name: string; from: number; to: number; /** Gm9, Dm9, Bbmaj9, then C6/9sus and Am11 together. */ ways: Way[]; parts: string }
/** Parts: "kit", or "thin kit" through a high-pass, "bass", "late", "pad", "ticks", and "twice" (each long chord is struck again, softer). Sections with the same parts share their patterns. */
const SECTIONS: Section[] = [
  { name: "intro", from: 1, to: 8, ways: all("washed"), parts: "" },
  { name: "wash", from: 9, to: 16, ways: all("washed"), parts: "late, ticks" },
  { name: "piano", from: 17, to: 32, ways: all("struck"), parts: "thin kit" },
  { name: "drums", from: 33, to: 40, ways: all("struck"), parts: "kit" },
  { name: "drop 1", from: 41, to: 56, ways: all("struck"), parts: "kit, bass" },
  { name: "tide", from: 57, to: 72, ways: ["struck", "back", "struck", "back"], parts: "kit, bass, late" },
  { name: "pad", from: 73, to: 88, ways: all("none"), parts: "kit, bass, pad" },
  { name: "drop 1", from: 89, to: 104, ways: all("struck"), parts: "kit, bass" },
  { name: "wash", from: 105, to: 112, ways: all("washed"), parts: "late, ticks" },
  { name: "alone", from: 113, to: 120, ways: all("struck"), parts: "" },
  { name: "turning", from: 121, to: 128, ways: ["struck", "back", "struck", "back"], parts: "thin kit, late, pad" },
  { name: "both ways", from: 129, to: 144, ways: all("both"), parts: "kit, bass" },
  { name: "ebb", from: 145, to: 160, ways: ["back", "struck", "back", "struck"], parts: "kit, bass, late, pad" },
  { name: "slack", from: 161, to: 168, ways: all("both"), parts: "bass, late" },
  { name: "both ways", from: 169, to: 176, ways: all("both"), parts: "kit, bass" },
  { name: "high water", from: 177, to: 184, ways: all("both"), parts: "kit, bass, late, twice" },
  { name: "drums", from: 185, to: 192, ways: all("struck"), parts: "kit" },
  { name: "end", from: 193, to: 200, ways: ["washed", "washed", "struck", "none"], parts: "" },
];
const sectionAt = (b: number) => SECTIONS.find((x) => inRange(b, x.from, x.to));
const has = (b: number, part: string) => sectionAt(b)?.parts.split(", ").includes(part) ?? false;
/** Bars without drums, before a change. */
const REST = [39, 40, 56, 72, 87, 88, 104, 127, 128, 160, 191, 192];
const drumsOn = (b: number) => has(b, "kit") && !REST.includes(b);
const thinDrumsOn = (b: number) => has(b, "thin kit") && !REST.includes(b);
const bassOn = (b: number) => has(b, "bass");

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
/** Write a cell at a row of the song, from 0. */
const writeRow = (row: number, ch: number, cell: Partial<Cell>) => { if (row >= 0 && row < BARS * 16) put(patterns[Math.floor(row / 64)], row % 64, ch, cell); };
/** Write a cell at a bar and step of the song. */
const write = (b: number, step: number, ch: number, cell: Partial<Cell>) => writeRow((b - 1) * 16 + step - 1, ch, cell);

// ------------------------------------------------------------------ drums

/** Levels in dB: [step, level]. The two bars of the loop differ a little. */
const HATS = [[[3, 0], [7, -6], [10, -11], [15, -3]], [[3, -2], [7, -5], [9, -9], [15, -1], [16, -13]]];
const SHAKES = [[-3, -9, -1, -7, -6, -8, 0, -5, -2, -9, -4, -6, -6, -10, 0, -4], [-2, -8, 0, -8, -6, -6, -1, -7, -3, -7, -2, -9, -6, -8, -1, -2]];
const drums = (b: number) => {
  const even = b % 2 === 0, full = drumsOn(b);
  if (has(b, "ticks")) for (const [s, v] of even ? [[4, -9]] : [[1, -5], [11, -2]]) write(b, s, HAT, { note: 60, inst: I_HAT, vol: dbv(v) });
  if (!full && !thinDrumsOn(b)) return;
  if (full) for (const s of even ? [1, 11] : [1, 3, 11]) write(b, s, KICK, { note: 31, inst: I_KICK, vol: s === 3 ? dbv(-1.5) : 64, ...gate(1.5) });
  // A soft extra snare runs into every fourth bar.
  for (const [s, v] of cyc(b) % 4 === 0 ? [[5, 0], [13, 0], [16, -13]] : [[5, 0], [13, 0]]) {
    write(b, s, SNARE, { note: 36, inst: I_SNARE, vol: dbv(v) });
    write(b, s, SNARE_TOP, { note: 60, inst: I_SNARE_TOP, vol: dbv(v) });
  }
  for (const [s, v] of HATS[even ? 1 : 0]) write(b, s, HAT, { note: 60, inst: I_HAT, vol: dbv(v) });
  if (full && bassOn(b)) SHAKES[even ? 1 : 0].forEach((v, i) => write(b, i + 1, SHAKER, { note: 60, inst: I_SHAKER, vol: dbv(v), ...gate(0.8) }));
};

/** The noise round the piano in the quiet sections, a rise into each drop, and the crash on it. */
const air = (b: number) => {
  if ([1, 9, 105, 193].includes(b)) write(b, 1, AIR, { note: 60, inst: I_AIR, vol: 64 });
  if (b === 199) write(b, 1, AIR, { note: NOTE_OFF });
  if ([40, 88, 128, 168, 192].includes(b)) { write(b, 1, AIR, { note: 60, inst: I_AIR_RISE, vol: 64 }); write(b, 16, AIR, { note: NOTE_OFF }); }
  if ([41, 89, 129, 169, 177].includes(b)) write(b, 1, CRASH, { note: 60, inst: I_CRASH, vol: 64, ...gate(20) });
};

// ------------------------------------------------------------------ bass

const D2 = 38, C2 = 36, BB1 = 34, A1 = 33, G1 = 31, F1 = 29;
/** [cycle bar, step, note, offset in 96ths of a step]. One held sine that glides and is never struck again inside a section.
 *  The offsets and the instrument's small tune keep its wave in step with the kick's in every cycle. */
const BASS_LINE = [[1, 1, G1, 0], [3, 1, F1, -9], [5, 1, BB1, 26], [7, 1, C2, 9], [8, 1, A1, -25], [8, 11, D2, -14]];
const BASS_TUNE = -0.0146;
const bass = (b: number) => {
  if (!bassOn(b)) { if (bassOn(b - 1)) for (const ch of [BASS, THROB]) write(b - 1, 16, ch, { note: NOTE_OFF }); return; }
  for (const [cb, s, note, micro] of BASS_LINE) if (cb === cyc(b)) {
    write(b, s, BASS, { note, inst: I_BASS, vol: 64, micro });
    if (note !== D2) write(b, s, THROB, { note: note + 12, inst: I_THROB, vol: 64 });
  }
};

// ------------------------------------------------------------------ piano, forwards and backwards

const [GM9, DM9, BBMAJ9, CSUS, AM11, PAD_G, PAD_D, PAD_BB, PAD_C] = Array.from({ length: 9 }, (_, i) => i + 1);
const songChord = (i: number) => ({ chord: i, flags: FLAG_SONG_CHORD });

/** The phrase. `at` is the step of the cycle, from 0, where the chord is struck: Dm9 and Am11 come 2 steps early, Bbmaj9 2 late.
 *  `low` is the quiet held note under it. `back` are the notes that the chord has when it plays backwards: low, middle, top and
 *  an inner note that stops `rest` steps before the others. */
const PHRASE = [
  { at: 0, part: 0, note: 53, chord: GM9, low: 50, db: 0, back: [50, 58, 69, 65], rest: 17 },
  { at: 30, part: 1, note: 53, chord: DM9, low: 50, db: -2, back: [53, 60, 64, 69], rest: 21 },
  { at: 66, part: 2, note: 57, chord: BBMAJ9, low: 53, db: -1, back: [57, 62, 72, 69], rest: 15 },
  { at: 96, part: 3, note: 60, chord: CSUS, low: 55, db: -4, back: [55, 60, 69, 0], rest: 0 },
  { at: 110, part: 3, note: 55, chord: AM11, low: 52, db: -2, back: [55, 60, 62, 0], rest: 0 },
];
/** Every backwards note: its channel, first row, and the row it ends on. The volume lanes read it. */
const LENGTHS = [28, 17, 12, 6];
const swells: { ch: number; from: number; to: number; db: number }[] = [];
const swell = (ch: number, note: number, from: number, to: number, level: number) => {
  // A real note played backwards must be cut to the length it fills. Four lengths are enough: a note starts late to fit.
  const i = LENGTHS.findIndex((x) => x <= to - from); from = to - LENGTHS[i];
  writeRow(from, ch, { note, inst: I_REV + i, vol: 64 });
  writeRow(to, ch, { note: NOTE_OFF });
  swells.push({ ch, from, to, db: level });
};
const washedAt = (b: number) => sectionAt(b)?.ways[0] === "washed";
/** The last bar before a washed section. */
const washEarly = (b: number) => b > 0 && washedAt(b + 1) && !washedAt(b);
/** One 8-bar cycle, from its first bar. A struck chord rings until the next struck chord. A swell ends on the row of the next chord. */
const piano = (first: number) => {
  const start = (first - 1) * 16, ways = sectionAt(first)!.ways;
  // Where the piano gives way to the pad or the wash, its last chord is let go. (Endings stand in the last row of the old section,
  // so that sections with the same parts can share their patterns.)
  if (first > 1 && !["struck", "both"].includes(ways[0]) && ways[1] !== "struck") for (const ch of [PIANO, HELD, REV_MID, REV_TOP]) writeRow(start - 1, ch, { note: NOTE_OFF });
  // The first washed note already rises in the last half bar of the section before.
  if (washEarly(first - 1)) writeRow(start - 8, REV_LOW, { note: PHRASE[0].back[0], inst: I_WASHED_LOW, vol: 64 });
  // Every cycle of these two kinds also ends the swells into it.
  if (ways[0] === "struck" || ways[0] === "back") for (const ch of [REV_LOW, REV_MID, REV_TOP]) writeRow(start, ch, { note: NOTE_OFF });
  PHRASE.forEach(({ at, part, note, chord, low, db: v }, i) => {
    const way = ways[part], from = start + at, to = start + (PHRASE[i + 1]?.at ?? 128), length = to - from;
    if (way === "struck" && ways[part - 1] === "washed") for (const ch of [REV_LOW, REV_MID, REV_TOP]) writeRow(from, ch, { note: NOTE_OFF });
    if (way === "struck" || way === "both") {
      const last = first === 193;
      writeRow(from, PIANO, { note, ...songChord(chord), inst: last ? I_LAST : I_PIANO, vol: dbv(v) });
      writeRow(from, HELD, { note: low, inst: last ? I_LAST : I_HELD, vol: dbv(last ? v - 6 : v) });
    }
    // At high water the long chords are struck a second time while they ring, off the beat.
    if (has(first, "twice") && length >= 30) writeRow(from + 14, PIANO, { note, ...songChord(chord), inst: I_PIANO, vol: dbv(v - 2) });
    // Backwards on its own, a chord fills its own bars. In the overlap the next chord swells under this one, into its own strike.
    const { back: [bottom, middle, top, inner], rest } = way === "both" ? PHRASE[(i + 1) % 5] : PHRASE[i];
    if (way === "washed") {
      writeRow(from, REV_LOW, { note: bottom, inst: I_WASHED_LOW, vol: 64 });
      writeRow(from + (i % 2 ? 10 : 5), REV_MID, { note: middle, inst: I_WASHED_MID, vol: 64 });
      if (length > 20) writeRow(to - (i % 2 ? 11 : 17), REV_TOP, { note: top, inst: I_WASHED_TOP, vol: 64 });
    }
    if (way !== "back" && way !== "both") return;
    const v2 = way === "both" ? -4 : -1.5; // the strike stands a little over the swell
    if (inner && length >= 30) swell(REV_TOP, inner, to - rest - 12, to - rest, v2 - 4);
    swell(REV_LOW, bottom, from + 2, to, v2); // two steps late, so that the last swell has gone
    swell(REV_MID, middle, to - Math.round(length * 0.6), to, v2);
    swell(REV_TOP, top, to - (length < 20 ? 7 : 12), to, v2);
  });
};

/** The answers inside the chords: [step of the cycle from 0, note, dB]. Pairs 3 steps apart, so that the echo of one lands on the other. */
const ANSWER = [[22, 69, -2], [25, 72, -5], [52, 69, -4], [55, 67, -1], [86, 69, -3], [89, 72, -6], [94, 76, -3], [116, 62, -2]];
/** The same line backwards. */
const MIRROR = ANSWER.map(([at, note, v]) => [125 - at, note, v]);
/** The second drop's own answer: lower and slower, falling fourths and fifths 7 steps apart, with bars 3, 4 and 7 empty. */
const LOW_ANSWER = [[13, 67, -3], [20, 62, -1], [79, 64, -2], [86, 57, 0], [121, 60, -4]];
/** The first bar of each cycle that has a line. Every other cycle leaves the space open. */
const LINES: Record<number, number[][]> = {
  33: ANSWER, 41: ANSWER, 49: MIRROR, 81: MIRROR, 97: MIRROR, 113: ANSWER, 137: LOW_ANSWER, 169: LOW_ANSWER, 177: MIRROR, 185: ANSWER.slice(0, 4),
};
const line = (b: number) => {
  for (const [at, note, v] of LINES[b - cyc(b) + 1] ?? []) if (Math.floor(at / 16) + 1 === cyc(b)) write(b, (at % 16) + 1, LINE, { note, inst: I_LINE, vol: dbv(v), ...gate(8) });
  if (b === 198) write(b, 12, LINE, { note: 76, inst: I_LINE, vol: dbv(-6), ...gate(20) }); // the last answer
};

// ------------------------------------------------------------------ pad and late tone

/** [cycle bar, note, chord], one for each part of the phrase. Each fades in over the long release of the one before.
 *  The pad lies under the piano's swells, or stands in for the piano. Before a struck chord it lets go. */
const PAD_CHORDS = [[1, 58, PAD_G], [3, 60, PAD_D], [5, 57, PAD_BB], [7, 55, PAD_C]];
const pad = (b: number) => {
  if (!has(b, "pad")) { if (has(b - 1, "pad")) write(b - 1, 9, PAD, { note: NOTE_OFF }); return; }
  const { ways } = sectionAt(b)!, struck = (part: number) => ways[part % 4] === "struck";
  PAD_CHORDS.forEach(([cb, note, chord], part) => {
    if (cb === cyc(b) && !struck(part)) write(b, 1, PAD, { note, ...songChord(chord), inst: I_PAD, vol: 64 });
    if (cb + 1 === cyc(b) && !struck(part) && struck(part + 1)) write(b, 3, PAD, { note: NOTE_OFF });
  });
};
/** One more note over each chord, long after it: [cycle bar, step, note, bar and step it ends]. */
const LATE_TONES = [[1, 13, 72, 2, 15], [3, 11, 67, 4, 14], [5, 13, 76, 6, 13], [8, 3, 74, 8, 13]];
const late = (b: number) => {
  if (has(b, "late")) for (const [cb, s, note, endBar, endStep] of LATE_TONES) if (cb === cyc(b)) {
    write(b, s, LATE, { note, inst: I_LATE, vol: 64 });
    write(b + endBar - cb, endStep, LATE, { note: NOTE_OFF });
  }
};

// ------------------------------------------------------------------ levels

const VOL: Record<number, number> = {
  [KICK]: 0.72, [SNARE]: 1.2, [SNARE_TOP]: 0.9, [HAT]: 0.68, [SHAKER]: 0.55, [CRASH]: 0.4, [AIR]: 0.8,
  [BASS]: 0.5, [THROB]: 0.8, [PIANO]: 1.0, [HELD]: 0.8, [LINE]: 1.1, [REV_LOW]: 1.1, [REV_MID]: 1.1, [REV_TOP]: 1.1, [PAD]: 0.85, [LATE]: 1.0,
};
/** The piano's low-pass opens over the bars where it first plays, closes a little before a drop, and is widest in the second drop. */
const pianoCutoff = (b: number) => (b < 17 ? 800 : b <= 32 ? 800 * 2 ** ((b - 17) / 10) : [39, 40, 127, 128].includes(b) ? 1100 : b >= 193 ? 1600 : b >= 89 ? 3200 : 2400);
/** The piano comes forward where it has no bass under it, and at slack water, where the drums stop and the bass steps back. */
const pianoLevel = (b: number) => db(inRange(b, 113, 120) || inRange(b, 161, 168) || b >= 193 ? 2.2 : b <= 40 || inRange(b, 121, 128) || b >= 185 ? 1.5 : inRange(b, 177, 184) ? 1.5 : 0);
const bassLevel = (b: number) => db(inRange(b, 161, 168) ? -3 : 0);
const shakerLevel = (b: number) => db(inRange(b, 177, 184) ? 1.5 : 0);
const airLevel = (b: number) => db(b <= 16 ? -3 : b <= 39 ? -7 : inRange(b, 105, 127) ? -5 : b === 192 ? -8 : b >= 193 ? -6 - 2 * (b - 193) : 0);

// ------------------------------------------------------------------ the instruments, modelled (tools/instruments)

const BAR = 240 / 174;
/** An old upright with felt on its hammers, in a dark room. */
const PIANO_ROOM = { t60: 1.1, size: 5, dark: 2600, seed: 3 };
const oldPiano = (notes: Struck, vel: number, seconds: number, seed: number, felt = 0.55): Audio =>
  wow(warm(room(upright(notes, vel, seconds, seed, { felt, detune: 1.8, halo: 1, knock: felt > 0.8 ? 0.5 : 1 }), -9, PIANO_ROOM), 0.25), 4, 1.2, seed);
/** Turned round: the ring grows into the strike, which is cut off. */
const backwards = (a: Audio): Audio => { a.l.reverse(); a.r.reverse(); return a; };
/** The stick catches the rim too, 7 dB under the drum. */
const cracked = (a: Audio, stick: Audio): Audio => add(a, stick, 0, (0.45 * peakOf(a)) / peakOf(stick));
const kit = (): Kit => ({
  [I_KICK]: { name: "kick", drum: true, params: { gain: 1.56, release: 0.05 }, make: ({ seed }) => finish(warm(room(kick(0.8, seed, { hz: 48.9, fall: [21.1, 0.072], shell: 1, length: 0.45, beater: 0.75, ring: 0.6, seconds: 0.7 }), -17, { t60: 0.3, size: 3, dark: 2500, seed: 5 }), 0.3)) },
  [I_SNARE]: { name: "snare", drum: true, takes: 2, layers: [{ from: 0.6, vel: 0.85 }, { from: 0, vel: 0.35 }], params: { gain: 1.15, release: 0.1 }, make: ({ vel, seed }) => finish(warm(room(cracked(snare(vel, seed, { hz: 222, wires: 1.2, ring: 0.4, length: 0.12, dark: 0.45, seconds: 0.4 }), rim(vel, seed + 1, { hz: 520 })), -14, { t60: 0.28, size: 3, dark: 4200, seed: 5 }), 0.45)) },
  [I_SNARE_TOP]: { name: "brush on snare", drum: true, takes: 2, params: { gain: 1.17, release: 0.1 }, make: ({ seed }) => finish(room(snare(0.7, seed, { hz: 230, wires: 1.2, ring: 0.3, length: 0.08, brush: 0.6, dark: 0.45, seconds: 0.3 }), -15, { t60: 0.25, size: 3, dark: 5000, seed: 5 })) },
  [I_HAT]: { name: "hat", drum: true, width: 0.8, takes: 2, layers: [{ from: 0.62, vel: 0.75 }, { from: 0, vel: 0.35 }], params: { gain: 1.02, release: 0.04 }, make: ({ vel, seed }) => finish(room(hat(vel, seed, { open: 0.05, dark: 0.45, seconds: 0.3 }), -14, { t60: 0.35, size: 3, dark: 5000, seed: 5 })) },
  [I_SHAKER]: { name: "shaker", drum: true, width: 0.8, takes: 5, params: { gain: 1.09, release: 0.03 }, make: ({ seed }) => finish(room(shaker(0.6, seed, { hz: 4700, sweep: 0.12, dark: 0.45, seconds: 0.25 }), -15, { t60: 0.35, size: 3, dark: 5000, seed: 5 })) },
  [I_CRASH]: { name: "crash", drum: true, params: { gain: 1, release: 1.5 }, make: ({ seed }) => finish(room(cymbal(0.7, seed, { crash: 1, dark: 0.75, seconds: 3.6 }), -10, { t60: 1.6, size: 7, dark: 3500, seed: 8 }), -3, 1) },
  // Two double basses, bowed, over the sine. They keep the bass audible where the sine is only felt.
  [I_THROB]: { name: "bowed bass", share: 2, half: true, params: { gain: 0.43, release: 0.15 }, make: ({ notes, seed }) => finish(room(bowed([[notes[0]]], 0.5, 2.95, seed, { players: 2, body: 4, low: 55, dark: 0.85, vibrato: 0.5, noise: 0.7, attack: 0.1, release: 0.25, swell: 4 }), -16, { t60: 0.7, seed: 9 }), -3, 0.2) },
  [I_PIANO]: { name: "piano", width: 1.4, params: { gain: 1.03, release: 0.28 }, make: (h) => finish(oldPiano(strum(h, 0.011), 0.55, 6.2, h.seed), -3, 0.9) },
  [I_HELD]: { name: "piano left hand", share: 3, half: true, params: { gain: 0.21, release: 0.28 }, make: (h) => finish(oldPiano(strum(h), 0.4, 6.6, h.seed, 0.7), -3, 0.9) },
  [I_LAST]: { name: "last piano", width: 1.4, half: true, params: { gain: 1.03, release: 3 }, make: (h) => finish(oldPiano(strum(h, 0.018), 0.45, 8, h.seed, 0.7), -3, 3) },
  [I_LINE]: { name: "piano line", share: 3, width: 1.4, params: { gain: 0.53, release: 0.3 }, make: (h) => finish(oldPiano([[h.notes[0]]], 0.4, 2.2, h.seed, 0.7), -3, 0.5) },
  ...Object.fromEntries(LENGTHS.map((steps, i) => [I_REV + i, {
    name: `piano backwards ${steps}`, share: 0, width: 1.5, params: { gain: 0.94, release: 0.03 },
    make: (h) => finish(backwards(oldPiano([[h.notes[0]]], 0.6, (steps / 16) * BAR, h.seed, 0.5)), -3, 0.012, 0.15),
  }])),
  // The washed notes are the same piano, backwards in a big dark room, behind a few very soft bows.
  ...Object.fromEntries(([[I_WASHED_LOW, "low", 0.45], [I_WASHED_MID, "middle", 0.4], [I_WASHED_TOP, "top", 0.3]] as const).map(([slot, name, vel]) => [slot, {
    name: `washed ${name}`, share: 3, width: 1.5, half: true, params: { gain: 0.65, release: 1.6 },
    make: (h) => {
      const seconds = h.notes[0] >= 69 ? 4.1 : name === "middle" ? 2.8 : 2.6; // the highest ones are held longest
      const a = room(backwards(upright([[h.notes[0]]], vel, seconds, h.seed, { felt: 0.8, detune: 2.5, halo: 2 })), 2, { t60: 3.5, size: 9, dark: 1800, seed: 12 }), b = bowed([[h.notes[0]]], 0.2, seconds, h.seed, { players: 3, dark: 1, noise: 1, attack: 1.4, release: 0.5, vibrato: 0.5 });
      const out = audio(seconds), pa = 1 / Math.max(...a.l.map(Math.abs)), pb = 0.45 / Math.max(...b.l.map(Math.abs));
      for (let i = 0; i < out.l.length; i++) { out.l[i] = a.l[i] * pa + b.l[i] * pb; out.r[i] = a.r[i] * pa + b.r[i] * pb; }
      return finish(wow(out, 8, 1.5, h.seed), -6, 0.4, 0.3);
    },
  }])),
  [I_PAD]: { name: "strings", width: 1.3, half: true, params: { gain: 0.98, release: 0.9 }, make: (h) => finish(room(bowed(h.notes.map((n, i) => [n, 0, i ? 0 : -2]), 0.35, 3.3, h.seed, { players: 4, dark: 0.8, noise: 0.8, attack: 0.35, release: 0.7, swell: 3 }), -6, { t60: 1.8, size: 8, dark: 2600, seed: 6 }), -3, 0.5) },
  [I_LATE]: { name: "low flute", share: 3, params: { gain: 0.57, release: 0.6 }, make: (h) => finish(room(wind(h.notes[0] - 12, 0.4, 2.6, h.seed, { reed: 0.15, air: 1.1, attack: 0.25, release: 0.8, vibrato: 0.8, swell: 4 }), -5, { t60: 2, size: 8, dark: 2600, seed: 6 }), -4, 0.5) },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "slack-water", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Slack Water";
  s.bpm = 174;
  s.ticksPerRow = TICKS;
  s.seed = 14;
  s.globals = newGlobals({
    masterGain: 1.22, masterDrive: 0.04, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.3, limiterReleaseMs: 25, duckDepth: 0,
    delayDivision: 2, delayFeedback: 0.5, delayReturn: 0.8, delayToReverb: 0.3, delayCrossfeed: 1, delayDrive: 0.1, delayWow: 0.2, delayFlutter: 0.1, delayLp: 2600,
    reverbModel: 1, reverbDecaySeconds: 4, reverbReturn: 1, reverbDampingHz: 3500,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_AIR, INST_TYPE.hat, "air", { gain: 0.1, hp: 1000, bp: 2000, bpQ: 0.5, metallic: 0, attack: 0.3, decay: 1, sustain: 1, release: 2 });
  ins(I_AIR_RISE, INST_TYPE.hat, "air rise", { gain: 0.1, hp: 2200, bp: 6000, bpQ: 0.5, metallic: 0, attack: 1.35, decay: 1, sustain: 1, release: 0.05 });
  ins(I_BASS, INST_TYPE.sub, "sine bass", { gain: 1, tune: BASS_TUNE, glide: 0.02, harmonics: 0.03, harmonic2: 0.04, lp: 400, attack: 0.006, decay: 1, sustain: 1, release: 0.02 });
  // Song chords, in semitones over the written note, with the notes they give.
  const chords: [number, string, number[]][] = [
    [GM9, "F Bb D A", [0, 5, 9, 16]], [DM9, "F A C E", [0, 4, 7, 11]], [BBMAJ9, "A D C", [0, 5, 15]], [CSUS, "C F A", [0, 5, 9]], [AM11, "G C D", [0, 5, 7]],
    [PAD_G, "Bb D A", [0, 4, 11]], [PAD_D, "C G A", [0, 7, 9]], [PAD_BB, "A D G", [0, 5, 10]], [PAD_C, "G D A", [0, 7, 14]],
  ];
  for (const [i, name, intervals] of chords) s.chords[i] = { name, intervals };

  const c = (name: string, ch: number, inst: number, params: Record<string, number> = {}) => newChannel(name, { defaultInstrument: inst, volume: VOL[ch], ...params });
  s.channels = padChannels([
    c("kick", KICK, I_KICK), c("snare", SNARE, I_SNARE, { drive: 0.12 }), c("snare top", SNARE_TOP, I_SNARE_TOP, { drive: 0.1, width: 0.18, widthHz: 4000 }),
    c("hat", HAT, I_HAT, { pan: -0.1, width: 0.4, widthHz: 2500, widthMs: 7 }), c("shaker", SHAKER, I_SHAKER, { width: 0.3, widthHz: 3000, widthMs: 11 }),
    c("crash", CRASH, I_CRASH, { width: 0.4, widthHz: 1500, reverbSend: 0.4 }), c("air", AIR, I_AIR, { width: 1, widthHz: 500, widthMs: 11, lfoTarget: 4, lfoShape: 2, lfoRate: 0.5, lfoDepth: 0.4 }),
    c("bass", BASS, I_BASS), c("bass overtones", THROB, I_THROB, { hpHz: 60 }),
    c("piano", PIANO, I_PIANO, { width: 1, widthHz: 150, widthMs: 13, reverbSend: 0.9 }), c("piano held", HELD, I_HELD, { pan: 0.35, width: 0.3, widthHz: 200, widthMs: 9, reverbSend: 0.3 }),
    c("piano line", LINE, I_LINE, { width: 0.8, widthHz: 200, widthMs: 17, reverbSend: 0.7, delaySend: 0.45 }),
    ...["low", "middle", "top"].map((name, i) => c(`reversed ${name}`, REV_LOW + i, I_REV, { width: 0.8, widthHz: 150, widthMs: 15 - 2 * i, reverbSend: 0.4 })),
    c("pad", PAD, I_PAD, { hpHz: 160, width: 0.7, widthHz: 200, widthMs: 17, reverbSend: 0.35, lfoTarget: 0, lfoShape: 2, lfoRate: 0.25, lfoDepth: 0.4 }),
    c("late tone", LATE, I_LATE, { hpHz: 200, width: 0.7, widthHz: 300, widthMs: 14, reverbSend: 0.9, delaySend: 0.15, lfoTarget: 3, lfoShape: 0, lfoRate: 0.35, lfoDepth: 0.4 }),
  ], CHANNEL_COUNT);

  patterns.length = swells.length = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern("", CHANNEL_COUNT));
  for (let first = 1; first <= BARS; first += 8) piano(first);
  for (let b = 1; b <= BARS; b++) for (const part of [drums, air, bass, line, pad, late]) part(b);
  // Patterns that are the same are kept once. Each is named after the section where it first plays, and its place there.
  const seen = new Map<string, number>();
  s.patterns = [];
  s.order = patterns.map((p, i) => {
    const key = JSON.stringify(p.cells), b = i * 4 + 1, x = sectionAt(b)!;
    if (!seen.has(key)) {
      const count = s.patterns.filter((q) => q.name.startsWith(x.name)).length;
      seen.set(key, s.patterns.length);
      s.patterns.push({ ...p, name: `${x.name} ${count + 1}` });
    }
    return seen.get(key)!;
  });

  const songLane = barLanes(BARS), vol = chSpec("volume"), cutoff = chSpec("cutoff"), hp = chSpec("hpHz"), send = chSpec("reverbSend");
  /** The volume of a backwards channel: each note rises to the row it ends on, and is loudest there. The washed notes have their own slow attack. */
  const riseLane = (ch: number): SongLane => {
    const points: SongLane["points"] = [], mine = swells.filter((x) => x.ch === ch);
    for (let pos = 0; pos < BARS * 16; pos += 2) {
      const b = Math.floor(pos / 16) + 1, now = mine.find((x) => pos >= x.from - 1 && pos <= x.to + 1);
      const level = now ? now.db : washedAt(b) || (washEarly(b) && pos % 16 >= 6) ? 0 : -22, forward = inRange(b, 161, 168) ? 2.5 : 0;
      points.push({ pos, value: toNorm(vol, VOL[ch] * db(level + forward)) });
    }
    return { target: channelId(ch, CH.volume), interp: 1, points };
  };
  const REVERSED = [REV_LOW, REV_MID, REV_TOP];
  s.songLanes = [
    ...[PIANO, HELD, LINE].map((ch) => songLane(channelId(ch, CH.volume), vol, (b) => VOL[ch] * pianoLevel(b))),
    ...[PIANO, HELD, LINE].map((ch) => songLane(channelId(ch, CH.cutoff), cutoff, pianoCutoff, (b) => inRange(b, 18, 32))),
    ...[SNARE, SNARE_TOP, HAT].map((ch) => songLane(channelId(ch, CH.hpHz), hp, (b) => (has(b, "kit") ? 0 : 1800))),
    songLane(channelId(BASS, CH.volume), vol, (b) => VOL[BASS] * bassLevel(b)),
    songLane(channelId(THROB, CH.volume), vol, (b) => VOL[THROB] * bassLevel(b) * db(inRange(b, 177, 184) ? 3 : 0)),
    songLane(channelId(SHAKER, CH.volume), vol, (b) => VOL[SHAKER] * shakerLevel(b)),
    songLane(channelId(HAT, CH.volume), vol, (b) => VOL[HAT] * db(inRange(b, 121, 128) ? -5 : 0)),
    ...[SNARE, SNARE_TOP].map((ch) => songLane(channelId(ch, CH.volume), vol, (b) => VOL[ch] * db(has(b, "kit") ? 0 : -10))),
    songLane(channelId(AIR, CH.volume), vol, (b) => VOL[AIR] * airLevel(b)),
    songLane(channelId(CRASH, CH.volume), vol, (b) => VOL[CRASH] * db(b < 89 || inRange(b, 129, 168) ? 0 : -5)),
    ...REVERSED.map(riseLane),
    // The washed notes are thin and far away.
    ...REVERSED.map((ch) => songLane(channelId(ch, CH.hpHz), hp, (b) => (washedAt(b) ? 220 : 60))),
    ...REVERSED.map((ch) => songLane(channelId(ch, CH.reverbSend), send, (b) => (washedAt(b) ? 1 : 0.5))),
  ];
  return s;
}
