// The preset browser's actions (PLAN.md §20.3).
import {
  auditionNote, loadUserPresets, mergePresets, newPreset, parsePresetFile, presetTypeOk, saveUserPresets, serialisePresets,
  type Preset,
} from "../model/presets.ts";
import { t } from "../ui/i18n.ts";
import type { App } from "./app.ts";

/** A preset audition's target slot (0-based) and the instrument type it had. */
export interface PresetTarget { epoch: number; slot: number; type: number }

/** The user's presets, kept in this browser, and applying one to an instrument. */
export class PresetStore {
  private app: App;
  user: Preset[] = [];
  /** Counts preset applications, so the Instruments panel rebuilds its sliders. */
  applied = 0;
  /** Why the stored presets could not be read, if they could not. */
  readonly error: string | null = null;

  constructor(app: App) {
    this.app = app;
    const loaded = loadUserPresets();
    this.user = loaded.presets;
    if (loaded.error) this.error = String(loaded.error);
  }

  target(): PresetTarget {
    const slot = this.app.currentInst - 1;
    return { epoch: this.app.epoch, slot, type: this.app.song.instruments[slot]?.type ?? 0 };
  }

  async audition(p: Preset) {
    const t0 = performance.now();
    const { note, chord } = auditionNote(p.type);
    const job = this.app.previews.prepare(this.app.song, {
      channel: this.app.song.channels[this.app.cursor.ch], instrument: { name: p.name, type: p.type, params: p.params.slice() }, note, chord,
    });
    await this.app.previews.run(job, t0, () => this.app.startEngine());
  }

  /** Copy a preset's params into the pinned slot as one undo step. The slot keeps its name. */
  apply(p: Preset, tg: PresetTarget): boolean {
    const ins = this.app.song.instruments[tg.slot];
    if (tg.epoch !== this.app.epoch || !ins || ins.type !== tg.type || ins.type !== p.type || !presetTypeOk(p.type)) {
      this.app.say(t("That instrument has changed. Pick the preset again."));
      return false;
    }
    this.app.edit((s) => { s.instruments[tg.slot]!.params = p.params.slice(); });
    this.applied++;
    this.app.say(t("Applied {preset} to instrument {slot}.", { preset: p.name, slot: tg.slot + 1 }));
    return true;
  }

  private store(list: Preset[]): boolean {
    // After a failed read, never overwrite what is stored: it may be the user's only copy.
    if (this.error !== null) {
      this.app.say(t("Your stored presets could not be read, so they are left untouched. Export what you need, then reload."));
      return false;
    }
    const err = saveUserPresets(list);
    if (err) {
      this.app.say(t("Could not save presets ({error}). Nothing was changed.", { error: String(err) }));
      return false;
    }
    this.user = list;
    this.app.changed();
    return true;
  }

  save(slot: number, name: string) {
    const ins = this.app.song.instruments[slot];
    if (!ins) return this.app.say(t("That instrument slot is empty."));
    if (!presetTypeOk(ins.type)) return this.app.say(t("The sampler has no presets: its sample belongs to the song."));
    const p = newPreset(this.user, name || ins.name, ins.type, ins.params);
    if (this.store([...this.user, p])) this.app.say(t("Saved preset {name}.", { name: p.name }));
  }

  rename(id: string, name: string) {
    const n = name.trim();
    if (!n) return;
    this.store(this.user.map((p) => (p.id === id ? { ...p, name: n.slice(0, 32) } : p)));
  }

  remove(id: string) {
    this.store(this.user.filter((p) => p.id !== id));
  }

  importText(text: string) {
    let parsed;
    try {
      parsed = parsePresetFile(text);
    } catch (e) {
      return this.app.say(t("Could not import presets: {error}.", { error: String(e instanceof Error ? e.message : e) }));
    }
    const before = this.user.length;
    const merged = mergePresets(this.user, parsed.presets);
    if (this.store(merged)) this.app.say(t("Imported {added} preset(s), skipped {skipped}.", { added: merged.length - before, skipped: parsed.skipped + parsed.presets.length - (merged.length - before) }));
  }

  exportText(): string {
    return serialisePresets(this.user);
  }
}
