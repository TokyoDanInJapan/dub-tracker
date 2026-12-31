// "Eleven Skins": 138 BPM, F minor that sinks to E, 199 bars. An original song, with no recorded audio in it: every sound is one of the app's synths.
// There is no tune and no chord progression. Five strokes on tuned skins turn in a cycle of 11 steps over a straight kick. The two meet on a downbeat once in
// 11 bars, and the whole form is built on those meetings: 18 turns of 11 bars, and nearly everything that enters, leaves or changes note does it at a meeting.
// From turn 8 a second drum plays the same cycle behind the first. It starts 2 steps behind, and at each meeting it falls one step further back.
// The skins keep their notes when the sub, the growl, the stab and the drone sink to E, so they rub against them.
//
// Bars from 1, steps are 16ths from 1. Turn (bars):
//   1 (1-11) drone, one stroke, two from 7 | 2 (12-22) three strokes | 3 (23-33) kick, all five strokes | 4 (34-44) sub, high skins in 7 | 5-6 (45-66) first full part: growl and hat, the stab from 56 |
//   7 (67-77) the ground sinks to E | 8-9 (78-99) no kick or sub: the second drum enters, the drone opens | 10-13 (100-143) the peak, a noise clap from 11, E in 12, no kick or sub in 131-132 |
//   14 (144-154) one stroke, kick, growl and high skins; no kick in 154 | 15-16 (155-176) both drums again, the most open part: a second stab, a louder growl, E in 16 |
//   17 (177-187) parts leave | 18 (188-198) no kick, and the cycle loses its strokes until one is left. Bar 199 is the last meeting: that one stroke, on the downbeat.
// In the last bar of each turn the kick leaves out its last beat, and a breath of noise leads into the meeting.
//
// PRESSURE is the one curve: it opens the skins, the drone and the growl, and feeds the echo and the room.
// - Skins, second skins, high skins: membrane models. The high ones turn in 7. The second drum is thinner, harder and on the other side.
// - Growl: one saw on a single low note in 16ths, through a filter close to whistling. Its accents are the skins' cycle, so it speaks with them.
// - Stab: F, G flat and C together, once in two cycles (22 steps), thrown into a dotted echo.
// - Drone: six saws and noise, F and C, breathing slowly. The kick pushes it down.
// - Kick, sub on the two 16ths before each beat, hats, clap of noise, breath, air: synths.
import { CH, G, INST_TYPE as T } from "../web/src/contract.gen.ts";
import { newInsert } from "../web/src/model/inserts.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { type Cell, emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Song } from "../web/src/model/song.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { toNorm } from "../web/src/model/music.ts";
import { chSpec, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import { type Kit, planKit } from "../tools/instruments/kit.ts";
import { HASHES } from "./samples/eleven-skins.ts";

const TURNS = 18, TURN = 11, BARS = TURNS * TURN, TICKS = 12, NOTE_OFF = 254;
type P = Record<string, number>;
type Curve = [bar: number, value: number][];
/** A value per bar, straight between the points. */
const curve = (points: Curve) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};
const mix = (lo: number, hi: number, x: number) => lo + (hi - lo) * x;
const open = (lo: number, hi: number, x: number) => lo * (hi / lo) ** x;

// ------------------------------------------------------------------ the plan

const PRESSURE = curve([[1, 0.02], [22, 0.24], [23, 0.18], [44, 0.38], [45, 0.42], [66, 0.58], [67, 0.5], [77, 0.4], [78, 0.46], [99, 0.92], [100, 0.86], [110, 0.7], [143, 0.92],
  [144, 0.8], [154, 1], [155, 0.92], [176, 1], [177, 0.68], [187, 0.4], [188, 0.36], [198, 0.05]]);
/** The turn a bar is in, from 1, and the bar inside it, from 1. */
const turnOf = (b: number) => Math.floor((b - 1) / TURN) + 1;
const barIn = (b: number) => ((b - 1) % TURN) + 1;
/** The turns that stand on E, a semitone under home. */
const LOW = new Set([7, 9, 12, 16]);
const kickOn = (b: number) => inRange(b, 23, 77) || (inRange(b, 100, 153) && !inRange(b, 131, 132)) || inRange(b, 155, 187);
const subOn = (b: number) => inRange(b, 34, 77) || (inRange(b, 100, 143) && !inRange(b, 131, 132)) || inRange(b, 155, 182);
/** The cycle: step from 0, note, level. ORDER says in which order its strokes come in, from the first. */
const CYCLE: [step: number, note: number, dB: number][] = [[0, 41, 0], [3, 48, -4], [5, 44, -2], [8, 41, -6], [9, 46, -3]];
const ORDER = [1, 3, 2, 5, 4];
const strokes = (b: number) => [b < 7 ? 1 : 2, b < 17 ? 2 : 3, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 1, 5, 5, 5, b < 191 ? 3 : b < 195 ? 2 : 1][turnOf(b) - 1];
/** How far the second drum is behind the first, in steps, or null while it is silent. At 3, 5, 6 and 8 the two share three strokes, an octave apart. At 4 and 7 they share one. */
const behind = (b: number) => ({ 8: 2, 9: 3, 10: 4, 11: 5, 12: 6, 13: 7, 15: 8, 16: 9 })[turnOf(b)] ?? null;

// ------------------------------------------------------------------ the parts

interface Part { type: number; ins: P; ch: P; fx?: [number, P][]; move?: Partial<Record<keyof typeof CH, (b: number) => number>> }
const SKIN: P = { gain: 1.15, sustain: 1, decay: 1, release: 0.2, ring: 0.32, damping: 1.1, strike: 0.25, strikeTone: 1600, pitchStart: 3, pitchEnd: 0, pitchTime: 0.03 };
const PARTS = {
  "kick": { type: T.kick, ins: { gain: 1.3, pitchEnv: 28, pitchDecay: 0.022, click: 0.25, drive: 0.3, tone: 1800, decay: 0.28, sustain: 0, release: 0.03, knock: 0.2, knockHz: 480 }, ch: { volume: 0.72 } },
  "sub": { type: T.sub, ins: { gain: 0.9, harmonics: 0.12, harmonic2: 0.15, drive: 0.25, lp: 400, attack: 0.005, decay: 0.2, sustain: 0.6, release: 0.06, glide: 0 }, ch: { volume: 0.42 } },
  "skins": { type: T.membrane, ins: { ...SKIN, strike: 0.8, strikeTone: 6000, ratio5: 4.2, ratio6: 6.1, damping: 0.7 }, ch: { volume: 1.2, pan: -0.18, hpHz: 90, drive: 0.5, delaySend: 0.12 },
    move: { cutoff: (b) => open(220, 4500, PRESSURE(b)), reverbSend: (b) => (turnOf(b) === 8 || turnOf(b) === 9 ? 0.42 : mix(0.4, 0.18, Math.min(1, b / 34))) } },
  "second skins": { type: T.membrane, ins: { ...SKIN, ring: 0.2, release: 0.08, damping: 0.8, strike: 0.45, strikeTone: 2400, ratio2: 1.42, ratio3: 1.9 }, ch: { volume: 1.45, pan: 0.32, hpHz: 150, drive: 0.35, delaySend: 0.2, reverbSend: 0.26 },
    move: { cutoff: (b) => open(500, 7000, PRESSURE(b)) } },
  "high skins": { type: T.membrane, ins: { ...SKIN, ring: 0.16, strike: 0.4, strikeTone: 2600, gain: 1.6 }, ch: { volume: 1.4, pan: 0.45, hpHz: 180, delaySend: 0.3, reverbSend: 0.3 } },
  "growl": { type: T.stab, ins: { gain: 2, oscMix: 0, detune: 0, spread: 0, filterCutoff: 170, filterRes: 0.82, filterEnv: 14, filterDecay: 0.07, velocityToFilter: 34, attack: 0.002, decay: 0.12, sustain: 0.3, release: 0.03 },
    ch: { volume: 0.8, pan: 0, hpHz: 95, drive: 0.5, delaySend: 0.06, reverbSend: 0.08 }, move: { cutoff: (b) => open(350, 5200, PRESSURE(b)), volume: (b) => mix(0.5, 1.15, PRESSURE(b)) * (inRange(b, 144, 176) ? 1.28 : 1) } },
  "stab": { type: T.stab, ins: { gain: 2, oscMix: 0.2, unison: 4, detune: 14, spread: 0.8, filterCutoff: 420, filterRes: 0.4, filterEnv: 26, filterDecay: 0.09, attack: 0.002, decay: 0.26, sustain: 0, release: 0.12, noise: 0.15 },
    ch: { volume: 1.4, pan: -0.3, hpHz: 220, reverbSend: 0.35 }, move: { delaySend: (b) => mix(0.35, 0.75, PRESSURE(b)), cutoff: (b) => open(900, 5000, PRESSURE(b)) } },
  "drone": { type: T.stab, ins: { gain: 0.7, oscMix: 0.4, unison: 6, detune: 15, spread: 1, phaseVariation: 1, driftCents: 8, driftRateHz: 0.2, noise: 0.5, noiseGain: 10, filterCutoff: 700, filterRes: 0.45, filterEnv: 0, attack: 1.5, decay: 1, sustain: 1, release: 2.5 },
    ch: { volume: 1.1, hpHz: 110, reverbSend: 0.3, lfoTarget: 0, lfoShape: 0, lfoRate: 0.11, lfoDepth: 0.35 }, fx: [[2, { threshold: -26, ratio: 3, attack: 0.003, release: 0.09, makeup: 3, source: 1 }]],
    move: { cutoff: (b) => open(380, 3600, PRESSURE(b)),
      // Far away at first, in front in the break, and behind the drums the rest of the time.
      volume: curve([[1, 0.45], [22, 0.75], [23, 0.7], [66, 0.8], [77, 0.9], [78, 0.75], [99, 1.15], [100, 1], [104, 0.7], [143, 0.8], [144, 0.6], [155, 0.8], [176, 0.95], [188, 0.8], [198, 0.35]]) } },
  "hat": { type: T.hat, ins: { gain: 1.8, attack: 0.001, decay: 0.035, sustain: 0, release: 0.02, hp: 4500, bp: 6500, bpQ: 1.2, metallic: 0.3 }, ch: { volume: 0.52, pan: 0.1, reverbSend: 0.05 } },
  "clap": { type: T.rim, ins: { gain: 1.5, tone1: 900, tone2: 1350, noise: 0.8, q: 2, body: 0.8, bodyDecay: 0.09, bodyHp: 900, attack: 0.001, decay: 0.2, sustain: 0, release: 0.05 }, ch: { volume: 0.4, pan: -0.08, reverbSend: 0.3, delaySend: 0.08, cutoff: 6500 } },
  "breath": { type: T.stab, ins: { gain: 1.8, oscMix: 0, noise: 1, noiseGain: 14, filterCutoff: 300, filterRes: 0.3, filterEnv: 0, filterSweep: 44, filterSweepDelay: 0, filterSweepTime: 1.6, attack: 1.4, decay: 0.1, sustain: 1, release: 0.05, chordLevel1: 0 },
    ch: { volume: 0.5, hpHz: 400, reverbSend: 0.4, width: 0.7 } },
  "air": { type: T.atmos, ins: { gain: 0.6, crackle: 0, hiss: 0, rain: 0.4, noiseModel: 1, noiseColor: -0.4, noiseHpHz: 200, noiseLpHz: 2400, noiseMotionHz: 0.09, noiseMotionOctaves: 1, width: 1, attack: 2, sustain: 1, release: 3 }, ch: { volume: 1.0 } },
} satisfies Record<string, Part>;
type Name = keyof typeof PARTS;
const NAMES = Object.keys(PARTS) as Name[], ch = (n: Name) => NAMES.indexOf(n);
const GLOBALS: P = { masterGain: 1.4, masterDrive: 0.1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.8, limiterReleaseMs: 40, duckDepth: 0, delayCrossfeed: 0.8, delayHp: 280, delayDivision: 2, delayWow: 0.3,
  delayReturn: 0.7, delayToReverb: 0.5, reverbModel: 1, reverbHp: 200, reverbDampingHz: 2000, reverbReturn: 0.9 };
const GLOBAL_MOVES: Record<string, (b: number) => number> = {
  delayFeedback: (b) => mix(0.45, 0.72, PRESSURE(b)),
  delayLp: (b) => open(1100, 3000, PRESSURE(b)),
  reverbDecaySeconds: (b) => (inRange(b, 78, 99) ? mix(5, 9, (b - 78) / 21) : b >= 188 ? 7 : 4),
};

// ------------------------------------------------------------------ the song
// Each turn is three patterns, of 4, 4 and 3 bars.

const place = (b: number) => ({ entry: (turnOf(b) - 1) * 3 + Math.floor((barIn(b) - 1) / 4), row: ((barIn(b) - 1) % 4) * 16 });
const gate = (steps: number): Partial<Cell> => ({ fx1c: fx("G"), fx1p: Math.round(steps * TICKS) });
const chordOf = (i: number): Partial<Cell> => ({ chord: i, flags: FLAG_SONG_CHORD });
/** A small change of level that is the same in every build. */
const human = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return (x - Math.floor(x) - 0.5) * 2.4; };

function compose(): Song {
  const s = emptySong(NAMES.length, 16);
  Object.assign(s, { name: "Eleven Skins", bpm: 138, ticksPerRow: TICKS, swing: 0, seed: 11 });
  s.globals = newGlobals(GLOBALS);
  s.chords[1] = { name: "fifth", intervals: [0, 7, 12] };
  s.chords[2] = { name: "cluster", intervals: [0, 1, 7] };
  NAMES.forEach((n, i) => { s.instruments[i] = newInstrument(PARTS[n].type, n, PARTS[n].ins); });
  s.channels = padChannels(NAMES.map((n, i) => newChannel(n, { defaultInstrument: i + 1, ...PARTS[n].ch })), NAMES.length);
  NAMES.forEach((n, i) => (PARTS[n] as Part).fx?.forEach(([type, params], slot) => { s.channels[i].inserts[slot] = newInsert(type, params); }));
  s.patterns = Array.from({ length: TURNS * 3 }, (_, i) => ({ ...newPattern(`turn ${Math.floor(i / 3) + 1}${"abc"[i % 3]}`, NAMES.length), ...(i % 3 === 2 ? { rows: 48 } : {}) }));
  s.patterns.push({ ...newPattern("last meeting", NAMES.length), rows: 32 });
  s.order = s.patterns.map((_, i) => i);

  const w = (part: Name, b: number, step: number, note: number, dB = 0, cell: Partial<Cell> = {}) => {
    const at = place(b);
    put(s.patterns[at.entry], at.row + step - 1, ch(part), { note, inst: ch(part) + 1, vol: dbv(dB), ...cell });
  };
  const off = (part: Name, b: number, step = 1) => { const at = place(b); put(s.patterns[at.entry], at.row + step - 1, ch(part), { note: NOTE_OFF }); };

  w("air", 1, 1, 60);
  for (let b = 1; b <= BARS; b++) {
    const turn = turnOf(b), bar = barIn(b), last = bar === TURN, p = PRESSURE(b), low = LOW.has(turn) ? 1 : 0;
    // The drone is struck again only where its note changes, and fades at the end.
    if (bar === 1 && (turn === 1 || low !== (LOW.has(turn - 1) ? 1 : 0))) w("drone", b, 1, 41 - low, 0, chordOf(1));
    if (last) { w("breath", b, 1, 60, mix(-9, 0, p)); off("breath", turn * TURN + 1); }
    for (let st = 1; st <= 16; st++) {
      const r = (b - 1) * 16 + st - 1, c = r % 11, round = Math.floor(r / 11);
      // The first drum. In every fourth round its last two strokes change places.
      const swap = round % 4 === 3 && turn > 4;
      const hit = CYCLE.findIndex(([x]) => x === c);
      if (hit >= 0 && ORDER[hit] <= strokes(b)) {
        const from = swap && hit >= 3 ? CYCLE[7 - hit] : CYCLE[hit];
        w("skins", b, st, from[1], from[2] + human(r));
      }
      // The second drum: the same cycle, further behind in each turn. It enters stroke by stroke.
      const lag = behind(b);
      if (lag !== null) {
        const hit2 = CYCLE.findIndex(([x]) => x === (c - lag + 11) % 11), count = turn === 8 ? Math.min(5, 1 + Math.floor(bar / 2)) : 5;
        if (hit2 >= 0 && ORDER[hit2] <= count) w("second skins", b, st, CYCLE[hit2][1] + 12, CYCLE[hit2][2] - 2 + human(r + 5000));
      }
      if (turn >= 4 && turn <= 17 && turn !== 7 && r % 7 === 4 && !(turn === 17 && bar > 6)) w("high skins", b, st, [60, 56, 58][Math.floor(r / 7) % 3], (r % 2 ? -3 : -7) + (turn === 14 ? 1 : 0));

      if (kickOn(b) && st % 4 === 1 && !(last && st === 13)) w("kick", b, st, 32);
      if (subOn(b) && (st % 4 === 3 || st % 4 === 0) && !(last && st > 12)) w("sub", b, st, 29 - low, st % 4 === 3 ? 0 : -4, gate(0.9));
      if ((inRange(turn, 5, 6) || inRange(turn, 10, 17)) && !(turn === 17 && bar > 7)) {
        const wide = turn >= 11 && turn <= 16;
        if (st % 4 === 3) w("hat", b, st, 60, 0); else if (wide || st % 4 === 1) w("hat", b, st, 60, -10 + human(r));
      }
      if ((inRange(turn, 11, 13) || inRange(turn, 15, 16)) && (st === 5 || st === 13) && !(last && st === 13)) w("clap", b, st, 60, st === 5 ? -1 : 0);
      // The growl speaks the cycle: loud on its strokes, low between them, silent on the kick.
      if ((inRange(turn, 5, 7) || inRange(turn, 9, 16) || (turn === 17 && bar < 9)) && st % 4 !== 1) {
        const accent = hit >= 0 ? CYCLE[hit][2] / 2 : -13;
        if (turn !== 9 || bar > 5 || hit >= 0) w("growl", b, st, 41 - low, accent, gate(hit >= 0 ? 0.9 : 0.5));
      }
      if (((b >= 56 && turn <= 13 && turn !== 8) || inRange(turn, 15, 17)) && r % 22 === 8) w("stab", b, st, 53 - low, mix(-5, 0, p), chordOf(2));
      if (inRange(turn, 15, 16) && r % 22 === 19) w("stab", b, st, 65 - low, -4, chordOf(2));
    }
  }

  // The meeting after the last turn.
  w("skins", BARS + 1, 1, 41, 0);
  off("drone", BARS + 1);

  const lane = (target: number, spec: Parameters<typeof toNorm>[0], value: (b: number) => number) => {
    const points: { pos: number; value: number }[] = [];
    for (let b = 1; b <= BARS + 1; b++) {
      const at = place(b);
      points.push({ pos: at.entry * 64 + at.row, value: toNorm(spec, value(b)) });
      // At a meeting the change is a step: hold the old value to the last row of the turn.
      if (barIn(b) === TURN) points.push({ pos: at.entry * 64 + at.row + 15, value: toNorm(spec, value(b)) });
    }
    return { target, interp: (spec.automation === "step" ? 0 : 1) as 0 | 1, points };
  };
  s.songLanes = [
    ...NAMES.flatMap((n, i) => Object.entries((PARTS[n] as Part).move ?? {}).map(([key, v]) => lane(channelId(i, CH[key as keyof typeof CH]), chSpec(key), v!))),
    ...Object.entries(GLOBAL_MOVES).map(([key, v]) => lane(globalId(G[key as keyof typeof G]), gSpec(key), v)),
  ];
  return s;
}

/** The song: every sound is a synth, so there are no samples to make. The empty kit keeps the file in the same form as the others. */
const kit = (): Kit => ({});
export const plan = () => planKit(compose(), "eleven-skins", kit(), HASHES);
export const make = (): Song => plan().song;
