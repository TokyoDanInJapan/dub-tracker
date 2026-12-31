import { test } from "node:test";
import assert from "node:assert/strict";
import { integratedLoudness } from "./loudness.ts";
import { MeterCore } from "./meterCore.ts";

const RATE = 48000;
/** A test programme: a decaying chord with a quiet passage, so gating matters. */
function programme(seconds: number): [Float32Array, Float32Array] {
  const n = RATE * seconds, l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE, env = t % 4 < 3 ? 0.4 * Math.exp(-(t % 1) * 2) : 0.01;
    l[i] = env * Math.sin(2 * Math.PI * 110 * t) + 0.05 * Math.sin(2 * Math.PI * 1900 * t);
    r[i] = env * Math.sin(2 * Math.PI * 165 * t + 0.4) + 0.05 * Math.sin(2 * Math.PI * 1900 * t);
  }
  return [l, r];
}

test("the worklet path (128-frame quanta) and the worker path (1 s chunks) agree to 0.01 LU", () => {
  const [l, r] = programme(12);
  const core = new MeterCore(RATE, true);
  core.startCapture(10, 7);
  let result: { captured: number | null; id: number } | null = null;
  for (let i = 0; i < l.length; i += 128) {
    const done = core.process(l.subarray(i, i + 128), r.subarray(i, i + 128));
    if (done) result = done;
  }
  const offline = integratedLoudness([l, r], RATE, 0, RATE * 10);
  assert.ok(result && result.id === 7 && result.captured !== null);
  assert.ok(Math.abs(result.captured! - offline!) < 0.01, `capture ${result.captured} against offline ${offline}`);
  const whole = integratedLoudness([l, r], RATE);
  assert.ok(Math.abs(core.summary().integrated! - whole!) < 0.01, "live integrated against the whole buffer");
});

test("a cancelled capture reports nothing, and the peak resets at each summary", () => {
  const core = new MeterCore(RATE, false);
  const q = new Float32Array(128).fill(0.5);
  core.startCapture(0.01, 1);
  core.cancelCapture();
  for (let i = 0; i < 10; i++) assert.equal(core.process(q, q), null);
  assert.equal(core.summary().peak, 0.5);
  assert.equal(core.summary().peak, 0);
  assert.equal(core.summary().analysis, null, "the bus meter does not analyse");
});

test("budget: the meter's whole 128-frame path stays under 10% of a quantum at p99", () => {
  // What the worklet does per quantum: loudness, analysis, peak, an active capture, and every
  // 4800 frames a summary that is structured-cloned for posting. 267 µs is 10% of 128 frames at 48 kHz.
  const [l, r] = programme(4);
  const times: number[] = [];
  for (let rep = 0; rep < 4; rep++) {
    const core = new MeterCore(RATE, true);
    core.startCapture(10, 1);
    let since = 0;
    for (let i = 0; i + 128 <= l.length; i += 128) {
      const t0 = performance.now();
      const done = core.process(l.subarray(i, i + 128), r.subarray(i, i + 128));
      if (done) structuredClone(done);
      since += 128;
      if (since >= 4800) { since = 0; structuredClone(core.summary()); }
      times.push(performance.now() - t0);
    }
  }
  times.sort((p, q) => p - q);
  const p99 = times[Math.floor(times.length * 0.99)] * 1000, max = times[times.length - 1] * 1000;
  console.log(`meter quantum p99 ${p99.toFixed(0)} µs, max ${max.toFixed(0)} µs`);
  assert.ok(p99 < 267, `p99 ${p99.toFixed(0)} µs per quantum`);
});
