"""Third-octave band levels (dB) of the first LEN_MS after each 16th, power-averaged over bars
BAR0 to BAR1: a table of bands (rows) by steps (columns). It tells apart the parts that hit at
each step (kick, snare, ghost notes, open and closed hats, bleed from other parts) and gives each
sound a per-step target. The window is a Hann window over the first LEN_MS of the step.
Usage: stepbands.py PATH BPM DOWN BAR0 BAR1 [LEN_MS=80] [FMIN=40] [FMAX=10000] [MODE=rel]
MODE "rel": each band relative to its loudest step. "abs": dB. "sm": side/mid (dB), for the
width of each part. "lr": left minus right (dB), for its pan."""
import sys, numpy as np
SR = 22050
a = sys.argv
p, bpm, down, b0, b1 = a[1], float(a[2]), float(a[3]), int(a[4]), int(a[5])
L = float(a[6]) if len(a) > 6 else 80; fmin = float(a[7]) if len(a) > 7 else 40; fmax = float(a[8]) if len(a) > 8 else 10000
mode = a[9] if len(a) > 9 else "rel"
if mode not in ("rel", "abs", "sm", "lr"): sys.exit(f"stepbands.py: MODE is rel, abs, sm or lr, not {mode}")
x = np.fromfile(p, np.float32).reshape(-1, 2)
sig = {"rel": [x.mean(1)], "abs": [x.mean(1)], "sm": [(x[:, 0] - x[:, 1]) / 2, x.mean(1)], "lr": [x[:, 0], x[:, 1]]}[mode]
st = 60 / bpm / 4; n = int(L / 1000 * SR); N = max(4096, 1 << (n - 1).bit_length()); w = np.hanning(n); f = np.fft.rfftfreq(N, 1 / SR)
cs = [c for c in 1000 * 2 ** (np.arange(-15, 14) / 3) if fmin <= c <= fmax]
acc = np.zeros((len(sig), 16, len(f)))
for b in range(b0, b1 + 1):
    for k in range(16):
        s = int((down + ((b - 1) * 16 + k) * st) * SR)
        if s < 0 or s + n > len(x): continue
        for j, y in enumerate(sig): acc[j, k] += np.abs(np.fft.rfft(y[s:s + n] * w, N)) ** 2
print("Hz     " + "".join(f"{k + 1:4d}" for k in range(16)) + ("   (" + mode + ")" if mode in ("sm", "lr") else ""))
for c in cs:
    m = (f >= c * 2 ** (-1 / 6)) & (f < c * 2 ** (1 / 6)); e = [10 * np.log10(A[:, m].sum(1) + 1e-12) for A in acc]
    v = e[0] - e[0].max() if mode == "rel" else e[0] if mode == "abs" else e[0] - e[1]
    print(f"{c:6.0f} " + "".join(f"{u:4.0f}" for u in v))
