"""Clean melody line: per 16th of an N-bar phrase, the median (over repeats) of the bed-subtracted
power spectrum, then the strongest peak in a band, with cents. Bends show as moving cents."""
import sys, numpy as np
SR = 22050
path, bpm, down, reps, bars, lo, hi = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), float(sys.argv[6]), float(sys.argv[7])
sub = int(sys.argv[8]) if len(sys.argv) > 8 else 2  # frames per 16th
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
step = 60 / bpm / 4; n = 2048; f = np.fft.rfftfreq(n * 8, 1 / SR); w = np.hanning(n); m = np.where((f >= lo) & (f < hi))[0]
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
spec = lambda t: np.abs(np.fft.rfft(x[int(t * SR) - n // 2:int(t * SR) + n // 2] * w, n * 8)) ** 2
S_ = bars * 16 * sub
P = np.array([[spec(down + (r * bars * 16 * sub + k) * step / sub) for r in range(reps)] for k in range(S_)])
bed = np.median(P.reshape(-1, P.shape[-1]), 0)
M = np.median(np.maximum(P - bed, 1e-12), 1)
lv = 10 * np.log10(M[:, m].max(1)); lv -= lv.max()
for b in range(bars):
    cells = []
    for s in range(16 * sub):
        k = b * 16 * sub + s; i = m[np.argmax(M[k, m])]
        mi = 69 + 12 * np.log2(f[i] / 440); r = int(round(mi))
        cells.append(f"{PCS[r%12]}{r//12-1}{(mi-r)*100:+.0f}" if lv[k] > -14 else ".")
    print(f"bar {b+1}: " + " ".join(f"{c:>8s}" for c in cells[::1]))
