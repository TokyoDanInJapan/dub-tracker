import "./style.css";
import { App } from "./app/app.ts";
import { describeFlags, triggered } from "./audio/engine.ts";
import { BLOB, CH, LIMITS } from "./contract.gen.ts";
import { Midi } from "./app/live.ts";
import { Grid } from "./ui/grid.ts";
import { openLinkedDemo } from "./ui/openSong.ts";
import { h } from "./ui/dom.ts";
import { LANG_KEY, LANGS, lang, t } from "./ui/i18n.ts";
import { installKeys } from "./ui/keys.ts";
import { installPanels } from "./ui/panels.ts";
import { Phone } from "./ui/phone.ts";
import { MixerView } from "./ui/mixerView.ts";
import { SongView } from "./ui/songView.ts";
import { TopMeters } from "./ui/meters.ts";
import { LoadingView } from "./ui/loadingView.ts";
import { Checklist } from "./ui/onboarding.ts";
import { channelColour, patternColour } from "./ui/colours.ts";

const app = new App();
(window as any).app = app; // handy in the console and for smoke tests

// ------------------------------------------------------------------ theme
// The theme is set before the grid reads its colours. Tovera is the default, and index.html sets it
// too so that the page does not flash in another theme. Each viewer's choice is kept in localStorage.
const THEME_KEY = "dubtracker.theme";
const THEMES = [["tovera", "Tovera"], ["dub", "Dub"]] as const;
const savedTheme = (() => { try { return localStorage.getItem(THEME_KEY); } catch { return null; } })();
const applyTheme = (key: string) => { document.documentElement.dataset.theme = key; };
applyTheme(THEMES.some(([k]) => k === savedTheme) ? savedTheme! : "tovera");

// ------------------------------------------------------------------ layout
const playBtn = h("button", { class: "primary", title: "Space" }, t("▶ Play"));
const loopBtn = h("button", { class: "top-main", title: t("Repeat the current pattern") }, t("Loop pattern"));
const followBtn = h("button", { title: t("Cursor follows the playhead") }, t("Follow"));
const auditionBtn = h("button", { title: t("Play ghost cells instead of the cells they replace") }, t("Audition ghosts"));
const performBtn = h("button", { class: "top-main", title: t("` toggles. Hold 1-8 for delay throws.") }, t("Perform"));
const recBtn = h("button", { title: t("While playing, record throws (perform mode) and live moves (automation)") }, t("● Rec"));
const restartBtn = h("button", { title: t("Recreate the audio engine") }, t("Restart audio"));
// Where live moves record: this pattern's lanes, or song lanes across the arrangement.
const recTo = h("select", { class: "pselect rec-to", title: t("Rec to: where live moves are recorded") },
  h("option", { value: "pattern" }, t("to pattern")), h("option", { value: "song" }, t("to song"))) as HTMLSelectElement;
recTo.addEventListener("change", () => { app.setRecordTo(recTo.value === "song" ? "song" : "pattern"); recTo.blur(); });
const liveOut = h("button", { class: "mini", title: t("Live overrides held. Click to release all.") }, "");
liveOut.addEventListener("click", () => { app.liveReleaseAll(); liveOut.blur(); });
// Grid zoom: Ctrl+wheel or a pinch on the grid does the same. "fit" sizes it to the width.
const zoomOut = h("button", { class: "mini", title: t("Zoom the pattern grid out (Ctrl+wheel)"), onclick: (e: Event) => { grid.setZoom(grid.fontSize - 1); (e.currentTarget as HTMLElement).blur(); } }, "−");
const zoomIn = h("button", { class: "mini", title: t("Zoom the pattern grid in (Ctrl+wheel)"), onclick: (e: Event) => { grid.setZoom(grid.fontSize + 1); (e.currentTarget as HTMLElement).blur(); } }, "+");
const zoomFit = h("button", { class: "mini", title: t("Fit the grid to the width"), onclick: (e: Event) => { grid.setZoom(null); (e.currentTarget as HTMLElement).blur(); } }, t("fit"));
// Settings: a menu that opens above the Settings button in the footer. Each setting is kept in this browser.
const themeSel = h("select", { class: "pselect" },
  ...THEMES.map(([k, name]) => h("option", { value: k }, name))) as HTMLSelectElement;
themeSel.value = document.documentElement.dataset.theme ?? "tovera";
themeSel.addEventListener("change", () => {
  applyTheme(themeSel.value);
  try { localStorage.setItem(THEME_KEY, themeSel.value); } catch { /* storage blocked */ }
  grid.reloadTheme();
  app.changed();
});
// The grid layout: vertical (the default) or horizontal. It changes in place, with no reload.
const LAYOUT_KEY = "dubtracker.layout";
try { app.horizontal = localStorage.getItem(LAYOUT_KEY) === "horizontal"; } catch { /* storage blocked */ }
const layoutSel = h("select", { class: "pselect" },
  h("option", { value: "vertical" }, t("Vertical")), h("option", { value: "horizontal" }, t("Horizontal"))) as HTMLSelectElement;
layoutSel.value = app.horizontal ? "horizontal" : "vertical";
layoutSel.addEventListener("change", () => {
  app.horizontal = layoutSel.value === "horizontal";
  try { localStorage.setItem(LAYOUT_KEY, layoutSel.value); } catch { /* storage blocked */ }
  app.changed();
});
// The cursor row: the grid stops at the pattern's ends, or keeps the cursor centred.
const CURSOR_KEY = "dubtracker.cursorRow";
try { app.centreCursor = localStorage.getItem(CURSOR_KEY) === "centre"; } catch { /* storage blocked */ }
const cursorSel = h("select", { class: "pselect" },
  h("option", { value: "edges" }, t("Stops at the ends")), h("option", { value: "centre" }, t("Always centred"))) as HTMLSelectElement;
cursorSel.value = app.centreCursor ? "centre" : "edges";
cursorSel.addEventListener("change", () => {
  app.centreCursor = cursorSel.value === "centre";
  try { localStorage.setItem(CURSOR_KEY, cursorSel.value); } catch { /* storage blocked */ }
  app.changed();
});
// Changing the language saves the song and reloads the page, which rebuilds every label.
document.documentElement.lang = lang;
const langSel = h("select", { class: "pselect" },
  ...LANGS.map(([k, name]) => h("option", { value: k }, name))) as HTMLSelectElement;
langSel.value = lang;
langSel.addEventListener("change", () => {
  app.autosave();
  try { localStorage.setItem(LANG_KEY, langSel.value); } catch { /* storage blocked */ }
  location.reload();
});
const settingsMenu = h("div", { class: "settings-menu hidden", role: "dialog", "aria-label": t("Settings") },
  h("h4", {}, t("Settings")),
  h("label", { class: "param" }, h("span", { class: "plabel" }, t("Theme")), themeSel),
  h("label", { class: "param" }, h("span", { class: "plabel" }, t("Layout")), layoutSel),
  h("label", { class: "param" }, h("span", { class: "plabel" }, t("Cursor row")), cursorSel),
  h("label", { class: "param" }, h("span", { class: "plabel" }, t("Language")), langSel));
const settingsBtn = h("button", { title: t("Settings"), "aria-haspopup": "dialog", "aria-expanded": "false" }, t("Settings"));
const showSettings = (open: boolean) => {
  settingsMenu.classList.toggle("hidden", !open);
  settingsBtn.classList.toggle("on", open);
  settingsBtn.setAttribute("aria-expanded", String(open));
  if (!open) settingsBtn.blur();
};
settingsBtn.addEventListener("click", () => showSettings(settingsMenu.classList.contains("hidden")));
// A click outside the menu, or Escape, closes it.
document.addEventListener("pointerdown", (e) => {
  if (!settingsMenu.classList.contains("hidden") && !settingsWrap.contains(e.target as Node)) showSettings(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !settingsMenu.classList.contains("hidden")) { showSettings(false); e.stopPropagation(); }
}, true);
const settingsWrap = h("span", { class: "settings" }, settingsBtn, settingsMenu);
const bpmOut = h("span", { class: "readout" });
const posOut = h("span", { class: "readout" });
const meters = new TopMeters(app);

const top = h("header", { class: "top" },
  h("span", { class: "logo" }, "DUBTRACKER"),
  playBtn, loopBtn, followBtn, auditionBtn, performBtn, recBtn, recTo,
  h("span", { class: "spacer" }),
  h("span", { class: "zoom", title: t("Grid zoom") }, zoomOut, zoomIn, zoomFit),
  bpmOut, posOut,
  meters.el,
  liveOut, restartBtn);

const orderList = h("div", { class: "orders" });
const rowsInput = h("input", { type: "number", class: "pattern-rows", min: BLOB.patternLengthMin, max: LIMITS.rows, step: 2 }) as HTMLInputElement;
rowsInput.addEventListener("change", () => { app.structure.setRows(rowsInput.valueAsNumber); rowsInput.value = String(app.rows); rowsInput.blur(); });
const orderPane = h("aside", { class: "left" },
  h("h3", {}, t("Order")),
  orderList,
  h("div", { class: "row buttons" },
    h("button", { title: t("Insert a new empty pattern after this entry"), onclick: () => app.structure.newPatternAfter(false) }, t("+ New")),
    h("button", { title: t("Duplicate this pattern after this entry"), onclick: () => app.structure.newPatternAfter(true) }, t("+ Dup"))),
  h("div", { class: "row buttons" },
    h("button", { title: t("Repeat this pattern in the order list, with its song lane points"), onclick: () => app.structure.orderRepeat() }, t("Repeat")),
    h("button", { title: t("Remove this order entry and its song lane points"), onclick: () => app.structure.orderRemove() }, t("Remove"))),
  h("div", { class: "row buttons" },
    h("button", { title: t("Previous pattern in this entry"), onclick: () => app.edit((s) => { s.order[app.orderIndex] = (s.order[app.orderIndex] + s.patterns.length - 1) % s.patterns.length; app.selectOrder(app.orderIndex); }) }, t("Pat −")),
    h("button", { title: t("Next pattern in this entry"), onclick: () => app.edit((s) => { s.order[app.orderIndex] = (s.order[app.orderIndex] + 1) % s.patterns.length; app.selectOrder(app.orderIndex); }) }, t("Pat +"))),
  h("label", { class: "param", title: t("How many steps this pattern plays before the next entry starts: an even number up to 64. The steps past the end keep their notes, for when you make it longer again.") },
    h("span", { class: "plabel" }, t("Pattern length")), rowsInput),
  h("p", { class: "hint" }, t("Click an entry to edit its pattern.")));

const headers = h("div", { class: "ch-headers" });
const canvas = h("canvas", { class: "grid" });
const gridWrap = h("div", { class: "grid-wrap" }, canvas);
const patternView = h("div", { class: "pattern-view" }, headers, gridWrap);
const mixerView = new MixerView(app);
const songView = new SongView(app);
// The centre shows the pattern grid, the mixer console or the song.
type View = typeof app.view;
const VIEW_KEY = "dubtracker.view";
app.view = (() => { try { const v = localStorage.getItem(VIEW_KEY); return v === "mixer" || v === "song" ? v : "pattern"; } catch { return "pattern"; } })();
const viewButtons = ([["pattern", t("Pattern")], ["mixer", t("Mixer")], ["song", t("Song")]] as const).map(([v, label]) => {
  const b = h("button", { title: t("Show the {view} view", { view: label }) }, label);
  b.addEventListener("click", () => { setView(v); b.blur(); });
  return [v, b] as const;
});
function setView(v: View) {
  app.view = v;
  try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage blocked */ }
  app.changed();
}
const viewInfo = h("span", { class: "view-info" });
const viewBar = h("div", { class: "view-bar" }, h("span", { class: "seg" }, ...viewButtons.map(([, b]) => b)), viewInfo);
const centre = h("main", { class: "centre" }, viewBar, patternView, mixerView.el, songView.el);
const rail = h("nav", { class: "rail", "aria-label": t("Panels") });
const tabs = h("nav", { class: "tabs seg" });
const crumbs = h("div", { class: "crumbs" });
const panelHost = h("div", { class: "panel" });
const panelHead = h("div", { class: "panel-head" }, tabs, crumbs);
const right = h("aside", { class: "right" }, panelHead, panelHost);
// The side panel's left edge drags to resize it, from 280 to 720 px.
const WIDTH_KEY = "dubtracker.panelWidth";
const setPanelWidth = (w: number) => { right.style.width = `${Math.max(280, Math.min(720, Math.round(w)))}px`; };
try { const w = Number(localStorage.getItem(WIDTH_KEY)); if (w) setPanelWidth(w); } catch { /* storage blocked */ }
const resizer = h("div", { class: "resizer", title: t("Drag to resize the panel. Double-click resets it."), role: "separator", "aria-orientation": "vertical" });
resizer.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  resizer.setPointerCapture(e.pointerId);
  const x0 = e.clientX, w0 = right.getBoundingClientRect().width;
  const gesture = new AbortController();
  // The grid, its headers and the panel's canvases lay out again as the width changes.
  resizer.addEventListener("pointermove", (m) => { setPanelWidth(w0 + x0 - m.clientX); app.changed(); }, { signal: gesture.signal });
  const up = () => {
    gesture.abort();
    try { localStorage.setItem(WIDTH_KEY, String(right.getBoundingClientRect().width)); } catch { /* storage blocked */ }
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) resizer.addEventListener(type, up, { signal: gesture.signal });
});
resizer.addEventListener("dblclick", () => {
  right.style.width = "";
  try { localStorage.removeItem(WIDTH_KEY); } catch { /* storage blocked */ }
  app.changed();
});
// The footer holds the status message, with Settings at its right-hand end.
const statusLine = h("span", { class: "status-text" });
const footer = h("footer", { class: "status" }, statusLine, settingsWrap);
const body = h("div", { class: "body" }, rail, orderPane, centre, resizer, right);
document.body.append(top, body, footer);

// ------------------------------------------------------------------ channel headers
// One header per channel the song has. They are built again when the channel count changes.
function channelHeader(ch: number) {
  const name = h("span", { class: "ch-name" });
  const mute = h("button", { class: "mini", title: t("Mute") }, "M");
  mute.addEventListener("click", () => app.edit((s) => { s.channels[ch].params[CH.mute] = s.channels[ch].params[CH.mute] ? 0 : 1; }));
  const meter = h("div", { class: "ch-meter" });
  const el = h("div", { class: "ch-header" }, h("span", { class: "ch-num" }, String(ch + 1)), name, mute, meter);
  el.addEventListener("click", (e) => { if (e.target !== mute) { app.cursor.ch = ch; app.cursor.field = 0; app.changed(); } });
  return { el, name, mute, meter };
}
let headerEls: ReturnType<typeof channelHeader>[] = [];
function syncHeaders() {
  if (headerEls.length === app.channels) return;
  headerEls = Array.from({ length: app.channels }, (_, ch) => channelHeader(ch));
  headers.replaceChildren(...headerEls.map((hd) => hd.el));
}
syncHeaders();

const grid = new Grid(app, canvas);
installKeys(app);
const phone = new Phone(app, { body, centre, orderPane, top, viewBar, panelHead });
// On a phone, a place in the rail opens the panel, and pressing it again closes the panel.
const panels = installPanels(app, rail, tabs, crumbs, panelHost, (again) => phone.setPanel(!(again && phone.panelOpen)));
const checklist = new Checklist(app, (id) => { panels.show(id); phone.setPanel(true); });
const loadingView = new LoadingView(app);
centre.append(checklist.el, loadingView.el);
settingsMenu.append(h("button", { class: "settings-row", onclick: () => { checklist.reopen(); showSettings(false); } }, t("Show the getting-started checklist")));

// ------------------------------------------------------------------ buttons
playBtn.addEventListener("click", () => void app.togglePlay(false));
loopBtn.addEventListener("click", () => app.setLoop(!app.loopPattern));
followBtn.addEventListener("click", () => { app.follow = !app.follow; app.changed(); });
auditionBtn.addEventListener("click", () => app.setAudition(!app.auditionGhosts));
performBtn.addEventListener("click", () => { app.perform = !app.perform; app.changed(); });
recBtn.addEventListener("click", () => app.setRecord(!app.record));
restartBtn.addEventListener("click", () => void app.restartEngine().then(() => app.say(t("Audio restarted."))));
for (const b of [playBtn, loopBtn, followBtn, auditionBtn, performBtn, recBtn, restartBtn]) b.addEventListener("click", () => b.blur());

// ------------------------------------------------------------------ render loop
let frame = 0;
function render() {
  frame = 0;
  const st = app.status;
  const playing = !!st?.playing;
  playBtn.textContent = app.pendingPlay !== null ? t("■ Preparing") : playing ? t("■ Stop") : t("▶ Play");
  loopBtn.classList.toggle("on", app.loopPattern);
  followBtn.classList.toggle("on", app.follow);
  auditionBtn.classList.toggle("on", app.auditionGhosts);
  performBtn.classList.toggle("on", app.perform);
  recBtn.classList.toggle("rec", app.record);
  recTo.value = app.recordTo;
  if (document.body.classList.contains("performing") !== app.perform) {
    document.body.classList.toggle("performing", app.perform);
    grid.reloadTheme(); // the grid draws the cursor in the perform colour
  }
  document.body.classList.toggle("learning", !!app.midi?.learnMode);
  liveOut.textContent = t("live {n}", { n: app.liveCount });
  liveOut.classList.toggle("on", app.liveCount > 0);
  bpmOut.textContent = t("{bpm} BPM · oct {oct} · step {step} · inst {inst}",
    { bpm: app.song.bpm, oct: app.octave, step: app.editStep, inst: String(app.currentInst).padStart(2, "0") });
  const p2 = (n: number) => String(n).padStart(2, "0");
  posOut.textContent = st
    ? t("ord {ord} pat {pat} row {row} · pass {pass} · {voices}v", { ord: p2(st.orderIndex), pat: p2(st.pattern), row: p2(st.row), pass: st.passCount, voices: st.activeVoices })
    : t("audio off: press Play");
  const db = (x: number) => Math.max(0, Math.min(1, (20 * Math.log10(Math.max(x, 1e-6)) + 48) / 48));

  // order list
  const want = app.song.order.map((p, i) => `${i}:${p}:${app.song.patterns[p]?.name}:${i === app.orderIndex}:${playing && st!.orderIndex === i}`).join("|");
  if (orderList.dataset.sig !== want) {
    orderList.dataset.sig = want;
    orderList.replaceChildren(...app.song.order.map((p, i) => h("button", {
      class: `order${i === app.orderIndex ? " sel" : ""}${playing && st!.orderIndex === i ? " playing" : ""}`,
      style: `border-left-color: ${patternColour(app.song.patterns[p]?.name ?? "", p)}`,
      onclick: (e: Event) => { app.selectOrder(i); (e.currentTarget as HTMLElement).blur(); },
    }, `${String(i).padStart(2, "0")}  p${String(p).padStart(2, "0")} ${app.song.patterns[p]?.name ?? "?"}`)));
  }

  if (document.activeElement !== rowsInput) rowsInput.value = String(app.rows);

  phone.draw();
  // The centre view: only the one shown draws.
  const view = app.view;
  for (const [v, b] of viewButtons) b.classList.toggle("on", v === view);
  patternView.classList.toggle("hidden", view !== "pattern");
  mixerView.el.classList.toggle("hidden", view !== "mixer");
  songView.el.classList.toggle("hidden", view !== "song");
  const pat = app.pattern;
  viewInfo.textContent = view === "song"
    ? t("{n} entries · {bpm} BPM", { n: app.song.order.length, bpm: app.song.bpm })
    : t("p{p} {name} · channel {ch} {chname}", { p: p2(app.editPattern), name: pat.name, ch: app.cursor.ch + 1, chname: app.song.channels[app.cursor.ch]?.name ?? "" });
  if (view === "mixer") mixerView.draw();
  if (view === "song") songView.draw();

  // channel headers: a row above the grid in the vertical layout, a column beside it in the horizontal one
  patternView.classList.toggle("horizontal", app.horizontal);
  syncHeaders();
  if (view === "pattern") grid.draw();
  zoomFit.classList.toggle("on", grid.zoom === null);
  const p0 = grid.channelPos(0);
  const firstHeader = headers.firstElementChild as HTMLElement | null;
  if (firstHeader) {
    firstHeader.style.marginLeft = app.horizontal ? "0" : `${p0 - 6}px`;
    firstHeader.style.marginTop = app.horizontal ? `${p0}px` : "0";
  }
  headerEls.forEach((hd, ch) => {
    hd.el.style.width = app.horizontal ? "" : `${grid.channelSize}px`;
    hd.el.style.height = app.horizontal ? `${grid.channelSize}px` : "";
    hd.name.textContent = app.song.channels[ch].name;
    hd.mute.classList.toggle("on", app.song.channels[ch].params[CH.mute] !== 0);
    hd.el.classList.toggle("cur", app.cursor.ch === ch);
    hd.el.style.setProperty("--chc", channelColour(ch));
    hd.el.classList.toggle("trig", !!st && playing && triggered(st, ch));
    hd.meter.style.width = `${db(st?.channelPeaks[ch] ?? 0) * 100}%`;
  });

  loadingView.draw();
  const flags = st ? describeFlags(st.errorFlags) : [];
  statusLine.textContent = [app.message, flags.length ? t("engine: {flags}", { flags: flags.join(", ") }) : ""].filter(Boolean).join("  ·  ") ||
    (phone.on ? t("Tap a cell, then play the keys. Drag to scroll, pinch to zoom, press and hold to select.") : "") ||
    t("Space plays. Type notes with Z–M and Q–P. The Keys tab lists every shortcut.");
}
app.subscribe(() => { if (!frame) frame = requestAnimationFrame(render); });
render();

// ------------------------------------------------------------------ MIDI and learn
const midi = new Midi(app);
app.midi = midi;
void midi.install();
// In learn mode, clicking any param control arms it instead of changing it.
document.addEventListener("pointerdown", (e) => {
  if (!midi.learnMode) return;
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-param-id]");
  if (!el) return;
  e.preventDefault();
  e.stopPropagation();
  midi.arm(Number(el.dataset.paramId));
}, true);
// Switches and segments act on click, which follows the pointerdown above: stop it too, so arming
// a control never changes it. The same goes for a dial's double-click reset.
for (const type of ["click", "dblclick"]) {
  document.addEventListener(type, (e) => {
    if (!midi.learnMode || !(e.target as HTMLElement).closest("[data-param-id]")) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
}

panels.show("cell");
void openLinkedDemo(app);
