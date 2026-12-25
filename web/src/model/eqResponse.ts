// The magnitude response of a channel's EQ: the built-in bell and every eq insert (PLAN.md §33.5).
// The engine's filters are TPT state-variable sections, which are bilinear transforms of the
// analogue prototypes with a prewarped g. So each response is the analogue one at
// s = j·tan(π·f/sr)/g, with the same k and output mix as the engine.
import { CH, INSERT_TYPE } from "../contract.gen.ts";
import { insertTypeSpec } from "./params.ts";
import type { Insert } from "./inserts.ts";

type C = [number, number];
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const div = (a: C, b: C): C => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
const add = (...xs: C[]): C => xs.reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
const scale = (a: C, k: number): C => [a[0] * k, a[1] * k];

/** Low, band and high outputs of one SVF section at analogue frequency s = jw. */
function svf(w: number, k: number): { low: C; band: C; high: C } {
  const s: C = [0, w];
  const den = add(mul(s, s), scale(s, k), [1, 0]);
  return { low: div([1, 0], den), band: div(s, den), high: div(mul(s, s), den) };
}

/** w for a section at cutoff `hz` (already limited) with g scaled by `gScale`, evaluated at `f`. */
const omega = (f: number, hz: number, sr: number, gScale = 1) => Math.tan((Math.PI * Math.min(f, 0.4999 * sr)) / sr) / (Math.tan((Math.PI * hz) / sr) * gScale);

/** The bell: x + (A² − 1)·k·band, with A = 10^(db/40) and k = 1/(q·A). */
function bell(f: number, hz: number, db: number, q: number, sr: number): C {
  if (db === 0) return [1, 0];
  const A = 10 ** (db / 40), k = 1 / (q * A);
  return add([1, 0], scale(svf(omega(f, hz, sr), k).band, (A * A - 1) * k));
}

/** One eq insert's complex response, before on/mix. */
function eqInsert(f: number, p: readonly number[], sr: number): C {
  const ix = (key: string) => insertTypeSpec(INSERT_TYPE.eq)!.params.find((x) => x.key === key)!.index;
  const shape = Math.round(p[ix("shape")]), hz = Math.min(p[ix("hz")], 0.45 * sr), db = p[ix("db")], q = p[ix("q")];
  const A = 10 ** (db / 40);
  switch (shape) {
    case 0: return bell(f, hz, db, q, sr);
    case 1: case 2: {
      if (db === 0) return [1, 0];
      const S = p[ix("shelfSlope")];
      const k = Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
      if (shape === 1) {
        const r = svf(omega(f, hz, sr, 1 / Math.sqrt(A)), k);
        return add([1, 0], scale(r.band, k * (A - 1)), scale(r.low, A * A - 1));
      }
      const r = svf(omega(f, hz, sr, Math.sqrt(A)), k);
      return add([A * A, 0], scale(r.band, k * (A - A * A)), scale(r.low, 1 - A * A));
    }
    case 3: case 4: {
      const r = svf(omega(f, hz, sr), 1 / q);
      const one = shape === 3 ? r.high : r.low;
      return Math.round(p[ix("slope")]) === 1 ? mul(one, one) : one;
    }
    case 5: {
      const k = 1 / q;
      return add([1, 0], scale(svf(omega(f, hz, sr), k).band, -k));
    }
    default: return [1, 0];
  }
}

/**
 * The gain in dB at frequency `f` of a channel's EQ: its built-in bell, then every eq insert in
 * slot order, each blended by its on and mix as the engine does (dry + w·(wet − dry)).
 */
export function eqGainDb(f: number, channelParams: readonly number[], inserts: readonly (Insert | null)[], sr = 48000): number {
  let h = bell(f, Math.min(channelParams[CH.eqHz], 0.45 * sr), channelParams[CH.eqDb], channelParams[CH.eqQ], sr);
  for (const ins of inserts) {
    if (!ins || ins.type !== INSERT_TYPE.eq) continue;
    const w = (ins.params[0] ? 1 : 0) * ins.params[1];
    if (w === 0) continue;
    const wet = eqInsert(f, ins.params, sr);
    h = mul(h, add([1 - w, 0], scale(wet, w)));
  }
  return 10 * Math.log10(Math.max(1e-24, h[0] * h[0] + h[1] * h[1]));
}
