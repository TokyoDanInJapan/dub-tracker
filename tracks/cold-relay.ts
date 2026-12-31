// "Cold Relay": 174 BPM in half time, F minor with a flat second, 240 bars. An original song: a ritual for tuned toms, a frame drum, a sub and a drone.
// No strings and no chord instrument: two drones, which together make F minor only in the peak. The drums carry the tune.
//
// The motif is a phrase of 4 bars on three toms (F, A flat, C), grouped in threes against the bar: a call, and an answer that ends on a semitone down, G flat to F.
// The sub plays that semitone with the toms. A lone synth voice has the same step the other way up, C to D flat and back.
// A frame drum turns in fives against it all, a tick in sevens, and a drone on F and C beats slowly and opens over the whole song.
// Three times the drums and the sub fall away: bar 96, the second half of bar 160, and bar 208. The drone, the frame drum and the room carry on through them.
//
// Steps are 16ths from 1, bars from 1.
//   1-16 drone, the frame drum from far | 17-32 the call | 33-48 call and answer, the sub | 49-95 kick, sub and rim: first full section (the G flat from 65) | 96 breath |
//   97-128 no kick: the drone opens, the toms fall slowly | 129-159 the kick in dotted quarters | 160 half a bar of breath | 161-207 peak (more toms and a clap from 177) | 208 breath |
//   209-224 the answer alone | 225-240 drone, and the call's first three notes.
//
// Recorded (CC0, tools/instruments): a 14-inch tom with a soft mallet, tuned. Everything else is the app's synths.
import { CH, G, INST_TYPE } from "../web/src/contract.gen.ts";
import { FLAG_SONG_CHORD } from "../web/src/model/songChords.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { type Cell, emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Pattern, type Song } from "../web/src/model/song.ts";
import { barLanes, chSpec, db, dbv, fx, gSpec, inRange, put } from "../web/src/model/songKit.ts";
import { finish, midiHz, room, warm } from "../tools/instruments/dsp.ts";
import { type Kit, planKit } from "../tools/instruments/kit.ts";
import { malletTom } from "../tools/instruments/recorded.ts";
import { HASHES } from "./samples/cold-relay.ts";

const BPM = 174, BARS = 240, TICKS = 12, NOTE_OFF = 254, INSTRUMENT_SLOTS = 16;
/** The channels in order, with their levels. */
const LEVEL = {
  "kick": 1.2, "sub": 0.8, "growl": 1.35, "tom 1": 1.15, "tom 2": 1.15, "frame drum": 1.3, "rim": 1.5, "clap": 0.4, "tick": 1.25,
  "drone": 0.8, "drone high": 0.5, "voice": 0.68, "air": 0.5,
};
type Name = keyof typeof LEVEL;
const NAMES = Object.keys(LEVEL) as Name[], ch = (n: Name) => NAMES.indexOf(n);
const [I_KICK, I_SUB, I_GROWL, I_TOM, I_FRAME, I_RIM, I_CLAP, I_TICK, I_DRONE_SLOW, I_DRONE, I_HIGH, I_VOICE, I_AIR] = Array.from({ length: 13 }, (_, i) => i + 1);
const F1 = 29, Gb1 = 30, Ab1 = 32, F2 = 41, Gb2 = 42, Ab2 = 44, C3 = 48, Eb3 = 51, F3 = 53, Ab3 = 56, C4 = 60, Db4 = 61;

const any = (b: number, ...ranges: [number, number][]) => ranges.some(([a, z]) => inRange(b, a, z));
/** Bar 1 to n of a cycle of n bars. */
const of = (b: number, n: number) => ((b - 1) % n) + 1;
type Points = [bar: number, value: number][];
/** A value that moves in straight lines between points. */
const curve = (points: Points) => (b: number) => {
  const i = points.findLastIndex(([x]) => x <= b), [x0, y0] = points[Math.max(0, i)], next = points[i + 1];
  return i < 0 || !next ? y0 : y0 + ((next[1] - y0) * (b - x0)) / (next[0] - x0);
};

// ------------------------------------------------------------------ sections

const SECTIONS: [number, string][] = [[1, "drone"], [17, "the call"], [33, "call and answer"], [49, "first full"], [65, "the flat second"], [93, "into the breath"], [97, "open"], [129, "dotted kick"], [157, "into the breath"],
  [161, "peak"], [205, "into the breath"], [209, "the answer alone"], [225, "drone"]];
/** The bars without drums and sub, and the bar whose second half has none. */
const BREATHS = [96, 208], HALF = 160;
/** These play on through a breath. Everything else rings out. */
const CARRIES: Name[] = ["drone", "drone high", "frame drum", "air"];
/** The last step that the others play in a bar. */
const lastStep = (b: number) => (BREATHS.includes(b) ? 0 : b === HALF ? 8 : 16);
const full = (b: number) => inRange(b, 49, 95), open = (b: number) => inRange(b, 97, 128), dotted = (b: number) => inRange(b, 129, 160), peak = (b: number) => inRange(b, 161, 207), alone = (b: number) => inRange(b, 209, 224);
/** From here the answer ends on G flat. */
const FLAT = 65;

// ------------------------------------------------------------------ the song as one long grid

const patterns: Pattern[] = [];
const writeRow = (row: number, n: Name, cell: Partial<Cell>) => {
  const b = (row >> 4) + 1, step = (row & 15) + 1;
  // In a breath, a drum or bass note that would start there is left out, and a note off stays.
  if (row < 0 || row >= BARS * 16 || (step > lastStep(b) && cell.note !== NOTE_OFF && !CARRIES.includes(n))) return;
  put(patterns[row >> 6], row & 63, ch(n), cell);
};
const at = (b: number, step: number, n: Name, cell: Partial<Cell>) => writeRow((b - 1) * 16 + step - 1, n, cell);
const off = (b: number, step: number, n: Name) => at(b, step, n, { note: NOTE_OFF });
/** A note of `steps` steps: by a gate, or when it is too long for one, by a note off. */
const hold = (b: number, step: number, n: Name, cell: Partial<Cell>, steps: number) => {
  const ticks = Math.round(steps * TICKS);
  if (ticks <= 255) at(b, step, n, { ...cell, fx1c: fx("G"), fx1p: Math.max(1, ticks) });
  else { at(b, step, n, cell); writeRow((b - 1) * 16 + step - 1 + Math.round(steps), n, { note: NOTE_OFF }); }
};
/** Glide the held voice to this note. */
const slideTo = (b: number, step: number, n: Name, note: number, steps: number) => at(b, step, n, { note, fx1c: fx("N"), fx1p: Math.max(1, Math.round(steps * TICKS)) });
/** Makes the end of this hit longer (over 1) or shorter. */
const ringOut = (times: number) => ({ fx2c: fx("E"), fx2p: Math.max(0, Math.min(255, Math.round(128 + 32 * Math.log2(times)))) });

// ------------------------------------------------------------------ kick, rim, sub

/** The kick in the dotted section: every 6 steps from bar 129 on, without a break. It meets the first beat every 3 bars, and the toms' phrase has 4. */
const dottedKick = (b: number, s: number) => ((b - 129) * 16 + s - 1) % 6 === 0;
/** [step, dB] of the kick in a bar. */
const kicksIn = (b: number): [number, number][] =>
  full(b) || peak(b) ? (b % 2 ? [[1, 0]] : [[1, 0], [11, -3]])
    : dotted(b) ? Array.from({ length: 16 }, (_, i) => i + 1).filter((s) => s <= lastStep(b) && dottedKick(b, s)).map((s) => [s, s === 1 ? 0 : -1.5] as [number, number]) : [];
const kick = (b: number) => { for (const [s, v] of kicksIn(b)) hold(b, s, "kick", { note: F1, inst: I_KICK, vol: dbv(v) }, 3.5); };
const backbeat = (b: number) => {
  if (!full(b) && !peak(b)) return;
  at(b, 9, "rim", { note: 60, inst: I_RIM, vol: dbv(b % 2 ? -1 : 0) }); // the third beat: half time
  if (peak(b) && b >= 177 && b % 2 === 0) hold(b, 9, "clap", { note: 60, inst: I_CLAP, vol: 64 }, 2.5);
};
/** The sub and the growl an octave over it: a note, or a glide to one. The sub comes two steps after a kick, when the kick's own low end is over. */
const low = (b: number, s: number, note: number, steps: number, v = 0) => { for (const [n, inst, up] of [["sub", I_SUB, 0], ["growl", I_GROWL, 12]] as const) hold(b, s, n, { note: note + up, inst, vol: dbv(v) }, steps); };
/** The same, held until a note off. */
const lowHeld = (b: number, s: number, note: number, v = 0) => { at(b, s, "sub", { note, inst: I_SUB, vol: dbv(v) }); at(b, s, "growl", { note: note + 12, inst: I_GROWL, vol: dbv(v) }); };
const lowSlide = (b: number, s: number, note: number, steps: number) => { slideTo(b, s, "sub", note, steps); slideTo(b, s, "growl", note + 12, steps); };
const lowOff = (b: number, s: number) => { off(b, s, "sub"); off(b, s, "growl"); };
/** The semitone at the end of the answer: G flat under the tom's G flat, and down to F with it. */
const semitone = (b: number) => { lowHeld(b, 7, Gb1); lowSlide(b, 10, F1, 0.5); lowOff(b, 15); };
const sub = (b: number) => {
  const four = of(b, 4), eight = of(b, 8);
  if (inRange(b, 33, 48)) { if (b % 2) low(b, 3, F1, 12, -2); return; }
  if (full(b) || peak(b)) {
    if (four === 4 && b >= FLAT) { low(b, 3, F1, 3); semitone(b); return; }
    // In the peak the seventh bar of 8 lifts to A flat.
    low(b, 3, peak(b) && eight === 7 ? Ab1 : F1, b % 2 ? 5.5 : 4);
    if (b % 2 === 0) low(b, 13, F1, 3, -2);
    return;
  }
  if (open(b)) { // long notes, and once in 8 bars a slow lean up to G flat and back
    if (eight === 1) low(b, 1, F1, 40, -8);
    if (eight === 5) lowHeld(b, 1, F1, -8);
    if (eight === 7) lowSlide(b, 9, Gb1, 2);
    if (eight === 8) { lowSlide(b, 10, F1, 0.5); lowOff(b, 15); }
    return;
  }
  // The last one before the breath is short, to leave room for the tom's G flat.
  if (dotted(b)) { for (const [s] of kicksIn(b)) low(b, s + 2, F1, b === HALF ? 1.5 : 3, s === 1 ? 0 : -2); return; }
  if (alone(b) && four === 1) low(b, 3, F1, 10, -2);
  if (b === 237) low(b, 1, F1, 20, -6);
};

// ------------------------------------------------------------------ the toms: the tune

type Tom = [step: number, note: number, dB: number];
const L = F2, M = Ab2, H = C3, X = Gb2;
/** The call (bars 1 and 2 of 4) and the answer (bars 3 and 4). Threes against the bar: 1, 4, 7, then 13, 16, then from 7 of the next bar. */
const CALL: Tom[][] = [[[1, L, 0], [4, L, -4], [7, M, -1], [13, L, -3], [16, H, 0]], [[7, M, -2], [10, L, -1], [13, L, -6]]];
const ANSWER: Tom[][] = [[[1, L, 0], [4, L, -4], [7, M, -1], [13, H, -1], [16, M, -3]], [[7, X, 0], [10, L, -1], [14, L, -7]]];
/** In the second part of the peak, from 177, the toms fill the gaps. */
const MORE: Tom[][] = [[], [[16, H, -5]], [], [[4, M, -5], [16, H, -4]]];
const LIFT = 177;
/** From bar 81, every second answer climbs and comes down again before the same end. */
const ANSWER_2: Tom[] = [[1, L, 0], [4, M, -3], [7, H, -1], [13, M, -2], [16, L, -3]];
/** In the open section they fall slowly, one drum a bar, and keep the answer's end. */
const FALL: Tom[][] = [[[1, H, -2]], [[7, M, -3]], [[13, L, 0]], [[7, X, -3], [10, L, -1]]];
let tomTurn = 0;
const toms = (b: number) => {
  const four = of(b, 4), phrase = [...CALL, ...ANSWER][four - 1];
  let list: Tom[] = [];
  if (inRange(b, 17, 32)) list = four <= 2 ? phrase : [];
  else if (inRange(b, 33, 95) || dotted(b)) list = phrase;
  else if (open(b)) list = FALL[four - 1];
  else if (peak(b)) list = [...phrase, ...(b >= LIFT ? MORE[four - 1] : [])];
  else if (alone(b)) list = four >= 3 ? phrase : [];
  else if (b === 233) list = CALL[0].slice(0, 3);
  else if (b === 237) list = [[1, L, 0]];
  if ((full(b) || peak(b)) && b >= 81 && of(b, 8) === 7) list = [...ANSWER_2, ...(b >= LIFT ? MORE[2] : [])];
  // In the open section the sub leans up to G flat in the seventh bar of 8, and the tom goes with it.
  if (open(b) && of(b, 8) === 7) list = [[13, X, 0]];
  const kicks = kicksIn(b).map(([s]) => s);
  for (const [s, note, v] of list) {
    if (s === 1 && kicks.includes(1)) continue; // the kick has the first beat
    // Before bar 65 the answer ends on A flat, a minor third over F. So it does over the dotted kick, where the sub stays on F, until the last bar: there the G flat is left hanging over the breath.
    const flat = b >= FLAT && (!dotted(b) || b === HALF);
    // A hand is never quite even: the level drifts over 13 bars.
    const drift = 1.2 * Math.sin((2 * Math.PI * (b + s / 16)) / 13);
    at(b, s, tomTurn++ % 2 ? "tom 2" : "tom 1", { note: note === X && !flat ? M : note, inst: I_TOM, vol: dbv(v + drift - 1.2) });
  }
};

// ------------------------------------------------------------------ frame drum in fives (threes in the open section), tick in sevens

const FRAME_LEVELS = [-2, -9, -6, -12, -4, -10, -7], OPEN_LEVELS = [-1, -14, -8, -12, -5], TICK_LEVELS = [-2, -9, -5];
const frame = (b: number) => {
  if (!inRange(b, 9, 228)) return;
  const every = open(b) ? 3 : 5;
  for (let s = 1; s <= 16; s++) {
    const row = (b - 1) * 16 + s - 1; if (row % every) continue;
    const n = row / every, v = open(b) ? OPEN_LEVELS[n % 5] : FRAME_LEVELS[n % 7];
    // Its ring grows and shrinks over 11 bars.
    at(b, s, "frame drum", { note: Eb3, inst: I_FRAME, vol: dbv(v), ...ringOut(2 ** (0.75 * Math.sin((2 * Math.PI * row) / (16 * 11)))) });
  }
};
const tick = (b: number) => {
  if (!any(b, [41, 95], [129, 159], [161, 207])) return;
  for (let s = 1; s <= 16; s++) { const row = (b - 1) * 16 + s - 1; if (row % 7 === 0) at(b, s, "tick", { note: 60, inst: I_TICK, vol: dbv(TICK_LEVELS[(row / 7) % 3]) }); }
};

// ------------------------------------------------------------------ drone, voice, air

const chordCell = (note: number, i: number): Partial<Cell> => ({ note, chord: i, flags: FLAG_SONG_CHORD });
const FIFTH = 0, THIRD = 1;
/** F and C, held. [bar, the instrument] */
const DRONE_FROM: [number, number][] = [[1, I_DRONE_SLOW], [17, I_DRONE], [49, I_DRONE], [97, I_DRONE], [129, I_DRONE], [161, I_DRONE], [209, I_DRONE]];
/** The upper drone: F alone, F and C in the open section, and in the peak F and A flat: the minor third arrives late. */
const HIGH_FROM: [number, Partial<Cell>][] = [[49, { note: F3 }], [97, chordCell(F3, FIFTH)], [129, { note: F3 }], [161, chordCell(F3, THIRD)], [209, { note: F3 }]];
const drone = (b: number) => {
  for (const [from, inst] of DRONE_FROM) if (from === b) at(b, 1, "drone", { ...chordCell(F2, FIFTH), inst, vol: 64 });
  for (const [from, cell] of HIGH_FROM) if (from === b) at(b, 1, "drone high", { ...cell, inst: I_HIGH, vol: 64 });
  if (b === 225) off(b, 1, "drone high");
  if (b === BARS) off(b, 9, "drone");
};
/** The lone voice: C, a slide up to D flat, and back. In the peak it then falls to A flat. Elsewhere only its C is left. */
const voice = (b: number) => {
  const eight = of(b, 8);
  if (any(b, [65, 95], [129, 159], [161, 207])) {
    if (eight === 5) at(b, 11, "voice", { note: C4, inst: I_VOICE, vol: 64 });
    if (eight === 6) { slideTo(b, 1, "voice", Db4, 0.5); slideTo(b, 7, "voice", C4, 0.5); if (peak(b)) hold(b, 13, "voice", { note: Ab3, inst: I_VOICE, vol: dbv(-1) }, 20); else off(b, 13, "voice"); }
  }
  if (open(b) && of(b, 4) === 3) hold(b, 7, "voice", { note: C4, inst: I_VOICE, vol: dbv(-2) }, 2);
  if (inRange(b, 209, 232) && eight === 1) hold(b, 11, "voice", { note: C4, inst: I_VOICE, vol: dbv(-3 - (b - 209) / 6) }, 3);
};
const airOn = (b: number) => any(b, [1, 48], [96, 128], [208, 238]);
const air = (b: number) => {
  if (airOn(b) && (b % 4 === 1 || !airOn(b - 1))) at(b, 1, "air", { note: 60, inst: I_AIR, vol: 64 });
  if (airOn(b) && !airOn(b + 1)) off(b, 16, "air");
};

const PARTS = [kick, backbeat, sub, toms, frame, tick, drone, voice, air];

// ------------------------------------------------------------------ slow changes

/** The drone opens over the whole song: Hz of the low-pass of its lower and upper part. */
const DRONE_HZ = curve([[1, 140], [17, 200], [49, 300], [95, 420], [97, 700], [128, 1000], [129, 500], [159, 800], [161, 1100], [200, 1500], [207, 1500], [209, 600], [240, 120]]);
const HIGH_HZ = curve([[49, 600], [95, 1100], [97, 1400], [120, 2600], [128, 2600], [129, 900], [159, 1500], [161, 3000], [200, 5500], [207, 5500], [209, 1200], [224, 400]]);
const HIGH_RES = curve([[49, 0.15], [95, 0.2], [97, 0.35], [128, 0.4], [129, 0.2], [161, 0.4], [200, 0.5], [209, 0.2]]);
const DRONE_DB = curve([[1, -3], [9, 0], [48, 0], [49, -3], [95, -3], [97, -2], [128, -1], [129, -2], [159, -2], [161, -1], [207, 0], [209, 0], [232, -2], [240, -16]]);
const HIGH_DB = curve([[49, -1], [65, 2], [95, 3], [97, -1], [128, 0], [129, -3], [159, -1], [161, 1.5], [207, 2.5], [209, -2], [224, -12]]);
const GROWL_HZ = curve([[33, 170], [49, 300], [95, 450], [97, 170], [128, 240], [129, 300], [159, 420], [161, 550], [200, 850], [207, 850], [209, 200]]);
const FRAME_DB = curve([[9, -14], [17, -6], [49, -3], [95, -3], [97, -8], [128, -6], [129, -3], [161, 0], [207, 0], [209, -5], [228, -16]]);
const FRAME_HZ = curve([[9, 600], [49, 2600], [95, 3200], [97, 1400], [128, 2200], [129, 2800], [161, 5000], [207, 5000], [209, 2200], [228, 600]]);
/** The toms stand far away where little else plays. */
const TOM_ROOM = curve([[17, 0.45], [48, 0.3], [49, 0.18], [95, 0.18], [97, 0.5], [128, 0.5], [129, 0.2], [207, 0.22], [209, 0.5], [240, 0.7]]);
const VOICE_HZ = curve([[65, 900], [95, 1400], [97, 1100], [128, 1800], [129, 1300], [161, 1700], [207, 2600], [209, 1200], [232, 600]]);
const VOICE_ECHO = curve([[65, 0.35], [97, 0.6], [128, 0.6], [129, 0.35], [161, 0.3], [207, 0.3], [209, 0.6], [232, 0.8]]);
const ROOM = curve([[1, 4.5], [48, 3.5], [49, 2.8], [95, 2.8], [97, 6], [128, 6], [129, 3], [207, 3], [209, 5], [240, 7]]);
/** The first full section holds back: kick, sub and growl in dB. */
const HELD_BACK = curve([[33, -2], [95, -2], [97, -1], [128, -1], [129, -3.5], [159, -2.5], [160, -2.5], [161, 0]]);

// ------------------------------------------------------------------ the recorded tom (tools/instruments)

const kit = (): Kit => ({
  // One drum, recorded at A flat: the sampler slows it down for F and G flat, and speeds it up for C.
  [I_TOM]: { name: "tom", share: 4, takes: 2, layers: [{ from: 0.78, vel: 0.8 }, { from: 0, vel: 0.5 }], half: true, width: 0.6, params: { gain: 1, release: 0.25 },
    make: ({ notes, vel, take }) => finish(warm(room(malletTom(vel > 0.6 ? 5 : 4, take, 1.1, midiHz(notes[0])), -12, { t60: 1.1, size: 8, dark: 2200, seed: 51 }), 0.35), -3, 0.2) },
});

/** The song with its samples: tools/instruments/build.ts makes them, and the song file refers to them. */
export const plan = () => planKit(compose(), "cold-relay", kit(), HASHES);
export const make = (): Song => plan().song;

function compose(): Song {
  const s = emptySong(NAMES.length, INSTRUMENT_SLOTS);
  s.name = "Cold Relay";
  s.bpm = BPM;
  s.ticksPerRow = TICKS;
  s.seed = 29;
  s.globals = newGlobals({
    masterGain: 1.3, masterDrive: 0.08, outputTrim: 1, glueEnabled: 0, limiterEnabled: 1, limiterCeilingDb: -0.6, limiterReleaseMs: 30, duckDepth: 0,
    // Echoes a dotted 8th apart, in threes like the toms, on worn tape.
    delayDivision: 2, delayFeedback: 0.6, delayReturn: 0.8, delayHp: 300, delayLp: 1800, delayWow: 0.3, delayFlutter: 0.1, delayDrive: 0.3, delayToReverb: 0.35, delayCrossfeed: 0.8,
    reverbModel: 1, reverbDecaySeconds: 3.5, reverbDampingHz: 2600, reverbHp: 220, reverbReturn: 0.9, reverbPredelay: 0.03,
  });
  s.chords[FIFTH] = { name: "fifth", intervals: [0, 7] };
  s.chords[THIRD] = { name: "minor third", intervals: [0, 3] };
  const ins = (slot: number, type: number, name: string, params: Record<string, number>) => { s.instruments[slot - 1] = newInstrument(type, name, params); };
  ins(I_KICK, INST_TYPE.kick, "kick", { gain: 1.3, pitchEnv: 30, pitchDecay: 0.028, click: 0.35, drive: 0.3, tone: 3200, knock: 0.2, knockHz: 520, knockDecay: 0.012, decay: 0.3, sustain: 0, release: 0.04, tailLevel: 0.2, tailDecay: 0.22 });
  ins(I_SUB, INST_TYPE.sub, "sub", { gain: 1, harmonics: 0.08, harmonic2: 0.25, drive: 0.3, lp: 360, attack: 0.012, decay: 1.2, sustain: 0.85, release: 0.06 });
  ins(I_GROWL, INST_TYPE.stab, "growl", { gain: 1.3, oscMix: 0.3, pulseWidth: 0.38, unison: 2, detune: 11, spread: 0, driftCents: 5, driftRateHz: 0.3, filterCutoff: 130, filterRes: 0.5, filterEnv: 26, filterDecay: 0.35, attack: 0.01, decay: 1.5, sustain: 0.7, release: 0.07 });
  ins(I_FRAME, INST_TYPE.membrane, "frame drum", { gain: 2, decay: 0.5, sustain: 0, release: 0.1, ring: 0.16, damping: 1.3, strike: 0.5, strikeTone: 3200, pitchStart: 1.5, pitchEnd: 0, pitchTime: 0.02, level2: 0.5, level3: 0.3, level4: 0.25, level5: 0.15, level6: 0.1 });
  ins(I_RIM, INST_TYPE.rim, "rim", { gain: 1.5, decay: 0.08, sustain: 0, release: 0.03, tone1: 1250, tone2: 520, noise: 0.45, q: 10, body: 0.4, bodyDecay: 0.1, bodyHp: 260 });
  ins(I_CLAP, INST_TYPE.hat, "noise clap", { gain: 1.4, attack: 0.002, decay: 0.16, sustain: 0, release: 0.05, hp: 1000, bp: 2000, bpQ: 1.6, metallic: 0 });
  ins(I_TICK, INST_TYPE.hat, "tick", { gain: 2, attack: 0.0005, decay: 0.018, sustain: 0, release: 0.01, hp: 4500, bp: 6500, bpQ: 2.2, metallic: 0.15 });
  const droneSound = { gain: 0.9, oscMix: 0.2, pulseWidth: 0.4, unison: 2, detune: 6, spread: 1, phaseVariation: 1, driftCents: 3, driftRateHz: 0.07, noise: 0.15, noiseGain: 6, filterCutoff: 4000, filterRes: 0.1, filterEnv: 0, decay: 1, sustain: 1, release: 0.25, chordLevel2: -2 };
  ins(I_DRONE_SLOW, INST_TYPE.stab, "drone, slow start", { ...droneSound, attack: 4 });
  ins(I_DRONE, INST_TYPE.stab, "drone", { ...droneSound, attack: 0.25 });
  // Its two oscillators are 18 cents apart: at F3 they beat about twice a second.
  ins(I_HIGH, INST_TYPE.stab, "drone high", { ...droneSound, gain: 0.8, oscMix: 0.45, detune: 9, attack: 0.4, chordLevel2: -4 });
  ins(I_VOICE, INST_TYPE.stab, "voice", { gain: 1.6, oscMix: 0.7, pulseWidth: 0.42, unison: 2, detune: 6, spread: 0.3, phaseVariation: 1, driftCents: 7, driftRateHz: 0.4, filterCutoff: 420, filterRes: 0.62, filterEnv: 22, filterDecay: 0.3, attack: 0.012, decay: 0.9, sustain: 0.55, release: 0.25 });
  ins(I_AIR, INST_TYPE.atmos, "air", { gain: 0.5, crackle: 0, hiss: 0, rain: 0.5, noiseModel: 1, noiseColor: -0.5, noiseHpHz: 160, noiseLpHz: 1300, noiseMotionHz: 0.12, noiseMotionOctaves: 0.9, width: 0.9, attack: 2, sustain: 1, release: 2.5 });

  const MIX: Partial<Record<Name, Record<string, number>>> = {
    "growl": { hpHz: 70, cutoff: 170, resonance: 0.25 }, "tom 1": { hpHz: 55, pan: -0.18, reverbSend: 0.2 }, "tom 2": { hpHz: 55, pan: 0.18, reverbSend: 0.2 },
    "frame drum": { hpHz: 110, pan: 0.25, cutoff: 1800, reverbSend: 0.25, delaySend: 0.12 }, "rim": { reverbSend: 0.1 }, "clap": { hpHz: 200, reverbSend: 0.3 }, "tick": { pan: -0.3, cutoff: 9000 },
    // Each drone also moves a little by itself.
    "drone": { hpHz: 70, resonance: 0.3, width: 0.8, widthHz: 180, widthMs: 16, reverbSend: 0.2, lfoTarget: 0, lfoShape: 2, lfoRate: 0.06, lfoDepth: 0.2 },
    "drone high": { hpHz: 140, resonance: 0.15, width: 1, widthHz: 200, widthMs: 12, reverbSend: 0.3, lfoTarget: 0, lfoShape: 0, lfoRate: 0.041, lfoDepth: 0.25 },
    "voice": { hpHz: 150, pan: -0.1, cutoff: 1200, delaySend: 0.35, reverbSend: 0.35 },
  };
  s.channels = padChannels(NAMES.map((n) => newChannel(n, { defaultInstrument: 1, volume: LEVEL[n], ...MIX[n] })), NAMES.length);

  patterns.length = 0; tomTurn = 0;
  for (let first = 1; first <= BARS; first += 4) patterns.push(newPattern(SECTIONS.findLast(([b]) => b <= first)![1], NAMES.length));
  for (let b = 1; b <= BARS; b++) for (const part of PARTS) part(b);
  // Patterns that are the same are kept once.
  const kept: Pattern[] = [], seen = new Map<string, number>();
  s.order = patterns.map((p) => { const key = JSON.stringify(p.cells); if (!seen.has(key)) { seen.set(key, kept.length); kept.push(p); } return seen.get(key)!; });
  if (kept.length > 64) throw new Error(`cold-relay: ${kept.length} patterns, and a song holds 64`);
  s.patterns = kept;

  const lane = barLanes(BARS), ramp = () => true, vol = chSpec("volume");
  /** A curve may jump where a section starts. */
  const jumps = (b: number) => ![49, 97, 129, 161, 209].includes(b);
  const level = (n: Name, dB: (b: number) => number) => lane(channelId(ch(n), CH.volume), vol, (b) => LEVEL[n] * db(dB(b)), jumps);
  const chLane = (n: Name, key: "cutoff" | "resonance" | "delaySend" | "reverbSend", value: (b: number) => number) => lane(channelId(ch(n), CH[key]), chSpec(key), value, jumps);
  s.songLanes = [
    chLane("drone", "cutoff", DRONE_HZ), level("drone", DRONE_DB), chLane("drone high", "cutoff", HIGH_HZ), chLane("drone high", "resonance", HIGH_RES), level("drone high", HIGH_DB),
    chLane("growl", "cutoff", GROWL_HZ), level("frame drum", FRAME_DB), chLane("frame drum", "cutoff", FRAME_HZ),
    chLane("tom 1", "reverbSend", TOM_ROOM), chLane("tom 2", "reverbSend", TOM_ROOM), chLane("voice", "cutoff", VOICE_HZ), chLane("voice", "delaySend", VOICE_ECHO),
    ...(["kick", "sub", "growl"] as Name[]).map((n) => level(n, HELD_BACK)),
    lane(globalId(G.reverbDecaySeconds), gSpec("reverbDecaySeconds"), ROOM, ramp),
  ];
  return s;
}
