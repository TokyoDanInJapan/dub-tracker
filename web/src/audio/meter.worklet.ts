// The "dubtracker-meter" AudioWorklet (PLAN.md §20.18): passes stereo through untouched and
// reports loudness, peak and (optionally) the comparison analysis about ten times a second.
import { MeterCore } from "./meterCore.ts";

declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, ctor: unknown): void;

export type ToMeter = { type: "capture"; seconds: number; id: number } | { type: "cancelCapture" } | { type: "reset" };
export type FromMeter =
  | { type: "summary"; summary: ReturnType<MeterCore["summary"]> }
  | { type: "captured"; integrated: number | null; id: number; /** The context frame the capture began at. */ from: number };

class MeterProcessor extends AudioWorkletProcessor {
  private core: MeterCore;
  private sincePost = 0;
  private readonly postEvery = Math.round(sampleRate / 10);
  private silent = new Float32Array(128);
  private captureFrom = -1;
  private captureStarting = false;

  constructor(options: { processorOptions?: { analyse?: boolean } }) {
    super(options);
    this.core = new MeterCore(sampleRate, !!options?.processorOptions?.analyse);
    this.port.onmessage = (ev: MessageEvent<ToMeter>) => {
      const m = ev.data;
      if (m.type === "capture") { this.core.startCapture(m.seconds, m.id); this.captureStarting = true; }
      else if (m.type === "cancelCapture") this.core.cancelCapture();
      else if (m.type === "reset") this.core.resetIntegrated();
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const input = inputs[0], output = outputs[0];
    const n = output[0]?.length ?? 128;
    if (this.silent.length !== n) this.silent = new Float32Array(n);
    const l = input[0] ?? this.silent, r = input[1] ?? l; // mono is duplicated, as offline
    output[0]?.set(l);
    output[1]?.set(r);
    if (this.captureStarting) { this.captureFrom = currentFrame; this.captureStarting = false; }
    const done = this.core.process(l, r);
    if (done) this.port.postMessage({ type: "captured", integrated: done.captured, id: done.id, from: this.captureFrom } satisfies FromMeter);
    this.sincePost += n;
    if (this.sincePost >= this.postEvery) {
      this.sincePost = 0;
      this.port.postMessage({ type: "summary", summary: this.core.summary() } satisfies FromMeter);
    }
    return true;
  }
}

registerProcessor("dubtracker-meter", MeterProcessor);
