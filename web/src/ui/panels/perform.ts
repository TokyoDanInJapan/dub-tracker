// The Perform panel: live controls, macros and MIDI.
import { CH, CHANNEL_PARAMS, G, DELAY_DIVISIONS, GLOBAL_PARAMS, type ParamSpec } from "../../contract.gen.ts";
import { globalParamId } from "../../audio/engine.ts";
import { h, paramControl, paramName } from "../dom.ts";
import { t } from "../i18n.ts";
import { baseValue, insertTypeLabel, paramLabel } from "../../app/live.ts";
import { insertParamVisible } from "../../model/inserts.ts";
import { insertsSig } from "../effects.ts";
import { channelId, insertId, insertTypeSpec } from "../../model/params.ts";
import type { Panel } from "./common.ts";
import { macroSection } from "./macros.ts";

export const performPanel: Panel = {
  id: "perform", title: t("Perform"),
  sig: (app) => `${app.midi ? JSON.stringify([...app.midi.bindings]) : ""}:${app.midi?.learnMode}:${app.midi?.connected}:${app.song.channels.map((c) => c.name + insertsSig(c.inserts)).join()}:${JSON.stringify(app.song.macros)}`,
  build(app) {
    const live = (id: number, spec: ParamSpec, label: string, enumLabels?: readonly string[]) => {
      let value = baseValue(app, id);
      // An enum or a switch makes a lasting choice: it holds until its release button, the song's
      // value or "Release all", as a division choice does. Only knobs let go with the pointer.
      const lasting = spec.curve === "enum" || spec.curve === "toggle";
      const el = paramControl({
        spec, label, enumLabels, paramId: id,
        get: () => value,
        set: (v) => {
          value = v;
          // Choosing the song's own value hands the param back to the song.
          if (lasting && v === Math.round(baseValue(app, id))) app.liveRelease(id);
          else app.liveMove(id, v);
        },
      });
      // Unless latch is on, a slider hands the param back to the song when the pointer lifts
      // (anywhere), when keyboard focus leaves it, and after a double-click reset.
      // An enum select makes a lasting choice. It holds until its own release button, the song's
      // value or "Release all".
      if (lasting) {
        el.append(h("button", {
          class: "mini", title: t("Back to the song's value"),
          onclick: () => {
            app.liveRelease(id);
            value = Math.round(baseValue(app, id));
            el.update?.(value);
          },
        }, "↺"));
      } else {
        const release = () => { if (!app.latch) app.liveRelease(id); };
        el.addEventListener("pointerdown", () => {
          const done = new AbortController();
          const lift = () => { done.abort(); release(); };
          window.addEventListener("pointerup", lift, { signal: done.signal });
          window.addEventListener("pointercancel", lift, { signal: done.signal });
        });
        // Focus moving inside the control (to its typed value) does not let go.
        el.addEventListener("focusout", (e) => { if (!el.contains(e.relatedTarget as Node | null)) release(); });
        el.addEventListener("dblclick", release);
      }
      return el;
    };
    const by = (list: readonly ParamSpec[], k: string) => list.find((p) => p.key === k)!;
    const strips = app.song.channels.map((c, ch) => h("details", { class: "gen", open: ch === 4 || ch === 5 },
      h("summary", {}, `${ch + 1} ${c.name}`),
      live(channelId(ch, CH.delaySend), by(CHANNEL_PARAMS, "delaySend"), t("delay send")),
      live(channelId(ch, CH.reverbSend), by(CHANNEL_PARAMS, "reverbSend"), t("reverb send")),
      live(channelId(ch, CH.cutoff), by(CHANNEL_PARAMS, "cutoff"), t("cutoff")),
      // Each effect's controls, from the contract, as its card in the Channel panel shows them.
      ...c.inserts.flatMap((ins, slot) => {
        const type = ins && insertTypeSpec(ins.type);
        if (!ins || !type) return [];
        return [
          h("p", { class: "hint" }, t("Effect {n}: {type}", { n: slot + 1, type: insertTypeLabel(ins.type) })),
          ...type.params.filter((p) => p.automation !== "none" && insertParamVisible(type, p, ins.params))
            .map((p) => live(insertId(ch, slot, p.index), p, t(paramName(p.key)), p.options?.map((o) => t(o.label ?? paramName(o.key))))),
        ];
      })));
    const midi = app.midi;
    const bindings = midi ? [...midi.bindings].map(([key, id]) => {
      const [chan, cc] = key.split(":").map(Number);
      return h("div", { class: "row" }, h("span", { class: "hint" }, t("CC {cc} (ch {ch}) → {param}", { cc, ch: chan + 1, param: paramLabel(app, id) })),
        h("button", { class: "mini", onclick: () => midi.unbind(key) }, "×"));
    }) : [];
    return h("div", { class: "panel-body" },
      h("p", { class: "hint" }, t("Moves here are live overrides. A slider returns to the song when you let go. A division choice holds until you press ↺ beside it, choose the song's value again, or press Release all. With Rec on during playback, moves are recorded as automation. Hold ` then 1-8 for throws.")),
      h("div", { class: "row buttons" },
        h("button", { class: app.latch ? "on" : "", onclick: (e: Event) => { app.latch = !app.latch; (e.currentTarget as HTMLElement).classList.toggle("on", app.latch); } }, t("Latch")),
        h("button", { onclick: () => app.liveReleaseAll() }, t("Release all"))),
      h("h4", {}, t("Macros")),
      h("p", { class: "hint" }, t("A macro moves all its targets at once, from A at the left to B at the right. Set the targets where you want them, live or in the mixer, then press Capture. Capture sees held moves and base values, not lanes or commands. Learn binds a CC to a macro slot.")),
      ...macroSection(app),
      h("h4", {}, t("Dub bus")),
      live(globalParamId(G.delayFeedback), by(GLOBAL_PARAMS, "delayFeedback"), t("feedback")),
      live(globalParamId(G.delayLp), by(GLOBAL_PARAMS, "delayLp"), t("delay tone")),
      live(globalParamId(G.delayDivision), by(GLOBAL_PARAMS, "delayDivision"), t("division"), DELAY_DIVISIONS.map((d) => t(d.label))),
      live(globalParamId(G.reverbDecay), by(GLOBAL_PARAMS, "reverbDecay"), t("reverb decay")),
      live(globalParamId(G.delayWow), by(GLOBAL_PARAMS, "delayWow"), t("tape wow")),
      h("h4", {}, t("Channels")),
      ...strips,
      h("h4", {}, "MIDI"),
      h("p", { class: "hint" }, midi?.connected ? t("{n} MIDI input(s). Press Learn, click a control, then move a knob.", { n: midi.connected }) : t("No MIDI input found.")),
      h("div", { class: "row buttons" },
        h("button", { class: midi?.learnMode ? "on" : "", onclick: () => { if (midi) { midi.learnMode = !midi.learnMode; midi.learnTarget = null; app.changed(); } } }, t("Learn"))),
      ...bindings,
      h("p", { class: "hint" }, t("Unbound CCs: 1-8 delay sends, 9 feedback, 10-17 cutoffs.")),
    );
  },
};
