// Dub macros (PLAN.md §20.1): one control morphs several params between two captured ends.
import { fromNorm, toNorm } from "./music.ts";
import { G } from "../contract.gen.ts";
import { validDuckValue } from "./duck.ts";
import { ctxChannels, globalId, isAutomatable, isStepOnly, paramForId, type ParamCtx } from "./params.ts";

const DUCK_ID = globalId(G.duckSource);

export const MACRO_SLOTS = 8;
/** One macro must always fit the lanes of one pattern. */
export const MACRO_TARGETS = 8;
/** MIDI bindings to macro slot k store this plus k, outside every param id space. */
export const MACRO_ID_BASE = 4096;
export const MACRO_NAME_MAX = 24;

export interface MacroTarget {
  /** An automatable global, channel or insert param id. */
  id: number;
  /** Values at position 0 (A) and 1 (B), in the param's own units. */
  a: number;
  b: number;
}

export interface Macro {
  name: string;
  targets: MacroTarget[];
}

/** Fixed slots: deleting a macro empties its slot, so MIDI bindings to slots stay put. */
export type MacroSlots = (Macro | null)[];

export const emptyMacros = (): MacroSlots => Array.from({ length: MACRO_SLOTS }, () => null);

export const macroSlotOf = (bindingId: number): number | null =>
  bindingId >= MACRO_ID_BASE && bindingId < MACRO_ID_BASE + MACRO_SLOTS ? bindingId - MACRO_ID_BASE : null;

/** Clamp a value into a param's range, rounding enums and toggles. Pass the song for an insert param. */
export function clampToSpec(id: number, v: number, ctx?: ParamCtx): number {
  const spec = paramForId(id, ctx)!.spec;
  const x = Math.max(spec.min, Math.min(spec.max, v));
  return spec.curve === "enum" || spec.curve === "toggle" ? Math.round(x) : x;
}

function sanitiseTarget(raw: unknown, channels: ParamCtx): MacroTarget | null {
  if (!raw || typeof raw !== "object") return null;
  const { id, a, b } = raw as Record<string, unknown>;
  if (typeof id !== "number" || !Number.isInteger(id) || !isAutomatable(id, channels)) return null;
  if (typeof a !== "number" || !Number.isFinite(a) || typeof b !== "number" || !Number.isFinite(b)) return null;
  const ends = { a: clampToSpec(id, a, channels), b: clampToSpec(id, b, channels) };
  // A duck source end must be one of the song's channels, or none.
  if (id === DUCK_ID) { const n = ctxChannels(channels); ends.a = validDuckValue(ends.a, n); ends.b = validDuckValue(ends.b, n); }
  return { id, ...ends };
}

function sanitiseMacro(raw: unknown, slot: number, channels: ParamCtx): Macro | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, MACRO_NAME_MAX) : `macro ${slot + 1}`;
  const targets: MacroTarget[] = [];
  const seen = new Set<number>();
  for (const t of Array.isArray(r.targets) ? r.targets : []) {
    const ok = sanitiseTarget(t, channels);
    if (!ok || seen.has(ok.id)) continue; // the first valid target for a param wins
    seen.add(ok.id);
    targets.push(ok);
  }
  if (!targets.length) return null;
  return { name, targets: targets.slice(0, MACRO_TARGETS) };
}

/**
 * Bring a song's `macros` field into shape, whatever it holds. Targets the context (the song, or a
 * channel count) does not have are dropped: channels at or above its count, and insert params
 * on slots that do not define them.
 */
export function sanitiseMacros(raw: unknown, channels: ParamCtx): MacroSlots {
  const list = Array.isArray(raw) ? raw : [];
  return Array.from({ length: MACRO_SLOTS }, (_, i) => sanitiseMacro(list[i], i, channels));
}

/** A target's value at position m. Ends are exact, and step-only params switch at 0.5. */
export function morphValue(t: MacroTarget, m: number, ctx?: ParamCtx): number {
  if (m <= 0) return t.a;
  if (m >= 1) return t.b;
  if (isStepOnly(t.id, ctx)) return m < 0.5 ? t.a : t.b;
  const spec = paramForId(t.id, ctx)!.spec;
  return fromNorm(spec, (1 - m) * toNorm(spec, t.a) + m * toNorm(spec, t.b));
}

/** Every target's value at position m, or null for a non-finite position. */
export function macroValues(macro: Macro, m: number, ctx?: ParamCtx): [number, number][] | null {
  if (!Number.isFinite(m)) return null;
  const x = Math.max(0, Math.min(1, m));
  return macro.targets.map((t) => [t.id, morphValue(t, x, ctx)]);
}
