// The preset browser in the Instruments panel.
import type { App } from "../../app/app.ts";
import { factoryPresets, presetTypeOk, type Preset } from "../../model/presets.ts";
import { download, h } from "../dom.ts";
import { t } from "../i18n.ts";

export function presetBrowser(app: App, slot: number): HTMLElement {
  const ins = app.song.instruments[slot];
  const details = h("details", { class: "gen", open: presetUi.open }, h("summary", {}, t("Presets")));
  details.addEventListener("toggle", () => { presetUi.open = details.open; });
  if (!ins || !presetTypeOk(ins.type)) {
    details.append(h("p", { class: "hint" }, t("The sampler has no presets: its sample belongs to the song.")));
    return details;
  }
  const target = app.presets.target();
  const factory = factoryPresets().filter((p) => p.type === ins.type);
  const mine = app.presets.user.filter((p) => p.type === ins.type);
  const row = (p: Preset) => {
    const items: HTMLElement[] = [
      h("button", { class: "mini", title: t("Hear it on the cursor channel"), onclick: () => void app.presets.audition(p) }, "▶"),
      h("span", { class: "preset-name", title: p.name }, p.name),
      // Blur after applying, so the panel's focus guard lets the sliders rebuild.
      h("button", { class: "mini", title: t("Copy its sound into this instrument"), onclick: (e: Event) => { if (app.presets.apply(p, target)) (e.currentTarget as HTMLElement).blur(); } }, t("apply")),
    ];
    if (!p.factory) {
      items.push(
        h("button", { class: "mini", title: t("Rename"), onclick: () => { const n = prompt(t("Preset name"), p.name); if (n) app.presets.rename(p.id, n); } }, "✎"),
        h("button", { class: "mini", title: t("Delete"), onclick: () => { if (confirm(t("Delete the preset {name}?", { name: p.name }))) app.presets.remove(p.id); } }, "×"));
    }
    return h("div", { class: "row preset" }, ...items);
  };
  const nameIn = h("input", { type: "text", placeholder: t("preset name"), maxlength: 32 }) as HTMLInputElement;
  const fileIn = h("input", { type: "file", accept: ".json,application/json", style: "display:none" }) as HTMLInputElement;
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files?.[0];
    if (f) app.presets.importText(await f.text());
    fileIn.value = "";
  });
  details.append(
    h("p", { class: "hint" }, t("▶ plays a preset over the song without changing anything. Apply copies its sound into this instrument and keeps its name.")),
    h("h4", {}, t("Factory")), ...factory.map(row),
    h("h4", {}, t("Yours")), ...(mine.length ? mine.map(row) : [h("p", { class: "hint" }, t("None yet. Save this instrument below."))]),
    h("div", { class: "row buttons" }, nameIn,
      h("button", { onclick: () => { app.presets.save(slot, nameIn.value); nameIn.value = ""; } }, t("Save as preset"))),
    h("div", { class: "row buttons" },
      h("button", { onclick: () => download("dubtracker-presets.json", app.presets.exportText(), "application/json") }, t("Export")),
      h("button", { onclick: () => fileIn.click() }, t("Import")), fileIn),
  );
  return details;
}

const presetUi = { open: false };
