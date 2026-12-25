// ITU-R BS.1770-4 loudness (PLAN.md §20.18): K-weighting derived per sample rate, 400 ms blocks
// on 100 ms hops, ungated momentary and short-term values, and gated integrated loudness from a
// bounded histogram. Shared by the reference worker and the meter worklet, so both agree.

export interface Biquad { b: [number, number, number]; a: [number, number, number] }

/** The two K-weighting stages for a sample rate: the high-frequency shelf, then the RLB high-pass. */
export function kWeighting(rate: number): [Biquad, Biquad] {
  // The shelf, from the analog prototype behind the published 48 kHz table.
  let f0 = 1681.974450955533, q = 0.7071752369554196;
  const g = 3.999843853973347;
  let k = Math.tan((Math.PI * f0) / rate);
  const vh = 10 ** (g / 20), vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / q + k * k;
  const shelf: Biquad = {
    b: [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0],
    a: [1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0],
  };
  // The revised low-frequency B-curve (RLB) high-pass.
  f0 = 38.13547087602444; q = 0.5003270373238773;
  k = Math.tan((Math.PI * f0) / rate);
  a0 = 1 + k / q + k * k;
  const hp: Biquad = { b: [1, -2, 1], a: [1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0] };
  return [shelf, hp];
}

const HIST_MIN = -70, HIST_MAX = 10, HIST_STEP = 0.1;
const HIST_BINS = Math.round((HIST_MAX - HIST_MIN) / HIST_STEP);
const toLufs = (energy: number) => -0.691 + 10 * Math.log10(energy);

/**
 * A running loudness meter. Feed it planar audio of one or two channels; mono counts as a centred
 * stereo signal (duplicated), the same live and offline. Filter state carries across calls.
 */
export class LoudnessMeter {
  private readonly hop: number;
  private readonly coeffs: [Biquad, Biquad];
  /** Per channel and stage: two state values (direct form II transposed). */
  private state = [new Float64Array(4), new Float64Array(4)];
  private hopSum = 0;
  private hopFill = 0;
  /** The last 30 hop energies (3 s): for momentary (4) and short-term (30). */
  private hops = new Float64Array(30);
  private hopCount = 0;
  /** Gated-integrated histogram: count and summed energy per 0.1 dB bin of block loudness. */
  private binCount = new Float64Array(HIST_BINS);
  private binEnergy = new Float64Array(HIST_BINS);

  constructor(rate: number) {
    this.hop = Math.round(rate * 0.1);
    this.coeffs = kWeighting(rate);
  }

  /** Forget everything measured so far (the filter state too). */
  reset() {
    this.state = [new Float64Array(4), new Float64Array(4)];
    this.hopSum = 0; this.hopFill = 0; this.hopCount = 0;
    this.hops.fill(0); this.binCount.fill(0); this.binEnergy.fill(0);
  }

  /** Add audio. `channels` holds 1 or 2 equal-length planar arrays. */
  push(channels: readonly Float32Array[], from = 0, to = channels[0].length) {
    const [s1, s2] = this.coeffs;
    const mono = channels.length === 1;
    for (let i = from; i < to; i++) {
      let energy = 0;
      for (let c = 0; c < (mono ? 1 : 2); c++) {
        const st = this.state[c];
        // Stage 1: the shelf.
        const x = channels[c][i];
        const y1 = s1.b[0] * x + st[0];
        st[0] = s1.b[1] * x - s1.a[1] * y1 + st[1];
        st[1] = s1.b[2] * x - s1.a[2] * y1;
        // Stage 2: the high-pass.
        const y2 = s2.b[0] * y1 + st[2];
        st[2] = s2.b[1] * y1 - s2.a[1] * y2 + st[3];
        st[3] = s2.b[2] * y1 - s2.a[2] * y2;
        energy += y2 * y2;
      }
      this.hopSum += mono ? 2 * energy : energy;
      if (++this.hopFill === this.hop) this.endHop();
    }
  }

  private endHop() {
    this.hops[this.hopCount % 30] = this.hopSum / this.hop;
    this.hopCount++;
    this.hopSum = 0;
    this.hopFill = 0;
    // Each hop completes a 400 ms block once four hops exist: it joins the integrated histogram.
    if (this.hopCount >= 4) {
      const z = this.mean(4);
      const l = toLufs(z);
      if (l > HIST_MIN) {
        const bin = Math.min(HIST_BINS - 1, Math.floor((l - HIST_MIN) / HIST_STEP));
        this.binCount[bin]++;
        this.binEnergy[bin] += z;
      }
    }
  }

  private mean(n: number): number {
    let s = 0;
    for (let k = 1; k <= n; k++) s += this.hops[(this.hopCount - k) % 30];
    return s / n;
  }

  /** Momentary loudness (the last 400 ms, ungated), or null before 400 ms or in silence. */
  momentary(): number | null {
    if (this.hopCount < 4) return null;
    const z = this.mean(4);
    return z > 0 ? toLufs(z) : null;
  }

  /** Short-term loudness (the last 3 s, ungated), or null before 3 s or in silence. */
  shortTerm(): number | null {
    if (this.hopCount < 30) return null;
    const z = this.mean(30);
    return z > 0 ? toLufs(z) : null;
  }

  /** Gated integrated loudness of everything since the last reset, or null with no gated blocks. */
  integrated(): number | null {
    let n = 0, e = 0;
    for (let i = 0; i < HIST_BINS; i++) { n += this.binCount[i]; e += this.binEnergy[i]; }
    if (!n) return null;
    const relative = toLufs(e / n) - 10;
    n = 0; e = 0;
    for (let i = 0; i < HIST_BINS; i++) {
      // A bin passes when its lower edge clears the relative gate (0.1 dB resolution).
      if (HIST_MIN + i * HIST_STEP >= relative) { n += this.binCount[i]; e += this.binEnergy[i]; }
    }
    return n ? toLufs(e / n) : null;
  }

  /** How many gated blocks the integrated value rests on. */
  gatedBlocks(): number {
    let n = 0;
    for (let i = 0; i < HIST_BINS; i++) n += this.binCount[i];
    return n;
  }
}

/** Integrated loudness of a whole buffer (or a region of it), in chunks of `chunk` frames. */
export function integratedLoudness(channels: readonly Float32Array[], rate: number, from = 0, to = channels[0].length, chunk = rate): number | null {
  const m = new LoudnessMeter(rate);
  for (let i = from; i < to; i += chunk) m.push(channels, i, Math.min(to, i + chunk));
  return m.integrated();
}
