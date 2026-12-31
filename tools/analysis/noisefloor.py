"""The steady noise under a section: a percentile (20th) of 46 ms frames per third octave, per bar
range, for a mix or a stem. Compare it with ours before you raise a band with tones.
Usage: noisefloor.py PATH BPM DOWN PCT BARS [BARS ...]   (BARS: 37-47, both included)
A DOWN may be written T@B. A held tone raises its own third octave's floor, so look at the neighbours too."""
import sys, numpy as np
SR = 22050; a = sys.argv
if len(a) < 6: sys.exit(__doc__)
def downarg(s, bar):
    t, _, b = s.partition("@"); return float(t) - (int(b) - 1) * bar if b else float(t)
bar = 240 / float(a[2]); d = downarg(a[3], bar); q = float(a[4]); x = np.fromfile(a[1], np.float32).reshape(-1, 2).mean(1)
fc = 1000 * 2.0 ** (np.arange(-4, 10) / 3); N = 1024; f = np.fft.rfftfreq(N, 1 / SR); w = np.hanning(N)
print("bars      " + " ".join(f"{c:5.0f}" for c in fc))
for r in a[5:]:
    b0, b1 = (int(v) for v in r.split("-")); s0, s1 = int((d + (b0 - 1) * bar) * SR), int((d + b1 * bar) * SR)
    if s0 < 0 or s0 + N > min(s1, len(x)): sys.exit(f"noisefloor.py: bars {r} are outside the file")
    s1 = min(s1, len(x))
    P = np.stack([np.abs(np.fft.rfft(x[s:s + N] * w)) ** 2 for s in range(s0, s1 - N, 331)])
    print(f"{r:9s} " + " ".join(f"{10 * np.log10(np.percentile(P[:, (f >= c * 2 ** (-1 / 6)) & (f < c * 2 ** (1 / 6))].sum(1), q) + 1e-12):5.1f}" for c in fc))
