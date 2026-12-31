// Effect presets: factory presets per insert type, and user presets kept in this
// browser. A preset holds a type and its own params by key, so it survives a type gaining params:
// a key the type no longer has is ignored, and a param the preset lacks takes its default.
import { INSERT_TYPE } from "../contract.gen.ts";
import { newInsert, sanitiseInserts, type Insert } from "./inserts.ts";
import { insertTypeSpec } from "./params.ts";

export interface EffectPreset { id: string; name: string; type: number; values: Record<string, number>; factory?: boolean }

export const EFFECT_PRESETS_KEY = "dubtracker.effectPresets";
export const EFFECT_PRESET_NAME_MAX = 32;

const of = (type: keyof typeof INSERT_TYPE) => (id: string, name: string, values: Record<string, number>): EffectPreset =>
  ({ id: `factory:${type}:${id}`, name, type: INSERT_TYPE[type], values, factory: true });
const eq = of("eq"), comp = of("compressor"), chorus = of("chorus"), crush = of("crusher");

/** Factory presets: common dub mixing moves. Names are translated where they are shown. */
export const FACTORY_EFFECT_PRESETS: readonly EffectPreset[] = [
  eq("lowCut", "Low cut 80 Hz", { shape: 3, hz: 80, q: 0.707, slope: 1 }),
  eq("rumble", "Rumble cut 30 Hz", { shape: 3, hz: 30, q: 0.707, slope: 0 }),
  eq("mud", "Mud cut 300 Hz", { shape: 0, hz: 300, db: -4, q: 1.4 }),
  eq("boxy", "Box cut 600 Hz", { shape: 0, hz: 600, db: -5, q: 3 }),
  eq("presence", "Presence 3 kHz", { shape: 0, hz: 3000, db: 3, q: 1 }),
  eq("air", "Air shelf 10 kHz", { shape: 2, hz: 10000, db: 4, shelfSlope: 1 }),
  eq("warm", "Warm shelf 150 Hz", { shape: 1, hz: 150, db: 3, shelfSlope: 0.8 }),
  eq("dark", "Dark low-pass 4 kHz", { shape: 4, hz: 4000, q: 0.707, slope: 0 }),
  eq("telephone", "Telephone band", { shape: 4, hz: 2800, q: 1.2, slope: 1 }),
  eq("hum", "Hum notch 50 Hz", { shape: 5, hz: 50, q: 8 }),
  comp("level", "Gentle levelling", { threshold: -20, ratio: 2, attack: 0.02, release: 0.25, knee: 12, makeup: 2 }),
  comp("drums", "Drum weight", { threshold: -18, ratio: 4, attack: 0.03, release: 0.12, knee: 6, makeup: 4 }),
  comp("clamp", "Hard clamp", { threshold: -24, ratio: 20, attack: 0.0005, release: 0.08, knee: 0, makeup: 6 }),
  // Set the source to the kick's channel after choosing this one.
  comp("duck", "Duck (set the source)", { threshold: -30, ratio: 6, attack: 0.002, release: 0.22, knee: 6, makeup: 0 }),
  chorus("wide", "Slow wide pad", { mode: 0, rate: 0.18, depth: 4, delay: 9, spread: 1, lowCut: 150 }),
  chorus("tape", "Worn tape", { mode: 1, rate: 0.6, depth: 1.2, delay: 3, spread: 0.1 }),
  chorus("seasick", "Failing tape", { mode: 1, rate: 0.23, depth: 8, delay: 3, spread: 0.2 }),
  chorus("flanger", "Dark flanger", { mode: 0, rate: 0.08, depth: 3, delay: 1, feedback: 0.7, spread: 0.3 }),
  crush("sampler", "Old sampler", { bits: 12, rate: 22000 }),
  crush("grit", "Eight-bit grit", { bits: 8, rate: 11000 }),
  crush("ruin", "Ruined", { bits: 4, rate: 4000 }),
];

/** An effect from a preset: the type's defaults, then the preset's values, kept in range. On and mix keep their defaults. */
export function insertFromPreset(p: EffectPreset): Insert {
  const t = insertTypeSpec(p.type);
  if (!t) throw new Error(`unknown insert type ${p.type}`);
  const values: Record<string, number> = {};
  for (const [k, v] of Object.entries(p.values)) if (t.params.some((x) => x.key === k) && k !== "on" && k !== "mix") values[k] = v;
  return sanitiseInserts([newInsert(p.type, values)])[0]!;
}

/** A preset from an effect: its own params by key, without on and mix. */
export function presetFromInsert(ins: Insert, name: string, id: string): EffectPreset {
  const t = insertTypeSpec(ins.type)!;
  const values: Record<string, number> = {};
  for (const p of t.params) if (p.index >= 2) values[p.key] = ins.params[p.index];
  return { id, name: name.trim().slice(0, EFFECT_PRESET_NAME_MAX) || t.key, type: ins.type, values };
}

/** User presets from untrusted data: known types, finite values, named. */
export function sanitiseEffectPresets(raw: unknown): EffectPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: EffectPreset[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const { id, name, type, values } = r as Record<string, unknown>;
    if (typeof type !== "number" || !insertTypeSpec(type) || !values || typeof values !== "object") continue;
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(values)) if (typeof v === "number" && Number.isFinite(v)) clean[k] = v;
    out.push({
      id: typeof id === "string" && id && !id.startsWith("factory:") ? id : `u${out.length}`,
      name: typeof name === "string" && name.trim() ? name.trim().slice(0, EFFECT_PRESET_NAME_MAX) : insertTypeSpec(type)!.key,
      type, values: clean,
    });
  }
  return out;
}

export function loadEffectPresets(): EffectPreset[] {
  try { return sanitiseEffectPresets(JSON.parse(localStorage.getItem(EFFECT_PRESETS_KEY) ?? "[]")); } catch { return []; }
}

export function saveEffectPresets(list: readonly EffectPreset[]): void {
  try { localStorage.setItem(EFFECT_PRESETS_KEY, JSON.stringify(list)); } catch { /* storage may be unavailable */ }
}
