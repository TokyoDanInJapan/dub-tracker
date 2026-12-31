"""The partials of a note at chosen steps: the level at 0.5, 1, 1.5, 2, 2.5, 3, 4, 5 and 6 times
the note's frequency, in dB relative to the fundamental (the strongest bin within 40 cents of
each), averaged over bars BAR0 to BAR1. It checks a bass for a sub-octave (0.5x) or a fifth
above (1.5x), settles an octave that a note grid reads both ways, and tells a chord tone from a
harmonic of a low note (5x is a major third two octaves up, 3x a fifth an octave up).
Usage: partials.py PATH BPM DOWN BAR0 BAR1 MIDI STEPS [LEN=1]
MIDI is the note (40 is E2). STEPS is a comma-separated list of 16ths from 1, or "all". Each
window starts at a step and is LEN 16ths long."""
import sys, numpy as np
SR = 22050
a = sys.argv; p, bpm, down, b0, b1, note = a[1], float(a[2]), float(a[3]), int(a[4]), int(a[5]), int(a[6])
steps = list(range(1, 17)) if a[7] == "all" else [int(s) for s in a[7].split(",")]; L = float(a[8]) if len(a) > 8 else 1
x = np.fromfile(p, np.float32).reshape(-1, 2).mean(1)
st = 60 / bpm / 4; n = int(L * st * SR); N = 1 << 16; w = np.hanning(n); f = np.fft.rfftfreq(N, 1 / SR)
acc = np.zeros(len(f)); c = 0
for b in range(b0, b1 + 1):
    for s in steps:
        s0 = int((down + ((b - 1) * 16 + s - 1) * st) * SR)
        if s0 < 0 or s0 + n > len(x): continue
        acc += np.abs(np.fft.rfft(x[s0:s0 + n] * w, N)) ** 2; c += 1
if c == 0: sys.exit("partials.py: no window in that bar range lies inside the file")
f0 = 440 * 2 ** ((note - 69) / 12); NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
def lvl(r):
    m = (f > r * f0 * 2 ** (-0.4 / 12)) & (f < r * f0 * 2 ** (0.4 / 12)); return 10 * np.log10(acc[m].max() / c + 1e-15) if m.any() else np.nan
ratios = (0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6); ref = lvl(1)
print(f"{NAMES[note % 12]}{note // 12 - 1} ({f0:.1f} Hz), {c} windows, dB relative to the fundamental")
print("  ".join(f"{r}x {lvl(r) - ref:+.0f}" for r in ratios))
