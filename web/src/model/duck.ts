// The sidechain duck source (global duckSource, PLAN.md §30.3): channel 0 to 63, or 64 for none.
// Older songs used a smaller range whose last value meant none: 0 to 8 for versions 1 to 6, and
// 0 to 16 for versions 7 to 14. Their "none" becomes 64, and their lane points are decoded with
// the old range, exactly as the engine of their version did, then encoded again over 0 to 64.
import { BLOB, G, GLOBAL_PARAMS } from "../contract.gen.ts";

const SPEC = GLOBAL_PARAMS.find((p) => p.index === G.duckSource)!;
/** The duckSource value that means no duck source. */
export const DUCK_NONE = SPEC.max;

/** The old "none" (and the old range's maximum) of a song version before 15. */
export const oldDuckNone = (version: number): number => (version <= BLOB.legacyLayout.maxVersion ? BLOB.legacyLayout.channels : 16);

/**
 * The selector the engine plays for a stored lane point code `q` on an enum over 0 to `max`, with
 * its f32 arithmetic: n = q / pointMax, value = 0 + max × n, then floor(value + 0.5).
 */
export function duckSelector(q: number, max: number = DUCK_NONE): number {
  const n = Math.fround(q / BLOB.pointMax);
  const value = Math.fround(0 + Math.fround(max * n));
  return Math.floor(Math.fround(value + 0.5));
}

/** The point code for a selector over 0 to 64. */
export const duckPointCode = (selector: number): number => Math.round((selector * BLOB.pointMax) / DUCK_NONE);

/** The code the web's encoder writes for a normalised point. */
export const pointCode = (n: number): number => Math.round(Math.max(0, Math.min(1, n)) * BLOB.pointMax);

/** An old song's duckSource value on the 0..64 range: whole, inside the old range, and its none moved to 64. */
export function migrateDuckValue(v: unknown, oldNone: number): unknown {
  if (typeof v !== "number" || !Number.isFinite(v)) return v;
  const x = Math.round(Math.max(0, Math.min(oldNone, v)));
  return x === oldNone ? DUCK_NONE : x;
}

/**
 * An old song's normalised duckSource lane point on the 0..64 range. The old selector comes from
 * the code the encoder wrote for the point, decoded with the old range; the new point is the
 * exact code for that selector. A raw point is never rescaled.
 */
export function migrateDuckPoint(n: unknown, oldNone: number): unknown {
  if (typeof n !== "number" || !Number.isFinite(n)) return n;
  const old = duckSelector(pointCode(n), oldNone);
  return duckPointCode(old === oldNone ? DUCK_NONE : old) / BLOB.pointMax;
}

/** A duckSource value that is valid for a song of `channels` channels: a channel below the count, or none. */
export function validDuckValue(v: number, channels: number): number {
  const x = Math.round(v);
  return x >= 0 && x < channels ? x : DUCK_NONE;
}

/** A point code that is valid for a song of `channels` channels: one that selects a channel below the count, or none. */
export function validDuckCode(q: number, channels: number): number {
  const sel = duckSelector(q);
  return sel < channels || sel === DUCK_NONE ? q : BLOB.pointMax;
}
