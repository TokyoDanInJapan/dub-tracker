// Rotary knobs, switches and segmented choices (PLAN.md §36.1). paramControl in dom.ts makes one of
// these for every param. A knob's arc runs from the param's default to its value, so moved values
// stand out, and its colour comes from the param's family.
import type { ParamSpec } from "../contract.gen.ts";
import { formatValue, fromNorm, toNorm } from "../model/music.ts";
import { t } from "./i18n.ts";

/**
 * A param control. update() shows a value set from elsewhere, as a macro moving does, and sync()
 * reads the control's own value again, after an edit made in another view. Neither calls a setter.
 */
export type ParamEl = HTMLElement & { update?: (v: number) => void; sync?: () => void };

export interface ControlOpts {
  spec: ParamSpec;
  label: string;
  title: string;
  get: () => number;
  set: (v: number) => void;
  begin?: () => void;
}

/** Colour families: the knob's arc takes the family's colour from the theme. */
export type Family = "amp" | "pitch" | "filter" | "tone" | "space" | "mod";

const FAMILY_RULES: [Family, RegExp][] = [
  ["mod", /^lfo|motion|modRate|modDepth|drift/i],
  ["space", /send|feedback|wow|flutter|width|^pan|spread|crossfeed|duck|predelay|diffusion|reverb(decay|model)|toreverb|division|return/i],
  ["pitch", /pitch|tune|detune|glide|settle|ratio|rootnote|track|unison/i],
  ["filter", /cutoff|filter|lp|hp|res|^q$|bpq|^bp$|eq|tone|damping|sweep|slope|hz$/i],
  ["amp", /gain|attack|decay|sustain|release|volume|level|tail|ring|threshold|ratio|ceiling/i],
];

export function familyOf(key: string): Family {
  for (const [f, re] of FAMILY_RULES) if (re.test(key)) return f;
  return "tone";
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Suffixes a typed value may carry, by the param's unit: each maps to a factor into that unit. */
const SUFFIXES: Record<string, Record<string, number>> = {
  Hz: { hz: 1, k: 1000, khz: 1000 },
  s: { s: 1, ms: 0.001 },
  ms: { ms: 1, s: 1000 },
  dB: { db: 1 },
  semitones: { st: 1, semitones: 1 },
  st: { st: 1 },
  cents: { c: 1, ct: 1, cents: 1 },
  ct: { c: 1, ct: 1 },
  oct: { oct: 1 },
};

/**
 * Parse a typed value in the param's units: "1.2k" is 1200 Hz, "350ms" is 0.35 for a time in
 * seconds and "2s" is 2000 for one in milliseconds. A suffix that does not fit the param's unit, or
 * text that is not a number, gives null. The result is clamped to the param's range.
 */
export function parseTyped(spec: ParamSpec, text: string): number | null {
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*([a-z]*)\s*$/i.exec(text.replace(",", "."));
  if (!m) return null;
  let v = Number(m[1]);
  const suffix = m[2].toLowerCase();
  if (suffix) {
    const factor = SUFFIXES[spec.unit ?? ""]?.[suffix];
    if (factor === undefined) return null;
    v *= factor;
  }
  if (!Number.isFinite(v)) return null;
  v = Math.max(spec.min, Math.min(spec.max, v));
  return spec.curve === "enum" || spec.curve === "toggle" ? Math.round(v) : v;
}

const NS = "http://www.w3.org/2000/svg";
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

// Knob geometry: a 270° sweep from lower left (135°) clockwise to lower right.
const A0 = 135, SPAN = 270, R = 15, C = 20;
const pt = (deg: number, r = R) => [C + r * Math.cos((deg * Math.PI) / 180), C + r * Math.sin((deg * Math.PI) / 180)];
function arc(a: number, b: number): string {
  if (b < a) [a, b] = [b, a];
  if (b - a < 0.5) return "";
  const [x0, y0] = pt(a), [x1, y1] = pt(b);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 ${b - a > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function knob(o: ControlOpts): ParamEl {
  const { spec } = o;
  const el = document.createElement("div") as ParamEl;
  el.className = "knob";
  el.dataset.family = familyOf(spec.key);
  el.title = o.title;
  const dial = document.createElement("div");
  dial.className = "knob-dial";
  dial.tabIndex = 0;
  dial.setAttribute("role", "slider");
  dial.setAttribute("aria-label", o.label);
  dial.setAttribute("aria-valuemin", String(spec.min));
  dial.setAttribute("aria-valuemax", String(spec.max));
  const s = svg("svg", { viewBox: "0 0 40 40", width: 40, height: 40, "aria-hidden": "true" });
  s.append(
    svg("path", { class: "k-track", d: arc(A0, A0 + SPAN) }),
    svg("path", { class: "k-arc" }),
    svg("circle", { class: "k-cap", cx: C, cy: C, r: 10.5 }),
    svg("line", { class: "k-ptr" }),
  );
  dial.append(s);
  const value = document.createElement("button");
  value.type = "button";
  value.className = "knob-value";
  // Tab goes from knob to knob: Enter on the dial types a value, as a click on this does.
  value.tabIndex = -1;
  value.title = t("Click to type a value");
  const label = document.createElement("span");
  label.className = "knob-label";
  label.textContent = o.label;
  el.append(dial, value, label);
  const arcEl = s.querySelector(".k-arc")!, ptr = s.querySelector(".k-ptr")!;

  const show = (v: number) => {
    const n = clamp01(toNorm(spec, v)), d = clamp01(toNorm(spec, spec.default));
    const a = A0 + n * SPAN;
    arcEl.setAttribute("d", arc(A0 + d * SPAN, a));
    const [x0, y0] = pt(a, 3.5), [x1, y1] = pt(a, 9.5);
    ptr.setAttribute("x1", x0.toFixed(2)); ptr.setAttribute("y1", y0.toFixed(2));
    ptr.setAttribute("x2", x1.toFixed(2)); ptr.setAttribute("y2", y1.toFixed(2));
    const text = formatValue(spec, v);
    value.textContent = text;
    dial.setAttribute("aria-valuenow", String(v));
    dial.setAttribute("aria-valuetext", text);
    el.classList.toggle("moved", Math.abs(n - d) > 0.002);
  };
  // One undo snapshot per gesture, taken at its first real change, so a click that changes
  // nothing does not cost the redo history (PLAN.md §36.1).
  let pending = false;
  const startGesture = () => { pending = true; };
  const apply = (v: number) => {
    if (v === o.get()) return show(v);
    if (pending) { o.begin?.(); pending = false; }
    o.set(v);
    show(o.get());
  };
  const setNorm = (n: number) => apply(fromNorm(spec, clamp01(n)));

  // Drag up or down: 200 px for the whole range, Shift for a tenth of that.
  dial.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dial.focus();
    dial.setPointerCapture(e.pointerId);
    startGesture();
    let last = e.clientY, n = clamp01(toNorm(spec, o.get()));
    el.classList.add("dragging");
    // One controller per drag removes every listener of the gesture together.
    const gesture = new AbortController();
    const end = () => { pending = false; el.classList.remove("dragging"); gesture.abort(); };
    dial.addEventListener("pointermove", (m) => {
      n = clamp01(n + (last - m.clientY) / (m.shiftKey ? 2000 : 200));
      last = m.clientY;
      setNorm(n);
    }, { signal: gesture.signal });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) dial.addEventListener(type, end, { signal: gesture.signal });
  });
  dial.addEventListener("dblclick", () => { startGesture(); apply(spec.default); pending = false; });

  // A run of key or wheel steps is one gesture, until it pauses or the knob loses focus.
  let runTimer = 0;
  const endRun = () => { clearTimeout(runTimer); runTimer = 0; pending = false; };
  const run = () => {
    if (!runTimer) startGesture();
    clearTimeout(runTimer);
    runTimer = window.setTimeout(endRun, 700);
  };
  dial.addEventListener("blur", endRun);
  dial.addEventListener("keydown", (e) => {
    const n = clamp01(toNorm(spec, o.get()));
    const step = e.shiftKey ? 0.001 : 0.01;
    let to: number | null = null;
    switch (e.key) {
      case "ArrowUp": case "ArrowRight": to = n + step; break;
      case "ArrowDown": case "ArrowLeft": to = n - step; break;
      case "PageUp": to = n + 0.1; break;
      case "PageDown": to = n - 0.1; break;
      case "Home": to = 0; break;
      case "End": to = 1; break;
      case "Backspace": case "Delete": run(); apply(spec.default); break;
      case "Enter": startTyping(); break;
      default: return; // Space and the tracker's other keys pass through
    }
    if (to !== null) { run(); setNorm(to); }
    e.preventDefault();
    e.stopPropagation();
  });
  // The wheel turns a knob only while it has focus, so the panel still scrolls past it.
  dial.addEventListener("wheel", (e) => {
    if (document.activeElement !== dial) return;
    e.preventDefault();
    run();
    setNorm(clamp01(toNorm(spec, o.get())) - Math.sign(e.deltaY) * (e.shiftKey ? 0.002 : 0.02));
  }, { passive: false });

  // Typed values: the value turns into a text field. Enter or leaving sets it, Escape cancels. The
  // field starts with the exact value, so opening and leaving it changes nothing.
  const startTyping = () => {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "knob-input";
    input.value = exactText(spec, o.get());
    const initial = input.value;
    input.setAttribute("aria-label", o.label);
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      if (commit && input.value.trim() !== initial) {
        const v = parseTyped(spec, input.value);
        if (v !== null) { startGesture(); apply(v); pending = false; }
      }
      input.replaceWith(value);
      if (commit) dial.focus();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); dial.focus(); }
    });
    input.addEventListener("blur", () => finish(true));
    value.replaceWith(input);
    input.focus();
    input.select();
  };
  value.addEventListener("click", startTyping);

  el.update = show;
  el.sync = () => show(o.get());
  show(o.get());
  return el;
}

/** A value as typed text that parses back to the same number: up to 7 significant digits. */
export function exactText(spec: ParamSpec, v: number): string {
  const n = String(Number(v.toPrecision(7)));
  return spec.unit === "s" ? `${n}s` : spec.unit === "ms" ? `${n}ms` : n;
}

/** An on/off param as a switch. */
export function toggleSwitch(o: ControlOpts): ParamEl {
  const el = document.createElement("label") as ParamEl;
  el.className = "param switch-row";
  el.title = o.title;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "switch";
  b.setAttribute("role", "switch");
  const name = document.createElement("span");
  name.className = "plabel";
  name.textContent = o.label;
  el.append(b, name);
  const show = (v: number) => { b.classList.toggle("on", v !== 0); b.setAttribute("aria-checked", String(v !== 0)); };
  b.addEventListener("click", () => { o.begin?.(); o.set(o.get() !== 0 ? 0 : 1); show(o.get()); b.blur(); });
  el.update = show;
  el.sync = () => show(o.get());
  show(o.get());
  return el;
}

/** A short enum (up to four values) as segmented buttons. */
export function segmented(o: ControlOpts, values: readonly number[], labels: (v: number) => string): ParamEl {
  const el = document.createElement("div") as ParamEl;
  el.className = "param seg-row";
  el.title = o.title;
  const name = document.createElement("span");
  name.className = "plabel";
  name.textContent = o.label;
  const group = document.createElement("div");
  group.className = "seg";
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", o.label);
  const buttons = values.map((v) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = labels(v);
    b.setAttribute("role", "radio");
    b.addEventListener("click", () => { o.begin?.(); o.set(v); show(o.get()); b.blur(); });
    group.append(b);
    return b;
  });
  const show = (cur: number) => buttons.forEach((b, i) => {
    const on = values[i] === Math.round(cur);
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  });
  el.append(name, group);
  el.update = show;
  el.sync = () => show(o.get());
  show(o.get());
  return el;
}

/**
 * Wrap each run of knobs in a grid, in this element and every element below it, so that panels can
 * list their controls one after another and still get rows of knobs.
 */
export function flowKnobs(root: Element) {
  const kids = [...root.children];
  let run: Element[] = [];
  const flush = () => {
    if (run.length) {
      const grid = document.createElement("div");
      grid.className = "knobs";
      run[0].before(grid);
      grid.append(...run);
    }
    run = [];
  };
  for (const k of kids) {
    if (k.classList.contains("knob")) { run.push(k); continue; }
    flush();
    if (!k.classList.contains("knobs") && k.children.length && !(k instanceof SVGElement)) flowKnobs(k);
  }
  flush();
}
