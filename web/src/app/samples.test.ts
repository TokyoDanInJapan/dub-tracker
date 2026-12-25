import assert from "node:assert/strict";
import { test } from "node:test";
import type { Engine } from "../audio/engine.ts";
import { emptySong } from "../model/song.ts";
import { SampleManager } from "./samples.ts";

test("samples load when the song was opened before the engine started", async () => {
  const m = new SampleManager(), song = emptySong(); let passes = 0;
  // Freeing a slot is the first thing a pass asks of the engine. A song without samples keeps the test off IndexedDB.
  const engine = { freeSample: async () => { passes++; return 0; } } as unknown as Engine;
  await m.sync(() => null, () => song);
  (m as unknown as { loaded: Map<number, string> }).loaded.set(3, "a".repeat(16));
  await m.sync(() => engine, () => song);
  assert.equal(passes, 1);
});
