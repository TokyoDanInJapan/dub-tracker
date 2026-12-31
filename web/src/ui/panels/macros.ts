// The macro section of the Perform panel.
import { DELAY_DIVISIONS, type ParamSpec } from "../../contract.gen.ts";
import type { App } from "../../app/app.ts";
import { formatValue } from "../../model/music.ts";
import { h, paramControl } from "../dom.ts";
import { t } from "../i18n.ts";
import { paramLabel } from "../../app/live.ts";
import { automatableIds, paramForId } from "../../model/params.ts";
import { MACRO_ID_BASE, MACRO_NAME_MAX, MACRO_TARGETS } from "../../model/macros.ts";

const MACRO_POSITION: ParamSpec = {
  index: -1, key: "position", min: 0, max: 1, default: 0, curve: "lin", smoothMs: 0, since: 1, legacy: 0, automation: "none",
};

/** A param value as the UI shows it: an enum's label where it has one. */
function valueText(app: App, id: number, v: number): string {
  const spec = paramForId(id, app.song)!.spec;
  if (spec.enum === "delayDivisions") { const d = DELAY_DIVISIONS[Math.round(v)]; return d ? t(d.label) : String(v); }
  return formatValue(spec, v);
}

function targetSelect(app: App, exclude: Set<number>, prompt: string, pick: (id: number) => void): HTMLElement {
  const sel = h("select", { class: "pselect" }, h("option", { value: "" }, prompt),
    ...automatableIds(app.song).filter((id) => !exclude.has(id)).map((id) => h("option", { value: id }, paramLabel(app, id))));
  sel.addEventListener("change", () => { if (sel.value) pick(Number(sel.value)); sel.blur(); });
  return sel;
}

export function macroSection(app: App): HTMLElement[] {
  const follow: ((m: number) => void)[] = [];
  app.macros.onPosition = (slot, m) => follow[slot]?.(m);
  const out: HTMLElement[] = [];
  app.song.macros.forEach((macro, slot) => {
    if (!macro) return;
    const slider = paramControl({
      spec: MACRO_POSITION, label: "A → B", paramId: MACRO_ID_BASE + slot,
      get: () => app.macros.pos[slot],
      set: (v) => app.macros.move(slot, v),
    });
    follow[slot] = (m) => slider.update?.(m);
    // As with the live sliders: unless latch is on, the macro hands its params back when you let go.
    const release = () => { if (!app.latch) app.macros.release(slot); };
    slider.addEventListener("pointerdown", () => {
      const done = new AbortController();
      const lift = () => { done.abort(); release(); };
      window.addEventListener("pointerup", lift, { signal: done.signal });
      window.addEventListener("pointercancel", lift, { signal: done.signal });
    });
    slider.addEventListener("focusout", (e) => { if (!slider.contains(e.relatedTarget as Node | null)) release(); });
    slider.addEventListener("dblclick", release);
    const name = h("input", { type: "text", class: "pname", value: macro.name, maxlength: MACRO_NAME_MAX, title: t("Macro name") }) as HTMLInputElement;
    name.addEventListener("change", () => { app.macros.rename(slot, name.value); name.blur(); });
    const targets = macro.targets.map((tg) => h("div", { class: "row" },
      h("span", { class: "hint" }, `${paramLabel(app, tg.id)}: ${valueText(app, tg.id, tg.a)} → ${valueText(app, tg.id, tg.b)}`),
      h("button", { class: "mini", title: t("Remove target"), onclick: () => app.macros.removeTarget(slot, tg.id) }, "×")));
    out.push(h("details", { class: "gen", open: true },
      h("summary", {}, `${slot + 1} ${macro.name}`),
      h("div", { class: "row" }, name, h("button", { class: "mini", title: t("Delete macro"), onclick: () => app.macros.remove(slot) }, "×")),
      slider,
      h("div", { class: "row buttons" },
        h("button", { onclick: () => app.macros.capture(slot, "a") }, t("Capture A")),
        h("button", { onclick: () => app.macros.capture(slot, "b") }, t("Capture B"))),
      ...targets,
      macro.targets.length < MACRO_TARGETS
        ? targetSelect(app, new Set(macro.targets.map((tg) => tg.id)), t("add a target…"), (id) => app.macros.addTarget(slot, id))
        : h("p", { class: "hint" }, t("{n} targets, the most a macro can have.", { n: MACRO_TARGETS }))));
  });
  if (app.song.macros.some((m) => !m)) out.push(targetSelect(app, new Set(), t("new macro with target…"), (id) => app.macros.create(id)));
  return out;
}
