// Keeps the engine's sample slots in step with the song's sample references.
//
// Every pass checks two generations after each await. A song change or a new engine
// makes the running pass stop at once, and the loop starts a fresh pass against the
// current song and engine.
import type { Engine } from "../audio/engine.ts";
import type { SampleData } from "../audio/wasm.ts";
import { getSample } from "../samples/library.ts";
import type { Song } from "../model/song.ts";

export type SlotState = "loading" | "ready" | "missing" | "error";

export class SampleManager {
  /** Slot → hash of the audio the current engine holds, once committed. */
  private loaded = new Map<number, string>();
  /** Slot → state of the song's reference, for display. */
  readonly state = new Map<number, SlotState>();
  /** Slot → why it failed, for display. */
  readonly errors = new Map<number, string>();
  /** The samples this pass has to load, and how many it has dealt with. Null when there are none. */
  progress: { done: number; total: number } | null = null;
  private running: Promise<void> | null = null;
  private songGen = 0;
  private engineGen = 0;
  onChange: () => void = () => {};

  /** A new engine starts with an empty pool. Any running pass stops at its next check. */
  reset() {
    this.engineGen++;
    this.loaded.clear();
    this.state.clear();
    this.errors.clear();
  }

  /** Bring the engine in line with the song. A call made during a pass restarts it. */
  sync(engine: () => Engine | null, song: () => Song): Promise<void> {
    this.songGen++;
    this.running ??= (async () => {
      // Without this, a pass with no engine ends before `running` is assigned, which would then stay set and block every later call.
      await null;
      try {
        const key = () => `${this.songGen}:${this.engineGen}`;
        let done = "";
        while (done !== key()) {
          done = key();
          const eng = engine();
          if (eng) await this.pass(eng, song(), this.songGen, this.engineGen);
        }
      } finally {
        this.running = null;
        this.setProgress(null);
      }
    })();
    return this.running;
  }

  get busy(): boolean {
    return this.running !== null;
  }

  /** Resolves when no pass is running: each of the song's samples is in the engine, or cannot be. */
  settled(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  private async pass(engine: Engine, song: Song, songGen: number, engineGen: number) {
    const stale = () => songGen !== this.songGen || engineGen !== this.engineGen;
    const wanted = new Map(song.samples.map((r) => [r.slot, r.hash]));
    const todo = song.samples.filter((r) => this.loaded.get(r.slot) !== r.hash).length;
    let handled = 0;
    this.setProgress(todo ? { done: 0, total: todo } : null);
    // Free slots the song no longer uses, or whose audio is about to change.
    for (const [slot, hash] of [...this.loaded]) {
      if (wanted.get(slot) === hash) continue;
      await engine.freeSample(slot);
      if (engineGen !== this.engineGen) return;
      this.loaded.delete(slot);
    }
    if (stale()) return;
    for (const slot of [...this.state.keys()]) {
      if (!wanted.has(slot)) {
        this.state.delete(slot);
        this.errors.delete(slot);
      }
    }
    for (const ref of song.samples) {
      if (stale()) return;
      if (this.loaded.get(ref.slot) === ref.hash) {
        this.set(ref.slot, "ready");
        continue;
      }
      if (handled) this.setProgress({ done: handled, total: todo });
      handled++;
      let rec;
      try {
        rec = await getSample(ref.hash);
      } catch (e) {
        if (stale()) return;
        this.set(ref.slot, "error", `could not read the sample library: ${e}`);
        continue;
      }
      if (stale()) return;
      if (!rec) {
        this.set(ref.slot, "missing");
        continue;
      }
      this.set(ref.slot, "loading");
      // The record is a fresh copy from IndexedDB, so its buffer can be transferred.
      const rc = await engine.loadSample(ref.slot, rec, true);
      if (engineGen !== this.engineGen) return;
      if (rc === 0) {
        this.loaded.set(ref.slot, ref.hash);
        this.set(ref.slot, "ready");
      } else if (rc !== 1) {
        this.set(ref.slot, "error", `the engine rejected it (error ${rc})`);
      }
    }
  }

  private setProgress(p: { done: number; total: number } | null) {
    if (p === this.progress) return;
    this.progress = p;
    this.onChange();
  }

  private set(slot: number, s: SlotState, why?: string) {
    if (why) this.errors.set(slot, why);
    else this.errors.delete(slot);
    if (this.state.get(slot) === s) return;
    this.state.set(slot, s);
    this.onChange();
  }
}

/**
 * Audio for every sample a song uses, for offline export. Samples that are not in the library
 * are listed by name. A storage failure throws, so an export never silently drops audio.
 */
export async function songSampleData(song: Song): Promise<{ samples: { slot: number; sample: SampleData }[]; missing: string[] }> {
  const samples: { slot: number; sample: SampleData }[] = [];
  const missing: string[] = [];
  for (const ref of song.samples) {
    const rec = await getSample(ref.hash);
    if (rec) samples.push({ slot: ref.slot, sample: { data: rec.data, channels: rec.channels, rate: rec.rate } });
    else missing.push(ref.name);
  }
  return { samples, missing };
}
