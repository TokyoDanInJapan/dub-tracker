// The Dub bus panel: delay, reverb, ducking, glue and the master.
import { G, DELAY_DIVISIONS, GLOBAL_PARAMS } from "../../contract.gen.ts";
import { globalParamId } from "../../audio/engine.ts";
import { h, paramControl } from "../dom.ts";
import { echoGraph, signalPath } from "../dubViews.ts";
import { t } from "../i18n.ts";
import type { Panel } from "./common.ts";

export const dubPanel: Panel = {
  id: "dub", title: t("Dub bus"),
  sig: (app) => `dub:${app.song.globals[G.duckRouting]}:${app.song.globals[G.reverbModel]}:${app.song.channels.map((c) => c.name).join()}`,
  build(app) {
    const ctl = (k: string, enumLabels?: readonly string[], enumValues?: readonly number[]) => {
      const p = GLOBAL_PARAMS.find((x) => x.key === k)!;
      return paramControl({
        spec: p, enumLabels, enumValues, paramId: globalParamId(p.index),
        get: () => app.song.globals[p.index],
        begin: () => app.snapshot(),
        set: (v) => { app.song.globals[p.index] = v; app.baseEdited(globalParamId(p.index)); app.sync(); dubRedraw(); },
      });
    };
    // The duck source is one of the song's channels, or none (64).
    const duck = GLOBAL_PARAMS.find((x) => x.key === "duckSource")!;
    const chNames = Array.from({ length: duck.max + 1 }, (_, i) => (i === duck.max ? t("none") : `${i + 1} ${app.song.channels[i]?.name ?? ""}`));
    const duckValues = [...app.song.channels.map((_, i) => i), duck.max];
    const divisions = DELAY_DIVISIONS.map((d) => t(d.label));
    // Pictures of the bus (PLAN.md §36.5). They redraw as its settings move.
    const echo = echoGraph(app);
    let body: HTMLElement;
    const path = signalPath(app, (section) => {
      if (section === "mixer") { app.view = "mixer"; app.changed(); return; }
      body.querySelector<HTMLElement>(`[data-section="${section}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    const redraw = () => { echo.draw(); path.draw(); };
    const sec = (key: string, title: string) => h("h4", { "data-section": key }, title);
    body = h("div", { class: "panel-body" },
      h("div", { class: "graphs" }, path.el, echo.el),
      sec("delay", t("Tape delay")),
      ctl("delayDivision", divisions), ctl("delayTimeMode", [t("crossfade"), t("tape bend")]),
      ctl("delayFeedback"), ctl("delayHp"), ctl("delayLp"), ctl("delayWow"), ctl("delayFlutter"), ctl("delayDrive"),
      ctl("delayCrossfeed"),
      ctl("delayReturn"), ctl("delayToReverb"), ctl("delayEqHz"), ctl("delayEqDb"),
      h("h4", {}, t("Delay taps")),
      h("p", { class: "hint" }, t("Extra read heads on the same tape. They repeat with each echo, and never feed back.")),
      ctl("delayTap2Division", divisions), ctl("delayTap2Gain"),
      ctl("delayTap3Division", divisions), ctl("delayTap3Gain"),
      sec("reverb", t("Reverb")),
      ctl("reverbModel", [t("legacy plate"), t("calibrated plate")]),
      ...(app.song.globals[G.reverbModel]
        ? [ctl("reverbDecaySeconds"), ctl("reverbDampingHz"), ctl("reverbDiffusion"), ctl("reverbModDepthMs"), ctl("reverbModRateHz")]
        : [ctl("reverbDecay"), ctl("reverbDamping")]),
      ctl("reverbPredelay"), ctl("reverbHp"), ctl("reverbReturn"),
      ctl("reverbEqHz"), ctl("reverbEqDb"),
      h("h4", {}, t("Return width")),
      h("p", { class: "hint" }, t("Side level below and above the split. 1 leaves a return as it is, and 0 makes that band mono.")),
      ctl("returnWidthSplitHz"), ctl("delayWidthLow"), ctl("delayWidthHigh"), ctl("reverbWidthLow"), ctl("reverbWidthHigh"),
      sec("duck", t("Sidechain duck")),
      ctl("duckSource", chNames, duckValues), ctl("duckDepth"), ctl("duckAttack"), ctl("duckRelease"),
      ctl("duckRouting", [t("linked"), t("independent")]),
      ...(app.song.globals[G.duckRouting] ? [ctl("delayDuckAmount"), ctl("reverbDuckAmount")] : [ctl("duckReturns")]),
      sec("glue", t("Glue")),
      h("p", { class: "hint" }, t("A gentle bus compressor before the master drive. The detector ignores the lows below its high-pass, so the kick does not pump the whole mix. There is no makeup gain.")),
      ctl("glueEnabled"), ctl("glueThresholdDb"), ctl("glueRatio"), ctl("glueAttackMs"), ctl("glueReleaseMs"), ctl("glueDetectorHpHz"),
      sec("master", t("Master")),
      ctl("masterGain"), ctl("masterDrive"), ctl("outputTrim"),
      h("p", { class: "hint" }, t("Oversampling runs the channel and master drive at twice the rate, so high drive on bright sounds does not alias. It adds about 1 ms of latency and takes effect the next time playback starts.")),
      ctl("driveOversampling"),
      h("h4", {}, t("Safety limiter")),
      h("p", { class: "hint" }, t("Holds every sample under the ceiling, with 5 ms of lookahead. Turning it on or off takes effect the next time playback starts.")),
      ctl("limiterEnabled"), ctl("limiterCeilingDb"), ctl("limiterReleaseMs"),
    );
    dubRedraw = redraw;
    return body;
  },
};

/** Redraws the Dub bus pictures after one of its controls moves. */
let dubRedraw = () => {};
