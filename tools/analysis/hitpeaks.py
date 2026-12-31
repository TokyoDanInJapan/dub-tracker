"""Notes of a hit: median (over phrase repeats) of the bed-subtracted spectrum in the 150 ms from
(bar, step), peaks in a band with note names and dB."""
import sys, numpy as np
SR = 22050
path, bpm, down, reps, bars, lo, hi = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), float(sys.argv[6]), float(sys.argv[7])
hits = [tuple(map(int, h.split(":"))) for h in sys.argv[8:]]
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
step = 60 / bpm / 4; n = 4096; f = np.fft.rfftfreq(n * 4, 1 / SR); w = np.hanning(n); m = np.where((f >= lo) & (f < hi))[0]
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
sp = lambda t: np.abs(np.fft.rfft(x[int(t * SR):int(t * SR) + n] * w, n * 4)) ** 2
S_ = bars * 16
bed = np.median([sp(down + (r * S_ + k) * step) for r in range(reps) for k in range(0, S_, 1)], 0)
for bar, st in hits:
    P = np.median([np.maximum(sp(down + (r * S_ + (bar - 1) * 16 + st - 1) * step) - bed, 1e-12) for r in range(reps)], 0)
    d = 10 * np.log10(P[m]); fm = f[m]
    pk = [i for i in range(3, len(d) - 3) if d[i] == d[max(0, i - 12):i + 12].max()]
    pk.sort(key=lambda i: -d[i])
    out = []
    for i in pk[:8]:
        mi = 69 + 12 * np.log2(fm[i] / 440); r = int(round(mi))
        out.append(f"{PCS[r%12]}{r//12-1}{(mi-r)*100:+.0f}({d[i]-d[pk[0]]:.0f})")
    print(f"bar {bar} step {st}: " + " ".join(out))
