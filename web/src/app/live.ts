// Live control: MIDI learn, CC bindings and the param-id helpers shared by perform tools.
import { CH, G } from "../contract.gen.ts";
import { baseOf, channelId, globalId, paramForId } from "../model/params.ts";
import { fromNorm } from "../model/music.ts";
import { macroSlotOf } from "../model/macros.ts";
import type { App } from "./app.ts";
import { t } from "../ui/i18n.ts";
import { keyLabel } from "../ui/dom.ts";
import { previewChordArg } from "../model/songChords.ts";
import { insertTypeSpec } from "../model/params.ts";

/** An insert type's label, as the effect cards show it. */
export const insertTypeLabel = (type: number) => keyLabel(insertTypeSpec(type)?.key ?? "?");

export { channelId, globalId, paramForId, type ParamRef } from "../model/params.ts";

export function paramLabel(app: App, id: number): string {
  const slot = macroSlotOf(id);
  if (slot !== null) return t("macro {n} ({name})", { n: slot + 1, name: app.song.macros[slot]?.name ?? t("empty") });
  const p = paramForId(id, app.song);
  if (!p) return `#${id}`;
  if (p.scope === "global") return keyLabel(p.spec.key);
  if (p.scope === "insert") {
    const type = app.song.channels[p.ch].inserts[p.slot]!.type;
    return `${app.song.channels[p.ch].name}.fx${p.slot + 1} ${insertTypeLabel(type)}.${keyLabel(p.spec.key)}`;
  }
  // A binding can name a channel the song does not have.
  return `${app.song.channels[p.ch]?.name ?? t("channel {ch}", { ch: p.ch + 1 })}.${keyLabel(p.spec.key)}`;
}

/** Base (song) value of a param. */
export function baseValue(app: App, id: number): number {
  const p = paramForId(id, app.song);
  return p ? baseOf(app.song, p) : 0;
}

// ---------------------------------------------------------------- MIDI

const BINDINGS_KEY = "dubtracker.midi";

export class Midi {
  /** "status-channel:cc" → param id */
  bindings = new Map<string, number>();
  learnMode = false;
  learnTarget: number | null = null;
  connected = 0;
  /** "status-channel:note" → the tracker channel that note started on, for its note-off. */
  private notes = new Map<string, number>();
  private app: App;

  constructor(app: App) {
    this.app = app;
    try {
      const raw = localStorage.getItem(BINDINGS_KEY);
      if (raw) this.bindings = new Map(JSON.parse(raw));
    } catch { /* blocked storage */ }
  }

  private save() {
    try { localStorage.setItem(BINDINGS_KEY, JSON.stringify([...this.bindings])); } catch { /* ignore */ }
  }

  unbind(key: string) {
    this.bindings.delete(key);
    this.save();
    this.app.changed();
  }

  /** Replace every binding (an undo of a channel removal puts them back). */
  setBindings(list: [string, number][]) {
    this.bindings = new Map(list);
    this.save();
  }

  /**
   * Move every binding to the param id `to` gives, and drop those it maps to null. A channel
   * removal uses it so that bindings follow their channels.
   */
  remapBindings(to: (id: number) => number | null) {
    const next = new Map<string, number>();
    for (const [key, id] of this.bindings) {
      const moved = to(id);
      if (moved !== null) next.set(key, moved);
    }
    this.bindings = next;
    this.save();
  }

  /** Arm learn for a param (called when a param control is clicked in learn mode). */
  arm(id: number) {
    this.learnTarget = id;
    this.app.say(t("MIDI learn: move a controller to bind it to {param}.", { param: paramLabel(this.app, id) }));
  }

  async install() {
    if (!("requestMIDIAccess" in navigator)) return;
    try {
      const access = await navigator.requestMIDIAccess();
      const bind = () => {
        this.connected = 0;
        access.inputs.forEach((input) => {
          this.connected++;
          input.onmidimessage = (ev) => this.onMessage(ev.data);
        });
        this.app.changed();
      };
      bind();
      access.onstatechange = bind;
    } catch { /* MIDI blocked or unavailable */ }
  }

  onMessage(data: Uint8Array | null) {
    if (!data || data.length < 3) return;
    const [st, d1, d2] = data;
    const type = st & 0xf0;
    const app = this.app;
    if (type === 0xb0) {
      const key = `${st & 0x0f}:${d1}`;
      if (this.learnTarget !== null) {
        this.bindings.set(key, this.learnTarget);
        this.save();
        app.say(t("Bound CC {cc} (MIDI channel {ch}) to {param}.", { cc: d1, ch: (st & 15) + 1, param: paramLabel(app, this.learnTarget) }));
        this.learnTarget = null;
        return;
      }
      const n = d2 / 127;
      const bound = this.bindings.get(key);
      const id = bound ?? defaultBinding(d1);
      if (id === null) return;
      // A slot binding drives whatever macro the loaded song has there, and nothing for an empty slot.
      const slot = macroSlotOf(id);
      if (slot !== null) return app.macros.move(slot, n, "midi");
      // A binding to a channel the song does not have does nothing.
      const p = paramForId(id, app.song);
      if (p) app.liveMove(id, fromNorm(p.spec, n), "midi");
    } else if (type === 0x90 && d2 > 0 && app.cursor.ch < app.channels) {
      this.notes.set(`${st & 0x0f}:${d1}`, app.cursor.ch);
      void app.engine?.previewOn(app.cursor.ch, d1, app.cell().inst || app.currentInst, previewChordArg(app.cell().chord, app.cell().flags), Math.round((d2 / 127) * 64));
    } else if (type === 0x80 || (type === 0x90 && d2 === 0)) {
      const key = `${st & 0x0f}:${d1}`;
      const ch = this.notes.get(key) ?? app.cursor.ch;
      this.notes.delete(key);
      app.engine?.previewOff(ch);
    }
  }
}

/** Fixed mapping for unbound CCs: 1-8 delay sends, 9 feedback, 10-17 cutoffs. Channels the song lacks are ignored where the binding is used. */
function defaultBinding(cc: number): number | null {
  if (cc >= 1 && cc <= 8) return channelId(cc - 1, CH.delaySend);
  if (cc === 9) return globalId(G.delayFeedback);
  if (cc >= 10 && cc <= 17) return channelId(cc - 10, CH.cutoff);
  return null;
}
