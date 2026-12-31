"""Per bar, a band's level at each 16th (or each beat), one row per bar: where hits fall, bar by
bar. With DIV 4 it gives the kick band per beat, to choose which beat is "1". With a narrow band
it shows whether a "long tone" is held or struck again with its echoes.
Usage: hitgrid.py PATH BPM DOWN BAR0 BAR1 LO HI [DIV=16] [OUT=digits] [LEN_MS=60] [N=1024]
A step's level is the peak band power over frames of N samples (zero-padded 4 times) centred
from the step's start to LEN_MS after it, and never so late that a frame reaches the next step.
A frame at a fixed offset reads short hits 10 to 15 dB low, and a frame late in the step reads
the next step's attack.
OUT "digits": 9 is within 3 dB of the range's loudest steps (99th percentile), each digit is
3 dB lower, and "." is more than 27 dB under. Each bar's loudest step follows, in dB.
OUT "db": dB under the loudest steps. OUT "json": the digit rows as one JSON list, one string per
bar, to encode measured per-bar events in a track module."""
import sys, json, numpy as np
SR = 22050
a = sys.argv
p, bpm, down, b0, b1, lo, hi = a[1], float(a[2]), float(a[3]), int(a[4]), int(a[5]), float(a[6]), float(a[7])
DIV = int(a[8]) if len(a) > 8 else 16; OUT = a[9] if len(a) > 9 else "digits"
LEN = float(a[10]) / 1000 if len(a) > 10 else 0.060; N = int(a[11]) if len(a) > 11 else 1024
x = np.fromfile(p, np.float32).reshape(-1, 2).mean(1)
bar = 240 / bpm; st = bar / DIV; w = np.hanning(N); f = np.fft.rfftfreq(4 * N, 1 / SR); m = (f >= lo) & (f < hi)
if not m.any(): sys.exit(f"hitgrid.py: no frequency bin in {lo}-{hi} Hz")
offs = np.arange(0, np.clip(st - N / 2 / SR, 0, LEN) + 1e-9, 0.005)
L = np.full((b1 - b0 + 1, DIV), np.nan)
for i, b in enumerate(range(b0, b1 + 1)):
    for k in range(DIV):
        c = ((down + (b - 1) * bar + k * st + offs) * SR).astype(int)
        idx = c[:, None] - N // 2 + np.arange(N)[None, :]
        if idx[0, 0] < 0 or idx[-1, -1] >= len(x): continue
        L[i, k] = 10 * np.log10((np.abs(np.fft.rfft(x[idx] * w, 4 * N, axis=1))[:, m] ** 2).sum(1).max() + 1e-15)
top = np.nanpercentile(L, 99)
dig = lambda v: "." if not v > top - 27 else str(int(min(9, 9 + np.floor((v - top) / 3))))
rows = ["".join(dig(v) for v in r) for r in L]
if OUT == "json":
    print(json.dumps(rows)); sys.exit()
g = 4 if DIV % 4 == 0 and DIV > 4 else DIV
for i, b in enumerate(range(b0, b1 + 1)):
    if OUT == "db": print(f"{b:4d} " + " ".join(f"{v - top:4.0f}" for v in L[i])); continue
    s = rows[i]; mx = np.nanmax(L[i]) - top if not np.isnan(L[i]).all() else np.nan
    print(f"{b:4d} " + " ".join(s[j:j + DIV // (DIV // g)] for j in range(0, DIV, DIV // (DIV // g))) + f"   {mx:+5.1f}")
