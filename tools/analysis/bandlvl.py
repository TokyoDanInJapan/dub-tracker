"""Share of a band in the total power, in dB, per 8 bars. Usage: bandlvl.py PATH BPM DOWN BAR0 BAR1 [LO=255 HI=760]"""
import sys, numpy as np
SR = 22050
path, bpm, down, b0, b1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
lo, hi = (float(sys.argv[6]), float(sys.argv[7])) if len(sys.argv) > 7 else (255., 760.)
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1); bar = 240 / bpm
out = []
for b in range(b0, b1, 8):
    y = x[int((down + (b - 1) * bar) * SR):int((down + (b + 7) * bar) * SR)]
    F = np.abs(np.fft.rfft(y)) ** 2; f = np.fft.rfftfreq(len(y), 1 / SR)
    out.append(f"{b}:{10 * np.log10(F[(f >= lo) & (f < hi)].sum() / F[(f >= 20)].sum()):.1f}")
print(" ".join(out))
