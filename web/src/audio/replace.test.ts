import { test } from "node:test";
import assert from "node:assert/strict";
import { LOAD_MODE } from "../contract.gen.ts";
import { ReplaceTracker } from "./replace.ts";

test("a status older than the last replace is not trusted", () => {
  const t = new ReplaceTracker();
  assert.equal(t.settled(undefined, false), false, "no status yet");
  assert.equal(t.settled(0, false), true);
  t.sent(LOAD_MODE.replace, 1); // turns oversampling on
  t.sent(LOAD_MODE.edit, 2); // undo turns it off again, before any new status
  assert.equal(t.settled(0, false), false, "the stale status predates the replace");
  assert.equal(t.settled(1, false), true);
  assert.equal(t.settled(2, false), true, "a later edit implies the replace was processed");
  assert.equal(t.settled(2, true), false, "a queued replace is not settled");
  t.sent(LOAD_MODE.replace, 3);
  assert.equal(t.settled(2, false), false, "a rejected replace never advances the applied revision");
});
