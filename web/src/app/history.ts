// The undo history: what a step keeps, and when a step has to wait for the transport.
import { patternRows } from "../model/patternRows.ts";
import { LOAD_MODE } from "../contract.gen.ts";
import type { SlotMap } from "../model/instruments.ts";
import { instrumentCount, parseSong, serialiseSong } from "../model/song.ts";
import { t } from "../ui/i18n.ts";
import type { App } from "./app.ts";
import { trimUndo } from "./undo.ts";

/**
 * One undo step: the song as it was, and for a channel removal the MIDI bindings as they were,
 * since the removal moves bindings to their channels' new numbers. `slots` marks a step that adds,
 * removes or moves instrument slots: restoring it needs a replace load, since the
 * engine cannot tell a reorder from an edit, and it waits while the transport runs. `to` is what
 * restoring this step does to slot numbers, and `from` what the opposite step does. `lost` are
 * the slots the app held outside the song that fell back to slot 1, to put back.
 */
export interface UndoStep { song: string; bindings?: [string, number][]; slots?: { to: SlotMap; from: SlotMap; lost: HeldSlot[] } }
/** A slot number the app holds outside the song (a selection, or a clipboard cell), and what it was. */
export interface HeldSlot { at: Record<string, number>; key: string; was: number }

/** Undo and redo, one serialised song a step. */
export class History {
  private app: App;
  private undoStack: UndoStep[] = [];
  private redoStack: UndoStep[] = [];

  constructor(app: App) {
    this.app = app;
  }

  /** Steps that undo can go back over. */
  get depth() { return this.undoStack.length; }

  /** Take a step before an edit, which clears redo. With `bindings`, it keeps the MIDI bindings too. */
  push(bindings: boolean): UndoStep {
    const step = this.undoStep(bindings);
    this.undoStack.push(step);
    trimUndo(this.undoStack);
    this.redoStack.length = 0;
    return step;
  }

  private undoStep(bindings: boolean): UndoStep {
    return { song: serialiseSong(this.app.song), bindings: bindings && this.app.midi ? [...this.app.midi.bindings] : undefined };
  }

  /**
   * While playing, an undo or redo that would change the order list's length or
   * the channel count waits for stop. One that adds, removes or moves instrument
   * slots waits while playing or preparing a chase.
   */
  private structuralWhilePlaying(step: UndoStep | undefined): boolean {
    if (!step || !this.app.transportActive) return false;
    let raw: { order?: unknown[]; patterns?: { rows?: number }[]; channels?: unknown[]; instruments?: unknown[] };
    try { raw = JSON.parse(step.song); } catch { return false; }
    if (step.slots || (raw.instruments?.length ?? 0) !== instrumentCount(this.app.song)) {
      this.app.say(t("Stop playback first: this step adds, removes or moves instrument slots."));
      return true;
    }
    if (!this.app.status?.playing) return false;
    if ((raw.channels?.length ?? 0) !== this.app.channels) {
      this.app.say(t("Stop playback first: this step adds or removes channels."));
      return true;
    }
    if ((raw.patterns ?? []).some((p, i) => i < this.app.song.patterns.length && patternRows(p) !== patternRows(this.app.song.patterns[i]))) {
      this.app.say(t("Stop playback first: this step changes a pattern's length."));
      return true;
    }
    if ((raw.order?.length ?? 0) === this.app.song.order.length) return false;
    this.app.say(t("Stop playback first: this step inserts or removes order entries."));
    return true;
  }

  /** The step that goes back over step `s`, taken before `s` is restored. */
  private oppositeStep(s: UndoStep): UndoStep {
    return { ...this.undoStep(!!s.bindings), slots: s.slots && { to: s.slots.from, from: s.slots.to, lost: [] } };
  }

  undo() {
    if (this.structuralWhilePlaying(this.undoStack.at(-1))) return;
    const s = this.undoStack.pop();
    if (!s) return this.app.say(t("Nothing to undo."));
    const opposite = this.oppositeStep(s);
    this.redoStack.push(opposite);
    this.restoreStep(s, opposite);
  }

  redo() {
    if (this.structuralWhilePlaying(this.redoStack.at(-1))) return;
    const s = this.redoStack.pop();
    if (!s) return this.app.say(t("Nothing to redo."));
    const opposite = this.oppositeStep(s);
    this.undoStack.push(opposite);
    trimUndo(this.undoStack);
    this.restoreStep(s, opposite);
  }

  private restoreStep(s: UndoStep, opposite: UndoStep) {
    if (s.bindings) this.app.midi?.setBindings(s.bindings);
    if (s.slots) opposite.slots!.lost = this.app.structure.remapHeldSlots(s.slots.to, s.slots.lost);
    this.app.replaceSong(parseSong(s.song), false, s.slots ? LOAD_MODE.replace : undefined);
  }
}
