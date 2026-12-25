// Channel solo, a live layer over the song (PLAN.md §36.5).
import { CH, decodeChannelParamId } from "../contract.gen.ts";
import { channelId } from "../model/params.ts";
import type { App } from "./app.ts";

/**
 * Soloed channels (PLAN.md §36.5). Solo is a layer over the live values: every other channel's
 * mute is sent to the engine as a live 1, which wins over the song, its lanes and other live moves.
 * A live move on a silenced channel's mute is held underneath and comes back on unsolo. Solo is
 * not saved with the song, and exports ignore it.
 */
export class Solo {
  private app: App;
  private on = new Set<number>();

  constructor(app: App) {
    this.app = app;
  }

  get size() { return this.on.size; }

  has(ch: number) { return this.on.has(ch); }

  /** Drop every solo without telling the engine: a load that follows does. */
  forget() { this.on.clear(); }

  /** True when solo silences this channel. */
  silences(ch: number) {
    return this.on.size > 0 && !this.on.has(ch);
  }

  toggle(ch: number) {
    if (this.on.has(ch)) this.on.delete(ch); else this.on.add(ch);
    this.send(true);
    this.app.changed();
  }

  clear() {
    if (!this.on.size) return;
    this.on.clear();
    this.send(true);
    this.app.changed();
  }

  /** Live writes pass through here: a silenced channel's mute stays at 1 whatever is written. */
  mask(pairs: [number, number][]): [number, number][] {
    if (!this.on.size) return pairs;
    return pairs.map(([id, v]) => {
      const d = decodeChannelParamId(id);
      return d && d.index === CH.mute && this.silences(d.ch) ? [id, 1] : [id, v];
    });
  }

  /**
   * Send every channel's mute as solo wants it: 1 when silenced, otherwise the live value held
   * underneath, or a release. `all` also restores channels when solo ends.
   */
  send(all = false) {
    const engine = this.app.liveEngine;
    if (!engine) return;
    for (const ch of [...this.on]) if (ch >= this.app.channels) this.on.delete(ch);
    const pairs: [number, number][] = [];
    for (let ch = 0; ch < this.app.channels; ch++) {
      const id = channelId(ch, CH.mute);
      if (this.silences(ch)) pairs.push([id, 1]);
      else if (all) pairs.push([id, this.app.overrides.value(id) ?? NaN]);
    }
    if (pairs.length) { engine.flushReplace(); engine.liveBatch(pairs); }
  }
}
