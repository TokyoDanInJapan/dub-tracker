// AudioWorklet processor. Bundled on its own: no DOM, no imports beyond the shared wasm wrapper.
import { STATUS } from "../contract.gen.ts";
import { EngineInstance, SampleUpload, type SampleData } from "./wasm.ts";

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, ctor: unknown): void;

export type ToProcessor =
  | { type: "load"; blob: ArrayBuffer; mode: number; revision: number }
  | { type: "play"; order: number; row: number }
  | { type: "playChased"; order: number; row: number; generation: number; prerollRows: number }
  | { type: "stop" }
  | { type: "panic" }
  | { type: "loop"; on: boolean }
  | { type: "live"; id: number; value: number }
  /** Flat id, value pairs, applied in order in one handler with no render in between. */
  | { type: "liveBatch"; pairs: number[] }
  /** Report the engine's status as it is now, between render blocks: where earlier messages took effect. */
  | { type: "mark"; id: number }
  | { type: "previewOn"; channel: number; note: number; inst: number; chord: number; vol: number }
  | { type: "previewOff"; channel: number }
  | { type: "sampleLoad"; id: number; slot: number; sample: SampleData }
  | { type: "sampleFree"; id: number; slot: number };

export type FromProcessor =
  | { type: "ready"; sampleRate: number }
  | { type: "error"; message: string }
  | { type: "crashed"; message: string }
  | { type: "loaded"; revision: number; rc: number }
  | { type: "chaseResult"; generation: number; rc: number }
  | { type: "status"; words: Uint32Array }
  /** The status at a mark, read without acknowledging it, so meters and triggers are untouched. */
  | { type: "marked"; id: number; words: Uint32Array }
  /** rc 0 = done, negative = engine error, 1 = cancelled by a newer request for the slot. */
  | { type: "sample"; id: number; slot: number; rc: number };

/** Upload work per audio callback, across the whole callback (PLAN.md §18.4 rule 3). */
const UPLOAD_BUDGET_FLOATS = 16384;

const STATUS_INTERVAL = Math.round(sampleRate / 30);

class DubtrackerProcessor extends AudioWorkletProcessor {
  private eng: EngineInstance | null = null;
  private sinceStatus = 0;
  private scratchL = new Float32Array(128);
  private scratchR = new Float32Array(128);
  private statusWords = new Uint32Array(STATUS.words);
  /** Uploads wait here. Message handlers only enqueue; process() does the work. */
  private uploads: { id: number; job: SampleUpload }[] = [];

  constructor(options: { processorOptions: { module: WebAssembly.Module; samplePoolFloats: number } }) {
    super();
    try {
      this.eng = new EngineInstance(options.processorOptions.module, sampleRate, options.processorOptions.samplePoolFloats);
      this.post({ type: "ready", sampleRate });
    } catch (e) {
      this.post({ type: "error", message: String(e) });
    }
    this.port.onmessage = (ev: MessageEvent<ToProcessor>) => this.onMessage(ev.data);
  }

  private post(m: FromProcessor, transfer: Transferable[] = []) {
    this.port.postMessage(m, transfer);
  }

  private onMessage(m: ToProcessor) {
    const eng = this.eng;
    if (!eng) return;
    try {
      const ex = eng.ex;
      switch (m.type) {
        case "load": {
          const rc = eng.load(m.blob, m.mode, m.revision);
          this.post({ type: "loaded", revision: m.revision, rc });
          break;
        }
        case "play": ex.dt_play(m.order, m.row); break;
        case "playChased": {
          // Report the result with its generation: a rejected destination must not leave the app preparing.
          const rc = ex.dt_play_chased_preroll(m.order, m.row, m.generation, m.prerollRows);
          this.post({ type: "chaseResult", generation: m.generation, rc });
          break;
        }
        case "stop": ex.dt_stop(); break;
        case "panic": ex.dt_panic(); break;
        case "loop": ex.dt_set_loop_pattern(m.on ? 1 : 0); break;
        case "live": ex.dt_set_live(m.id, m.value); break;
        case "liveBatch": eng.liveBatch(m.pairs); break;
        case "mark":
          eng.refresh();
          this.post({ type: "marked", id: m.id, words: new Uint32Array(eng.status) });
          break;
        case "previewOn": ex.dt_preview_on(m.channel, m.note, m.inst, m.chord, m.vol); break;
        case "previewOff": ex.dt_preview_off(m.channel); break;
        case "sampleLoad":
          this.cancelUploads(m.slot);
          this.uploads.push({ id: m.id, job: new SampleUpload(m.slot, m.sample) });
          break;
        case "sampleFree":
          this.cancelUploads(m.slot);
          this.post({ type: "sample", id: m.id, slot: m.slot, rc: ex.dt_sample_free(m.slot) });
          break;
      }
    } catch (e) {
      this.crash(e);
    }
  }

  /**
   * A newer request for a slot replaces any queued upload to it. A partial upload has already
   * replaced the slot's old audio, so its reservation is freed rather than left loading.
   */
  private cancelUploads(slot: number) {
    this.uploads = this.uploads.filter((u) => {
      if (u.job.slot !== slot) return true;
      if (u.job.allocated) this.eng?.ex.dt_sample_free(slot);
      this.post({ type: "sample", id: u.id, slot, rc: 1 });
      return false;
    });
  }

  /** Advance the first queued upload within the budget. */
  private pump(eng: EngineInstance) {
    const u = this.uploads[0];
    if (!u) return;
    const rc = u.job.step(eng, UPLOAD_BUDGET_FLOATS);
    if (rc === "more") return;
    this.uploads.shift();
    if (rc !== 0 && u.job.allocated) eng.ex.dt_sample_free(u.job.slot);
    this.post({ type: "sample", id: u.id, slot: u.job.slot, rc });
  }

  private crash(e: unknown) {
    this.eng = null;
    this.post({ type: "crashed", message: String(e) });
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const l = out[0];
    const r = out[1] ?? out[0];
    if (!this.eng) {
      l.fill(0);
      r.fill(0);
      return true;
    }
    try {
      const n = l.length;
      if (this.scratchL.length < n) {
        this.scratchL = new Float32Array(n);
        this.scratchR = new Float32Array(n);
      }
      this.pump(this.eng);
      this.eng.render(l, out[1] ? r : this.scratchR, 0, n);
      this.sinceStatus += n;
      if (this.sinceStatus >= STATUS_INTERVAL) {
        this.sinceStatus = 0;
        this.eng.refresh();
        this.statusWords.set(this.eng.status);
        this.eng.ex.dt_status_ack();
        this.post({ type: "status", words: this.statusWords });
      }
    } catch (e) {
      l.fill(0);
      r.fill(0);
      this.crash(e);
    }
    return true;
  }
}

registerProcessor("dubtracker", DubtrackerProcessor);
