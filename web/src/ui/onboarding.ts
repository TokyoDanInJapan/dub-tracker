// The first-run checklist (PLAN.md §36.6): five steps through the app. Each ticks itself when you
// do it, and "Show me" points at the place. Dismissed, it stays away until Settings brings it back.
import type { App } from "../app/app.ts";
import { hasGhosts } from "../gen/generators.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

const KEY = "dubtracker.checklist";

interface Step { text: string; hint: string; show: () => void }

export class Checklist {
  readonly el = h("div", { class: "checklist hidden", role: "region", "aria-label": t("Getting started") });
  private done: boolean[] = [];
  private items: HTMLElement[] = [];
  private startCh: number;
  private startSound: string;
  private sawGhosts = false;
  private epoch = -1;
  private app: App;
  private steps: Step[];

  constructor(app: App, showPanel: (id: string) => void) {
    this.app = app;
    this.startCh = app.cursor.ch;
    this.startSound = JSON.stringify(app.song.instruments);
    const pattern = () => { app.view = "pattern"; app.changed(); };
    this.steps = [
      { text: t("Play the song"), hint: t("Press Space, or ▶ Play at the top left."), show: () => void app.togglePlay(false) },
      { text: t("Pick a channel"), hint: t("Click a channel's name above the grid, or press Tab."), show: () => { pattern(); app.cursor.ch = (app.cursor.ch + 1) % app.channels; app.changed(); } },
      { text: t("Shape its sound"), hint: t("Sound opens the instrument: turn a knob or drag a point on its graph."), show: () => showPanel("inst") },
      { text: t("Generate a pattern"), hint: t("Edit, then Generate: the new notes appear as ghosts."), show: () => { pattern(); showPanel("gen"); } },
      { text: t("Keep or drop it"), hint: t("Enter keeps the ghosts, Backspace drops them."), show: () => { pattern(); showPanel("gen"); } },
    ];
    this.done = this.steps.map(() => false);
    const close = h("button", { class: "mini", title: t("Hide the checklist. Settings brings it back.") }, "×");
    close.addEventListener("click", () => this.dismiss());
    this.items = this.steps.map((s) => {
      const show = h("button", { class: "mini" }, t("Show me"));
      show.addEventListener("click", () => { s.show(); show.blur(); });
      return h("li", { title: s.hint }, h("span", { class: "tick" }), h("span", { class: "step" }, s.text), show);
    });
    this.el.append(h("div", { class: "checklist-head" }, h("b", {}, t("Getting started")), close), h("ol", {}, ...this.items));
    let hidden = false;
    try { hidden = localStorage.getItem(KEY) === "dismissed"; } catch { /* storage blocked */ }
    this.el.classList.toggle("hidden", hidden);
    app.subscribe(() => this.check());
  }

  private check() {
    if (this.el.classList.contains("hidden")) return;
    const app = this.app;
    // A loaded song or an undo is not your edit: measure sound changes from the song as it is now.
    if (app.epoch !== this.epoch) { this.epoch = app.epoch; this.startSound = JSON.stringify(app.song.instruments); }
    const ghosts = hasGhosts(app.pattern);
    this.sawGhosts ||= ghosts;
    const now = [
      !!app.status?.playing,
      app.cursor.ch !== this.startCh,
      this.done[2] || JSON.stringify(app.song.instruments) !== this.startSound,
      ghosts,
      this.sawGhosts && !ghosts,
    ];
    let changed = false;
    now.forEach((d, i) => { if (d && !this.done[i]) { this.done[i] = true; changed = true; } });
    if (!changed) return;
    this.items.forEach((li, i) => li.classList.toggle("done", this.done[i]));
    if (this.done.every(Boolean)) {
      this.app.say(t("That is the tour. The Help place lists every key."));
      window.setTimeout(() => this.dismiss(), 1500);
    }
  }

  dismiss() {
    this.el.classList.add("hidden");
    try { localStorage.setItem(KEY, "dismissed"); } catch { /* storage blocked */ }
  }

  /** Bring it back from Settings, with every step to do again. */
  reopen() {
    this.done = this.steps.map(() => false);
    this.sawGhosts = false;
    this.startCh = this.app.cursor.ch;
    this.startSound = JSON.stringify(this.app.song.instruments);
    this.items.forEach((li) => li.classList.remove("done"));
    this.el.classList.remove("hidden");
    try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  }
}
