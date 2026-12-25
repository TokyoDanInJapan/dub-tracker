import { test } from "node:test";
import assert from "node:assert/strict";
import { Analysis, BANDS } from "./analysis.ts";

const RATE = 48000;
const tone = (hz: number, amp: number, seconds = 4, phase = 0) =>
  Float32Array.from({ length: RATE * seconds }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE + phase));

test("band levels put a tone's power in its band", () => {
  const a = new Analysis(RATE);
  const x = tone(400, 0.3); // 250-600 Hz band
  a.push(x, x);
  const s = a.summary();
  const loud = s.bands.indexOf(Math.max(...s.bands.map((b) => b ?? -Infinity)));
  assert.equal(BANDS[loud][0], 250);
  assert.ok((s.bands[loud] ?? -99) > -0.5, `the tone's band holds almost all the power: ${s.bands[loud]}`);
});

test("crest factor: a sine reads 3.01 dB, and an impulse between polls is caught", () => {
  const a = new Analysis(RATE);
  const x = tone(1000, 0.5);
  a.push(x, x);
  assert.ok(Math.abs((a.summary().crest ?? 0) - 3.01) < 0.05, `sine crest ${a.summary().crest}`);
  // One sample at full scale, pushed between two summaries, must show in the peak.
  const b = new Analysis(RATE);
  const quiet = tone(1000, 0.01, 2);
  b.push(quiet, quiet);
  const before = b.summary().crest!;
  const imp = new Float32Array(4096); imp[100] = 1;
  b.push(imp, imp);
  const after = b.summary().crest!;
  assert.ok(after > before + 20, `impulse raised the crest from ${before} to ${after}`);
});

test("side against mid: mono reads mono, an anti-phase pair reads side well above mid", () => {
  const a = new Analysis(RATE);
  const x = tone(500, 0.3);
  a.push(x, x);
  assert.equal(a.summary().sideMid[1], "mono");
  const b = new Analysis(RATE);
  const y = Float32Array.from(x, (v) => -v);
  b.push(x, y);
  const sm = b.summary().sideMid[1];
  assert.ok(typeof sm === "number" && sm >= 30, `anti-phase side/mid ${sm}`);
  // A half-width signal: R a quieter copy of L gives a finite, negative side/mid.
  const c = new Analysis(RATE);
  c.push(x, Float32Array.from(x, (v) => v * 0.5));
  const half = c.summary().sideMid[1];
  assert.ok(typeof half === "number" && Math.abs(half - 10 * Math.log10(0.25 ** 2 / 0.75 ** 2)) < 0.3, `half-width side/mid ${half}`);
});

test("silence reads nothing", () => {
  const a = new Analysis(RATE);
  const z = new Float32Array(RATE);
  a.push(z, z);
  const s = a.summary();
  assert.equal(s.crest, null);
  assert.ok(s.bands.every((b) => b === null));
});
