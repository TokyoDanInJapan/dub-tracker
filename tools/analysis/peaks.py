"""Spectral peaks of a part, with note names, cents and levels (dB under the strongest peak),
averaged over bars BAR0 to BAR1. With STEPS, only the windows that start at those 16ths, each
LEN 16ths long: run it once per hit step to see whether the voicing changes by step.
Usage: peaks.py PATH BPM DOWN BAR0 BAR1 LO HI [STEPS=all] [LEN=1] [N=16384] [TOP=20]
STEPS is "all" or a comma-separated list of 16ths from 1, for example 3,11. There is no bed
subtraction (steppeaks.py subtracts the mean of all steps)."""
import sys, numpy as np
SR = 22050
a = sys.argv; p, bpm, down, b0, b1, lo, hi = a[1], float(a[2]), float(a[3]), int(a[4]), int(a[5]), float(a[6]), float(a[7])
steps = None if len(a) <= 8 or a[8] == "all" else [int(s) for s in a[8].split(",")]
L = float(a[9]) if len(a) > 9 else 1; N = int(a[10]) if len(a) > 10 else 16384; TOP = int(a[11]) if len(a) > 11 else 20
x = np.fromfile(p, np.float32).reshape(-1, 2).mean(1)
st = 60 / bpm / 4; bar = 16 * st; m = int(L * st * SR)
if steps is not None: N = max(N, 1 << (m - 1).bit_length())  # never cut a window short
acc = np.zeros(N // 2 + 1); f = np.fft.rfftfreq(N, 1 / SR); cnt = 0
if steps is None:
    a0, a1 = int((down + (b0 - 1) * bar) * SR), int((down + b1 * bar) * SR); w = np.hanning(N)
    for s in range(max(0, a0), min(a1, len(x)) - N, N // 4): acc += np.abs(np.fft.rfft(x[s:s + N] * w)) ** 2; cnt += 1
else:
    w = np.hanning(m)
    for b in range(b0, b1 + 1):
        for s in steps:
            s0 = int((down + (b - 1) * bar + (s - 1) * st) * SR); seg = x[max(0, s0):s0 + m]
            if s0 < 0 or len(seg) < m: continue
            acc += np.abs(np.fft.rfft(seg * w, N)) ** 2; cnt += 1
if cnt == 0: sys.exit("peaks.py: no window in that bar range lies inside the file")
acc /= cnt; db = 10 * np.log10(acc + 1e-15)
idx = np.where((f >= lo) & (f < hi))[0]
pk = sorted([i for i in idx[1:-1] if db[i] >= db[i - 1] and db[i] >= db[i + 1]], key=lambda i: -db[i])[:TOP]
top = max(db[i] for i in pk)
NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
print(f"{cnt} windows")
for i in sorted(pk):
    y0, y1, y2 = db[i - 1], db[i], db[i + 1]; d = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2) if (y0 - 2 * y1 + y2) != 0 else 0  # parabolic
    fr = (i + d) * SR / N; midi = 69 + 12 * np.log2(fr / 440); nm = int(round(midi))
    print(f"{fr:7.1f}Hz {NAMES[nm % 12]}{nm // 12 - 1}{(midi - nm) * 100:+4.0f}c {y1 - top:5.1f}")
