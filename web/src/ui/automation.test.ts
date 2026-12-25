import { test } from "node:test";
import assert from "node:assert/strict";
import { CH, G } from "../contract.gen.ts";
import { automatableIds, channelId, globalId } from "../model/params.ts";
import { MAX_LANES } from "../model/song.ts";
import { MAX_SONG_LANES } from "../model/songLanes.ts";
import { emptySong, newLane, newPattern, parseSong, serialiseSong, type Song } from "../model/song.ts";
import { recordMoves, recordSongMoves, type Recorder } from "./automation.ts";

/** A recorder with the app's undo shape: a run takes one snapshot before its first write. */
function recorder(song: Song, row = 10): Recorder & { undo: () => void; messages: string[]; history: string[] } {
  let run = false;
  const r = {
    song,
    messages: [] as string[],
    history: [] as string[],
    heardPosition: () => ({ orderIndex: 0, pattern: 0, row }),
    recordEdit(fn: (s: Song) => void) {
      if (!run) r.history.push(serialiseSong(r.song));
      run = true;
      fn(r.song);
    },
    say(msg: string) { r.messages.push(msg); },
    undo() { r.song = parseSong(r.history.pop()!); run = false; },
  };
  return r;
}

const FB = globalId(G.delayFeedback);

test("a move whose lanes do not fit changes neither the song nor the undo history", () => {
  const s = emptySong();
  // Fill all but one lane, keeping channel 0's cutoff among them.
  s.patterns[0].lanes.push(newLane(channelId(0, CH.cutoff)));
  for (const id of automatableIds(16).filter((x) => x !== FB && x !== globalId(G.delayLp) && x !== channelId(0, CH.cutoff)).slice(0, MAX_LANES - 2)) s.patterns[0].lanes.push(newLane(id));
  const r = recorder(s);
  const before = serialiseSong(s);
  recordMoves(r, [[FB, 0.5], [globalId(G.delayLp), 4000]]); // needs 2, room for 1
  assert.equal(serialiseSong(r.song), before);
  assert.equal(r.history.length, 0);
  assert.match(r.messages[0], /needs 2 new lane/);
  // Reusing an existing lane needs no room.
  recordMoves(r, [[FB, 0.5], [channelId(0, CH.cutoff), 2000]]);
  assert.equal(r.song.patterns[0].lanes.length, MAX_LANES);
});

test("a move that fits creates lanes inside the edit, keeps existing interpolation, and undoes as one step", () => {
  const s = emptySong();
  const lane = newLane(FB);
  lane.interp = 0;
  s.patterns[0].lanes.push(lane);
  const r = recorder(s);
  const before = serialiseSong(s);
  const cut = channelId(4, CH.cutoff);
  recordMoves(r, [[FB, 0.55], [cut, 1000]]);
  recordMoves(r, [[FB, 0.6], [cut, 1200]]); // same run
  const lanes = r.song.patterns[0].lanes;
  assert.equal(lanes.length, 2);
  assert.equal(lanes[0].interp, 0, "existing lane keeps step interpolation");
  assert.equal(lanes[1].target, cut);
  assert.equal(r.history.length, 1, "one undo step for the whole run");
  assert.equal(r.history[0], before, "the snapshot predates the new lane");
  r.undo();
  assert.equal(serialiseSong(r.song), before);
});

test("song recording: one atomic write at the heard song position, refused whole when it would not fit", () => {
  const s = emptySong();
  s.patterns.push(structuredClone(s.patterns[0]));
  s.order = [0, 1];
  const r = recorder(s, 7);
  r.heardPosition = () => ({ orderIndex: 1, pattern: 1, row: 7 });
  const before = serialiseSong(s);
  recordSongMoves(r, [[FB, 0.5], [channelId(4, CH.cutoff), 1000]]);
  assert.equal(r.song.songLanes.length, 2);
  assert.deepEqual(r.song.songLanes[0].points.map((p) => p.pos), [64 + 7]);
  assert.equal(r.history[0], before, "the run's snapshot predates the new lanes");
  // A lane past the limit is refused, with nothing written.
  r.song.songLanes = automatableIds(16).filter((x) => x !== FB).slice(0, MAX_SONG_LANES).map((target) => ({ target, interp: 0 as const, points: [] }));
  const full = serialiseSong(r.song);
  recordSongMoves(r, [[FB, 0.6]]);
  assert.equal(serialiseSong(r.song), full);
  assert.match(r.messages.at(-1)!, /new song lane/);
  // A full lane refuses a new position, but replacing an existing point fits.
  r.song.songLanes = [{ target: FB, interp: 1, points: Array.from({ length: 4096 }, (_, pos) => ({ pos, value: 0 })) }];
  r.heardPosition = () => ({ orderIndex: 0, pattern: 0, row: 3 });
  recordSongMoves(r, [[FB, 0.55]]);
  assert.notEqual(r.song.songLanes[0].points[3].value, 0, "replacement at an existing position");
  r.song.songLanes[0].points = r.song.songLanes[0].points.map((p) => ({ pos: p.pos * 2, value: 0 })).slice(0, 4096);
  r.heardPosition = () => ({ orderIndex: 0, pattern: 0, row: 1 });
  const capped = serialiseSong(r.song);
  recordSongMoves(r, [[FB, 0.55]]);
  assert.equal(serialiseSong(r.song), capped);
  assert.match(r.messages.at(-1)!, /full/);
});

test("a recorded move lands at the position it is given, not the heard estimate (PLAN.md §16)", () => {
  const song = emptySong();
  song.patterns.push(newPattern("b", song.channels.length));
  song.order = [0, 1];
  let heard = 0;
  const r: Recorder = {
    song,
    heardPosition: () => { heard++; return { orderIndex: 0, pattern: 0, row: 3 }; },
    recordEdit: (fn) => fn(song),
    say: () => {},
  };
  recordMoves(r, [[FB, 0.5]], { orderIndex: 1, pattern: 1, row: 40 });
  assert.equal(heard, 0);
  assert.equal(song.patterns[0].lanes.length, 0);
  const lane = song.patterns[1].lanes.find((l) => l.target === FB)!;
  assert.notEqual(lane.points[40], null);
  recordSongMoves(r, [[FB, 0.6]], { orderIndex: 1, pattern: 1, row: 40 });
  assert.deepEqual(song.songLanes.find((l) => l.target === FB)!.points.map((p) => p.pos), [64 + 40]);
});
