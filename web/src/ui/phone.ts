// The phone layout: one screen at a time, with a bar of panels along the bottom and a touch keyboard under the grid.
// style.css has its look, under body.phone. A wide window keeps the desktop layout.
import type { App } from "../app/app.ts";
import { acceptGhosts, hasGhosts, rejectGhosts } from "../gen/generators.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";
import { clearField, enterNote, enterNoteOff } from "./keys.ts";

/** Narrow windows, and touch screens up to the size of a small tablet or lying on their side. */
const PHONE = "(max-width: 760px), (pointer: coarse) and (max-width: 900px), (pointer: coarse) and (max-height: 500px)";
const PAD_KEY = "dubtracker.touchKeys";
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B", "C"];
const BLACK = new Set([1, 3, 6, 8, 10]);

/** Runs `down` when a finger or the mouse presses the button, and what it returns when that pointer lifts. */
function hold(el: HTMLElement, down: () => (() => void) | void) {
  let release: (() => void) | void;
  let pointer: number | null = null;
  const up = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    el.classList.remove("down");
    release?.();
    release = undefined;
  };
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || pointer !== null) return;
    e.preventDefault();
    pointer = e.pointerId;
    el.setPointerCapture(e.pointerId);
    el.classList.add("down");
    release = down();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) el.addEventListener(type, up);
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}

/** The touch keyboard: an octave of keys that write notes, the edit actions, and the delay throws in perform mode. */
export class TouchKeys {
  readonly el: HTMLElement;
  private app: App;
  private octave = h("span", { class: "tk-octave" });
  private selection: HTMLElement[];
  private ghosts: HTMLElement[];
  private tools: HTMLElement;
  private piano = h("div", { class: "tk-piano" });
  private throws = h("div", { class: "tk-throws" });
  private throwSig = "";

  constructor(app: App) {
    this.app = app;
    const tool = (label: string, title: string, run: () => void, cls = "") =>
      h("button", { class: cls, title, "aria-label": title, onclick: (e: Event) => { run(); (e.currentTarget as HTMLElement).blur(); } }, label);
    const octave = (d: number) => () => { app.octave = Math.max(0, Math.min(8, app.octave + d)); app.changed(); };
    const ghosts = (run: typeof acceptGhosts) => () => app.edit(() => { run(app.pattern, app.region()); });
    this.selection = [
      tool(t("Copy"), t("Copy the selection"), () => app.block.copy(false)),
      tool(t("Cut"), t("Cut the selection"), () => app.block.copy(true)),
      tool(t("Deselect"), t("Drop the selection"), () => { app.selAnchor = null; app.changed(); }),
    ];
    this.ghosts = [
      tool(t("Keep ghosts"), t("Turn the ghosts into notes"), ghosts(acceptGhosts), "primary"),
      tool(t("Drop ghosts"), t("Remove the ghosts"), ghosts(rejectGhosts)),
    ];
    this.tools = h("div", { class: "tk-tools" },
      h("span", { class: "tk-group" }, tool("−", t("Octave down"), octave(-1)), this.octave, tool("+", t("Octave up"), octave(1))),
      ...this.ghosts,
      tool(t("Undo"), t("Undo the last edit"), () => app.undo()),
      tool(t("Redo"), t("Redo the last edit"), () => app.redo()),
      tool(t("Clear"), t("Clear the field under the cursor, or the selection"), () => { if (app.region()) app.block.clear(); else { clearField(app); app.advance(); } }),
      tool(t("Note off"), t("Write a note off"), () => enterNoteOff(app)),
      ...this.selection,
      tool(t("Paste"), t("Paste at the cursor"), () => app.block.paste()));
    NAMES.forEach((name, semi) => {
      const key = h("button", { class: BLACK.has(semi) ? "tk-black" : "tk-white", "data-semi": semi, "aria-label": name }, BLACK.has(semi) ? "" : name);
      // A black key sits over the gap that follows its white key.
      if (BLACK.has(semi)) key.style.left = `${(NAMES.slice(0, semi).filter((_, i) => !BLACK.has(i)).length / 8) * 100}%`;
      hold(key, () => enterNote(app, semi, true) ?? undefined);
      this.piano.append(key);
    });
    this.el = h("div", { class: "touch-keys", role: "group", "aria-label": t("Touch keyboard") }, this.tools, this.piano, this.throws);
  }

  draw() {
    const app = this.app;
    this.octave.textContent = t("oct {n}", { n: app.octave });
    const selected = !!app.region(), ghosts = hasGhosts(app.pattern);
    for (const b of this.selection) b.classList.toggle("hidden", !selected);
    for (const b of this.ghosts) b.classList.toggle("hidden", !ghosts);
    this.tools.classList.toggle("hidden", app.perform);
    this.piano.classList.toggle("hidden", app.perform);
    this.throws.classList.toggle("hidden", !app.perform);
    const sig = app.song.channels.map((c) => c.name).join("|");
    if (!app.perform || sig === this.throwSig) return;
    this.throwSig = sig;
    this.throws.replaceChildren(...app.song.channels.map((c, ch) => {
      const b = h("button", { title: t("Hold for a delay throw") }, `${ch + 1} ${c.name}`);
      hold(b, () => { app.throwOn(ch); return () => app.throwOff(ch); });
      return b;
    }));
  }
}

export interface PhoneParts { body: HTMLElement; centre: HTMLElement; orderPane: HTMLElement; top: HTMLElement; viewBar: HTMLElement; panelHead: HTMLElement }

/** Switches between the desktop and phone layouts with the window's size, and draws the parts that only a phone has. */
export class Phone {
  /** Whether the phone layout shows now. */
  on = false;
  /** Whether a panel is open over part of the screen. */
  panelOpen = false;
  private keysOn = true;
  private app: App;
  private keys: TouchKeys;
  private keysBtn: HTMLElement;
  private moreBtn: HTMLElement;
  private parts: PhoneParts;

  constructor(app: App, parts: PhoneParts) {
    this.app = app;
    this.parts = parts;
    try { this.keysOn = localStorage.getItem(PAD_KEY) !== "off"; } catch { /* storage blocked */ }
    this.keys = new TouchKeys(app);
    parts.centre.append(this.keys.el);
    this.moreBtn = h("button", { class: "phone-only more", title: t("More controls"), "aria-label": t("More controls"), "aria-expanded": "false" }, "⋯");
    this.moreBtn.addEventListener("click", () => {
      const open = document.body.classList.toggle("more-open");
      this.moreBtn.classList.toggle("on", open);
      this.moreBtn.setAttribute("aria-expanded", String(open));
      app.changed();
    });
    parts.top.append(this.moreBtn);
    const step = (d: number, label: string, title: string) =>
      h("button", { title, "aria-label": title, onclick: () => app.selectOrder(app.orderIndex + d) }, label);
    this.keysBtn = h("button", { title: t("Show or hide the touch keyboard") }, t("Keys"));
    this.keysBtn.addEventListener("click", () => {
      this.keysOn = !this.keysOn;
      try { localStorage.setItem(PAD_KEY, this.keysOn ? "on" : "off"); } catch { /* storage blocked */ }
      app.changed();
    });
    parts.viewBar.append(h("span", { class: "phone-only phone-steps" },
      step(-1, "‹", t("Previous order entry")), step(1, "›", t("Next order entry")), this.keysBtn));
    const size = h("button", { title: t("Make the panel taller or shorter"), "aria-label": t("Make the panel taller or shorter") }, "↕");
    size.addEventListener("click", () => { document.body.classList.toggle("panel-tall"); app.changed(); });
    parts.panelHead.append(h("span", { class: "phone-only panel-tools" }, size,
      h("button", { title: t("Close the panel"), "aria-label": t("Close the panel"), onclick: () => this.setPanel(false) }, "×")));
    const media = matchMedia(PHONE);
    media.addEventListener("change", () => this.layout(media.matches));
    this.layout(media.matches);
  }

  /** The order list sits left of the grid on a desktop, and under the song on a phone. */
  private layout(on: boolean) {
    this.on = on;
    document.body.classList.toggle("phone", on);
    const { body, centre, orderPane } = this.parts;
    if (on) centre.insertBefore(orderPane, this.keys.el);
    else body.insertBefore(orderPane, centre);
    this.app.changed();
  }

  setPanel(open: boolean) {
    this.panelOpen = open;
    this.app.changed();
  }

  draw() {
    const app = this.app, view = app.view;
    document.body.classList.toggle("panel-open", this.panelOpen);
    this.parts.orderPane.classList.toggle("hidden", this.on && view !== "song");
    // In perform mode the throws show in every view.
    const show = this.on && !this.panelOpen && (app.perform || (this.keysOn && view === "pattern"));
    this.keys.el.classList.toggle("hidden", !show);
    if (show) this.keys.draw();
    this.keysBtn.classList.toggle("on", this.keysOn);
    this.keysBtn.classList.toggle("hidden", view !== "pattern");
  }
}
