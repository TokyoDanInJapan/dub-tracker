"""Arrangement map: band levels (dB) and side/mid above 150 Hz per N bars from the downbeat."""
import sys, numpy as np
SR = 22050
path, bpm, down, N = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4])
raw = np.fromfile(path, np.float32).reshape(-1, 2); mono = raw.mean(1); side = (raw[:, 0] - raw[:, 1]) / 2
bands = [(30, 90), (90, 250), (250, 600), (600, 1500), (1500, 4000), (4000, 11000)]
seg = N * 240 / bpm; n = 8192; f = np.fft.rfftfreq(n, 1 / SR); w = np.hanning(n)
def spec(x):
    acc = np.zeros(n // 2 + 1); k = 0
    for i in range(0, len(x) - n, n // 2): acc += np.abs(np.fft.rfft(x[i:i+n] * w)) ** 2; k += 1
    return acc / max(k, 1)
print(" bar  time | " + " ".join(f"{lo}-{hi}".rjust(9) for lo, hi in bands) + " | side")
b = 0
while down + (b + 1) * seg <= len(mono) / SR + seg / 2:
    a, e = int((down + b * seg) * SR), int(min(len(mono), (down + (b + 1) * seg) * SR))
    if e - a < 2 * n: break
    p = spec(mono[a:e]); s = spec(side[a:e])
    lv = [10 * np.log10(p[(f >= lo) & (f < hi)].sum() + 1e-12) for lo, hi in bands]
    sd = 10 * np.log10(s[f > 150].sum() / p[f > 150].sum())
    t = down + b * seg
    print(f"{b*N+1:4d} {int(t//60)}:{int(t%60):02d} | " + " ".join(f"{v:9.1f}" for v in lv) + f" | {sd:5.1f}")
    b += 1
