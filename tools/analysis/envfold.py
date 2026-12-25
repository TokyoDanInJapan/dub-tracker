"""Band level folded over a 2-bar period at 1/32 resolution (median over bars), relative to max.
Shows whether a part is sustained, pumped or struck, and where."""
import sys, numpy as np
SR = 22050
path, bpm, down, b0, b1, lo, hi = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), float(sys.argv[6]), float(sys.argv[7])
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
st = 60 / bpm / 8; n = 1024; f = np.fft.rfftfreq(n, 1 / SR); w = np.hanning(n); m = (f >= lo) & (f < hi)
E = []
for b in range(b0 - 1, b1 - 1, 2):
    row = []
    for k in range(64):
        a = int((down + (b * 16 * 2 + k) * st) * SR)
        row.append(10 * np.log10((np.abs(np.fft.rfft(x[a:a + n] * w))[m] ** 2).sum() + 1e-12))
    E.append(row)
M = np.median(E, 0); M -= M.max()
for half in (0, 1):
    print(f"bar {half+1}: " + " ".join(f"{M[half*32+i]:3.0f}" + ("|" if i % 2 else "") for i in range(32)))
