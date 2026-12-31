"""Fold band energy per 16th over an N-bar period (median over repeats), relative to the
loudest 16th; shows where a part hits. Also the mean onset strength per 16th."""
import sys, numpy as np
SR = 22050
path, bpm, down, reps, bars, lo, hi = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), float(sys.argv[6]), float(sys.argv[7])
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
step = 60 / bpm / 4; n = 512; f = np.fft.rfftfreq(n, 1 / SR); w = np.hanning(n); m = (f >= lo) & (f < hi)
S_ = bars * 16
E = np.zeros((reps, S_))
for r in range(reps):
    for k in range(S_):
        t = down + (r * S_ + k) * step
        a = int(t * SR)
        # peak level over the first 60 ms of the 16th
        e = max((np.abs(np.fft.rfft(x[a + j:a + j + n] * w))[m] ** 2).sum() for j in range(0, int(0.06 * SR), 128))
        E[r, k] = 10 * np.log10(e + 1e-12)
M = np.median(E, 0); M -= M.max()
for b in range(bars):
    print(f"bar {b+1}: " + " ".join(f"{v:4.0f}" for v in M[b * 16:(b + 1) * 16]))
