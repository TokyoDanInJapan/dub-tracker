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

test("a pass reports the samples it has to load, and nothing when they are all loaded", async () => {
  const m = new SampleManager(), song = emptySong(), seen: string[] = [];
  const engine = { freeSample: async () => 0 } as unknown as Engine;
  // Node has no IndexedDB, so each of these fails to load. That counts as dealt with.
  song.samples = [1, 2, 3].map((slot) => ({ slot, name: `${slot}`, hash: String(slot).repeat(16) }));
  (m as unknown as { loaded: Map<number, string> }).loaded.set(1, "1".repeat(16));
  m.onChange = () => { const p = m.progress ? `${m.progress.done}/${m.progress.total}` : "-"; if (seen.at(-1) !== p) seen.push(p); };
  await m.sync(() => engine, () => song);
  assert.deepEqual(seen, ["0/2", "1/2", "-"]);
  assert.equal(m.state.get(3), "error");
  for (const slot of [2, 3]) (m as unknown as { loaded: Map<number, string> }).loaded.set(slot, String(slot).repeat(16));
  seen.length = 0;
  await m.sync(() => engine, () => song);
  assert.ok(seen.every((p) => p === "-"));
});
