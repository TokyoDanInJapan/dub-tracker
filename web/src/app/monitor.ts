// The reference A/B monitor (PLAN.md §20.18): the engine and a reference track each pass a meter
// tap and their own gains into a monitor bus, so they can be compared by ear and by numbers at
// matched loudness. Previews keep their own path. Exports render offline and never pass here.
import { RAMP_LOOKAHEAD, retarget } from "../audio/ramp.ts";
import type { MeterSummary } from "../audio/meterCore.ts";
import type { FromMeter, ToMeter } from "../audio/meter.worklet.ts";
import type { FromReference, ToReference } from "../audio/reference.worker.ts";
import meterUrl from "../audio/meter.worklet.ts?worker&url";
import ReferenceWorker from "../audio/reference.worker.ts?worker";
import { CAPTURE_SECONDS, Matcher, type Transport } from "./match.ts";
import { t } from "../ui/i18n.ts";

export type MonitorState = "mix" | "ref" | "both";
const SELECT: Record<MonitorState, [number, number]> = { mix: [1, 0], ref: [0, 1], both: [0.5, 0.5] };
export const SWITCH_RAMP = 0.02, LEVEL_RAMP = 0.05, FADE = 0.01;
export const MAX_FILE_BYTES = 100 * 1024 * 1024, MAX_SECONDS = 12 * 60;

interface Nodes {
  mixMeter: AudioWorkletNode; mixSelect: GainNode;
  refMeter: AudioWorkletNode; refLevel: GainNode; refSelect: GainNode;
  bus: GainNode; busMeter: AudioWorkletNode;
}

interface Reference {
  name: string;
  file: File;
  buffer: AudioBuffer;
  /** Gated integrated loudness of the whole file. Null when silent, or until `analysed`. */
  integrated: number | null;
  analysed: boolean;
}

export interface RefLoudness {
  lufs: number | null;
  scope: "whole file" | "loop";
  /** False while the loudness is being measured. */
  ready: boolean;
}

export class Monitor {
  state: MonitorState = "mix";
  ref: Reference | null = null;
  /** The name of the file being decoded, or null. */
  loading: string | null = null;
  // Transport. Position comes from the context's clock while playing.
  refPlaying = false;
  cue = 0;
  loop: [number, number] | null = null;
  /** The loop region's own loudness, measured exactly when the loop is set. */
  loopLoudness: { key: string; lufs: number | null; done: boolean } | null = null;
  // Matching. The match holds until Re-match.
  readonly matcher = new Matcher();
  note = "";
  // Readings, updated in place by the meters.
  mix: MeterSummary | null = null;
  refReading: MeterSummary | null = null;
  /** The monitor bus's own reading (what reaches the speakers, apart from previews). */
  bus: MeterSummary | null = null;
  clipped = false;
  /** The context frames the last finished capture covered (for the smoke test's own measurement). */
  lastCapture: { from: number; seconds: number } | null = null;
  /** For the smoke test's crossfade check. */
  static readonly retarget = retarget;
  /** State changes (the app's change notification). */
  onChange: () => void = () => {};
  /** State changes and meter readings (the panel's in-place update). */
  onReadings: () => void = () => {};

  private ctx: AudioContext | null = null;
  private nodes: Nodes | null = null;
  /** Bumped by every attach and detach, so work begun on an old context is not installed. */
  private ctxGen = 0;
  private src: { node: AudioBufferSourceNode; fade: GainNode; at: number; offset: number } | null = null;
  private srcGen = 0;
  // Decoding: one at a time; the newest request wins.
  private loadGen = 0;
  private wanted: File | null = null;
  private queued: { file: File; keep: boolean } | null = null;
  private decoding = false;
  private measures = new Map<"whole" | "loop", Worker>();
  private measureGen = 0;
  private registered = new WeakSet<BaseAudioContext>();
  private transport: () => Transport;

  constructor(transport: () => Transport) {
    this.transport = transport;
  }

  private changed() {
    this.onChange();
    this.onReadings();
  }

  // ------------------------------------------------------------------ the graph

  /** Build the graph on a context and route the engine through it (again after a restart). */
  async attach(ctx: AudioContext, engineOutput: AudioNode) {
    this.detach();
    const gen = this.ctxGen;
    if (!this.registered.has(ctx)) {
      await ctx.audioWorklet.addModule(meterUrl);
      this.registered.add(ctx);
    }
    if (gen !== this.ctxGen) return;
    const meter = (analyse: boolean) => new AudioWorkletNode(ctx, "dubtracker-meter", {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit",
      channelInterpretation: "speakers", processorOptions: { analyse },
    });
    const gain = (v: number) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const [m, r] = SELECT[this.state];
    const nodes: Nodes = {
      mixMeter: meter(true), mixSelect: gain(m),
      refMeter: meter(true), refLevel: gain(10 ** (this.matcher.applied / 20)), refSelect: gain(r),
      bus: gain(1), busMeter: meter(false),
    };
    engineOutput.connect(nodes.mixMeter).connect(nodes.mixSelect).connect(nodes.bus);
    nodes.refMeter.connect(nodes.refLevel).connect(nodes.refSelect).connect(nodes.bus);
    nodes.bus.connect(nodes.busMeter).connect(ctx.destination);
    nodes.mixMeter.port.onmessage = (ev: MessageEvent<FromMeter>) => this.fromMixMeter(ev.data);
    nodes.refMeter.port.onmessage = (ev: MessageEvent<FromMeter>) => {
      if (ev.data.type === "summary") { this.refReading = ev.data.summary; this.onReadings(); }
    };
    nodes.busMeter.port.onmessage = (ev: MessageEvent<FromMeter>) => {
      if (ev.data.type !== "summary") return;
      this.bus = ev.data.summary;
      if (ev.data.summary.peak > 1 && !this.clipped) { this.clipped = true; this.onReadings(); }
    };
    this.ctx = ctx;
    this.nodes = nodes;
    // The decoded buffer is reused when the rate matches. Otherwise, or if a decode was cut off
    // by the restart, the file is decoded again for this context, keeping cue, loop and match.
    if (this.wanted && (!this.ref || this.ref.buffer.sampleRate !== ctx.sampleRate)) void this.load(this.wanted, true);
    this.changed();
  }

  /** Tear the graph down (engine restart or crash). The decoded reference is kept. */
  detach() {
    this.ctxGen++;
    this.stopSource(false);
    this.refPlaying = false;
    if (this.nodes) {
      for (const n of [this.nodes.mixMeter, this.nodes.refMeter, this.nodes.busMeter]) n.port.onmessage = null;
      for (const n of Object.values(this.nodes)) n.disconnect();
    }
    this.nodes = null;
    this.ctx = null;
    this.mix = this.refReading = this.bus = null;
    const note = this.matcher.interrupt();
    if (note) this.note = note;
    this.changed();
  }

  setState(state: MonitorState) {
    this.state = state;
    const n = this.nodes, ctx = this.ctx;
    if (n && ctx) {
      const [m, r] = SELECT[state];
      retarget(n.mixSelect.gain, m, ctx.currentTime, SWITCH_RAMP);
      retarget(n.refSelect.gain, r, ctx.currentTime, SWITCH_RAMP);
    }
    this.clipped = false;
    this.changed();
  }

  // ------------------------------------------------------------------ the reference file

  /**
   * Load a reference. Decodes run one at a time and the newest request wins; the old audio is
   * released before the next decode starts. `keep` (a re-decode for a new context) keeps the
   * cue, loop and match.
   */
  async load(file: File, keep = false) {
    if (file.size > MAX_FILE_BYTES) return this.fail(t("{name} is over 100 MB.", { name: file.name }));
    if (!this.ctx) return this.fail(t("Start audio first: press Play once."));
    this.wanted = file;
    this.queued = { file, keep };
    this.loadGen++;
    this.stop();
    this.cancelMeasures();
    this.ref = null;
    if (!keep) {
      this.matcher.clear();
      this.applyLevel();
      this.cue = 0;
      this.loop = null;
      this.loopLoudness = null;
    }
    this.loading = file.name;
    this.note = "";
    this.changed();
    if (this.decoding) return;
    this.decoding = true;
    try {
      while (this.queued) {
        const f: File = this.queued.file;
        this.queued = null;
        const ctx = this.ctx, cg = this.ctxGen, gen = this.loadGen;
        if (!ctx) break; // detached: the next attach decodes `wanted` again
        let buffer: AudioBuffer | null = null, err: unknown = null;
        try { buffer = await ctx.decodeAudioData(await f.arrayBuffer()); } catch (e) { err = e; }
        if (gen !== this.loadGen) continue; // superseded: the newer request is queued
        if (cg !== this.ctxGen) {
          // Decoded for a context that has gone. The next attach (or this one) decodes again.
          if (this.ctx) this.queued = { file: f, keep: true };
          continue;
        }
        if (!buffer) { this.wanted = null; this.fail(t("Could not decode {name}: {error}", { name: f.name, error: String(err) })); continue; }
        if (buffer.numberOfChannels > 2) { this.wanted = null; this.fail(t("{name} has {n} channels: mono or stereo only.", { name: f.name, n: buffer.numberOfChannels })); continue; }
        if (buffer.duration > MAX_SECONDS) { this.wanted = null; this.fail(t("{name} is longer than 12 minutes.", { name: f.name })); continue; }
        const ref: Reference = { name: f.name, file: f, buffer, integrated: null, analysed: false };
        this.ref = ref;
        if (this.loop && this.loop[1] > buffer.duration) { this.loop = null; this.loopLoudness = null; }
        this.cue = Math.min(this.cue, buffer.duration);
        this.loading = null;
        this.changed();
        void this.measure("whole", buffer, 0, buffer.length, (lufs) => {
          if (this.ref !== ref) return;
          ref.integrated = lufs;
          ref.analysed = true;
          this.changed();
        });
        if (this.loop) this.measureLoop();
      }
    } finally {
      this.decoding = false;
    }
  }

  /**
   * Measure the integrated loudness of frames [from, to) in a worker. One measurement per kind
   * runs at a time: a newer one terminates the older. The main thread copies one second at a
   * time and yields every few seconds of audio, so the UI and engine status keep flowing.
   */
  private async measure(kind: "whole" | "loop", buffer: AudioBuffer, from: number, to: number, done: (lufs: number | null) => void) {
    this.measures.get(kind)?.terminate();
    const w = new ReferenceWorker();
    this.measures.set(kind, w);
    const id = ++this.measureGen;
    const current = () => this.measures.get(kind) === w;
    w.onmessage = (ev: MessageEvent<FromReference>) => {
      if (ev.data.id !== id || !current()) return;
      w.terminate();
      this.measures.delete(kind);
      done(ev.data.integrated);
    };
    const post = (msg: ToReference, t: Transferable[] = []) => w.postMessage(msg, t);
    post({ type: "start", id, rate: buffer.sampleRate });
    const step = buffer.sampleRate;
    for (let i = from, k = 0; i < to; i += step, k++) {
      if (k % 8 === 7) {
        await new Promise((r) => setTimeout(r, 0));
        if (!current()) return;
      }
      const end = Math.min(to, i + step);
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).slice(i, end));
      post({ type: "chunk", id, channels }, channels.map((c) => c.buffer));
    }
    post({ type: "end", id });
  }

  private cancelMeasures(kind?: "whole" | "loop") {
    for (const [k, w] of [...this.measures]) {
      if (kind && k !== kind) continue;
      w.terminate();
      this.measures.delete(k);
    }
  }

  private measureLoop() {
    const ref = this.ref, loop = this.loop;
    if (!ref || !loop) { this.cancelMeasures("loop"); this.loopLoudness = null; return; }
    const key = loop.join(":"), rate = ref.buffer.sampleRate;
    const entry = { key, lufs: null as number | null, done: false };
    this.loopLoudness = entry;
    void this.measure("loop", ref.buffer, Math.round(loop[0] * rate), Math.min(ref.buffer.length, Math.round(loop[1] * rate)), (lufs) => {
      if (this.ref !== ref || this.loopLoudness !== entry) return;
      entry.lufs = lufs;
      entry.done = true;
      this.changed();
    });
  }

  private fail(msg: string) {
    this.loading = null;
    this.note = msg;
    this.changed();
  }

  /** The reference loudness that matching uses: the loop region's when a loop is set. */
  refLoudness(): RefLoudness {
    const r = this.ref;
    if (this.loop) {
      const l = this.loopLoudness;
      const ready = !!r && !!l && l.done && l.key === this.loop.join(":");
      return { lufs: ready ? l!.lufs : null, scope: "loop", ready };
    }
    return { lufs: r?.analysed ? r.integrated : null, scope: "whole file", ready: !!r?.analysed };
  }

  // ------------------------------------------------------------------ transport

  get duration() { return this.ref?.buffer.duration ?? 0; }

  /** Where the reference is now, in seconds. */
  position(): number {
    const s = this.src, ctx = this.ctx;
    if (!s || !ctx) return this.cue;
    let t = s.offset + Math.max(0, ctx.currentTime - s.at);
    if (this.loop) {
      const [a, b] = this.loop;
      if (t >= b) t = a + ((t - a) % (b - a));
    }
    return Math.min(t, this.duration);
  }

  play() {
    if (!this.ref || !this.ctx || !this.nodes) return;
    this.stopSource(true);
    const ctx = this.ctx, gen = ++this.srcGen;
    const node = ctx.createBufferSource();
    node.buffer = this.ref.buffer;
    if (this.loop) { node.loop = true; node.loopStart = this.loop[0]; node.loopEnd = this.loop[1]; }
    const fade = ctx.createGain();
    fade.gain.value = 0;
    retarget(fade.gain, 1, ctx.currentTime, FADE);
    const start = ctx.currentTime + RAMP_LOOKAHEAD;
    node.connect(fade).connect(this.nodes.refMeter);
    const offset = Math.min(this.cue, Math.max(0, this.duration - 0.01));
    node.start(start, offset);
    node.onended = () => {
      fade.disconnect();
      // The end of the file (not a stop or seek, which bump the generation): back to the cue.
      if (gen !== this.srcGen) return;
      this.src = null;
      this.refPlaying = false;
      this.changed();
    };
    this.src = { node, fade, at: start, offset };
    this.refPlaying = true;
    this.changed();
  }

  /** Stop and return to the cue. */
  stop() {
    this.stopSource(true);
    this.refPlaying = false;
    this.changed();
  }

  /** Move the cue. While playing, playback restarts there. */
  seek(seconds: number) {
    const [lo, hi] = this.loop ?? [0, this.duration];
    this.cue = Math.max(lo, Math.min(this.loop ? hi - 0.01 : hi, seconds));
    if (this.refPlaying) this.play();
    else this.changed();
  }

  /** Set a loop of at least 1 s inside the file, or clear it with null. */
  setLoop(loop: [number, number] | null) {
    if (loop) {
      const a = Math.max(0, Math.min(loop[0], loop[1])), b = Math.min(this.duration, Math.max(loop[0], loop[1]));
      if (b - a < 1) return this.fail(t("A loop must be at least 1 s long."));
      this.loop = [a, b];
      this.cue = a;
    } else this.loop = null;
    this.measureLoop();
    if (this.refPlaying) this.play();
    else this.changed();
  }

  private stopSource(fadeOut: boolean) {
    const s = this.src, ctx = this.ctx;
    this.src = null;
    this.srcGen++;
    if (!s) return;
    try {
      if (ctx && fadeOut) {
        retarget(s.fade.gain, 0, ctx.currentTime, FADE);
        s.node.stop(ctx.currentTime + RAMP_LOOKAHEAD + FADE + 0.002);
      } else {
        s.node.stop();
        s.fade.disconnect();
      }
    } catch { /* already stopped */ }
  }

  // ------------------------------------------------------------------ matching

  /** Capture the mix's loudness over the next 10 s of song playback, then hold the match. */
  match() {
    if (!this.nodes) return void this.setNote(t("Start audio first: press Play once."));
    const rl = this.refLoudness();
    if (rl.ready && rl.lufs === null) return void this.setNote(rl.scope === "loop" ? t("The reference loop is silent: there is nothing to match.") : t("The reference file is silent: there is nothing to match."));
    const { id, note } = this.matcher.start(this.transport(), rl.lufs);
    if (id !== null) this.nodes.mixMeter.port.postMessage({ type: "capture", seconds: CAPTURE_SECONDS, id } satisfies ToMeter);
    this.setNote(note);
  }

  /** The song stopped or a new play request began: a capture in progress is invalid. */
  transportChanged() {
    if (this.matcher.capturing === null) return;
    this.nodes?.mixMeter.port.postMessage({ type: "cancelCapture" } satisfies ToMeter);
    const note = this.matcher.interrupt();
    if (note) this.setNote(note);
  }

  setManual(db: number) {
    this.matcher.setManual(db);
    this.applyLevel();
    this.changed();
  }

  private fromMixMeter(m: FromMeter) {
    if (m.type === "summary") {
      this.mix = m.summary;
      // The song can also stop by itself.
      if (this.matcher.capturing !== null && !this.transport().playing) this.transportChanged();
      this.onReadings();
      return;
    }
    const note = this.matcher.finish(m.id, m.integrated, this.refLoudness().lufs, this.transport());
    if (note === null) return;
    this.lastCapture = { from: m.from, seconds: CAPTURE_SECONDS };
    this.applyLevel();
    this.setNote(note);
  }

  private applyLevel() {
    const n = this.nodes, ctx = this.ctx;
    if (n && ctx) retarget(n.refLevel.gain, 10 ** (this.matcher.applied / 20), ctx.currentTime, LEVEL_RAMP);
  }

  private setNote(note: string) {
    this.note = note;
    this.changed();
  }

  resetClip() { this.clipped = false; this.onReadings(); }

  /** Restart the integrated readings of every meter. */
  resetMeters() {
    if (!this.nodes) return;
    for (const n of [this.nodes.mixMeter, this.nodes.refMeter, this.nodes.busMeter]) n.port.postMessage({ type: "reset" } satisfies ToMeter);
  }
}
