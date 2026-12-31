// "Copper Rain": 120 BPM, D minor, 152 bars. An original song. Every sound is one of the app's synths: there is no sample in it.
// The riff of the song as a deep, slow dub piece: long detuned chords that cross from side to side, the riff as a loop of 20 steps against the bar's 16,
// a lonely lead line over it, and broken drums with no kick on beats 2, 3 and 4. One curve, OPEN, moves the filters, the echo and the room.
//
// Steps are 16ths from 1, bars from 1.
//   1-16 chords and the first three notes of the loop, 17-32 drums, sub from 25, 33-48 first full groove (snare, dub chord, the whole loop), 49-64 the lead states its tune,
//   65-80 contrast: no kick, the bass on G, darker chords, the loop on other notes, 81-112 peak (81-96 the tune again with a new last phrase, 97-112 the loop at its brightest with a low shadow, and only the first and the last phrase of the tune),
//   113-128 parts leave, the tune in pieces, 129-144 the kick thins and stops at 137, 145-152 chords, with the loop's first notes and one dub chord.
// The parts:
// - Chords: four held voices (D F A C at home). Each moves to the next chord at its own time, opens and closes at its own rate and crosses the stereo field at its own rate.
// - Loop: a resonant low pluck. Eight notes in 20 steps, in groups of 3 and 2, in two alternating phrases. It starts as three notes and fills in. Nothing in it is higher than F4.
// - Shadow: the loop's three first notes an octave lower, in the peak.
// - Lead: a soft, slow voice that slides between its notes, into the echo. Its tune: A, C, A, G, then F, G, E. On the second chord: B flat, D, B flat, A, then F, G, D.
// - Dub chord: three notes, short, off the beat, into the echo.
// - Bass: a soft voice with a closing filter, and a sub an octave higher that small speakers can play. On D throughout, but for 65-78 (G) and 79-80 (A).
// - Drums: a kick on 1, with others on 7 and 11 or 4 and 11. A snare of noise on 5 and 13. Ticks of noise on 16ths with holes, a metallic hat, an open noise in the peak, a low tom, a rim.
// - Rise: noise that swells into a change. Ping: a low synthetic gong of six sine tones at the large changes. Air: dark moving noise in the open parts.
import { CH, G, INST_TYPE } from "../web/src/contract.gen.ts";
import { newInsert } from "../web/src/model/inserts.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Cell, type Pattern, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { barLanes, chSpec, db, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import { Rng } from "../tools/instruments/dsp.ts";
import { planKit } from "../tools/instruments/kit.ts";
import { HASHES } from "./samples/copper-rain.ts";

const BARS = 152, TICKS = 12, NOTE_OFF = 254;
const NAMES = ["kick", "snare", "tick", "hat", "spray", "tom", "rim", "bass", "sub", "loop A", "loop B", "shadow", "lead", "dub chord", "pad 1", "pad 2", "pad 3", "pad 4", "accent", "air"] as const;
const [KICK, SNARE, TICK, HAT, SPRAY, TOM, RIM, BASS, SUB, LOOP_A, LOOP_B, SHADOW, LEAD, STAB, PAD_1, PAD_2, PAD_3, PAD_4, ACCENT, AIR] = NAMES.map((_, i) => i);
const CHANNEL_COUNT = NAMES.length, INSTRUMENT_SLOTS = 24;
const [I_KICK, I_SNARE, I_TICK, I_HAT, I_SPRAY, I_TOM, I_RIM, I_BASS, I_SUB, I_LOOP_SOFT, I_LOOP_FIRM, I_SHADOW, I_LEAD, I_STAB, I_PAD, I_RISE, I_PING, I_AIR] = Array.from({ length: 18 }, (_, i) => i + 1);

/** The longest gate is 255 ticks, 21.25 steps. A longer note must end with a note-off. */
const gate = (steps: number) => { if (steps * TICKS > 255) throw new Error(`gate of ${steps} steps is too long`); return { fx1c: fx("G"), fx1p: Math.max(1, Math.round(steps * TICKS)) }; };
/** Makes the end of this hit longer (over 1) or shorter. */
const ringOut = (times: number) => ({ fx2c: fx("E"), fx2p: Math.max(0, Math.min(255, Math.round(128 + 32 * Math.log2(times)))) });
type Curve = [number, number][];
/** A value that moves in straight lines between [bar, value] points. */
const curve = (points: Curve) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};
const between = (lo: number, hi: number, x: number) => lo + (hi - lo) * Math.max(0, Math.min(1, x));
const sine = (b: number, period: number, phase = 0) => Math.sin(2 * Math.PI * (b / period + phase));

// ------------------------------------------------------------------ the one knob

/** 0 is closed and dry, 1 is the peak. It falls back in the contrast (65-80), jumps at 81, and is at its highest in 97-112. */
const OPEN: Curve = [[1, 0.05], [17, 0.22], [33, 0.42], [49, 0.52], [64, 0.58], [65, 0.36], [76, 0.3], [80, 0.5], [81, 0.82], [97, 1], [112, 1], [113, 0.62], [129, 0.4], [145, 0.15], [152, 0.05]];
const open = curve(OPEN);

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
/** Write a cell at a row of the song, from 0. */
const writeRow = (row: number, ch: number, cell: Partial<Cell>) => { if (row >= 0 && row < BARS * 16) put(patterns[Math.floor(row / 64)], row % 64, ch, cell); };
/** Write a cell at a bar and step of the song. */
const write = (b: number, step: number, ch: number, cell: Partial<Cell>) => writeRow((b - 1) * 16 + step - 1, ch, cell);

// ------------------------------------------------------------------ harmony

type Chord = "Dm" | "Gm" | "Gm9" | "Em" | "Am";
/** Home is 16 bars: 8 of D minor 7, 4 of G minor 7 over D, 4 of D minor 7. The contrast stands on G, and comes home through A minor with no leading note. */
const chordAt = (b: number): Chord => inRange(b, 65, 72) ? "Gm9" : inRange(b, 73, 78) ? "Em" : inRange(b, 79, 80) ? "Am" : inRange(((b - 1) % 16) + 1, 9, 12) && b <= 144 ? "Gm" : "Dm";
/** The bars at which a chord starts. */
const CHANGES = Array.from({ length: BARS }, (_, i) => i + 1).filter((b) => b === 1 || chordAt(b) !== chordAt(b - 1));
/** The four held voices of each chord. The fourth is the third of D minor under the others (F3), so that the lead's long E4 has no F beside it. */
const PADS: Record<Chord, number[]> = { Dm: [50, 57, 60, 53], Gm: [50, 55, 58, 62], Gm9: [50, 55, 58, 69], Em: [52, 55, 58, 62], Am: [52, 57, 60, 62] };
/** The dub chord: its lowest note, and the others in semitones over it. None has a major third over its lowest note. On D and on G it is the same shape, a tone apart. */
const STABS: Record<Chord, [number, number[]]> = { Dm: [57, [0, 7, 10]], Gm: [55, [0, 7, 10]], Gm9: [55, [0, 7, 10]], Em: [55, [0, 3, 9]], Am: [57, [0, 5, 7]] };
const CHORD_SLOT: Record<Chord, number> = { Dm: 1, Gm: 2, Gm9: 2, Em: 3, Am: 4 };
/** The root of the bass, as a note of the sub. The bass is an octave lower. */
const rootAt = (b: number) => inRange(b, 65, 78) ? 43 : inRange(b, 79, 80) ? 45 : 38;

// ------------------------------------------------------------------ sections

const drumsOn = (b: number) => inRange(b, 17, 64) || inRange(b, 81, 136);
const peak = (b: number) => inRange(b, 81, 112);
const contrast = (b: number) => inRange(b, 65, 80);

// ------------------------------------------------------------------ drums

/** [step, dB] for two bars. */
type Hits = [number, number][][];
const KICKS: Hits = [[[1, 0], [7, -3], [11, -1]], [[1, 0], [4, -4], [11, -1]]];
/** From 129 the kick thins. */
const KICKS_THIN: Hits = [[[1, 0], [11, -3]], [[1, 0]]];
const SNARES: Hits = [[[5, -1], [13, 0]], [[5, -1], [13, 0], [16, -11]]];
const TICKS_16 = [-3, -12, -6, -99, -4, -11, -99, -8, -2, -12, -99, -9, -4, -99, -6, -10];
const HATS: Hits = [[[3, -2], [7, -6], [11, 0], [15, -4]], [[3, -3], [9, -7], [11, 0], [14, -5]]];
const SPRAYS: Hits = [[[3, -4], [15, 0]], [[7, -2], [15, -1]]];
const RIMS: Hits = [[[4, -2], [10, 0], [15, -8]], [[7, 0], [10, -6], [14, -2]]];
const TOMS: Hits = [[[14, -3]], [[8, -6], [14, 0], [16, -5]]];
const hits = (h: Hits, b: number, ch: number, inst: number, len: number, note = 60, micro = 0) => { for (const [s, v] of h[(b - 1) % 2]) write(b, s, ch, { note, inst, vol: dbv(v), micro: s % 2 ? 0 : micro, ...gate(len) }); };
const drums = (b: number) => {
  // A rim alone before the drums, and in the contrast.
  if (inRange(b, 9, 16) || inRange(b, 33, 64) || inRange(b, 69, 144)) hits(RIMS, b, RIM, I_RIM, 2.4, 60, 5);
  if (inRange(b, 61, 80) || inRange(b, 137, 144)) { if (b % 2) write(b, 11, TICK, { note: 60, inst: I_TICK, vol: dbv(-4), ...gate(0.9) }); }
  if (!drumsOn(b)) return;
  const turn = b % 8 === 0, last = b === 64 || b === 112;
  // The kick: the last bar before a large change has only its first beat.
  for (const [s, v] of (b >= 129 ? KICKS_THIN : KICKS)[(b - 1) % 2]) if (!(last && s > 1) && !(turn && s === 4)) write(b, s, KICK, { note: 31, inst: I_KICK, vol: dbv(v), ...gate(3.8) });
  if (turn && b < 129 && !last) write(b, 15, KICK, { note: 31, inst: I_KICK, vol: dbv(-5), ...gate(2) });
  if (inRange(b, 33, 64) || inRange(b, 81, 120)) hits(SNARES, b, SNARE, I_SNARE, 2.6);
  for (let i = 0; i < 16; i++) if (TICKS_16[i] > -50 && !(b < 25 && i % 2)) write(b, i + 1, TICK, { note: 60, inst: I_TICK, vol: dbv(TICKS_16[i] - (b % 2 || i !== 8 ? 0 : 4)), micro: i % 2 ? 6 : 0, ...gate(0.9) });
  if ((inRange(b, 41, 64) || inRange(b, 81, 128)) && !turn) hits(HATS, b, HAT, I_HAT, 1.8, 60, 4);
  if (inRange(b, 89, 112) && !turn) hits(SPRAYS, b, SPRAY, I_SPRAY, 2.4);
  // A fall of toms into every 16 bars of the full parts, in place of the tom's own pattern.
  const fall = b % 16 === 0 && (inRange(b, 33, 64) || peak(b));
  if ((inRange(b, 33, 64) || inRange(b, 81, 128)) && !fall) hits(TOMS, b, TOM, I_TOM, 2.8, 60);
  if (fall) [[10, 62, -4], [12, 60, -2], [13, 58, -5], [15, 57, 0]].forEach(([s, n, v]) => write(b, s, TOM, { note: n, inst: I_TOM, vol: dbv(v), ...gate(2.8) }));
};

/** A rise of noise into each large change, and a low ping just after it. */
const RISES = [16, 32, 64, 80, 112], PINGS: [number, number][] = [[1, -4], [33, -5], [65, 0], [81, -1], [113, 0], [137, -3], [145, -4]];
const accents = (b: number) => {
  if (RISES.includes(b)) write(b, 9, ACCENT, { note: 60, inst: I_RISE, vol: dbv(b === 80 ? -10 : -14), ...gate(8) });
  for (const [x, v] of PINGS) if (x === b) write(b, 6, ACCENT, { note: rootAt(b) + 12, inst: I_PING, vol: dbv(v), ...gate(16) });
};
const AIR_ON = [[1, 34], [63, 82], [111, 116], [127, 152]];
const air = (b: number) => { for (const [from, to] of AIR_ON) { if (b === from) write(b, 1, AIR, { note: 60, inst: I_AIR, vol: 64 }); if (b === to) write(b, b === BARS ? 9 : 16, AIR, { note: NOTE_OFF }); } };

// ------------------------------------------------------------------ bass

/** Two bars: [step, semitones over the root, length]. */
const BASS_LINE: [number, number, number][][] = [[[1, 0, 3.4], [7, 0, 2], [11, -2, 1.6], [14, 0, 2.2]], [[1, 0, 3.4], [8, 7, 1.5], [11, 0, 3], [15, 3, 1.5]]];
/** The contrast: one long note, and two that lead back to it. */
const BASS_HELD: [number, number, number][][] = [[[1, 0, 20]], [[9, 3, 3.6], [13, 2, 3.6]]];
const bass = (b: number) => {
  if (!inRange(b, 25, 128)) return;
  const held = contrast(b) || b >= 121, root = rootAt(b);
  // Bars 79 and 80 stand on A: one long note each.
  for (const [s, up, len] of inRange(b, 79, 80) ? [[1, 0, 14]] : (held ? BASS_HELD : BASS_LINE)[(b - 1) % 2]) {
    if (!held || !inRange(b, 65, 68)) write(b, s, BASS, { note: root - 12 + up, inst: I_BASS, vol: dbv(up ? -2 : 0), ...gate(len) });
    write(b, s, SUB, { note: root + up, inst: I_SUB, vol: dbv(up ? -2 : 0), ...gate(len * 0.95) });
  }
};

// ------------------------------------------------------------------ the loop

const PHRASE = 20;
/** The steps of the loop, the OPEN at which each starts to sound, and its accent. The first three are the first three drops of the song. */
const SLOTS: [number, number, number][] = [[0, 0, 1], [3, 0.2, 0.45], [5, 0.38, 0.6], [8, 0, 0.7], [10, 0.2, 0.9], [13, 0.38, 0.4], [15, 0, 0.8], [18, 0.12, 0.5]];
/** The notes of the eight slots over each chord, in the first and the second phrase of a pair. */
const LOOP: Record<Chord, number[][]> = {
  Dm: [[57, 60, 62, 55, 64, 62, 65, 57], [57, 60, 64, 55, 62, 65, 64, 53]],
  Gm: [[58, 62, 65, 55, 62, 60, 65, 57], [58, 60, 62, 55, 65, 62, 60, 57]],
  Gm9: [[58, 62, 65, 55, 62, 60, 65, 57], [58, 60, 62, 55, 65, 62, 60, 57]],
  Em: [[58, 62, 64, 55, 62, 64, 58, 52], [58, 64, 62, 55, 64, 62, 58, 55]],
  Am: [[57, 60, 62, 52, 64, 62, 60, 57], [57, 60, 64, 52, 62, 60, 64, 57]],
};
const loop = () => {
  const hand = new Rng(120);
  let turn = 0;
  for (let phrase = 0; phrase * PHRASE < BARS * 16; phrase++) SLOTS.forEach(([step, from, accent], i) => {
    const row = phrase * PHRASE + step, b = Math.floor(row / 16) + 1, loose = hand.gauss(), late = hand.gauss();
    if (b < 5 || b > 150) return;
    const o = open(b);
    if (o < from || (b > 144 && from > 0)) return;
    // Every fourth phrase one note falls out, another one each time.
    if (phrase % 4 === 3 && step === [8, 3, 15, 10, 5][(phrase >> 2) % 5]) return;
    // The accents turn slowly, each slot at its own time.
    const lean = accent * (1 + 0.3 * sine(phrase, 11, step / PHRASE)), ease = Math.min(1, (o - from) / 0.1 + (from ? 0.2 : 1));
    const level = between(-8, 0, lean) + 8 * (ease - 1) + loose * 0.7, note = LOOP[chordAt(b)][phrase % 2][i];
    const cell = { note, inst: lean + 0.5 * o > 0.95 ? I_LOOP_FIRM : I_LOOP_SOFT, vol: dbv(level), micro: Math.round(Math.max(-7, Math.min(7, late * 2.5))) };
    writeRow(row, turn++ % 2 ? LOOP_B : LOOP_A, { ...cell, ...gate(between(5, 3, o) * between(0.8, 1.15, accent)), ...ringOut(between(0.8, 1.5, o) * 2 ** (0.3 * sine(phrase, 9))) });
    // The shadow: the three first notes an octave lower, in the second half of the peak.
    if (!from && inRange(b, 97, 112)) writeRow(row + 2, SHADOW, { note: note - 12, inst: I_SHADOW, vol: dbv(-2 + 3 * (accent - 1)), ...gate(4) });
  });
};

// ------------------------------------------------------------------ the lead

/** A phrase of the tune: [bar of the phrase, step, note], then the bar and step of its end. The notes after the first slide. */
type Line = { notes: [number, number, number][]; end: [number, number] };
const X: Line = { notes: [[1, 5, 69], [2, 3, 72], [2, 7, 69], [2, 13, 67]], end: [3, 13] };
const Y: Line = { notes: [[1, 5, 65], [1, 13, 67], [2, 3, 64]], end: [3, 9] };
/** The same shape over the second chord, a step higher. */
const X_UP: Line = { notes: [[1, 5, 70], [2, 3, 74], [2, 7, 70], [2, 13, 69]], end: [3, 13] };
/** The answer that comes home, to D. */
const Y_HOME: Line = { notes: [[1, 5, 65], [1, 13, 67], [2, 3, 62]], end: [3, 11] };
/** The answer of the peak: it climbs, and stays on the fifth. */
const Y_OPEN: Line = { notes: [[1, 5, 65], [1, 13, 67], [2, 3, 69]], end: [4, 5] };
/** What is left of the tune at the end. */
const X_PIECE: Line = { notes: [[1, 5, 69], [2, 3, 72], [2, 7, 69]], end: [3, 5] };
const X_ONE: Line = { notes: [[1, 5, 69]], end: [2, 9] };
const TUNE: [number, Line, number][] = [[49, X, 0], [53, Y, -1], [57, X_UP, 0], [61, Y_HOME, -1], [73, X_ONE, -6], [81, X, 0], [85, Y, -1], [89, X_UP, 0], [93, Y_OPEN, 0], [97, X, -1], [109, Y_HOME, -2], [113, X_PIECE, -3], [121, X_ONE, -5], [129, X_ONE, -9]];
const lead = () => {
  for (const [at, line, v] of TUNE) {
    line.notes.forEach(([bar, step, note], i) => write(at + bar - 1, step, LEAD, i ? { note, fx1c: fx("N"), fx1p: 9 } : { note, inst: I_LEAD, vol: dbv(v) }));
    write(at + line.end[0] - 1, line.end[1], LEAD, { note: NOTE_OFF });
  }
};
/** Every note of the tune must belong to the scale of its chord. */
const SCALE: Record<Chord, number[]> = { Dm: [2, 4, 5, 7, 9, 0], Gm: [7, 9, 10, 0, 2, 5], Gm9: [7, 9, 10, 0, 2, 5], Em: [4, 7, 10, 2, 9], Am: [9, 0, 2, 4, 7] };
for (const [at, line] of TUNE) for (const [bar, , note] of line.notes) if (!SCALE[chordAt(at + bar - 1)].includes(note % 12)) throw new Error(`lead note ${note} in bar ${at + bar - 1} is not in ${chordAt(at + bar - 1)}`);
for (const [chord, two] of Object.entries(LOOP)) for (const n of two.flat()) if (!SCALE[chord as Chord].includes(n % 12) || n > 65) throw new Error(`loop note ${n} over ${chord}`);

// ------------------------------------------------------------------ chords

/** A short dub chord into the echo: [bar of 4, step, dB, dB of the throw]. */
const STAB_HITS = [[1, 7, 0, -2], [2, 12, -4, -6], [3, 7, -1, -3], [4, 4, -5, -1]];
const stabs = (b: number) => {
  const on = inRange(b, 33, 128), lone = [12, 24, 28, 68, 72, 76, 132, 140, 146].includes(b);
  for (const [bar, s, v, d] of STAB_HITS) if ((on && bar === ((b - 1) % 4) + 1 && (peak(b) || bar % 2)) || (lone && bar === 1))
    write(b, s, STAB, { note: STABS[chordAt(b)][0], inst: I_STAB, chord: CHORD_SLOT[chordAt(b)], flags: FLAG_SONG_CHORD, vol: dbv(lone ? -3 : v), ...gate(2.2), fx2c: fx("T"), fx2p: Math.round(255 * db(lone ? -0.5 : d)) });
};
/** Four held voices. Each moves to the next chord at its own time, in steps after the chord starts. A voice is struck again at every chord change and at least every 8 bars: its slow attack and release cross over, and playback that starts in the middle of the song finds it. */
const PAD_LATE = [9, 0, 21, 14];
/** Where the third voice leaves B flat for C, it moves at once and the second voice (G to A) follows, so that A and B flat are never held together. */
const late = (i: number, b: number) => { const up = b > 1 && PADS[chordAt(b - 1)][2] === 58 && PADS[chordAt(b)][2] === 60; return up && i === 2 ? 0 : up && i === 1 ? 12 : PAD_LATE[i]; };
const pads = () => {
  [PAD_1, PAD_2, PAD_3, PAD_4].forEach((ch, i) => {
    for (let start = 1; start <= 145; start++) if (CHANGES.includes(start) || start % 8 === 1) writeRow((start - 1) * 16 + (start === 1 ? i * 8 : late(i, start)), ch, { note: PADS[chordAt(start)][i], inst: I_PAD, vol: 64 });
    writeRow(BARS * 16 - 12, ch, { note: NOTE_OFF });
  });
};

// ------------------------------------------------------------------ levels and slow changes

const VOL: Record<number, number> = {
  [KICK]: 0.9, [SNARE]: 0.4, [TICK]: 1.0, [HAT]: 1.5, [SPRAY]: 0.55, [TOM]: 0.5, [RIM]: 1.3, [BASS]: 1.2, [SUB]: 0.5, [LOOP_A]: 1.05, [LOOP_B]: 1.05, [SHADOW]: 0.6,
  [LEAD]: 1.0, [STAB]: 0.8, [PAD_1]: 1.5, [PAD_2]: 1.5, [PAD_3]: 1.5, [PAD_4]: 1.5, [ACCENT]: 0.5, [AIR]: 0.5,
};
/** The chords are in front at the start, in the contrast and at the end, and make room for the drums and the tune. */
const PAD_DB: Curve = [[1, -14], [5, -4], [16, -1], [17, -3], [33, -6], [49, -7], [64, -7], [65, 0], [80, 0], [81, -6], [112, -5], [113, -2], [129, -1], [137, 0], [146, 0], [152, -14]];
const AIR_DB: Curve = [[1, -2], [16, 0], [24, -6], [34, -14], [62, -14], [66, -1], [80, 0], [82, -14], [110, -14], [113, -4], [116, -14], [127, -14], [137, -3], [152, 0]];
/** The kick and the low end are under their full level until the peak, so that the peak is the loudest part. */
const WEIGHT: Curve = [[1, -2], [80, -2], [81, 0], [112, 0], [113, -2], [152, -2]];

/** The song. It has no samples, so the kit is empty. */
export const plan = () => planKit(compose(), "copper-rain", {}, HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(CHANNEL_COUNT, INSTRUMENT_SLOTS);
  s.name = "Copper Rain";
  s.bpm = 120;
  s.ticksPerRow = TICKS;
  s.seed = 120;
  s.globals = newGlobals({
    masterGain: 1.42, masterDrive: 0.06, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.5, limiterReleaseMs: 30, duckDepth: 0,
    // A worn echo of three 16ths, which crosses the loop's groups of five.
    delayDivision: 2, delayFeedback: 0.6, delayReturn: 0.75, delayToReverb: 0.4, delayCrossfeed: 0.8, delayDrive: 0.35, delayWow: 0.4, delayFlutter: 0.2, delayLp: 1500, delayHp: 260,
    reverbModel: 1, reverbDecaySeconds: 4.5, reverbReturn: 0.85, reverbDampingHz: 2000, reverbHp: 200, reverbPredelay: 0.03, reverbModDepthMs: 0.9, reverbModRateHz: 0.13,
  });
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_KICK, INST_TYPE.kick, "kick", { gain: 1.25, tune: -0.3, pitchEnv: 27, pitchDecay: 0.024, click: 0.3, drive: 0.16, tone: 3000, knock: 0.2, knockHz: 680, knockDecay: 0.011, decay: 0.46, sustain: 0, release: 0.03, tailLevel: 0.3, tailDecay: 0.36 });
  ins(I_SNARE, INST_TYPE.hat, "noise snare", { gain: 1.4, attack: 0.002, decay: 0.17, sustain: 0, release: 0.05, hp: 1000, bp: 2000, bpQ: 1.5, metallic: 0 });
  ins(I_TICK, INST_TYPE.hat, "tick", { gain: 2, attack: 0.001, decay: 0.026, sustain: 0, release: 0.015, hp: 3600, bp: 5200, bpQ: 1.4, metallic: 0.08 });
  ins(I_HAT, INST_TYPE.hat, "hat", { gain: 1.5, attack: 0.001, decay: 0.07, sustain: 0, release: 0.03, hp: 5200, bp: 7600, bpQ: 1.3, metallic: 0.5 });
  ins(I_SPRAY, INST_TYPE.hat, "spray", { gain: 1, attack: 0.004, decay: 0.2, sustain: 0, release: 0.06, hp: 2800, bp: 4600, bpQ: 0.9, metallic: 0.12 });
  ins(I_TOM, INST_TYPE.kick, "low tom", { gain: 0.9, tune: -17, pitchEnv: 9, pitchDecay: 0.05, click: 0.05, drive: 0.2, tone: 900, decay: 0.24, sustain: 0, release: 0.04 });
  ins(I_RIM, INST_TYPE.rim, "rim", { gain: 1.2, decay: 0.07, sustain: 0, release: 0.03, tone1: 1150, tone2: 620, noise: 0.25, q: 11, body: 0.35, bodyDecay: 0.09, bodyHp: 300 });
  ins(I_BASS, INST_TYPE.stab, "bass", { gain: 1.3, oscMix: 0.45, pulseWidth: 0.42, detune: 9, spread: 0, unison: 2, filterCutoff: 220, filterRes: 0.45, filterEnv: 44, filterDecay: 0.14, attack: 0.006, decay: 2.2, sustain: 0.45, release: 0.03 });
  ins(I_SUB, INST_TYPE.sub, "sub", { gain: 0.9, harmonics: 0.1, harmonic2: 0.18, drive: 0.18, lp: 420, attack: 0.004, decay: 0.7, sustain: 0.75, release: 0.05, glide: 0.04 });
  const pluck = { gain: 2, oscMix: 0.85, pulseWidth: 0.46, unison: 2, detune: 7, spread: 0.5, phaseVariation: 1, driftCents: 5, driftRateHz: 0.4, noise: 0.1, noiseGain: 6, attack: 0.001, decay: 0.3, sustain: 0, release: 0.14, velocityToFilter: 8 };
  ins(I_LOOP_SOFT, INST_TYPE.stab, "loop soft", { ...pluck, filterCutoff: 240, filterRes: 0.55, filterEnv: 20, filterDecay: 0.07 });
  ins(I_LOOP_FIRM, INST_TYPE.stab, "loop firm", { ...pluck, filterCutoff: 310, filterRes: 0.66, filterEnv: 30, filterDecay: 0.11 });
  ins(I_SHADOW, INST_TYPE.stab, "shadow", { gain: 1.6, oscMix: 0.8, pulseWidth: 0.5, unison: 2, detune: 5, spread: 0.3, phaseVariation: 1, driftCents: 4, driftRateHz: 0.3, filterCutoff: 170, filterRes: 0.5, filterEnv: 26, filterDecay: 0.16, attack: 0.002, decay: 0.45, sustain: 0, release: 0.14 });
  // The lead: two slightly detuned pulses through a soft filter, which wander in pitch like a worn tape.
  ins(I_LEAD, INST_TYPE.stab, "lead", { gain: 1.2, oscMix: 0.7, pulseWidth: 0.34, unison: 2, detune: 8, spread: 0.25, phaseVariation: 1, driftCents: 8, driftRateHz: 0.35, filterCutoff: 520, filterRes: 0.3, filterEnv: 14, filterDecay: 0.5, attack: 0.05, decay: 1.4, sustain: 0.7, release: 0.5 });
  ins(I_STAB, INST_TYPE.stab, "dub chord", { gain: 2, oscMix: 0.35, pulseWidth: 0.4, unison: 4, detune: 14, spread: 0.7, phaseVariation: 1, driftCents: 5, driftRateHz: 0.4, noise: 0.25, noiseGain: 8, filterCutoff: 280, filterRes: 0.42, filterEnv: 28, filterDecay: 0.13, attack: 0.002, decay: 0.32, sustain: 0.05, release: 0.12 });
  ins(I_PAD, INST_TYPE.stab, "pad", { gain: 0.7, oscMix: 0.25, pulseWidth: 0.4, unison: 7, detune: 19, spread: 1, phaseVariation: 1, driftCents: 8, driftRateHz: 0.12, noise: 0.5, noiseGain: 10, filterCutoff: 1500, filterRes: 0.12, filterEnv: 0, attack: 2.4, decay: 1, sustain: 1, release: 3 });
  ins(I_RISE, INST_TYPE.hat, "rise", { gain: 1.2, attack: 1, decay: 0.05, sustain: 0, release: 0.03, hp: 1000, bp: 2300, bpQ: 1.8, metallic: 0 });
  ins(I_PING, INST_TYPE.membrane, "ping", { gain: 1, attack: 0.002, decay: 3.5, sustain: 0, release: 0.8, ratio2: 2.0, ratio3: 2.76, ratio4: 3.52, ratio5: 5.4, ratio6: 6.1, level2: 0.5, level3: 0.42, level4: 0.2, level5: 0.14, level6: 0.06, ring: 1.8, damping: 1.3, strike: 0.08, strikeTone: 1400 });
  ins(I_AIR, INST_TYPE.atmos, "air", { gain: 0.5, crackle: 0, hiss: 0, rain: 0.5, noiseModel: 1, noiseColor: -0.4, noiseHpHz: 180, noiseLpHz: 1500, noiseMotionHz: 0.16, noiseMotionOctaves: 0.9, width: 0.9, attack: 2, sustain: 1, release: 2.5 });
  const NAME: Record<number, string> = { 1: "A E G", 2: "G D F", 3: "G Bb E", 4: "A D E" };
  for (const chord of ["Dm", "Gm", "Em", "Am"] as const) s.chords[CHORD_SLOT[chord]] = { name: NAME[CHORD_SLOT[chord]], intervals: STABS[chord][1] };

  const c = (ch: number, inst: number, params: Record<string, number> = {}) => newChannel(NAMES[ch], { defaultInstrument: inst, volume: VOL[ch], ...params });
  /** Each held voice swells at its own slow rate. */
  const pad = (rate: number, depth: number, widthMs: number) => ({ lfoTarget: 4, lfoShape: 0, lfoRate: rate, lfoDepth: depth, reverbSend: 0.35, delaySend: 0.08, hpHz: 130, width: 1.2, widthHz: 180, widthMs });
  s.channels = padChannels([
    c(KICK, I_KICK), c(SNARE, I_SNARE, { hpHz: 180, reverbSend: 0.28, delaySend: 0.05 }), c(TICK, I_TICK, { pan: 0.14, cutoff: 5200, reverbSend: 0.05 }), c(HAT, I_HAT, { pan: -0.14, cutoff: 6500, reverbSend: 0.06 }),
    c(SPRAY, I_SPRAY, { pan: 0.2, cutoff: 4800, hpHz: 900, reverbSend: 0.18 }), c(TOM, I_TOM, { hpHz: 90, pan: -0.1, reverbSend: 0.18 }), c(RIM, I_RIM, { pan: 0.1, reverbSend: 0.1, delaySend: 0.12 }),
    c(BASS, I_BASS), c(SUB, I_SUB),
    c(LOOP_A, I_LOOP_SOFT, { pan: -0.3, hpHz: 90 }), c(LOOP_B, I_LOOP_SOFT, { pan: 0.3, hpHz: 90 }), c(SHADOW, I_SHADOW, { hpHz: 100, cutoff: 1400, reverbSend: 0.2 }),
    c(LEAD, I_LEAD, { hpHz: 200, cutoff: 1800, resonance: 0.15, reverbSend: 0.45, delaySend: 0.35, width: 0.4, widthHz: 400, widthMs: 15 }),
    c(STAB, I_STAB, { width: 0.6, widthHz: 200, widthMs: 12, hpHz: 160, reverbSend: 0.3, delaySend: 0.2 }),
    c(PAD_1, I_PAD, pad(0.061, 0.45, 17)), c(PAD_2, I_PAD, pad(0.097, 0.55, 13)), c(PAD_3, I_PAD, pad(0.131, 0.6, 11)), c(PAD_4, I_PAD, pad(0.079, 0.6, 15)),
    c(ACCENT, I_PING, { hpHz: 110, cutoff: 3200, reverbSend: 0.4, delaySend: 0.12 }), c(AIR, I_AIR),
  ], CHANNEL_COUNT);
  // The loops, the snare and the accent go through an old sampler, a little over half of it blended in (type 4, the bit crusher).
  for (const [n, bits, rate] of [["loop A", 6, 5200], ["loop B", 6, 5200], ["snare", 8, 9000], ["accent", 6, 4500]] as const) s.channels[NAMES.indexOf(n)].inserts[0] = newInsert(4, { bits, rate, mix: 0.55 });

  patterns.length = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern(`bar ${first}`, CHANNEL_COUNT));
  loop(); lead(); pads();
  for (let b = 1; b <= BARS; b++) for (const part of [drums, accents, air, bass, stabs]) part(b);
  s.patterns = [...patterns];
  s.order = patterns.map((_, i) => i);

  const songLane = barLanes(BARS), smooth = () => true;
  const lane = (ch: number, key: "volume" | "cutoff" | "reverbSend" | "delaySend" | "resonance" | "pan", value: (b: number) => number) => songLane(channelId(ch, CH[key]), chSpec(key), value, smooth);
  const LOOPS = [LOOP_A, LOOP_B], PAD_CH = [PAD_1, PAD_2, PAD_3, PAD_4];
  s.songLanes = [
    // OPEN: the loop's tone, echo, room and level. Slow sines of 7 and 11 bars move its filter and its resonance all the time, and the two sides do not agree.
    ...LOOPS.map((ch, i) => lane(ch, "cutoff", (b) => 520 * 2 ** (2.1 * open(b) + 0.25 * sine(b, 7, i / 4)))),
    ...LOOPS.map((ch, i) => lane(ch, "resonance", (b) => 0.3 + 0.18 * sine(b, 11, i / 3))),
    ...LOOPS.map((ch) => lane(ch, "delaySend", (b) => between(0.12, 0.4, open(b)) + (contrast(b) ? 0.15 : 0))),
    ...LOOPS.map((ch) => lane(ch, "reverbSend", (b) => between(0.5, 0.2, open(b)))),
    ...LOOPS.map((ch) => lane(ch, "volume", (b) => VOL[ch] * db(between(-5, 1.5, open(b)) + curve([[5, -8], [13, 0], [144, 0], [150, -8]])(b)))),
    // The chords: each voice opens and closes over its own number of bars, and crosses from side to side over another.
    ...PAD_CH.map((ch, i) => lane(ch, "cutoff", (b) => 420 * 2 ** (0.9 * sine(b, [7, 11, 13, 9][i], i / 4) + 0.9 * open(b)))),
    ...PAD_CH.map((ch, i) => lane(ch, "pan", (b) => 0.6 * sine(b, [17, 10, 14, 12][i], i / 4))),
    ...PAD_CH.map((ch) => lane(ch, "volume", (b) => VOL[ch] * db(curve(PAD_DB)(b)))),
    lane(LEAD, "cutoff", (b) => between(1300, 2300, open(b)) * 2 ** (0.15 * sine(b, 6))),
    lane(LEAD, "delaySend", (b) => 0.3 + 0.12 * sine(b, 10) + (b >= 113 ? 0.2 : 0)),
    lane(STAB, "volume", (b) => VOL[STAB] * db(between(-4, 0, open(b)))),
    lane(STAB, "cutoff", (b) => 1500 * 2 ** (0.9 * open(b) + 0.2 * sine(b, 5))),
    lane(TICK, "volume", (b) => VOL[TICK] * db(between(-5, 0, open(b)))),
    lane(KICK, "volume", (b) => VOL[KICK] * db(curve([[17, -4], [25, 0], [129, 0], [136, -4]])(b) + curve(WEIGHT)(b))),
    ...[BASS, SUB].map((ch) => lane(ch, "volume", (b) => VOL[ch] * db(curve(WEIGHT)(b) * 0.7 + curve([[25, -5], [33, 0], [121, 0], [128, -5]])(b)))),
    lane(AIR, "volume", (b) => VOL[AIR] * db(curve(AIR_DB)(b))),
    songLane(globalId(G.reverbDecaySeconds), gSpec("reverbDecaySeconds"), (b) => between(5.5, 3.2, open(b)) + (contrast(b) ? 1 : 0), smooth),
    songLane(globalId(G.delayFeedback), gSpec("delayFeedback"), (b) => 0.56 + 0.06 * sine(b, 13) + (drumsOn(b) ? 0 : 0.1), smooth),
    songLane(globalId(G.delayLp), gSpec("delayLp"), (b) => between(1200, 2200, open(b)), smooth),
  ];
  return s;
}
