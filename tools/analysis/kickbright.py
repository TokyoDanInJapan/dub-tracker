"""Kick-hit spectrum (2048 samples from each beat) per band, in dB relative to 40-120 Hz. Run it on a drums stem. Usage: kickbright.py PATH BPM DOWN BAR0 BAR1"""
import sys, numpy as np
SR = 22050
path, bpm, down, b0, b1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1); beat = 60 / bpm; n = 2048
f = np.fft.rfftfreq(n, 1 / SR); w = np.hanning(n); acc = 0
for k in range((b0 - 1) * 4, (b1 - 1) * 4):
    a = int((down + k * beat) * SR); acc = acc + np.abs(np.fft.rfft(x[a:a + n] * w)) ** 2
lo = acc[(f >= 40) & (f < 120)].sum()
print(" ".join(f"{a}-{b}Hz:{10*np.log10(acc[(f>=a)&(f<b)].sum()/lo):.0f}" for a, b in [(120, 300), (300, 1000), (1000, 2500), (2500, 6000), (6000, 11000)]))
