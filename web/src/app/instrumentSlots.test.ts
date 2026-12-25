// Structural instrument edits through the app and the engine bridge (PLAN.md §34.3): undo, the
// load mode of every step, what waits for stop, and the slots that the app holds by number. The
// browser's parts (audio, storage, animation frames) are stubs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appWith, bridge, type Sent } from "./appFixture.ts";
import { CH, INST_TYPE, LOAD_MODE, instrumentParamId } from "../contract.gen.ts";
import { blobLayout } from "../model/encode.ts";
import { cellIndex, cloneSong, emptyCell, emptySong, newInstrument, serialiseSong, type Song } from "../model/song.ts";
import type { App as AppType } from "./app.ts";

/** A song of m slots named i1 to iM, with references to slots 2, 17 and m. */
function songOf(m: number): Song {
  const s = emptySong(16, m);
  s.instruments = s.instruments.map((_, i) => newInstrument(INST_TYPE.stab, `i${i + 1}`));
  [2, 17, m].forEach((inst, i) => {
    s.patterns[0].cells[cellIndex(i, 0, 16)] = { ...emptyCell(), note: 60, inst };
    s.patterns[0].ghosts[cellIndex(i, 1, 16)] = { ...emptyCell(), note: 60, inst };
    s.channels[i].params[CH.defaultInstrument] = inst;
  });
  return s;
}

const counts = (m: Sent) => [new Uint8Array(m.blob!)[12], new Uint8Array(m.blob!)[15]];

test("the bridge replaces after a change of either count, a rejected load or a crash", async () => {
  const b = await bridge();
  const one = (song: Song, mode?: number) => { b.eng.load(song, mode); const l = b.loads(); assert.equal(l.length, 1); return l[0]; };
  assert.equal(one(emptySong()).mode, LOAD_MODE.replace, "nothing sent yet");
  assert.equal(one(emptySong()).mode, LOAD_MODE.edit);
  assert.equal(one(emptySong(16, 17)).mode, LOAD_MODE.replace, "M changed");
  assert.equal(one(emptySong(16, 17)).mode, LOAD_MODE.edit);
  assert.equal(one(emptySong(17, 17)).mode, LOAD_MODE.replace, "N changed");
  const l = one(emptySong(17, 17));
  assert.equal(l.mode, LOAD_MODE.edit);
  assert.deepEqual(counts(l), [17, 17]);
  b.reply({ type: "loaded", revision: l.revision, rc: -12 });
  assert.equal(one(emptySong(17, 17)).mode, LOAD_MODE.replace, "the last load was rejected");
  assert.equal(one(emptySong(17, 17)).mode, LOAD_MODE.edit);
  b.reply({ type: "crashed", message: "x" });
  assert.equal(one(emptySong(17, 17)).mode, LOAD_MODE.replace, "the engine's state is unknown");
  // A song that cannot be encoded is not sent, so the counts sent before it still hold.
  const bad = emptySong(17, 18);
  bad.order = [];
  b.eng.load(bad);
  assert.throws(() => b.eng.flush());
  assert.equal(one(emptySong(17, 18)).mode, LOAD_MODE.replace, "18 slots were never sent");
});

test("add, remove and move are one undo step each, and each step replaces", async () => {
  const start = songOf(20);
  const { app, loads } = await appWith(cloneSong(start));
  const text = () => serialiseSong(app.song);
  const states = [text()];
  const step = (fn: () => void, m: number) => {
    fn();
    const l = loads();
    assert.deepEqual(l.map((x) => x.mode), [LOAD_MODE.replace]);
    assert.deepEqual(counts(l[0]), [16, m]);
    states.push(text());
  };
  step(() => app.structure.addInstrumentSlot(), 21);
  assert.equal(app.currentInst, 21, "the new slot is selected");
  step(() => app.structure.removeInstrumentSlot(2), 20);
  assert.equal(app.currentInst, 20, "the selection follows its slot down");
  step(() => app.structure.moveInstrumentSlot(16, 17), 20);
  step(() => app.structure.moveInstrumentSlot(1, 20), 20);
  assert.equal(app.currentInst, 19);
  const M = [20, 21, 20, 20, 20];
  for (let i = 3; i >= 0; i--) {
    app.undo();
    assert.equal(text(), states[i], `undo to ${i}`);
    const l = loads();
    assert.deepEqual([l.length, l[0].mode, ...counts(l[0])], [1, LOAD_MODE.replace, 16, M[i]], `undo to ${i}`);
  }
  for (let i = 1; i <= 4; i++) {
    app.redo();
    assert.equal(text(), states[i], `redo to ${i}`);
    const l = loads();
    assert.deepEqual([l.length, l[0].mode, ...counts(l[0])], [1, LOAD_MODE.replace, 16, M[i]], `redo to ${i}`);
  }
  // A param edit in a slot, and its undo, stay edit loads.
  app.edit((s) => { s.instruments[16]!.params[0] = 0.5; });
  assert.deepEqual(loads().map((x) => x.mode), [LOAD_MODE.edit]);
  app.undo();
  assert.deepEqual(loads().map((x) => x.mode), [LOAD_MODE.edit]);
});

test("structural edits, and undo and redo over them, wait while playing or preparing a chase", async () => {
  const { app, loads } = await appWith(songOf(20));
  app.structure.moveInstrumentSlot(1, 2);
  app.structure.moveInstrumentSlot(5, 6);
  app.undo(); // one step to undo, one to redo
  loads();
  const before = serialiseSong(app.song), epoch = app.epoch;
  const blocked = (why: string) => {
    for (const fn of [() => app.structure.addInstrumentSlot(), () => app.structure.removeInstrumentSlot(2), () => app.structure.moveInstrumentSlot(1, 3), () => app.undo(), () => app.redo()]) {
      app.message = "";
      fn();
      assert.match(app.message, /^Stop playback/, why);
    }
    assert.equal(serialiseSong(app.song), before, why);
    assert.equal(app.epoch, epoch, why);
    assert.deepEqual(loads(), [], why);
  };
  app.status = { playing: true } as AppType["status"];
  blocked("playing");
  app.status = null;
  app.pendingPlay = 1;
  blocked("preparing");
  // An ordinary edit's undo does not wait for a chase.
  app.edit((s) => { s.bpm = 99; });
  app.undo();
  assert.notEqual(app.song.bpm, 99);
  app.pendingPlay = null;
  app.undo();
  assert.notEqual(serialiseSong(app.song), before, "stopped, it goes through");
});

test("the slots the app holds follow removals, moves and their undo, and pinned targets drop", async () => {
  const { app } = await appWith(songOf(20));
  app.currentInst = 5;
  app.genInst.euclid = 8;
  app.genInst.walk = 17;
  app.cursor = { row: 1, ch: 0, field: 0 }; // a cell of slot 17
  app.block.copy();
  const preset = app.presets.target();
  const held = () => [app.currentInst, app.genInst.euclid, app.genInst.walk];
  app.structure.removeInstrumentSlot(8);
  assert.deepEqual(held(), [5, 1, 16], "the removed slot falls back to 1, higher ones move down");
  assert.notEqual(app.epoch, preset.epoch);
  assert.equal(app.presets.apply({ id: "x", name: "x", type: INST_TYPE.stab, params: [], songVersion: 18, factory: true }, preset), false);
  app.cursor = { row: 10, ch: 3, field: 0 };
  app.block.paste();
  assert.equal(app.cell().inst, 16, "the clipboard follows");
  app.undo(); // the paste
  app.undo(); // the removal
  assert.deepEqual(held(), [5, 8, 17], "undo puts back the one that fell to slot 1");
  app.block.paste();
  assert.equal(app.cell().inst, 17);
  app.undo();
  // The same for the selection and the clipboard, through redo and undo again.
  app.currentInst = 17;
  app.structure.removeInstrumentSlot(17);
  assert.deepEqual(held(), [1, 8, 1]);
  app.undo();
  assert.deepEqual(held(), [17, 8, 17]);
  app.redo();
  assert.deepEqual(held(), [1, 8, 1]);
  app.currentInst = 3; // chosen since, so undo leaves it
  app.undo();
  assert.deepEqual(held(), [3, 8, 17]);
  app.block.paste();
  assert.equal(app.cell().inst, 17);
  app.undo();
  app.currentInst = 5;
  app.structure.moveInstrumentSlot(17, 1);
  assert.deepEqual([app.currentInst, app.genInst.walk], [6, 1]);
  app.undo();
  assert.deepEqual([app.currentInst, app.genInst.walk], [5, 17]);
  // A song with fewer slots: selections stay on slots it has, and a paste never names one it lacks.
  app.replaceSong(emptySong(16, 3));
  assert.deepEqual(held(), [3, 3, 3]);
  app.block.paste();
  assert.equal(app.cell().inst, 0);
});

test("the count limits hold, and say so", async () => {
  const { app } = await appWith(songOf(64));
  app.structure.addInstrumentSlot();
  assert.equal(app.instruments, 64);
  assert.match(app.message, /at most 64/);
  app.song = emptySong(16, 1);
  app.structure.removeInstrumentSlot(1);
  assert.equal(app.instruments, 1);
  assert.match(app.message, /at least one/);
  for (const [a, b] of [[1, 2], [0, 1], [1, 1]]) app.structure.moveInstrumentSlot(a, b);
  assert.equal(app.instruments, 1);
});

test("a stored MIDI binding on an instrument id follows its slot, and undo restores it", async () => {
  const { app } = await appWith(songOf(20));
  const { Midi } = await import("./live.ts");
  app.midi = new Midi(app);
  const at17 = instrumentParamId(17, 3)!, at3 = instrumentParamId(3, 3)!;
  app.midi.setBindings([["a", at17], ["b", at3], ["c", 256], ["d", 4096]]);
  app.structure.removeInstrumentSlot(3);
  assert.deepEqual([...app.midi.bindings], [["a", instrumentParamId(16, 3)], ["c", 256], ["d", 4096]]);
  app.undo();
  assert.deepEqual([...app.midi.bindings], [["a", at17], ["b", at3], ["c", 256], ["d", 4096]]);
  app.redo();
  assert.deepEqual([...app.midi.bindings], [["a", instrumentParamId(16, 3)], ["c", 256], ["d", 4096]]);
  // With none, undoing a slot edit leaves bindings learnt since alone.
  app.midi.setBindings([["c", 256]]);
  app.structure.addInstrumentSlot();
  app.midi.setBindings([["c", 257]]);
  app.undo();
  assert.deepEqual([...app.midi.bindings], [["c", 257]]);
});

test("a slot edit sends the renumbered song", async () => {
  const { app, loads } = await appWith(songOf(64));
  app.structure.removeInstrumentSlot(2);
  const [l] = loads();
  const at = blobLayout(16, 1, 63), u8 = new Uint8Array(l.blob!);
  const inst = (row: number) => u8[at.cells + row * 16 * 12 + 1];
  assert.deepEqual([inst(0), inst(1), inst(2)], [1, 16, 63]);
});
