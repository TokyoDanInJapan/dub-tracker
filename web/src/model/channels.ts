// Structural channel edits: add a channel at the end, or remove one and close
// the gap. Both change the song's channel count, so the engine needs a replace load after them.
import { BLOB, G, LIMITS, decodeChannelParamId, decodeInsertParamId } from "../contract.gen.ts";
import { DUCK_NONE, duckPointCode, duckSelector, pointCode } from "./duck.ts";
import { mapInsertChannels } from "./inserts.ts";
import { channelId, globalId, insertId } from "./params.ts";
import { ROWS, channelCount, emptyCell, newChannel, type Cell, type Lane, type Song } from "./song.ts";

const DUCK_ID = globalId(G.duckSource);

/** Whether a song can take another channel. */
export const canAddChannel = (song: Song): boolean => channelCount(song) < LIMITS.channels;

/** Append a channel with default settings and empty cells. Returns its index. */
export function addChannel(song: Song): number {
  const n = channelCount(song);
  if (n >= LIMITS.channels) throw new RangeError(`a song has at most ${LIMITS.channels} channels`);
  song.channels.push(newChannel(`ch${n + 1}`));
  for (const p of song.patterns) {
    p.cells = widen(p.cells, n, emptyCell);
    p.ghosts = widen(p.ghosts, n, () => null);
  }
  return n;
}

function widen<T>(list: T[], width: number, fill: () => T): T[] {
  const out: T[] = [];
  for (let row = 0; row < ROWS; row++) {
    for (let ch = 0; ch < width; ch++) out.push(list[row * width + ch]);
    out.push(fill());
  }
  return out;
}

/**
 * A param id after channel `k` is removed: the same id for a global param or anything that is
 * not a channel or insert param (macro binding ids among them), null for one of channel k's
 * params or inserts, and the id of the channel below for a higher channel, encoded again across
 * the bank boundary.
 */
export function idAfterRemove(id: number, k: number): number | null {
  const ins = decodeInsertParamId(id);
  if (ins) return ins.ch === k ? null : ins.ch > k ? insertId(ins.ch - 1, ins.slot, ins.index) : id;
  const c = decodeChannelParamId(id);
  if (!c) return id;
  if (c.ch === k) return null;
  return c.ch > k ? channelId(c.ch - 1, c.index) : id;
}

/** A duck selector after channel `k` is removed: none if it was k, one lower if it was higher. */
export function duckAfterRemove(sel: number, k: number): number {
  const x = Math.round(sel);
  if (x === k) return DUCK_NONE;
  return x > k && x < DUCK_NONE ? x - 1 : x;
}

/** A normalised duck lane point after channel `k` is removed, decoded as the engine decodes it. */
function duckPointAfterRemove(n: number, k: number): number {
  return duckPointCode(duckAfterRemove(duckSelector(pointCode(n)), k)) / BLOB.pointMax;
}

/** Whether a song can lose a channel: it keeps at least one. */
export const canRemoveChannel = (song: Song): boolean => channelCount(song) > 1;

/**
 * Remove channel `k` and close the gap, all in one: every pattern's rows and ghosts, the channel
 * settings, pattern and song lanes, and macros. Lanes and macro targets on channel k go, those on
 * higher channels move down one. Duck selectors on k become none, and higher ones move down one,
 * in the base value, lane points and macro ends. An effect that listened to k hears its own channel.
 */
export function removeChannel(song: Song, k: number): void {
  const n = channelCount(song);
  if (!(Number.isInteger(k) && k >= 0 && k < n)) throw new RangeError(`no channel ${k}`);
  if (n <= 1) throw new RangeError("a song keeps at least one channel");
  song.channels.splice(k, 1);
  for (const p of song.patterns) {
    p.cells = narrow(p.cells, n, k);
    p.ghosts = narrow(p.ghosts, n, k);
    p.lanes = p.lanes.flatMap((l): Lane[] => {
      const target = idAfterRemove(l.target, k);
      if (target === null) return [];
      const points = l.target === DUCK_ID ? l.points.map((x) => (typeof x === "number" ? duckPointAfterRemove(x, k) : x)) : l.points;
      return [{ ...l, target, points }];
    });
  }
  song.songLanes = song.songLanes.flatMap((l) => {
    const target = idAfterRemove(l.target, k);
    if (target === null) return [];
    const points = l.target === DUCK_ID ? l.points.map((pt) => ({ ...pt, value: duckPointAfterRemove(pt.value, k) })) : l.points;
    return [{ ...l, target, points }];
  });
  song.macros = song.macros.map((m) => {
    if (!m) return m;
    const targets = m.targets.flatMap((t) => {
      const id = idAfterRemove(t.id, k);
      if (id === null) return [];
      return [id === DUCK_ID ? { id, a: duckAfterRemove(t.a, k), b: duckAfterRemove(t.b, k) } : { ...t, id }];
    });
    return targets.length ? { ...m, targets } : null;
  });
  song.globals[G.duckSource] = duckAfterRemove(song.globals[G.duckSource], k);
  // An effect's source uses the same numbers: 64 is its own channel there.
  for (const c of song.channels) mapInsertChannels(c.inserts, (x) => duckAfterRemove(x, k));
}

function narrow<T extends Cell | null>(list: T[], width: number, k: number): T[] {
  const out: T[] = [];
  for (let row = 0; row < ROWS; row++) for (let ch = 0; ch < width; ch++) if (ch !== k) out.push(list[row * width + ch]);
  return out;
}
