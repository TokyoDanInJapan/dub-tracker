// Instrument presets (PLAN.md §20.3): factory presets (factoryPresets.ts), and user presets kept
// in this browser, with a versioned file format that migrates like songs do.
import { INST_TYPE, PARAM_ID_SPACE } from "../contract.gen.ts";
import { FACTORY_PRESETS, FACTORY_PRESETS_VERSION } from "./factoryPresets.ts";
import { makeChord } from "./music.ts";
import { SONG_VERSION, instrumentType, migrateInstrument, sanitiseParams, typeExistsIn } from "./song.ts";

export const PRESET_FORMAT = "dubtracker-presets";
export const PRESET_FILE_VERSION = 1;
export const PRESET_NAME_MAX = 32;
export const PRESETS_KEY = "dubtracker.presets";

export interface Preset {
  id: string;
  name: string;
  type: number;
  params: number[];
  /** The song version the params were written under. */
  songVersion: number;
  factory?: boolean;
}

/** Types that presets cover. The sampler is out: its sample reference belongs to a song. */
export const presetTypeOk = (type: unknown): type is number =>
  typeof type === "number" && !!instrumentType(type) && type !== INST_TYPE.sampler;

const cleanName = (v: unknown, fallback: string) =>
  (typeof v === "string" && v.trim() ? v.trim() : fallback).slice(0, PRESET_NAME_MAX);

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);

/** Params brought to the current contract and into range. */
function currentParams(type: number, params: unknown, fromVersion: number): number[] {
  return sanitiseParams(migrateInstrument(type, params, fromVersion), instrumentType(type)!.params, PARAM_ID_SPACE.instrument.slots - 1);
}

export function factoryPresets(): Preset[] {
  return FACTORY_PRESETS.map(([id, name, type, params]) => ({ id, name, type, params: currentParams(type, params, FACTORY_PRESETS_VERSION), songVersion: SONG_VERSION, factory: true }));
}

/** A user preset from untrusted data, migrated to the current contract, or null if unusable. */
export function sanitisePreset(raw: unknown): Preset | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!presetTypeOk(r.type)) return null;
  const v = r.songVersion;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > SONG_VERSION || !typeExistsIn(r.type, v)) return null;
  if (!Array.isArray(r.params)) return null;
  return {
    id: typeof r.id === "string" && r.id && !r.id.startsWith("factory:") ? r.id : newId(),
    name: cleanName(r.name, instrumentType(r.type)!.key),
    type: r.type,
    params: currentParams(r.type, r.params, v),
    songVersion: SONG_VERSION,
  };
}

/** A unique name in the list: "name", then "name (2)", "name (3)" and so on. */
export function uniqueName(list: readonly Preset[], name: string): string {
  const taken = new Set(list.map((p) => p.name));
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = name.slice(0, PRESET_NAME_MAX - suffix.length) + suffix;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Parse a presets file. Throws on a wrong format or a future version; skips bad entries. */
export function parsePresetFile(text: string): { presets: Preset[]; skipped: number } {
  const raw = JSON.parse(text);
  if (raw?.format !== PRESET_FORMAT) throw new Error("not a dubtracker presets file");
  if (raw.version !== PRESET_FILE_VERSION) throw new Error(`unsupported presets file version ${raw.version}`);
  const list = Array.isArray(raw.presets) ? raw.presets : [];
  const presets: Preset[] = [];
  for (const p of list) {
    const ok = sanitisePreset(p);
    if (ok) presets.push(ok);
  }
  return { presets, skipped: list.length - presets.length };
}

/** The file format, restamped with the current song version. */
export function serialisePresets(presets: readonly Preset[]): string {
  return JSON.stringify({
    format: PRESET_FORMAT, version: PRESET_FILE_VERSION,
    presets: presets.filter((p) => !p.factory).map((p) => ({ id: p.id, name: p.name, type: p.type, params: p.params, songVersion: SONG_VERSION })),
  });
}

/** Add imported presets to a list, renaming duplicates and skipping repeated ids. */
export function mergePresets(list: readonly Preset[], incoming: readonly Preset[]): Preset[] {
  const out = list.slice();
  for (const p of incoming) {
    if (out.some((q) => q.id === p.id)) continue;
    out.push({ ...p, params: p.params.slice(), name: uniqueName(out, p.name) });
  }
  return out;
}

export function newPreset(list: readonly Preset[], name: string, type: number, params: readonly number[]): Preset {
  if (!presetTypeOk(type)) throw new Error("the sampler has no presets");
  return { id: newId(), name: uniqueName(list, cleanName(name, instrumentType(type)!.key)), type, params: params.slice(), songVersion: SONG_VERSION };
}

/** The note (and chord) a preset auditions with, by instrument type. */
export function auditionNote(type: number): { note: number; chord: number } {
  switch (type) {
    case INST_TYPE.kick: case INST_TYPE.sub: return { note: 36, chord: 0 };
    case INST_TYPE.stab: return { note: 48, chord: makeChord(2, 0) }; // C3 minor 7
    case INST_TYPE.membrane: return { note: 48, chord: 0 };
    default: return { note: 60, chord: 0 };
  }
}

/** User presets from storage. Unreadable storage returns an empty list and the reason. */
export function loadUserPresets(given?: Pick<Storage, "getItem">): { presets: Preset[]; error?: string } {
  try {
    // Touching localStorage can itself throw (blocked site data), so it happens inside the try.
    const storage = given ?? globalThis.localStorage;
    if (!storage) return { presets: [] };
    const text = storage.getItem(PRESETS_KEY);
    return text ? { presets: parsePresetFile(text).presets } : { presets: [] };
  } catch (e) {
    return { presets: [], error: String(e) };
  }
}

/** Save user presets. Returns an error message if storage refused, and leaves stored data alone. */
export function saveUserPresets(presets: readonly Preset[], given?: Pick<Storage, "setItem">): string | null {
  try {
    const storage = given ?? globalThis.localStorage;
    if (!storage) return "this browser has no local storage";
    storage.setItem(PRESETS_KEY, serialisePresets(presets));
    return null;
  } catch (e) {
    return String(e);
  }
}
