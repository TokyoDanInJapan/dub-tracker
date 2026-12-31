"""Absolute chord content per 16th, folded over a 2-bar period across a bar range: energy at each
semitone (fundamentals 250-800 Hz) in dB relative to the loudest, for chosen steps."""
import sys, numpy as np
SR = 22050
path, bpm, down, b0, b1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
steps = [int(s) for s in sys.argv[6].split(",")]
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
step = 60 / bpm / 4; n = 2048; f = np.fft.rfftfreq(n * 8, 1 / SR); w = np.hanning(n)
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
notes = list(range(59, 80))  # B3..G5
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
idx = [np.where((f > hz(m) * 2 ** (-1 / 30)) & (f < hz(m) * 2 ** (1 / 30)))[0] for m in notes]
rows = {}
for pb in (0, 1):
    for s in steps:
        acc = np.zeros(len(notes)); c = 0
        for b in range(b0 - 1 + pb, b1, 2):
            a = int((down + (b * 16 + s - 1) * step + 0.02) * SR)
            p = np.abs(np.fft.rfft(x[a:a + n] * w, n * 8)) ** 2
            acc += [p[i].max() for i in idx]; c += 1
        rows[(pb, s)] = 10 * np.log10(acc / c + 1e-12)
mx = max(r.max() for r in rows.values())
print("        " + " ".join(f"{PCS[m%12]+str(m//12-1):>4}" for m in notes))
for (pb, s), r in rows.items():
    print(f"b{pb+1} s{s:2d} " + " ".join(f"{v - mx:4.0f}" for v in r))
