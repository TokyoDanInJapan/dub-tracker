// Canvas pattern grid. The cursor row stays in the centre, as in ProTracker, or the pattern stops at the view's ends. In the vertical layout
// the rows run down the screen and the channels are columns. In the horizontal layout the rows run
// across the screen and the channels are lanes, with each cell's fields stacked on three lines.
import { BLOB } from "../contract.gen.ts";
import type { App } from "../app/app.ts";
import { chordLabel, noteName } from "../model/music.ts";
import { isSongChord, songChordLabel } from "../model/songChords.ts";
import { cellIndex, isLocked, type Cell } from "../model/song.ts";
import { t } from "./i18n.ts";
import { resolvedChannelColours } from "./colours.ts";

// Sub-column layout inside one channel: [charOffset, width] per field.
export const FIELD_LAYOUT: [number, number][] = [
  [0, 3], // 0 note
  [4, 1], [5, 1], // 1-2 instrument (decimal)
  [7, 1], [8, 1], // 3-4 volume (decimal)
  [10, 2], // 5 chord
  [13, 1], [14, 1], // 6-7 probability (decimal)
  [16, 1], [17, 1], [18, 1], // 8-10 fx1
  [20, 1], [21, 1], [22, 1], // 11-13 fx2
];
/** The name of each field, as the Cell panel shows it. */
export const FIELD_NAMES = [t("note"), t("instrument"), t("instrument"), t("volume"), t("volume"), t("chord"), t("probability"),
  t("probability"), t("fx1 command"), t("fx1 param"), t("fx1 param"), t("fx2 command"), t("fx2 param"), t("fx2 param")];
/** The horizontal layout's cell: [line, charOffset, width] per field, on three lines of up to 8 characters. */
export const FIELD_LAYOUT_H: [number, number, number][] = [
  [0, 0, 3], // 0 note
  [0, 4, 1], [0, 5, 1], // 1-2 instrument
  [1, 0, 1], [1, 1, 1], // 3-4 volume
  [1, 3, 2], // 5 chord
  [1, 6, 1], [1, 7, 1], // 6-7 probability
  [2, 0, 1], [2, 1, 1], [2, 2, 1], // 8-10 fx1
  [2, 4, 1], [2, 5, 1], [2, 6, 1], // 11-13 fx2
];
const H_CELL_CHARS = 8;
/** Space between horizontal cells, in characters, and above and below each lane's lines, in pixels. */
const H_GAP = 1.5;
const H_LANE_PAD = 4;
const H_LINES = 3;
const CH_CHARS = 23;
const CH_GAP = 2;
const ROWNUM_CHARS = 3;
/** Grid font sizes the zoom steps through, in CSS pixels. */
export const ZOOM_MIN = 8, ZOOM_MAX = 24;
const ZOOM_KEY = "dubtracker.gridZoom";
/** Height of the horizontal scrollbar strip at the bottom of the grid. */
const BAR_H = 10;
/** How long a finger rests on the grid to start a selection, and how far it moves to start a drag. */
const LONG_PRESS_MS = 450, DRAG_PX = 8;

export interface Theme {
  bg: string; bgBeat: string; bgBar: string; text: string; dim: string; rownum: string;
  note: string; inst: string; vol: string; chord: string; prob: string; fx: string;
  ghost: string; ghostBg: string; cursorRow: string; cursor: string; playRow: string; sel: string; lock: string; sep: string;
}

function readTheme(el: HTMLElement): Theme {
  const cs = getComputedStyle(el);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    bg: v("--grid-bg"), bgBeat: v("--grid-beat"), bgBar: v("--grid-bar"), text: v("--text"), dim: v("--grid-dim"),
    rownum: v("--grid-rownum"), note: v("--c-note"), inst: v("--c-inst"), vol: v("--c-vol"), chord: v("--c-chord"),
    prob: v("--c-prob"), fx: v("--c-fx"), ghost: v("--c-ghost"), ghostBg: v("--c-ghost-bg"), cursorRow: v("--cursor-row"),
    cursor: v("--cursor"), playRow: v("--play-row"), sel: v("--sel"), lock: v("--lock"), sep: v("--grid-sep"),
  };
}

export class Grid {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private app: App;
  private charW = 8;
  /** Height of one text line. A vertical row is one line, and a horizontal cell is three. */
  private rowH = 18;
  private fontPx = 13;
  private theme: Theme;
  /** Channel colours, resolved from the theme. */
  private chColours: string[] = [];

  private dragging = false;
  /**
   * Scroll across the channels in CSS pixels: sideways in the vertical layout, downwards in the
   * horizontal one. It follows the cursor when the cursor changes channel.
   */
  private chScroll = 0;
  /** Font size set by the user, or null to fit the view (11 to 14 px). */
  zoom: number | null = null;
  /** The cursor channel the scroll last followed, so free scrolling is not undone on redraw. */
  private followed = -1;
  /** The layout and view size the scroll last followed. */
  private viewKey = "";
  private wheelRows = 0;
  private wheelZoom = 0;
  private barDrag: { at: number; scroll: number } | null = null;
  /** A Space-drag in progress: where it started, with the scroll and cursor row at that moment. */
  private pan: { x: number; y: number; scroll: number; row: number } | null = null;
  private spaceShown = false;
  /** Fingers on the grid, by pointer id. */
  private touches = new Map<number, { x: number; y: number }>();
  /** What the fingers are doing: a press that may become a tap, a drag along one axis, a selection or a pinch. */
  private touch: { kind: "press" | "select" | "done" } | { kind: "rows" | "channels"; from: number } | { kind: "pinch"; gap: number; font: number } | null = null;
  private pressTimer = 0;
  private cssW = 200;
  private cssH = 200;

  constructor(app: App, canvas: HTMLCanvasElement) {
    this.app = app;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.theme = readTheme(canvas);
    this.chColours = resolvedChannelColours(canvas);
    new ResizeObserver(() => this.draw()).observe(canvas.parentElement!);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.reloadTheme());
    try {
      const z = Number(localStorage.getItem(ZOOM_KEY));
      if (z >= ZOOM_MIN && z <= ZOOM_MAX) this.zoom = z;
    } catch { /* storage blocked */ }
    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") return this.touchDown(e);
      if (this.app.spaceHeld && e.button === 0) return this.startPan(e);
      this.pointer(e, true);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return this.touchMove(e);
      if (this.pan) return this.dragPan(e);
      if (this.barDrag) return this.dragBar(e);
      if (this.dragging) this.pointer(e, false);
      else this.hover(e);
    });
    canvas.addEventListener("pointercancel", (e) => this.touchUp(e, false));
    canvas.addEventListener("contextmenu", (e) => { if (this.touch) e.preventDefault(); });
    window.addEventListener("pointerup", (e) => {
      if (e.pointerType === "touch") return this.touchUp(e, true);
      const was = this.barDrag || this.pan;
      this.dragging = false;
      this.barDrag = null;
      this.pan = null;
      if (was) this.hover(e);
    });
    canvas.addEventListener("wheel", (e) => this.wheel(e), { passive: false });
  }

  // ------------------------------------------------------------------ geometry
  // "Along" is the time axis (down in the vertical layout, across in the horizontal one), and
  // "across" is the channel axis.

  private get horiz() { return this.app.horizontal; }
  /** The size of one row along the time axis. */
  private get rowSize() { return this.horiz ? (H_CELL_CHARS + H_GAP) * this.charW : this.rowH; }
  /** The size of one channel across the time axis: a column's width, or a lane's height. */
  get channelSize() { return this.horiz ? H_LINES * this.rowH + H_LANE_PAD : (CH_CHARS + CH_GAP) * this.charW; }
  /** Where the channels start: after the row-number gutter on the left, or the row-number strip at the top. */
  private get chStart() { return this.horiz ? this.rowH + 2 : (ROWNUM_CHARS + 1) * this.charW; }
  /** The song's channel count. */
  private get channels() { return this.app.channels; }
  private get contentLen() { return this.chStart + this.channels * this.channelSize + (this.horiz ? 2 : this.charW); }
  /** The view's length across the channels. */
  private get crossLen() { return this.horiz ? this.cssH : this.cssW; }
  /** Channel position on screen, after scrolling: x in the vertical layout, y in the horizontal one. */
  channelPos(ch: number) { return this.chStart + ch * this.channelSize - this.chScroll; }
  /** The cursor row's position along the time axis: the middle of the view, on a row boundary. */
  private get centre() {
    const len = this.horiz ? this.cssW : this.cssH;
    return Math.floor(len / 2 / this.rowSize) * this.rowSize;
  }
  /**
   * The cursor row's position along the time axis. Centred, as in ProTracker, when
   * the app asks for it. Otherwise the pattern stops at the view's ends: row 00 sits at the start
   * while the cursor is near it, and the last row at the end, with the cursor centred in between.
   */
  private get cursorPos() {
    const mid = this.centre;
    if (this.app.centreCursor) return mid;
    // The channel scrollbar takes the far end of the time axis, so the last row ends before it.
    const len = (this.horiz ? this.cssW : this.cssH) - BAR_H, rs = this.rowSize, cur = this.app.cursor.row;
    if (this.app.rows * rs <= len) return cur * rs;
    return Math.max(Math.min(mid, cur * rs), Math.floor((len - (this.app.rows - cur) * rs) / rs) * rs);
  }
  private rowPos(row: number) { return this.cursorPos + (row - this.app.cursor.row) * this.rowSize; }

  /** Space-drag: the grid follows the pointer, through the rows and across the channels. */
  private startPan(e: PointerEvent) {
    this.pan = { x: e.clientX, y: e.clientY, scroll: this.chScroll, row: this.app.cursor.row };
    this.canvas.setPointerCapture(e.pointerId);
    this.canvas.style.cursor = "grabbing";
    this.app.spaceUsed = true;
  }

  private dragPan(e: PointerEvent) {
    const p = this.pan!;
    const along = this.horiz ? e.clientX - p.x : e.clientY - p.y;
    const across = this.horiz ? e.clientY - p.y : e.clientX - p.x;
    this.chScroll = p.scroll - across;
    const row = Math.max(0, Math.min(this.app.rows - 1, p.row - Math.round(along / this.rowSize)));
    this.app.cursor = { ...this.app.cursor, row };
    this.app.changed();
  }

  // ------------------------------------------------------------------ touch
  // A tap moves the cursor. A drag scrolls the rows or the channels, whichever way it starts. A
  // long press starts a selection, and two fingers zoom.

  private touchDown(e: PointerEvent) {
    e.preventDefault();
    // Without the mouse's default action, a focused control would keep its focus.
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.canvas.setPointerCapture(e.pointerId);
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    clearTimeout(this.pressTimer);
    if (this.touches.size === 2) { this.touch = { kind: "pinch", gap: this.touchGap(), font: this.fontPx }; return; }
    if (this.touches.size > 2) { this.touch = { kind: "done" }; return; }
    this.touch = { kind: "press" };
    this.pressTimer = window.setTimeout(() => {
      this.touch = { kind: "select" };
      this.pointer(e, true, false);
      this.app.selAnchor = { row: this.app.cursor.row, ch: this.app.cursor.ch };
      this.app.changed();
    }, LONG_PRESS_MS);
  }

  private touchMove(e: PointerEvent): void {
    const start = this.touches.get(e.pointerId), touch = this.touch;
    if (!start || !touch) return;
    if (touch.kind === "pinch") {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const px = Math.round(touch.font * (this.touchGap() / Math.max(1, touch.gap)));
      if (px !== this.fontPx) this.setZoom(px);
      return;
    }
    if (touch.kind === "select") return this.pointer(e, false, false);
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (touch.kind === "press") {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      clearTimeout(this.pressTimer);
      const alongRows = Math.abs(dy) > Math.abs(dx) !== this.horiz;
      this.touch = alongRows ? { kind: "rows", from: this.scrollRow(this.app.cursor.row) } : { kind: "channels", from: this.chScroll };
      this.app.selAnchor = null;
      return this.touchMove(e);
    }
    if (touch.kind === "channels") {
      this.chScroll = touch.from - (this.horiz ? dy : dx);
      this.app.changed();
    } else if (touch.kind === "rows" && !(this.app.follow && this.app.status?.playing)) {
      // While the cursor follows the playhead, the playhead moves the rows.
      const row = this.scrollRow(touch.from - Math.round((this.horiz ? dx : dy) / this.rowSize));
      if (row !== this.app.cursor.row) { this.app.cursor = { ...this.app.cursor, row }; this.app.changed(); }
    }
  }

  private touchUp(e: PointerEvent, lifted: boolean) {
    if (!this.touches.delete(e.pointerId)) return;
    clearTimeout(this.pressTimer);
    if (lifted && this.touch?.kind === "press") this.pointer(e, true, false);
    this.dragging = false;
    // After a pinch, the finger that is still down does nothing.
    this.touch = this.touches.size ? { kind: "done" } : null;
  }

  private touchGap() {
    const [a, b] = [...this.touches.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /** The nearest cursor row at which the grid scrolls, so that a drag moves it at once, not only once the cursor is past the middle. */
  private scrollRow(row: number) {
    const last = this.app.rows - 1;
    if (this.app.centreCursor) return Math.max(0, Math.min(last, row));
    const fits = Math.floor(((this.horiz ? this.cssW : this.cssH) - BAR_H) / this.rowSize), mid = this.centre / this.rowSize;
    if (this.app.rows <= fits) return this.app.cursor.row;
    return Math.max(mid, Math.min(last, this.app.rows - fits + mid, row));
  }

  /**
   * Ctrl, Space held or a trackpad pinch zooms. Shift scrolls across the channels. A sideways swipe
   * scrolls the channels in the vertical layout and moves through the rows in the horizontal one.
   * Otherwise the wheel moves through the rows; Alt moves a beat at a time.
   */
  private wheel(e: WheelEvent) {
    e.preventDefault();
    const px = (d: number) => (e.deltaMode === 1 ? d * 33 : e.deltaMode === 2 ? d * 400 : d);
    if (e.ctrlKey || e.metaKey || this.app.spaceHeld) {
      if (this.app.spaceHeld) this.app.spaceUsed = true;
      this.wheelZoom -= px(e.deltaY);
      const steps = Math.trunc(this.wheelZoom / 40);
      if (steps) { this.wheelZoom -= steps * 40; this.setZoom(this.fontPx + steps); }
      return;
    }
    const dx = px(e.deltaX), dy = px(e.deltaY);
    if (e.shiftKey) return this.scrollBy(dy || dx);
    const sideways = Math.abs(dx) > Math.abs(dy);
    if (sideways && !this.horiz) return this.scrollBy(dx);
    // About 3 rows per mouse-wheel notch (100 px), and smooth on a trackpad.
    const PX_PER_ROW = 33;
    this.wheelRows += sideways ? dx : dy;
    const rows = Math.trunc(this.wheelRows / PX_PER_ROW);
    if (!rows) return;
    this.wheelRows -= rows * PX_PER_ROW;
    this.app.moveCursor(rows * (e.altKey ? 4 : 1), 0);
  }

  /** Scroll across the channels by `d` CSS pixels, without moving the cursor. */
  scrollBy(d: number) {
    this.chScroll += d;
    this.app.changed(); // redraws the grid and the channel headers together
  }

  /** Rereads the colours from CSS, after a theme change or a change of perform mode, and redraws. */
  reloadTheme() {
    this.theme = readTheme(this.canvas);
    this.chColours = resolvedChannelColours(this.canvas);
    this.draw();
  }

  /** Set the grid font size, or null to fit the view. Kept in this browser. */
  setZoom(px: number | null) {
    this.zoom = px === null ? null : Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(px)));
    try {
      if (this.zoom === null) localStorage.removeItem(ZOOM_KEY);
      else localStorage.setItem(ZOOM_KEY, String(this.zoom));
    } catch { /* storage blocked */ }
    this.followed = -1; // bring the cursor back into view at the new size
    this.app.changed();
  }

  get fontSize() { return this.fontPx; }

  /** The channel scrollbar: along the bottom in the vertical layout, down the right in the horizontal one. */
  private barGeometry() {
    const content = this.contentLen, view = this.crossLen;
    if (content <= view) return null;
    const len = Math.max(30, (view * view) / content);
    const pos = (this.chScroll / (content - view)) * (view - len);
    return { pos, len, track: view - len, range: content - view };
  }

  private onBar(x: number, y: number) { return this.horiz ? x >= this.cssW - BAR_H : y >= this.cssH - BAR_H; }

  /** The pointer over the scrollbar: a hand on the thumb, a pointer on the track; text elsewhere. */
  private hover(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const bar = this.barGeometry();
    const at = this.horiz ? y : x;
    const cursor = this.app.spaceHeld ? "grab"
      : !bar || !this.onBar(x, y) ? "" : at >= bar.pos && at <= bar.pos + bar.len ? "grab" : "pointer";
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }

  private dragBar(e: PointerEvent) {
    const bar = this.barGeometry();
    if (!bar || !this.barDrag) return;
    this.chScroll = this.barDrag.scroll + (((this.horiz ? e.clientY : e.clientX) - this.barDrag.at) / bar.track) * bar.range;
    this.app.changed();
  }

  /** The field under a point, given relative to the cell's top-left corner. */
  private fieldAt(dx: number, dy: number): number {
    let field = 0;
    if (!this.horiz) {
      const c = dx / this.charW;
      FIELD_LAYOUT.forEach(([o, w], i) => { if (c >= o - 0.5 && c < o + w + 0.5) field = i; });
      return field;
    }
    const line = Math.max(0, Math.min(H_LINES - 1, Math.floor((dy - H_LANE_PAD / 2) / this.rowH)));
    const c = dx / this.charW - H_GAP / 2;
    let best = Infinity;
    FIELD_LAYOUT_H.forEach(([l, o, w], i) => {
      if (l !== line) return;
      const dist = c < o ? o - c : c > o + w ? c - o - w : 0;
      if (dist < best) { best = dist; field = i; }
    });
    return field;
  }

  private pointer(e: PointerEvent, down: boolean, useBar = true) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const bar = this.barGeometry();
    if (useBar && down && bar && this.onBar(x, y)) {
      // The scrollbar: grab the thumb, or page towards a click on the track.
      const at = this.horiz ? y : x;
      if (at < bar.pos || at > bar.pos + bar.len) this.chScroll += (at < bar.pos ? -1 : 1) * this.crossLen * 0.8;
      this.barDrag = { at: this.horiz ? e.clientY : e.clientX, scroll: this.chScroll };
      this.canvas.style.cursor = "grabbing";
      this.app.changed();
      return;
    }
    const [along, across] = this.horiz ? [x, y] : [y, x];
    const row = this.app.cursor.row + Math.floor((along - this.cursorPos) / this.rowSize);
    if (row < 0 || row >= this.app.rows) return;
    if (across < this.chStart) return;
    const ch = Math.floor((across - this.channelPos(0)) / this.channelSize);
    if (ch < 0 || ch >= this.channels) return;
    const field = this.horiz ? this.fieldAt(x - this.rowPos(row), y - this.channelPos(ch)) : this.fieldAt(x - this.channelPos(ch), 0);
    if (down) {
      this.dragging = true;
      if (e.shiftKey) this.app.selAnchor ??= { row: this.app.cursor.row, ch: this.app.cursor.ch };
      else this.app.selAnchor = null;
    } else {
      this.app.selAnchor ??= { row: this.app.cursor.row, ch: this.app.cursor.ch };
    }
    this.app.cursor = { row, ch, field };
    this.app.changed();
  }

  // ------------------------------------------------------------------ drawing

  draw() {
    const parent = this.canvas.parentElement!;
    const dpr = window.devicePixelRatio || 1;
    const cssW = Math.max(parent.clientWidth, 200);
    const cssH = Math.max(parent.clientHeight, 200);
    if (this.canvas.width !== Math.round(cssW * dpr) || this.canvas.height !== Math.round(cssH * dpr)) {
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
      this.canvas.style.width = `${cssW}px`;
      this.canvas.style.height = `${cssH}px`;
    }
    this.cssW = cssW;
    this.cssH = cssH;
    // Show the hand while Space is held, and put the pointer back when it is released.
    if (this.app.spaceHeld !== this.spaceShown && !this.pan) {
      this.spaceShown = this.app.spaceHeld;
      this.canvas.style.cursor = this.spaceShown ? "grab" : "";
    }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The user's zoom, or a font that fits as many channels as it can at 11 to 14 px (9 to 14 px
    // in the horizontal layout, whose lanes are three lines tall). More channels than fit scroll.
    const lineScale = this.horiz ? 1.3 : 1.45;
    const n = this.channels;
    const fit = this.horiz
      ? Math.floor((cssH - n * H_LANE_PAD - 4) / (1 + n * H_LINES) / lineScale)
      : Math.floor(cssW / (ROWNUM_CHARS + 1 + n * (CH_CHARS + CH_GAP)) / 0.6);
    this.fontPx = this.zoom ?? Math.max(this.horiz ? 9 : 11, Math.min(14, fit));
    g.font = `${this.fontPx}px "JetBrains Mono", "IBM Plex Mono", ui-monospace, monospace`;
    this.charW = g.measureText("0").width;
    this.rowH = Math.round(this.fontPx * lineScale);
    // When the cursor changes channel (or the layout, size or channel count changes), bring it
    // fully into view. Otherwise leave the scroll where the user put it.
    const key = `${this.horiz}:${this.crossLen}:${n}`;
    if (this.app.cursor.ch !== this.followed || key !== this.viewKey) {
      const start = this.chStart + this.app.cursor.ch * this.channelSize;
      if (start - this.chScroll < this.chStart) this.chScroll = start - this.chStart;
      if (start + this.channelSize - this.chScroll > this.crossLen) this.chScroll = start + this.channelSize - this.crossLen;
      this.followed = this.app.cursor.ch;
      this.viewKey = key;
    }
    this.chScroll = Math.max(0, Math.min(Math.max(0, this.contentLen - this.crossLen), this.chScroll));
    g.fillStyle = this.theme.bg;
    g.fillRect(0, 0, cssW, cssH);
    g.textBaseline = "middle";
    if (this.horiz) this.drawHorizontal();
    else this.drawVertical();
    // The channel scrollbar, when the channels do not all fit.
    const bar = this.barGeometry();
    if (bar) {
      const t = this.theme;
      g.fillStyle = t.bgBar;
      if (this.horiz) g.fillRect(cssW - BAR_H, 0, BAR_H, cssH);
      else g.fillRect(0, cssH - BAR_H, cssW, BAR_H);
      g.fillStyle = t.rownum;
      if (this.horiz) g.fillRect(cssW - BAR_H + 2, bar.pos + 1, BAR_H - 4, bar.len - 2);
      else g.fillRect(bar.pos + 1, cssH - BAR_H + 2, bar.len - 2, BAR_H - 4);
    }
  }

  private rowBg(row: number) {
    const t = this.theme;
    return row % 16 === 0 ? t.bgBar : row % 4 === 0 ? t.bgBeat : t.bg;
  }

  /**
   * For each channel and row, the row of the event (a note or a note off) that the row follows, or
   * -1 before the first. It shows the spacing between events, not how long a note sounds: gates,
   * envelopes and chance decide that.
   */
  private eventSpans(): Int16Array {
    const pat = this.app.pattern, n = this.channels;
    const spans = new Int16Array(this.app.rows * n).fill(-1);
    for (let ch = 0; ch < n; ch++) {
      let at = -1;
      for (let row = 0; row < this.app.rows; row++) {
        const note = pat.cells[cellIndex(row, ch, n)].note;
        if (note === BLOB.noteOff) at = -1;
        else if (note >= 1 && note <= 127) at = row;
        spans[row * n + ch] = at;
      }
    }
    return spans;
  }

  /** The channel's colour strip, the faint event span and the volume bar behind one vertical cell. */
  private drawMarks(spans: Int16Array, row: number, ch: number, x: number, y: number) {
    const g = this.ctx, n = this.channels, cw = this.charW, colour = this.chColours[ch % this.chColours.length];
    const at = spans[row * n + ch];
    const cell = this.app.pattern.cells[cellIndex(row, ch, n)];
    g.fillStyle = colour;
    g.globalAlpha = 0.55;
    g.fillRect(x - cw * 0.5, y, 2, this.rowH);
    if (at >= 0) {
      g.globalAlpha = 0.07;
      g.fillRect(x - cw * 0.5 + 2, y, (CH_CHARS + 0.5) * cw - 2, this.rowH);
    }
    if (at === row) {
      g.globalAlpha = 1;
      g.fillRect(x - cw * 0.5, y, 3, this.rowH);
      const vol = cell.vol === BLOB.volumeEmpty ? 64 : cell.vol;
      const w = 2.5 * cw * (vol / 64);
      g.globalAlpha = 0.8;
      g.fillStyle = this.theme.vol;
      g.fillRect(x + (CH_CHARS - 0.2) * cw - w, y + this.rowH - 3, w, 2);
    }
    g.globalAlpha = 1;
  }

  private drawVertical() {
    const g = this.ctx, t = this.theme, app = this.app, cssW = this.cssW, cssH = this.cssH;
    const pat = app.pattern;
    const spans = this.eventSpans();
    const first = app.cursor.row - Math.ceil(this.cursorPos / this.rowH);
    const visible = Math.ceil(cssH / this.rowH) + 1;
    const reg = app.region();
    const st = app.status;
    const playing = st?.playing && st.pattern === app.editPattern;

    for (let i = 0; i < visible; i++) {
      const row = first + i;
      if (row < 0 || row >= this.app.rows) continue;
      const y = this.rowPos(row);
      // Row background
      g.fillStyle = this.rowBg(row);
      g.fillRect(0, y, cssW, this.rowH);
      if (playing && st!.row === row) {
        g.fillStyle = t.playRow;
        g.fillRect(0, y, cssW, this.rowH);
      }
      if (row === app.cursor.row) {
        g.fillStyle = t.cursorRow;
        g.fillRect(0, y, cssW, this.rowH);
      }
      const ty = y + this.rowH / 2 + 1;

      const n = this.channels;
      for (let ch = 0; ch < n; ch++) {
        const x = this.channelPos(ch);
        // Columns scrolled out of view are not drawn.
        if (x + this.channelSize < this.chStart || x - this.charW > cssW) continue;
        const i2 = cellIndex(row, ch, n);
        const cell = pat.cells[i2];
        const ghost = pat.ghosts[i2];
        if (reg && row >= reg.row0 && row <= reg.row1 && ch >= reg.ch0 && ch <= reg.ch1) {
          g.fillStyle = t.sel;
          g.fillRect(x - this.charW * 0.5, y, (CH_CHARS + 1) * this.charW, this.rowH);
        }
        this.drawMarks(spans, row, ch, x, y);
        if (isLocked(cell)) {
          g.fillStyle = t.lock;
          g.fillRect(x - this.charW * 0.75, y + 2, 2, this.rowH - 4);
        }
        if (ghost) {
          g.fillStyle = t.ghostBg;
          g.fillRect(x - this.charW * 0.3, y + 1, (CH_CHARS + 0.6) * this.charW, this.rowH - 2);
        }
        this.drawCell(ghost ?? cell, x, ty, ghost !== null);
        if (cell.micro !== 0 || cell.cond !== 0) {
          g.fillStyle = cell.cond !== 0 ? t.prob : t.inst;
          g.fillRect(x - this.charW * 0.45, y + 3, 3, 3);
        }
        // Channel separator
        g.fillStyle = t.sep;
        g.fillRect(x + (CH_CHARS + CH_GAP / 2) * this.charW - this.charW * 0.5, y, 1, this.rowH);
        // Cursor field
        if (row === app.cursor.row && ch === app.cursor.ch) {
          const [o, w] = FIELD_LAYOUT[app.cursor.field];
          g.strokeStyle = t.cursor;
          g.lineWidth = 1.5;
          g.strokeRect(x + o * this.charW - 1.5, y + 1.5, w * this.charW + 3, this.rowH - 3);
        }
      }
      // Fixed row-number gutter, drawn over any scrolled content.
      g.fillStyle = this.rowBg(row);
      g.fillRect(0, y, (ROWNUM_CHARS + 0.6) * this.charW, this.rowH);
      if (row === app.cursor.row) { g.fillStyle = t.cursorRow; g.fillRect(0, y, (ROWNUM_CHARS + 0.6) * this.charW, this.rowH); }
      g.fillStyle = row % 4 === 0 ? t.text : t.rownum;
      g.fillText(String(row).padStart(2, "0"), this.charW * 0.5, ty);
    }
  }

  private drawHorizontal() {
    const g = this.ctx, t = this.theme, app = this.app, cssW = this.cssW, cssH = this.cssH;
    const pat = app.pattern;
    const colW = this.rowSize, laneH = this.channelSize, lh = this.rowH, cw = this.charW;
    const first = app.cursor.row - Math.ceil(this.cursorPos / colW);
    const visible = Math.ceil(cssW / colW) + 1;
    const reg = app.region();
    const st = app.status;
    const playing = st?.playing && st.pattern === app.editPattern;
    const cellW = (H_CELL_CHARS + 0.6) * cw;
    const spans = this.eventSpans();

    for (let i = 0; i < visible; i++) {
      const row = first + i;
      if (row < 0 || row >= this.app.rows) continue;
      const x = this.rowPos(row);
      // Column background
      g.fillStyle = this.rowBg(row);
      g.fillRect(x, 0, colW, cssH);
      if (playing && st!.row === row) {
        g.fillStyle = t.playRow;
        g.fillRect(x, 0, colW, cssH);
      }
      if (row === app.cursor.row) {
        g.fillStyle = t.cursorRow;
        g.fillRect(x, 0, colW, cssH);
      }
      const cx = x + (H_GAP / 2) * cw;

      const n = this.channels;
      for (let ch = 0; ch < n; ch++) {
        const y = this.channelPos(ch);
        if (y + laneH < this.chStart || y > cssH) continue;
        const cy = y + H_LANE_PAD / 2;
        const i2 = cellIndex(row, ch, n);
        const cell = pat.cells[i2];
        const ghost = pat.ghosts[i2];
        if (reg && row >= reg.row0 && row <= reg.row1 && ch >= reg.ch0 && ch <= reg.ch1) {
          g.fillStyle = t.sel;
          g.fillRect(x, y, colW, laneH);
        }
        // The channel's colour along the lane, and the faint span after each event.
        const colour = this.chColours[ch % this.chColours.length], at = spans[row * n + ch];
        g.fillStyle = colour;
        g.globalAlpha = at === row ? 1 : 0.55;
        g.fillRect(x, y, colW, at === row ? 3 : 2);
        if (at >= 0) { g.globalAlpha = 0.07; g.fillRect(x, y + 2, colW, laneH - 3); }
        g.globalAlpha = 1;
        if (isLocked(cell)) {
          g.fillStyle = t.lock;
          g.fillRect(cx - cw * 0.55, cy + 2, 2, H_LINES * lh - 4);
        }
        if (ghost) {
          g.fillStyle = t.ghostBg;
          g.fillRect(cx - cw * 0.3, cy, cellW, H_LINES * lh);
        }
        this.drawCell(ghost ?? cell, cx, cy + lh / 2 + 1, ghost !== null);
        if (cell.micro !== 0 || cell.cond !== 0) {
          g.fillStyle = cell.cond !== 0 ? t.prob : t.inst;
          g.fillRect(cx - cw * 0.45, cy + 1, 3, 3);
        }
        // Cursor field
        if (row === app.cursor.row && ch === app.cursor.ch) {
          const [line, o, w] = FIELD_LAYOUT_H[app.cursor.field];
          g.strokeStyle = t.cursor;
          g.lineWidth = 1.5;
          g.strokeRect(cx + o * cw - 1.5, cy + line * lh + 1, w * cw + 3, lh - 2);
        }
      }
    }
    // Lane separators
    g.fillStyle = t.sep;
    for (let ch = 0; ch < this.channels; ch++) g.fillRect(0, this.channelPos(ch) + laneH - 1, cssW, 1);
    // Fixed row-number strip along the top, drawn over any scrolled content.
    g.fillStyle = t.bg;
    g.fillRect(0, 0, cssW, this.chStart);
    for (let i = 0; i < visible; i++) {
      const row = first + i;
      if (row < 0 || row >= this.app.rows) continue;
      const x = this.rowPos(row);
      g.fillStyle = this.rowBg(row);
      g.fillRect(x, 0, colW, this.chStart - 1);
      if (row === app.cursor.row) { g.fillStyle = t.cursorRow; g.fillRect(x, 0, colW, this.chStart - 1); }
      g.fillStyle = row % 4 === 0 ? t.text : t.rownum;
      g.fillText(String(row).padStart(2, "0"), x + (H_GAP / 2) * cw, lh / 2 + 1);
    }
    g.fillStyle = t.sep;
    g.fillRect(0, this.chStart - 1, cssW, 1);
  }

  /** Draws one cell with (x, y) at its first character, on its first line's text centre. */
  private drawCell(c: Cell, x: number, y: number, ghost: boolean) {
    const g = this.ctx;
    const t = this.theme;
    const cw = this.charW;
    const put = (s: string, field: number, color: string, empty: boolean) => {
      const [off, line] = this.horiz ? [FIELD_LAYOUT_H[field][1], FIELD_LAYOUT_H[field][0]] : [FIELD_LAYOUT[field][0], 0];
      g.fillStyle = ghost ? (empty ? t.dim : t.ghost) : empty ? t.dim : color;
      g.fillText(s, x + off * cw, y + line * this.rowH);
    };
    const dec2 = (v: number) => String(v).padStart(2, "0");
    put(noteName(c.note), 0, c.note === 254 ? t.prob : t.note, c.note === 0);
    put(c.inst ? dec2(c.inst) : "··", 1, t.inst, !c.inst);
    put(c.vol !== BLOB.volumeEmpty ? dec2(c.vol) : "··", 3, t.vol, c.vol === BLOB.volumeEmpty);
    // A song chord shows the start of its name. Song chord 0 has a chord byte of 0, so the flag decides.
    const song = isSongChord(c.flags);
    put(song ? songChordLabel(this.app.song.chords, c.chord) : c.chord ? chordLabel(c.chord) : "··", 5, t.chord, !song && !c.chord);
    put(c.prob !== BLOB.probAlways ? dec2(Math.min(99, c.prob)) : "··", 6, t.prob, c.prob === BLOB.probAlways);
    const fx = (cmd: number, p: number) => (cmd ? String.fromCharCode(cmd) + p.toString(16).toUpperCase().padStart(2, "0") : "···");
    put(fx(c.fx1c, c.fx1p), 8, t.fx, !c.fx1c);
    put(fx(c.fx2c, c.fx2p), 11, t.fx, !c.fx2c);
  }
}
