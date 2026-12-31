import { test } from "node:test";
import assert from "node:assert/strict";
import { CH } from "../contract.gen.ts";
import { starterSong } from "../model/starter.ts";
import { firstBeat, hasNotes } from "./firstBeat.ts";
import { acceptGhosts, applyGhosts } from "./generators.ts";

test("the first beat puts kick, hat, bass and chords on the starter song's own sounds", () => {
  const s = starterSong(), p = s.patterns[0], beat = firstBeat(s, p, 1)!;
  const rows = (name: string) => beat.filter((g) => s.channels[g.channel].name === name).map((g) => g.row % 16);
  assert.deepEqual([...new Set(rows("kick"))], [0, 4, 8, 12]);
  assert.deepEqual([...new Set(rows("hat"))], [2, 6, 10, 14]);
  assert.deepEqual([...new Set(rows("sub"))], [6, 10]);
  assert.deepEqual([...new Set(rows("stab"))], [3, 10]);
  assert.ok(beat.every((g) => g.cell.note > 0 && g.cell.inst === s.channels[g.channel].params[CH.defaultInstrument]));
  applyGhosts(p, beat);
  assert.ok(!hasNotes(p), "ghosts only, until they are kept");
  assert.equal(acceptGhosts(p, null), beat.length);
  assert.ok(hasNotes(p));
});

test("the first beat never writes over notes, or into a song with other sounds", () => {
  const s = starterSong();
  s.patterns[0].cells[5].note = 60;
  assert.equal(firstBeat(s, s.patterns[0], 1), null);
  const other = starterSong();
  other.channels[0].name = "drums";
  assert.equal(firstBeat(other, other.patterns[0], 1), null);
});
