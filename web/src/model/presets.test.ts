import { test } from "node:test";
import assert from "node:assert/strict";
import { INST_TYPE } from "../contract.gen.ts";
import {
  PRESET_FILE_VERSION, PRESET_FORMAT, auditionNote, factoryPresets, loadUserPresets, mergePresets, newPreset, parsePresetFile,
  sanitisePreset, saveUserPresets, serialisePresets, uniqueName, type Preset,
} from "./presets.ts";
import { SONG_VERSION, instrumentType, migrateInstrument, newInstrument } from "./song.ts";

test("factory presets cover every eligible type at least twice, never the sampler", () => {
  const f = factoryPresets();
  for (const t of [INST_TYPE.kick, INST_TYPE.hat, INST_TYPE.rim, INST_TYPE.sub, INST_TYPE.stab, INST_TYPE.atmos, INST_TYPE.membrane]) {
    assert.ok(f.filter((p) => p.type === t).length >= 2, `type ${t}`);
  }
  assert.ok(f.every((p) => p.type !== INST_TYPE.sampler && p.factory));
  assert.equal(new Set(f.map((p) => p.id)).size, f.length);
  assert.ok(["Undertow: ", "Deep Station: ", "Low Drift: "].every((d) => f.some((p) => p.name.startsWith(d))));
});

test("presets survive a save and load, restamped with the current song version", () => {
  const a = newPreset([], "warm stab", INST_TYPE.stab, newInstrument(INST_TYPE.stab).params);
  const b = newPreset([a], "warm stab", INST_TYPE.kick, newInstrument(INST_TYPE.kick).params);
  assert.equal(b.name, "warm stab (2)");
  const text = serialisePresets([a, b, ...factoryPresets().slice(0, 2)]);
  const back = parsePresetFile(text);
  assert.equal(back.skipped, 0);
  assert.deepEqual(back.presets.map((p) => [p.id, p.name, p.type, p.songVersion]), [[a.id, a.name, a.type, SONG_VERSION], [b.id, b.name, b.type, SONG_VERSION]]);
  assert.deepEqual(back.presets[0].params, a.params);
  assert.ok(!text.includes("factory:"), "factory presets are never exported");
});

test("an old preset migrates like a song: legacy values and the pre-v4 reserved groups", () => {
  const stab = instrumentType(INST_TYPE.stab)!;
  const params = newInstrument(INST_TYPE.stab).params.slice();
  const group = stab.params.filter((p) => p.index >= 18 && p.index < 22);
  for (const p of group) params[p.index] = 0; // a v3 writer left these zero
  const migrated = sanitisePreset({ id: "x", name: "old", type: INST_TYPE.stab, params, songVersion: 3 })!;
  for (const p of group) assert.equal(migrated.params[p.index], p.legacy, p.key);
  assert.equal(migrated.songVersion, SONG_VERSION);
  // Out-of-range values are clamped, and a missing params array is refused.
  const wild = sanitisePreset({ name: "x", type: INST_TYPE.kick, params: [99, 99, 99], songVersion: SONG_VERSION })!;
  assert.ok(wild.params.every((v) => Number.isFinite(v)));
  assert.equal(sanitisePreset({ name: "x", type: INST_TYPE.kick, songVersion: SONG_VERSION }), null);
});

test("presets from the future, of unknown types or of the sampler are refused, and imports report counts", () => {
  const ok = { id: "a", name: "a", type: INST_TYPE.hat, params: newInstrument(INST_TYPE.hat).params, songVersion: SONG_VERSION };
  assert.equal(sanitisePreset({ ...ok, songVersion: SONG_VERSION + 1 }), null);
  assert.equal(sanitisePreset({ ...ok, type: 99 }), null);
  assert.equal(sanitisePreset({ ...ok, type: INST_TYPE.sampler, params: newInstrument(INST_TYPE.sampler).params }), null);
  const drum = { ...ok, type: INST_TYPE.membrane, params: newInstrument(INST_TYPE.membrane).params };
  assert.equal(sanitisePreset({ ...drum, songVersion: 9 }), null, "no membrane before version 10");
  assert.equal(sanitisePreset(drum)?.type, INST_TYPE.membrane);
  assert.equal(sanitisePreset({ ...ok, id: "factory:x" })?.id.startsWith("factory:"), false, "imports cannot pose as factory presets");
  const file = JSON.stringify({ format: PRESET_FORMAT, version: PRESET_FILE_VERSION, presets: [ok, { ...ok, id: "b", type: 99 }, null, { ...ok, id: "c" }] });
  const r = parsePresetFile(file);
  assert.equal(r.presets.length, 2);
  assert.equal(r.skipped, 2);
  assert.throws(() => parsePresetFile(JSON.stringify({ format: "other", version: 1, presets: [] })), /not a dubtracker presets file/);
  assert.throws(() => parsePresetFile(JSON.stringify({ format: PRESET_FORMAT, version: 2, presets: [] })), /unsupported presets file version 2/);
  assert.throws(() => newPreset([], "s", INST_TYPE.sampler, []), /sampler/);
});

test("merging renames duplicate names and skips repeated ids", () => {
  const p = (id: string, name: string): Preset => ({ id, name, type: INST_TYPE.hat, params: [], songVersion: SONG_VERSION });
  const merged = mergePresets([p("1", "hat")], [p("2", "hat"), p("3", "hat"), p("1", "again")]);
  assert.deepEqual(merged.map((x) => x.name), ["hat", "hat (2)", "hat (3)"]);
  assert.equal(uniqueName([p("1", "x".repeat(32))], "x".repeat(32)).length, 32);
});

test("storage failures are reported and leave things as they were", () => {
  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("quota"); } };
  const loaded = loadUserPresets(broken);
  assert.deepEqual(loaded.presets, []);
  assert.match(loaded.error!, /blocked/);
  assert.match(saveUserPresets([], broken)!, /quota/);
  const store = new Map<string, string>();
  const good = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  const a = newPreset([], "a", INST_TYPE.rim, newInstrument(INST_TYPE.rim).params);
  assert.equal(saveUserPresets([a], good), null);
  assert.deepEqual(loadUserPresets(good).presets.map((x) => x.id), [a.id]);
});

test("audition notes suit each type", () => {
  assert.deepEqual(auditionNote(INST_TYPE.kick), { note: 36, chord: 0 });
  assert.equal(auditionNote(INST_TYPE.stab).note, 48);
  assert.notEqual(auditionNote(INST_TYPE.stab).chord, 0);
  assert.equal(auditionNote(INST_TYPE.hat).note, 60);
  assert.deepEqual(auditionNote(INST_TYPE.membrane), { note: 48, chord: 0 });
});

test("slices loop from version 20, and an older sampler with both settings still plays each slice once", () => {
  const type = instrumentType(INST_TYPE.sampler)!, ix = (k: string) => type.params.find((p) => p.key === k)!.index;
  const params = newInstrument(INST_TYPE.sampler).params.slice();
  params[ix("slices")] = 8;
  params[ix("loop")] = 1;
  const loopOf = (songVersion: number) => migrateInstrument(INST_TYPE.sampler, params, songVersion)[ix("loop")];
  assert.deepEqual([loopOf(19), loopOf(20)], [0, 1]);
});
