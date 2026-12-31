// What App does for its views: undo, the clipboard, the order list, channels, solo, macros,
// chords, presets and the song position. The instrument slots are in instrumentSlots.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appWith, store } from "./appFixture.ts";
import { CH, G, INST_TYPE, LIMITS, LOAD_MODE } from "../contract.gen.ts";
import { channelId, globalId } from "../model/params.ts";
import { FLAG_SONG_CHORD } from "../model/songChords.ts";
import { cellIndex, emptyCell, emptySong, newInstrument, newPattern, serialiseSong, type Song } from "../model/song.ts";
import type { App } from "./app.ts";
import type { EngineStatus } from "../audio/engine.ts";

/** Eight channels, four stabs, two patterns in the order 0, 1, 0, and a note on each channel's first row. */
function song(): Song {
  const s = emptySong(8, 4);
  s.instruments = s.instruments.map((_, i) => newInstrument(INST_TYPE.stab, `i${i + 1}`));
  s.patterns = [s.patterns[0], newPattern("two", 8)];
  s.order = [0, 1, 0];
  for (let ch = 0; ch < 8; ch++) s.patterns[0].cells[cellIndex(0, ch, 8)] = { ...emptyCell(), note: 60 + ch, inst: 1 };
  return s;
}
const playing = (app: App, over: Partial<EngineStatus> = {}) => {
  app.status = {
    playing: true, chaseState: 2, chaseGeneration: app.playGeneration, chaseLaunchFrame: 0,
    row: 0, orderIndex: 0, rowStartFrame: 0, frames: 0, outputLatencyFrames: 0, receivedAt: 0, ...over,
  } as EngineStatus;
  return app.status;
};
const notes = (app: App, row: number) => Array.from({ length: app.channels }, (_, ch) => app.cell(row, ch).note);
const lane = (target: number) => ({ target, interp: 1 as const, points: [{ pos: 0, value: 0.1 }, { pos: 64, value: 0.2 }, { pos: 128, value: 0.3 }] });

test("undo and redo restore the song, and a new edit clears redo", async () => {
  const { app, loads } = await appWith(song());
  const before = serialiseSong(app.song);
  app.edit((s) => { s.bpm = 99; });
  const after = serialiseSong(app.song);
  app.undo();
  assert.equal(serialiseSong(app.song), before);
  app.redo();
  assert.equal(serialiseSong(app.song), after);
  assert.ok(loads().every((l) => l.mode === LOAD_MODE.edit));
  app.undo();
  app.edit((s) => { s.bpm = 80; });
  app.redo();
  assert.match(app.message, /Nothing to redo/);
  assert.equal(app.song.bpm, 80);
  app.undo();
  app.undo();
  assert.match(app.message, /Nothing to undo/);
});

test("a run of recorded moves is one undo step, and any other step ends it", async () => {
  const { app } = await appWith(song());
  const bpm = app.song.bpm;
  app.recordEdit((s) => { s.bpm = 90; });
  app.recordEdit((s) => { s.bpm = 91; });
  app.undo();
  assert.equal(app.song.bpm, bpm);
  app.recordEdit((s) => { s.bpm = 90; });
  app.setRecordTo("song");
  app.recordEdit((s) => { s.bpm = 91; });
  app.undo();
  assert.equal(app.song.bpm, 90);
});

test("while playing, undo waits when it would change the order's length or the channel count", async () => {
  const { app } = await appWith(song());
  app.structure.orderRepeat();
  playing(app);
  app.undo();
  assert.match(app.message, /inserts or removes order entries/);
  assert.equal(app.song.order.length, 4);
  app.status = null;
  app.structure.addChannel();
  playing(app);
  app.undo();
  assert.match(app.message, /adds or removes channels/);
  app.status = null;
  app.undo();
  app.undo();
  assert.deepEqual([app.channels, app.song.order.length], [8, 3]);
});

test("copy, cut and paste move a block, skip locked cells and stop at the edges", async () => {
  const { app } = await appWith(song());
  app.selAnchor = { row: 0, ch: 1 };
  app.cursor = { row: 0, ch: 3, field: 0 };
  app.block.copy();
  assert.match(app.message, /Copied 3 cells/);
  app.cursor = { row: 5, ch: 6, field: 0 };
  app.selAnchor = null;
  app.pattern.cells[cellIndex(5, 7, 8)].flags = 1;
  app.block.paste();
  assert.deepEqual(notes(app, 5), [0, 0, 0, 0, 0, 0, 61, 0], "the lock holds and the third cell falls off the edge");
  app.cursor = { row: 0, ch: 0, field: 0 };
  app.block.copy(true);
  assert.match(app.message, /Cut 1 cells/);
  assert.equal(app.cell(0, 0).note, 0);
  app.undo();
  assert.equal(app.cell(0, 0).note, 60);
});

test("transpose, clear and lock work on the selection", async () => {
  const { app } = await appWith(song());
  app.selAnchor = { row: 0, ch: 0 };
  app.cursor = { row: 0, ch: 1, field: 0 };
  app.block.transpose(12);
  assert.deepEqual(notes(app, 0).slice(0, 3), [72, 73, 62]);
  app.block.transpose(100);
  assert.deepEqual(notes(app, 0).slice(0, 2), [127, 127]);
  app.block.toggleLock();
  app.block.transpose(-1);
  app.block.clear();
  assert.deepEqual(notes(app, 0).slice(0, 2), [127, 127], "locked cells stay");
  assert.equal(app.setCell(0, 0, { note: 1 }), false);
  app.block.toggleLock();
  app.block.clear();
  assert.deepEqual(notes(app, 0).slice(0, 3), [0, 0, 62]);
});

test("order edits keep the song lanes with their entries, and wait while playing", async () => {
  const { app } = await appWith(song());
  app.song.songLanes = [lane(globalId(G.delayFeedback))];
  const points = () => app.song.songLanes[0].points.map((p) => [p.pos, p.value]);
  app.orderIndex = 0;
  app.structure.orderRepeat();
  assert.deepEqual(app.song.order, [0, 0, 1, 0]);
  assert.deepEqual(points(), [[0, 0.1], [64, 0.1], [128, 0.2], [192, 0.3]]);
  app.structure.orderRemove();
  assert.deepEqual(app.song.order, [0, 1, 0]);
  assert.deepEqual(points(), [[0, 0.1], [64, 0.2], [128, 0.3]]);
  app.structure.newPatternAfter(true);
  assert.deepEqual([app.song.order, app.orderIndex, app.editPattern], [[0, 2, 1, 0], 1, 2]);
  assert.deepEqual(notes(app, 0), [60, 61, 62, 63, 64, 65, 66, 67]);
  app.structure.newPatternAfter(false);
  assert.deepEqual([app.song.order, app.pattern.name], [[0, 2, 3, 1, 0], "p03"]);
  playing(app);
  const held = serialiseSong(app.song);
  for (const fn of [() => app.structure.orderRepeat(), () => app.structure.orderRemove(), () => app.structure.newPatternAfter(false), () => app.structure.addChannel(), () => app.structure.removeChannel(1)]) {
    app.message = "";
    fn();
    assert.match(app.message, /^Stop playback/);
  }
  assert.equal(serialiseSong(app.song), held);
});

test("adding and removing channels moves the cursor, clears solo and replaces", async () => {
  const { app, loads } = await appWith(song());
  app.structure.addChannel();
  assert.deepEqual([app.channels, app.cursor.ch], [9, 8]);
  app.selAnchor = { row: 0, ch: 5 };
  app.solo.toggle(4);
  loads();
  app.structure.removeChannel(2);
  assert.deepEqual([app.channels, app.cursor.ch, app.selAnchor?.ch, app.solo.size], [8, 7, 4, 0]);
  assert.deepEqual(notes(app, 0), [60, 61, 63, 64, 65, 66, 67, 0]);
  assert.equal(loads().at(-1)!.mode, LOAD_MODE.replace);
  app.undo();
  assert.deepEqual(notes(app, 0), [60, 61, 62, 63, 64, 65, 66, 67, 0]);
});

test("solo mutes the others over any live move, and hands back what was held", async () => {
  const { app, live } = await appWith(song());
  const mute = (ch: number) => channelId(ch, CH.mute);
  app.solo.toggle(2);
  const [batch] = live();
  assert.deepEqual(batch, Array.from({ length: 8 }, (_, ch) => [mute(ch), ch === 2 ? NaN : 1]));
  assert.deepEqual([app.solo.silences(1), app.solo.silences(2)], [true, false]);
  app.latch = true;
  app.liveMove(mute(1), 0);
  assert.deepEqual(live(), [[[mute(1), 1]]], "a silenced channel's mute stays on");
  app.solo.toggle(5);
  assert.deepEqual(live()[0].filter(([, v]) => v !== 1).map(([id]) => id), [mute(2), mute(5)]);
  app.solo.clear();
  const back = new Map(live()[0]);
  assert.equal(back.get(mute(1)), 0, "the move made under solo comes back");
  assert.ok(Number.isNaN(back.get(mute(3))));
  app.solo.clear();
  assert.deepEqual(live(), [], "nothing to clear");
});

test("a macro moves its targets together, captures, and releases only what it wrote last", async () => {
  const { app, live } = await appWith(song());
  const vol = channelId(0, CH.volume), send = channelId(1, CH.delaySend);
  assert.equal(app.macros.create(vol), 0);
  app.macros.addTarget(0, send);
  app.macros.addTarget(0, send);
  assert.equal(app.song.macros[0]!.targets.length, 2, "a target is added once");
  app.edit((s) => { Object.assign(s.macros[0]!.targets[0], { a: 0, b: 1 }); Object.assign(s.macros[0]!.targets[1], { a: 0, b: 0.5 }); });
  let shown: [number, number] | null = null;
  app.macros.onPosition = (slot, m) => { shown = [slot, m]; };
  live();
  app.macros.move(0, 1);
  assert.deepEqual(live(), [[[vol, 1], [send, 0.5]]]);
  assert.deepEqual([shown, app.macros.pos[0], app.liveCount], [[0, 1], 1, 2]);
  app.liveMove(send, 0.9, "midi");
  live();
  app.macros.release(0);
  assert.deepEqual(live(), [[[vol, NaN]]], "the MIDI move stays");
  app.macros.capture(0, "b");
  assert.equal(app.song.macros[0]!.targets[1].b, 0.9);
  assert.match(app.message, /Captured B/);
  app.macros.rename(0, "  wide  ");
  assert.equal(app.song.macros[0]!.name, "wide");
  app.macros.removeTarget(0, vol);
  assert.deepEqual(app.song.macros[0]!.targets.map((x) => x.id), [send]);
  app.macros.removeTarget(0, send);
  assert.equal(app.song.macros[0], null, "the last target takes the macro with it");
});

test("a pinned chord lands in its own cell, or nowhere", async () => {
  const { app } = await appWith(song());
  app.cursor = { row: 0, ch: 1, field: 0 };
  const pin = app.chords.pin(app.chords.target(), 3, true);
  assert.deepEqual([pin.root, pin.slot], [61, 1]);
  app.cursor = { row: 9, ch: 5, field: 0 };
  assert.equal(app.chords.apply(pin), true);
  const c = app.cell(0, 1);
  assert.deepEqual([c.note, c.chord, c.inst, c.flags & FLAG_SONG_CHORD], [61, 3, 1, FLAG_SONG_CHORD]);
  app.edit(() => { c.inst = 2; });
  assert.equal(app.chords.apply(pin), false);
  assert.match(app.message, /instrument changed/);
  app.edit(() => { c.inst = 1; c.flags |= 1; });
  assert.equal(app.chords.apply(pin), false);
  assert.match(app.message, /locked/);
  app.replaceSong(song());
  assert.equal(app.chords.apply(pin), false);
  assert.match(app.message, /no longer there/);
});

test("presets save, rename, apply, export and import, and never overwrite unreadable storage", async () => {
  store.clear();
  const { app } = await appWith(song());
  app.song.instruments[0]!.params[0] = 0.77;
  app.presets.save(0, "mine");
  const p = app.presets.user[0];
  assert.deepEqual([p.name, p.params[0]], ["mine", 0.77]);
  app.presets.rename(p.id, " ours ");
  assert.equal(app.presets.user[0].name, "ours");
  app.currentInst = 2;
  const edits = app.presets.applied;
  assert.equal(app.presets.apply(app.presets.user[0], app.presets.target()), true);
  assert.deepEqual([app.song.instruments[1]!.params[0], app.song.instruments[1]!.name, app.presets.applied], [0.77, "i2", edits + 1]);
  const text = app.presets.exportText();
  app.presets.remove(p.id);
  assert.equal(app.presets.user.length, 0);
  app.presets.importText(text);
  assert.equal(app.presets.user.length, 1);
  app.presets.importText("not json");
  assert.match(app.message, /Could not import/);
  const [key] = [...store.keys()].filter((k) => /preset/i.test(k));
  store.set(key, "{broken");
  const second = await appWith(song());
  second.app.presets.save(0, "lost");
  assert.match(second.app.message, /could not be read/);
  assert.equal(store.get(key), "{broken");
  store.clear();
});

test("the song position follows swing, order boundaries and the loop", async () => {
  const { app } = await appWith(song());
  app.song.bpm = 120; // a straight row is 6000 frames at 48 kHz
  app.song.swing = 0.2;
  const st = playing(app, { row: 63, orderIndex: 0, rowStartFrame: 100000, frames: 100000 });
  const at = (frame: number, nearest = false) => { const p = app.positionAt(st, frame, nearest); return p && [p.orderIndex, p.pattern, p.row]; };
  assert.deepEqual(at(100000), [0, 0, 63]);
  assert.deepEqual(at(99999), [0, 0, 62]);
  assert.deepEqual(at(100000 - 7200), [0, 0, 62], "even rows are long");
  assert.deepEqual(at(100000 - 7201), [0, 0, 61]);
  assert.deepEqual(at(104799), [0, 0, 63], "odd rows are short");
  assert.deepEqual(at(104800), [1, 1, 0]);
  assert.deepEqual(at(102500, true), [1, 1, 0], "nearest rounds up past the middle");
  app.loopPattern = true;
  assert.deepEqual(at(104800), [0, 0, 0]);
  app.loopPattern = false;
  assert.deepEqual(app.positionAt({ ...st, row: 0, orderIndex: 0 }, 99999), { orderIndex: 2, pattern: 0, row: 63 }, "back past the start wraps");
  assert.equal(app.positionAt({ ...st, chaseLaunchFrame: 200000 }, 100000), null, "not launched yet");
  assert.equal(app.positionAt({ ...st, chaseGeneration: 99 }, 100000), null, "an older request");
});

test("a throw writes its command where the engine applied it, only while recording", async () => {
  const { app } = await appWith(song());
  const st = playing(app, { row: 4, rowStartFrame: 0, frames: 10 });
  app.engine!.mark = (done) => done(st);
  app.throwOn(1);
  app.throwOff(1);
  assert.equal(app.cell(4, 1).fx2c, 0);
  app.record = true;
  app.throwOn(1);
  assert.deepEqual([app.cell(4, 1).fx2c, app.cell(4, 1).fx2p], ["S".charCodeAt(0), 255]);
  app.throwOff(1);
  assert.equal(app.cell(4, 1).fx2p, Math.round(app.song.channels[1].params[CH.delaySend] * 255));
  assert.equal(app.liveCount, 0);
});

test("a channel past the limit is refused", async () => {
  const { app } = await appWith(emptySong(LIMITS.channels, 1));
  app.structure.addChannel();
  assert.equal(app.channels, LIMITS.channels);
  assert.match(app.message, /at most/);
});

test("play waits for the samples, and a second press or another song cancels the wait", async () => {
  const { app, eng } = await appWith(song());
  const played: number[] = [];
  Object.assign(eng, { ctx: { sampleRate: 48000, resume: async () => {} }, playChased: async (_o: number, _r: number, gen: number) => { played.push(gen); } });
  let release = () => {};
  const loading = () => {
    const wait = new Promise<void>((r) => { release = r; });
    Object.defineProperty(app.samples, "busy", { configurable: true, value: true });
    app.samples.settled = () => wait;
  };
  const turn = () => new Promise((r) => setImmediate(r));

  loading();
  const first = app.togglePlay();
  await turn();
  assert.deepEqual(played, [], "nothing starts while samples load");
  assert.notEqual(app.pendingPlay, null);
  release(); await first;
  assert.deepEqual(played, [app.pendingPlay], "then it starts");
  await app.togglePlay();

  loading(); played.length = 0;
  const cancelled = app.togglePlay();
  await turn(); await app.togglePlay();
  release(); await cancelled;
  assert.deepEqual(played, [], "a second press cancels");

  loading();
  const replaced = app.togglePlay();
  await turn(); app.replaceSong(song());
  release(); await replaced;
  assert.deepEqual(played, [], "so does another song");
  assert.equal(app.pendingPlay, null);
});

test("a pattern's length waits for stop to change, to undo and to redo, and a new pattern takes it", async () => {
  const { app } = await appWith(song());
  app.cursor = { ...app.cursor, row: 60 };
  app.structure.setRows(48);
  assert.deepEqual([app.rows, app.cursor.row], [48, 47]);
  playing(app);
  app.structure.setRows(32);
  assert.match(app.message, /Stop playback/);
  app.undo();
  assert.equal(app.rows, 48);
  app.status = null;
  app.undo();
  assert.equal(app.rows, 64);
  app.redo();
  assert.equal(app.rows, 48);
  app.structure.newPatternAfter(false);
  assert.equal(app.rows, 48);
});
