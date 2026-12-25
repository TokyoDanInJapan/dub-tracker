// Signal helpers for the modelled instruments (models.ts). Pure TypeScript with seeded random numbers, so a sample
// comes out the same every time it is built.

export const SR = 44100;
export interface Audio { l: Float32Array; r: Float32Array }

export const audio = (seconds: number): Audio => { const n = Math.max(1, Math.round(seconds * SR)); return { l: new Float32Array(n), r: new Float32Array(n) }; };
export const midiHz = (n: number) => 440 * 2 ** ((n - 69) / 12);
export const gainOf = (db: number) => 10 ** (db / 20);
export const cents = (c: number) => 2 ** (c / 1200);
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Seeded random numbers. */
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0; for (let i = 0; i < 4; i++) this.next(); }
  /** 0 to 1. */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  /** About normal, with spread 1. */
  gauss() { return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(2 * Math.PI * this.next()); }
}
/** A number from text, to seed one sound. */
export const seedOf = (text: string) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h | 0; };

/** Add a decaying sine from frame `at`. `rate` is its decay in nepers a second. A second, slower decay can follow at `after` of its level. */
export function ring(out: Audio, at: number, hz: number, phase: number, ampL: number, ampR: number, rate: number, after = 0, slowRate = rate, rise = 0): void {
  if (hz <= 0 || hz > SR * 0.47) return;
  const { l, r } = out, w = (2 * Math.PI * hz) / SR, c = Math.cos(w), s = Math.sin(w);
  let x = Math.sin(phase), y = Math.cos(phase), fast = 1 - after, slow = after, up = rise ? 1 : 0;
  const kf = Math.exp(-rate / SR), ks = Math.exp(-slowRate / SR), ku = rise ? Math.exp(-1 / (rise * SR)) : 0;
  for (let i = Math.max(0, Math.round(at)); i < l.length; i++) {
    const e = (fast + slow) * (1 - up);
    l[i] += x * e * ampL; r[i] += x * e * ampR;
    const nx = x * c + y * s; y = y * c - x * s; x = nx;
    fast *= kf; slow *= ks; up *= ku;
    if ((i & 1023) === 0 && fast + slow < 1e-6) break;
  }
}

/** A biquad (RBJ), with its state. */
export class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0; private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  constructor(kind: "lp" | "hp" | "bp" | "bell" | "low" | "high", hz: number, q = 0.7071, db = 0) { this.set(kind, hz, q, db); }
  set(kind: "lp" | "hp" | "bp" | "bell" | "low" | "high", hz: number, q = 0.7071, db = 0) {
    const w = (2 * Math.PI * clamp(hz, 5, SR * 0.48)) / SR, c = Math.cos(w), a = Math.sin(w) / (2 * q), A = 10 ** (db / 40), sq = 2 * Math.sqrt(A) * a;
    let b: number[], d: number[];
    if (kind === "lp") { b = [(1 - c) / 2, 1 - c, (1 - c) / 2]; d = [1 + a, -2 * c, 1 - a]; }
    else if (kind === "hp") { b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]; d = [1 + a, -2 * c, 1 - a]; }
    else if (kind === "bp") { b = [a, 0, -a]; d = [1 + a, -2 * c, 1 - a]; }
    else if (kind === "bell") { b = [1 + a * A, -2 * c, 1 - a * A]; d = [1 + a / A, -2 * c, 1 - a / A]; }
    else {
      const k = kind === "low" ? 1 : -1;
      b = [A * (A + 1 - k * (A - 1) * c + sq), k * 2 * A * (A - 1 - k * (A + 1) * c), A * (A + 1 - k * (A - 1) * c - sq)];
      d = [A + 1 + k * (A - 1) * c + sq, -k * 2 * (A - 1 + k * (A + 1) * c), A + 1 + k * (A - 1) * c - sq];
    }
    this.b0 = b[0] / d[0]; this.b1 = b[1] / d[0]; this.b2 = b[2] / d[0]; this.a1 = d[1] / d[0]; this.a2 = d[2] / d[0];
  }
  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}
type FilterSpec = [kind: "lp" | "hp" | "bp" | "bell" | "low" | "high", hz: number, q?: number, db?: number];
/** Filter both sides in place. */
export function filter(a: Audio, ...specs: FilterSpec[]): Audio {
  for (const [kind, hz, q, db] of specs) for (const x of [a.l, a.r]) { const f = new Biquad(kind, hz, q, db); for (let i = 0; i < x.length; i++) x[i] = f.run(x[i]); }
  return a;
}
export function add(into: Audio, from: Audio, at = 0, gl = 1, gr = gl): Audio {
  const o = Math.round(at * SR), n = Math.min(from.l.length, into.l.length - o);
  for (let i = Math.max(0, -o); i < n; i++) { into.l[i + o] += from.l[i] * gl; into.r[i + o] += from.r[i] * gr; }
  return into;
}
export const scale = (a: Audio, g: number): Audio => { for (const x of [a.l, a.r]) for (let i = 0; i < x.length; i++) x[i] *= g; return a; };
export const peakOf = (a: Audio) => { let p = 0; for (const x of [a.l, a.r]) for (const v of x) p = Math.max(p, Math.abs(v)); return p; };
/** Soft, slightly uneven saturation, as from tape or a transformer. `amount` 0 to 1. */
export function warm(a: Audio, amount: number): Audio {
  const p = peakOf(a) || 1, k = 0.3 + 2.2 * amount, bias = 0.12 * amount, zero = Math.tanh(bias), top = Math.tanh(k + bias) - zero;
  for (const x of [a.l, a.r]) for (let i = 0; i < x.length; i++) x[i] = ((Math.tanh((x[i] / p) * k + bias) - zero) / top) * p;
  return a;
}
/** Slow and fast drift of the pitch, as on worn tape, in cents. */
export function wow(a: Audio, slow: number, fast: number, seed: number): Audio {
  const g = new Rng(seed), p = [g.next(), g.next(), g.next()].map((x) => x * 6.283), f = [g.range(0.3, 0.7), g.range(0.9, 1.6), g.range(5, 8)], n = a.l.length;
  const d = [slow, slow * 0.4, fast].map((c, j) => ((cents(c) - 1) * SR) / (2 * Math.PI * f[j]));
  const warp = (x: Float32Array) => {
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let t = i; for (let j = 0; j < 3; j++) t += d[j] * (Math.sin((2 * Math.PI * f[j] * i) / SR + p[j]) - Math.sin(p[j]));
      const k = Math.floor(t), u = t - k; if (k < 1 || k + 2 >= n) { y[i] = k < 1 ? x[i] : 0; continue; }
      const c0 = x[k], c1 = 0.5 * (x[k + 1] - x[k - 1]), c2 = x[k - 1] - 2.5 * x[k] + 2 * x[k + 1] - 0.5 * x[k + 2], c3 = 0.5 * (x[k + 2] - x[k - 1]) + 1.5 * (x[k] - x[k + 1]);
      y[i] = ((c3 * u + c2) * u + c1) * u + c0;
    }
    return y;
  };
  return { l: warp(a.l), r: warp(a.r) };
}
/** Set the width: `side` scales what differs between the two sides, and below `mono` Hz they are the same, as bass should be. */
export function widen(a: Audio, side: number, mono = 220): Audio {
  const hp = [new Biquad("hp", mono), new Biquad("hp", mono * 0.8, 0.6)];
  for (let i = 0; i < a.l.length; i++) { const m = (a.l[i] + a.r[i]) / 2, s = hp[1].run(hp[0].run((a.l[i] - a.r[i]) / 2)) * side; a.l[i] = m + s; a.r[i] = m - s; }
  return a;
}
/** Short fades at both ends, and an even loudness: the peak goes to `db`. */
export function finish(a: Audio, db = -3, fadeOut = 0.06, fadeIn = 0): Audio {
  const n = a.l.length, o = Math.min(n, Math.round(fadeOut * SR)), k = Math.round(fadeIn * SR);
  for (const x of [a.l, a.r]) {
    const f = new Biquad("hp", 18); for (let i = 0; i < n; i++) x[i] = f.run(x[i]);
    for (let i = 0; i < o; i++) x[n - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / o);
    for (let i = 0; i < k; i++) x[i] *= i / k;
  }
  return scale(a, gainOf(db) / (peakOf(a) || 1));
}
/** The same loudness for every sample of an instrument: the loudest `seconds` go to `db` RMS. The peak stays under -1 dB. */
export function level(a: Audio, db: number, seconds: number): Audio {
  const n = a.l.length, h = Math.min(n, Math.round(seconds * SR)); let sum = 0, top = 0;
  for (let i = 0; i < n; i++) { sum += a.l[i] ** 2 + a.r[i] ** 2; if (i >= h) sum -= a.l[i - h] ** 2 + a.r[i - h] ** 2; if (i >= h - 1) top = Math.max(top, sum); }
  return scale(a, Math.min(gainOf(db) / (Math.sqrt(top / (2 * h)) || 1), gainOf(-1) / (peakOf(a) || 1)));
}

// ------------------------------------------------------------------ rooms

function fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = (inverse ? 1 : -1) * Math.sin((2 * Math.PI * i) / n); }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) for (let j = 0; j < h; j++) {
      const c = cos[j * step], s = sin[j * step], p = i + j, q = p + h, tr = re[q] * c - im[q] * s, ti = re[q] * s + im[q] * c;
      re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
export interface RoomSpec { /** Seconds to fall 60 dB in the middle. */ t60: number; /** Metres to the nearest wall: sets when the first reflections come. */ size?: number; /** Hz over which the walls absorb. */ dark?: number; seed?: number }
const rooms = new Map<string, Audio>();
/** The impulse response of a room: early reflections, then a tail whose highs die first. The two sides differ, so mono sounds become wide. */
function response({ t60, size = 4, dark = 3500, seed = 1 }: RoomSpec): Audio {
  const key = [t60, size, dark, seed].join(), had = rooms.get(key); if (had) return had;
  const out = audio(t60 * 1.1 + 0.05), g = new Rng(seed);
  [out.l, out.r].forEach((x) => {
    for (let k = 1; k < 9; k++) { const t = (size * (0.7 + 0.55 * k + g.range(-0.3, 0.3))) / 343; const i = Math.round(t * SR); if (i < x.length) x[i] += (g.next() < 0.5 ? -1 : 1) * 0.8 * 0.76 ** k; }
    const first = Math.round((size * 1.6 / 343) * SR);
    // Three bands of noise with their own decays.
    for (const [lo, hi, t] of [[60, 500, t60 * 1.1], [500, dark, t60 * 0.85], [dark, 11000, t60 * 0.35]]) {
      const hp = new Biquad("hp", lo), lp = new Biquad("lp", hi), k = 6.91 / (t * SR), band = 0.055 * (lo >= dark ? 0.4 : lo < 100 ? 0.8 : 1); // the same density in each band: a room is not louder where a band is narrow
      for (let i = first; i < x.length; i++) x[i] += lp.run(hp.run(g.gauss())) * band * Math.exp(-k * (i - first)) * Math.min(1, (i - first) / (0.012 * SR));
    }
    const lp = new Biquad("lp", dark * 2.2, 0.6); for (let i = 0; i < x.length; i++) x[i] = lp.run(x[i]);
  });
  let e = 0; for (const x of [out.l, out.r]) for (const v of x) e += v * v;
  // `wet` is the level of the room for a sound in the middle of the spectrum. The response holds little above `dark`, so its energy is spread over that much of the band.
  scale(out, Math.sqrt(Math.min(1, (1.3 * dark) / (SR / 2))) / Math.sqrt(e / 2)); rooms.set(key, out); return out;
}
/** Put a sound in a room: `wet` is the level of the room against the direct sound, in dB. The length stays. */
export function room(a: Audio, wet: number, spec: RoomSpec): Audio {
  const h = response(spec), n = a.l.length; let size = 1; while (size < n + h.l.length) size <<= 1;
  const out: Audio = { l: a.l.slice(), r: a.r.slice() }, g = gainOf(wet);
  // Both sides at once, as the real and imaginary part. Each side of the room hears mostly its own side of the sound.
  for (const [src, ir, dst] of [[0, h.l, out.l], [1, h.r, out.r]] as const) {
    const re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < n; i++) re[i] = src ? 0.7 * a.r[i] + 0.3 * a.l[i] : 0.7 * a.l[i] + 0.3 * a.r[i];
    im.set(ir); fft(re, im, false);
    const zr = new Float64Array(size), zi = new Float64Array(size);
    for (let k = 0; k < size; k++) { // the product of the two spectra packed in one transform
      const m = (size - k) & (size - 1), ar = (re[k] + re[m]) / 2, ai = (im[k] - im[m]) / 2, br = (im[k] + im[m]) / 2, bi = (re[m] - re[k]) / 2;
      zr[k] = ar * br - ai * bi; zi[k] = ar * bi + ai * br;
    }
    fft(zr, zi, true); for (let i = 0; i < n; i++) dst[i] += g * zr[i];
  }
  return out;
}
/** A fixed, uneven response over frequency, in dB: how a wooden body passes some tones and holds others back. Two sides differ. */
export class Body {
  private pts: number[][];
  private perOctave: number;
  constructor(seed: number, spread: number, perOctave = 9) { const g = new Rng(seed); this.perOctave = perOctave; this.pts = [0, 1].map(() => Array.from({ length: 11 * perOctave }, () => g.gauss() * spread)); }
  db(hz: number, side: 0 | 1): number { const x = clamp(Math.log2(Math.max(hz, 16) / 16) * this.perOctave, 0, 11 * this.perOctave - 1.001), i = Math.floor(x), u = x - i, p = this.pts[side], s = u * u * (3 - 2 * u); return p[i] * (1 - s) + p[i + 1] * s; }
  gain(hz: number, side: 0 | 1) { return gainOf(this.db(hz, side)); }
}

/** Half the sample rate, for sounds with nothing above 8 kHz: half the memory. */
export function halfRate(a: Audio): Audio {
  const one = (x: Float32Array) => { const f = [new Biquad("lp", 8600, 0.54), new Biquad("lp", 8600, 1.31)], y = x.map((v) => f[1].run(f[0].run(v))); return Float32Array.from({ length: x.length >> 1 }, (_, i) => y[2 * i]); };
  return { l: one(a.l), r: one(a.r) };
}
/** A stereo 16-bit WAV with a little dither. */
export function wavBytes(a: Audio, rate = SR): Uint8Array {
  const n = a.l.length, b = new Uint8Array(44 + n * 4), v = new DataView(b.buffer), g = new Rng(n), text = (o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  text(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true);
  v.setUint16(32, 4, true); v.setUint16(34, 16, true); text(36, "data"); v.setUint32(40, n * 4, true);
  const q = (x: number) => clamp(Math.round(x * 32767 + g.next() - g.next()), -32768, 32767);
  for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, q(a.l[i]), true); v.setInt16(46 + i * 4, q(a.r[i]), true); }
  return b;
}
