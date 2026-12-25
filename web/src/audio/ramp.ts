// Click-free gain changes (PLAN.md §20.18): a linear ramp retargeted from the value the param
// actually has, even in the middle of an earlier ramp.

/** Scheduled a little ahead, so the audio thread has not passed the hold point yet. */
export const RAMP_LOOKAHEAD = 0.005;

/** The last ramp scheduled on each param, to know whether one is still in progress. */
const ramps = new WeakMap<AudioParam, { from: number; start: number; to: number; end: number }>();

function valueAt(r: { from: number; start: number; to: number; end: number }, t: number) {
  if (t >= r.end) return r.to;
  if (t <= r.start) return r.from;
  return r.from + ((r.to - r.from) * (t - r.start)) / (r.end - r.start);
}

/**
 * Ramp `p` linearly to `to` over `seconds`, starting `RAMP_LOOKAHEAD` after `now`. A param must
 * only be automated through this function.
 * - Idle (no ramp in progress at the start point): the ramp starts from the settled value.
 * - Mid-ramp, with `cancelAndHoldAtTime`: the ramp in progress is held at its exact value.
 * - Mid-ramp without it (Firefox): the value is computed from the recorded ramp, and the new
 *   ramp starts at `now`, so it can be off by however far the audio thread is ahead.
 */
export function retarget(p: AudioParam, to: number, now: number, seconds: number) {
  const r = ramps.get(p);
  let t = now + RAMP_LOOKAHEAD, from: number;
  if (!r || t >= r.end) {
    // Chrome's cancelAndHoldAtTime inserts no hold when nothing is in progress, and the next ramp
    // would then start from the previous event's time: set the value explicitly.
    from = r ? r.to : p.value;
    p.cancelScheduledValues(t);
    p.setValueAtTime(from, t);
  } else if (typeof p.cancelAndHoldAtTime === "function") {
    from = valueAt(r, t);
    p.cancelAndHoldAtTime(t);
  } else {
    t = now;
    from = valueAt(r, t);
    p.cancelScheduledValues(t);
    p.setValueAtTime(from, t);
  }
  p.linearRampToValueAtTime(to, t + seconds);
  ramps.set(p, { from, start: t, to, end: t + seconds });
}
