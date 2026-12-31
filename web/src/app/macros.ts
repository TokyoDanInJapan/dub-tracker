// Macros: one control that moves up to eight params between two ends.
import { MACRO_SLOTS, MACRO_TARGETS, clampToSpec, macroValues, type Macro } from "../model/macros.ts";
import { baseOf, paramForId } from "../model/params.ts";
import { t } from "../ui/i18n.ts";
import type { App } from "./app.ts";

/** The macros: moving them live, and editing their targets. */
export class MacroControls {
  private app: App;
  /** Macro positions, 0 (A) to 1 (B). Runtime only: every slot starts at 0. */
  readonly pos: number[] = Array.from({ length: MACRO_SLOTS }, () => 0);
  /** Set by the Perform panel, so a macro slider follows MIDI in place. */
  onPosition: (slot: number, m: number) => void = () => {};

  constructor(app: App) {
    this.app = app;
  }

  /** Move macro `slot` to position m (0 is A, 1 is B), applying every target together. */
  move(slot: number, m: number, source: "midi" | "ui" = "ui") {
    const macro = this.app.song.macros[slot];
    const pairs = macro ? macroValues(macro, m, this.app.song) : null;
    if (!pairs) return;
    this.pos[slot] = Math.max(0, Math.min(1, m));
    this.onPosition(slot, this.pos[slot]);
    this.app.moveParams(`macro:${slot}:${source}`, pairs, source);
  }

  /** Hand back the params this macro's screen slider wrote last, unless MIDI or another control moved them since. */
  release(slot: number) {
    this.app.overrides.release(`macro:${slot}:ui`);
  }

  /** Release whatever this macro holds, from the screen or MIDI (`ids` only, if given). */
  private releaseOwned(slot: number, ids?: number[]) {
    for (const source of ["ui", "midi"]) this.app.overrides.release(`macro:${slot}:${source}`, ids);
  }

  /** The value the web knows for a param: its held override, or the song's base value. */
  heldOrBase(id: number): number {
    const held = this.app.overrides.value(id);
    if (held !== undefined) return held;
    const p = paramForId(id, this.app.song);
    return p ? baseOf(this.app.song, p) : 0;
  }

  /** Set one end of every target from what the web knows now. Moves and sends nothing. */
  capture(slot: number, end: "a" | "b") {
    const macro = this.app.song.macros[slot];
    if (!macro) return;
    this.app.edit((song) => { for (const t of song.macros[slot]!.targets) t[end] = clampToSpec(t.id, this.heldOrBase(t.id)); });
    this.app.say(t("Captured {end} for {macro}.", { end: end.toUpperCase(), macro: macro.name }));
  }

  /** Create a macro in the first empty slot, with its first target. Returns the slot, or -1. */
  create(firstTarget: number): number {
    const slot = this.app.song.macros.findIndex((m) => !m);
    if (slot < 0) { this.app.say(t("All {n} macro slots are in use.", { n: MACRO_SLOTS })); return -1; }
    const v = clampToSpec(firstTarget, this.heldOrBase(firstTarget));
    const macro: Macro = { name: `macro ${slot + 1}`, targets: [{ id: firstTarget, a: v, b: v }] };
    this.app.edit((song) => { song.macros[slot] = macro; });
    this.pos[slot] = 0;
    return slot;
  }

  addTarget(slot: number, id: number) {
    const macro = this.app.song.macros[slot];
    if (!macro || macro.targets.some((t) => t.id === id)) return;
    if (macro.targets.length >= MACRO_TARGETS) return this.app.say(t("A macro has at most {n} targets.", { n: MACRO_TARGETS }));
    const v = clampToSpec(id, this.heldOrBase(id));
    this.app.edit((song) => { song.macros[slot]!.targets.push({ id, a: v, b: v }); });
  }

  /** Remove a target. Its override goes only if this macro wrote it last. The last target deletes the macro. */
  removeTarget(slot: number, id: number) {
    const macro = this.app.song.macros[slot];
    if (!macro) return;
    if (macro.targets.length <= 1) return this.remove(slot);
    this.releaseOwned(slot, [id]);
    this.app.edit((song) => { const m = song.macros[slot]!; m.targets = m.targets.filter((t) => t.id !== id); });
  }

  remove(slot: number) {
    this.releaseOwned(slot);
    this.pos[slot] = 0;
    this.app.edit((song) => { song.macros[slot] = null; });
  }

  rename(slot: number, name: string) {
    const n = name.trim().slice(0, 24);
    if (!this.app.song.macros[slot] || !n) return;
    this.app.edit((song) => { song.macros[slot]!.name = n; });
  }
}
