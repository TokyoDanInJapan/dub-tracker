// The mixer console (PLAN.md §36.5): every channel as a strip, side by side, in the centre view.
// Strips rebuild when the channels change. Between rebuilds, draw() moves the meters and shows the
// values, which can change from the side panel, undo or automation.
import { CH, CHANNEL_PARAMS, G, GLOBAL_PARAMS, type ParamSpec } from "../contract.gen.ts";
import type { App } from "../app/app.ts";
import { globalParamId } from "../audio/engine.ts";
import { triggered } from "../audio/engine.ts";
import { channelId } from "../model/params.ts";
import { h, paramControl, type ParamEl } from "./dom.ts";
import { channelColour } from "./colours.ts";
import { t } from "./i18n.ts";
import { showParamStates } from "./panels.ts";

const byKey = (k: string) => CHANNEL_PARAMS.find((p) => p.key === k)!;
const VOLUME = byKey("volume");
const MASTER = GLOBAL_PARAMS.find((p) => p.key === "masterGain")!;

/** Level in dB as a 0..1 meter position, from -48 dB to 0. */
const meterPos = (x: number) => Math.max(0, Math.min(1, (20 * Math.log10(Math.max(x, 1e-6)) + 48) / 48));
const dbText = (gain: number) => (gain > 0 ? `${(20 * Math.log10(gain)).toFixed(1)} dB` : "−∞");

/** A meter bar with a falling display and a peak hold. */
class Meter {
  readonly el = h("div", { class: "mx-meter" });
  private fill = h("i", {});
  private hold = h("b", {});
  private shown = 0;
  private held = 0;
  private heldAt = 0;
  constructor() { this.el.append(this.fill, this.hold); }
  set(peak: number, now: number) {
    const p = meterPos(peak);
    this.shown = Math.max(p, this.shown - 0.04);
    if (p >= this.held || now - this.heldAt > 1500) { this.held = p; this.heldAt = now; }
    this.fill.style.height = `${this.shown * 100}%`;
    this.hold.style.bottom = `${this.held * 100}%`;
    this.hold.classList.toggle("hidden", this.held <= 0.001);
  }
}

interface FaderOpts { spec: ParamSpec; label: string; paramId?: number; get: () => number; set: (v: number) => void; begin: () => void }

/** A vertical fader: drag, arrow keys, double-click or Delete to reset. */
function fader(o: FaderOpts) {
  const cap = h("div", { class: "mx-cap" });
  const track = h("div", { class: "mx-track", tabindex: 0, role: "slider", "aria-label": o.label,
    "aria-valuemin": o.spec.min, "aria-valuemax": o.spec.max }, cap);
  if (o.paramId !== undefined) track.dataset.paramId = String(o.paramId);
  const pos = (v: number) => (v - o.spec.min) / (o.spec.max - o.spec.min);
  const show = (v: number) => {
    cap.style.bottom = `calc(${pos(v) * 100}% - 6px)`;
    track.setAttribute("aria-valuenow", String(v));
    track.setAttribute("aria-valuetext", dbText(v));
  };
  // One undo snapshot per gesture, at its first real change.
  let pending = false;
  const apply = (v: number) => {
    v = Math.max(o.spec.min, Math.min(o.spec.max, v));
    if (v === o.get()) return show(v);
    if (pending) { o.begin(); pending = false; }
    o.set(v);
    show(o.get());
  };
  track.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    track.focus();
    track.setPointerCapture(e.pointerId);
    pending = true;
    const r = track.getBoundingClientRect();
    // Clicking the cap grabs it where it is. Clicking the track jumps there.
    const onCap = e.target === cap;
    let last = e.clientY;
    if (!onCap) apply(o.spec.min + (1 - (e.clientY - r.top) / r.height) * (o.spec.max - o.spec.min));
    const gesture = new AbortController();
    track.addEventListener("pointermove", (m) => {
      const dv = ((last - m.clientY) / r.height) * (o.spec.max - o.spec.min) * (m.shiftKey ? 0.1 : 1);
      last = m.clientY;
      apply(o.get() + dv);
    }, { signal: gesture.signal });
    const end = () => { pending = false; gesture.abort(); };
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) track.addEventListener(type, end, { signal: gesture.signal });
  });
  track.addEventListener("dblclick", () => { pending = true; apply(o.spec.default); pending = false; });
  let timer = 0;
  track.addEventListener("blur", () => { clearTimeout(timer); timer = 0; pending = false; });
  track.addEventListener("keydown", (e) => {
    const step = (o.spec.max - o.spec.min) * (e.shiftKey ? 0.002 : 0.02);
    let to: number | null = null;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") to = o.get() + step;
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") to = o.get() - step;
    else if (e.key === "Backspace" || e.key === "Delete") to = o.spec.default;
    else return;
    if (!timer) pending = true;
    clearTimeout(timer);
    timer = window.setTimeout(() => { timer = 0; pending = false; }, 700);
    apply(to);
    e.preventDefault();
    e.stopPropagation();
  });
  return { track, show };
}

interface Strip { el: HTMLElement; meter: Meter; meterR?: Meter; draw: (now: number) => void }

export class MixerView {
  readonly el = h("div", { class: "mixer-view hidden" });
  private strips: Strip[] = [];
  private sig = "";
  private app: App;
  constructor(app: App) { this.app = app; }

  draw() {
    const app = this.app;
    const sig = `${app.channels}:${app.song.channels.map((c) => c.name).join("\u0001")}:${app.epoch}`;
    if (sig !== this.sig) { this.sig = sig; this.build(); }
    const now = performance.now();
    for (const s of this.strips) s.draw(now);
    showParamStates(app, this.el);
  }

  private build() {
    const app = this.app;
    this.strips = app.song.channels.map((_, ch) => this.channelStrip(ch));
    this.strips.push(this.masterStrip());
    this.el.replaceChildren(h("div", { class: "mx-strips" }, ...this.strips.map((s) => s.el)));
  }

  private channelStrip(ch: number): Strip {
    const app = this.app;
    const chan = () => app.song.channels[ch];
    const ctl = (k: string, label: string): ParamEl => {
      const p = byKey(k), id = channelId(ch, p.index);
      return paramControl({
        spec: p, label, paramId: id, get: () => chan().params[p.index], begin: () => app.snapshot(),
        set: (v) => { chan().params[p.index] = v; app.baseEdited(id); app.sync(); },
      });
    };
    const pan = ctl("pan", t("pan")), dly = ctl("delaySend", t("delay")), rev = ctl("reverbSend", t("reverb"));
    const volId = channelId(ch, VOLUME.index);
    const vol = fader({
      spec: VOLUME, label: t("{name} volume", { name: chan().name }), paramId: volId,
      get: () => chan().params[VOLUME.index], begin: () => app.snapshot(),
      set: (v) => { chan().params[VOLUME.index] = v; app.baseEdited(volId); app.sync(); },
    });
    const meter = new Meter();
    const db = h("div", { class: "mx-db" });
    const led = h("span", { class: "mx-led" });
    const name = h("span", { class: "mx-name" });
    const mute = h("button", { class: "mx-m", title: t("Mute") }, "M");
    mute.addEventListener("click", () => { app.edit((s) => { s.channels[ch].params[CH.mute] = s.channels[ch].params[CH.mute] ? 0 : 1; }); mute.blur(); });
    const solo = h("button", { class: "mx-s", title: t("Solo: hear this channel and the other soloed ones. Not saved with the song.") }, "S");
    solo.addEventListener("click", () => { app.solo.toggle(ch); solo.blur(); });
    const head = h("button", { class: "mx-head", title: t("Select this channel") }, h("span", { class: "mx-num" }, String(ch + 1)), name, led);
    head.addEventListener("click", () => { app.cursor.ch = ch; app.cursor.field = 0; app.changed(); head.blur(); });
    const el = h("div", { class: "mx-strip", style: `--chc: ${channelColour(ch)}` },
      h("div", { class: "mx-colour" }), head, pan, h("div", { class: "mx-sends" }, dly, rev),
      h("div", { class: "mx-fader" }, vol.track, meter.el), db, h("div", { class: "mx-ms" }, mute, solo));
    return {
      el, meter,
      draw: (now) => {
        const st = app.status, c = chan();
        name.textContent = c.name;
        el.classList.toggle("sel", app.cursor.ch === ch);
        const muted = c.params[CH.mute] !== 0, soloed = app.solo.has(ch);
        mute.classList.toggle("on", muted);
        solo.classList.toggle("on", soloed);
        el.classList.toggle("silent", muted || app.solo.silences(ch));
        led.classList.toggle("on", !!st?.playing && triggered(st, ch));
        for (const k of [pan, dly, rev]) k.update?.(c.params[byKey(k === pan ? "pan" : k === dly ? "delaySend" : "reverbSend").index]);
        vol.show(c.params[VOLUME.index]);
        db.textContent = dbText(c.params[VOLUME.index]);
        meter.set(st?.playing ? st.channelPeaks[ch] ?? 0 : 0, now);
      },
    };
  }

  private masterStrip(): Strip {
    const app = this.app;
    const id = globalParamId(G.masterGain);
    const vol = fader({
      spec: MASTER, label: t("master gain"), paramId: id,
      get: () => app.song.globals[G.masterGain], begin: () => app.snapshot(),
      set: (v) => { app.song.globals[G.masterGain] = v; app.baseEdited(id); app.sync(); },
    });
    const l = new Meter(), r = new Meter();
    const db = h("div", { class: "mx-db" });
    const info = h("div", { class: "mx-info" });
    const el = h("div", { class: "mx-strip master" },
      h("div", { class: "mx-colour" }), h("div", { class: "mx-head" }, h("span", { class: "mx-name" }, t("master"))), info,
      h("div", { class: "mx-fader" }, vol.track, l.el, r.el), db,
      h("div", { class: "mx-ms" }, h("button", { title: t("Clear every solo"), onclick: (e: Event) => { app.solo.clear(); (e.currentTarget as HTMLElement).blur(); } }, t("unsolo"))));
    return {
      el, meter: l, meterR: r,
      draw: (now) => {
        const st = app.status;
        vol.show(app.song.globals[G.masterGain]);
        db.textContent = dbText(app.song.globals[G.masterGain]);
        info.textContent = app.song.globals[G.limiterEnabled] ? t("limiter on") : t("limiter off");
        l.set(st?.playing ? st.masterPeak[0] : 0, now);
        r.set(st?.playing ? st.masterPeak[1] : 0, now);
      },
    };
  }
}
