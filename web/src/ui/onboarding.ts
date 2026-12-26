// The first-run checklist (PLAN.md §36.6): five steps that make a beat, change it and open a demo. Each step ticks itself when you
// do it, and "Show me" does it or points at the control. Dismissed, it stays away until Settings brings it back.
import type { App } from "../app/app.ts";
import { firstBeat, hasNotes, starterPart } from "../gen/firstBeat.ts";
import { acceptGhosts, applyGhosts, hasGhosts } from "../gen/generators.ts";
import { DEMOS } from "../model/demos.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

const KEY = "dubtracker.checklist";
/** A channel peak that counts as sound, about -50 dB. */
const HEARD = 0.003;

interface Step { text: string; hint: string; show: () => void }

/** Point at a control: bring it into view and light it for a moment. It waits for the panel to be drawn. */
function pointAt(selector: string) {
  window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return;
    el.scrollIntoView({ block: "nearest" });
    el.classList.add("pointed");
    window.setTimeout(() => el.classList.remove("pointed"), 3000);
  }, 80);
}

export class Checklist {
  readonly el = h("div", { class: "checklist hidden", role: "region", "aria-label": t("Getting started") });
  private done: boolean[] = [];
  private items: HTMLElement[] = [];
  private startSound: string;
  private sawGhosts = false;
  /** The tour turned on "Audition ghosts", so it turns it off again when the ghosts are gone. */
  private auditioned = false;
  private epoch = -1;
  private app: App;
  private steps: Step[];

  constructor(app: App, showPanel: (id: string) => void) {
    this.app = app;
    this.startSound = JSON.stringify(app.song.instruments);
    const pattern = () => { app.view = "pattern"; app.changed(); };
    const audition = () => { if (!app.auditionGhosts) { this.auditioned = true; app.setAudition(true); } };
    /** Writes the beat as ghosts. In a pattern that has notes it writes nothing, and points at the generator. */
    const makeBeat = () => {
      pattern();
      showPanel("gen");
      const beat = hasGhosts(app.pattern) ? null : firstBeat(app.song, app.pattern, (Math.random() * 1e9) | 0);
      if (beat) { app.edit(() => applyGhosts(app.pattern, beat)); audition(); } else pointAt(".panel .gen button.primary");
    };
    const play = () => {
      if (!hasNotes(app.pattern) && !hasGhosts(app.pattern)) makeBeat();
      if (hasGhosts(app.pattern)) audition();
      if (!app.transportActive) void app.togglePlay(false);
    };
    this.steps = [
      { text: t("Make a beat"), hint: t("Show me writes one as ghosts, which are only suggestions. To make your own, use Edit, then Generate."), show: makeBeat },
      { text: t("Play it"), hint: t("Press Space, or ▶ Play at the top left. It repeats until you stop it."), show: () => { play(); pointAt(".top button.primary"); } },
      { text: t("Keep the ghosts"), hint: t("Enter turns the ghosts into notes. Backspace drops them."), show: () => {
        pattern();
        if (hasGhosts(app.pattern)) app.edit(() => acceptGhosts(app.pattern, null)); else makeBeat();
      } },
      { text: t("Shape a sound"), hint: t("Listen to the chords while you turn a knob or drag a point on the graph."), show: () => {
        const stab = starterPart(app.song, "stab");
        if (stab) { app.cursor.ch = stab.channel; app.currentInst = stab.inst; }
        play();
        showPanel("inst");
        app.changed();
        pointAt(".panel .g-card");
      } },
      { text: t("Hear a finished song"), hint: t("Choose one from the demo list in the Song panel, then press Space. Undo brings your beat back."), show: () => { showPanel("song"); pointAt(".panel .demo-picker"); } },
    ];
    this.done = this.steps.map(() => false);
    const close = h("button", { class: "mini", title: t("Hide the checklist. Settings brings it back.") }, "×");
    close.addEventListener("click", () => this.dismiss());
    this.items = this.steps.map((s) => {
      const show = h("button", { class: "mini" }, t("Show me"));
      show.addEventListener("click", () => { s.show(); show.blur(); });
      return h("li", {}, h("span", { class: "tick" }), h("span", { class: "step" }, s.text), show, h("p", { class: "step-hint" }, s.hint));
    });
    this.mark();
    this.el.append(h("div", { class: "checklist-head" }, h("b", {}, t("Getting started")), close), h("ol", {}, ...this.items));
    let hidden = false;
    try { hidden = localStorage.getItem(KEY) === "dismissed"; } catch { /* storage blocked */ }
    this.el.classList.toggle("hidden", hidden);
    app.subscribe(() => this.check());
  }

  /** Tick the steps that are done, and open the hint of the next one. */
  private mark() {
    const next = this.done.indexOf(false);
    this.items.forEach((li, i) => { li.classList.toggle("done", this.done[i]); li.classList.toggle("next", i === next); });
  }

  private check() {
    const app = this.app;
    const ghosts = hasGhosts(app.pattern);
    if (this.auditioned && this.sawGhosts && !ghosts) { this.auditioned = false; if (app.auditionGhosts) app.setAudition(false); }
    if (this.el.classList.contains("hidden")) return;
    // A loaded song or an undo is not your edit: measure sound changes from the song as it is now.
    if (app.epoch !== this.epoch) { this.epoch = app.epoch; this.startSound = JSON.stringify(app.song.instruments); this.sawGhosts = false; }
    this.sawGhosts ||= ghosts;
    const now = [
      ghosts,
      !!app.status?.playing && app.status.channelPeaks.some((p) => p > HEARD),
      this.sawGhosts && !ghosts,
      this.done[3] || JSON.stringify(app.song.instruments) !== this.startSound,
      DEMOS.some((d) => d.name === app.song.name),
    ];
    let changed = false;
    now.forEach((d, i) => { if (d && !this.done[i]) { this.done[i] = true; changed = true; } });
    if (!changed) return;
    this.mark();
    if (this.done.every(Boolean)) {
      app.say(t("That is the tour. The Help place lists every key."));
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
    this.startSound = JSON.stringify(this.app.song.instruments);
    this.mark();
    this.el.classList.remove("hidden");
    try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  }
}
