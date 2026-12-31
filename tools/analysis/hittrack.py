"""One hit over time: the fundamental that fits, each harmonic's level, the floor between
the harmonics, and whether the partials are one voice's. Shows a pitch drop, a resonance that steps from harmonic
to harmonic as a filter closes, and how noisy the hit is.
Usage: hittrack.py PATH BPM DOWN BARS STEP F0LO F0HI [OFFS_MS=-10,15,40,65,90,120,160] [WIN_MS=70] [NH=24]
BARS: 87,88,89 or 87-90 (power-averaged). Window: Hann, WIN_MS long, starting at the step plus the
offset. WIN_MS must cover about 5 periods of f0 (60 ms or more at 90 Hz). A DOWN may be written T@B.
The last line is a test of one voice against a chord: how far each harmonic stands over the floor beside it, in
100 ms from the step (a longer window smears a glide), and the mean of harmonics 11 and 13, which no chord tone's
low harmonics reach. On bcn's mono riff it reads 6.5 to 13.5 dB, on an add9 chord tuned to the same harmonics
0.5 to 5.5, and on our mono line 9 to 10. That is one track, so treat 5 to 7 as undecided. Whole-number ratios,
cents and clarity do not tell them apart: that chord's clarity was as high as the riff's. A peak that moves from harmonic to
harmonic over the offsets (a filter) is the second sign of one voice. f0 must be at least about 70 Hz for 100 ms."""
import sys, numpy as np
SR = 22050; a = sys.argv
if len(a) < 8: sys.exit(__doc__)
def downarg(s, bar):
    t, _, b = s.partition("@"); return float(t) - (int(b) - 1) * bar if b else float(t)
def barlist(s):
    return [k for p in s.split(",") for k in (range(int(p.split("-")[0]), int(p.split("-")[1]) + 1) if "-" in p else [int(p)])]
path, bpm = a[1], float(a[2]); bar = 240 / bpm; down = downarg(a[3], bar); bars = barlist(a[4]); step = float(a[5]); flo, fhi = float(a[6]), float(a[7])
offs = [float(v) for v in (a[8] if len(a) > 8 else "-10,15,40,65,90,120,160").split(",")]
win = float(a[9]) if len(a) > 9 else 70; nh = int(a[10]) if len(a) > 10 else 24
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1); N = 1 << 17; f = np.fft.rfftfreq(N, 1 / SR)
def spec(off, ms):
    n = int(ms / 1000 * SR); w = np.hanning(n); P = np.zeros(len(f)); k = 0
    for b in bars:
        s = int((down + (b - 1 + (step - 1) / 16) * bar + off / 1000) * SR)
        if s >= 0 and s + n <= len(x): P += np.abs(np.fft.rfft(x[s:s + n] * w, N)) ** 2; k += 1
    if not k: sys.exit("hittrack.py: the bars are outside the file")
    return P / k
def fit(P):
    A = np.sqrt(P); best = (-1, flo)
    for f0 in np.arange(flo, fhi, 0.1):
        h = np.arange(2, nh) * f0; on, off = np.interp(h, f, A).sum(), np.interp(h + f0 / 2, f, A).sum()
        sc = (on - off) / (on + off + 1e-12)
        if sc > best[0]: best = (sc, f0)
    return best
print("harmonic            " + " ".join(f"{h:3d}" for h in range(1, nh)))
for o in offs:
    P = spec(o, win); sc, f0 = fit(P); h = np.arange(1, nh) * f0
    on = [10 * np.log10(P[(f > v - 0.12 * f0) & (f < v + 0.12 * f0)].max() + 1e-12) for v in h]
    off = [10 * np.log10(P[(f > v + 0.4 * f0) & (f < v + 0.6 * f0)].mean() + 1e-12) for v in h]
    print(f"{o:+5.0f} ms {f0:6.1f} ({sc:.2f}) " + " ".join(f"{v:3.0f}" for v in on) + f"   peak h{int(np.argmax(on)) + 1} {h[int(np.argmax(on))]:.0f} Hz")
    print("              floor  " + " ".join(f"{v:3.0f}" for v in off))
P = spec(-5, 100); sc, f0 = fit(P); pr = {}
for h in range(4, 17):
    pk = P[(f > (h - 0.12) * f0) & (f < (h + 0.12) * f0)].max()
    fl = min(P[(f > (h - 0.58) * f0) & (f < (h - 0.42) * f0)].mean(), P[(f > (h + 0.42) * f0) & (f < (h + 0.58) * f0)].mean())
    pr[h] = 10 * np.log10((pk + 1e-12) / (fl + 1e-12))
print(f"over the floor, first 100 ms, f0 {f0:.1f} Hz (clarity {sc:.2f}): " + " ".join(f"h{h} {v:.0f}" for h, v in pr.items()))
print(f"one voice or a chord: mean of h11 and h13 is {(pr[11] + pr[13]) / 2:.1f} dB")
