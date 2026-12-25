// Dub bus pictures (PLAN.md §36.5): the echoes over two bars, and the signal path. Both are drawn
// from the song's settings. The echoes follow the delay's design: the main head repeats every
// division, each time scaled by feedback, and each extra tap reads the same tape, so it repeats
// with every main echo but never feeds back itself.
import { DELAY_DIVISIONS, G, GLOBAL_PARAMS } from "../contract.gen.ts";
import type { App } from "../app/app.ts";
import { formatValue } from "../model/music.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

const NS = "http://www.w3.org/2000/svg";
const S = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.append(el);
  return el;
};
const spec = (k: string) => GLOBAL_PARAMS.find((p) => p.key === k)!;
const fmt = (app: App, k: string) => formatValue(spec(k), app.song.globals[spec(k).index]);

/** Echo times (in beats) and gains of one head, out to `beats`. */
export function echoes(first: number, every: number, gain: number, feedback: number, beats: number): [number, number][] {
  const out: [number, number][] = [];
  let g = gain;
  for (let at = first; at <= beats + 1e-6 && Math.abs(g) > 0.01 && out.length < 64; at += every) { out.push([at, g]); g *= feedback; }
  return out;
}

export function echoGraph(app: App) {
  const W = 300, H = 96, PAD = 10, BEATS = 8;
  const svg = S("svg", { viewBox: `0 0 ${W} ${H}`, class: "g-svg echo" });
  const caption = h("p", { class: "g-note" });
  const el = h("div", { class: "g-card" }, h("div", { class: "g-title" }, t("Echoes over two bars")), svg, caption);
  const draw = () => {
    const gl = app.song.globals;
    const div = (id: number) => DELAY_DIVISIONS[Math.round(id)] ?? DELAY_DIVISIONS[0];
    const main = div(gl[G.delayDivision]).beats, fb = gl[G.delayFeedback];
    const X = (b: number) => PAD + (b / BEATS) * (W - 2 * PAD);
    const Y = (g: number) => H - PAD - Math.min(1.2, Math.abs(g)) / 1.2 * (H - 2 * PAD - 6);
    svg.replaceChildren();
    for (let b = 0; b <= BEATS; b++) S("line", { x1: X(b), x2: X(b), y1: PAD, y2: H - PAD, class: b % 4 ? "g-grid faint" : "g-grid" }, svg);
    const bar = (at: number, g: number, cls: string) => S("rect", { x: X(at) - 2.5, y: Y(g), width: 5, height: H - PAD - Y(g), rx: 1, class: cls }, svg);
    bar(0, 1, "g-hit");
    for (const [at, g] of echoes(main, main, 1, fb, BEATS)) bar(at, g, "g-echo main");
    const taps = [[G.delayTap2Division, G.delayTap2Gain, "tap2"], [G.delayTap3Division, G.delayTap3Gain, "tap3"]] as const;
    for (const [d, gIdx, cls] of taps) {
      const g = gl[gIdx];
      if (g > 0.001) for (const [at, gg] of echoes(div(gl[d]).beats, main, g, fb, BEATS)) bar(at, gg, `g-echo ${cls}`);
    }
    caption.textContent = t("Main head {div}, feedback {fb}. Taps: {t2} at {g2}, {t3} at {g3}. Tone {hp} to {lp} Hz.", {
      div: t(div(gl[G.delayDivision]).label), fb: fb.toFixed(2),
      t2: t(div(gl[G.delayTap2Division]).label), g2: gl[G.delayTap2Gain].toFixed(2),
      t3: t(div(gl[G.delayTap3Division]).label), g3: gl[G.delayTap3Gain].toFixed(2),
      hp: fmt(app, "delayHp"), lp: fmt(app, "delayLp"),
    });
  };
  draw();
  return { el, draw };
}

/**
 * A font size that fits text into a box: monospace Latin is about 0.6 em a character, and wide
 * (Japanese) characters about 1 em.
 */
function fit(text: string, w: number, max: number): number {
  let ems = 0;
  for (const c of text) ems += c.charCodeAt(0) > 0x2e80 ? 1 : 0.6;
  return Math.min(max, (w - 6) / Math.max(ems, 1));
}

/** The bus as boxes and wires. Clicking a box calls pick with its section. */
export function signalPath(app: App, pick: (section: string) => void) {
  const W = 340, H = 150;
  const svg = S("svg", { viewBox: `0 0 ${W} ${H}`, class: "g-svg path" });
  const el = h("div", { class: "g-card" }, h("div", { class: "g-title" }, t("Signal path")), svg,
    h("p", { class: "g-note" }, t("Click a box to go to its settings.")));
  const draw = () => {
    const gl = app.song.globals;
    svg.replaceChildren();
    const wire = (d: string, cls: string) => S("path", { d, class: `g-wire ${cls}` }, svg);
    wire("M62 75 H96", "dry"); wire("M62 75 C80 75 78 25 96 25", "dly"); wire("M62 75 C80 75 78 125 96 125", "rev");
    wire("M160 25 H190", "dly"); wire("M160 125 H190", "rev"); wire("M160 75 H272", "dry");
    wire("M222 40 V110", "dly dashed");
    wire("M254 25 C264 25 262 68 272 68", "dly"); wire("M254 125 C264 125 262 82 272 82", "rev");
    wire("M32 110 V90", "duck dashed");
    const box = (x: number, y: number, w: number, title: string, sub: string, cls: string, section: string) => {
      const g = S("g", { class: `g-box ${cls}`, role: "button", tabindex: 0 }, svg);
      S("rect", { x, y, width: w, height: 30, rx: 4 }, g);
      S("text", { x: x + w / 2, y: y + 13, "text-anchor": "middle", class: "g-box-t", "font-size": fit(title, w, 9.5) }, g).textContent = title;
      S("text", { x: x + w / 2, y: y + 24, "text-anchor": "middle", class: "g-box-s", "font-size": fit(sub, w, 8) }, g).textContent = sub;
      S("title", {}, g).textContent = t("Go to {name}", { name: title });
      g.addEventListener("click", () => pick(section));
      // Enter and Space act here and go no further: the tracker would take them as accept and play.
      g.addEventListener("keydown", (e) => {
        const k = (e as KeyboardEvent).key;
        if (k !== "Enter" && k !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        pick(section);
      });
      return g;
    };
    const duckCh = Math.round(gl[G.duckSource]);
    const duckName = duckCh < app.channels ? `${duckCh + 1} ${app.song.channels[duckCh]?.name ?? ""}` : t("none");
    box(2, 60, 60, t("channels"), t("{n} strips", { n: app.channels }), "ch", "mixer");
    box(2, 110, 60, t("ducker"), duckName, "duck", "duck");
    box(96, 10, 64, t("delay send"), t("per channel"), "dly", "mixer");
    box(96, 60, 64, t("dry"), gl[G.glueEnabled] ? t("glue on") : t("glue off"), "dry", "glue");
    box(96, 110, 64, t("reverb send"), t("per channel"), "rev", "mixer");
    box(190, 10, 64, t("tape delay"), `${t((DELAY_DIVISIONS[Math.round(gl[G.delayDivision])] ?? DELAY_DIVISIONS[0]).label)} · ${gl[G.delayFeedback].toFixed(2)}`, "dly", "delay");
    box(272, 60, 64, t("master"), gl[G.limiterEnabled] ? t("limiter on") : t("limiter off"), "out", "master");
    box(190, 110, 64, t("reverb"), gl[G.reverbModel] ? fmt(app, "reverbDecaySeconds") : t("legacy plate"), "rev", "reverb");
    S("text", { x: 226, y: 58, class: "g-box-s" }, svg).textContent = t("to reverb {v}", { v: gl[G.delayToReverb].toFixed(2) });
  };
  draw();
  return { el, draw };
}
