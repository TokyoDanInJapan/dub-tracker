// A full song for the tests, in the sounds of starter.ts. It is Deep Station, whose own copy is in the dub-tracker-songs repository.
// It is not part of the app. The engine and model tests rely on its patterns, so do not change it.
import { CHANNEL_PARAMS, G, GLOBAL_PARAMS } from "../contract.gen.ts";
import { makeChord, toNorm } from "./music.ts";
import { channelId, globalId } from "./params.ts";
import { newLane, newPattern, type Pattern, type Song } from "./song.ts";
import { fx, put } from "./songKit.ts";
import { starterSong } from "./starter.ts";

/** This song keeps the 16 channels it was written for. */
const CHANNEL_COUNT = 16;

const KICK = 0, HAT = 1, RIM = 2, SUB = 3, STAB = 4, STAB2 = 5, PAD = 6, ATMOS = 7;
// Instrument slots (1-based, as in the instrument column).
const I_HAT = 2, I_OHAT = 7;

// Chord roots and sub notes for each bar of a 4-bar pattern.
const FMAJ7 = { root: 53, chord: makeChord(8, 0), sub: 29 }; // F3 A3 C4 E4 over F1
const DM9 = { root: 50, chord: makeChord(3, 1), sub: 26 }; // D minor 9 over D1
const BBMAJ7 = { root: 46, chord: makeChord(8, 1), sub: 34 }; // Bb major 7 over Bb1
type Bar = typeof FMAJ7;
// Hold Fmaj7 for long phrases. Dm9 and Bbmaj7 only turn the phrase at its end.
const HOLD: Bar[] = [FMAJ7, FMAJ7, FMAJ7, FMAJ7];
const TURN: Bar[] = [FMAJ7, FMAJ7, FMAJ7, DM9];
const LIFT: Bar[] = [FMAJ7, FMAJ7, DM9, BBMAJ7];

// ------------------------------------------------------------------ parts

function kick(p: Pattern) {
  for (let r = 0; r < 64; r += 4) put(p, r, KICK, { note: 29, vol: r % 16 === 0 ? 64 : 58 });
}

/** Offbeat hats with ghost 16ths. With `open`, the "and" of beats 2 and 4 is an open hat. */
function hats(p: Pattern, open = false) {
  for (let r = 2; r < 64; r += 4) {
    const isOpen = open && r % 8 === 6;
    put(p, r, HAT, { note: 60, inst: isOpen ? I_OHAT : I_HAT, vol: isOpen ? 30 : r % 8 === 2 ? 40 : 34 });
  }
  for (let r = 1; r < 64; r += 2) put(p, r, HAT, { note: 60, inst: I_HAT, vol: 12, prob: 28, micro: 4 });
}

function rims(p: Pattern) {
  for (let bar = 0; bar < 4; bar++) {
    put(p, bar * 16 + 12, RIM, { note: 62, vol: 44, prob: bar % 2 ? 85 : 45 });
    if (bar === 3) put(p, bar * 16 + 15, RIM, { note: 62, vol: 30, prob: 50, micro: -6 });
  }
}

/** Sub on the offbeats of beats 1 to 3, each gated to half a beat, resting on beat 4. */
function sub(p: Pattern, bars: Bar[]) {
  bars.forEach((b, bar) => {
    const r = bar * 16;
    for (const o of [2, 6, 10]) put(p, r + o, SUB, { note: b.sub, vol: o === 2 ? 60 : 52, fx1c: fx("G"), fx1p: 12 });
  });
}

/** The main stab on the "and" of beat 3, and a softer push before beat 2. */
function stabs(p: Pattern, bars: Bar[], opts: { throwLast?: boolean; push?: boolean; level?: number } = {}) {
  const level = opts.level ?? 1;
  bars.forEach((b, bar) => {
    const r = bar * 16;
    const last = bar === 3;
    put(p, r + 10, STAB, {
      note: b.root, chord: b.chord, vol: Math.round((last ? 62 : 56) * level),
      ...(opts.throwLast && last ? { fx1c: fx("T"), fx1p: 0x80 } : {}),
    });
    if (opts.push) put(p, r + 3, STAB, { note: b.root, chord: b.chord, vol: Math.round(36 * level), prob: 70 });
  });
}

/** A high, soft answer chord that mostly lives in the delay. */
function answers(p: Pattern) {
  put(p, 30, STAB2, { note: 62, chord: makeChord(3, 2, true), vol: 40, prob: 75, fx1c: fx("T"), fx1p: 0x70 });
  put(p, 62, STAB2, { note: 60, chord: makeChord(8, 1, true), vol: 36, prob: 60 });
}

/** A wide, quiet chord every two bars, an octave below the stab: the continuous wash. */
function pad(p: Pattern, bars: Bar[], level = 1) {
  for (const bar of [0, 2]) {
    const b = bars[bar];
    const root = b.root - 12 >= 38 ? b.root - 12 : b.root; // keep the pad out of the sub's range
    put(p, bar * 16, PAD, { note: root, chord: (b.chord & 15) | 0x40, vol: Math.round(48 * level) });
  }
}

// ------------------------------------------------------------------ automation

const spec = (list: typeof CHANNEL_PARAMS, key: string) => list.find((x) => x.key === key)!;
const CUTOFF = spec(CHANNEL_PARAMS, "cutoff");
const SEND = spec(CHANNEL_PARAMS, "delaySend");
const FEEDBACK = spec(GLOBAL_PARAMS, "delayFeedback");
const VOLUME = spec(CHANNEL_PARAMS, "volume");

/** Add a lane from {row: value} points, with values in the param's own units. */
function lane(p: Pattern, target: number, s: typeof CUTOFF, points: Record<number, number>, interp: 0 | 1 = 1) {
  const l = newLane(target);
  l.interp = interp;
  for (const [row, v] of Object.entries(points)) l.points[Number(row)] = toNorm(s, v);
  p.lanes.push(l);
}
/** The stab's filter arc. Values are the musical shape, opened by `STAB_OPEN` for presence. */
const STAB_OPEN = 1.4;
const stabCutoff = (p: Pattern, pts: Record<number, number>) =>
  lane(p, channelId(STAB, CUTOFF.index), CUTOFF, Object.fromEntries(Object.entries(pts).map(([r, v]) => [r, v * STAB_OPEN])));
const feedback = (p: Pattern, pts: Record<number, number>) => lane(p, globalId(FEEDBACK.index), FEEDBACK, pts);

// ------------------------------------------------------------------ song

export function testSong(): Song {
  const s = starterSong();
  s.name = "Deep Station";
  // The tests hold hashes of this song, so it keeps the delay and reverb that new songs had when it was written.
  const effects = {
    delayHp: 260, delayLp: 5000, delayWow: 0.35, delayFlutter: 0.2, delayDrive: 0.35, delayCrossfeed: 0.15,
    delayEqHz: 2000, delayEqDb: 4, reverbEqHz: 2200, reverbEqDb: 5, reverbPredelay: 0.012,
    reverbDecaySeconds: 4.5, reverbDampingHz: 8000, reverbDiffusion: 0.85, reverbModDepthMs: 0.6,
  };
  for (const [key, value] of Object.entries(effects)) s.globals[G[key as keyof typeof effects]] = value;
  // The macros start from the mix as written.
  for (const m of s.macros) for (const x of m?.targets ?? []) if (x.id === globalId(G.delayLp)) { x.a = effects.delayLp; x.b = 8000; }

  // Every pattern sets its automated params at row 0, so nothing leaks from the previous one.
  const base = (p: Pattern, cutoff: Record<number, number>, fb: Record<number, number> = { 0: 0.66 }, atmosLevel = 0.9) => {
    stabCutoff(p, cutoff);
    feedback(p, fb);
    // The noise bed drops in the breakdown, so the hats' absence reads clearly.
    lane(p, channelId(ATMOS, VOLUME.index), VOLUME, { 0: atmosLevel }, 0);
  };

  // 0 intro: kick, atmosphere and a stab that opens slowly.
  const intro = newPattern("intro", CHANNEL_COUNT);
  kick(intro);
  stabs(intro, HOLD, { level: 0.6 });
  base(intro, { 0: 300, 63: 650 });

  // 1 groove: hats, sub and the pad join.
  const groove = newPattern("groove", CHANNEL_COUNT);
  kick(groove); hats(groove); sub(groove, HOLD); stabs(groove, HOLD, { level: 0.8 }); pad(groove, HOLD, 0.7);
  base(groove, { 0: 650, 40: 900, 63: 750 });

  // 2 groove b: the phrase turns to Dm9, with a throw and a feedback swell.
  const grooveB = newPattern("groove b", CHANNEL_COUNT);
  kick(grooveB); hats(grooveB); sub(grooveB, TURN); stabs(grooveB, TURN, { throwLast: true, level: 0.8 }); pad(grooveB, TURN, 0.7);
  base(grooveB, { 0: 650, 63: 800 }, { 0: 0.66, 44: 0.66, 58: 0.84, 63: 0.7 });

  // 3 build: open hats, rims and the push stab.
  const build = newPattern("build", CHANNEL_COUNT);
  kick(build); hats(build, true); rims(build); sub(build, HOLD); stabs(build, HOLD, { push: true, level: 0.9 }); pad(build, HOLD, 0.85);
  base(build, { 0: 800, 32: 1300, 63: 950 });

  // 4 build b: the answer chords and a send swell.
  const buildB = newPattern("build b", CHANNEL_COUNT);
  kick(buildB); hats(buildB, true); rims(buildB); sub(buildB, TURN); stabs(buildB, TURN, { push: true, throwLast: true, level: 0.9 });
  pad(buildB, TURN, 0.85); answers(buildB);
  base(buildB, { 0: 900, 63: 1100 });
  lane(buildB, channelId(STAB, SEND.index), SEND, { 0: 0.6, 48: 0.6, 60: 0.9, 63: 0.6 });

  // 5 breakdown: no kick or hats. Long sub, the pad carries it, stabs into a rising echo.
  const breakdown = newPattern("breakdown", CHANNEL_COUNT);
  [0, 32].forEach((r, i) => put(breakdown, r, SUB, { note: i ? 26 : 29, vol: 48 }));
  stabs(breakdown, TURN, { throwLast: true, level: 0.75 }); pad(breakdown, TURN, 1); answers(breakdown);
  base(breakdown, { 0: 500, 24: 1500, 63: 600 }, { 0: 0.74, 48: 0.84, 63: 0.78 }, 0.25);

  // 6 peak: everything, held on Fmaj7.
  const peak = newPattern("peak", CHANNEL_COUNT);
  kick(peak); hats(peak, true); rims(peak); sub(peak, HOLD); stabs(peak, HOLD, { push: true }); pad(peak, HOLD);
  base(peak, { 0: 1100, 24: 1800, 48: 1250, 63: 1500 });

  // 7 peak b: the lift through Dm9 to Bbmaj7, with throws, answers and a feedback swell.
  const peakB = newPattern("peak b", CHANNEL_COUNT);
  kick(peakB); hats(peakB, true); rims(peakB); sub(peakB, LIFT); stabs(peakB, LIFT, { push: true, throwLast: true });
  pad(peakB, LIFT); answers(peakB);
  base(peakB, { 0: 1300, 63: 2000 }, { 0: 0.66, 40: 0.7, 56: 0.86, 63: 0.72 });

  // 8 outro: kick and sub under stabs that close down.
  const outro = newPattern("outro", CHANNEL_COUNT);
  kick(outro); sub(outro, HOLD); stabs(outro, HOLD, { throwLast: true, level: 0.8 }); pad(outro, HOLD, 0.6);
  base(outro, { 0: 900, 63: 350 });

  s.patterns = [intro, groove, grooveB, build, buildB, breakdown, peak, peakB, outro];
  // The noise bed: a note at the start of every pattern, so it plays wherever playback starts.
  // A held atmos voice continues through a new note instead of restarting, so it never dips.
  for (const p of s.patterns) put(p, 0, ATMOS, { note: 60 });
  const rep = (n: number, ...xs: number[]) => Array.from({ length: n }, () => xs).flat();
  s.order = [
    ...rep(4, 0), // 16 bars: intro
    ...rep(2, 1, 1, 1, 2), // 32: groove
    ...rep(2, 3, 3, 3, 4), // 32: build
    ...rep(2, 6, 6, 6, 7), // 32: peak
    ...rep(4, 5), // 16: breakdown at about 55% of the way through the main body
    3, 4, // 8: back in
    ...rep(5, 6, 6, 6, 7), // 80: long peak
    1, 2, // 8: wind down
    ...rep(4, 8), // 16: outro
  ];
  return s;
}
