// The panels show text that comes from the generated contract (param names, enum labels, command and
// param descriptions) and from model/ and gen/. t() looks those strings up by value, so the completeness
// check in i18n.test.ts cannot see them. This test lists every such string the panels can show and
// checks that it has a Japanese translation, unless it is a token that Japanese UIs keep as it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHANNEL_PARAMS, CHORDS, COMMANDS, DELAY_DIVISIONS, GLOBAL_PARAMS, INSERT_TYPES, INSTRUMENT_TYPES, LFO_SHAPES, LFO_SYNCS, LFO_TARGETS,
  SAMPLER_LOOP_MODES,
} from "../contract.gen.ts";
import { FACTORY_EFFECT_PRESETS } from "../model/effectPresets.ts";
import { SCALES, STAB_RHYTHMS } from "../gen/generators.ts";
import { DEMOS } from "../model/demos.ts";
import { paramName } from "./dom.ts";
import { FIELD_NAMES } from "./grid.ts";
import { JA } from "./i18n/ja.ts";

/** Chord symbols, which read the same in Japanese. */
const CHORD_SYMBOLS = new Set(["min", "min7", "min9", "min11", "sus2", "sus4", "maj7", "min6", "minAdd9", "maj", "add9"]);
/** Note values such as 1/16, 3/8 and 1/4T. */
const isNoteValue = (s: string) => /^\d+\/\d+T?$/.test(s);
const kept = (s: string) => CHORD_SYMBOLS.has(s) || isNoteValue(s);

/** The mutate operations, as listed in the Generate panel (ui/panels/generate.ts). */
const MUTATE_OPS = ["rotate", "reverse", "swap", "shuffle velocity"];

const ALL_PARAMS = [...GLOBAL_PARAMS, ...CHANNEL_PARAMS, ...INSTRUMENT_TYPES.flatMap((t) => t.params), ...INSERT_TYPES.flatMap((t) => t.params)];

const shown: Record<string, readonly string[]> = {
  "param labels": ALL_PARAMS.map((p) => paramName(p.key)),
  "param descriptions": ALL_PARAMS.flatMap((p) => (p.doc ? [p.doc] : [])),
  "LFO targets": LFO_TARGETS.map(paramName),
  "command targets": COMMANDS.flatMap((c) => (c.target ? [paramName(c.target.key)] : [])),
  "command descriptions": COMMANDS.map((c) => c.doc),
  "instrument types": INSTRUMENT_TYPES.map((t) => t.key),
  "instrument descriptions": INSTRUMENT_TYPES.map((t) => t.doc),
  // Effects (PLAN.md §33.3): the panel shows type keys as their spelt-out names, and option labels.
  "insert types": INSERT_TYPES.map((t) => paramName(t.key)),
  "insert descriptions": INSERT_TYPES.map((t) => t.doc),
  "insert options": ALL_PARAMS.flatMap((p) => (p.options ?? []).map((o) => o.label ?? paramName(o.key))),
  "effect presets": FACTORY_EFFECT_PRESETS.map((p) => p.name),
  "LFO shapes": LFO_SHAPES,
  "LFO syncs": LFO_SYNCS.map((d) => d.label),
  "delay divisions": DELAY_DIVISIONS.map((d) => d.label),
  "sampler loop modes": SAMPLER_LOOP_MODES,
  "chords": CHORDS.map((c) => c.key),
  "cell fields": FIELD_NAMES,
  "scales": Object.keys(SCALES),
  "stab rhythms": Object.keys(STAB_RHYTHMS),
  "mutate operations": MUTATE_OPS,
  "demo descriptions": DEMOS.map((d) => d.description),
};

test("every contract-derived string the panels show has a Japanese translation", () => {
  const missing = Object.entries(shown).flatMap(([what, list]) =>
    [...new Set(list)].filter((s) => !kept(s) && !(s in JA)).map((s) => `${what}: ${s}`));
  assert.deepEqual(missing, []);
});

test("kept tokens are real contract strings", () => {
  const chordKeys = new Set(CHORDS.map((c) => c.key));
  assert.deepEqual([...CHORD_SYMBOLS].filter((k) => !chordKeys.has(k)), []);
  assert.ok(DELAY_DIVISIONS.every((d) => isNoteValue(d.label)), "delay divisions are all note values");
});

test("Japanese param labels fit the panel's label column", () => {
  // The label column is 112 px of 12 px text: about nine full-width characters.
  const width = (s: string) => [...s].reduce((w, c) => w + (/[　-鿿＀-￯]/.test(c) ? 1 : 0.55), 0);
  const long = [...new Set(ALL_PARAMS.map((p) => paramName(p.key)))].filter((k) => width(JA[k] ?? k) > 9.3).map((k) => `${k}: ${JA[k]}`);
  assert.deepEqual(long, []);
});
