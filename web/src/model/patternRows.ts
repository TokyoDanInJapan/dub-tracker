// Pattern length. A pattern always stores all its rows, and plays the first `rows` of them.
// Song lane points keep the position order index × 64 + row, so nothing moves when a length changes. What is
// drawn or timed counts played rows instead: these helpers turn one into the other.
import { BLOB, LIMITS } from "../contract.gen.ts";
import type { SongLane } from "./songLanes.ts";

const ROWS = LIMITS.rows;
interface Sized { rows?: number }
interface Ordered { order: number[]; patterns: Sized[] }

/** The rows that a pattern plays. */
export const patternRows = (p: Sized | undefined): number => p?.rows ?? ROWS;

/** The closest length that the engine takes: an even number of rows. Anything that is not a number is a whole pattern. */
export function validRows(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return ROWS;
  return Math.max(BLOB.patternLengthMin, Math.min(ROWS, Math.round(v / 2) * 2));
}

/** Set a pattern's length. A whole pattern holds no length, as in songs from before there was one. */
export function setPatternRows(p: Sized, rows: unknown) {
  const n = validRows(rows);
  if (n === ROWS) delete p.rows;
  else p.rows = n;
}

/** Rows played before each order entry, and then the length of the whole song. */
export function entryStarts(song: Ordered): number[] {
  const out = [0];
  for (const p of song.order) out.push(out[out.length - 1] + patternRows(song.patterns[p]));
  return out;
}

/** The rows in one pass through the order list. */
export const songRows = (song: Ordered): number => song.order.reduce((n, p) => n + patternRows(song.patterns[p]), 0);

/** The order entry and row at a count of played rows. */
export function locateRow(starts: readonly number[], played: number): { entry: number; row: number } {
  let lo = 0, hi = starts.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= played) lo = mid; else hi = mid - 1;
  }
  return { entry: lo, row: played - starts[lo] };
}

/** A song lane as the engine plays it: positions count played rows, and points on rows that never play are gone. */
export function playedLane(lane: SongLane, song: Ordered, starts = entryStarts(song)): SongLane {
  return { ...lane, points: lane.points.flatMap((p) => {
    const entry = Math.floor(p.pos / ROWS), row = p.pos % ROWS;
    return entry < song.order.length && row < patternRows(song.patterns[song.order[entry]]) ? [{ pos: starts[entry] + row, value: p.value }] : [];
  }) };
}
