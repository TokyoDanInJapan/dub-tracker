// The Samples panel: import files into the library, audition them, and use them in the song.
import { INST_TYPE, LIMITS } from "../contract.gen.ts";
import type { App } from "../app/app.ts";
import { addFile, getSample, listSamples, type SampleMeta } from "../samples/library.ts";
import { parseSampleName } from "../samples/names.ts";
import { newInstrument, removeSampleRef, samplerSlotsInUse } from "../model/song.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

let library: SampleMeta[] | null = null;
let libraryVersion = 0;
let filter = "";
let audition: AudioBufferSourceNode | null = null;
/** Bumped by every audition and by Stop, so a slow library read cannot start stale playback. */
let auditionGen = 0;
let auditionCtx: AudioContext | null = null;

const baseName = (name: string) => name.replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]+$/i, "");
/** A short instrument name: "DT_StabLoop_01_Em_110bpm" becomes "StabLoop01". */
export const shortName = (name: string) =>
  baseName(name).replace(/^[A-Z]{1,4}_/, "").replace(/_(?:[A-G][#b]?m?|\d+(?:\.\d+)?bpm)(?=_|$)/gi, "").replace(/_/g, "").slice(0, 12) || "sample";

export async function refreshLibrary(app: App) {
  library = await listSamples().catch(() => []);
  libraryVersion++;
  app.changed();
}

/** A whole number of bars at the file's tempo, if the length fits one closely. */
export function syncFor(meta: Pick<SampleMeta, "name" | "frames" | "rate">): number {
  const bpm = parseSampleName(meta.name).bpm;
  if (!bpm) return 0;
  const beats = (meta.frames / meta.rate) * (bpm / 60);
  const whole = Math.round(beats);
  const ok = [1, 2, 4, 8, 16, 32, 64].includes(whole) && Math.abs(beats - whole) < 0.05;
  return ok ? whole : 0;
}

/** Add a library sample to the song: a free sample slot and a sampler instrument set up for it. */
function useSample(app: App, meta: SampleMeta) {
  const song = app.song;
  // Avoid slots that a song reference or any sampler instrument still points at.
  const usedSlots = new Set([...song.samples.map((r) => r.slot), ...samplerSlotsInUse(song)]);
  let slot = song.samples.find((r) => r.hash === meta.hash)?.slot ?? -1;
  if (slot < 0) {
    slot = Array.from({ length: LIMITS.sampleSlots }, (_, i) => i).find((i) => !usedSlots.has(i)) ?? -1;
    if (slot < 0) return app.say(t("All {n} sample slots are in use.", { n: LIMITS.sampleSlots }));
  }
  const inst = song.instruments.findIndex((x) => x === null);
  if (inst < 0) return app.say(t("No free instrument slot. Add or clear one in the Instruments tab."));
  const hints = parseSampleName(meta.name);
  const sync = syncFor(meta);
  app.edit((s) => {
    if (!s.samples.some((r) => r.slot === slot)) s.samples.push({ slot, name: meta.name, hash: meta.hash });
    s.samples.sort((a, b) => a.slot - b.slot);
    s.instruments[inst] = newInstrument(INST_TYPE.sampler, shortName(meta.name), {
      sample: slot, rootNote: hints.rootNote ?? 60, syncBeats: sync, loop: sync ? 1 : 0,
    });
  });
  app.currentInst = inst + 1;
  void app.syncSamples();
  app.say(t("{name} is in sample slot {slot}, instrument {inst}.", { name: baseName(meta.name), slot, inst: inst + 1 }) +
    (sync ? t(" It loops, synced to {beats} beats.", { beats: sync }) : "") + t(" Type a note to play it."));
}

async function play(app: App, hash: string) {
  stopAudition();
  const gen = auditionGen;
  let rec;
  try {
    rec = await getSample(hash);
  } catch (e) {
    return app.say(t("Could not read the sample library: {error}", { error: String(e) }));
  }
  if (!rec || gen !== auditionGen) return;
  // Use the engine's context when it exists, otherwise one shared context for auditions.
  const ctx = app.engine?.ctx ?? (auditionCtx ??= new AudioContext());
  if (ctx.state !== "running") await ctx.resume();
  if (gen !== auditionGen) return;
  const buf = ctx.createBuffer(rec.channels, rec.frames, rec.rate);
  for (let c = 0; c < rec.channels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < rec.frames; i++) ch[i] = rec.data[i * rec.channels + c];
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  audition = src;
}

function stopAudition() {
  auditionGen++;
  audition?.stop();
  audition = null;
}

async function importFiles(app: App, files: FileList | null, progress: HTMLElement) {
  const list = Array.from(files ?? []).filter((f) => /\.(wav|wave|aif|aiff|flac|mp3|ogg)$/i.test(f.name));
  let done = 0;
  const job = list.length ? app.loading.begin(t("Importing samples")) : null;
  const failures: string[] = [];
  for (const f of list) {
    job?.update(t("Importing {n} of {total}: {name}", { n: done + 1, total: list.length, name: f.name }), done / list.length);
    try { await addFile(f); } catch (e) { failures.push(`${f.name}: ${e instanceof Error ? e.message : e}`); }
    done++;
  }
  job?.end();
  progress.textContent = list.length
    ? t("Imported {n} of {total} files.", { n: done - failures.length, total: list.length }) + (failures.length
      ? t(" Failed: {list}.", { list: failures.slice(0, 3).join("; ") + (failures.length > 3 ? t(" and more") : "") }) : "")
    : t("No audio files found.");
  await refreshLibrary(app);
  // Samples the song was missing may have just arrived.
  void app.syncSamples();
}

/** What the slot states read as on screen. The state itself is also the row's CSS class. */
const STATE_LABEL: Record<string, string> = { loading: t("loading"), ready: t("ready"), missing: t("missing"), error: t("error") };

const mb = (floats: number) => `${((floats * 4) / 2 ** 20).toFixed(1)} MB`;

export const samplesPanel = {
  id: "samples", title: t("Samples"),
  sig: (app: App) =>
    `${libraryVersion}|${app.song.samples.map((r) => `${r.slot}:${r.hash}`).join()}|${[...app.samples.state].join()}|${app.epoch}`,
  build(app: App): HTMLElement {
    if (library === null) void refreshLibrary(app);
    const progress = h("p", { class: "hint" });
    const fileIn = h("input", { type: "file", multiple: true, accept: "audio/*,.wav", class: "hidden" });
    const dirIn = h("input", { type: "file", multiple: true, class: "hidden" });
    dirIn.setAttribute("webkitdirectory", "");
    fileIn.addEventListener("change", () => void importFiles(app, fileIn.files, progress));
    dirIn.addEventListener("change", () => void importFiles(app, dirIn.files, progress));

    const st = app.status;
    const pool = st ? t("Pool: {used} of {total} used.", { used: mb(st.samplePoolUsed), total: mb(st.samplePoolCapacity) }) : "";

    // Samples in the song
    const refs = app.song.samples;
    const songRows = refs.length
      ? refs.map((r) => {
        const state = app.samples.state.get(r.slot) ?? "loading";
        return h("div", { class: "row sample-row" },
          h("span", { class: "slot" }, String(r.slot).padStart(2, "0")),
          h("span", { class: "sname", title: r.name }, baseName(r.name)),
          h("span", { class: `sstate ${state}`, title: app.samples.errors.get(r.slot) ?? "" }, STATE_LABEL[state] ?? state),
          h("button", { class: "mini", title: t("Audition"), onclick: () => void play(app, r.hash) }, "▶"),
          h("button", {
            class: "mini", title: t("Remove from the song, with the instruments that play it"),
            onclick: () => {
              let gone: string[] = [];
              app.edit((s) => { gone = removeSampleRef(s, r.slot); });
              void app.syncSamples();
              app.say((gone.length ? t("Removed {name} and instrument(s) {list}.", { name: baseName(r.name), list: gone.join(", ") })
                : t("Removed {name}.", { name: baseName(r.name) })) + t(" Undo brings them back."));
            },
          }, "×"));
      })
      : [h("p", { class: "hint" }, t("No samples in this song yet."))];
    const missing = refs.filter((r) => app.samples.state.get(r.slot) === "missing");

    // Library
    const listEl = h("div", { class: "sample-list" });
    const renderList = () => {
      const all = library ?? [];
      const terms = filter.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = all.filter((m) => terms.every((w) => m.name.toLowerCase().includes(w)));
      const shown = hits.slice(0, 150);
      const rows: Node[] = shown.map((m) => {
          const hint = parseSampleName(m.name);
          const sync = syncFor(m);
          const info = [`${(m.frames / m.rate).toFixed(1)} s`, hint.key, sync ? t("{n} beats", { n: sync }) : ""].filter(Boolean).join(" · ");
          return h("div", { class: "row sample-row" },
            h("span", { class: "sname", title: m.name }, baseName(m.name)),
            h("span", { class: "sinfo" }, info),
            h("button", { class: "mini", title: t("Audition"), onclick: () => void play(app, m.hash) }, "▶"),
            h("button", { class: "mini", title: t("Add to the song with a sampler instrument"), onclick: () => useSample(app, m) }, t("Use")));
      });
      if (hits.length > shown.length) rows.push(h("p", { class: "hint" }, t("{n} more. Narrow the filter.", { n: hits.length - shown.length })));
      if (library && !library.length) rows.push(h("p", { class: "hint" }, t("The library is empty. Import files or a folder.")));
      listEl.replaceChildren(...rows);
    };
    const filterIn = h("input", { type: "text", placeholder: t("filter, for example stab em"), value: filter });
    filterIn.addEventListener("input", () => { filter = filterIn.value; renderList(); });
    renderList();

    return h("div", { class: "panel-body" },
      h("p", { class: "hint" }, t("Samples stay in this browser. Songs store only references, so a song file is small, and the audio never leaves your machine.")),
      h("div", { class: "row buttons" },
        h("button", { onclick: () => fileIn.click() }, t("Import files")),
        h("button", { onclick: () => dirIn.click() }, t("Import folder")),
        h("button", { onclick: stopAudition }, t("Stop")),
        fileIn, dirIn),
      progress,
      h("h4", {}, t("In this song")),
      pool ? h("p", { class: "hint" }, pool) : null,
      missing.length ? h("p", { class: "hint warn" }, t("{n} sample(s) are not in this browser's library. Import them to hear them.", { n: missing.length })) : null,
      ...songRows,
      h("h4", {}, t("Library ({count})", { count: library?.length ?? "…" })),
      h("label", { class: "param" }, h("span", { class: "plabel" }, t("filter")), filterIn),
      listEl,
    );
  },
};
