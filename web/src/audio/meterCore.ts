// The meter worklet's logic (PLAN.md §20.18), apart from the worklet so it can be tested in Node:
// live loudness, an optional comparison analysis, a peak, and a timed loudness capture.
import { Analysis, type AnalysisSummary } from "./analysis.ts";
import { LoudnessMeter } from "./loudness.ts";

export interface MeterSummary {
  momentary: number | null;
  shortTerm: number | null;
  integrated: number | null;
  /** Sample peak since the previous summary, linear. */
  peak: number;
  analysis: AnalysisSummary | null;
}

export class MeterCore {
  private readonly rate: number;
  private live: LoudnessMeter;
  private analysis: Analysis | null;
  private capture: { meter: LoudnessMeter; left: number; id: number } | null = null;
  private peak = 0;

  constructor(rate: number, analyse: boolean) {
    this.rate = rate;
    this.live = new LoudnessMeter(rate);
    this.analysis = analyse ? new Analysis(rate) : null;
  }

  /** Feed a stereo quantum. Returns a finished capture's gated loudness, if one just completed. */
  process(l: Float32Array, r: Float32Array): { captured: number | null; id: number } | null {
    const ch = [l, r];
    this.live.push(ch);
    this.analysis?.push(l, r);
    for (let i = 0; i < l.length; i++) {
      const p = Math.max(Math.abs(l[i]), Math.abs(r[i]));
      if (p > this.peak) this.peak = p;
    }
    if (this.capture) {
      const n = Math.min(this.capture.left, l.length);
      this.capture.meter.push(ch, 0, n);
      this.capture.left -= n;
      if (this.capture.left <= 0) {
        const done = { captured: this.capture.meter.integrated(), id: this.capture.id };
        this.capture = null;
        return done;
      }
    }
    return null;
  }

  /** Start measuring gated integrated loudness over the next `seconds` of audio. */
  startCapture(seconds: number, id = 0) {
    this.capture = { meter: new LoudnessMeter(this.rate), left: Math.round(seconds * this.rate), id };
  }

  cancelCapture() { this.capture = null; }

  resetIntegrated() { this.live.reset(); }

  summary(): MeterSummary {
    const s = {
      momentary: this.live.momentary(), shortTerm: this.live.shortTerm(), integrated: this.live.integrated(),
      peak: this.peak, analysis: this.analysis?.summary() ?? null,
    };
    this.peak = 0;
    return s;
  }
}
