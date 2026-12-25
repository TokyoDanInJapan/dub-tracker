// Tiny DOM helpers.
import type { ParamSpec } from "../contract.gen.ts";
import { lang, t } from "./i18n.ts";
import { knob, segmented, toggleSwitch, type ParamEl } from "./knob.ts";

export type { ParamEl } from "./knob.ts";

type Attrs = Record<string, string | number | boolean | EventListener | undefined>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (k in el && typeof v !== "string") (el as any)[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export interface SliderOpts {
  spec: ParamSpec;
  get: () => number;
  /** Called continuously while dragging. */
  set: (v: number) => void;
  /** Called once when a drag starts, for an undo snapshot. */
  begin?: () => void;
  label?: string;
  enumLabels?: readonly string[];
  /** For an enum: the values to offer, if not every value from min to max. */
  enumValues?: readonly number[];
  /** Global or channel param id, so MIDI learn can target this control. */
  paramId?: number;
}

/** The English label of a contract param key: "delaySend" becomes "delay send". Translate it with t(). */
export const paramName = (key: string) => key.replace(/([A-Z])/g, " $1").toLowerCase();

/** A parameter key as the user sees it: the raw key in English, the translated name in Japanese. */
export const keyLabel = (key: string) => (lang === "ja" ? t(paramName(key)) : key);

/**
 * A param control (PLAN.md §36.1): a rotary knob for a continuous param, a switch for a toggle,
 * segmented buttons for an enum of up to four values, and a select for a longer enum. Each keeps
 * MIDI learn (data-param-id), undo (begin) and double-click or Delete to reset.
 */
export function paramControl(o: SliderOpts): ParamEl {
  const el = paramControlInner(o);
  if (o.paramId !== undefined) el.dataset.paramId = String(o.paramId);
  return el;
}

function paramControlInner(o: SliderOpts): ParamEl {
  const label = o.label ?? t(paramName(o.spec.key));
  const title = o.spec.doc
    ? t("{key}: {doc} (double-click resets)", { key: o.spec.key, doc: t(o.spec.doc) })
    : t("{key} (double-click resets)", { key: o.spec.key });
  const opts = { spec: o.spec, label, title, get: o.get, set: o.set, begin: o.begin };
  if (o.spec.curve === "toggle") return toggleSwitch(opts);
  if (o.spec.curve === "enum") {
    const values = o.enumValues ?? Array.from({ length: o.spec.max - o.spec.min + 1 }, (_, i) => o.spec.min + i);
    const text = (v: number) => o.enumLabels?.[v - o.spec.min] ?? String(v);
    if (values.length <= 4) return segmented(opts, values, text);
    const sel = h("select", { class: "pselect" });
    for (const v of values) sel.append(h("option", { value: v }, text(v)));
    sel.value = String(Math.round(o.get()));
    // Blur after a choice: keys go back to the grid, and a panel that depends on the choice can rebuild.
    sel.addEventListener("change", () => { o.begin?.(); o.set(Number(sel.value)); sel.blur(); });
    const el: ParamEl = h("label", { class: "param", title }, h("span", { class: "plabel" }, label), sel);
    el.update = (v) => { sel.value = String(Math.round(v)); };
    el.sync = () => { if (document.activeElement !== sel) sel.value = String(Math.round(o.get())); };
    return el;
  }
  return knob(opts);
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
