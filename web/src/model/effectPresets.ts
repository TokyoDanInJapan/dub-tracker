// Effect presets (PLAN.md §33.3): factory presets per insert type, and user presets kept in this
// browser. A preset holds a type and its own params by key, so it survives a type gaining params:
// a key the type no longer has is ignored, and a param the preset lacks takes its default.
import { INSERT_TYPE } from "../contract.gen.ts";
import { newInsert, sanitiseInserts, type Insert } from "./inserts.ts";
import { insertTypeSpec } from "./params.ts";

export interface EffectPreset { id: string; name: string; type: number; values: Record<string, number>; factory?: boolean }

export const EFFECT_PRESETS_KEY = "dubtracker.effectPresets";
export const EFFECT_PRESET_NAME_MAX = 32;

const eq = (id: string, name: string, values: Record<string, number>): EffectPreset =>
  ({ id: `factory:eq:${id}`, name, type: INSERT_TYPE.eq, values, factory: true });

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
