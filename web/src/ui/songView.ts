// The song view: the order list as coloured blocks along time, each with its
// pattern's note density, the playhead, and the song lanes drawn underneath. Click a block to
// select that order entry.
import type { App } from "../app/app.ts";
import { paramLabel } from "../app/live.ts";
import { ROWS, cellIndex } from "../model/song.ts";
import { patternRows } from "../model/patternRows.ts";
import { h } from "./dom.ts";
import { patternColourIndex, resolvedChannelColours } from "./colours.ts";
import { t } from "./i18n.ts";

const BLOCK_H = 92, LANE_H = 46, TOP = 22, MIN_W = 36, PAD = 12;

export class SongView {
  readonly el = h("div", { class: "song-view hidden" });
  private canvas = h("canvas", { class: "song-canvas" });
  private hint = h("p", { class: "hint" }, t("Click a block to edit that entry's pattern. Song lanes are edited in the Automation panel (Move)."));
  private colours: string[] = [];
  private theme = "";
  /** Notes per four rows of each pattern, worked out once per draw. */
  private density = new Map<number, number[]>();

  private app: App;
  constructor(app: App) {
    this.app = app;
    this.el.append(h("div", { class: "song-scroll" }, this.canvas), this.hint);
    this.canvas.addEventListener("click", (e) => {
      const r = this.canvas.getBoundingClientRect();
      const i = Math.floor((e.clientX - r.left - PAD) / this.blockW());
      if (i >= 0 && i < app.song.order.length && e.clientY - r.top < TOP + BLOCK_H) app.selectOrder(i);
    });
    new ResizeObserver(() => this.draw()).observe(this.el);
  }

  private blockW() {
    const n = this.app.song.order.length;
    return Math.max(MIN_W, (this.el.clientWidth - 2 * PAD) / n);
  }

  private bins(p: number): number[] {
    const got = this.density.get(p);
    if (got) return got;
    const pat = this.app.song.patterns[p];
    const n = this.app.channels;
    const bins = Array.from({ length: Math.ceil(patternRows(pat) / 4) }, (_, b) => {
      let c = 0;
      for (let row = b * 4; row < Math.min(b * 4 + 4, patternRows(pat)); row++) for (let ch = 0; ch < n; ch++) {
        const note = pat?.cells[cellIndex(row, ch, n)]?.note ?? 0;
        if (note >= 1 && note <= 127) c++;
      }
      return c;
    });
    this.density.set(p, bins);
    return bins;
  }

  draw() {
    if (this.el.classList.contains("hidden")) return;
    const app = this.app, song = app.song;
    this.density.clear();
    const theme = document.documentElement.dataset.theme ?? "";
    if (theme !== this.theme || !this.colours.length) { this.theme = theme; this.colours = resolvedChannelColours(); }
    const cs = getComputedStyle(this.el);
    const v = (n: string) => cs.getPropertyValue(n).trim();
    const bw = this.blockW();
    const lanes = song.songLanes;
    const W = Math.ceil(PAD * 2 + bw * song.order.length), H = TOP + BLOCK_H + 16 + lanes.length * LANE_H + 8;
    const dpr = window.devicePixelRatio || 1;
    if (this.canvas.width !== W * dpr || this.canvas.height !== H * dpr) {
      this.canvas.width = W * dpr; this.canvas.height = H * dpr;
      this.canvas.style.width = `${W}px`; this.canvas.style.height = `${H}px`;
    }
    const g = this.canvas.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.font = `10px ${v("--mono") || "monospace"}`;
    g.textBaseline = "middle";
    const maxBin = Math.max(1, ...song.order.flatMap((p) => this.bins(p)));
    const st = app.status;

    song.order.forEach((p, i) => {
      const x = PAD + i * bw, pat = song.patterns[p];
      const c = this.colours[patternColourIndex(pat?.name ?? "", p)];
      g.globalAlpha = 0.18; g.fillStyle = c; g.fillRect(x + 1, TOP, bw - 2, BLOCK_H);
      g.globalAlpha = 1; g.fillRect(x + 1, TOP, bw - 2, 3);
      const bins = this.bins(p), bwBin = (bw - 6) / bins.length;
      g.globalAlpha = 0.75;
      bins.forEach((n, b) => { const hh = (n / maxBin) * (BLOCK_H - 30); g.fillRect(x + 3 + b * bwBin, TOP + BLOCK_H - 4 - hh, Math.max(1, bwBin - 1), hh); });
      g.globalAlpha = 1;
      // Bar numbers above, every fourth entry when they are narrow.
      if (bw >= 60 || i % 4 === 0) { g.fillStyle = v("--muted"); g.fillText(String(i).padStart(2, "0"), x + 3, TOP - 9); }
      if (bw >= 44) {
        g.fillStyle = v("--text");
        g.save(); g.beginPath(); g.rect(x + 2, TOP + 4, bw - 4, 18); g.clip();
        g.fillText(`${pat?.name ?? "?"}`, x + 4, TOP + 13);
        g.restore();
      }
      if (i === app.orderIndex) { g.strokeStyle = v("--accent"); g.lineWidth = 1.5; g.strokeRect(x + 1.5, TOP + 0.5, bw - 3, BLOCK_H - 1); }
    });

    // Song lanes: one strip each, read only.
    const total = song.order.length * ROWS;
    // Every block has the same width, whatever the length of its pattern.
    const inBlock = (pos: number) => (pos % ROWS) / patternRows(song.patterns[song.order[Math.floor(pos / ROWS)]]);
    const xOf = (pos: number) => PAD + (Math.floor(pos / ROWS) + inBlock(pos)) * bw;
    lanes.forEach((lane, li) => {
      const y0 = TOP + BLOCK_H + 16 + li * LANE_H, hh = LANE_H - 14;
      g.fillStyle = v("--bg"); g.fillRect(PAD, y0, W - 2 * PAD, hh);
      g.fillStyle = v("--c-fx"); g.fillText(paramLabel(app, lane.target), PAD + 2, y0 + hh + 7);
      const pts = lane.points.filter((pt) => pt.pos < total && inBlock(pt.pos) < 1);
      if (!pts.length) return;
      g.strokeStyle = v("--c-fx"); g.lineWidth = 1.5; g.beginPath();
      const yOf = (val: number) => y0 + hh - val * hh;
      g.moveTo(xOf(pts[0].pos), yOf(pts[0].value));
      for (let k = 1; k < pts.length; k++) {
        if (!lane.interp) g.lineTo(xOf(pts[k].pos), yOf(pts[k - 1].value));
        g.lineTo(xOf(pts[k].pos), yOf(pts[k].value));
      }
      g.lineTo(xOf(total), yOf(pts[pts.length - 1].value));
      g.stroke();
    });

    // The playhead, while playing.
    if (st?.playing) {
      const x = xOf(st.orderIndex * ROWS + st.row);
      g.strokeStyle = v("--accent"); g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, TOP - 4); g.lineTo(x, H - 4); g.stroke();
    }
  }
}
