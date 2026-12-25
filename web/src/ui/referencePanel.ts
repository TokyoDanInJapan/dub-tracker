// The Reference tab (PLAN.md §20.18): load a reference track, play it against the mix at matched
// loudness, and compare the numbers. The state lives in the app's Monitor. Readings and the
// playhead update in place, so a focused control is never rebuilt away.
import type { App } from "../app/app.ts";
import { MANUAL_RANGE_DB } from "../app/match.ts";
import type { MonitorState } from "../app/monitor.ts";
import { BANDS, SIDE_MID_BANDS } from "../audio/analysis.ts";
import type { MeterSummary } from "../audio/meterCore.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

const COLUMNS = 1000;
const peaksCache = new WeakMap<AudioBuffer, Float32Array>();

/** Per column of the overview, the peak of |L| and |R|, read with a stride to stay quick. */
function peaks(buffer: AudioBuffer): Float32Array {
  let p = peaksCache.get(buffer);
  if (p) return p;
  p = new Float32Array(COLUMNS);
  const per = buffer.length / COLUMNS, stride = Math.max(1, Math.floor(per / 512));
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let col = 0; col < COLUMNS; col++) {
      let m = p[col];
      for (let i = Math.floor(col * per), end = Math.floor((col + 1) * per); i < end; i += stride) {
        const v = Math.abs(d[i]);
        if (v > m) m = v;
      }
      p[col] = m;
    }
  }
  peaksCache.set(buffer, p);
  return p;
}

const time = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
const lufs = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toFixed(1));
const db = (v: number | null | undefined, sign = false) =>
  v === null || v === undefined ? "—" : `${sign && v > 0 ? "+" : ""}${v.toFixed(1)}`;
const sideMid = (v: number | "mono" | null | undefined) => (v === "mono" ? t("mono") : db(v as number | null | undefined));
const bandName = ([lo, hi]: readonly [number, number]) => `${lo < 1000 ? lo : `${lo / 1000}k`}–${hi < 1000 ? hi : `${hi / 1000}k`}`;

function css(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function overview(app: App): HTMLCanvasElement {
  const m = app.monitor;
  const cv = h("canvas", { class: "ref-overview", height: 64 });
  const draw = () => {
    const ref = m.ref;
    const w = Math.max(200, cv.clientWidth || 600), hgt = 64, dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hgt * dpr); }
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = css("--bg2");
    g.fillRect(0, 0, w, hgt);
    if (!ref) return;
    const dur = ref.buffer.duration, x = (s: number) => (s / dur) * w;
    if (m.loop) {
      g.fillStyle = css("--sel") || "rgba(95,212,196,0.16)";
      g.fillRect(x(m.loop[0]), 0, x(m.loop[1]) - x(m.loop[0]), hgt);
    }
    const p = peaks(ref.buffer);
    g.fillStyle = css("--muted");
    for (let px = 0; px < w; px++) {
      const v = p[Math.min(COLUMNS - 1, Math.floor((px / w) * COLUMNS))];
      const bar = Math.max(1, v * (hgt - 4));
      g.fillRect(px, (hgt - bar) / 2, 1, bar);
    }
    g.fillStyle = css("--accent2");
    g.fillRect(x(m.cue), 0, 1, hgt);
    if (m.refPlaying) {
      g.fillStyle = css("--accent");
      g.fillRect(x(m.position()), 0, 2, hgt);
    }
  };
  // Click: set the cue. Drag: set a loop between the two points (at least 1 s).
  let down: number | null = null;
  const at = (ev: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    return (Math.max(0, Math.min(r.width, ev.clientX - r.left)) / r.width) * m.duration;
  };
  cv.addEventListener("pointerdown", (ev) => { if (!m.ref) return; down = at(ev); cv.setPointerCapture(ev.pointerId); });
  cv.addEventListener("pointerup", (ev) => {
    if (down === null) return;
    const a = down, b = at(ev);
    down = null;
    if (Math.abs(b - a) < 0.25) m.seek(a);
    else m.setLoop([a, b]);
  });
  (cv as HTMLCanvasElement & { draw: () => void }).draw = draw;
  requestAnimationFrame(draw);
  return cv;
}

export const referencePanel = {
  id: "ref", title: t("Reference"),
  // Everything else updates in place, so a focused control is never rebuilt or left stale.
  sig: (app: App) => (app.engine ? "ready" : "no audio"),
  build(app: App): HTMLElement {
    const m = app.monitor, mt = m.matcher;
    const fileIn = h("input", { type: "file", accept: "audio/*", class: "hidden" });
    fileIn.addEventListener("change", () => {
      const f = fileIn.files?.[0];
      if (f) void m.load(f);
      fileIn.value = "";
    });
    const states: [MonitorState, HTMLButtonElement][] = ([["mix", t("Mix"), t("Hear the mix only")], ["ref", t("Reference"), t("Hear the reference only")], ["both", t("Both"), t("Hear both at half level each")]] as const)
      .map(([s, label, title]) => [s, h("button", { class: "mini", title, onclick: () => m.setState(s) }, label)]);

    const loadBtn = h("button", { onclick: () => fileIn.click() });
    const playBtn = h("button", { onclick: () => (m.refPlaying ? m.stop() : m.play()) });
    const clearLoop = h("button", { onclick: () => m.setLoop(null) }, t("Clear loop"));
    const matchBtn = h("button", { onclick: () => m.match(), title: t("Measure the mix over 10 s of playback, then hold the reference at that loudness") });
    const fileName = h("p", { class: "hint" });
    const note = h("p", { class: "hint" });
    const cv = overview(app);
    const pos = h("span", { class: "hint" });
    const refLevel = h("span", { class: "hint" });
    const clip = h("p", { class: "hint warn" });
    const readings = h("tbody");
    const bands = h("tbody");
    const widths = h("tbody");

    const trimOut = h("output", { class: "pvalue" });
    const trim = h("input", { type: "range", min: -MANUAL_RANGE_DB, max: MANUAL_RANGE_DB, step: 0.5 });
    trim.addEventListener("input", () => m.setManual(Number(trim.value)));
    trim.addEventListener("change", () => trim.blur());
    trim.addEventListener("dblclick", () => m.setManual(0));

    const row = (label: string, a: string, b: string, d = "") => h("tr", {}, h("th", {}, label), h("td", {}, a), h("td", {}, b), h("td", {}, d));
    const delta = (a: number | null | undefined, b: number | null | undefined) =>
      a === null || a === undefined || b === null || b === undefined ? "" : db(a - b, true);
    const ready = !!app.engine;

    const update = () => {
      // Controls.
      loadBtn.textContent = m.ref ? t("Load another") : t("Load reference");
      loadBtn.disabled = !ready;
      playBtn.textContent = m.refPlaying ? t("Stop ref") : t("Play ref");
      playBtn.disabled = !m.ref;
      clearLoop.disabled = !m.loop;
      for (const [s, b] of states) b.classList.toggle("on-accent", m.state === s);
      const rl = m.refLoudness();
      matchBtn.textContent = mt.capturing !== null ? t("Matching…") : mt.matchDb === null ? t("Match") : t("Re-match");
      matchBtn.disabled = !m.ref || !rl.ready || mt.capturing !== null;
      if (trim.value !== String(mt.manualDb)) trim.value = String(mt.manualDb);
      trimOut.textContent = `${db(mt.manualDb, true)} dB`;
      fileName.textContent = m.loading ? t("Decoding {name}…", { name: m.loading }) : m.ref ? m.ref.name + (rl.ready ? "" : t(" (measuring its loudness…)")) : "";
      note.textContent = m.note;
      // Readings.
      (cv as HTMLCanvasElement & { draw: () => void }).draw();
      pos.textContent = m.ref
        ? `${time(m.position())} / ${time(m.duration)}${m.loop ? t(" · loop {from}–{to}", { from: time(m.loop[0]), to: time(m.loop[1]) }) : ""}`
        : "";
      refLevel.textContent = m.ref
        ? t("Reference {lufs} LUFS ({scope}). Plays at {db} dB", {
          lufs: rl.ready ? lufs(rl.lufs) : "…", scope: rl.scope === "loop" ? t("loop") : t("whole file"), db: db(mt.applied, true),
        }) + (mt.matchDb === null ? t(" (not matched yet).")
          : t(" (match {match}, trim {trim}).", { match: db(mt.matchDb, true), trim: db(mt.manualDb, true) }))
        : "";
      clip.textContent = m.clipped ? t("The monitor passed 0 dBFS. Try Both less often, or lower the trim.") : "";
      const a: MeterSummary | null = m.mix, b: MeterSummary | null = m.refReading;
      readings.replaceChildren(
        row(t("momentary"), lufs(a?.momentary), lufs(b?.momentary), delta(a?.momentary, b?.momentary)),
        row(t("short-term"), lufs(a?.shortTerm), lufs(b?.shortTerm), delta(a?.shortTerm, b?.shortTerm)),
        row(t("integrated"), lufs(a?.integrated), lufs(b?.integrated), delta(a?.integrated, b?.integrated)),
        row("RMS dBFS", db(a?.analysis?.rms), db(b?.analysis?.rms), delta(a?.analysis?.rms, b?.analysis?.rms)),
        row(t("crest dB"), db(a?.analysis?.crest), db(b?.analysis?.crest), delta(a?.analysis?.crest, b?.analysis?.crest)),
      );
      bands.replaceChildren(...BANDS.map((band, i) => {
        const x = a?.analysis?.bands[i], y = b?.analysis?.bands[i];
        return row(bandName(band), db(x), db(y), delta(x, y));
      }));
      widths.replaceChildren(...SIDE_MID_BANDS.map((band, i) => {
        const x = a?.analysis?.sideMid[i], y = b?.analysis?.sideMid[i];
        return row(band[0] === 0 ? `< ${band[1]}` : bandName(band), sideMid(x), sideMid(y),
          typeof x === "number" && typeof y === "number" ? db(x - y, true) : "");
      }));
    };
    m.onReadings = () => { if (cv.isConnected) update(); };
    update();

    const head = (title: string) => h("thead", {}, h("tr", {}, h("th", {}, title), h("th", {}, t("mix")), h("th", {}, t("ref")), h("th", {}, "Δ")));
    return h("div", { class: "panel-body" },
      h("p", { class: "hint" }, t("Compare the mix with a reference track at matched loudness. The file stays in this tab for this session only. Previews are heard in every state.")),
      ready ? null : h("p", { class: "hint warn" }, t("Start audio first: press Play once.")),
      h("div", { class: "row buttons" }, loadBtn, playBtn, clearLoop, fileIn),
      fileName,
      cv,
      h("div", { class: "row" }, pos),
      h("p", { class: "hint" }, t("Click the overview to set the cue. Drag across it to loop a region.")),
      h("h4", {}, t("Monitor")),
      h("div", { class: "row" }, ...states.map(([, b]) => b)),
      clip,
      h("h4", {}, t("Level")),
      h("div", { class: "row" }, matchBtn),
      h("label", { class: "param" }, h("span", { class: "plabel" }, t("trim")), trim, trimOut),
      refLevel,
      note,
      h("h4", {}, t("Loudness (LUFS)")),
      h("table", { class: "keys ref-table" }, head(""), readings),
      h("h4", {}, t("Bands (dB of total, 3 s)")),
      h("table", { class: "keys ref-table" }, head("Hz"), bands),
      h("h4", {}, t("Side against mid (dB)")),
      h("table", { class: "keys ref-table" }, head("Hz"), widths),
    );
  },
};
