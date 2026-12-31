// Automation lanes: a drawable canvas panel, and recording of live moves into lanes.
import type { App } from "../app/app.ts";
import { paramLabel } from "../app/live.ts";
import { formatValue, fromNorm, toNorm } from "../model/music.ts";
import { G } from "../contract.gen.ts";
import { validDuckValue } from "../model/duck.ts";
import { automatableIds, globalId, isAutomatable, isEnumParam, isStepOnly, paramForId } from "../model/params.ts";
import { MAX_LANES, ROWS, newLane, type Lane, type Pattern, type Song } from "../model/song.ts";
import { MAX_SONG_LANES, MAX_SONG_POINTS, MAX_SONG_POINTS_TOTAL, removeSongPoint, setSongPoint, songLaneValueAt, totalSongPoints, type SongLane } from "../model/songLanes.ts";
import { entryStarts, locateRow, playedLane, songRows } from "../model/patternRows.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

const ROW_H = 8;
const GUTTER = 22;
/** Narrowest pattern-lane column. With many lanes the panel scrolls sideways. */
const MIN_COL = 80;

/** Value of a lane at a row for display: the point, or the interpolated/held value. */
export function laneValueAt(lane: Lane, row: number, rows: number = ROWS): { value: number | null; isPoint: boolean } {
  if (lane.points[row] !== null) return { value: lane.points[row], isPoint: true };
  let prev = -1, next = -1;
  for (let r = row - 1; r >= 0; r--) if (lane.points[r] !== null) { prev = r; break; }
  for (let r = row + 1; r < rows; r++) if (lane.points[r] !== null) { next = r; break; }
  if (prev < 0) return { value: null, isPoint: false };
  const a = lane.points[prev]!;
  if (next < 0 || lane.interp === 0) return { value: a, isPoint: false };
  const b = lane.points[next]!;
  return { value: a + ((b - a) * (row - prev)) / (next - prev), isPoint: false };
}

/** A drawn enum point, moved to a whole value. A duck source the song lacks becomes none. */
function enumPoint(id: number, v: number, song: Song): number {
  const channels = song.channels.length;
  const sp = paramForId(id, song)!.spec;
  let x = Math.round(fromNorm(sp, v));
  if (id === globalId(G.duckSource)) x = validDuckValue(x, channels);
  return toNorm(sp, x);
}

/** A song position: an order entry, its pattern and a row. */
export interface Position { orderIndex: number; pattern: number; row: number }

/** The app surface that recording needs, so tests can drive it without an engine. */
export interface Recorder {
  song: Song;
  heardPosition(): { orderIndex: number; pattern: number; row: number } | null;
  recordEdit(fn: (song: Song) => void): void;
  say(msg: string): void;
}

/** How many of these params have no lane in the pattern yet. */
export function missingLanes(pat: Pattern, ids: number[]): number {
  return new Set(ids.filter((id) => !pat.lanes.some((l) => l.target === id))).size;
}

/**
 * Write one live move (a direct control or a whole macro) into the lanes of the pattern at `at`,
 * the row where the engine applied it (by default the row audible now). It is not rounded to the
 * nearest row, so a move late in row 63 stays in this pattern. The move is one transaction: if its new lanes do not fit, nothing is written. Lanes
 * are created inside the recorded edit, so undo removes them.
 */
export function recordMoves(app: Recorder, pairs: [number, number][], at?: Position) {
  const moves = pairs.filter(([id]) => isAutomatable(id, app.song));
  if (!moves.length) return;
  const pos = at ?? app.heardPosition();
  if (!pos) return;
  const pat = app.song.patterns[pos.pattern];
  if (!pat) return;
  const missing = missingLanes(pat, moves.map(([id]) => id));
  if (pat.lanes.length + missing > MAX_LANES) {
    return app.say(t("Not recorded: this move needs {n} new lane(s), and the pattern has room for {room}.", { n: missing, room: MAX_LANES - pat.lanes.length }));
  }
  app.recordEdit((song) => {
    const lanes = song.patterns[pos.pattern].lanes;
    for (const [id, value] of moves) {
      let lane = lanes.find((l) => l.target === id);
      if (!lane) {
        lane = newLane(id, app.song);
        lanes.push(lane);
      }
      lane.points[pos.row] = Math.max(0, Math.min(1, toNorm(paramForId(id, app.song)!.spec, value)));
    }
  });
}

/**
 * Write one live move into song lanes at the heard song position. The move is one
 * atomic mutation inside the recording run. It is checked first: a ninth lane, or a new point
 * past a lane's cap, writes nothing. Replacing a point at the same position always fits.
 */
export function recordSongMoves(app: Recorder, pairs: [number, number][], where?: Position) {
  const byId = new Map<number, number>();
  for (const [id, v] of pairs) if (isAutomatable(id, app.song)) byId.set(id, v);
  if (!byId.size) return;
  const pos = where ?? app.heardPosition();
  if (!pos) return;
  const at = pos.orderIndex * ROWS + pos.row;
  const lanes = app.song.songLanes;
  const missing = [...byId.keys()].filter((id) => !lanes.some((l) => l.target === id));
  if (lanes.length + missing.length > MAX_SONG_LANES) {
    return app.say(t("Not recorded: this move needs {n} new song lane(s), and there is room for {room}.", { n: missing.length, room: MAX_SONG_LANES - lanes.length }));
  }
  const fresh = [...byId.keys()].filter((id) => !lanes.some((l) => l.target === id && l.points.some((p) => p.pos === at))).length;
  if (totalSongPoints(lanes) + fresh > MAX_SONG_POINTS_TOTAL) {
    return app.say(t("Not recorded: the song lanes hold {max} points in all, and they are full.", { max: MAX_SONG_POINTS_TOTAL }));
  }
  for (const l of lanes) {
    if (!byId.has(l.target)) continue;
    if (l.points.length >= MAX_SONG_POINTS && !l.points.some((p) => p.pos === at)) {
      return app.say(t("Not recorded: the song lane for {param} is full ({max} points).", {
        param: paramForId(l.target, app.song)?.spec.key ?? l.target, max: MAX_SONG_POINTS,
      }));
    }
  }
  app.recordEdit((song) => {
    for (const [id, value] of byId) {
      let lane = song.songLanes.find((l) => l.target === id);
      if (!lane) {
        lane = { target: id, interp: isStepOnly(id, song) ? 0 : 1, points: [] };
        song.songLanes.push(lane);
      }
      setSongPoint(lane, at, Math.max(0, Math.min(1, toNorm(paramForId(id, app.song)!.spec, value))), song.songLanes);
    }
  });
}

/** Which automation the panel shows: this pattern's lanes, or the song's. Kept across rebuilds. */
export const automationView = { song: false };

export function buildAutomationPanel(app: App): HTMLElement {
  // Blur first: the panel does not rebuild while a control inside it has focus.
  const show = (song: boolean) => (e: Event) => { (e.currentTarget as HTMLElement).blur(); automationView.song = song; app.changed(); };
  const viewToggle = h("div", { class: "row buttons" },
    h("button", { class: automationView.song ? "" : "on", onclick: show(false) }, t("Pattern lanes")),
    h("button", { class: automationView.song ? "on" : "", onclick: show(true) }, t("Song lanes")));
  const body = automationView.song ? buildSongLanes(app) : buildPatternLanes(app);
  body.prepend(viewToggle);
  return body;
}

function buildPatternLanes(app: App): HTMLElement {
  const pat = (): Pattern => app.pattern;
  const lanes = pat().lanes;
  const used = new Set(lanes.map((l) => l.target));
  const addSel = h("select", { class: "pselect" },
    h("option", { value: "" }, t("add a lane…")),
    ...automatableIds(app.song).filter((id) => !used.has(id)).map((id) => h("option", { value: id }, paramLabel(app, id))));
  addSel.addEventListener("change", () => {
    const id = Number(addSel.value);
    if (!addSel.value || pat().lanes.length >= MAX_LANES) return;
    app.edit(() => pat().lanes.push(newLane(id, app.song)));
    addSel.blur();
  });

  const headers = h("div", { class: "lane-heads" }, ...lanes.map((lane, i) => {
    const enumOnly = isStepOnly(lane.target, app.song);
    return h("div", { class: "lane-head", title: paramLabel(app, lane.target) },
      h("span", { class: "lane-name" }, paramLabel(app, lane.target)),
      h("button", {
        class: "mini", title: enumOnly ? t("Enum params step") : t("Toggle step / linear"), disabled: enumOnly,
        onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); app.edit(() => { const l = pat().lanes.find((x) => x.target === lane.target); if (l) l.interp = l.interp ? 0 : 1; }); },
      }, lane.interp ? "/" : "⌐"),
      h("button", {
        class: "mini", title: t("Delete lane"),
        onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); app.edit(() => { const k = pat().lanes.findIndex((x) => x.target === lane.target); if (k >= 0) pat().lanes.splice(k, 1); }); },
      }, "×"));
  }));

  const canvas = h("canvas", { class: "lanes" });
  const scroll = h("div", { class: "lane-scroll" }, headers, canvas);
  const readout = h("p", { class: "hint" }, t("Drag to draw. Alt-drag erases. With Rec on, live moves record here."));
  const draw = () => drawLanes(app, canvas, scroll, headers);
  let drawing: { erase: boolean; pointer: number } | null = null;
  const at = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const n = pat().lanes.length;
    const colW = (rect.width - GUTTER) / Math.max(1, n);
    const x = e.clientX - rect.left - GUTTER;
    const lane = Math.floor(x / colW);
    const row = Math.floor((e.clientY - rect.top) / ROW_H);
    const v = Math.max(0, Math.min(1, (x - lane * colW) / (colW - 2)));
    return lane >= 0 && lane < n && row >= 0 && row < app.rows ? { lane, row, v } : null;
  };
  const paint = (e: PointerEvent) => {
    const hit = at(e);
    if (!hit || !drawing || e.pointerId !== drawing.pointer) return;
    const l = pat().lanes[hit.lane];
    let v: number | null = drawing.erase ? null : hit.v;
    if (v !== null && isEnumParam(l.target, app.song)) v = enumPoint(l.target, v, app.song);
    if (l.points[hit.row] === v) return;
    app.edit(() => { l.points[hit.row] = v; }, { snapshot: false });
    const p = paramForId(l.target, app.song)!;
    readout.textContent = v === null ? t("row {row}: cleared", { row: hit.row })
      : t("row {row}: {param} = {value}", { row: hit.row, param: paramLabel(app, l.target), value: formatValue(p.spec, fromNorm(p.spec, v)) });
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (!at(e) || drawing) return;
    app.snapshot();
    drawing = { erase: e.altKey, pointer: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    paint(e);
  });
  canvas.addEventListener("pointermove", (e) => drawing && paint(e));
  const end = (e: PointerEvent) => { if (drawing?.pointer === e.pointerId) drawing = null; };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) canvas.addEventListener(type, end);
  const unsub = app.subscribe(() => { if (canvas.isConnected) draw(); else unsub(); });
  requestAnimationFrame(draw);

  return h("div", { class: "panel-body" },
    h("p", { class: "hint" }, t("Pattern {n} ({name}): {count} of {max} lanes. Automation sets the same layer as effect commands. Live moves override it.",
      { n: app.editPattern, name: pat().name, count: lanes.length, max: MAX_LANES })),
    lanes.length < MAX_LANES ? h("label", { class: "param" }, h("span", { class: "plabel" }, t("new lane")), addSel) : null,
    lanes.length ? scroll : h("p", { class: "hint" }, t("No lanes yet. Add one, or record live moves with Rec on.")),
    readout,
  );
}

function drawLanes(app: App, canvas: HTMLCanvasElement, scroll: HTMLElement, headers: HTMLElement) {
  const lanes = app.pattern.lanes;
  const dpr = window.devicePixelRatio || 1;
  // Columns share the visible width, but never get narrower than MIN_COL.
  const visible = scroll.clientWidth || 300;
  const w = Math.max(visible, GUTTER + Math.max(1, lanes.length) * MIN_COL);
  headers.style.width = `${w}px`;
  const hgt = app.rows * ROW_H;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hgt * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${hgt}px`;
  }
  const g = canvas.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cs = getComputedStyle(canvas);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  g.fillStyle = v("--grid-bg");
  g.fillRect(0, 0, w, hgt);
  const st = app.status;
  const playRow = st?.playing && st.pattern === app.editPattern ? st.row : -1;
  for (let row = 0; row < app.rows; row++) {
    const y = row * ROW_H;
    if (row % 16 === 0 || row % 4 === 0) {
      g.fillStyle = row % 16 === 0 ? v("--grid-bar") : v("--grid-beat");
      g.fillRect(0, y, w, ROW_H);
    }
    if (row === playRow) { g.fillStyle = v("--play-row"); g.fillRect(0, y, w, ROW_H); }
    if (row === app.cursor.row) { g.fillStyle = v("--cursor-row"); g.fillRect(0, y, w, ROW_H); }
    if (row % 4 === 0) {
      g.fillStyle = v("--grid-rownum");
      g.font = "9px ui-monospace, monospace";
      g.textBaseline = "top";
      g.fillText(String(row).padStart(2, "0"), 2, y);
    }
  }
  const n = Math.max(1, lanes.length);
  const colW = (w - GUTTER) / n;
  lanes.forEach((lane, i) => {
    const x0 = GUTTER + i * colW;
    g.fillStyle = v("--grid-sep");
    g.fillRect(x0, 0, 1, hgt);
    for (let row = 0; row < app.rows; row++) {
      const { value, isPoint } = laneValueAt(lane, row, app.rows);
      if (value === null) continue;
      g.fillStyle = isPoint ? v("--c-fx") : v("--grid-dim");
      g.fillRect(x0 + 2, row * ROW_H + 1, Math.max(1, value * (colW - 4)), ROW_H - 2);
    }
  });
}

// ------------------------------------------------------------------ song lanes

const SONG_LANE_H = 56;

/** The Song view: every song lane as a strip across the whole order list. */
function buildSongLanes(app: App): HTMLElement {
  const lanes = (): SongLane[] => app.song.songLanes;
  const used = new Set(lanes().map((l) => l.target));
  const addSel = h("select", { class: "pselect" },
    h("option", { value: "" }, t("add a song lane…")),
    ...automatableIds(app.song).filter((id) => !used.has(id)).map((id) => h("option", { value: id }, paramLabel(app, id))));
  addSel.addEventListener("change", () => {
    const id = Number(addSel.value);
    if (!addSel.value || lanes().length >= MAX_SONG_LANES) return;
    app.edit((s) => s.songLanes.push({ target: id, interp: isStepOnly(id, s) ? 0 : 1, points: [] }));
    addSel.blur();
  });
  // Handlers find their lane by target, and blur first, so a stale or focused button never hits another lane.
  const byTarget = (s: Song, target: number) => s.songLanes.findIndex((l) => l.target === target);
  const counts = new Map<number, HTMLElement>();
  const headers = h("div", { class: "song-lane-heads" }, ...lanes().map((lane) => {
    const count = h("span", { class: "hint" }, ` (${lane.points.length})`);
    counts.set(lane.target, count);
    return h("div", { class: "lane-head", title: paramLabel(app, lane.target), style: `height: ${SONG_LANE_H}px` },
      h("span", { class: "lane-name" }, paramLabel(app, lane.target), count),
      h("button", {
        class: "mini", title: isStepOnly(lane.target, app.song) ? t("Enum params step") : t("Toggle step / linear"), disabled: isStepOnly(lane.target, app.song),
        onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); app.edit((s) => { const k = byTarget(s, lane.target); if (k >= 0) s.songLanes[k].interp = s.songLanes[k].interp ? 0 : 1; }); },
      }, lane.interp ? "/" : "⌐"),
      h("button", {
        class: "mini", title: t("Delete song lane"),
        onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); app.edit((s) => { const k = byTarget(s, lane.target); if (k >= 0) s.songLanes.splice(k, 1); }); },
      }, "×"));
  }));
  const canvas = h("canvas", { class: "lanes" }) as HTMLCanvasElement;
  // Names on the left, strips on the right. With many lanes the list scrolls down.
  const body = h("div", { class: "song-lane-scroll" },
    h("div", { class: "song-lane-grid" }, headers, h("div", { class: "song-lane-canvas" }, canvas)));
  const readout = h("p", { class: "hint" }, t("Drag to draw, one point per song row. Alt-drag erases. With Rec on and Rec to: song, live moves record here."));
  const span = () => songRows(app.song);
  const at = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const lane = Math.floor((e.clientY - rect.top) / SONG_LANE_H);
    if (lane < 0 || lane >= lanes().length) return null;
    const pos = Math.max(0, Math.min(span() - 1, Math.floor(((e.clientX - rect.left) / rect.width) * span())));
    const v = 1 - Math.max(0, Math.min(1, (e.clientY - rect.top - lane * SONG_LANE_H - 3) / (SONG_LANE_H - 6)));
    return { lane, pos, v };
  };
  let drawing: { erase: boolean; pointer: number; lane: number; last: number; snapshotted: boolean } | null = null;
  const paint = (e: PointerEvent) => {
    const hit = at(e);
    if (!hit || !drawing || e.pointerId !== drawing.pointer || hit.lane !== drawing.lane) return;
    const l = lanes()[hit.lane];
    // Positions here count played rows. The lane's own points are at order entry × 64 + row.
    const starts = entryStarts(app.song), stored = (played: number) => { const { entry, row } = locateRow(starts, played); return entry * ROWS + row; };
    let v = hit.v;
    if (isEnumParam(l.target, app.song)) v = enumPoint(l.target, v, app.song);
    // One point per song row crossed since the last event, so fast drags leave no gaps.
    const from = drawing.last < 0 ? hit.pos : drawing.last;
    const lo = Math.min(from, hit.pos), hi = Math.max(from, hit.pos), crossed = new Set(Array.from({ length: hi - lo + 1 }, (_, i) => stored(lo + i)));
    // Each batch of crossed rows is all or nothing: a batch that would pass the cap writes nothing.
    const fresh = drawing.erase ? 0 : hi - lo + 1 - l.points.filter((p) => crossed.has(p.pos)).length;
    const laneFull = l.points.length + fresh > MAX_SONG_POINTS;
    const full = laneFull || totalSongPoints(lanes()) + fresh > MAX_SONG_POINTS_TOTAL;
    // Redrawing identical values is not a change: no undo step, and redo survives.
    const changes = drawing.erase ? l.points.some((p) => crossed.has(p.pos))
      : !full && (fresh > 0 || l.points.some((p) => crossed.has(p.pos) && p.value !== v));
    if (changes) {
      // The gesture's first real change takes the undo snapshot.
      app.edit(() => {
        for (const pos of crossed) {
          if (drawing!.erase) removeSongPoint(l, pos);
          else setSongPoint(l, pos, v);
        }
      }, { snapshot: !drawing.snapshotted });
      drawing.snapshotted = true;
    }
    drawing.last = hit.pos;
    const p = paramForId(l.target, app.song)!;
    const { entry, row } = locateRow(starts, hit.pos);
    readout.textContent = laneFull ? t("This lane is full ({max} points). Erase some to draw more.", { max: MAX_SONG_POINTS })
      : full ? t("The song lanes are full ({max} points in all). Erase some to draw more.", { max: MAX_SONG_POINTS_TOTAL })
      : drawing.erase ? t("entry {entry} row {row}: cleared", { entry, row })
      : t("entry {entry} row {row}: {param} = {value}", { entry, row, param: paramLabel(app, l.target), value: formatValue(p.spec, fromNorm(p.spec, v)) });
  };
  canvas.addEventListener("pointerdown", (e) => {
    const hit = at(e);
    if (!hit || drawing) return;
    drawing = { erase: e.altKey, pointer: e.pointerId, lane: hit.lane, last: -1, snapshotted: false };
    canvas.setPointerCapture(e.pointerId);
    paint(e);
  });
  canvas.addEventListener("pointermove", (e) => drawing && paint(e));
  const end = (e: PointerEvent) => { if (drawing?.pointer === e.pointerId) drawing = null; };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) canvas.addEventListener(type, end);
  const draw = () => {
    drawSongLanes(app, canvas);
    for (const l of lanes()) { const c = counts.get(l.target); if (c) c.textContent = ` (${l.points.length})`; }
  };
  const unsub = app.subscribe(() => { if (canvas.isConnected) draw(); else unsub(); });
  requestAnimationFrame(draw);
  const n = lanes().length;
  return h("div", { class: "panel-body" },
    h("p", { class: "hint" }, t("Song lanes run across the whole order list ({entries} entries): {n} of {max}. A pattern lane on the same param wins while it plays.",
      { entries: app.song.order.length, n, max: MAX_SONG_LANES })),
    n < MAX_SONG_LANES ? h("label", { class: "param" }, h("span", { class: "plabel" }, t("new lane")), addSel) : null,
    n ? body : h("p", { class: "hint" }, t("No song lanes yet. Add one, or record with Rec to: song.")),
    readout,
  );
}

function drawSongLanes(app: App, canvas: HTMLCanvasElement) {
  const lanes = app.song.songLanes;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.parentElement?.clientWidth ?? 300;
  const hgt = Math.max(1, lanes.length) * SONG_LANE_H;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hgt * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${hgt}px`;
  }
  const g = canvas.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cs = getComputedStyle(canvas);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  g.fillStyle = v("--grid-bg");
  g.fillRect(0, 0, w, hgt);
  const starts = entryStarts(app.song), span = starts[starts.length - 1];
  const x = (pos: number) => (pos / span) * w;
  // Order entry boundaries, the selected entry and the playhead.
  for (let e = 0; e < app.song.order.length; e++) {
    if (e === app.orderIndex) { g.fillStyle = v("--cursor-row"); g.fillRect(x(starts[e]), 0, x(starts[e + 1] - starts[e]), hgt); }
    g.fillStyle = e % 4 === 0 ? v("--grid-bar") : v("--grid-sep");
    g.fillRect(Math.floor(x(starts[e])), 0, 1, hgt);
  }
  const heard = app.heardPosition();
  if (heard) { g.fillStyle = v("--c-note"); g.fillRect(Math.floor(x(starts[heard.orderIndex] + heard.row)), 0, 2, hgt); }
  lanes.forEach((stored, i) => {
    const lane = playedLane(stored, app.song, starts), y0 = i * SONG_LANE_H;
    g.fillStyle = v("--grid-sep");
    g.fillRect(0, y0 + SONG_LANE_H - 1, w, 1);
    // The curve, one sample per pixel column.
    g.fillStyle = v("--grid-dim");
    for (let px = 0; px < w; px++) {
      const val = songLaneValueAt(lane, Math.floor((px / w) * span));
      if (val === null) continue;
      const hgtV = val * (SONG_LANE_H - 6);
      g.fillRect(px, y0 + SONG_LANE_H - 3 - hgtV, 1, Math.max(1, hgtV));
    }
    g.fillStyle = v("--c-fx");
    for (const p of lane.points) g.fillRect(Math.floor(x(p.pos)), y0 + SONG_LANE_H - 3 - p.value * (SONG_LANE_H - 6) - 1, 2, 2);
  });
}
