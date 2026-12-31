// Instruments modelled from how the real ones work: strings with stiffness and a felt hammer, wooden bodies, bars, skins, cymbals,
// bows and breath. Each returns raw audio. A kit (kit.ts) says what to add after it: a room, warmth, tape drift.
// `vel` runs from 0 (as soft as possible) to 1. `seed` picks one take: another seed is the same instrument struck again.
import { add, audio, Biquad, Body, cents, clamp, filter, gainOf, midiHz, ring, Rng, SR, type Audio } from "./dsp.ts";

// ------------------------------------------------------------------ piano

export interface PianoOpts {
  /** 0 bare hammers, 1 a strip of felt between hammer and string: soft, dark, with more wood and less ring. */ felt?: number;
  /** Spread of the three strings of a note, in cents. About 0.6 is in tune, 3 is an old upright. */ detune?: number;
  /** How much of the hammer, keys and case is heard. */ knock?: number;
  /** How much the undamped strings ring along (pedal down). */ halo?: number;
  /** Speeds up (over 1) or slows the decay. */ decay?: number;
  /** Which piano: another number has another soundboard. */ body?: number;
}
/** Several notes struck together, as [note, seconds late, dB]. */
export type Struck = [note: number, late?: number, db?: number][];
/** An upright piano. */
export function piano(notes: Struck, vel: number, seconds: number, seed: number, o: PianoOpts = {}): Audio {
  const { felt = 0.6, detune = 1.4, knock = 1, halo = 1, decay = 1, body = 5 } = o, out = audio(seconds), g = new Rng(seed), board = new Body(body, 3), fixed = new Body(body + 1, 1);
  for (const [n, late = 0, db = 0] of notes) {
    const f0 = midiHz(n) * cents((n - 64) * 0.09), at = late * SR, v = clamp(vel + db / 40, 0, 1);
    const B = Math.exp(0.0926 * n - 13.64) + Math.exp(-0.0847 * n - 5.82), strings = n < 31 ? 1 : n < 45 ? 2 : 3;
    // The hammer stays on the string for a few ms, longer when it is soft or felted. That sets where its spectrum falls away.
    const contact = (0.0011 + 0.0014 * felt) * 2 ** (-(n - 60) / 26) * (1.45 - 0.75 * v), top = 0.62 / contact, slope = 1.1 + 0.35 * felt;
    const level = gainOf(db) * (0.35 + 0.65 * v) * 0.12, pos = 1 / 8.2 + 0.004 * fixed.db(f0, 0), pan = clamp((n - 60) / 60, -0.35, 0.35);
    // The strings of a note are never evenly spread, nor equally loud: evenly spread, they would cancel every second or two.
    const tune = Array.from({ length: strings }, (_, i) => cents([[0], [-0.4, 0.75], [-0.3, 0.95, -1.1]][strings - 1][i] * detune + 0.25 * detune * fixed.db(f0 * (1 + i * 0.31), 1))), share = [[1], [1, 0.7], [1, 0.6, 0.4]][strings - 1];
    for (let k = 1; k <= 70; k++) {
      const f = f0 * k * Math.sqrt(1 + B * k * k); if (f > 11000) break;
      const comb = 0.06 + Math.abs(Math.sin(Math.PI * k * pos)), hammer = (1 + (f / top) ** 2) ** -slope;
      const tilt = Math.min(1, (f / 75) ** 1.4) * (1 + (f / 1500) ** 2) ** -0.35, a = level * comb * hammer * tilt * Math.min(1, (f / 330) ** 0.45);
      if (a < 2e-6) continue;
      // The board takes energy from some partials faster than from others, so no two fall alike.
      const loss = (0.3 * 2 ** ((n - 60) / 16) + 0.9e-7 * f * f + 0.00025 * f) * gainOf(fixed.db(f * 1.7, 1) * 2.6) * decay;
      for (let i = 0; i < strings; i++) {
        const u = 1 + 0.25 * g.gauss() * 0.4, ph = g.range(-0.25, 0.25) + (i === 1 ? 0.35 : 0);
        ring(out, at, f * tune[i], ph, (a * u * share[i] * 1.5 * board.gain(f, 0) * (1 - pan)) / strings, (a * u * share[i] * 1.5 * board.gain(f, 1) * (1 + pan)) / strings, loss * 2.6, 0.28 + 0.14 * g.next(), loss * 0.55, 0.0006 + contact * 0.35);
      }
    }
    // Hammer, key and case: a short burst of the board's own low modes, and the brush of felt.
    if (knock) {
      for (let i = 0; i < 46; i++) { const f = 70 * 2 ** (g.next() * 3.9); ring(out, at, f, g.next() * 6.28, level * knock * 0.03 * 2 ** ((48 - n) / 24) * g.gauss() * (1 + (f / 420) ** 2) ** -0.6, level * knock * 0.03 * 2 ** ((48 - n) / 24) * g.gauss() * (1 + (f / 420) ** 2) ** -0.6, 6.9 / g.range(0.035, 0.16), 0, 1, 0.001); }
      const lp = new Biquad("lp", 900 + 1800 * v), hp = new Biquad("hp", 250), m = Math.round(0.05 * SR), s0 = Math.round(at);
      for (let i = 0; i < m && s0 + i < out.l.length; i++) { const x = hp.run(lp.run(g.gauss())) * level * knock * 0.1 * 2 ** ((48 - n) / 24) * Math.exp(-i / (0.009 * SR)) * Math.min(1, i / 60); out.l[s0 + i] += x * (1 - pan); out.r[s0 + i] += x * (1 + pan); }
    }
  }
  // The other strings, set moving through the bridge: a quiet cloud that comes up after the strike.
  if (halo) for (const [n, late = 0, db = 0] of notes) for (let i = 0; i < 60; i++) {
    // Other strings answer only where the struck one has a partial, and no louder than the hammer made it.
    const k = 1 + Math.floor(g.next() ** 1.3 * 9), f = midiHz(n) * k * [1, 1, 1, 2, 3][Math.floor(g.next() * 5)] * cents(g.gauss() * 5); if (f < 60 || f > 4000) continue;
    const v = clamp(vel + db / 40, 0, 1), top = 0.62 / ((0.0011 + 0.0014 * felt) * 2 ** (-(n - 60) / 26) * (1.45 - 0.75 * v)), struck = Math.min(1, 1.2 * (1 + (f / top) ** 2) ** -(1.1 + 0.35 * felt));
    const a = 0.0036 * halo * struck * gainOf(db) * (0.4 + 0.6 * vel) * 2 ** ((55 - n) / 24) * (1 + (f / 900) ** 2) ** -0.6, p = g.next();
    ring(out, late * SR, f, g.next() * 6.28, a * p * 1.4, a * (1 - p) * 1.4, 0.35 + f / 3000, 0, 1, 0.12);
  }
  return out;
}

/** An electric piano: a tine and its tone bar, heard by a magnet beside it, so hard notes bark and soft ones are nearly pure. */
export function electricPiano(notes: Struck, vel: number, seconds: number, seed: number, o: { bark?: number; tremolo?: number; tremoloHz?: number } = {}): Audio {
  const { bark = 0.5, tremolo = 0.35, tremoloHz = 3.7 } = o, out = audio(seconds), g = new Rng(seed), fixed = new Body(31, 1);
  for (const [n, late = 0, db = 0] of notes) {
    const f = midiHz(n) * cents(fixed.db(midiHz(n), 0) * 2), v = clamp(vel + db / 40, 0.05, 1), s0 = Math.round(late * SR), tine = audio(seconds - late);
    const rate = 0.55 * 2 ** ((n - 60) / 17);
    ring(tine, 0, f, 0, 1, 1, rate * 2.2, 0.5, rate * 0.8, 0.002); ring(tine, 0, f * cents(2.4 + fixed.db(f, 1)), 1, 0.22, 0.22, rate * 1.3, 0, 1, 0.01);
    // The pickup: its field is narrow, so the swing of the tine bends the wave. The offset makes it uneven.
    const w = 1.5 - 0.95 * v * (0.5 + bark), off = 0.32 + 0.12 * fixed.db(f * 3, 0), lp = new Biquad("lp", 1500 + 2600 * v * (0.4 + bark)); let before = 0, dc = 1 / (1 + (off / w) ** 2); before = dc;
    const x = audio(seconds - late);
    for (let i = 0; i < x.l.length; i++) { const y = 1 / (1 + ((tine.l[i] * (0.35 + 0.65 * v) + off) / w) ** 2), d = (y - before) * (SR / (2 * Math.PI * f)); before = y; x.l[i] = x.r[i] = lp.run(d) * 0.55; }
    // The tine's own high modes, the hammer's rubber tip and the key.
    for (const [r, a, t] of [[6.27, 0.05, 0.09], [17.5, 0.018, 0.035], [2.0, 0.03, 0.5]]) ring(x, 0, f * r * cents(g.gauss() * 6), 1, a * v, a * v, 1 / t, 0, 1, 0.0008);
    for (let i = 0; i < 18; i++) ring(x, 0, 90 * 2 ** (g.next() * 3.2), g.next() * 6.28, 0.014 * g.gauss(), 0.014 * g.gauss(), 6.9 / g.range(0.03, 0.1), 0, 1, 0.0008);
    add(out, x, s0 / SR, gainOf(db) * (0.4 + 0.6 * v) * 0.25);
  }
  const p = g.next() * 6.28;
  for (let i = 0; i < out.l.length; i++) { const m = tremolo * Math.sin((2 * Math.PI * tremoloHz * i) / SR + p); out.l[i] *= 1 + m; out.r[i] *= 1 - m; }
  return filter(out, ["low", 180, 0.7, 2], ["bell", 900, 0.8, -2], ["lp", 5500]);
}

// ------------------------------------------------------------------ bars and bells

export type BarKind = "marimba" | "vibraphone" | "kalimba" | "glass";
const BARS: Record<BarKind, { ratios: number[]; levels: number[]; t60: number[]; attack: number; wood: number; beat: number }> = {
  marimba: { ratios: [1, 3.98, 9.6, 16.3], levels: [1, 0.3, 0.14, 0.05], t60: [1.5, 0.7, 0.25, 0.1], attack: 0.0022, wood: 1, beat: 0.4 },
  vibraphone: { ratios: [1, 4.0, 10.2, 18.6], levels: [1, 0.32, 0.12, 0.04], t60: [6.5, 3.6, 1.3, 0.5], attack: 0.002, wood: 0.45, beat: 0.7 },
  kalimba: { ratios: [1, 2.01, 5.42, 11.4], levels: [1, 0.12, 0.11, 0.03], t60: [2.4, 0.9, 0.2, 0.08], attack: 0.0012, wood: 0.9, beat: 1.4 },
  glass: { ratios: [1, 2.32, 4.25, 6.63, 9.38], levels: [1, 0.3, 0.16, 0.07, 0.03], t60: [5, 2.6, 1.3, 0.7, 0.4], attack: 0.004, wood: 0.12, beat: 2.2 },
};
/** Struck bars and glasses. `hard` 0 is a yarn mallet, 1 a bare stick. */
export function bars(kind: BarKind, notes: Struck, vel: number, seconds: number, seed: number, o: { hard?: number; decay?: number; motor?: number; motorHz?: number } = {}): Audio {
  const { hard = 0.25, decay = 1, motor = 0, motorHz = 4.3 } = o, k = BARS[kind], out = audio(seconds), g = new Rng(seed), fixed = new Body(kind.length * 7, 1);
  for (const [n, late = 0, db = 0] of notes) {
    const f0 = midiHz(n) * cents(fixed.db(midiHz(n), 0) * 1.6), v = clamp(vel + db / 40, 0, 1), top = 800 * 2 ** ((n - 60) / 20) * (1 + 5 * hard) * (0.6 + 1.2 * v), level = gainOf(db) * (0.35 + 0.65 * v) * 0.3, pan = clamp((n - 66) / 50, -0.4, 0.4);
    k.ratios.forEach((r, i) => {
      const f = f0 * r * cents(i ? 9 * fixed.db(f0 * r, 1) : 0), hit = 0.75 + 0.35 * g.next(); // each strike lands elsewhere on the bar
      const a = level * k.levels[i] * (i ? hit * clamp(2 ** ((66 - n) / 14), 0.7, 2.2) : 1) * (1 + (f / top) ** 2) ** -0.9 / (1 + (f0 / top) ** 2) ** -0.9, rate = (6.91 / k.t60[i]) * decay * 2 ** ((n - 60) / (i ? 30 : 20));
      // Bars are never quite even: each mode is a close pair that beats slowly.
      for (const [c, w] of [[0, 0.72], [k.beat * (1 + 0.6 * fixed.db(f, 0)), 0.28]]) ring(out, late * SR, f * cents(c * (i ? 2 : 1)), g.range(-0.4, 0.4), a * w * (1 - pan), a * w * (1 + pan), rate, 0, 1, k.attack * (1.3 - hard));
    });
    for (let i = 0; i < 30; i++) { const f = 160 * 2 ** (g.next() * 3.6), a = level * k.wood * 0.045 * g.gauss() * (1 + (f / (500 + 2200 * hard)) ** 2) ** -0.8; ring(out, late * SR, f, g.next() * 6.28, a, a * g.range(0.6, 1.4), 6.91 / g.range(0.018, 0.09), 0, 1, 0.0007); }
  }
  if (motor) { const p = g.next() * 6.28; for (let i = 0; i < out.l.length; i++) { const w = (2 * Math.PI * motorHz * i) / SR + p; out.l[i] *= 1 - motor * (0.5 + 0.5 * Math.sin(w)); out.r[i] *= 1 - motor * (0.5 + 0.5 * Math.sin(w + 0.9)); } }
  return out;
}
/** A small cast bell, whose hum, tierce and nominal are not in line, each a beating pair. */
export function bell(notes: Struck, vel: number, seconds: number, seed: number, o: { hard?: number; decay?: number } = {}): Audio {
  const { hard = 0.35, decay = 1 } = o, out = audio(seconds), g = new Rng(seed), fixed = new Body(77, 1);
  const modes = [[0.5, 0.35, 7], [1, 1, 4.6], [1.19, 0.38, 3.4], [1.5, 0.22, 2.6], [2, 0.6, 2.8], [2.51, 0.2, 1.5], [2.66, 0.16, 1.3], [3.01, 0.18, 1.2], [4.1, 0.14, 0.8], [5.43, 0.09, 0.5], [6.8, 0.05, 0.35]];
  for (const [n, late = 0, db = 0] of notes) {
    const f0 = midiHz(n), v = clamp(vel + db / 40, 0, 1), level = gainOf(db) * (0.35 + 0.65 * v) * 0.18, top = 900 + 5200 * hard * (0.4 + v);
    for (const [r, a, t] of modes) for (const s of [0, 1]) { const f = f0 * r * cents(fixed.db(f0 * r, 0) * 3 + s * (1.5 + 2 * Math.abs(fixed.db(f0 * r, 1)))), x = level * a * (s ? 0.45 : 0.8) * (1 + (f / top) ** 2) ** -0.9, p = g.range(0.3, 0.7); ring(out, late * SR, f, g.next(), x * 2 * p, x * 2 * (1 - p), (6.91 / t) * decay * 2 ** ((n - 72) / 24), 0, 1, 0.0015); }
    for (let i = 0; i < 14; i++) { const a = level * 0.05 * g.gauss(); ring(out, late * SR, 900 * 2 ** (g.next() * 2.4), g.next() * 6.28, a, a, 6.91 / g.range(0.01, 0.04), 0, 1, 0.0004); }
  }
  return out;
}

// ------------------------------------------------------------------ plucked and bowed strings

/** Plucked strings on a wooden body: nylon or steel guitar, harp, double bass. */
export function plucked(notes: Struck, vel: number, seconds: number, seed: number, o: { kind?: "nylon" | "steel" | "harp" | "bass"; mute?: number; place?: number; decay?: number; finger?: number } = {}): Audio {
  const { kind = "nylon", mute = 0, place = kind === "harp" ? 0.38 : kind === "bass" ? 0.28 : 0.21, decay = 1, finger = 1 } = o, out = audio(seconds), g = new Rng(seed);
  const s = { nylon: { B: 6e-5, top: 2300, loss: 1.0, high: 3e-7, air: [104, 201, 262, 392], seed: 3 }, steel: { B: 9e-5, top: 3400, loss: 0.6, high: 1.6e-7, air: [102, 196, 240, 410], seed: 9 }, harp: { B: 4e-5, top: 2200, loss: 0.75, high: 3e-7, air: [150, 230, 340, 480], seed: 15 }, bass: { B: 1.2e-4, top: 700, loss: 0.8, high: 1.4e-6, air: [58, 98, 160, 235], seed: 21 } }[kind];
  const body = new Body(s.seed, 4.5), fixed = new Body(s.seed + 1, 1);
  for (const [n, late = 0, db = 0] of notes) {
    const f0 = midiHz(n) * cents(fixed.db(midiHz(n), 0) * 2), v = clamp(vel + db / 40, 0, 1), at = late * SR, level = gainOf(db) * (0.35 + 0.65 * v) * 0.22, pl = clamp(place + 0.03 * g.gauss(), 0.06, 0.48), top = s.top * (0.55 + 0.9 * v) * 2 ** ((n - 55) / 30), pan = g.range(-0.12, 0.12);
    for (let k = 1; k < 60; k++) {
      const f = f0 * k * Math.sqrt(1 + s.B * k * k); if (f > 10000) break;
      let a = (level * (0.03 + Math.abs(Math.sin(Math.PI * k * pl))) * (1 + (f / top) ** 2) ** -0.7) / k ** 0.75; if (a < 2e-6) continue;
      for (const [i, hz] of s.air.entries()) a *= 1 + [1.3, 1.1, 0.5, 0.4][i] / (1 + ((f - hz) / (hz * 0.09)) ** 2);
      const loss = (s.loss * 2 ** ((n - 55) / 28) + s.high * f * f + 0.0006 * f + mute * (9 + 0.02 * f)) * gainOf(2.4 * fixed.db(f * 1.3, 1)) * decay;
      // The string swings two ways, one towards the body (loud, short) and one along it (quiet, long). A sharp pluck starts high and settles.
      ring(out, at, f, g.range(-0.2, 0.2), a * body.gain(f, 0) * (1 - pan), a * body.gain(f, 1) * (1 + pan), loss * 2, 0.25, loss * 0.7, 0.0009);
      ring(out, at, f * cents(0.9 + 0.5 * fixed.db(f, 0)), 1.2, a * 0.3 * body.gain(f, 0), a * 0.3 * body.gain(f, 1), loss * 0.8, 0, 1, 0.004);
    }
    // The finger leaving the string, and the box it is mounted on.
    const bp = new Biquad("bp", kind === "bass" ? 700 : 1900, 0.8), before = 0.012, s0 = Math.round(at);
    for (let i = 0; i < 0.03 * SR; i++) { const t = i / SR, x = bp.run(g.gauss()) * finger * level * 0.35 * (t < before ? (t / before) ** 2 : Math.exp(-(t - before) / 0.004)), j = s0 + i - Math.round(before * SR); if (j >= 0 && j < out.l.length) { out.l[j] += x; out.r[j] += x; } }
    for (const hz of s.air) for (const m of [0.97, 1.06, 1.31]) ring(out, at, hz * m, g.next() * 6.28, level * 0.06 * g.gauss(), level * 0.06 * g.gauss(), 6.91 / g.range(0.08, 0.22), 0, 1, 0.0015);
  }
  return out;
}

export interface BowOpts { players?: number; /** One number is one instrument: give a soloist the same on every note. Without it each player gets any. */ body?: number; dark?: number; vibrato?: number; noise?: number; attack?: number; release?: number; swell?: number; tremolo?: number; slideTo?: number; slideAt?: number;
  /** Hz under which the body gives little: 210 violin and viola, 95 cello, 55 double bass. */ low?: number;
  /** Scales the time before the vibrato starts. A section vibrates almost at once (default 0.3), a soloist later (default 1). */ wait?: number;
  /** The scratch as the hair takes hold of the string. 0 none, 1 a plain stroke, 2 a hard short one. */ bite?: number }
/** A section of bowed strings. Every player has another instrument, bow, vibrato and sense of pitch, so the sound moves by itself. */
export function bowed(notes: Struck, vel: number, seconds: number, seed: number, o: BowOpts = {}): Audio {
  const { players = 4, dark = 0.6, vibrato = 1, noise = 1, attack = 0.5, release = 0.6, swell = 3, tremolo = 0, slideTo = 0, slideAt = 0.7, low = 210, wait: waits = players > 1 ? 0.3 : 1, bite = 1 } = o, out = audio(seconds), g = new Rng(seed), N = out.l.length, block = 64;
  for (const [n, late = 0, db = 0] of notes) for (let p = 0; p < players; p++) {
    const body = new Body(o.body === undefined ? 100 + Math.floor(g.next() * 12) : o.body * 31 + p, 5, 12), f0 = midiHz(n), pan = players === 1 ? 0 : (p / (players - 1) - 0.5) * 1.3 + 0.1 * g.gauss(), gl = Math.sqrt(clamp(0.5 - pan * 0.5, 0.05, 0.95)), gr = Math.sqrt(clamp(0.5 + pan * 0.5, 0.05, 0.95));
    const level = (gainOf(db) * (0.5 + 0.5 * vel) * 0.1 * g.range(0.75, 1.15)) / Math.sqrt(players), start = Math.round((late + Math.abs(g.gauss()) * 0.05 * (players > 1 ? 1 : 0)) * SR), up = attack * g.range(0.8, 1.3);
    const rate = g.range(4.6, 5.9), depth = vibrato * g.range(9, 20), wait = waits * g.range(0.25, 0.8), drift = [g.range(0.11, 0.3), g.range(0.4, 0.9)], off = players > 1 ? g.gauss() * 6 : 0, ph = [g.next(), g.next(), g.next(), g.next()].map((x) => x * 6.283);
    const top = 2600 - 1900 * dark + 900 * vel, H = Math.min(40, Math.floor(8000 / f0)), amp = new Float64Array(H + 1), goal = new Float64Array(H + 1), bow = new Biquad("bp", clamp(f0 * 3, 500, 2600), 0.6), tone = new Biquad("lp", 3800 - 2200 * dark);
    let phase = g.next(), pressure = 0, hand = 0, vph = ph[0];
    for (let i = start; i < N; i += block) {
      const t = (i - start) / SR, left = (N - i) / SR;
      // The left hand is not a machine: its speed and width wander.
      hand += (g.gauss() * 3 - hand) * 0.01; vph += (2 * Math.PI * rate * (1 + 0.1 * hand) * block) / SR;
      const vib = Math.sin(vph) * (1 + 0.35 * hand) * Math.min(1, Math.max(0, t - wait) / (0.25 + 0.45 * waits));
      const slide = slideTo ? slideTo * (0.5 - 0.5 * Math.cos(Math.PI * clamp((t - seconds * slideAt) / 0.22, 0, 1))) : 0;
      const f = f0 * cents(off + depth * vib + 3 * Math.sin(2 * Math.PI * drift[0] * t + ph[1]) + 2 * Math.sin(2 * Math.PI * drift[1] * t + ph[2]) - 16 * Math.exp(-t / 0.05) + 100 * slide);
      // The arm: slow changes of weight and speed, about 1 dB, and brighter with more weight.
      pressure += (g.gauss() * 5 - pressure) * 0.012;
      const env = (1 - Math.exp(-((t / up) ** 1.4) * 2.2)) * Math.min(1, left / release) ** 1.3 * gainOf(swell * (Math.sin(Math.PI * clamp(t / (seconds - late), 0, 1)) - 1)) * Math.max(0.3, 1 + 0.22 * pressure) * (tremolo ? 1 - tremolo * (0.5 + 0.5 * Math.cos(2 * Math.PI * 11.5 * t + ph[3])) : 1);
      const bright = top * (0.55 + 0.45 * Math.min(1, t / (up * 1.6))) * Math.max(0.4, 1 + 0.25 * pressure);
      // Before the string settles into its swing, the hair scrapes it.
      const scrape = env + bite * 0.5 * Math.min(1, left / release) * (1 - Math.exp(-t / 0.004)) * Math.exp(-t / (0.02 + 0.1 * Math.min(up, 0.4)));
      // The body is fixed while the pitch moves, so vibrato makes every harmonic breathe on its own.
      for (let h = 1; h <= H; h++) goal[h] = (level * env * gainOf(body.db(f * h, 0)) * Math.min(1, ((f * h) / low) ** 1.5) * (1 + ((f * h) / bright) ** 2) ** -0.8) / h ** 0.8;
      const dp = f / SR;
      for (let j = 0; j < block && i + j < N; j++) {
        phase += dp; if (phase > 1) phase -= 1;
        const s = Math.sin(2 * Math.PI * phase), c2 = 2 * Math.cos(2 * Math.PI * phase); let a0 = 0, a1 = s, x = 0;
        for (let h = 1; h <= H; h++) { amp[h] += (goal[h] - amp[h]) * 0.02; x += a1 * amp[h]; const a2 = c2 * a1 - a0; a0 = a1; a1 = a2; }
        // Hair on string: noise that comes in bursts, once a cycle, as the string slips.
        x += tone.run(bow.run(g.gauss())) * noise * level * scrape * 0.55 * (0.35 + 1.1 * (1 - phase) ** 3);
        out.l[i + j] += x * gl; out.r[i + j] += x * gr;
      }
    }
  }
  return out;
}

/** Breath over an edge or through a soft reed: a low flute (reed 0) to a dark clarinet (reed 1). */
export function wind(note: number, vel: number, seconds: number, seed: number, o: { reed?: number; air?: number; vibrato?: number; attack?: number; release?: number; slideTo?: number; slideAt?: number; /** One breath: the note grows by this many dB to a little before its middle, and sinks again. Louder is brighter. */ swell?: number } = {}): Audio {
  const { swell = 0, reed = 0, air = 1, vibrato = 1, attack = 0.12, release = 0.35, slideTo = 0, slideAt = 0.6 } = o, out = audio(seconds), g = new Rng(seed), N = out.l.length, f0 = midiHz(note), ph = g.next() * 6.28, rate = g.range(4.4, 5.2);
  // A flute has few harmonics. A clarinet's closed tube gives the odd ones, as far as its open holes reflect (about 1500 Hz, more when blown hard). The even ones come in near there.
  const H = Math.round(8 + 16 * reed), cut = 1500 + 900 * vel, flute = [1, 0.42, 0.2, 0.07, 0.035, 0.015, 0.008, 0];
  const reedy = (h: number) => { const f = f0 * h; return ((h % 2 ? 1 : 0.04 + 0.5 * Math.min(1, f / cut) ** 2) / h ** 0.6) * (1 + (f / cut) ** 2) ** -1.2; };
  const harm = Array.from({ length: H }, (_, i) => (flute[i] ?? 0) * (1 - reed) + reedy(i + 1) * reed), amp = harm.map(() => 0), over = reed > 0.5 ? 2 : 1; // a flute overblows to the octave, a clarinet to the twelfth
  const jet = new Biquad("bp", f0 * 2, 1.1), tone1 = new Biquad("bp", f0, 14), hiss = new Biquad("bp", 2600, 0.5), wood = new Biquad("lp", 2400 + 1800 * vel); let phase = 0, puff = 0, lean = 0, goalLean = g.range(-0.6, 0.6);
  for (let i = 0; i < N; i += 64) {
    const t = i / SR, left = (N - i) / SR, vib = Math.sin(2 * Math.PI * rate * t + ph) * clamp((t - 0.35) / 0.8, 0, 1) * vibrato; puff += (g.gauss() - puff) * 0.04;
    // Over a phrase the player leans in and out, twice a second or so: louder is also brighter.
    if (g.next() < 0.003) goalLean = g.range(-1, 1); lean += (goalLean - lean) * 0.006;
    const env = (1 - Math.exp(-((t / attack) ** 1.5) * 2)) * Math.min(1, left / release) ** 1.4 * gainOf(swell * (Math.sin(Math.PI * (i / N) ** 0.8) - 1)) * (1 + 0.16 * vib + 0.14 * puff + 0.24 * lean), slide = slideTo * (0.5 - 0.5 * Math.cos(Math.PI * clamp((t - seconds * slideAt) / 0.18, 0, 1)));
    const f = f0 * cents(6 * vib + 3 * puff - 25 * Math.exp(-t / 0.03) + 100 * slide + 3 * Math.sin(1.7 * t)), chiff = Math.exp(-t / 0.05);
    // The breath's own resonances follow the note, also through a slide.
    jet.set("bp", f * (2 + reed), 1.1); tone1.set("bp", f, 14);
    for (let j = 0; j < 64 && i + j < N; j++) {
      phase += f / SR; if (phase > 1) phase -= 1; let x = 0;
      for (let h = 0; h < H; h++) { const goal = harm[h] * env ** (1 + Math.min(2.4, 0.3 * h)) * (h === over ? 1 + chiff : 1); amp[h] += (goal - amp[h]) * 0.004; x += amp[h] * Math.sin(2 * Math.PI * (h + 1) * phase); }
      const w = g.gauss(), b = air * (1 - 0.7 * reed) * (env * 0.85 + 0.6 * chiff * Math.min(1, t / 0.008));
      x = wood.run(x * 0.2 + b * (jet.run(w) * 0.16 + tone1.run(w) * 0.5)) + b * hiss.run(w) * 0.012;
      out.l[i + j] = x; out.r[i + j] = x;
    }
  }
  return out;
}

// ------------------------------------------------------------------ drums

/** Ratios of the first modes of a round skin. */
const SKIN = [1, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156, 3.501, 3.6, 3.652, 4.06, 4.154];
/** A bass drum: a felt or wooden beater, a front skin that drops in pitch as it settles, and a shell. */
export function kick(vel: number, seed: number, o: { hz?: number; drop?: number; length?: number; beater?: number; ring?: number; seconds?: number; /** Falls from this many semitones up, with this time constant, instead of by `drop`. It sets the phase against a held bass, and leaves more body at 80 to 160 Hz. */ fall?: [semitones: number, seconds: number]; /** Moves the tones of the beater and the shell: under 1 is a bigger drum. */ shell?: number } = {}): Audio {
  const { fall, shell = 1, hz = 52, drop = 1.1, length = 0.32, beater = 0.5, ring: skin = 0.5, seconds = 0.7 } = o, out = audio(seconds), g = new Rng(seed), v = 0.5 + 0.5 * vel;
  let phase = 0; const lp = new Biquad("lp", 500 + 2600 * beater), hp = new Biquad("hp", 60);
  for (let i = 0; i < out.l.length; i++) {
    const t = i / SR, f = fall ? hz * 2 ** ((fall[0] / 12) * Math.exp(-t / fall[1])) : hz * (1 + drop * v * Math.exp(-t / 0.018) + 0.22 * Math.exp(-t / 0.09)); phase += f / SR;
    const x = Math.sin(2 * Math.PI * phase) * Math.exp(-((t / length) ** 1.25) * 2.4) * (1 - Math.exp(-t / 0.0012)) * 0.9, n = g.gauss() * Math.exp(-t / (0.0022 + 0.003 * (1 - beater)));
    const y = x + hp.run(lp.run(n)) * (0.16 + 0.5 * beater) * v; out.l[i] = y; out.r[i] = y;
  }
  // The beater's knock: skin and wood together, short, in the middle of the spectrum.
  for (const [f, a, t] of [[310, 0.5, 0.05], [720, 0.45, 0.032], [1240, 0.5, 0.026], [1900, 0.4, 0.02], [2750, 0.22, 0.014], [3900, 0.1, 0.01]]) ring(out, 0, f * shell * cents(g.gauss() * 20), g.next() * 6, a * 1.1 * beater * v, a * 1.1 * beater * v, 6.91 / (t * 2), 0, 1, 0.0005);
  // Upper modes of the skin and shell. They are what tells a drum from a sine.
  SKIN.slice(1).forEach((r, i) => { const a = (0.12 * skin * v * g.range(0.6, 1.3)) / (1 + 0.35 * i), p = g.range(0.35, 0.65); ring(out, 0, hz * 1.55 * r, g.next() * 3, a * 2 * p, a * 2 * (1 - p), 6.91 / (0.2 / (1 + 0.25 * i)), 0, 1, 0.0008); });
  for (const f of [176, 243, 318, 455]) ring(out, 0, f * shell * cents(g.gauss() * 12), g.next() * 6, 0.05 * skin * v, 0.05 * skin * v, 6.91 / 0.07, 0, 1, 0.0006);
  return out;
}
/** A snare drum. The wires answer the lower skin: they come a moment late, rattle with it and stop when it stops. */
export function snare(vel: number, seed: number, o: { hz?: number; wires?: number; ring?: number; length?: number; brush?: number; dark?: number; seconds?: number } = {}): Audio {
  const { hz = 188, wires = 1, ring: skin = 0.6, length = 0.11, brush = 0, dark = 0.3, seconds = 0.6 } = o, out = audio(seconds), g = new Rng(seed), v = 0.25 + 0.75 * vel, off = g.range(0.6, 1.4); // where the stick lands
  SKIN.forEach((r, i) => { const a = 0.42 * v * (i === 0 ? 0.6 : (skin * off * g.range(0.5, 1.2)) / (1 + 0.55 * i)), p = g.range(0.38, 0.62), bend = i < 2 ? 1 + 0.05 * v : 1; for (const [m, w] of [[bend, 0.35], [1, 0.75]]) ring(out, 0, hz * r * m * cents(g.gauss() * 5), g.next() * 0.6, a * w * 2 * p, a * w * 2 * (1 - p), (6.91 / (0.24 * (0.35 + skin) / (1 + 0.35 * i))) * (m > 1 ? 4 : 1), 0, 1, 0.0005 + 0.004 * brush); });
  // Wires: about twenty steel coils, each a comb of its own, over noise shaped by how fast the skin moves.
  const top = (9500 - 5000 * dark) * (0.55 + 0.45 * v), bands = [0, 1].map(() => [new Biquad("hp", 480), new Biquad("bell", g.range(950, 1250), 1.1, 7), new Biquad("bell", g.range(1900, 2400), 1.4, 5), new Biquad("bell", g.range(3800, 5200), 1, 4), new Biquad("lp", top, 0.6)]);
  let e = 0, body = 1; const delay = 0.0011;
  for (let i = 0; i < out.l.length; i++) {
    const t = i / SR - delay; if (t < 0) continue;
    const goal = Math.exp(-((t / (length * (0.6 + 0.4 * v))) ** 0.85) * 2.3) * (1 - brush * Math.exp(-t / 0.02)); e += (goal - e) * 0.03; body = 0.72 + 0.28 * Math.sin(2 * Math.PI * hz * t);
    const rattle = g.next() < 0.25 ? 1.7 : 0.75, shared = g.gauss();
    [out.l, out.r].forEach((x, c) => { let y = (0.6 * shared + 0.55 * g.gauss()) * rattle; for (const f of bands[c]) y = f.run(y); x[i] += y * e * body * wires * v ** 1.2 * 0.55; });
  }
  // Stick on skin, or the sweep of a brush.
  const lp = new Biquad("lp", 5200 - 2500 * dark), hp = new Biquad("hp", 500);
  for (let i = 0; i < 0.09 * SR; i++) { const t = i / SR, x = hp.run(lp.run(g.gauss())) * v * (1 - brush) * 0.3 * Math.exp(-t / 0.0022); out.l[i] += x; out.r[i] += x; }
  return out;
}
/** A stick across the rim: wood on steel, with the shell behind it. */
export function rim(vel: number, seed: number, o: { hz?: number; seconds?: number } = {}): Audio {
  const { hz = 410, seconds = 0.4 } = o, out = audio(seconds), g = new Rng(seed), v = 0.3 + 0.7 * vel;
  for (const [r, a, t] of [[0.46, 0.35, 0.1], [1, 0.8, 0.06], [2.53, 0.6, 0.035], [4.1, 0.55, 0.028], [5.9, 0.3, 0.02], [8.4, 0.2, 0.014], [11.7, 0.1, 0.01]]) { const p = g.range(0.4, 0.6), x = a * 0.4 * v * g.range(0.75, 1.25); ring(out, 0, hz * r * cents(g.gauss() * 14), g.next() * 2, x * 2 * p, x * 2 * (1 - p), 6.91 / (t * 1.6), 0, 1, 0.0003); }
  return out;
}
/** A tom, or with a low `hz` and `felt` a soft floor drum. */
export function tom(hz: number, vel: number, seed: number, o: { length?: number; felt?: number; seconds?: number } = {}): Audio {
  const { length = 0.5, felt = 0.3, seconds = 0.9 } = o, out = audio(seconds), g = new Rng(seed), v = 0.3 + 0.7 * vel;
  SKIN.forEach((r, i) => { const a = (0.5 * v * (i ? g.range(0.35, 0.8) : 1)) / (1 + (0.5 + felt) * i), p = g.range(0.35, 0.65); for (const [m, w, k] of [[1.07, 0.4, 5], [1, 0.7, 1]]) ring(out, 0, hz * r * m, g.next() * 0.8, a * w * 2 * p, a * w * 2 * (1 - p), (6.91 * k) / (length / (1 + 0.45 * i)), 0, 1, 0.0006 + 0.002 * felt); });
  const lp = new Biquad("lp", 4500 - 3800 * felt); for (let i = 0; i < 0.04 * SR; i++) { const x = lp.run(g.gauss()) * 0.35 * v * Math.exp(-i / (0.003 * SR)); out.l[i] += x; out.r[i] += x; }
  return out;
}
/** Bronze: hundreds of modes, closer together the higher they are. Low ones start at once, high ones a moment later as the plate shares its energy. */
function plate(out: Audio, g: Rng, count: number, lo: number, hi: number, t60: (f: number) => number, level: (f: number) => number, build: number): void {
  for (let i = 0; i < count; i++) {
    const f = lo + (hi - lo) * ((i + g.next()) / count) ** 1.25, a = (level(f) * (0.4 + 0.9 * Math.abs(g.gauss()))) / Math.sqrt(count), p = g.next(), t = t60(f) * g.range(0.6, 1.5);
    ring(out, 0, f, g.next() * 6.28, a * (0.35 + p), a * (1.35 - p), 6.91 / t, 0, 1, 0.0004 + build * (f / hi) * g.range(0.5, 1.5));
  }
}
/** Hi-hats. `open` 0 is shut tight, 1 is loose. The two plates chatter, which adds noise on the ring. */
export function hat(vel: number, seed: number, o: { open?: number; dark?: number; seconds?: number } = {}): Audio {
  const { open = 0, dark = 0.3, seconds = 0.2 + 0.9 * open } = o, out = audio(seconds), g = new Rng(seed), v = 0.3 + 0.7 * vel, t = Math.max(0.04, 0.075 + 0.8 * open), top = 9500 - 4500 * dark;
  plate(out, g, 260, 420, 15000, (f) => t * (1.25 - 0.6 * (f / 15000)), (f) => v * 0.9 * Math.min(1, (f / 3200) ** 1.3) * (1 + (f / (top * (0.6 + 0.6 * v))) ** 2) ** -0.9, 0.0008);
  for (const [f, a] of [[640, 0.03], [1180, 0.03], [2350, 0.03]]) ring(out, 0, f * cents(g.gauss() * 30), g.next(), a * v, a * v, 6.91 / 0.02, 0, 1, 0.0003); // the stick
  const bands = [0, 1].map(() => [new Biquad("hp", 4200), new Biquad("lp", top)]); let e = 0;
  for (let i = 0; i < out.l.length; i++) { if (g.next() < 0.01 + 0.03 * (1 - open)) e = g.range(0.4, 1); e *= 0.992; const env = 0.13 * v * Math.exp(-i / SR / (t * 0.28)) * (0.5 + e); [out.l, out.r].forEach((x, c) => { let y = g.gauss(); for (const b of bands[c]) y = b.run(y); x[i] += y * env; }); }
  return out;
}
/** A cymbal: a ride tap (`crash` 0) or a crash that blooms (1). */
export function cymbal(vel: number, seed: number, o: { crash?: number; dark?: number; seconds?: number } = {}): Audio {
  const { crash = 1, dark = 0.5, seconds = 3.5 } = o, out = audio(seconds), g = new Rng(seed), v = 0.3 + 0.7 * vel, top = 8500 - 5000 * dark;
  plate(out, g, 700, 180, 14000, (f) => (3.6 * (0.5 + 0.5 * crash)) / (1 + (f / 5200) ** 1.3), (f) => v * 0.7 * Math.min(1, (f / (500 + 1500 * (1 - crash))) ** 1.1) * (1 + (f / top) ** 2) ** -0.85, 0.05 * crash + 0.002);
  for (const f of [2700, 3900, 5400]) ring(out, 0, f * cents(g.gauss() * 40), g.next(), 0.12 * v * (1 - crash), 0.12 * v * (1 - crash), 6.91 / 0.03, 0, 1, 0.0003);
  return out;
}
/** Seeds in a gourd or a tube: many small collisions, driven by the hand. `sweep` 0 is a short flick, 1 a long pull. */
export function shaker(vel: number, seed: number, o: { hz?: number; sweep?: number; seeds?: number; dark?: number; seconds?: number } = {}): Audio {
  const { hz = 4300, sweep = 0.3, seeds = 1, dark = 0.3, seconds = 0.16 + 0.16 * sweep } = o, out = audio(seconds), g = new Rng(seed), v = 0.3 + 0.7 * vel, peak = 0.006 + 0.05 * sweep, fall = 0.022 + 0.05 * sweep;
  const res = [0, 1].map(() => [new Biquad("bp", hz * g.range(0.97, 1.03), 2.2), new Biquad("bp", hz * 1.72 * g.range(0.97, 1.03), 2.5), new Biquad("bp", hz * 0.46, 1.6)]), lp = [0, 1].map(() => new Biquad("lp", 12000 - 6500 * dark)); let hit = [0, 0];
  for (let i = 0; i < out.l.length; i++) {
    const t = i / SR, force = t < peak ? (t / peak) ** 2 : Math.exp(-(t - peak) / fall); hit = hit.map((h) => h * 0.955);
    if (g.next() < 0.07 * seeds * (0.15 + force)) { const a = force * g.next() ** 1.5 * 2, p = g.range(0.2, 0.8); hit[0] += a * p * 2; hit[1] += a * (1 - p) * 2; }
    [out.l, out.r].forEach((x, c) => { const n = g.gauss() * hit[c], [a, b, d] = res[c]; x[i] = lp[c].run(a.run(n) + 0.6 * b.run(n) + 0.35 * d.run(n)) * v; });
  }
  return out;
}
/** Several pairs of hands, never quite together. */
export function clap(vel: number, seed: number, o: { hands?: number; dark?: number; seconds?: number } = {}): Audio {
  const { hands = 5, dark = 0.4, seconds = 0.5 } = o, out = audio(seconds), g = new Rng(seed), v = 0.3 + 0.7 * vel;
  for (let h = 0; h < hands; h++) {
    const at = Math.round((h ? g.range(0.002, 0.026) : 0) * SR), a = v * g.range(0.5, 1), palm = new Biquad("bp", g.range(850, 1500), 1.5), skin = new Biquad("bp", g.range(1900, 3200), 0.9), lp = new Biquad("lp", 9000 - 5000 * dark), p = g.range(0.2, 0.8), t = g.range(0.012, 0.03);
    for (let i = 0; i < 0.25 * SR && at + i < out.l.length; i++) { const n = g.gauss() * Math.exp(-i / (t * SR)) * Math.min(1, i / 12), y = lp.run(palm.run(n) * 1.6 + skin.run(n)) * a; out.l[at + i] += y * p; out.r[at + i] += y * (1 - p); }
  }
  return out;
}
/** Fingers or soft wood on a hollow box. */
export const woodKnock = (hz: number, vel: number, seed: number, seconds = 0.4): Audio => {
  const out = audio(seconds), g = new Rng(seed), v = 0.3 + 0.7 * vel;
  for (const [r, a, t] of [[1, 1, 0.12], [1.52, 0.5, 0.08], [2.31, 0.45, 0.06], [3.4, 0.3, 0.045], [4.9, 0.2, 0.03], [7.2, 0.1, 0.02]]) { const p = g.range(0.35, 0.65), x = 0.35 * a * v * g.range(0.7, 1.3); ring(out, 0, hz * r * cents(g.gauss() * 10), g.next(), x * 2 * p, x * 2 * (1 - p), 6.91 / t, 0, 1, 0.0006); }
  const lp = new Biquad("lp", 1600 + 1800 * v); for (let i = 0; i < 0.03 * SR; i++) { const x = lp.run(g.gauss()) * 0.25 * v * Math.exp(-i / (0.004 * SR)); out.l[i] += x; out.r[i] += x; }
  return out;
};
