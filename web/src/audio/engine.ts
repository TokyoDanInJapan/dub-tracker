// Main-thread bridge to the AudioWorklet engine.
import { ERR, LIMITS, LOAD_MODE, PARAM_ID_SPACE, STATUS, STATUS_VERSION } from "../contract.gen.ts";
import { encodeSong } from "../model/encode.ts";
import { hashBytes } from "../samples/hash.ts";
import type { Song } from "../model/song.ts";
import type { FromProcessor, ToProcessor } from "./processor.ts";
import type { SampleData } from "./wasm.ts";
import processorUrl from "./processor.ts?worker&url";
import { ReplaceTracker } from "./replace.ts";
import { decodeStatus, loadModeFor, songCounts, type EngineStatus, type SongCounts } from "./status.ts";

export { decodeStatus, describeFlags, loadModeFor, songCounts, triggered, type EngineStatus, type SongCounts } from "./status.ts";

export const globalParamId = (index: number) => PARAM_ID_SPACE.global.base + index;

let modulePromise: Promise<WebAssembly.Module> | null = null;

export function loadEngineModule(): Promise<WebAssembly.Module> {
  modulePromise ??= fetch(`${import.meta.env.BASE_URL}engine.wasm`)
    .then((r) => {
      if (!r.ok) throw new Error(`engine.wasm: HTTP ${r.status}`);
      return r.arrayBuffer();
    })
    .then((b) => {
      buildIdPromise = hashBytes(b);
      return WebAssembly.compile(b);
    });
  return modulePromise;
}

let buildIdPromise: Promise<string> | null = null;
/** A hash of the engine's wasm bytes, so caches of rendered audio follow engine changes. */
export async function engineBuildId(): Promise<string> {
  await loadEngineModule();
  return buildIdPromise!;
}

export class Engine {
  static readonly POOL_FLOATS = LIMITS.defaultSamplePoolFloats;
  readonly ctx: AudioContext;
  private node: AudioWorkletNode;
  status: EngineStatus | null = null;
  onStatus: (s: EngineStatus) => void = () => {};
  onCrash: (msg: string) => void = () => {};
  onLoadError: (rc: number) => void = () => {};
  /** The engine's answer to a chased play request. */
  onChaseResult: (generation: number, rc: number) => void = () => {};
  /** Called as a replace load is sent. The engine drops every live override when it applies one. */
  onReplace: () => void = () => {};
  private revision = 0;
  private replaces = new ReplaceTracker();
  private pendingSong: Song | null = null;
  private pendingMode = LOAD_MODE.edit as number;
  /**
   * The channel and instrument counts of the last song sent, or null before the first load and
   * after a rejected one, when the engine's counts are not known.
   */
  private sentCounts: SongCounts | null = null;
  private auditionGhosts = false;
  private rafId = 0;
  private sampleId = 0;
  private sampleWaiters = new Map<number, (rc: number) => void>();
  private markId = 0;
  private markWaiters = new Map<number, (s: EngineStatus) => void>();
  private closed = false;

  /** The engine's stereo output, for the caller to connect. */
  get output(): AudioNode { return this.node; }

  private constructor(ctx: AudioContext, node: AudioWorkletNode) {
    this.ctx = ctx;
    this.node = node;
    node.port.onmessage = (ev: MessageEvent<FromProcessor>) => this.onMessage(ev.data);
  }

  static async create(): Promise<Engine> {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    const [module] = await Promise.all([loadEngineModule(), ctx.audioWorklet.addModule(processorUrl)]);
    const node = new AudioWorkletNode(ctx, "dubtracker", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { module, samplePoolFloats: Engine.POOL_FLOATS },
    });
    await new Promise<void>((resolve, reject) => {
      node.port.onmessage = (ev: MessageEvent<FromProcessor>) => {
        if (ev.data.type === "ready") resolve();
        else if (ev.data.type === "error") reject(new Error(ev.data.message));
      };
    });
    // Not connected here: the app routes the output through the reference monitor (PLAN.md §20.18).
    return new Engine(ctx, node);
  }

  private send(m: ToProcessor, transfer: Transferable[] = []) {
    this.node.port.postMessage(m, transfer);
  }

  private onMessage(m: FromProcessor) {
    switch (m.type) {
      case "status":
        // A packet from another contract version is dropped rather than misread.
        if (m.words.length !== STATUS.words || m.words[STATUS.statusVersion] !== STATUS_VERSION) break;
        this.status = decodeStatus(m.words);
        this.onStatus(this.status);
        break;
      case "loaded":
        if (m.rc !== 0) {
          // The engine kept its old song, whose counts may differ: the next load replaces.
          this.sentCounts = null;
          this.onLoadError(m.rc);
        }
        break;
      case "chaseResult":
        this.onChaseResult(m.generation, m.rc);
        break;
      case "marked": {
        const done = this.markWaiters.get(m.id);
        this.markWaiters.delete(m.id);
        if (done && m.words.length === STATUS.words && m.words[STATUS.statusVersion] === STATUS_VERSION) done(decodeStatus(m.words));
        break;
      }
      case "crashed":
        // Whatever the engine held is unknown now: any later load replaces.
        this.sentCounts = null;
        this.onCrash(m.message);
        this.settleSamples();
        break;
      case "sample": {
        const done = this.sampleWaiters.get(m.id);
        this.sampleWaiters.delete(m.id);
        done?.(m.rc);
        break;
      }
    }
  }

  setAuditionGhosts(on: boolean) {
    this.auditionGhosts = on;
  }

  /** Queue a song upload. Several calls within one frame send one blob. */
  load(song: Song, mode: number = LOAD_MODE.edit) {
    this.pendingSong = song;
    if (mode === LOAD_MODE.replace) this.pendingMode = mode;
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(() => this.flush());
  }

  /** Send any queued song now. */
  flush() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    const song = this.pendingSong;
    if (!song) return;
    this.pendingSong = null;
    const counts = songCounts(song);
    this.pendingMode = loadModeFor(this.pendingMode, counts, this.sentCounts);
    // Encode first: a song that cannot be encoded is not sent, so the counts sent stay as they are.
    const blob = encodeSong(song, { mergeGhosts: this.auditionGhosts });
    this.sentCounts = counts;
    if (this.pendingMode === LOAD_MODE.replace) this.onReplace();
    this.send({ type: "load", blob, mode: this.pendingMode, revision: ++this.revision }, [blob]);
    this.replaces.sent(this.pendingMode, this.revision);
    this.pendingMode = LOAD_MODE.edit;
  }

  /** True when the status reflects every replace load sent so far, so its latency word can be trusted. */
  replaceSettled(): boolean {
    return this.replaces.settled(this.status?.appliedRevision, this.replacePending());
  }

  /** A queued song that goes as a replace load, asked for or because its channel or instrument count changed. */
  private replacePending(): boolean {
    return !!this.pendingSong && loadModeFor(this.pendingMode, songCounts(this.pendingSong), this.sentCounts) === LOAD_MODE.replace;
  }

  async play(order: number, row: number) {
    if (this.ctx.state !== "running") await this.ctx.resume();
    this.flush();
    this.send({ type: "play", order, row });
  }
  /**
   * A chased play: the engine replays the prefix's control state, then launches (PLAN.md §20.13).
   * `still` is checked after the resume, so a request cancelled meanwhile is never sent.
   */
  async playChased(order: number, row: number, generation: number, still: () => boolean = () => true, prerollRows = 0) {
    if (this.ctx.state !== "running") await this.ctx.resume();
    if (this.closed) return;
    // Queued loads (including a pre-play replace) go first. Then the request is checked, so one
    // cancelled during the resume is never sent.
    this.flush();
    if (!still()) return;
    this.send({ type: "playChased", order, row, generation, prerollRows });
  }
  stop() { this.send({ type: "stop" }); }
  panic() { this.send({ type: "panic" }); }
  setLoop(on: boolean) { this.send({ type: "loop", on }); }
  /** Live override; pass NaN to release. */
  live(id: number, value: number) { this.liveBatch([[id, value]]); }
  /** Several live writes, applied together. A queued replace goes first, so it cannot erase them. */
  liveBatch(pairs: [number, number][]) {
    this.flushReplace();
    this.send({ type: "liveBatch", pairs: pairs.flat() });
  }
  /**
   * Ask for the engine's status once the messages sent so far have been handled. Its frame and
   * row are where those messages took effect (PLAN.md §16), give or take one render block.
   */
  mark(done: (s: EngineStatus) => void) {
    const id = ++this.markId;
    this.markWaiters.set(id, done);
    this.send({ type: "mark", id });
  }
  /** Send a queued replace load now, so live writes that follow it are not erased by it. */
  flushReplace() {
    if (this.replacePending()) this.flush();
  }
  async previewOn(channel: number, note: number, inst: number, chord: number, vol: number) {
    if (this.ctx.state !== "running") await this.ctx.resume();
    this.flush();
    this.send({ type: "previewOn", channel, note, inst, chord, vol });
  }
  previewOff(channel: number) { this.send({ type: "previewOff", channel }); }

  /** Resolve every pending sample request, for example when the engine closes or crashes. */
  private settleSamples() {
    for (const done of this.sampleWaiters.values()) done(ERR.notInitialised);
    this.sampleWaiters.clear();
  }

  /**
   * Upload a sample into a slot. Resolves with 0 when the slot is ready, a negative engine error,
   * or 1 if a newer request for the same slot replaced this one. With `transfer`, the caller
   * gives up `sample.data`, which avoids a copy. Without it, the data is copied.
   */
  loadSample(slot: number, sample: SampleData, transfer = false): Promise<number> {
    if (this.closed) return Promise.resolve(ERR.notInitialised);
    if (sample.data.length > Engine.POOL_FLOATS) return Promise.resolve(ERR.samplePoolFull);
    const id = ++this.sampleId;
    const data = transfer ? sample.data : sample.data.slice();
    const p = new Promise<number>((resolve) => this.sampleWaiters.set(id, resolve));
    this.send({ type: "sampleLoad", id, slot, sample: { data, channels: sample.channels, rate: sample.rate } }, [data.buffer]);
    return p;
  }

  freeSample(slot: number): Promise<number> {
    if (this.closed) return Promise.resolve(ERR.notInitialised);
    const id = ++this.sampleId;
    const p = new Promise<number>((resolve) => this.sampleWaiters.set(id, resolve));
    this.send({ type: "sampleFree", id, slot });
    return p;
  }

  async close() {
    this.closed = true;
    // A retired engine must not send queued loads or call back into the app.
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.pendingSong = null;
    this.onStatus = this.onCrash = this.onLoadError = this.onReplace = () => {};
    this.onChaseResult = () => {};
    this.settleSamples();
    this.node.disconnect();
    await this.ctx.close();
  }
}
