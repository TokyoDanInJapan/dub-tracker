// Channel insert effects. Each channel has LIMITS.insertSlots slots. A slot is
// empty (null) or holds an effect of an insert type, whose params the contract defines. Slots are
// positional: an insert param id names (channel, slot, index), and its meaning depends on the
// slot's type. So every structural edit (add, remove, move, change type, paste) also remaps or
// removes the lanes and macro targets on the slots it touches, here, and the MIDI bindings and
// live overrides, in the app.
import { INSERT_TYPES, LIMITS, decodeInsertParamId, type InsertTypeSpec, type ParamSpec } from "../contract.gen.ts";
import { insertId, insertTypeSpec } from "./params.ts";

/** An insert slot's effect: a type id (INSERT_TYPES) and LIMITS.insertParamSlots params. */
export interface Insert { type: number; params: number[] }

export const INSERT_SLOTS = LIMITS.insertSlots;
export const INSERT_PARAMS = LIMITS.insertParamSlots;

export const emptyInserts = (): (Insert | null)[] => Array.from({ length: INSERT_SLOTS }, () => null);

/** A new effect of `type` with its defaults, and any overrides by key. */
export function newInsert(type: number, overrides: Record<string, number> = {}): Insert {
  const t = insertTypeSpec(type);
  if (!t) throw new Error(`unknown insert type ${type}`);
  const params = new Array(INSERT_PARAMS).fill(0);
  for (const p of t.params) params[p.index] = p.default;
  for (const [k, v] of Object.entries(overrides)) {
    const p = t.params.find((x) => x.key === k);
    if (!p) throw new Error(`unknown param ${t.key}.${k}`);
    params[p.index] = v;
  }
  return { type, params };
}

const clampNum = (v: unknown, p: ParamSpec) => {
  let x = typeof v === "number" && Number.isFinite(v) ? Math.max(p.min, Math.min(p.max, v)) : p.default;
  if (p.curve === "enum" || p.curve === "toggle") x = Math.round(x);
  return x;
};

/** A slot list from untrusted data: exactly INSERT_SLOTS slots, unknown types empty, params in range. */
export function sanitiseInserts(raw: unknown): (Insert | null)[] {
  const list = Array.isArray(raw) ? raw : [];
  return Array.from({ length: INSERT_SLOTS }, (_, i) => {
    const r = list[i] as { type?: unknown; params?: unknown } | null | undefined;
    const t = r && typeof r.type === "number" ? insertTypeSpec(r.type) : undefined;
    if (!t) return null;
    const given = Array.isArray(r!.params) ? r!.params : [];
    const params = new Array(INSERT_PARAMS).fill(0);
    for (const p of t.params) params[p.index] = clampNum(given[p.index], p);
    return { type: t.id, params };
  });
}

/**
 * Whether a param of an insert is shown for the slot's current values: a param with
 * `visibleWhen` shows only while the named param of the same slot has one of the listed values.
 */
export function insertParamVisible(type: InsertTypeSpec, p: ParamSpec, params: readonly number[]): boolean {
  const w = p.visibleWhen;
  if (!w) return true;
  const ref = type.params.find((x) => x.key === w.param);
  return !ref || w.in.includes(Math.round(params[ref.index]));
}

/**
 * Change the params that name a channel (`selector: "channel"`, such as a compressor's source) in
 * a list of slots. The values after the channels, such as "this channel", go through `map` too.
 */
export function mapInsertChannels(inserts: readonly (Insert | null)[], map: (value: number) => number): void {
  for (const ins of inserts) for (const p of (ins && insertTypeSpec(ins.type)?.params) ?? []) {
    if (p.selector === "channel") ins!.params[p.index] = map(Math.round(ins!.params[p.index]));
  }
}

/** The insert types, for the "add effect" list. */
export const insertTypes = (): readonly InsertTypeSpec[] => INSERT_TYPES;

// ---------------------------------------------------------------- target remapping

/** The parts of a song that name param ids by number. */
interface Targets {
  channels: { inserts: (Insert | null)[] }[];
  patterns: { lanes: { target: number }[] }[];
  songLanes: { target: number }[];
  macros: ({ targets: { id: number }[] } | null)[];
}

/**
 * Apply an id map to every lane and macro target of a song: a new id moves the target, null
 * removes it. A macro left with no targets empties its slot. Returns how many targets were
 * removed.
 */
export function remapSongTargets(song: Targets, map: (id: number) => number | null): number {
  let removed = 0;
  const keep = <T extends { target: number }>(lanes: T[]): T[] => lanes.flatMap((l) => {
    const target = map(l.target);
    if (target === null) { removed++; return []; }
    return [target === l.target ? l : { ...l, target }];
  });
  for (const p of song.patterns) p.lanes = keep(p.lanes);
  song.songLanes = keep(song.songLanes);
  song.macros = song.macros.map((m) => {
    if (!m) return m;
    const targets = m.targets.flatMap((t) => {
      const id = map(t.id);
      if (id === null) { removed++; return []; }
      return [id === t.id ? t : { ...t, id }];
    });
    return targets.length ? { ...m, targets } : null;
  });
  return removed;
}

/** How many lanes and macro targets an id map would remove, without changing the song. */
export function countRemoved(song: Targets, map: (id: number) => number | null): number {
  let n = 0;
  for (const p of song.patterns) for (const l of p.lanes) if (map(l.target) === null) n++;
  for (const l of song.songLanes) if (map(l.target) === null) n++;
  for (const m of song.macros) for (const t of m?.targets ?? []) if (map(t.id) === null) n++;
  return n;
}

/** An id map that removes every target on channel `ch`'s slots in `slots`, and keeps the rest. */
export const dropSlots = (ch: number, slots: readonly number[]) => (id: number): number | null => {
  const d = decodeInsertParamId(id);
  return d && d.ch === ch && slots.includes(d.slot) ? null : id;
};

/** An id map that swaps channel `ch`'s slots a and b. */
export const swapSlots = (ch: number, a: number, b: number) => (id: number): number | null => {
  const d = decodeInsertParamId(id);
  if (!d || d.ch !== ch || (d.slot !== a && d.slot !== b)) return id;
  return insertId(ch, d.slot === a ? b : a, d.index);
};

/** Whether an id is one of channel `ch`'s insert params. */
const isOnChannel = (id: number, ch: number) => decodeInsertParamId(id)?.ch === ch;

// ---------------------------------------------------------------- structural edits
// Each returns the id map it applied, so the app can remap MIDI bindings and overrides the same way.

/** Put a new effect of `type` in channel `ch`'s first empty slot. Returns the slot, or null if all are used. */
export function addInsert(song: Targets, ch: number, type: number): number | null {
  const list = song.channels[ch].inserts;
  const slot = list.findIndex((x) => x === null);
  if (slot < 0) return null;
  list[slot] = newInsert(type);
  return slot;
}

/** Empty a slot, removing its lanes and macro targets. */
export function removeInsert(song: Targets, ch: number, slot: number): (id: number) => number | null {
  const map = dropSlots(ch, [slot]);
  song.channels[ch].inserts[slot] = null;
  remapSongTargets(song, map);
  return map;
}

/** Give a slot another type with its defaults. Its old lanes and macro targets go: eq.hz is not another type's param 3. */
export function retypeInsert(song: Targets, ch: number, slot: number, type: number): (id: number) => number | null {
  const map = dropSlots(ch, [slot]);
  song.channels[ch].inserts[slot] = newInsert(type);
  remapSongTargets(song, map);
  return map;
}

/** Swap two slots of a channel, with their lanes and macro targets. */
export function swapInserts(song: Targets, ch: number, a: number, b: number): (id: number) => number | null {
  const list = song.channels[ch].inserts;
  [list[a], list[b]] = [list[b], list[a]];
  const map = swapSlots(ch, a, b);
  remapSongTargets(song, map);
  return map;
}

/** A copy of a channel's chain, for pasting. */
export const copyChain = (song: Targets, ch: number): (Insert | null)[] => structuredClone(song.channels[ch].inserts);

/**
 * Replace channel `ch`'s chain with a copied one. The lanes and macro targets on the old chain go,
 * and the copy brings none: lanes belong to the channel they were written for.
 */
export function pasteChain(song: Targets, ch: number, chain: readonly (Insert | null)[]): (id: number) => number | null {
  const map = (id: number) => (isOnChannel(id, ch) ? null : id);
  song.channels[ch].inserts = sanitiseInserts(structuredClone(chain));
  remapSongTargets(song, map);
  return map;
}
