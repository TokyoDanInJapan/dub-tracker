// The reference panel's comparison statistics (PLAN.md §20.18): band levels, crest factor and
// side against mid over 3 s windows, from one packed complex FFT per hop. Pure, so the meter
// worklet and the tests share it.

export const BANDS: readonly [number, number][] = [[20, 60], [60, 120], [120, 250], [250, 600], [600, 1500], [1500, 4000], [4000, 11000]];
export const SIDE_MID_BANDS: readonly [number, number][] = [[0, 150], [150, 1000], [1000, 11000]];
const TOTAL: [number, number] = [20, 11000];
/** Side/mid readout when mid is silent. */
export const SIDE_MID_CAP = 40;

export interface AnalysisSummary {
  /** Band power relative to the 20 Hz to 11 kHz total, in dB. Null before the first hop. */
  bands: (number | null)[];
  /** Sample peak against stereo RMS over the window, in dB, or null in silence. */
  crest: number | null;
  /** 10 log10(side / mid) per band; "mono" when side is 100 dB under mid; capped at +40 dB. */
  sideMid: (number | "mono" | null)[];
  /** Stereo RMS over the window, in dBFS, or null in silence. */
  rms: number | null;
}

/** An in-place radix-2 complex FFT of a fixed size. */
class Fft {
  readonly n: number;
  private cos: Float64Array;
  private sin: Float64Array;
  private rev: Uint32Array;
  constructor(n: number) {
    this.n = n;
    this.cos = new Float64Array(n / 2); this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / n); this.sin[i] = -Math.sin((2 * Math.PI * i) / n); }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.rev[i] = r; }
  }
  run(re: Float64Array, im: Float64Array) {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const j = this.rev[i];
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const c = this.cos[k * step], s = this.sin[k * step];
          const a = start + k, b = a + half;
          const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
  }
}

/**
 * Running statistics over a window of `windowSeconds`. Push stereo audio in any chunk sizes; each
 * `hop` frames it transforms the last `size` frames (Hann window) with L and R packed into one
 * complex FFT.
 */
export class Analysis {
  private readonly size: number;
  private readonly hop: number;
  private readonly fft: Fft;
  private readonly win: Float64Array;
  private readonly bin: (hz: number) => number;
  private ringL: Float32Array;
  private ringR: Float32Array;
  private write = 0;
  private sinceHop = 0;
  private filled = 0;
  private re: Float64Array;
  private im: Float64Array;
  /** Per hop: band powers, side and mid powers, the total, sample peak and summed stereo energy. */
  private readonly frames: number;
  private bandRing: Float64Array;
  private sideRing: Float64Array;
  private midRing: Float64Array;
  private totalRing: Float64Array;
  private peakRing: Float64Array;
  private energyRing: Float64Array;
  private hops = 0;
  private hopPeak = 0;
  private hopEnergy = 0;

  constructor(rate: number, size = 4096, hop = 2048, windowSeconds = 3) {
    this.size = size; this.hop = hop;
    this.fft = new Fft(size);
    this.win = new Float64Array(size);
    for (let i = 0; i < size; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
    this.bin = (hz) => Math.min(size / 2, Math.max(0, Math.round((hz * size) / rate)));
    this.ringL = new Float32Array(size); this.ringR = new Float32Array(size);
    this.re = new Float64Array(size); this.im = new Float64Array(size);
    this.frames = Math.max(1, Math.round((windowSeconds * rate) / hop));
    this.bandRing = new Float64Array(this.frames * BANDS.length);
    this.sideRing = new Float64Array(this.frames * SIDE_MID_BANDS.length);
    this.midRing = new Float64Array(this.frames * SIDE_MID_BANDS.length);
    this.totalRing = new Float64Array(this.frames);
    this.peakRing = new Float64Array(this.frames);
    this.energyRing = new Float64Array(this.frames);
  }

  push(l: Float32Array, r: Float32Array, from = 0, to = l.length) {
    for (let i = from; i < to; i++) {
      const a = l[i], b = r[i];
      this.ringL[this.write] = a; this.ringR[this.write] = b;
      this.write = (this.write + 1) % this.size;
      if (this.filled < this.size) this.filled++;
      const p = Math.max(Math.abs(a), Math.abs(b));
      if (p > this.hopPeak) this.hopPeak = p;
      this.hopEnergy += (a * a + b * b) / 2;
      if (++this.sinceHop === this.hop) this.endHop();
    }
  }

  private endHop() {
    const slot = this.hops % this.frames;
    this.peakRing[slot] = this.hopPeak;
    this.energyRing[slot] = this.hopEnergy / this.hop;
    this.hopPeak = 0; this.hopEnergy = 0; this.sinceHop = 0;
    const n = this.size, re = this.re, im = this.im;
    for (let k = 0; k < n; k++) {
      const j = (this.write + k) % n; // oldest first
      re[k] = this.ringL[j] * this.win[k];
      im[k] = this.ringR[j] * this.win[k];
    }
    this.fft.run(re, im);
    // Unpack: L[k] = (Z[k] + conj Z[N-k]) / 2, R[k] = (Z[k] - conj Z[N-k]) / 2i.
    const power = new Float64Array(n / 2 + 1), side = new Float64Array(n / 2 + 1), mid = new Float64Array(n / 2 + 1);
    for (let k = 0; k <= n / 2; k++) {
      const m = (n - k) % n;
      const lr = (re[k] + re[m]) / 2, li = (im[k] - im[m]) / 2;
      const rr = (im[k] + im[m]) / 2, ri = (re[m] - re[k]) / 2;
      power[k] = lr * lr + li * li + rr * rr + ri * ri;
      const mr = (lr + rr) / 2, mi = (li + ri) / 2, sr = (lr - rr) / 2, si = (li - ri) / 2;
      mid[k] = mr * mr + mi * mi;
      side[k] = sr * sr + si * si;
    }
    const sum = (arr: Float64Array, [lo, hi]: [number, number]) => {
      let s = 0;
      for (let k = Math.max(1, this.bin(lo)); k < this.bin(hi); k++) s += arr[k];
      return s;
    };
    BANDS.forEach((b, i) => { this.bandRing[slot * BANDS.length + i] = sum(power, b); });
    SIDE_MID_BANDS.forEach((b, i) => {
      this.sideRing[slot * SIDE_MID_BANDS.length + i] = sum(side, b);
      this.midRing[slot * SIDE_MID_BANDS.length + i] = sum(mid, b);
    });
    this.totalRing[slot] = sum(power, TOTAL);
    this.hops++;
  }

  summary(): AnalysisSummary {
    const n = Math.min(this.hops, this.frames);
    if (!n) return { bands: BANDS.map(() => null), crest: null, sideMid: SIDE_MID_BANDS.map(() => null), rms: null };
    let total = 0, peak = 0, energy = 0;
    const bands = new Float64Array(BANDS.length), side = new Float64Array(SIDE_MID_BANDS.length), mid = new Float64Array(SIDE_MID_BANDS.length);
    for (let h = 0; h < n; h++) {
      total += this.totalRing[h];
      peak = Math.max(peak, this.peakRing[h]);
      energy += this.energyRing[h];
      for (let i = 0; i < BANDS.length; i++) bands[i] += this.bandRing[h * BANDS.length + i];
      for (let i = 0; i < SIDE_MID_BANDS.length; i++) { side[i] += this.sideRing[h * SIDE_MID_BANDS.length + i]; mid[i] += this.midRing[h * SIDE_MID_BANDS.length + i]; }
    }
    const rmsLin = Math.sqrt(energy / n);
    return {
      bands: Array.from(bands, (b) => (total > 0 && b > 0 ? 10 * Math.log10(b / total) : null)),
      crest: rmsLin > 0 ? 20 * Math.log10(peak / rmsLin) : null,
      // The packed FFT leaves rounding residue, so side 100 dB under mid counts as mono.
      sideMid: Array.from(side, (s, i) => (s === 0 && mid[i] === 0 ? null : s <= mid[i] * 1e-10 ? "mono" : mid[i] === 0 ? SIDE_MID_CAP : Math.min(SIDE_MID_CAP, 10 * Math.log10(s / mid[i])))),
      rms: rmsLin > 0 ? 20 * Math.log10(rmsLin) : null,
    };
  }

  reset() {
    this.ringL.fill(0); this.ringR.fill(0);
    this.write = 0; this.sinceHop = 0; this.filled = 0; this.hops = 0; this.hopPeak = 0; this.hopEnergy = 0;
  }
}
