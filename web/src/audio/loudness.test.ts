import { test } from "node:test";
import assert from "node:assert/strict";
import { LoudnessMeter, integratedLoudness, kWeighting } from "./loudness.ts";

const sine = (rate: number, seconds: number, dbfs: number, hz = 1000) => {
  const n = Math.round(rate * seconds), a = 10 ** (dbfs / 20), x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = a * Math.sin((2 * Math.PI * hz * i) / rate);
  return x;
};
const near = (got: number | null, want: number, tol: number, msg: string) =>
  assert.ok(got !== null && Math.abs(got - want) <= tol, `${msg}: ${got} against ${want}`);

test("K-weighting at 48 kHz reproduces the published BS.1770 coefficients", () => {
  const [shelf, hp] = kWeighting(48000);
  const want = {
    sb: [1.53512485958697, -2.69169618940638, 1.19839281085285], sa: [1, -1.69065929318241, 0.73248077421585],
    hb: [1, -2, 1], ha: [1, -1.99004745483398, 0.99007225036621],
  };
  shelf.b.forEach((v, i) => near(v, want.sb[i], 1e-6, `shelf b${i}`));
  shelf.a.forEach((v, i) => near(v, want.sa[i], 1e-6, `shelf a${i}`));
  hp.b.forEach((v, i) => near(v, want.hb[i], 1e-6, `hp b${i}`));
  hp.a.forEach((v, i) => near(v, want.ha[i], 1e-6, `hp a${i}`));
});

test("EBU Tech 3341: a 1 kHz stereo sine reads its level, at 44.1, 48 and 96 kHz", () => {
  for (const rate of [44100, 48000, 96000]) {
    for (const db of [-23, -33, -20]) {
      const x = sine(rate, 20, db);
      near(integratedLoudness([x, x], rate), db, 0.1, `${rate} Hz, ${db} dBFS stereo`);
    }
    const x = sine(rate, 20, -20), z = new Float32Array(x.length);
    near(integratedLoudness([x, z], rate), -23, 0.1, `${rate} Hz, -20 dBFS on one channel`);
  }
});

test("EBU Tech 3341 gating: 20 s at -26, 20 s at -20, 20 s at -26 dBFS reads -23 LUFS", () => {
  const rate = 48000;
  const parts = [sine(rate, 20, -26), sine(rate, 20, -20), sine(rate, 20, -26)];
  const x = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { x.set(p, o); o += p.length; }
  near(integratedLoudness([x, x], rate), -23, 0.1, "gated");
  // Silence between programme does not drag integrated loudness down: the absolute gate removes it.
  const withGap = new Float32Array(x.length + rate * 10);
  withGap.set(x.subarray(0, rate * 20));
  withGap.set(x.subarray(rate * 20), rate * 30);
  near(integratedLoudness([withGap, withGap], rate), -23, 0.1, "silence gated out");
});

test("mono counts as a centred stereo signal, and silence reads nothing", () => {
  const rate = 48000, x = sine(rate, 10, -23);
  near(integratedLoudness([x], rate), integratedLoudness([x, x], rate)!, 1e-9, "mono equals duplicated stereo");
  const m = new LoudnessMeter(rate);
  const z = new Float32Array(rate * 5);
  m.push([z, z]);
  assert.equal(m.integrated(), null);
  assert.equal(m.momentary(), null);
  assert.equal(m.shortTerm(), null);
});

test("chunk boundaries do not change the result, and momentary and short-term follow the signal", () => {
  const rate = 48000, x = sine(rate, 12, -18);
  const whole = integratedLoudness([x, x], rate, 0, x.length, x.length);
  for (const chunk of [128, 1000, 4801]) near(integratedLoudness([x, x], rate, 0, x.length, chunk), whole!, 1e-9, `chunk ${chunk}`);
  const m = new LoudnessMeter(rate);
  m.push([x, x], 0, Math.round(rate * 0.35));
  assert.equal(m.momentary(), null, "before 400 ms");
  m.push([x, x], Math.round(rate * 0.35), x.length);
  near(m.momentary(), -18, 0.1, "momentary");
  near(m.shortTerm(), -18, 0.1, "short-term");
});
