"""Median pitch contour and level after events at chosen 16th steps: strongest peak in a band per
hop, median over all events in a bar range. Shows a sound's pitch envelope."""
import sys, numpy as np
SR = 22050
path, bpm, down, b0, b1, lo, hi = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), float(sys.argv[6]), float(sys.argv[7])
steps = [int(s) for s in sys.argv[8].split(",")]; n = int(sys.argv[9]) if len(sys.argv) > 9 else 1024
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
step = 60 / bpm / 4; hop = 220; L = 40  # 10 ms hops, 400 ms
f = np.fft.rfftfreq(n * 8, 1 / SR); w = np.hanning(n); m = np.where((f >= lo) & (f < hi))[0]
F = []; E = []
for b in range(b0 - 1, b1):
    for s in steps:
        t = down + (b * 16 + s - 1) * step
        fr = []; lv = []
        for k in range(L):
            a = int(t * SR) + k * hop - n // 2
            # Zero-pad frames that start before the file or end after it (cut renders).
            seg = np.zeros(n, np.float32); lo_, hi_ = max(a, 0), min(a + n, len(x))
            if hi_ > lo_: seg[lo_ - a:hi_ - a] = x[lo_:hi_]
            p = np.abs(np.fft.rfft(seg * w, n * 8)); i = m[np.argmax(p[m])]
            fr.append(f[i]); lv.append(20 * np.log10(p[i] + 1e-12))
        F.append(fr); E.append(lv)
F = np.median(np.array(F), 0); E = np.median(np.array(E), 0); E -= E.max()
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
def nm(fr):
    mi = 69 + 12 * np.log2(fr / 440); r = int(round(mi)); return f"{PCS[r%12]}{r//12-1}{(mi-r)*100:+.0f}"
print(" ms   Hz    note   dB")
for k in range(0, L, 2): print(f"{k*10:3d} {F[k]:6.1f} {nm(F[k]):>8s} {E[k]:5.0f}")
