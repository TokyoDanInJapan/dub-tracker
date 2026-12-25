// Plays isolated previews (PLAN.md §20.3): rendered in a worker, cached, and played over the
// engine's output. Nothing here talks to the live engine.
import { INST_TYPE } from "../contract.gen.ts";
import { encodeSong } from "../model/encode.ts";
import { PREVIEW_FADE_SECONDS, buildPreviewSong, previewSeconds, type PreviewRequest } from "../model/preview.ts";
import { expectedLatencyFrames, type Song } from "../model/song.ts";
import { engineBuildId, loadEngineModule } from "../audio/engine.ts";
import { hashBytes } from "../samples/hash.ts";
import { songSampleData } from "./samples.ts";
import { previewKey } from "./previewKey.ts";
import { t } from "../ui/i18n.ts";
import type { PreviewWorkRequest, PreviewWorkResult } from "../audio/preview.worker.ts";
import PreviewWorker from "../audio/preview.worker.ts?worker";

const CACHE_ENTRIES = 32;
const CACHE_BYTES = 64 * 1024 * 1024;
const SWITCH_FADE = 0.02;
/** −6 dB while the song plays: the preview's sum with the mix bypasses the engine's limiter. */
const GAIN_WHILE_PLAYING = 0.5;

interface Pcm { left: Float32Array; right: Float32Array }

/** A preview request, snapshotted synchronously so later edits cannot leak in. */
export interface PreviewJob { id: number; generation: number; song: Song }

export class PreviewPlayer {
  private cache = new Map<string, Pcm>();
  private cacheBytes = 0;
  private worker: Worker | null = null;
  private busy: { id: number; done: (r: PreviewWorkResult) => void } | null = null;
  private nextId = 0;
  private generation = 0;
  private current: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private wasPlaying = false;
  /** Milliseconds from the last request to its sound, for the smoke test and tuning. */
  lastLatencyMs = 0;
  lastCached = false;

  private ctx: () => AudioContext | null;
  private playing: () => boolean;
  private report: (msg: string) => void;

  constructor(ctx: () => AudioContext | null, playing: () => boolean, report: (msg: string) => void) {
    this.ctx = ctx;
    this.playing = playing;
    this.report = report;
  }

  /**
   * Claim a new request and snapshot its song now, before any await (engine start-up included).
   * A newer request supersedes this one, and a render still running for an older one stops.
   */
  prepare(song: Song, req: PreviewRequest): PreviewJob {
    const job = { id: ++this.nextId, generation: this.generation, song: buildPreviewSong(song, req) };
    this.stopRender("superseded");
    return job;
  }

  /** Render (or fetch from the cache) and play a prepared request, unless it has gone stale. */
  async run(job: PreviewJob, t0 = performance.now(), before?: () => Promise<void>): Promise<void> {
    const stale = () => job.id !== this.nextId || job.generation !== this.generation;
    try {
      // Engine start-up runs inside the error boundary, after the job is claimed.
      if (before) await before();
      const ctx = this.ctx();
      if (stale()) return;
      if (!ctx) return this.report(t("Start audio first: press Play once."));
      const preview = job.song;
      if (preview.instruments[0]?.type === INST_TYPE.sampler && !preview.samples.length) {
        return this.report(t("No preview: this sampler has no sample loaded. Choose one in the Samples tab."));
      }
      const blob = encodeSong(preview);
      const [blobHash, buildId] = await Promise.all([hashBytes(blob.slice(0)), engineBuildId()]);
      if (stale()) return;
      const key = previewKey({ blobHash, sampleRate: ctx.sampleRate, buildId, sampleHashes: preview.samples.map((r) => r.hash) });
      let pcm = this.cache.get(key);
      this.lastCached = !!pcm;
      if (pcm) {
        this.cache.delete(key);
        this.cache.set(key, pcm); // most recently used last
      } else {
        const [module, data] = await Promise.all([loadEngineModule(), songSampleData(preview)]);
        if (stale()) return;
        // A sampler preview without its audio would be silence, and would be cached as such.
        if (data.missing.length) return this.report(t("No preview: the sample {names} is missing. Import it in the Samples tab.", { names: data.missing.join(", ") }));
        const result = await this.render({
          id: job.id, module, blob, sampleRate: ctx.sampleRate, seconds: previewSeconds(preview.bpm, preview.swing),
          latencyFrames: expectedLatencyFrames(preview.globals, ctx.sampleRate), fadeSeconds: PREVIEW_FADE_SECONDS,
          samples: data.samples,
        });
        if (stale()) return;
        if (result.type === "error") return this.report(t("Preview failed: {error}", { error: result.message }));
        pcm = { left: result.left, right: result.right };
        this.remember(key, pcm);
      }
      this.start(ctx, pcm);
      this.lastLatencyMs = performance.now() - t0;
    } catch (e) {
      if (!stale()) this.report(t("Preview failed: {error}", { error: String(e instanceof Error ? e.message : e) }));
    }
  }

  /** Stop the sound and drop every pending request: the song changed under them. */
  cancel() {
    this.generation++;
    this.stopCurrent();
    this.stopRender("cancelled");
  }

  /** Follow the transport: a preview that is sounding moves to the level for the new state. */
  transport(playing: boolean) {
    if (playing === this.wasPlaying) return;
    this.wasPlaying = playing;
    const cur = this.current;
    if (!cur) return;
    const now = cur.gain.context.currentTime;
    cur.gain.gain.cancelScheduledValues(now);
    cur.gain.gain.setValueAtTime(cur.gain.gain.value, now);
    cur.gain.gain.linearRampToValueAtTime(playing ? GAIN_WHILE_PLAYING : 1, now + SWITCH_FADE);
  }

  /** End a running render now: terminate its worker and settle its promise. */
  private stopRender(message: string) {
    if (!this.busy) return;
    const b = this.busy;
    this.busy = null;
    this.worker?.terminate();
    this.worker = null;
    b.done({ id: b.id, type: "error", message });
  }

  private render(req: PreviewWorkRequest): Promise<PreviewWorkResult> {
    this.stopRender("superseded");
    return new Promise((done) => {
      let w: Worker;
      try {
        w = this.worker ??= new PreviewWorker();
      } catch (e) {
        this.worker = null;
        return done({ id: req.id, type: "error", message: String(e) });
      }
      this.busy = { id: req.id, done };
      w.onmessage = (ev: MessageEvent<PreviewWorkResult>) => {
        if (this.busy?.id !== ev.data.id) return;
        this.busy = null;
        done(ev.data);
      };
      w.onerror = (ev) => {
        if (this.busy?.id !== req.id) return;
        this.busy = null;
        this.worker?.terminate();
        this.worker = null;
        done({ id: req.id, type: "error", message: ev.message || "worker error" });
      };
      try {
        w.postMessage(req, [req.blob]);
      } catch (e) {
        this.stopRender(String(e));
      }
    });
  }

  private remember(key: string, pcm: Pcm) {
    this.cache.set(key, pcm);
    this.cacheBytes += pcm.left.byteLength + pcm.right.byteLength;
    for (const [k, v] of this.cache) {
      if (this.cache.size <= CACHE_ENTRIES && this.cacheBytes <= CACHE_BYTES) break;
      this.cache.delete(k);
      this.cacheBytes -= v.left.byteLength + v.right.byteLength;
    }
  }

  private start(ctx: AudioContext, pcm: Pcm) {
    this.stopCurrent();
    const buf = ctx.createBuffer(2, pcm.left.length, ctx.sampleRate);
    buf.copyToChannel(pcm.left as Float32Array<ArrayBuffer>, 0);
    buf.copyToChannel(pcm.right as Float32Array<ArrayBuffer>, 1);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    this.wasPlaying = this.playing();
    gain.gain.value = this.wasPlaying ? GAIN_WHILE_PLAYING : 1;
    src.connect(gain).connect(ctx.destination);
    src.onended = () => { if (this.current?.src === src) this.current = null; gain.disconnect(); };
    src.start();
    this.current = { src, gain };
  }

  private stopCurrent() {
    const cur = this.current;
    if (!cur) return;
    this.current = null;
    const now = cur.gain.context.currentTime;
    cur.gain.gain.cancelScheduledValues(now);
    cur.gain.gain.setValueAtTime(cur.gain.gain.value, now);
    cur.gain.gain.linearRampToValueAtTime(0, now + SWITCH_FADE);
    cur.src.stop(now + SWITCH_FADE + 0.005);
  }
}
