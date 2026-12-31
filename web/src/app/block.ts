// Copy, cut, paste, clear, lock and transpose.
import { cellIndex, emptyCell, isLocked, type Cell } from "../model/song.ts";
import { t } from "../ui/i18n.ts";
import type { App } from "./app.ts";

/** Edits of the selected block, or of the cursor cell when nothing is selected. */
export class BlockEdits {
  private app: App;
  private clipboard: { rows: number; chs: number; cells: Cell[] } | null = null;

  constructor(app: App) {
    this.app = app;
  }

  /** The copied cells, so that a slot edit can renumber their instruments. */
  get copied(): readonly Cell[] { return this.clipboard?.cells ?? []; }

  copy(cut = false) {
    const reg = this.app.regionOrCursor();
    const cells: Cell[] = [];
    this.app.forRegion(reg, (c) => cells.push({ ...c, flags: 0 }));
    this.clipboard = { rows: reg.row1 - reg.row0 + 1, chs: Math.min(reg.ch1, this.app.channels - 1) - reg.ch0 + 1, cells };
    if (cut) this.app.edit(() => this.app.forRegion(reg, (c, r, ch) => {
      if (!isLocked(c)) this.app.pattern.cells[cellIndex(r, ch, this.app.channels)] = emptyCell();
    }));
    this.app.say(cut ? t("Cut {n} cells.", { n: cells.length }) : t("Copied {n} cells.", { n: cells.length }));
  }

  paste() {
    const cb = this.clipboard;
    if (!cb) return;
    this.app.edit(() => {
      for (let r = 0; r < cb.rows; r++) for (let c = 0; c < cb.chs; c++) {
        const row = this.app.cursor.row + r, ch = this.app.cursor.ch + c;
        if (row >= this.app.rows || ch >= this.app.channels) continue;
        const i = cellIndex(row, ch, this.app.channels);
        if (isLocked(this.app.pattern.cells[i])) continue;
        const cell = { ...cb.cells[r * cb.chs + c] };
        // Copied in a song with more slots: keep the channel's instrument, as loading a file does.
        if (cell.inst > this.app.instruments) cell.inst = 0;
        this.app.pattern.cells[i] = cell;
      }
    });
  }

  clear() {
    const reg = this.app.regionOrCursor();
    this.app.edit(() => this.app.forRegion(reg, (c, r, ch) => {
      if (!isLocked(c)) this.app.pattern.cells[cellIndex(r, ch, this.app.channels)] = emptyCell();
    }));
  }

  toggleLock() {
    const reg = this.app.regionOrCursor();
    let anyUnlocked = false;
    this.app.forRegion(reg, (c) => { if (!isLocked(c)) anyUnlocked = true; });
    this.app.edit(() => this.app.forRegion(reg, (c) => { c.flags = anyUnlocked ? c.flags | 1 : c.flags & ~1; }));
    this.app.say(anyUnlocked ? t("Locked.") : t("Unlocked."));
  }

  transpose(semitones: number) {
    const reg = this.app.regionOrCursor();
    this.app.edit(() => this.app.forRegion(reg, (c) => {
      if (isLocked(c) || c.note < 1 || c.note > 127) return;
      c.note = Math.max(1, Math.min(127, c.note + semitones));
    }));
  }
}
