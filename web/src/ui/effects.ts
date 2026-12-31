// The Effects section of the Channel panel: the channel's signal path as a list
// of cards, in order. Built-in stages are fixed. Insert cards can be added, moved, removed,
// switched off and retyped. Every insert control comes from the contract (INSERT_TYPES), so a
// new effect type appears here without code: its params, ranges, units, enum options and
// visibility rules are all data.
import { CHANNEL_PARAMS, LIMITS, type InsertTypeSpec, type ParamSpec } from "../contract.gen.ts";
import type { App } from "../app/app.ts";
import { insertTypeLabel } from "../app/live.ts";
import { eqGainDb } from "../model/eqResponse.ts";
import {
  FACTORY_EFFECT_PRESETS, insertFromPreset, loadEffectPresets, presetFromInsert, saveEffectPresets, type EffectPreset,
} from "../model/effectPresets.ts";
import {
  INSERT_SLOTS, addInsert, copyChain, countRemoved, dropSlots, insertParamVisible, insertTypes, pasteChain, removeInsert,
  retypeInsert, swapInserts, type Insert,
} from "../model/inserts.ts";
import { formatValue } from "../model/music.ts";
import { channelId, insertId, insertTypeSpec } from "../model/params.ts";
import { h, paramControl, paramName } from "./dom.ts";
import { t } from "./i18n.ts";

/** Which cards are open, by stage key, kept across panel rebuilds. Effects start open. */
const closed = new Set<string>();
const opened = new Set<string>();
/** The chain copied with "Copy chain". */
let chainClip: (Insert | null)[] | null = null;
/** Bumped when the user presets change, so the panel rebuilds its preset lists. */
let presetsVersion = 0;

/** A panel signature part: what changes which controls the section shows. */
export function insertsSig(inserts: readonly (Insert | null)[]): string {
  return JSON.stringify(inserts.map((i) => {
    if (!i) return 0;
    const type = insertTypeSpec(i.type);
    return [i.type, ...(type?.params ?? []).filter((p) => p.curve === "enum" || p.curve === "toggle").map((p) => i.params[p.index])];
  })) + `:${chainClip ? 1 : 0}:${presetsVersion}`;
}

/** Labels of an enum's options, indexed by value: the contract's label, or its key spelt out, translated. */
const optionLabels = (p: ParamSpec, app?: App): string[] | undefined => {
  if (!p.options) return undefined;
  const out: string[] = p.selector === "channel" && app ? app.song.channels.map((c, i) => `${i + 1} ${c.name}`) : [];
  for (const o of p.options) out[o.id - p.min] = t(o.label ?? paramName(o.key));
  return out;
};

/** The values of an enum that names a channel: the song's channels, then its other options. */
const channelValues = (p: ParamSpec, app: App): number[] | undefined =>
  p.selector === "channel" ? [...(p.options ?? []).map((o) => o.id), ...app.song.channels.map((_, i) => i)] : undefined;

/** A short text for a value: an option's label, or the formatted value. */
const valueText = (p: ParamSpec, v: number) => (p.options ? optionLabels(p)![Math.round(v) - p.min] ?? String(v) : formatValue(p, v));

/** The values of an effect's visible own params, up to three, for its card's summary. */
function insertSummary(ins: Insert): string {
  const type = insertTypeSpec(ins.type)!;
  const parts = type.params.filter((p) => p.index >= 2 && insertParamVisible(type, p, ins.params)).slice(0, 3).map((p) => valueText(p, ins.params[p.index]));
  const off = ins.params[0] ? "" : ` (${t("off")})`;
  return parts.join(" · ") + off;
}

const byKey = (k: string) => CHANNEL_PARAMS.find((p) => p.key === k)!;

export function effectsSection(app: App, ch: number): HTMLElement[] {
  const chan = () => app.song.channels[ch];
  const curve = eqCurve(app, ch);
  const refreshers: (() => void)[] = [curve.draw];
  const refresh = () => { for (const r of refreshers) r(); };

  /** A card: a details element whose summary carries a title, a live summary text and optional buttons. */
  const card = (key: string, title: string, summary: () => string, body: HTMLElement[], buttons: HTMLElement[] = [], startOpen = false) => {
    const sum = h("span", { class: "fx-sum" }, summary());
    refreshers.push(() => { sum.textContent = summary(); });
    const isOpen = startOpen ? !closed.has(key) : opened.has(key);
    const d = h("details", { class: "fx-card", open: isOpen },
      h("summary", {}, h("span", { class: "fx-title" }, title), sum, h("span", { class: "fx-buttons" }, ...buttons)),
      ...body);
    d.addEventListener("toggle", () => {
      (startOpen ? closed : opened)[(d.open !== startOpen) ? "add" : "delete"](key);
    });
    return d;
  };
  /** A button inside a summary: it acts, and does not open or close the card. */
  const mini = (label: string, title: string, act: () => void, disabled = false) => {
    const b = h("button", { class: "mini", title, disabled }, label);
    // Blur first: the panel does not rebuild while one of its controls has focus.
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); b.blur(); act(); });
    return b;
  };

  // Built-in stage controls: the channel's own params.
  const ctl = (k: string) => {
    const p = byKey(k);
    return paramControl({
      spec: p, paramId: channelId(ch, p.index),
      get: () => chan().params[p.index], begin: () => app.snapshot(),
      set: (v) => { chan().params[p.index] = v; app.baseEdited(channelId(ch, p.index)); app.sync(); refresh(); },
    });
  };
  const val = (k: string) => chan().params[byKey(k).index];
  const fmt = (k: string) => formatValue(byKey(k), val(k));
  const stage = (key: string, title: string, keys: string[], summary: () => string) => card(key, title, summary, keys.map(ctl));

  const cards: HTMLElement[] = [
    stage("hp", t("High-pass"), ["hpHz"], () => (val("hpHz") > 0 ? fmt("hpHz") : t("off"))),
    stage("filter", t("Filter"), ["cutoff", "resonance"], () => (val("cutoff") >= byKey("cutoff").max ? t("open") : `${fmt("cutoff")} · ${fmt("resonance")}`)),
    stage("drive", t("Drive"), ["drive"], () => (val("drive") > 0 ? fmt("drive") : t("off"))),
    stage("bell", t("EQ"), ["eqHz", "eqDb", "eqQ"], () => (val("eqDb") !== 0 ? `${fmt("eqHz")} · ${fmt("eqDb")} · Q ${fmt("eqQ")}` : t("off"))),
  ];

  // Insert cards, in slot order.
  const used = chan().inserts.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
  for (const slot of used) cards.push(insertCard(app, ch, slot, used, card, mini, refreshers, refresh));

  // Adding an effect.
  const full = used.length >= INSERT_SLOTS;
  const add = h("select", { class: "pselect", disabled: full, title: full ? t("All {n} effect slots are in use.", { n: INSERT_SLOTS }) : t("Add an effect after the EQ") },
    h("option", { value: "" }, t("+ Effect")),
    ...insertTypes().map((ty) => h("option", { value: ty.id, title: t(ty.doc) }, insertTypeLabel(ty.id))));
  add.addEventListener("change", () => {
    const type = Number(add.value);
    add.blur();
    if (!type) return;
    app.structure.insertEdit(ch, (s) => { addInsert(s, ch, type); });
  });

  cards.push(stage("width", t("Width"), ["width", "widthHz", "widthTopHz", "widthMs"], () => {
    if (val("width") === 0) return t("off");
    const top = val("widthTopHz") >= byKey("widthTopHz").max ? "" : `–${fmt("widthTopHz")}`;
    return `${fmt("width")} · ${fmt("widthHz")}${top}`;
  }));

  const copy = h("button", { title: t("Copy this channel's effects") }, t("Copy chain"));
  copy.addEventListener("click", () => { copy.blur(); chainClip = copyChain(app.song, ch); app.say(t("Copied the effects of channel {ch}.", { ch: ch + 1 })); app.changed(); });
  const paste = h("button", { title: t("Replace this channel's effects with the copied ones"), disabled: !chainClip }, t("Paste chain"));
  paste.addEventListener("click", () => {
    paste.blur();
    if (!chainClip) return;
    const clip = chainClip;
    const lost = countRemoved(app.song, dropSlots(ch, [0, 1, 2, 3]));
    if (lost && !confirm(t("Replace the effects of channel {ch}? {n} lanes and macro targets on them go. Undo brings them back.", { ch: ch + 1, n: lost }))) return;
    app.structure.insertEdit(ch, (s) => pasteChain(s, ch, clip));
  });

  return [
    h("h4", {}, t("Effects")),
    h("p", { class: "hint" }, t("The channel's signal path, in order. Built-in stages are always there. Add up to {n} effects between the EQ and the width.", { n: INSERT_SLOTS })),
    curve.el,
    ...cards.slice(0, cards.length - 1),
    h("div", { class: "row buttons" }, add, copy, paste),
    cards[cards.length - 1],
  ];
}

type CardFn = (key: string, title: string, summary: () => string, body: HTMLElement[], buttons?: HTMLElement[], startOpen?: boolean) => HTMLElement;
type MiniFn = (label: string, title: string, act: () => void, disabled?: boolean) => HTMLElement;

function insertCard(app: App, ch: number, slot: number, used: number[], card: CardFn, mini: MiniFn, refreshers: (() => void)[], refresh: () => void): HTMLElement {
  const cur = () => app.song.channels[ch].inserts[slot];
  const ins = cur()!;
  const type = insertTypeSpec(ins.type)!;
  const pos = used.indexOf(slot);
  const prev = used[pos - 1], next = used[pos + 1];
  const name = insertTypeLabel(ins.type);

  const remove = () => {
    const lost = countRemoved(app.song, dropSlots(ch, [slot]));
    if (lost && !confirm(t("Remove effect {n} ({type})? Its {k} lanes and macro targets go. Undo brings them back.", { n: slot + 1, type: name, k: lost }))) return;
    app.structure.insertEdit(ch, (s) => removeInsert(s, ch, slot));
  };
  const onBox = h("input", { type: "checkbox", checked: ins.params[0] !== 0, title: t("On (switching fades over 10 ms)") });
  onBox.addEventListener("click", (e) => e.stopPropagation());
  onBox.addEventListener("change", () => {
    onBox.blur();
    app.snapshot();
    const i = cur();
    if (!i) return;
    i.params[0] = onBox.checked ? 1 : 0;
    app.baseEdited(insertId(ch, slot, 0));
    app.sync();
    app.changed();
  });
  const buttons = [
    onBox,
    mini("↑", t("Move earlier in the chain"), () => app.structure.insertEdit(ch, (s) => swapInserts(s, ch, slot, prev)), prev === undefined),
    mini("↓", t("Move later in the chain"), () => app.structure.insertEdit(ch, (s) => swapInserts(s, ch, slot, next)), next === undefined),
    mini("×", t("Remove this effect"), remove),
  ];

  // Changing the type replaces the effect with the new type's defaults.
  const typeSel = h("select", { class: "pselect" }, ...insertTypes().map((ty) => h("option", { value: ty.id, selected: ty.id === ins.type, title: t(ty.doc) }, insertTypeLabel(ty.id))));
  typeSel.addEventListener("change", () => {
    const to = Number(typeSel.value);
    typeSel.blur();
    if (to === ins.type) return;
    const lost = countRemoved(app.song, dropSlots(ch, [slot]));
    if (lost && !confirm(t("Change effect {n} to {type}? Its {k} lanes and macro targets go. Undo brings them back.", { n: slot + 1, type: insertTypeLabel(to), k: lost }))) { typeSel.value = String(ins.type); return; }
    app.structure.insertEdit(ch, (s) => retypeInsert(s, ch, slot, to));
  });

  const controls = type.params.filter((p) => p.index >= 1 && insertParamVisible(type, p, ins.params)).map((p) => {
    const id = insertId(ch, slot, p.index);
    return paramControl({
      spec: p, paramId: id, enumLabels: optionLabels(p, app), enumValues: channelValues(p, app), label: t(paramName(p.key)),
      get: () => cur()?.params[p.index] ?? p.default, begin: () => app.snapshot(),
      set: (v) => {
        const i = cur();
        if (!i) return;
        i.params[p.index] = v;
        app.baseEdited(id);
        app.sync();
        // An enum or toggle can change which controls show, so the panel rebuilds.
        if (p.curve === "enum" || p.curve === "toggle") app.changed();
        else refresh();
      },
    });
  });

  return card(`fx${slot}`, t("Effect {n}: {type}", { n: slot + 1, type: name }), () => (cur() ? insertSummary(cur()!) : ""), [
    h("label", { class: "param" }, h("span", { class: "plabel" }, t("type")), typeSel),
    presetRow(app, ch, slot, type),
    ...controls,
  ], buttons, true);
}

/** Factory and user presets for an effect's type, with save and delete. */
function presetRow(app: App, ch: number, slot: number, type: InsertTypeSpec): HTMLElement {
  const cur = () => app.song.channels[ch].inserts[slot];
  const user = loadEffectPresets().filter((p) => p.type === type.id);
  const factory = FACTORY_EFFECT_PRESETS.filter((p) => p.type === type.id);
  const sel = h("select", { class: "pselect" },
    h("option", { value: "" }, t("Preset…")),
    ...(factory.length ? [h("optgroup", { label: t("Factory") }, ...factory.map((p) => h("option", { value: p.id }, t(p.name))))] : []),
    ...(user.length ? [h("optgroup", { label: t("Yours") }, ...user.map((p) => h("option", { value: p.id }, p.name)))] : []));
  const find = (id: string): EffectPreset | undefined => [...factory, ...user].find((p) => p.id === id);
  sel.addEventListener("change", () => {
    const p = find(sel.value);
    sel.blur();
    if (!p) return;
    const keep = cur();
    if (!keep) return;
    // Same type, so lanes stay valid: only the params change, and on and mix stay as they are.
    app.edit(() => {
      const next = insertFromPreset(p);
      next.params[0] = keep.params[0];
      next.params[1] = keep.params[1];
      app.song.channels[ch].inserts[slot] = next;
    });
    for (let i = 0; i < LIMITS.insertParamSlots; i++) app.baseEdited(insertId(ch, slot, i));
  });
  const save = h("button", { class: "mini", title: t("Save this effect's settings as a preset in this browser") }, t("Save"));
  save.addEventListener("click", () => {
    save.blur();
    const i = cur();
    if (!i) return;
    const name = prompt(t("Preset name"), insertTypeLabel(i.type));
    if (!name) return;
    const list = loadEffectPresets();
    list.push(presetFromInsert(i, name, `u${Date.now().toString(36)}`));
    saveEffectPresets(list);
    presetsVersion++;
    app.say(t("Saved preset {name}.", { name }));
    app.changed();
  });
  const del = h("button", { class: "mini", title: t("Delete the chosen preset of yours"), disabled: !user.length }, t("Delete"));
  del.addEventListener("click", () => {
    del.blur();
    const p = user.find((x) => x.id === sel.value) ?? (user.length === 1 ? user[0] : undefined);
    if (!p) return app.say(t("Choose one of your presets first."));
    if (!confirm(t("Delete preset {name}?", { name: p.name }))) return;
    saveEffectPresets(loadEffectPresets().filter((x) => x.id !== p.id));
    presetsVersion++;
    app.changed();
  });
  return h("div", { class: "row buttons" }, sel, save, del);
}

/** The channel's combined EQ response, drawn on a log-frequency axis from 20 Hz to 20 kHz, ±24 dB. */
function eqCurve(app: App, ch: number): { el: HTMLElement; draw: () => void } {
  const W = 300, H = 72, RANGE = 24;
  const canvas = h("canvas", { class: "eq-curve", width: W * 2, height: H * 2, title: t("The channel's EQ: the built-in bell and every eq effect") });
  const draw = () => {
    const g = canvas.getContext("2d");
    if (!g) return;
    const css = getComputedStyle(document.documentElement);
    const line = css.getPropertyValue("--line").trim() || "#333", accent = css.getPropertyValue("--accent").trim() || "#5fd4c4";
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, W, H);
    const y = (db: number) => H / 2 - (Math.max(-RANGE, Math.min(RANGE, db)) / RANGE) * (H / 2 - 2);
    const x = (f: number) => (Math.log10(f / 20) / 3) * W;
    g.strokeStyle = line;
    g.lineWidth = 1;
    g.beginPath();
    for (const db of [-12, 0, 12]) { g.moveTo(0, y(db)); g.lineTo(W, y(db)); }
    for (const f of [100, 1000, 10000]) { g.moveTo(x(f), 0); g.lineTo(x(f), H); }
    g.stroke();
    const c = app.song.channels[ch];
    g.strokeStyle = accent;
    g.lineWidth = 1.5;
    g.beginPath();
    for (let px = 0; px <= W; px++) {
      const f = 20 * 10 ** ((3 * px) / W);
      const yy = y(eqGainDb(f, c.params, c.inserts));
      if (px === 0) g.moveTo(px, yy); else g.lineTo(px, yy);
    }
    g.stroke();
  };
  queueMicrotask(draw);
  return { el: canvas, draw };
}

