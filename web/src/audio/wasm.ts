// Typed view of the engine's C ABI and an offline renderer shared by Node, Workers and tests.
// This file must not touch the DOM: it runs in AudioWorklet, Worker and Node scopes.
import { ABI_VERSION, ERR, LIMITS, LOAD_MODE, STATUS } from "../contract.gen.ts";

export interface EngineExports {
  memory: WebAssembly.Memory;
  dt_abi_version(): number;
  dt_init(sampleRate: number, samplePoolFloats: number): number;
  dt_upload_ptr(): number;
  dt_load_song(len: number, mode: number, revision: number): number;
  dt_play(order: number, row: number): void;
  /** ABI 4: a chased play (PLAN.md §20.13). */
  dt_play_chased(order: number, row: number, generation: number): number;
  /** ABI 5: a chased play with an audio preroll (PLAN.md §20.16). */
  dt_play_chased_preroll(order: number, row: number, generation: number, prerollRows: number): number;
  dt_stop(): void;
  dt_panic(): void;
  dt_set_loop_pattern(on: number): void;
  dt_set_live(id: number, value: number): void;
  dt_preview_on(channel: number, note: number, instrument: number, chord: number, volume: number): void;
  dt_preview_off(channel: number): void;
  dt_process(frames: number): number;
  dt_out_l(): number;
  dt_out_r(): number;
  dt_status(): number;
  dt_status_ack(): void;
  dt_sample_alloc(slot: number, frames: number, channels: number, rate: number): number;
  dt_sample_write(slot: number, offsetFloats: number, countFloats: number): number;
  dt_sample_commit(slot: number): number;
  dt_sample_free(slot: number): number;
}

/** Decoded audio ready for a sample slot: interleaved frames, one or two channels. */
export interface SampleData {
  data: Float32Array;
  channels: 1 | 2;
  rate: number;
}

/**
 * An upload in progress: alloc, then bounded sequential chunks, then commit (PLAN.md §18.4).
 * `step` does a limited amount of work, so the worklet can spread an upload over many callbacks.
 */
export class SampleUpload {
  readonly slot: number;
  readonly sample: SampleData;
  private offset = 0;
  private started = false;
  /** True once the engine reserved the slot. A failed or cancelled upload must then free it. */
  allocated = false;
  constructor(slot: number, sample: SampleData) {
    this.slot = slot;
    this.sample = sample;
  }

  /** Returns "more" while work remains, 0 when committed, or a negative error code. */
  step(eng: EngineInstance, budgetFloats: number): "more" | number {
    const { data, channels, rate } = this.sample;
    if (!this.started) {
      this.started = true;
      const rc = eng.ex.dt_sample_alloc(this.slot, data.length / channels, channels, rate);
      if (rc !== 0) return rc; // the slot keeps whatever it held
      this.allocated = true;
    }
    let budget = budgetFloats;
    while (this.offset < data.length && budget > 0) {
      const n = Math.min(LIMITS.maxSampleUploadFloats, data.length - this.offset, budget);
      const rc = eng.writeSampleChunk(this.slot, data, this.offset, n);
      if (rc !== 0) return rc;
      this.offset += n;
      budget -= n;
    }
    if (this.offset < data.length) return "more";
    return eng.ex.dt_sample_commit(this.slot);
  }
}

/** Wraps an instantiated engine with views that survive memory growth. */
export class EngineInstance {
  readonly ex: EngineExports;
  private buf: ArrayBuffer | null = null;
  outL!: Float32Array;
  outR!: Float32Array;
  status!: Uint32Array;
  statusF!: Float32Array;
  statusI!: Int32Array;

  /** `samplePoolFloats` is fixed for the instance's life. 0 disables samples. */
  constructor(module: WebAssembly.Module, sampleRate: number, samplePoolFloats: number = LIMITS.defaultSamplePoolFloats) {
    const inst = new WebAssembly.Instance(module, {});
    this.ex = inst.exports as unknown as EngineExports;
    const abi = this.ex.dt_abi_version();
    if (abi !== ABI_VERSION) throw new Error(`engine ABI ${abi}, expected ${ABI_VERSION}`);
    const rc = this.ex.dt_init(sampleRate, samplePoolFloats);
    if (rc !== 0) throw new Error(`dt_init failed: ${rc}`);
    this.refresh();
  }

  /** Recreate views if the memory buffer changed (growth detaches old buffers). */
  refresh(): void {
    const b = this.ex.memory.buffer;
    if (b === this.buf) return;
    this.buf = b;
    this.outL = new Float32Array(b, this.ex.dt_out_l(), LIMITS.maxBlockFrames);
    this.outR = new Float32Array(b, this.ex.dt_out_r(), LIMITS.maxBlockFrames);
    const s = this.ex.dt_status();
    this.status = new Uint32Array(b, s, STATUS.words);
    this.statusF = new Float32Array(b, s, STATUS.words);
    this.statusI = new Int32Array(b, s, STATUS.words);
  }

  /** Apply flat id, value pairs as live overrides, in order (NaN releases). */
  liveBatch(pairs: ArrayLike<number>): void {
    for (let i = 0; i + 1 < pairs.length; i += 2) this.ex.dt_set_live(pairs[i], pairs[i + 1]);
  }

  load(blob: ArrayBuffer | Uint8Array, mode: number, revision: number): number {
    const bytes = blob instanceof Uint8Array ? blob : new Uint8Array(blob);
    if (bytes.length > LIMITS.uploadCapacity) return -3;
    this.refresh();
    new Uint8Array(this.ex.memory.buffer, this.ex.dt_upload_ptr(), bytes.length).set(bytes);
    return this.ex.dt_load_song(bytes.length, mode, revision);
  }

  /** Copy one chunk of a sample into the upload buffer and hand it to the engine. */
  writeSampleChunk(slot: number, data: Float32Array, offset: number, count: number): number {
    if (count > LIMITS.maxSampleUploadFloats) return ERR.badSampleRange;
    this.refresh();
    new Float32Array(this.ex.memory.buffer, this.ex.dt_upload_ptr(), count).set(data.subarray(offset, offset + count));
    return this.ex.dt_sample_write(slot, offset, count);
  }

  /** Upload a whole sample at once (offline rendering and tests). Returns 0 or an error code. */
  uploadSample(slot: number, sample: SampleData): number {
    const up = new SampleUpload(slot, sample);
    let rc: "more" | number;
    do rc = up.step(this, Number.MAX_SAFE_INTEGER); while (rc === "more");
    if (rc !== 0 && up.allocated) this.ex.dt_sample_free(slot);
    return rc;
  }

  /** Render `frames` (any count) into the given arrays starting at `offset`. */
  render(left: Float32Array, right: Float32Array, offset: number, frames: number): void {
    let done = 0;
    while (done < frames) {
      const n = Math.min(LIMITS.maxBlockFrames, frames - done);
      const rc = this.ex.dt_process(n);
      if (rc !== 0) throw new Error(`dt_process failed: ${rc}`);
      this.refresh();
      const oL = this.outL, oR = this.outR, base = offset + done;
      for (let i = 0; i < n; i++) {
        left[base + i] = oL[i];
        right[base + i] = oR[i];
      }
      done += n;
    }
  }
}

export interface OfflineResult { left: Float32Array; right: Float32Array; sampleRate: number; songSeconds: number }

/** Seconds that one pass through the order list lasts (swing pairs average out to the straight row). */
export function songSeconds(bpm: number, orderLength: number, rows = LIMITS.rows): number {
  return (orderLength * rows * 60) / (bpm * 4);
}

/**
 * Render a preview blob (model/preview.ts) to a fixed length: `seconds` of audio after the
 * engine's own processing latency, which is dropped from the start, with a short fade at the end.
 */
export function renderPreview(module: WebAssembly.Module, blob: ArrayBuffer, opts: {
  sampleRate: number; seconds: number; latencyFrames: number; fadeSeconds: number;
  samples?: { slot: number; sample: SampleData }[];
}): { left: Float32Array; right: Float32Array } {
  const pool = (opts.samples ?? []).reduce((n, s) => n + s.sample.data.length, 0);
  const eng = new EngineInstance(module, opts.sampleRate, pool);
  for (const s of opts.samples ?? []) {
    const up = eng.uploadSample(s.slot, s.sample);
    if (up !== 0) throw new Error(`sample upload to slot ${s.slot} failed: ${up}`);
  }
  const rc = eng.load(blob, LOAD_MODE.replace, 1);
  if (rc !== 0) throw new Error(`preview load failed: ${rc}`);
  const frames = Math.round(opts.seconds * opts.sampleRate);
  const skip = opts.latencyFrames;
  const l = new Float32Array(frames + skip), r = new Float32Array(frames + skip);
  eng.ex.dt_play(0, 0);
  for (let off = 0; off < l.length; off += LIMITS.maxBlockFrames) eng.render(l, r, off, Math.min(LIMITS.maxBlockFrames, l.length - off));
  const left = l.slice(skip), right = r.slice(skip);
  const fade = Math.min(frames, Math.round(opts.fadeSeconds * opts.sampleRate));
  for (let i = 0; i < fade; i++) {
    const g = 1 - (i + 1) / fade;
    left[frames - fade + i] *= g;
    right[frames - fade + i] *= g;
  }
  return { left, right };
}

/** Render a song blob from the start: `loops` passes of the order list plus a faded tail. */
export function renderOffline(module: WebAssembly.Module, blob: ArrayBuffer, opts: {
  sampleRate: number; bpm: number; orderLength: number; loops?: number; tailSeconds?: number;
  onProgress?: (fraction: number) => void;
  /** Samples to upload before playing, by slot. */
  samples?: { slot: number; sample: SampleData }[];
}): OfflineResult {
  // Size the pool to exactly what this render needs.
  const pool = (opts.samples ?? []).reduce((n, s) => n + s.sample.data.length, 0);
  const eng = new EngineInstance(module, opts.sampleRate, pool);
  for (const s of opts.samples ?? []) {
    const up = eng.uploadSample(s.slot, s.sample);
    if (up !== 0) throw new Error(`sample upload to slot ${s.slot} failed: ${up}`);
  }
  const rc = eng.load(blob, LOAD_MODE.replace, 1);
  if (rc !== 0) throw new Error(`dt_load_song failed: ${rc}`);
  const playSeconds = songSeconds(opts.bpm, opts.orderLength) * (opts.loops ?? 1);
  const tail = opts.tailSeconds ?? 6;
  const playFrames = Math.round(playSeconds * opts.sampleRate);
  const tailFrames = Math.round(tail * opts.sampleRate);
  const total = playFrames + tailFrames;
  const left = new Float32Array(total), right = new Float32Array(total);
  eng.ex.dt_play(0, 0);
  const chunk = opts.sampleRate; // one second per progress step
  for (let off = 0; off < playFrames; off += chunk) {
    eng.render(left, right, off, Math.min(chunk, playFrames - off));
    opts.onProgress?.(off / total);
  }
  eng.ex.dt_stop();
  for (let off = playFrames; off < total; off += chunk) {
    eng.render(left, right, off, Math.min(chunk, total - off));
    opts.onProgress?.(off / total);
  }
  // Fade the last 40% of the tail so feedback never cuts off abruptly.
  const fade = Math.floor(tailFrames * 0.4);
  for (let i = 0; i < fade; i++) {
    const g = 1 - i / fade;
    left[total - fade + i] *= g * g;
    right[total - fade + i] *= g * g;
  }
  return { left, right, sampleRate: opts.sampleRate, songSeconds: playSeconds };
}

/** 24-bit PCM WAV. */
export function encodeWav(left: Float32Array, right: Float32Array, sampleRate: number): ArrayBuffer {
  const frames = left.length;
  const bytesPerSample = 3;
  const dataLen = frames * 2 * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataLen);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + dataLen, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2 * bytesPerSample, true);
  v.setUint16(32, 2 * bytesPerSample, true); v.setUint16(34, 24, true);
  str(36, "data"); v.setUint32(40, dataLen, true);
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (const ch of [left, right]) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      const x = Math.round(s * 8388607);
      v.setUint8(o, x & 0xff); v.setUint8(o + 1, (x >> 8) & 0xff); v.setUint8(o + 2, (x >> 16) & 0xff);
      o += 3;
    }
  }
  return buf;
}

export interface Stats { peak: number; rms: number; nonFinite: number; dcOffset: number }

export function analyse(left: Float32Array, right: Float32Array, from = 0, to = left.length): Stats {
  let peak = 0, sum = 0, nonFinite = 0, dc = 0;
  for (let i = from; i < to; i++) {
    for (const s of [left[i], right[i]]) {
      if (!Number.isFinite(s)) { nonFinite++; continue; }
      const a = Math.abs(s);
      if (a > peak) peak = a;
      sum += s * s;
      dc += s;
    }
  }
  const n = Math.max(1, (to - from) * 2);
  return { peak, rms: Math.sqrt(sum / n), nonFinite, dcOffset: dc / n };
}
