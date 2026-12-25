// Loudness matching for the reference A/B monitor (PLAN.md §20.18), apart from the audio graph so
// it can be tested: a 10 s capture of the mix, then a held match plus a manual trim.

import { t } from "../ui/i18n.ts";

/** The song transport as matching sees it: a stop or a new play request changes the generation. */
export interface Transport { playing: boolean; generation: number }

export const MATCH_CAP_DB = 6, MANUAL_RANGE_DB = 12, CAPTURE_SECONDS = 10;

/** The level the reference plays at: the held match plus the manual trim, capped at +6 dB. */
export const appliedDb = (matchDb: number | null, manualDb: number) => Math.min(MATCH_CAP_DB, (matchDb ?? 0) + manualDb);

export class Matcher {
  /** Mix minus reference, in LU, held until the next valid capture. Null before the first. */
  matchDb: number | null = null;
  manualDb = 0;
  /** The mix loudness the held match was measured from. */
  mixLufs: number | null = null;
  /** The id of the capture in progress, or null. Results for any other id are stale. */
  capturing: number | null = null;
  private nextId = 1;
  /** The transport generation the capture in progress started under. */
  private captureGeneration = -1;

  get applied() { return appliedDb(this.matchDb, this.manualDb); }

  /** Begin a capture. Returns its id and a note, or only a note when it cannot start. */
  start(transport: Transport, refLufs: number | null): { id: number | null; note: string } {
    if (!transport.playing) return { id: null, note: t("Play the song, then press Match: it measures the next {n} s of the mix.", { n: CAPTURE_SECONDS }) };
    if (refLufs === null) return { id: null, note: t("Load a reference, and wait for its loudness, first.") };
    this.capturing = this.nextId++;
    this.captureGeneration = transport.generation;
    return { id: this.capturing, note: t("Measuring the mix for {n} s…", { n: CAPTURE_SECONDS }) };
  }

  /** The song stopped during a capture: it is invalid, and the previous match stays. */
  interrupt(): string | null {
    if (this.capturing === null) return null;
    this.capturing = null;
    return t("Match cancelled: the song stopped. The previous match is kept.");
  }

  /**
   * A capture finished. Returns the note to show, or null for a stale result. A result that
   * arrives after the song stopped or restarted is invalid, even before the stop was noticed.
   */
  finish(id: number, mixLufs: number | null, refLufs: number | null, transport: Transport): string | null {
    if (id !== this.capturing) return null;
    this.capturing = null;
    if (!transport.playing || transport.generation !== this.captureGeneration) return t("Match cancelled: the song stopped. The previous match is kept.");
    if (mixLufs === null) return t("No match: the mix was silent. The previous match is kept.");
    if (refLufs === null) return t("No match: the reference has no loudness. The previous match is kept.");
    this.matchDb = mixLufs - refLufs;
    this.mixLufs = mixLufs;
    const capped = this.matchDb + this.manualDb > MATCH_CAP_DB ? t(" The reference is capped at +{n} dB.", { n: MATCH_CAP_DB }) : "";
    return t("Matched: mix {mix} LUFS, reference {ref} LUFS.", { mix: mixLufs.toFixed(1), ref: refLufs.toFixed(1) }) + capped;
  }

  setManual(db: number) {
    this.manualDb = Math.max(-MANUAL_RANGE_DB, Math.min(MANUAL_RANGE_DB, Math.round(db * 10) / 10));
  }

  /** Forget the match (a new reference was loaded). */
  clear() {
    this.matchDb = null;
    this.mixLufs = null;
    this.capturing = null;
  }
}
