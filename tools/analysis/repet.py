"""Repetition-based separation on the 16th grid. Fold the section over an 8-bar period (median
over repeats) = M. The 2-bar-periodic background B = median of M over its four 2-bar blocks.
Melody = M - B; stab = B - (median of B over all 16ths, the steady bed). Prints peaks per 16th.
Usage: repet.py PATH BPM DOWN REPS LO HI stab|melody
REPS is the number of 8-bar repeats from DOWN. If the file ends before the last one, REPS is
cut to the repeats that fit, with a note on stderr."""
import sys, numpy as np
SR = 22050
path, bpm, down, reps, lo, hi, which = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), float(sys.argv[5]), float(sys.argv[6]), sys.argv[7]
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
step = 60 / bpm / 4; n = 4096
fit = int((len(x) - n - down * SR) // (128 * step * SR))  # whole 8-bar repeats in the file
if down < 0: sys.exit(f"repet.py: DOWN {down} is before the start of the file")
if fit < 1: sys.exit(f"repet.py: the file holds no full 8-bar repeat after {down} s")
if reps > fit:
    print(f"repet.py: the file ends {fit * 8} bars after DOWN, so REPS is cut from {reps} to {fit}", file=sys.stderr)
    reps = fit
f = np.fft.rfftfreq(n * 2, 1 / SR); w = np.hanning(n); m = np.where((f >= lo) & (f < hi))[0]
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
def sp(t):
    a = int(t * SR); return np.abs(np.fft.rfft(x[a:a + n] * w, n * 2))[m] ** 2
P = np.array([[sp(down + (r * 128 + k) * step) for r in range(reps)] for k in range(128)])
M = np.median(P, 1)                       # 128 x bins
B = np.median(M.reshape(4, 32, -1), 0)    # 32 x bins
if which == "melody":
    X = np.maximum(M - np.tile(B, (4, 1)), 0); rows = 128
else:
    bed = np.median(B, 0); X = np.maximum(B - bed, 0); rows = 32
fm = f[m]; top = 10 * np.log10(X.max() + 1e-12)
for k in range(rows):
    d = 10 * np.log10(X[k] + 1e-12)
    pk = [i for i in range(2, len(d) - 2) if d[i] == d[max(0, i - 6):i + 7].max() and d[i] > top - 22]
    pk.sort(key=lambda i: -d[i]); pk = pk[:5]
    if not pk: continue
    names = []
    for i in sorted(pk, key=lambda i: fm[i]):
        mi = 69 + 12 * np.log2(fm[i] / 440); r = int(round(mi))
        names.append(f"{PCS[r%12]}{r//12-1}({d[i]-top:.0f})")
    print(f"bar {k//16+1} step {k%16+1:2d}: " + " ".join(names))
