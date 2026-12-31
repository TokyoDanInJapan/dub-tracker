import { test } from "node:test";
import assert from "node:assert/strict";
import { BLOB } from "../contract.gen.ts";
import { generateEuclid, generateSprinkle } from "../gen/generators.ts";
import { songPosition } from "../app/position.ts";
import { blobLayout, encodeSong } from "./encode.ts";
import { entryStarts, locateRow, patternRows, playedLane, setPatternRows, songRows, validRows } from "./patternRows.ts";
import { emptySong, newPattern, parseSong, sanitiseSong, serialiseSong } from "./song.ts";

/** Three patterns of 48, 64 and 6 rows, played as 0 1 2 0. */
function songOf() {
  const s = emptySong(4);
  s.patterns = [newPattern("a", 4), newPattern("b", 4), newPattern("c", 4)];
  setPatternRows(s.patterns[0], 48);
  setPatternRows(s.patterns[2], 6);
  s.order = [0, 1, 2, 0];
  return s;
}

test("a length is an even number of rows from 2 to 64, and a whole pattern holds none", () => {
  assert.deepEqual([48, 47, 1, -5, 65, 1000, NaN, "12", undefined].map(validRows), [48, 48, 2, 2, 64, 64, 64, 64, 64]);
  const p = newPattern("a", 1);
  assert.ok(!("rows" in p));
  setPatternRows(p, 12);
  assert.equal(p.rows, 12);
  setPatternRows(p, 64);
  assert.ok(!("rows" in p));
});

test("a loaded song keeps its lengths, and a bad one is repaired", () => {
  const s = songOf();
  s.patterns[0].cells[50 * 4].note = 60;
  assert.deepEqual(parseSong(serialiseSong(s)), s, "with the notes past the end");
  assert.ok(!serialiseSong(emptySong(4)).includes('"rows"'));
  const old = JSON.parse(serialiseSong(s));
  old.version = 19;
  assert.equal(parseSong(JSON.stringify(old)).patterns[0].rows, undefined, "no writer before version 20 had lengths");
  (s.patterns[0] as { rows: unknown }).rows = "long";
  s.patterns[2].rows = 7.2;
  assert.deepEqual(sanitiseSong(s).patterns.map(patternRows), [64, 64, 8]);
});

test("entries start where the ones before them end", () => {
  const s = songOf(), starts = entryStarts(s);
  assert.deepEqual(starts, [0, 48, 112, 118, 166]);
  assert.equal(songRows(s), 166);
  for (let n = 0; n < 166; n++) {
    const { entry, row } = locateRow(starts, n);
    assert.equal(starts[entry] + row, n);
    assert.ok(row >= 0 && row < patternRows(s.patterns[s.order[entry]]));
  }
});

test("a played lane counts played rows, and loses the points on rows that never play", () => {
  const s = songOf(), lane = { target: 0, interp: 1 as const, points: [0, 47, 48, 64, 128 + 5, 128 + 6, 192].map((pos) => ({ pos, value: 0.5 })) };
  assert.deepEqual(playedLane(lane, s).points.map((p) => p.pos), [0, 47, 48, 117, 118]);
});

test("the blob holds each length before the cells, and keeps the hidden rows", () => {
  const s = songOf();
  s.patterns[0].cells[63 * 4].note = 60;
  const u8 = new Uint8Array(encodeSong(s)), at = blobLayout(4, 4, s.instruments.length, 3);
  assert.deepEqual([...u8.subarray(at.lengths, at.cells)], [48, 64, 6, 0]);
  assert.equal(u8[at.cells + 63 * 4 * BLOB.cellSize], 60);
});

test("the song position crosses the end of a short pattern, both ways", () => {
  const s = songOf(), row = (48000 * 60) / (s.bpm * 4);
  const st = { playing: true, chaseState: 2, chaseGeneration: 1, chaseLaunchFrame: 0, row: 4, orderIndex: 2, rowStartFrame: row * 200 };
  const at = (rows: number, loop = false) => {
    const p = songPosition(st as never, row * (200 + rows) + 1, s, { sampleRate: 48000, generation: 1, loop });
    return p && [p.orderIndex, p.pattern, p.row];
  };
  assert.deepEqual(at(1), [2, 2, 5]);
  assert.deepEqual(at(2), [3, 0, 0]);
  assert.deepEqual(at(2 + 48), [0, 0, 0]);
  assert.deepEqual(at(-5), [1, 1, 63]);
  assert.deepEqual(at(2, true), [2, 2, 0]);
  assert.deepEqual(at(-5, true), [2, 2, 5]);
});

test("generators write only on rows that play, and end each swell", () => {
  for (const rows of [6, 20, 48, 64]) {
    const p = newPattern("g", 2);
    setPatternRows(p, rows);
    for (let seed = 1; seed < 30; seed++) {
      const euclid = generateEuclid(p, { channel: 0, hits: 7, steps: 16, rotate: 0, rowsPerStep: 1, note: 60, vol: 40, humanise: 0, prob: 100, clear: true, inst: 1, instruments: 16 }, seed);
      const dub = generateSprinkle(p, { density: 1, throws: true, sendSwells: true, feedbackSwells: true, channel: 0, baseSendByte: 1, baseFeedbackByte: 2 }, seed);
      assert.ok(euclid.length > 0);
      for (const g of [...euclid, ...dub]) assert.ok(g.row < rows, `row ${g.row} of ${rows}`);
      const fx = dub.map((g) => [[g.cell.fx1c, g.cell.fx1p], [g.cell.fx2c, g.cell.fx2p]]).flat();
      assert.equal(fx.filter(([, v]) => v === 0xe8).length, fx.filter(([, v]) => v === 2).length, "each feedback swell has its reset");
      if (rows < 16) assert.equal(dub.length, 0);
    }
  }
});
