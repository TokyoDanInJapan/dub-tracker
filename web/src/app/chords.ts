// The chord browser's actions.
import { CH } from "../contract.gen.ts";
import { previewRoot } from "../model/preview.ts";
import { FLAG_SONG_CHORD } from "../model/songChords.ts";
import { cellIndex, isLocked, isPolyphonic } from "../model/song.ts";
import { t } from "../ui/i18n.ts";
import { patternRows } from "../model/patternRows.ts";
import type { App } from "./app.ts";

/** A chord audition's target cell, valid only while the song (epoch) is the same. */
export interface ChordTarget { epoch: number; pattern: number; row: number; ch: number }
/**
 * A chord audition: its target cell, the chord, and the root and instrument slot it was heard
 * with. With `songChord`, the chord byte selects one of the song's own chords.
 */
export interface ChordPin { target: ChordTarget; chord: number; root: number; slot: number; songChord: boolean }

/** Hear a chord over the song, then write it into the cell it was heard for. */
export class ChordAuditions {
  private app: App;

  constructor(app: App) {
    this.app = app;
  }

  /** The cell a chord audition is for, pinned so a later Apply cannot land elsewhere. */
  target(): ChordTarget {
    return { epoch: this.app.epoch, pattern: this.app.editPattern, row: this.app.cursor.row, ch: this.app.cursor.ch };
  }

  /** The instrument slot (1-based) a cell plays: its own, or its channel's default. */
  instrumentAt(t: ChordTarget): number {
    const cell = this.app.song.patterns[t.pattern]?.cells[cellIndex(t.row, t.ch, this.app.channels)];
    return cell?.inst || Math.round(this.app.song.channels[t.ch]?.params[CH.defaultInstrument] ?? 1);
  }

  /**
   * Pin what a chord audition is for: the cell, its root and the instrument that plays it. Apply
   * writes exactly this, so a cursor move or panel rebuild cannot redirect it.
   */
  pin(t: ChordTarget, chord: number, songChord = false): ChordPin {
    const cell = this.app.song.patterns[t.pattern]?.cells[cellIndex(t.row, t.ch, this.app.channels)];
    return { target: { ...t }, chord, root: previewRoot(cell?.note ?? 0), slot: this.instrumentAt(t), songChord };
  }

  async audition(pin: ChordPin) {
    const t0 = performance.now();
    const ins = this.app.song.instruments[pin.slot - 1];
    if (!ins) return this.app.say(t("Instrument {slot} is empty, so there is nothing to audition.", { slot: pin.slot }));
    // Snapshot and claim the request before any await, engine start-up included.
    // Only polyphonic types play chords: others play the root alone, as the engine would.
    const job = this.app.previews.prepare(this.app.song, {
      channel: this.app.song.channels[pin.target.ch], instrument: ins, note: pin.root, chord: isPolyphonic(ins.type) ? pin.chord : 0,
      flags: isPolyphonic(ins.type) && pin.songChord ? FLAG_SONG_CHORD : 0,
    });
    await this.app.previews.run(job, t0, () => this.app.startEngine());
  }

  /** Write a pinned chord into its cell as one undo step, if the target still holds. */
  apply(pin: ChordPin): boolean {
    const tg = pin.target, chord = pin.chord;
    const pat = this.app.song.patterns[tg.pattern];
    if (tg.epoch !== this.app.epoch || !pat || tg.row < 0 || tg.row >= patternRows(pat) || tg.ch < 0 || tg.ch >= this.app.channels) {
      this.app.say(t("That cell is no longer there. Pick the chord again."));
      return false;
    }
    const cell = pat.cells[cellIndex(tg.row, tg.ch, this.app.channels)];
    if (isLocked(cell)) {
      this.app.say(t("That cell is locked."));
      return false;
    }
    if (cell.inst !== 0 && cell.inst !== pin.slot) {
      this.app.say(t("That cell's instrument changed since you heard the chord. Pick it again."));
      return false;
    }
    this.app.edit((s) => {
      const c = s.patterns[tg.pattern].cells[cellIndex(tg.row, tg.ch, this.app.channels)];
      c.note = pin.root;
      c.chord = chord;
      c.flags = pin.songChord ? c.flags | FLAG_SONG_CHORD : c.flags & ~FLAG_SONG_CHORD;
      if (!c.inst) c.inst = pin.slot;
    });
    return true;
  }
}
