// The Song panel: tempo, files, export, demos and playback preferences.
import { GLOBAL_PARAMS, LIMITS } from "../../contract.gen.ts";
import type { App } from "../../app/app.ts";
import { globalParamId, loadEngineModule } from "../../audio/engine.ts";
import type { ExportMessage, ExportRequest } from "../../audio/export.worker.ts";
import { songSampleData } from "../../app/samples.ts";
import { encodeSong } from "../../model/encode.ts";
import { cloneSong, serialiseSong } from "../../model/song.ts";
import { getSample } from "../../samples/library.ts";
import { packSet, SET_EXTENSION } from "../../samples/set.ts";
import { openDemo, openSongBytes } from "../openSong.ts";
import { download, h, paramControl } from "../dom.ts";
import { t } from "../i18n.ts";
import { demoByKey, DEMOS } from "../../model/demos.ts";
import ExportWorker from "../../audio/export.worker.ts?worker";
import { blurAfter, type Panel } from "./common.ts";

export const songPanel: Panel = {
  id: "song", title: t("Song"),
  sig: (app) => `${app.song.name}:${app.song.bpm}:${app.song.swing}:${app.song.ticksPerRow}:${app.song.seed}:${app.song.patterns.length}`,
  build(app) {
    const numIn = (label: string, key: "bpm" | "swing" | "ticksPerRow" | "seed", min: number, max: number, step = 1) =>
      h("label", { class: "param" }, h("span", { class: "plabel" }, label),
        blurAfter(h("input", { type: "number", min, max, step, value: app.song[key], onchange: (e: Event) => {
          let v = Math.max(min, Math.min(max, Number((e.target as HTMLInputElement).value) || 0));
          if (key === "ticksPerRow" || key === "seed") v = Math.round(v);
          app.edit((s) => (s[key] = v));
        } })));
    const nameIn = h("input", { type: "text", value: app.song.name });
    nameIn.addEventListener("change", () => { app.edit((s) => (s.name = nameIn.value)); nameIn.blur(); });
    const fileState = h("span", { class: "hint" });
    const fileIn = h("input", { type: "file", accept: ".json,.zip,application/json,application/zip", class: "hidden" });
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      try {
        const name = await openSongBytes(app, new Uint8Array(await f.arrayBuffer()), (text) => { fileState.textContent = text; });
        app.say(t("Loaded {name}.", { name }));
      } catch (e) {
        app.say(t("Could not load: {error}", { error: String(e) }));
      } finally {
        fileState.textContent = "";
        fileIn.value = ""; // the same file can be chosen again
      }
    });
    const saveSet = async () => {
      const s = cloneSong(app.song);
      try {
        const { bytes, missing } = await packSet(s, getSample);
        download(`${s.name || "song"}${SET_EXTENSION}`, bytes, "application/zip");
        if (missing.length) app.say(t("Saved without {n} missing sample(s): {names}. Import them in the Samples tab.", { n: missing.length, names: missing.join(", ") }));
      } catch (e) {
        app.say(t("Could not save: {error}", { error: String(e) }));
      }
    };
    const progress = h("span", { class: "hint" });
    const exportWav = async () => {
      // Capture the song now: edits made while the export runs must not mix into it.
      const s = cloneSong(app.song);
      const blob = encodeSong(s, { mergeGhosts: app.auditionGhosts });
      const module = await loadEngineModule();
      let data;
      try {
        data = await songSampleData(s);
      } catch (e) {
        progress.textContent = "";
        return app.say(t("Export stopped: could not read the sample library ({error}).", { error: String(e) }));
      }
      const { samples, missing } = data;
      if (missing.length) app.say(t("Exporting without {n} missing sample(s): {names}. Import them in the Samples tab.", { n: missing.length, names: missing.join(", ") }));
      const w = new ExportWorker();
      const req: ExportRequest = { module, blob, bpm: s.bpm, orderLength: s.order.length, loops: 1, tailSeconds: 8, sampleRate: 48000, samples };
      w.onmessage = (ev: MessageEvent<ExportMessage>) => {
        const m = ev.data;
        if (m.type === "progress") progress.textContent = t("rendering {pct}%", { pct: Math.round(m.fraction * 100) });
        else if (m.type === "done") { progress.textContent = ""; download(`${s.name || "dubtracker"}.wav`, m.wav, "audio/wav"); w.terminate(); }
        else { progress.textContent = m.message; w.terminate(); }
      };
      w.postMessage(req, [blob, ...samples.map((x) => x.sample.data.buffer)]);
    };
    return h("div", { class: "panel-body" },
      h("label", { class: "param" }, h("span", { class: "plabel" }, t("name")), nameIn),
      numIn("BPM", "bpm", LIMITS.minBpm, LIMITS.maxBpm, 0.5),
      numIn(t("swing"), "swing", 0, LIMITS.maxSwing, 0.01),
      numIn(t("ticks per row"), "ticksPerRow", LIMITS.minTicksPerRow, LIMITS.maxTicksPerRow),
      numIn(t("seed"), "seed", 0, 2 ** 31),
      h("h4", {}, t("File")),
      h("div", { class: "row buttons" },
        h("button", { onclick: () => download(`${app.song.name || "song"}.dubtracker.json`, serialiseSong(app.song), "application/json") }, t("Save JSON")),
        h("button", { onclick: saveSet, title: t("One file with the song and its samples, to move or share them together") }, t("Save with samples")),
        h("button", { onclick: () => fileIn.click(), title: t("Opens a song (JSON) or a song with its samples (ZIP)") }, t("Load song")), fileIn, fileState),
      h("div", { class: "row buttons" },
        h("button", { onclick: exportWav }, t("Export WAV")), progress),
      h("div", { class: "row buttons" },
        h("button", { onclick: () => app.newSong() }, t("New song")), demoPicker(app, fileState)),
      h("h4", {}, t("Playback")),
      h("p", { class: "hint" }, t("Preroll renders bars before a mid-song start in silence, so it begins with its delay and reverb tails. Each bar adds about a second before you hear it. Starts at the top are always instant. This setting is kept in this browser.")),
      prerollPicker(app),
      h("p", { class: "hint" }, t("Note chase: when playback starts mid-song, notes that are still held (pads, drones and long tones struck bars earlier) start again with fresh envelopes. One-shot sounds (zero sustain), samples, rims and drum skins are not restarted. This setting is saved with the song.")),
      noteChaseControl(app),
      h("p", { class: "hint" }, t("The song autosaves in this browser.")),
    );
  },
};

/** The song's note chase switch (global noteChase). */
function noteChaseControl(app: App): HTMLElement {
  const spec = GLOBAL_PARAMS.find((x) => x.key === "noteChase")!;
  return paramControl({
    spec, label: t("note chase"), paramId: globalParamId(spec.index),
    get: () => app.song.globals[spec.index],
    begin: () => app.snapshot(),
    set: (v) => { app.song.globals[spec.index] = v; app.sync(); },
  });
}

function prerollPicker(app: App): HTMLElement {
  const sel = h("select", { class: "pselect" },
    ...([[0, t("off")], [1, t("1 bar")], [2, t("2 bars")]] as const).map(([v, label]) => h("option", { value: v, selected: app.prerollBars === v }, label)));
  sel.addEventListener("change", () => { app.setPrerollBars(Number(sel.value) as 0 | 1 | 2); sel.blur(); });
  return h("label", { class: "param" }, h("span", { class: "plabel" }, t("preroll")), sel);
}

function demoPicker(app: App, state: HTMLElement): HTMLElement {
  const sel = h("select", { class: "pselect demo-picker", title: t("Load a demo song. Undo brings your song back.") },
    h("option", { value: "" }, t("load demo…")),
    ...DEMOS.map((d) => h("option", { value: d.key, title: t(d.description) }, d.name)));
  sel.addEventListener("change", async () => {
    const demo = demoByKey(sel.value);
    sel.value = ""; sel.blur();
    if (!demo) return;
    sel.disabled = true; // one at a time
    try { await openDemo(app, demo, (text) => { state.textContent = text; }); } catch (e) { app.say(t("Could not load: {error}", { error: String(e) })); } finally { state.textContent = ""; sel.disabled = false; }
  });
  return sel;
}
