import { test } from "node:test";
import assert from "node:assert/strict";
import { LiveOverrides, type Clock } from "./overrides.ts";

/** A manual clock and a sender that records every batch. */
function rig() {
  let now = 0, next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: Clock = {
    set: (fn, ms) => { timers.set(next, { at: now + ms, fn }); return next++; },
    clear: (h) => { timers.delete(h); },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [h, t] of [...timers].sort((x, y) => x[1].at - y[1].at)) {
      if (t.at <= now && timers.has(h)) { timers.delete(h); t.fn(); }
    }
  };
  const sent: [number, number][][] = [];
  let latch = false;
  const o = new LiveOverrides((p) => sent.push(p.map(([id, v]) => [id, v])), clock, () => latch);
  return { o, sent, advance, timers, setLatch: (on: boolean) => { latch = on; } };
}
const released = (batch: [number, number][]) => batch.every(([, v]) => Number.isNaN(v));

test("a gesture is one batch, and a release sends one batch of NaNs", () => {
  const { o, sent } = rig();
  o.write("macro:0", [[1, 0.5], [2, 0.7], [3, 0.1]]);
  assert.deepEqual(sent, [[[1, 0.5], [2, 0.7], [3, 0.1]]]);
  o.release("macro:0");
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].map(([id]) => id), [1, 2, 3]);
  assert.ok(released(sent[1]));
  assert.equal(o.size, 0);
});

test("a timer holds at 399 ms and releases at 400 ms, and a newer move restarts it", () => {
  const { o, sent, advance } = rig();
  o.write("param:1", [[1, 0.2]], 400);
  advance(300);
  o.write("param:1", [[1, 0.3]], 400); // the first timer is now stale
  advance(399);
  assert.equal(o.value(1), 0.3, "399 ms after the last move it still holds");
  advance(1);
  assert.equal(o.value(1), undefined);
  assert.ok(released(sent.at(-1)!));
  assert.equal(sent.length, 3);
});

test("the last write wins in both directions, and a release never cuts another owner's write", () => {
  const { o, sent } = rig();
  // A macro over a direct control.
  o.write("param:1", [[1, 0.2]]);
  o.write("macro:0", [[1, 0.9], [2, 0.5]]);
  o.release("param:1", [1]);
  assert.equal(o.value(1), 0.9, "the slider's release left the macro's value");
  // A direct control over a macro.
  o.write("param:2", [[2, 0.1]]);
  o.release("macro:0");
  assert.equal(o.value(2), 0.1, "the macro released only param 1");
  assert.equal(o.value(1), undefined);
  assert.deepEqual(sent.at(-1), [[1, NaN]]);
  // A throw over a macro, then the macro's release.
  o.write("macro:1", [[4, 0.3]]);
  o.write("throw:4", [[4, 1]]);
  o.release("macro:1");
  assert.equal(o.value(4), 1);
  o.release("throw:4");
  assert.equal(o.value(4), undefined);
});

test("a stale timer does nothing once another owner has written", () => {
  const { o, advance } = rig();
  o.write("param:1", [[1, 0.2]], 400);
  o.write("macro:0", [[1, 0.6]]);
  advance(1000);
  assert.equal(o.value(1), 0.6);
});

test("latch keeps what a timer would release, and turning it off releases nothing", () => {
  const { o, sent, advance, setLatch } = rig();
  o.write("param:1", [[1, 0.2]], 400);
  setLatch(true);
  advance(500);
  assert.equal(o.value(1), 0.2);
  setLatch(false);
  advance(500);
  assert.equal(o.value(1), 0.2);
  assert.equal(sent.length, 1);
});

test("reset forgets without sending and cancels timers, and release all sends one batch", () => {
  const { o, sent, timers } = rig();
  o.write("param:1", [[1, 0.2]], 400);
  o.write("macro:0", [[2, 0.4], [3, 0.5]]);
  o.reset(); // a replace load: the engine has already dropped them
  assert.equal(o.size, 0);
  assert.equal(timers.size, 0);
  assert.equal(sent.length, 2);
  o.write("macro:0", [[2, 0.4], [3, 0.5]]);
  o.releaseAll(); // undo or a song load
  assert.equal(sent.length, 4);
  assert.ok(released(sent[3]));
  o.releaseAll();
  assert.equal(sent.length, 4, "nothing held, nothing sent");
});

test("removing one target releases it only if the macro owns it", () => {
  const { o } = rig();
  o.write("macro:0", [[1, 0.2], [2, 0.3]]);
  o.write("param:2", [[2, 0.8]]);
  o.release("macro:0", [2]);
  assert.equal(o.value(2), 0.8);
  o.release("macro:0", [1]);
  assert.equal(o.value(1), undefined);
});

test("a queued replace goes before a write is recorded, so the write keeps its owner", () => {
  const sent: [number, number][][] = [];
  let replaceQueued = true;
  const clock: Clock = { set: () => 1, clear: () => {} };
  // As in the app: flushing the replace resets the tracker, which must happen before the write lands.
  const o: LiveOverrides = new LiveOverrides((p) => sent.push(p), clock, () => false, () => {
    if (replaceQueued) { replaceQueued = false; o.reset(); }
  });
  o.write("param:1:ui", [[1, 0.4]]);
  assert.equal(o.value(1), 0.4);
  assert.equal(o.size, 1);
  o.releaseAll();
  assert.deepEqual(sent.at(-1), [[1, NaN]]);
});

test("a screen release never cuts a MIDI move on the same macro, and drop clears any owner", () => {
  const { o } = rig();
  o.write("macro:0:ui", [[1, 0.2], [2, 0.3]]);
  o.write("macro:0:midi", [[1, 0.5], [2, 0.6]]);
  o.release("macro:0:ui"); // the slider's pointer lifts after MIDI has moved the macro
  assert.equal(o.value(1), 0.5);
  assert.equal(o.value(2), 0.6);
  o.drop([2]); // a mixer edit of the base value
  assert.equal(o.value(2), undefined);
  assert.equal(o.owner(1), "macro:0:midi");
});
