import { test } from "node:test";
import assert from "node:assert/strict";
import { trimUndo, UNDO_MAX_CHARS, UNDO_MAX_STEPS, UNDO_MIN_STEPS } from "./undo.ts";

test("the undo history keeps at most UNDO_MAX_STEPS steps", () => {
  const stack = Array.from({ length: UNDO_MAX_STEPS + 5 }, (_, i) => ({ song: String(i) }));
  trimUndo(stack);
  assert.equal(stack.length, UNDO_MAX_STEPS);
  assert.equal(stack[0].song, "5");
});

test("the undo history drops its oldest steps past the size limit, keeping the newest few", () => {
  const big = "x".repeat(UNDO_MAX_CHARS / 16);
  const stack = Array.from({ length: 40 }, () => ({ song: big }));
  trimUndo(stack);
  assert.ok(stack.reduce((n, s) => n + s.song.length, 0) <= UNDO_MAX_CHARS);
  assert.equal(stack.length, 16);
  const huge = Array.from({ length: UNDO_MIN_STEPS + 3 }, () => ({ song: "x".repeat(UNDO_MAX_CHARS) }));
  trimUndo(huge);
  assert.equal(huge.length, UNDO_MIN_STEPS);
});
