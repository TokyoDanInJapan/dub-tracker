// Where the song is at an engine frame.
import type { EngineStatus } from "../audio/engine.ts";
import { patternRows } from "../model/patternRows.ts";
import type { Song } from "../model/song.ts";

export interface SongPosition { orderIndex: number; pattern: number; row: number }

/**
 * The song position at an engine frame, resolved from a status snapshot across swing and order
 * boundaries. With `nearest`, round to the closest row start. `at` is what the app knows of the
 * engine: its sample rate, the play request that counts, and whether one pattern loops.
 */
export function songPosition(
  st: EngineStatus, frame: number, song: Song, at: { sampleRate: number; generation: number; loop: boolean }, nearest = false,
): SongPosition | null {
  if (!st.playing) return null;
  // Nothing plays from a chased start until its launch.
  if (st.chaseState !== 2 || st.chaseGeneration !== at.generation) return null;
  if (frame < st.chaseLaunchFrame) return null;
  const straight = (at.sampleRate * 60) / (song.bpm * 4);
  const len = (row: number) => straight * (row % 2 === 0 ? 1 + song.swing : 1 - song.swing);
  const orders = song.order.length;
  const rows = (o: number) => patternRows(song.patterns[song.order[o]]);
  let row = st.row, order = st.orderIndex, start = st.rowStartFrame;
  for (let guard = 0; guard < 256 && frame < start; guard++) {
    row--;
    if (row < 0) { if (!at.loop) order = (order - 1 + orders) % orders; row = rows(order) - 1; }
    start -= len(row);
  }
  for (let guard = 0; guard < 256 && frame >= start + len(row); guard++) {
    start += len(row);
    row++;
    if (row >= rows(order)) { row = 0; if (!at.loop) order = (order + 1) % orders; }
  }
  if (nearest && frame - start > len(row) / 2) {
    row++;
    if (row >= rows(order)) { row = 0; if (!at.loop) order = (order + 1) % orders; }
  }
  return { orderIndex: order, pattern: song.order[order], row };
}
