// songrun.ts: a visit covers every entry it is asked for and ends, also when a pattern repeats or the song is one entry long.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptySong, newPattern } from "../../web/src/model/song.ts";
import { entries, startEngine, visit } from "./songrun.ts";

function rowsVisited(order: number[], start: number, from: number, to: number): Map<number, Set<number>> {
  const s = emptySong(), seen = new Map<number, Set<number>>();
  s.patterns = [newPattern("a", s.channels.length), newPattern("b", s.channels.length)];
  s.order = order;
  visit(s, startEngine(s, 22050), 22050, start, from, to, 128, (entry, row) => seen.set(entry, (seen.get(entry) ?? new Set()).add(row)));
  return seen;
}

test("a visit reaches every row of the entries asked for, over repeated patterns", () => {
  const seen = rowsVisited([0, 0, 0, 1, 1], 0, 1, 5);
  assert.deepEqual([...seen.keys()], [1, 2, 3, 4]);
  for (const [entry, rows] of seen) assert.equal(rows.size, 64, `rows in entry ${entry}`);
});

test("a visit ends at the end of a song of one entry, which loops onto itself", () => {
  const seen = rowsVisited([0], 0, 0, 1);
  assert.deepEqual([...seen.keys()], [0]);
  assert.equal(seen.get(0)!.size, 64);
});

test("order entries outside the song are refused", () => {
  const s = emptySong();
  s.order = [0, 0];
  assert.deepEqual(entries(s, "0", "2"), [0, 2]);
  for (const [a, b] of [["1", "1"], ["0", "3"], ["-1", "1"], ["x", "1"]]) assert.throws(() => entries(s, a, b));
});
