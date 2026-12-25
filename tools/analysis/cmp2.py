"""Compare a demo with a reference over the same bar range: third-octave levels (relative to the
loudest band), band power shares, side/mid per band, RMS, crest and centroid.
Usage: cmp2.py REF DEMO REF_BPM REF_DOWN DEMO_BPM DEMO_DOWN BAR0 BAR1 [--fine] (bars BAR0 to BAR1 - 1)
A DOWN may be written T@B: bar B is at T seconds. A render cut to start at bar 61 (demo-stem.ts
FROM TO) has DEMO_DOWN 0@61, and compares with the reference over the same bar numbers."""
import sys, numpy as np
SR = 22050
ref, demo = sys.argv[1], sys.argv[2]
bpm_r, down_r, bpm_d, down_d = float(sys.argv[3]), sys.argv[4], float(sys.argv[5]), sys.argv[6]
b0, b1 = int(sys.argv[7]), int(sys.argv[8])
# --fine prints the third-octave levels and differences to 0.1 dB, so small moves are not hidden.
fine = "--fine" in sys.argv[9:]
q = ".1f" if fine else ".0f"
def load(p, bpm, down):
    x = np.fromfile(p, np.float32).reshape(-1, 2); bar = 240 / bpm
    t, _, b = down.partition("@"); d = float(t) - (int(b) - 1) * bar if b else float(t)
    s, e = int((d + (b0 - 1) * bar) * SR), int((d + (b1 - 1) * bar) * SR)
    if s < 0 or e > len(x):
        sys.exit(f"cmp2.py: bars {b0}-{b1 - 1} of {p} run from {s / SR:.1f} to {e / SR:.1f} s, outside the file (0 to {len(x) / SR:.1f} s)")
    return x[s:e]
def stats(x):
    m = x.mean(1); s = (x[:, 0] - x[:, 1]) / 2; N = 1 << 14; w = np.hanning(N)
    P = np.zeros(N // 2 + 1); Q = np.zeros(N // 2 + 1)
    for i in range(0, len(m) - N, N // 2):
        P += np.abs(np.fft.rfft(m[i:i+N] * w)) ** 2; Q += np.abs(np.fft.rfft(s[i:i+N] * w)) ** 2
    f = np.fft.rfftfreq(N, 1 / SR)
    cs = [25 * 2 ** (k / 3) for k in range(29)]
    to = np.array([P[(f >= c / 2 ** (1 / 6)) & (f < c * 2 ** (1 / 6))].sum() for c in cs]); to = 10 * np.log10(to / to.max() + 1e-12)
    bands = [(20, 50), (50, 90), (90, 150), (150, 300), (300, 600), (600, 1200), (1200, 2500), (2500, 5000), (5000, 11025)]
    tot = P[(f >= 20)].sum(); share = [100 * P[(f >= lo) & (f < hi)].sum() / tot for lo, hi in bands]
    sm = [10 * np.log10(Q[(f >= lo) & (f < hi)].sum() / P[(f >= lo) & (f < hi)].sum()) for lo, hi in [(20, 150), (150, 1000), (1000, 5000), (5000, 11025)]]
    rms = np.sqrt((x ** 2).mean()); pk = np.abs(x).max()
    cent = (f * P).sum() / P.sum()
    return cs, to, bands, share, sm, 20 * np.log10(rms), 20 * np.log10(pk), cent
r = stats(load(ref, bpm_r, down_r)); d = stats(load(demo, bpm_d, down_d))
print(f"bars {b0}-{b1}       ref     demo")
print(f"RMS dBFS      {r[5]:6.1f}  {d[5]:6.1f}\npeak dBFS     {r[6]:6.1f}  {d[6]:6.1f}\ncrest dB      {r[6]-r[5]:6.1f}  {d[6]-d[5]:6.1f}\ncentroid Hz   {r[7]:6.0f}  {d[7]:6.0f}")
print("power share %: " + "  ".join(f"{lo}-{hi}: {a:.1f}/{b:.1f}" for (lo, hi), a, b in zip(r[2], r[3], d[3])))
print("side/mid dB  <150 / 150-1k / 1-5k / >5k: ref " + " ".join(f"{v:.1f}" for v in r[4]) + " | demo " + " ".join(f"{v:.1f}" for v in d[4]))
print("third octaves (ref, demo, diff):")
print("  " + "  ".join(f"{c:.0f}:{a:{q}}/{b:{q}}({b-a:+{q}})" for c, a, b in zip(r[0], r[1], d[1]) if 30 < c < 12000))
