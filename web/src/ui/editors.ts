// Drawn sound editors: graphs above an instrument's knobs, with handles that drag
// the same params. Each graph is a preview worked out from the params with the engine's own
// formulas (engine/src/voice.rs, shaping.rs and membrane.rs), not a recording of the sound:
// - amp: a linear attack, then exp(-5t/decay) towards sustain, and exp(-6.9t/release) after the
//   note off. The note off is placed for the preview, and says where.
// - kick pitch: the offset pitchEnv × exp(-t/pitchDecay) in semitones, plus the bounce.
// - pitch envelope: pitchStart until pitchHold, then an exponential approach to pitchEnd with time
//   constant pitchTime, plus the bounce (0 until settleDelay, then towards pitchSettle).
// - stab filter: cutoff × 2^((filterEnv × exp(-t/filterDecay) + velocityToFilter + sweep) / 12),
//   for a hit at full velocity, where the sweep approaches filterSweep after filterSweepDelay,
//   held between 5 Hz and 0.45 of the sample rate. The response is the 12 dB state-variable
//   low-pass with k = 2 − 1.95 × res, or the 6 dB one-pole y += a(x − y), a = 1 − exp(−2π fc/sr).
import { INST_TYPE, INSTRUMENT_TYPES } from "../contract.gen.ts";
import type { App } from "../app/app.ts";
import { formatValue } from "../model/music.ts";
import type { Instrument } from "../model/song.ts";
import { getSample } from "../samples/library.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

const NS = "http://www.w3.org/2000/svg";
const S = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.append(el);
  return el;
};
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface GraphHost {
  /** The instrument's params now (it can be replaced by undo or a preset). */
  params: () => number[] | null;
  /** Set one param, through the same setter as its knob. */
  set: (index: number, v: number) => void;
  /** Start an undo step: called once, at the first change of a drag. */
  begin: () => void;
}

export interface Graph { el: HTMLElement; draw: () => void }

const W = 300, H = 120, PAD = 10;

/** The params of a type by key. */
function specs(type: number) {
  const ty = INSTRUMENT_TYPES.find((x) => x.id === type)!;
  return (key: string) => ty.params.find((p) => p.key === key);
}

/**
 * A draggable handle. The drag reports pointer positions in the graph's own units, from a scale
 * frozen when the drag starts, so the axes do not move under the pointer.
 */
function handle(svg: SVGSVGElement, host: GraphHost, colour: string, title: string,
  start: (x0: number, y0: number) => (x: number, y: number, fine: boolean) => void): SVGCircleElement {
  const c = S("circle", { r: 5, class: "g-handle", stroke: colour }, svg) as SVGCircleElement;
  S("title", {}, c).textContent = title;
  c.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    c.setPointerCapture(e.pointerId);
    const r = svg.getBoundingClientRect();
    // The press point, in graph units, so a drag can measure from where it began.
    const move = start(((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H);
    let begun = false;
    const gesture = new AbortController();
    c.addEventListener("pointermove", (m) => {
      if (!begun) { host.begin(); begun = true; }
      move(((m.clientX - r.left) / r.width) * W, ((m.clientY - r.top) / r.height) * H, m.shiftKey);
    }, { signal: gesture.signal });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) c.addEventListener(type, () => gesture.abort(), { signal: gesture.signal });
  });
  return c;
}

const place = (c: SVGCircleElement, x: number, y: number) => { c.setAttribute("cx", x.toFixed(1)); c.setAttribute("cy", y.toFixed(1)); };

function frame(title: string, note: string) {
  const svg = S("svg", { viewBox: `0 0 ${W} ${H}`, class: "g-svg" }) as SVGSVGElement;
  const caption = h("p", { class: "g-note" }, note);
  const el = h("div", { class: "g-card" }, h("div", { class: "g-title" }, title), svg, caption);
  const layer = S("g", {}, svg);
  return { svg, layer, caption, el };
}

function gridLines(layer: Element, xs: number[], ys: number[]) {
  for (const x of xs) S("line", { x1: x, x2: x, y1: PAD, y2: H - PAD, class: "g-grid" }, layer);
  for (const y of ys) S("line", { x1: PAD, x2: W - PAD, y1: y, y2: y, class: "g-grid" }, layer);
}

const ms = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`);

// ---------------------------------------------------------------- amp envelope

/** The amp level at time t (seconds) for a note released at off. */
export function ampLevel(t: number, a: number, d: number, s: number, r: number, off: number): number {
  const held = (x: number) => (x < a ? x / a : s + (1 - s) * Math.exp((-5 * (x - a)) / d));
  if (t <= off) return held(t);
  return held(off) * Math.exp((-6.9 * (t - off)) / r);
}

function ampGraph(type: number, host: GraphHost): Graph {
  const by = specs(type);
  const [A, D, Su, R] = ["attack", "decay", "sustain", "release"].map((k) => by(k)!);
  const tailLevel = by("tailLevel"), tailDecay = by("tailDecay");
  const f = frame(t("Amp envelope"), "");
  let scale: { T: number; off: number } | null = null;
  const view = (p: number[]) => {
    const a = p[A.index], d = p[D.index], r = p[R.index];
    // The preview's note off: after the decay has mostly settled, at least 150 ms in.
    const off = a + Math.max(0.15, Math.min(d * 1.2, 4));
    return { T: Math.min(16, off + r * 1.1), off };
  };
  const X = (s: { T: number }, x: number) => PAD + (x / s.T) * (W - 2 * PAD);
  const Y = (l: number) => H - PAD - l * (H - 2 * PAD);
  const tOf = (s: { T: number }, x: number) => ((x - PAD) / (W - 2 * PAD)) * s.T;
  const hA = handle(f.svg, host, "var(--c-vol)", t("attack: drag sideways"), () => {
    const s = scale ?? (scale = view(host.params()!));
    return (x) => host.set(A.index, clamp(tOf(s, x), A.min, A.max));
  });
  const hD = handle(f.svg, host, "var(--c-vol)", t("decay and sustain: drag sideways and up or down"), () => {
    const s = scale ?? (scale = view(host.params()!));
    return (x, y) => {
      const p = host.params()!;
      host.set(D.index, clamp(tOf(s, x) - p[A.index], D.min, D.max));
      host.set(Su.index, clamp((H - PAD - y) / (H - 2 * PAD), 0, 1));
    };
  });
  const hR = handle(f.svg, host, "var(--c-vol)", t("release: drag sideways"), () => {
    const s = scale ?? (scale = view(host.params()!));
    return (x) => host.set(R.index, clamp(tOf(s, x) - s.off, R.min, R.max));
  });
  for (const c of [hA, hD, hR]) c.addEventListener("pointerup", () => { scale = null; draw(); });
  const draw = () => {
    const p = host.params();
    if (!p) return;
    const s = scale ?? view(p);
    const a = p[A.index], d = p[D.index], su = p[Su.index], r = p[R.index];
    const L = tailLevel ? p[tailLevel.index] : 0, td = tailDecay ? p[tailDecay.index] : 1;
    f.layer.replaceChildren();
    gridLines(f.layer, [], [Y(0.5)]);
    let path = "";
    for (let i = 0; i <= 160; i++) {
      const x = (i / 160) * s.T;
      let l = ampLevel(x, a, d, su, r, s.off);
      if (L > 0) {
        // The kick's tail: its own decay from the end of the attack, released with the rest.
        const tail = x < a ? x / a : Math.exp(-(Math.min(x, s.off) - a) / td) * (x > s.off ? Math.exp((-6.9 * (x - s.off)) / r) : 1);
        l = (1 - L) * l + L * tail;
      }
      path += `${i ? "L" : "M"}${X(s, x).toFixed(1)} ${Y(l).toFixed(1)}`;
    }
    S("path", { d: `${path}L${X(s, s.T)} ${Y(0)}L${X(s, 0)} ${Y(0)}Z`, class: "g-fill amp" }, f.layer);
    S("path", { d: path, class: "g-line amp" }, f.layer);
    S("line", { x1: X(s, s.off), x2: X(s, s.off), y1: PAD, y2: H - PAD, class: "g-mark" }, f.layer);
    place(hA, X(s, a), Y(1));
    place(hD, X(s, a + d), Y(ampLevel(a + d, a, d, su, r, s.off)));
    place(hR, X(s, Math.min(s.T, s.off + r)), Y(ampLevel(s.off + r, a, d, su, r, s.off)));
    f.caption.textContent = t("Attack {a}, decay {d} to sustain {s}, release {r}. The dashed line is a note off at {off}, for the preview.",
      { a: ms(a), d: ms(d), s: su.toFixed(2), r: ms(r), off: ms(s.off) });
  };
  draw();
  return { el: f.el, draw };
}

// ---------------------------------------------------------------- pitch

/** The bounce stage: 0 until delay, then towards settle with time constant time. */
const bounce = (x: number, settle: number, delay: number, time: number) => (x <= delay || !settle ? 0 : settle * (1 - Math.exp(-(x - delay) / time)));

function pitchGraph(type: number, host: GraphHost): Graph {
  const by = specs(type);
  const kick = type === INST_TYPE.kick;
  const settle = by("pitchSettle"), sDelay = by("settleDelay"), sTime = by("settleTime");
  const f = frame(kick ? t("Pitch drop") : t("Pitch envelope"), "");
  const env = by("pitchEnv"), pDecay = by("pitchDecay");
  const start = by("pitchStart"), end = by("pitchEnd"), hold = by("pitchHold"), time = by("pitchTime");
  let scale: { T: number; lo: number; hi: number } | null = null;
  const offsetAt = (p: number[], x: number) => {
    const b = settle ? bounce(x, p[settle.index], p[sDelay!.index], p[sTime!.index]) : 0;
    if (kick) return p[env!.index] * Math.exp(-x / p[pDecay!.index]) + b;
    const s0 = p[start!.index], e0 = p[end!.index], hh = p[hold!.index], tt = p[time!.index];
    return (x <= hh || s0 === e0 ? s0 : e0 + (s0 - e0) * Math.exp(-(x - hh) / tt)) + b;
  };
  const view = (p: number[]) => {
    const T = kick ? clamp(p[pDecay!.index] * 6, 0.05, 2)
      : clamp(Math.max(p[hold!.index] + p[time!.index] * 4, settle ? p[sDelay!.index] + p[sTime!.index] * 3 : 0, 0.1), 0.1, 8);
    let lo = 0, hi = 0;
    for (let i = 0; i <= 60; i++) { const v = offsetAt(p, (i / 60) * T); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (kick) { lo = Math.min(lo, -2); hi = Math.max(hi, 12); } else { lo = Math.min(lo, -12); hi = Math.max(hi, 12); }
    return { T, lo, hi };
  };
  const X = (s: { T: number }, x: number) => PAD + (x / s.T) * (W - 2 * PAD);
  const Y = (s: { lo: number; hi: number }, v: number) => H - PAD - ((v - s.lo) / (s.hi - s.lo)) * (H - 2 * PAD);
  const tOf = (s: { T: number }, x: number) => ((x - PAD) / (W - 2 * PAD)) * s.T;
  const vOf = (s: { lo: number; hi: number }, y: number) => s.lo + ((H - PAD - y) / (H - 2 * PAD)) * (s.hi - s.lo);
  const freeze = () => scale ?? (scale = view(host.params()!));
  const handles: [SVGCircleElement, (p: number[], s: NonNullable<typeof scale>) => [number, number]][] = [];
  const add = (title: string, at: (p: number[], s: NonNullable<typeof scale>) => [number, number], drag: (s: NonNullable<typeof scale>) => (x: number, y: number) => void) => {
    const c = handle(f.svg, host, "var(--c-inst)", title, () => drag(freeze()));
    c.addEventListener("pointerup", () => { scale = null; draw(); });
    handles.push([c, at]);
  };
  if (kick) {
    add(t("pitch drop: drag up or down"), (p, s) => [X(s, 0), Y(s, offsetAt(p, 0))], (s) => (_, y) => host.set(env!.index, clamp(vOf(s, y), env!.min, env!.max)));
    add(t("pitch decay: drag sideways"), (p, s) => [X(s, p[pDecay!.index]), Y(s, offsetAt(p, p[pDecay!.index]))],
      (s) => (x) => host.set(pDecay!.index, clamp(tOf(s, x), pDecay!.min, pDecay!.max)));
  } else {
    add(t("start: drag up or down"), (p, s) => [X(s, 0), Y(s, p[start!.index])], (s) => (_, y) => host.set(start!.index, clamp(Math.round(vOf(s, y) * 2) / 2, start!.min, start!.max)));
    add(t("hold: drag sideways"), (p, s) => [X(s, p[hold!.index]), Y(s, p[start!.index])], (s) => (x) => host.set(hold!.index, clamp(tOf(s, x), hold!.min, hold!.max)));
    add(t("time: drag sideways"), (p, s) => { const x = p[hold!.index] + p[time!.index]; return [X(s, x), Y(s, offsetAt(p, x))]; },
      (s) => (x) => { const p = host.params()!; host.set(time!.index, clamp(tOf(s, x) - p[hold!.index], time!.min, time!.max)); });
    add(t("end: drag up or down"), (p, s) => [W - PAD, Y(s, p[end!.index])], (s) => (_, y) => host.set(end!.index, clamp(Math.round(vOf(s, y) * 2) / 2, end!.min, end!.max)));
  }
  const draw = () => {
    const p = host.params();
    if (!p) return;
    const s = scale ?? view(p);
    f.layer.replaceChildren();
    gridLines(f.layer, [], [Y(s, 0)]);
    for (const st of [12, -12, 24]) if (st > s.lo && st < s.hi) S("line", { x1: PAD, x2: W - PAD, y1: Y(s, st), y2: Y(s, st), class: "g-grid faint" }, f.layer);
    let path = "";
    for (let i = 0; i <= 160; i++) { const x = (i / 160) * s.T; path += `${i ? "L" : "M"}${X(s, x).toFixed(1)} ${Y(s, offsetAt(p, x)).toFixed(1)}`; }
    S("path", { d: path, class: "g-line pitch" }, f.layer);
    for (const [c, at] of handles) { const [x, y] = at(p, s); place(c, x, y); }
    f.caption.textContent = kick
      ? t("Starts {st} semitones up and falls with a {d} time constant. The grid lines are octaves.", { st: p[env!.index].toFixed(1), d: ms(p[pDecay!.index]) })
      : t("From {s} to {e} semitones: held {h}, then a {tt} time constant. The grid lines are octaves.",
        { s: p[start!.index].toFixed(1), e: p[end!.index].toFixed(1), h: ms(p[hold!.index]), tt: ms(p[time!.index]) });
  };
  draw();
  return { el: f.el, draw };
}

// ---------------------------------------------------------------- stab filter

function filterGraphs(type: number, host: GraphHost, rate: () => number): Graph[] {
  const by = specs(type);
  const [cut, res, envAmt, envDec, sweep, sDelay, sTime, slope, vel] = ["filterCutoff", "filterRes", "filterEnv", "filterDecay", "filterSweep", "filterSweepDelay", "filterSweepTime", "filterSlope", "velocityToFilter"].map((k) => by(k)!);
  /** The engine's cutoff for an offset in semitones from the base. */
  const cutoffAt = (p: number[], st: number) => clamp(p[cut.index] * Math.pow(2, st / 12), 5, 0.45 * rate());
  const LO = 30, HI = 18000;
  const fy = (hz: number) => H - PAD - (Math.log(clamp(hz, LO, HI) / LO) / Math.log(HI / LO)) * (H - 2 * PAD);
  const hzOf = (y: number) => LO * Math.pow(HI / LO, (H - PAD - y) / (H - 2 * PAD));
  // Offset in semitones at time x after a hit at full velocity (volume 64).
  const semis = (p: number[], x: number) => {
    let st = p[envAmt.index] * Math.exp(-x / p[envDec.index]) + p[vel.index];
    const el = x - p[sDelay.index];
    if (p[sweep.index] && el > 0) st += (1 - Math.exp(-el / p[sTime.index])) * p[sweep.index];
    return st;
  };
  // Cutoff over time
  const a = frame(t("Filter over time"), "");
  let scale: { T: number } | null = null;
  const view = (p: number[]) => ({ T: clamp(Math.max(p[envDec.index] * 5, p[sweep.index] ? p[sDelay.index] + p[sTime.index] * 4 : 0, 0.2), 0.2, 10) });
  const X = (s: { T: number }, x: number) => PAD + (x / s.T) * (W - 2 * PAD);
  const tOf = (s: { T: number }, x: number) => ((x - PAD) / (W - 2 * PAD)) * s.T;
  const freeze = () => scale ?? (scale = view(host.params()!));
  const hPeak = handle(a.svg, host, "var(--accent)", t("envelope amount: drag up or down"), () => (_x, y) => {
    const p = host.params()!;
    host.set(envAmt.index, clamp(12 * Math.log2(hzOf(y) / p[cut.index]) - p[vel.index], envAmt.min, envAmt.max));
  });
  const hDec = handle(a.svg, host, "var(--accent)", t("envelope decay: drag sideways"), () => { const s = freeze(); return (x) => host.set(envDec.index, clamp(tOf(s, x), envDec.min, envDec.max)); });
  const hSweep = handle(a.svg, host, "var(--accent2)", t("sweep: drag up or down for its target, sideways for its delay"), () => {
    const s = freeze();
    return (x, y) => {
      const p = host.params()!;
      host.set(sweep.index, clamp(Math.round(12 * Math.log2(hzOf(y) / p[cut.index]) - p[vel.index]), sweep.min, sweep.max));
      host.set(sDelay.index, clamp(tOf(s, x), sDelay.min, sDelay.max));
    };
  });
  for (const c of [hPeak, hDec, hSweep]) c.addEventListener("pointerup", () => { scale = null; drawA(); });
  const drawA = () => {
    const p = host.params();
    if (!p) return;
    const s = scale ?? view(p);
    a.layer.replaceChildren();
    gridLines(a.layer, [], [100, 1000, 10000].map(fy));
    let path = "";
    for (let i = 0; i <= 160; i++) { const x = (i / 160) * s.T; path += `${i ? "L" : "M"}${X(s, x).toFixed(1)} ${fy(cutoffAt(p, semis(p, x))).toFixed(1)}`; }
    S("line", { x1: PAD, x2: W - PAD, y1: fy(p[cut.index]), y2: fy(p[cut.index]), class: "g-mark" }, a.layer);
    S("path", { d: path, class: "g-line filter" }, a.layer);
    place(hPeak, X(s, 0), fy(cutoffAt(p, semis(p, 0))));
    place(hDec, X(s, p[envDec.index]), fy(cutoffAt(p, semis(p, p[envDec.index]))));
    place(hSweep, X(s, p[sDelay.index]), fy(cutoffAt(p, p[sweep.index] + p[vel.index])));
    a.caption.textContent = t("The cutoff after a hit at full velocity: up {env} semitones, falling with a {dec} time constant. The dashed line is the base cutoff.",
      { env: p[envAmt.index].toFixed(0), dec: ms(p[envDec.index]) }) +
      (p[vel.index] ? " " + t("Velocity adds {st} semitones.", { st: p[vel.index].toFixed(0) }) : "") +
      (p[sweep.index] ? " " + t("The sweep moves it {st} semitones after {d}.", { st: p[sweep.index].toFixed(0), d: ms(p[sDelay.index]) }) : "");
  };
  // Response at the base cutoff
  const b = frame(t("Filter response"), "");
  const FX = (hz: number) => PAD + (Math.log(hz / 20) / Math.log(20000 / 20)) * (W - 2 * PAD);
  const DB = (db: number) => PAD + ((18 - db) / 54) * (H - 2 * PAD);
  const hzAtX = (x: number) => 20 * Math.pow(1000, (x - PAD) / (W - 2 * PAD));
  const gain = (hz: number, fc: number, r: number, six: boolean) => {
    const sr = rate();
    fc = clamp(fc, 5, 0.45 * sr);
    if (six) {
      // The engine's one-pole: |a / (1 − (1 − a) e^−jw)|.
      const a = 1 - Math.exp((-2 * Math.PI * fc) / sr), w = (2 * Math.PI * Math.min(hz, 0.499 * sr)) / sr, b = 1 - a;
      return a / Math.sqrt(1 - 2 * b * Math.cos(w) + b * b);
    }
    // The state-variable filter is the bilinear transform of the analogue one, so its response is
    // the analogue response at the prewarped frequency.
    const w = Math.tan((Math.PI * Math.min(hz, 0.499 * sr)) / sr) / Math.tan((Math.PI * fc) / sr);
    const k = 2 - 1.95 * clamp(r, 0, 0.99);
    return 1 / Math.sqrt((1 - w * w) ** 2 + (k * w) ** 2);
  };
  // Sideways sets the cutoff. Up and down move the resonance from where it was, so a sideways drag
  // leaves it alone, and the 6 dB slope, which has none, never changes it.
  const hCut = handle(b.svg, host, "var(--accent)", t("cutoff: drag sideways. Resonance: drag up or down."), (_x0, y0) => {
    const p0 = host.params()!, r0 = p0[res.index], six = slope && p0[slope.index] === 1;
    return (x, y) => {
      host.set(cut.index, clamp(hzAtX(x), cut.min, cut.max));
      if (!six) host.set(res.index, clamp(r0 + ((y0 - y) / (H - 2 * PAD)) * (res.max - res.min), res.min, res.max));
    };
  });
  const drawB = () => {
    const p = host.params();
    if (!p) return;
    const six = slope && p[slope.index] === 1;
    b.layer.replaceChildren();
    gridLines(b.layer, [100, 1000, 10000].map(FX), [DB(0), DB(-24)]);
    let path = "";
    for (let i = 0; i <= 160; i++) {
      const hz = 20 * Math.pow(1000, i / 160);
      path += `${i ? "L" : "M"}${FX(hz).toFixed(1)} ${clamp(DB(20 * Math.log10(gain(hz, p[cut.index], p[res.index], six))), PAD, H - PAD).toFixed(1)}`;
    }
    S("path", { d: path, class: "g-line filter" }, b.layer);
    const k = 2 - 1.95 * clamp(p[res.index], 0, 0.99);
    place(hCut, FX(p[cut.index]), clamp(DB(six ? -3 : 20 * Math.log10(1 / k)), PAD, H - PAD));
    b.caption.textContent = six
      ? t("6 dB/oct at {hz} Hz. This slope ignores resonance.", { hz: formatValue(cut, p[cut.index]) })
      : t("12 dB/oct at {hz} Hz, resonance {r}.", { hz: formatValue(cut, p[cut.index]), r: p[res.index].toFixed(2) });
  };
  drawA(); drawB();
  return [{ el: a.el, draw: drawA }, { el: b.el, draw: drawB }];
}

// ---------------------------------------------------------------- sampler

/** Min and max per column of each sample, by its hash, computed once. */
const peaksCache = new Map<string, Promise<Float32Array | null>>();
const COLS = 300;

function peaks(hash: string): Promise<Float32Array | null> {
  let got = peaksCache.get(hash);
  if (!got) {
    got = getSample(hash).then((rec) => {
      if (!rec) return null;
      const out = new Float32Array(COLS * 2), ch = rec.channels, frames = rec.frames;
      for (let c = 0; c < COLS; c++) {
        let lo = 0, hi = 0;
        const f0 = Math.floor((c / COLS) * frames), f1 = Math.max(f0 + 1, Math.floor(((c + 1) / COLS) * frames));
        // A long sample is read with a stride: enough for a picture, and quick.
        const step = Math.max(1, Math.floor((f1 - f0) / 256));
        for (let f = f0; f < f1; f += step) for (let k = 0; k < ch; k++) { const v = rec.data[f * ch + k]; if (v < lo) lo = v; if (v > hi) hi = v; }
        out[c * 2] = lo; out[c * 2 + 1] = hi;
      }
      return out;
    }).catch(() => null);
    peaksCache.set(hash, got);
  }
  return got;
}

function samplerGraph(app: App, host: GraphHost, slotOf: () => Instrument | null): Graph {
  const by = specs(INST_TYPE.sampler);
  const [sample, start, end, loop, lStart, lEnd, slices] = ["sample", "start", "end", "loop", "loopStart", "loopEnd", "slices"].map((k) => by(k)!);
  const f = frame(t("Sample"), "");
  const X = (frac: number) => PAD + frac * (W - 2 * PAD);
  // Loop points are fractions of the sample or, with slices, of each slice. The handles sit on the first slice.
  const slicing = () => Math.round(host.params()![slices.index]);
  const loopBase = (k = 0) => { const p = host.params()!, n = slicing(), w = (p[end.index] - p[start.index]) / Math.max(1, n); return n > 0 ? { at: p[start.index] + k * w, w } : { at: 0, w: 1 }; };
  const loopFrac = (x: number) => { const { at, w } = loopBase(); return clamp((fracOf(x) - at) / Math.max(w, 1e-6), 0, 1); };
  const fracOf = (x: number) => clamp((x - PAD) / (W - 2 * PAD), 0, 1);
  const hStart = handle(f.svg, host, "var(--accent)", t("region start: drag sideways"), () => (x) => host.set(start.index, Math.min(fracOf(x), host.params()![end.index] - 0.001)));
  const hEnd = handle(f.svg, host, "var(--accent)", t("region end: drag sideways"), () => (x) => host.set(end.index, Math.max(fracOf(x), host.params()![start.index] + 0.001)));
  const hLs = handle(f.svg, host, "var(--c-vol)", t("loop start: drag sideways"), () => (x) => host.set(lStart.index, loopFrac(x)));
  const hLe = handle(f.svg, host, "var(--c-vol)", t("loop end: drag sideways"), () => (x) => host.set(lEnd.index, loopFrac(x)));
  let wave: Float32Array | null = null, waveHash = "";
  const draw = () => {
    const p = host.params();
    if (!p || !slotOf()) return;
    const slot = Math.round(p[sample.index]);
    const ref = app.song.samples.find((r) => r.slot === slot);
    if (ref && ref.hash !== waveHash) {
      waveHash = ref.hash;
      wave = null;
      // A result for a sample that is no longer chosen is dropped.
      void peaks(ref.hash).then((pk) => { if (waveHash === ref.hash) { wave = pk; draw(); } });
    }
    if (!ref) { waveHash = ""; wave = null; }
    f.layer.replaceChildren();
    const mid = H / 2;
    S("rect", { x: X(p[start.index]), y: PAD, width: Math.max(0, X(p[end.index]) - X(p[start.index])), height: H - 2 * PAD, class: "g-region" }, f.layer);
    if (wave) {
      let d = "";
      for (let c = 0; c < COLS; c++) {
        const x = X(c / COLS), lo = wave[c * 2], hi = wave[c * 2 + 1];
        d += `M${x.toFixed(1)} ${(mid - hi * (mid - PAD)).toFixed(1)}V${(mid - lo * (mid - PAD) + 0.5).toFixed(1)}`;
      }
      S("path", { d, class: "g-wave" }, f.layer);
    } else {
      S("text", { x: W / 2, y: mid, class: "g-empty", "text-anchor": "middle" }, f.layer).textContent = ref ? t("Loading the sample…") : t("No sample in this slot. Import one in the Samples tab.");
    }
    const n = Math.round(p[slices.index]);
    if (n > 1) for (let i = 1; i < n; i++) { const x = X(p[start.index] + ((p[end.index] - p[start.index]) * i) / n); S("line", { x1: x, x2: x, y1: PAD, y2: H - PAD, class: "g-slice" }, f.layer); }
    const looping = Math.round(p[loop.index]) !== 0;
    const loopX = (frac: number, k = 0) => { const { at, w } = loopBase(k); return X(at + frac * w); };
    if (looping) for (let k = 0; k < Math.max(1, n); k++) {
      const x = loopX(p[lStart.index], k);
      S("rect", { x, y: PAD - 4, width: Math.max(1, loopX(p[lEnd.index], k) - x), height: 4, class: "g-loop" }, f.layer);
    }
    for (const x of [p[start.index], p[end.index]]) S("line", { x1: X(x), x2: X(x), y1: PAD, y2: H - PAD, class: "g-edge" }, f.layer);
    place(hStart, X(p[start.index]), H - PAD);
    place(hEnd, X(p[end.index]), H - PAD);
    hLs.style.display = hLe.style.display = looping ? "" : "none";
    place(hLs, loopX(p[lStart.index]), PAD - 2);
    place(hLe, loopX(p[lEnd.index]), PAD - 2);
    f.caption.textContent = ref
      ? t("{name}: playing {a} to {b} of the sample.", { name: ref.name, a: `${Math.round(p[start.index] * 100)}%`, b: `${Math.round(p[end.index] * 100)}%` }) +
        (n > 1 ? " " + t("{n} slices.", { n }) : "")
      : "";
  };
  draw();
  return { el: f.el, draw };
}

// ---------------------------------------------------------------- the set for one instrument

/** The graphs for an instrument's type, in the order they show above its knobs. */
export function instrumentGraphs(app: App, ins: Instrument, host: GraphHost, slotOf: () => Instrument | null): Graph[] {
  const out: Graph[] = [ampGraph(ins.type, host)];
  if (ins.type === INST_TYPE.kick || ins.type === INST_TYPE.sub || ins.type === INST_TYPE.stab || ins.type === INST_TYPE.membrane) out.push(pitchGraph(ins.type, host));
  if (ins.type === INST_TYPE.stab) out.push(...filterGraphs(ins.type, host, () => app.engine?.ctx.sampleRate ?? 48000));
  if (ins.type === INST_TYPE.sampler) out.unshift(samplerGraph(app, host, slotOf));
  return out;
}
