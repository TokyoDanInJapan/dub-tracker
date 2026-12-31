import { test } from "node:test";
import assert from "node:assert/strict";
import { MATCH_CAP_DB, Matcher, appliedDb, type Transport } from "./match.ts";

const on: Transport = { playing: true, generation: 1 };
const off: Transport = { playing: false, generation: 2 };

test("applied level: match plus trim, capped at +6 dB, no match counts as 0", () => {
  assert.equal(appliedDb(null, 0), 0);
  assert.equal(appliedDb(null, -3), -3);
  assert.equal(appliedDb(-4.5, 1.5), -3);
  assert.equal(appliedDb(5, 3), MATCH_CAP_DB);
  assert.equal(appliedDb(-20, 0), -20, "no lower cap: a loud reference is turned down as far as needed");
});

test("a capture matches mix minus reference, and the trim is clamped to ±12 dB", () => {
  const m = new Matcher();
  const { id } = m.start(on, -9);
  assert.notEqual(id, null);
  assert.match(m.finish(id!, -14, -9, on)!, /Matched/);
  assert.equal(m.matchDb, -5);
  m.setManual(20);
  assert.equal(m.manualDb, 12);
  assert.equal(m.applied, 6, "-5 + 12 is capped");
  m.setManual(-30);
  assert.equal(m.manualDb, -12);
});

test("invalid captures keep the previous match and say why", () => {
  const m = new Matcher();
  assert.equal(m.start(off, -9).id, null, "song stopped");
  assert.equal(m.start(on, null).id, null, "no reference loudness yet");
  const a = m.start(on, -9).id!;
  m.finish(a, -12, -9, on);
  assert.equal(m.matchDb, -3);
  // Silence: no gated blocks.
  const b = m.start(on, -9).id!;
  assert.match(m.finish(b, null, -9, on)!, /silent/);
  assert.equal(m.matchDb, -3);
  // Interrupted by Stop: the late result is stale and ignored.
  const c = m.start(on, -9).id!;
  assert.match(m.interrupt()!, /cancelled/);
  assert.equal(m.finish(c, -30, -9, on), null);
  assert.equal(m.matchDb, -3);
  assert.equal(m.interrupt(), null, "nothing to interrupt");
  // Stopped (or stopped and started again) before the stop was noticed: the result is refused.
  const d = m.start(on, -9).id!;
  assert.match(m.finish(d, -30, -9, off)!, /cancelled/);
  const e = m.start(on, -9).id!;
  assert.match(m.finish(e, -30, -9, { playing: true, generation: 5 })!, /cancelled/);
  assert.equal(m.matchDb, -3);
});

test("Re-match replaces the held match; a stale result from an older capture is ignored", () => {
  const m = new Matcher();
  const a = m.start(on, -10).id!;
  m.finish(a, -16, -10, on);
  assert.equal(m.matchDb, -6);
  // The match holds across a breakdown: nothing but a finished capture changes it.
  const old = a;
  const b = m.start(on, -10).id!;
  assert.equal(m.finish(old, -40, -10, on), null, "an older capture's result");
  assert.equal(m.matchDb, -6);
  m.finish(b, -12, -10, on);
  assert.equal(m.matchDb, -2);
  m.clear();
  assert.equal(m.matchDb, null);
  assert.equal(m.applied, 0);
});
