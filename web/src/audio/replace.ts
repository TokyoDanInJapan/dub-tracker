// Tracks replace loads, so the app knows when the engine's replace-only state can be trusted.
import { LOAD_MODE } from "../contract.gen.ts";

export class ReplaceTracker {
  private last = 0;

  /** Record a load sent to the engine with this revision. */
  sent(mode: number, revision: number) {
    if (mode === LOAD_MODE.replace) this.last = revision;
  }

  /**
   * True when a status with this applied revision reflects every replace sent so far. A queued
   * replace, or one that the engine has not applied yet or has rejected, makes this false.
   */
  settled(appliedRevision: number | undefined, replaceQueued: boolean): boolean {
    return !replaceQueued && appliedRevision !== undefined && appliedRevision >= this.last;
  }
}
