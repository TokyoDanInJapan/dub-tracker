// Song lanes (PLAN.md §20.10): automation addressed by song position, orderIndex × 64 + row, so
// each use of a repeated pattern has its own points and ramps run across pattern boundaries.
import { LIMITS } from "../contract.gen.ts";
import { isAutomatable, isStepOnly, type ParamCtx } from "./params.ts";

export const MAX_SONG_LANES = LIMITS.maxSongLanes;
export const MAX_SONG_POINTS = LIMITS.maxSongLanePoints;
/** Points across all song lanes (PLAN.md §27.4). */
export const MAX_SONG_POINTS_TOTAL = LIMITS.maxSongLanePointsTotal;
const ROWS = LIMITS.rows;

export interface SongPoint {
  /** orderIndex × 64 + row. */
  pos: number;
  /** Normalised 0 to 1, converted like pattern lane points. */
  value: number;
}

export interface SongLane {
  target: number;
  interp: 0 | 1;
  /** Strictly increasing positions. */
  points: SongPoint[];
}

/** Points across all the lanes. */
export const totalSongPoints = (lanes: readonly SongLane[]) => lanes.reduce((n, l) => n + l.points.length, 0);

/**
 * Song lanes from untrusted data: unique automatable targets, enums stepped, sorted positions
 * inside the order list (the last point at a repeated position wins), values clamped, and the
 * caps applied. `cap` limits each lane and `totalCap` all of them. The total applies in lane
 * order, so a later lane keeps only the room the earlier ones leave. Songs saved before
 * version 13 never reach it: 8 lanes of 4096 points is exactly the total. A lane on a channel
 * at or above the context's count, or on an insert param the song's slot does not define, is dropped.
 */
export function sanitiseSongLanes(raw: unknown, orderLength: number, cap: number = MAX_SONG_POINTS, maxLanes: number = MAX_SONG_LANES,
  totalCap: number = cap === Infinity ? Infinity : MAX_SONG_POINTS_TOTAL, channels: ParamCtx = LIMITS.channels): SongLane[] {
  let room = totalCap;
  if (!Array.isArray(raw)) return [];
  const end = orderLength * ROWS;
  const out: SongLane[] = [];
  const seen = new Set<number>();
  for (const l of raw) {
    if (out.length >= maxLanes) break;
    const target = Number((l as { target?: unknown })?.target);
    if (!Number.isInteger(target) || !isAutomatable(target, channels) || seen.has(target)) continue;
    seen.add(target);
    const byPos = new Map<number, number>();
    const pts = (l as { points?: unknown }).points;
    for (const p of Array.isArray(pts) ? pts : []) {
      const pos = (p as { pos?: unknown })?.pos, value = (p as { value?: unknown })?.value;
      if (typeof pos !== "number" || !Number.isInteger(pos) || pos < 0 || pos >= end) continue;
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      byPos.set(pos, Math.max(0, Math.min(1, value)));
    }
    const points = [...byPos].sort((a, b) => a[0] - b[0]).slice(0, Math.min(cap, room)).map(([pos, value]) => ({ pos, value }));
    room -= points.length;
    const interp = isStepOnly(target, channels) ? 0 : (l as { interp?: unknown }).interp === 0 ? 0 : 1;
    out.push({ target, interp, points });
  }
  return out;
}

/** Move every point to the new index of its order entry, dropping entries that map to null. */
export function remapEntries(lanes: readonly SongLane[], newIndex: (oldEntry: number) => number | null): SongLane[] {
  return lanes.map((l) => ({
    ...l,
    points: l.points.flatMap((p) => {
      const to = newIndex(Math.floor(p.pos / ROWS));
      return to === null ? [] : [{ pos: to * ROWS + (p.pos % ROWS), value: p.value }];
    }).sort((a, b) => a.pos - b.pos),
  }));
}

/** A structural edit of the order list. */
export type OrderEdit =
  | { kind: "insert"; at: number; copyFrom?: number } // copyFrom is an index before the edit
  | { kind: "remove"; at: number };

/**
 * Points after an order edit, so they move with their entries. Insert shifts later entries by
 * one, and with `copyFrom` copies that entry's points into the new one (Repeat and Duplicate
 * pattern). Remove drops the entry's points. Returns null if a lane would pass its point cap, or
 * all the lanes the total: the caller then refuses the whole edit.
 */
export function remapSongLanes(lanes: readonly SongLane[], edit: OrderEdit): SongLane[] | null {
  const out: SongLane[] = [];
  for (const l of lanes) {
    let points: SongPoint[];
    if (edit.kind === "remove") {
      points = l.points.flatMap((p) => {
        const e = Math.floor(p.pos / ROWS);
        return e === edit.at ? [] : [{ pos: e > edit.at ? p.pos - ROWS : p.pos, value: p.value }];
      });
    } else {
      const shifted = l.points.map((p) => ({ pos: Math.floor(p.pos / ROWS) >= edit.at ? p.pos + ROWS : p.pos, value: p.value }));
      const copies = edit.copyFrom === undefined ? [] : l.points
        .filter((p) => Math.floor(p.pos / ROWS) === edit.copyFrom)
        .map((p) => ({ pos: edit.at * ROWS + (p.pos % ROWS), value: p.value }));
      points = [...shifted, ...copies].sort((a, b) => a.pos - b.pos);
    }
    if (points.length > MAX_SONG_POINTS) return null;
    out.push({ ...l, points });
  }
  return totalSongPoints(out) > MAX_SONG_POINTS_TOTAL ? null : out;
}

/** The lane's value at a song position for display: the point, the ramp, or the held value. */
export function songLaneValueAt(lane: SongLane, pos: number): number | null {
  let lo = 0, hi = lane.points.length - 1, prev = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lane.points[mid].pos <= pos) { prev = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (prev < 0) return null;
  const a = lane.points[prev], b = lane.points[prev + 1];
  if (a.pos === pos || !b || lane.interp === 0) return a.value;
  return a.value + ((b.value - a.value) * (pos - a.pos)) / (b.pos - a.pos);
}

/**
 * Set (or replace) a point. Returns false, changing nothing, if a new point would pass the
 * lane's cap, or the total when the song's other lanes (`all`) are given.
 */
export function setSongPoint(lane: SongLane, pos: number, value: number, all?: readonly SongLane[]): boolean {
  const i = lane.points.findIndex((p) => p.pos >= pos);
  if (i >= 0 && lane.points[i].pos === pos) {
    lane.points[i].value = value;
    return true;
  }
  if (lane.points.length >= MAX_SONG_POINTS) return false;
  if (all && totalSongPoints(all) + (all.includes(lane) ? 0 : lane.points.length) >= MAX_SONG_POINTS_TOTAL) return false;
  lane.points.splice(i < 0 ? lane.points.length : i, 0, { pos, value });
  return true;
}

export function removeSongPoint(lane: SongLane, pos: number) {
  const i = lane.points.findIndex((p) => p.pos === pos);
  if (i >= 0) lane.points.splice(i, 1);
}
