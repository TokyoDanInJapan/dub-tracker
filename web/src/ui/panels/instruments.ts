// The Instruments panel: the slots, and the selected slot's sound.
import { INST_TYPE, INSTRUMENT_TYPES, LIMITS, SAMPLER_LOOP_MODES } from "../../contract.gen.ts";
import type { App } from "../../app/app.ts";
import { noteName } from "../../model/music.ts";
import { MAX_INSTRUMENTS, newInstrument, pruneSampleRefs, sanitiseSampler } from "../../model/song.ts";
import { slotUses } from "../../model/instruments.ts";
import { h, paramControl, type ParamEl } from "../dom.ts";
import { instrumentGraphs } from "../editors.ts";
import { t } from "../i18n.ts";
import { shortName } from "../samplesPanel.ts";
import type { Panel } from "./common.ts";
import { presetBrowser } from "./presetBrowser.ts";

export const instPanel: Panel = {
  id: "inst", title: t("Instruments"),
  sig: (app) => `${app.currentInst}:${app.presets.applied}:${app.presets.user.map((p) => p.id + p.name).join()}:${JSON.stringify(app.song.instruments.map((i) => i && [i.name, i.type, i.type === INST_TYPE.atmos ? i.params[ATMOS.noiseModel] : 0]))}:${app.song.samples.map((r) => r.slot + r.name).join()}`,
  build(app) {
    const slot = app.currentInst - 1;
    const ins = app.song.instruments[slot];
    const m = app.instruments;
    const list = h("div", { class: m > 16 ? "inst-list long" : "inst-list" }, ...app.song.instruments.map((x, i) =>
      h("button", { class: i === slot ? "inst sel" : "inst", onclick: (e: Event) => { app.currentInst = i + 1; app.changed(); (e.currentTarget as HTMLElement).blur(); } },
        `${String(i + 1).padStart(2, "0")} ${x?.name ?? "·"}`)));
    // A long list scrolls on its own. Keep the selected slot in view after a rebuild.
    if (m > 16) requestAnimationFrame(() => {
      const sel = list.querySelector<HTMLElement>(".inst.sel");
      // The list is positioned, so a button's offsetTop is measured from the list's top.
      if (sel) list.scrollTop = Math.max(0, sel.offsetTop - list.clientHeight / 2);
    });
    // Removing a slot is destructive, so it asks first and says what moves to slot 1. It can be undone.
    const remove = () => {
      if (app.structure.blockInstrumentEdit()) return;
      const uses = slotUses(app.song, slot + 1);
      const what = t("Remove instrument slot {slot} ({name})? The slots after it move down one. Cells, ghosts and channel defaults that use this slot change to slot 1. Cells and ghosts that change: {cells}. Channel defaults that change: {channels}. Undo brings it back.",
        { slot: slot + 1, name: ins?.name ?? t("(empty)"), cells: uses.cells, channels: uses.channels.length });
      if (confirm(what)) app.structure.removeInstrumentSlot(slot + 1);
    };
    // Straight to any position, so a long list does not need one press for each slot passed.
    const moveTo = h("select", { title: t("Move this slot to another position. Notes keep their instruments."), disabled: m <= 1 },
      h("option", { value: 0 }, t("Move to…")),
      ...app.song.instruments.flatMap((x, i) => (i === slot ? [] : [h("option", { value: i + 1 }, `${String(i + 1).padStart(2, "0")} ${x?.name ?? "·"}`)])));
    moveTo.addEventListener("change", () => {
      const to = Number(moveTo.value);
      moveTo.value = "0";
      moveTo.blur();
      if (to) app.structure.moveInstrumentSlot(slot + 1, to);
    });
    const slots = h("div", { class: "row buttons" },
      h("button", { title: t("Add an empty instrument slot after the last one"), disabled: m >= MAX_INSTRUMENTS, onclick: () => app.structure.addInstrumentSlot() }, t("+ Slot")),
      h("button", { title: t("Remove this slot and close the gap"), disabled: m <= 1, onclick: remove }, t("Remove slot")),
      h("button", { title: t("Swap this slot with the one before it. Notes keep their instruments."), disabled: slot <= 0, onclick: () => app.structure.moveInstrumentSlot(slot + 1, slot) }, t("Move up")),
      h("button", { title: t("Swap this slot with the one after it. Notes keep their instruments."), disabled: slot >= m - 1, onclick: () => app.structure.moveInstrumentSlot(slot + 1, slot + 2) }, t("Move down")),
      moveTo);
    const typeSel = h("select", { class: "pselect" },
      h("option", { value: 0, selected: !ins }, t("(empty)")),
      ...INSTRUMENT_TYPES.map((ty) => h("option", { value: ty.id, selected: ins?.type === ty.id }, t(ty.key))));
    typeSel.addEventListener("change", () => {
      const ty = Number(typeSel.value);
      app.edit((s) => { s.instruments[slot] = ty ? newInstrument(ty) : null; pruneSampleRefs(s); });
      void app.syncSamples();
      typeSel.blur();
    });
    const body = h("div", { class: "panel-body" },
      h("p", { class: "hint" }, t("The selected instrument is used for new notes. Preview a note by typing it in the note column.")),
      h("p", { class: "hint" }, t("Slot {slot} of {n}. Stop playback to add, remove or move slots.", { slot: slot + 1, n: m })),
      list,
      slots,
      h("label", { class: "param" }, h("span", { class: "plabel" }, t("type")), typeSel));
    if (ins) {
      const type = INSTRUMENT_TYPES.find((x) => x.id === ins.type)!;
      const cur = () => app.song.instruments[slot];
      const nameIn = h("input", { type: "text", value: ins.name, maxlength: 12 });
      nameIn.addEventListener("change", () => { app.edit(() => { const i = cur(); if (i) i.name = nameIn.value || type.key; }); nameIn.blur(); });
      // One setter for knobs and graph handles, so both take the same path (PLAN.md §36.4).
      const setParam = (index: number, v: number) => {
        const i = cur();
        if (!i || i.type !== ins.type) return;
        i.params[index] = v;
        if (i.type === INST_TYPE.sampler) sanitiseSampler(i.params);
        // Pointing a sampler at another slot can leave the old sample unused.
        if (i.type === INST_TYPE.sampler && type.params.find((p) => p.index === index)?.key === "sample" && pruneSampleRefs(app.song)) void app.syncSamples();
        app.sync();
        refresh();
      };
      const controls = new Map<number, ParamEl>();
      // Graphs and knobs follow every change, including the ones sanitiseSampler makes.
      const refresh = () => {
        const i = cur();
        if (!i || i.type !== ins.type) return;
        for (const g of graphs) g.draw();
        for (const [index, el] of controls) el.update?.(i.params[index]);
      };
      const graphs = instrumentGraphs(app, ins, {
        params: () => { const i = cur(); return i && i.type === ins.type ? i.params : null; },
        set: setParam,
        begin: () => app.snapshot(),
      }, cur);
      const knobs = type.params.filter((p) => shownFor(ins.type, ins.params, p.index)).map((p) => {
        const el = paramControl({
          spec: p, get: () => cur()?.params[p.index] ?? p.default, begin: () => app.snapshot(),
          enumLabels: enumLabelsFor(app, ins.type, p.key), label: labelFor(ins.type, p.key),
          set: (v) => setParam(p.index, v),
        });
        controls.set(p.index, el);
        return el;
      });
      body.append(
        h("label", { class: "param" }, h("span", { class: "plabel" }, t("name")), nameIn),
        h("p", { class: "hint" }, t(type.doc)),
        presetBrowser(app, slot),
        h("div", { class: "graphs" }, ...graphs.map((g) => g.el)),
        ...knobs,
      );
    }
    return body;
  },
};

const atmosIndex = (key: string) => INSTRUMENT_TYPES.find((ty) => ty.id === INST_TYPE.atmos)!.params.find((p) => p.key === key)!.index;
const ATMOS = { rainTone: atmosIndex("rainTone"), noiseModel: atmosIndex("noiseModel") };

/** Atmos shows the controls of its own noise model only. */
function shownFor(type: number, params: number[], index: number): boolean {
  if (type !== INST_TYPE.atmos) return true;
  const shaped = params[ATMOS.noiseModel] !== 0;
  if (index === ATMOS.rainTone) return !shaped;
  return index <= ATMOS.noiseModel || shaped;
}

/** Labels that say more than the contract key: the sub's harmonics are its 3rd and 2nd. */
function labelFor(type: number, key: string): string | undefined {
  if (type !== INST_TYPE.sub) return undefined;
  return key === "harmonics" ? t("3rd harmonic") : key === "harmonic2" ? t("2nd harmonic") : undefined;
}

/** Readable labels for enums: atmos noise models, the stab's filter slope, sampler slot names and loop modes. */
function enumLabelsFor(app: App, type: number, key: string): readonly string[] | undefined {
  if (type === INST_TYPE.atmos && key === "noiseModel") return [t("legacy"), t("shaped bed")];
  if (type === INST_TYPE.stab && key === "filterSlope") return ["12 dB/oct", "6 dB/oct"];
  if (type !== INST_TYPE.sampler) return undefined;
  if (key === "loop") return SAMPLER_LOOP_MODES.map((x) => t(x));
  if (key === "rootNote") return Array.from({ length: 128 }, (_, n) => noteName(n));
  if (key !== "sample") return undefined;
  const names = new Map(app.song.samples.map((r) => [r.slot, shortName(r.name)]));
  return Array.from({ length: LIMITS.sampleSlots }, (_, i) => `${String(i).padStart(2, "0")} ${names.get(i) ?? "·"}`);
}
