// Structural instrument edits (PLAN.md §34.3): add a slot at the end, remove one and close the
// gap, or move one to another position. Each changes which record a slot number names, so the
// engine needs a replace load after it, as after a change of channel count.
import { CH, decodeInstrumentParamId, instrumentParamId } from "../contract.gen.ts";
import { MAX_INSTRUMENTS, instrumentCount, type Cell, type Lane, type Song } from "./song.ts";

/**
 * Where each slot goes: the new 1-based slot of old slot s, or null for a slot that is gone.
 * Slot numbers outside 1..M are not slots and pass through unchanged.
 */
export type SlotMap = (slot: number) => number | null;

/** Whether a song can take another instrument slot. */
export const canAddInstrument = (song: Song): boolean => instrumentCount(song) < MAX_INSTRUMENTS;

/** Whether a song can lose an instrument slot: it keeps at least one. */
export const canRemoveInstrument = (song: Song): boolean => instrumentCount(song) > 1;

/** What a structural edit did to slot numbers: the map it applied, and the map that undoes it. */
export interface SlotEdit { forward: SlotMap; back: SlotMap }

/** Append an empty slot, M + 1. Nothing refers to it yet, so nothing moves. */
export function addInstrument(song: Song): SlotEdit {
  if (!canAddInstrument(song)) throw new RangeError(`a song has at most ${MAX_INSTRUMENTS} instruments`);
  song.instruments.push(null);
  const added = instrumentCount(song);
  return { forward: (s) => s, back: slotMapAfterRemove(added) };
}

/** The slot map of removing slot k (1-based): k is gone, and the slots after it move down one. */
export function slotMapAfterRemove(k: number): SlotMap {
  return (s) => (s === k ? null : s > k ? s - 1 : s);
}

/**
 * The slot map of moving slot `from` to position `to` (both 1-based), as an array splice: the
 * slots between move one place towards the gap.
 */
export function slotMapAfterMove(from: number, to: number): SlotMap {
  return (s) => {
    if (s === from) return to;
    if (from < to && s > from && s <= to) return s - 1;
    if (to < from && s >= to && s < from) return s + 1;
    return s;
  };
}

/** A slot reference after a map, where a reference to a slot that is gone falls back to slot 1. */
export const refAfter = (map: SlotMap, s: number): number => (Number.isInteger(s) && s >= 1 ? map(s) ?? 1 : s);

/**
 * An instrument param id after a slot map: the id of the same param on the slot's new number,
 * encoded again across the bank boundary between slots 16 and 17, or null if the slot is gone.
 * Ids that are not instrument ids (global, channel, insert and macro binding ids) do not change.
 */
export function instrumentIdAfter(id: number, map: SlotMap): number | null {
  const d = decodeInstrumentParamId(id);
  if (!d) return id;
  const slot = map(d.slot);
  return slot === null ? null : instrumentParamId(slot, d.index) ?? null;
}

/**
 * Apply a slot map to everything in the song that names a slot: every pattern's cells and
 * ghosts and every channel's default instrument. A cell instrument of 0 (keep the channel's
 * instrument) stays 0. References to a slot that is gone fall back to slot 1. Any instrument
 * param id in lanes or macros follows its slot too, and goes with a slot that is gone (the
 * contract keeps instrument ids out of both, so there are normally none).
 */
export function remapSlots(song: Song, map: SlotMap): void {
  const cell = (c: Cell) => { if (c.inst) c.inst = refAfter(map, c.inst); };
  for (const p of song.patterns) {
    p.cells.forEach(cell);
    for (const g of p.ghosts) if (g) cell(g);
    p.lanes = p.lanes.flatMap((l): Lane[] => { const target = instrumentIdAfter(l.target, map); return target === null ? [] : [{ ...l, target }]; });
  }
  for (const c of song.channels) c.params[CH.defaultInstrument] = refAfter(map, Math.round(c.params[CH.defaultInstrument]));
  song.songLanes = song.songLanes.flatMap((l) => { const target = instrumentIdAfter(l.target, map); return target === null ? [] : [{ ...l, target }]; });
  song.macros = song.macros.map((m) => {
    if (!m) return m;
    const targets = m.targets.flatMap((t) => { const id = instrumentIdAfter(t.id, map); return id === null ? [] : [{ ...t, id }]; });
    return targets.length ? { ...m, targets } : null;
  });
}

/**
 * Remove slot k (1-based) and close the gap, all in one: references to higher slots move down
 * one, and references to k itself (cells, ghosts and channel defaults) fall back to slot 1 of the
 * result. Sample references stay, with their sample slot numbers.
 */
export function removeInstrument(song: Song, k: number): SlotEdit {
  const m = instrumentCount(song);
  if (!(Number.isInteger(k) && k >= 1 && k <= m)) throw new RangeError(`no instrument slot ${k}`);
  if (m <= 1) throw new RangeError("a song keeps at least one instrument slot");
  song.instruments.splice(k - 1, 1);
  const forward = slotMapAfterRemove(k);
  remapSlots(song, forward);
  return { forward, back: (s) => (s >= k ? s + 1 : s) };
}

/**
 * Move slot `from` to position `to` (both 1-based), and renumber every reference to follow it, so
 * every note keeps its instrument. The audio is not the same bit for bit: the slot number is part
 * of a voice's random seed, so noise, random phase and drift differ for a renumbered slot. The
 * same holds for the higher slots that a removal renumbers.
 */
export function moveInstrument(song: Song, from: number, to: number): SlotEdit {
  const m = instrumentCount(song);
  for (const s of [from, to]) if (!(Number.isInteger(s) && s >= 1 && s <= m)) throw new RangeError(`no instrument slot ${s}`);
  const [ins] = song.instruments.splice(from - 1, 1);
  song.instruments.splice(to - 1, 0, ins);
  const forward = slotMapAfterMove(from, to);
  remapSlots(song, forward);
  return { forward, back: slotMapAfterMove(to, from) };
}

/** How many cells and ghosts, and which channels by default, name slot k: what its removal moves to slot 1. */
export function slotUses(song: Song, k: number): { cells: number; channels: number[] } {
  let cells = 0;
  for (const p of song.patterns) {
    for (const c of p.cells) if (c.inst === k) cells++;
    for (const g of p.ghosts) if (g?.inst === k) cells++;
  }
  const channels = song.channels.flatMap((c, ch) => (Math.round(c.params[CH.defaultInstrument]) === k ? [ch] : []));
  return { cells, channels };
}
