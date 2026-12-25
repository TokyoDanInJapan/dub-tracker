// The top bar's spectrum and stereo meter (PLAN.md §36.6). The spectrum comes from an AnalyserNode
// on the engine's output, on the main thread, so the audio thread does no extra work. Both draw in
// their own animation frames only while the song plays and the page is visible.
import type { App } from "../app/app.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

const SPEC_W = 132, METER_W = 96, H = 26, BARS = 28;
const FLOOR_DB = -48;

export class TopMeters {
  readonly el: HTMLElement;
  private spec = h("canvas", { class: "top-spec", title: t("Spectrum of the output, 30 Hz to 16 kHz") });
  private meter = h("canvas", { class: "top-meter", title: t("Output level, left and right, with peak hold (−48 to 0 dB)") });
  private analyser: AnalyserNode | null = null;
  private source: AudioNode | null = null;
  private data = new Float32Array(0);
  private bands: [number, number][] = [];
  private shown = new Float32Array(BARS);
  private level = [0, 0];
  private hold = [0, 0];
  private heldAt = [0, 0];
  private frame = 0;
  private app: App;

  constructor(app: App) {
    this.app = app;
    this.el = h("div", { class: "top-meters" }, this.spec, this.meter);
    for (const [c, w] of [[this.spec, SPEC_W], [this.meter, METER_W]] as const) {
      const dpr = window.devicePixelRatio || 1;
      c.width = w * dpr; c.height = H * dpr;
      c.style.width = `${w}px`; c.style.height = `${H}px`;
    }
    app.subscribe(() => this.wake());
    document.addEventListener("visibilitychange", () => this.wake());
    requestAnimationFrame(() => this.draw());
  }

  /** Disconnect the analyser, so it costs nothing while stopped. */
  private detach() {
    try { if (this.source && this.analyser) this.source.disconnect(this.analyser); } catch { /* already gone */ }
    this.source = null;
    this.analyser = null;
  }

  /** Connect to the current engine's output, again after a restart. */
  private attach() {
    const eng = this.app.engine;
    const out = eng?.output ?? null;
    if (out === this.source) return;
    this.detach();
    if (!eng || !out) return;
    this.source = out;
    // Each connection gets a fresh analyser: a restarted engine has a new context.
    const a = eng.ctx.createAnalyser();
    a.fftSize = 2048;
    a.smoothingTimeConstant = 0.6;
    out.connect(a);
    this.analyser = a;
    this.data = new Float32Array(a.frequencyBinCount);
    // Log-spaced bands from 30 Hz to 16 kHz.
    const hz = eng.ctx.sampleRate / a.fftSize;
    this.bands = Array.from({ length: BARS }, (_, i) => {
      const f0 = 30 * Math.pow(16000 / 30, i / BARS), f1 = 30 * Math.pow(16000 / 30, (i + 1) / BARS);
      return [Math.max(1, Math.floor(f0 / hz)), Math.max(1, Math.ceil(f1 / hz))];
    });
  }

  private wake() {
    if (!this.frame && this.app.status?.playing && !document.hidden) this.frame = requestAnimationFrame(() => this.tick());
  }

  private tick() {
    this.frame = 0;
    this.draw();
    // Keep going while playing, and a little after, so the display falls back to rest.
    if (!document.hidden && (this.app.status?.playing || this.shown.some((x) => x > 0.01) || this.level.some((x) => x > 0.01))) {
      this.frame = requestAnimationFrame(() => this.tick());
    }
  }

  private draw() {
    if (this.app.status?.playing && !document.hidden) this.attach(); else this.detach();
    const cs = getComputedStyle(document.documentElement);
    const v = (n: string) => cs.getPropertyValue(n).trim();
    const dpr = window.devicePixelRatio || 1;
    const playing = !!this.app.status?.playing;

    // Spectrum
    const g = this.spec.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, SPEC_W, H);
    if (this.analyser && playing) this.analyser.getFloatFrequencyData(this.data);
    const bw = SPEC_W / BARS;
    for (let i = 0; i < BARS; i++) {
      let target = 0;
      if (this.analyser && playing) {
        const [a, b] = this.bands[i];
        let peak = -Infinity;
        for (let k = a; k <= b && k < this.data.length; k++) peak = Math.max(peak, this.data[k]);
        // About +3 dB per octave of tilt, so a mix reads flat-ish, as analysers for music do.
        target = Math.max(0, Math.min(1, (peak + 3 * Math.log2(1 + i / 3) + 80) / 70));
      }
      this.shown[i] = Math.max(target, this.shown[i] - 0.05);
      const hh = this.shown[i] * (H - 2);
      g.fillStyle = i < BARS * 0.25 ? v("--accent") : i < BARS * 0.7 ? v("--accent2") : v("--c-inst");
      g.fillRect(i * bw + 0.5, H - hh, bw - 1, hh);
    }

    // Stereo meter: two bars, a dB scale and a peak hold each.
    const m = this.meter.getContext("2d")!;
    m.setTransform(dpr, 0, 0, dpr, 0, 0);
    m.clearRect(0, 0, METER_W, H);
    const st = this.app.status, now = performance.now();
    const pos = (x: number) => Math.max(0, Math.min(1, (20 * Math.log10(Math.max(x, 1e-6)) - FLOOR_DB) / -FLOOR_DB));
    for (let c = 0; c < 2; c++) {
      const p = playing ? pos(st?.masterPeak[c] ?? 0) : 0;
      this.level[c] = Math.max(p, this.level[c] - 0.03);
      if (p >= this.hold[c] || now - this.heldAt[c] > 1500) { this.hold[c] = p; this.heldAt[c] = now; }
      const y = 4 + c * 8;
      m.fillStyle = v("--bg3"); m.fillRect(0, y, METER_W, 6);
      const grad = m.createLinearGradient(0, 0, METER_W, 0);
      grad.addColorStop(0, v("--c-vol")); grad.addColorStop(0.75, v("--c-vol")); grad.addColorStop(0.88, v("--accent2")); grad.addColorStop(1, v("--rec"));
      m.fillStyle = grad; m.fillRect(0, y, this.level[c] * METER_W, 6);
      if (this.hold[c] > 0.001) { m.fillStyle = v("--text"); m.fillRect(Math.min(METER_W - 2, this.hold[c] * METER_W), y, 2, 6); }
    }
    m.fillStyle = v("--muted");
    for (const db of [-36, -24, -12, -6, 0]) m.fillRect(((db - FLOOR_DB) / -FLOOR_DB) * (METER_W - 1), 20, 1, 4);
  }
}
