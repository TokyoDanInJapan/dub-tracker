"""Precise peaks for chosen 16th steps: average spectra of a window from each step (len L steps)
over bars b0..b1, minus the average over all steps (the bed), and list the peaks with cents."""
import sys, numpy as np
SR = 22050
path, bpm, down, b0, b1, L = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), float(sys.argv[6])
steps = [int(s) for s in sys.argv[7].split(",")]; lo, hi = float(sys.argv[8]), float(sys.argv[9])
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
st = 60 / bpm / 4; win = int(L * st * SR); nz = 1 << 17; w = np.hanning(win)
f = np.fft.rfftfreq(nz, 1 / SR); m = (f >= lo) & (f < hi)
def avg(ss):
    acc = 0
    for b in range(b0 - 1, b1):
        for s in ss:
            a = int((down + (b * 16 + s - 1) * st) * SR)
            acc = acc + np.abs(np.fft.rfft(x[a:a + win] * w, nz))[m] ** 2
    return 10 * np.log10(acc / ((b1 - b0 + 1) * len(ss)) + 1e-12)
bed = avg(range(1, 17)); fm = f[m]
for s in steps:
    d = avg([s]); r = d - bed
    pk = [i for i in range(2, len(d) - 2) if d[i] == d[max(0, i - 25):i + 25].max() and r[i] > 1]
    pk.sort(key=lambda i: -d[i])
    out = []
    for i in pk[:7]:
        mi = 69 + 12 * np.log2(fm[i] / 440); rr = int(round(mi))
        out.append(f"{fm[i]:.1f} {PCS[rr%12]}{rr//12-1}{(mi-rr)*100:+.0f}c ({d[i]-d.max():.0f}/{r[i]:+.0f})")
    print(f"step {s:2d}: " + ", ".join(out))
