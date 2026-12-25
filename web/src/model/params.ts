// Param ids (spec/contract.json paramIdSpace) and automation targets.
// Channel ids come in two banks (PLAN.md §30.3): channels 0 to 15 keep 256 to 767, and channels
// 16 to 63 use 2048 to 3583. Insert ids (PLAN.md §33.5) start at 8192, and what one means
// depends on its slot's type, so resolving it needs the song. The generated codecs are the only
// place that knows the layouts.
import {
  CHANNEL_PARAMS, GLOBAL_PARAMS, INSERT_TYPES, LIMITS, PARAM_ID_SPACE, channelParamId, decodeChannelParamId, decodeInsertParamId,
  insertParamId, type Automation, type ParamSpec,
} from "../contract.gen.ts";

export const globalId = (index: number) => PARAM_ID_SPACE.global.base + index;

/** The public id of channel `ch`'s param `index`. Throws for a channel or index outside every bank. */
export function channelId(ch: number, index: number): number {
  const id = channelParamId(ch, index);
  if (id === undefined) throw new RangeError(`no param id for channel ${ch}, index ${index}`);
  return id;
}

/** The public id of channel `ch`'s insert `slot`, param `index`. Throws out of range. */
export function insertId(ch: number, slot: number, index: number): number {
  const id = insertParamId(ch, slot, index);
  if (id === undefined) throw new RangeError(`no insert id for channel ${ch}, slot ${slot}, index ${index}`);
  return id;
}

/**
 * What a param id is resolved against: a channel count, or a song (anything with channels that
 * may hold inserts). Only a song resolves insert ids, because their meaning depends on the
 * slot's type. A count resolves globals and channel params, as before.
 */
export type ParamCtx = number | { channels: readonly { inserts?: readonly ({ type: number } | null)[] }[] };

/** The channel count a context stands for. */
export const ctxChannels = (ctx: ParamCtx): number => (typeof ctx === "number" ? ctx : ctx.channels.length);

export interface ParamRef { id: number; spec: ParamSpec; scope: "global" | "channel" | "insert"; ch: number; slot: number }

/** The spec of an insert type, or undefined for 0 and unknown types. */
export const insertTypeSpec = (type: number) => INSERT_TYPES.find((t) => t.id === type);

/**
 * Resolve a global, channel or insert param id. Instrument ids are not live-controllable. A
 * channel id is valid only on a channel below the context's count. An insert id needs a song
 * context, and is valid only on a used slot whose type defines that index.
 */
export function paramForId(id: number, ctx: ParamCtx = LIMITS.channels): ParamRef | null {
  if (!Number.isInteger(id)) return null;
  const g = PARAM_ID_SPACE.global;
  if (id >= g.base && id < g.base + g.slots) {
    const spec = GLOBAL_PARAMS.find((p) => p.index === id - g.base);
    return spec ? { id, spec, scope: "global", ch: -1, slot: -1 } : null;
  }
  const ins = decodeInsertParamId(id);
  if (ins) {
    if (typeof ctx === "number" || ins.ch >= ctx.channels.length) return null;
    const type = ctx.channels[ins.ch].inserts?.[ins.slot]?.type;
    const spec = type ? insertTypeSpec(type)?.params.find((p) => p.index === ins.index) : undefined;
    return spec ? { id, spec, scope: "insert", ch: ins.ch, slot: ins.slot } : null;
  }
  const c = decodeChannelParamId(id);
  if (!c || c.ch >= ctxChannels(ctx)) return null;
  const spec = CHANNEL_PARAMS.find((p) => p.index === c.index);
  return spec ? { id, spec, scope: "channel", ch: c.ch, slot: -1 } : null;
}

/**
 * The first song version in which a target id can exist: its param's `since`, or its channel
 * bank's `since` if that is later. Insert ids exist from the insert bank's `since`. Undefined for
 * an id that is not a global, channel or insert param id.
 */
export function targetSince(id: number): number | undefined {
  if (decodeInsertParamId(id)) return PARAM_ID_SPACE.insert.since;
  const p = paramForId(id);
  if (!p) return undefined;
  return p.scope === "channel" ? Math.max(p.spec.since, decodeChannelParamId(id)!.since) : p.spec.since;
}

/** Lane interpolation the contract allows for a target: "none", "step", or "linear" (step or linear). */
export const laneInterpAllowed = (id: number, ctx?: ParamCtx): Automation => paramForId(id, ctx)?.spec.automation ?? "none";

/** Params that automation lanes may target, in a context (a song, or a channel count). */
export const isAutomatable = (id: number, ctx?: ParamCtx) => laneInterpAllowed(id, ctx) !== "none";

/** Targets whose lanes must use step interpolation. */
export const isStepOnly = (id: number, ctx?: ParamCtx) => laneInterpAllowed(id, ctx) === "step";

export const isEnumParam = (id: number, ctx?: ParamCtx) => paramForId(id, ctx)?.spec.curve === "enum";

/** Every automatable param id in a context, globals first, then each channel with its inserts. */
export function automatableIds(ctx: ParamCtx): number[] {
  const ids: number[] = [];
  for (const p of GLOBAL_PARAMS) if (isAutomatable(globalId(p.index))) ids.push(globalId(p.index));
  for (let ch = 0; ch < ctxChannels(ctx); ch++) {
    for (const p of CHANNEL_PARAMS) if (isAutomatable(channelId(ch, p.index))) ids.push(channelId(ch, p.index));
    if (typeof ctx === "number") continue;
    (ctx.channels[ch].inserts ?? []).forEach((ins, slot) => {
      for (const p of (ins && insertTypeSpec(ins.type)?.params) || []) if (p.automation !== "none") ids.push(insertId(ch, slot, p.index));
    });
  }
  return ids;
}

/** The parts of a song that hold base values. */
interface ValueHolder {
  globals: number[];
  channels: { params: number[]; inserts?: ({ params: number[] } | null)[] }[];
}

/** A resolved param's base (song) value. */
export function baseOf(song: ValueHolder, p: ParamRef): number {
  if (p.scope === "global") return song.globals[p.spec.index];
  if (p.scope === "insert") return song.channels[p.ch].inserts?.[p.slot]?.params[p.spec.index] ?? p.spec.default;
  return song.channels[p.ch].params[p.spec.index];
}

/** Set a resolved param's base (song) value. */
export function setBase(song: ValueHolder, p: ParamRef, v: number): void {
  if (p.scope === "global") song.globals[p.spec.index] = v;
  else if (p.scope === "insert") { const ins = song.channels[p.ch].inserts?.[p.slot]; if (ins) ins.params[p.spec.index] = v; }
  else song.channels[p.ch].params[p.spec.index] = v;
}
