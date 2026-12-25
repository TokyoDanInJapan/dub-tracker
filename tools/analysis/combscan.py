"""The low note whose harmonics best explain each 16th (a comb search), power-averaged over bars
BAR0 to BAR1 (both included). It finds a filtered or high-passed mono line from its upper harmonics
alone. Each step prints note, cents, f0, clarity (0 none, 1 perfect) and the band's level.
Usage: combscan.py PATH BPM DOWN BAR0 BAR1 [F0LO=70] [F0HI=125] [LO=500] [HI=2400] [LEN=0.8]
Keep F0HI under 2 x F0LO, or the octave below scores as well. Noise reads up to about 0.3, so trust
clarity above 0.4 and a pitch that repeats in other sections. A chord can score too: hittrack.py tells
them apart. A DOWN may be written T@B."""
import sys, numpy as np
SR = 22050; a = sys.argv
if len(a) < 6: sys.exit(__doc__)
def downarg(s, bar):
    t, _, b = s.partition("@"); return float(t) - (int(b) - 1) * bar if b else float(t)
def note(f):
    m = 69 + 12 * np.log2(f / 440); r = int(round(m)); return f"{'C C# D D# E F F# G G# A A# B'.split()[r % 12]}{r // 12 - 1}{round((m - r) * 100):+d}"
path, bpm = a[1], float(a[2]); bar = 240 / bpm; down = downarg(a[3], bar); b0, b1 = int(a[4]), int(a[5])
flo, fhi, lo, hi, ln = [float(a[6 + i]) if len(a) > 6 + i else d for i, d in enumerate((70, 125, 500, 2400, 0.8))]
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
n = int(ln * bar / 16 * SR); N = 1 << 16; w = np.hanning(n); f = np.fft.rfftfreq(N, 1 / SR); m = (f > lo) & (f < hi)
for st in range(16):
    P = np.zeros(len(f)); used = 0
    for b in range(b0, b1 + 1):
        s = int((down + (b - 1 + st / 16) * bar) * SR)
        if s < 0 or s + n > len(x): continue
        P += np.abs(np.fft.rfft(x[s:s + n] * w, N)) ** 2; used += 1
    if not used: sys.exit("combscan.py: the bars are outside the file")
    A = np.sqrt(P); best = (0, 0)
    for f0 in np.arange(flo, fhi, 0.1):
        h = np.arange(np.ceil(lo / f0), hi / f0) * f0
        on, off = np.interp(h, f, A).sum(), np.interp(h + f0 / 2, f, A).sum()
        sc = (on - off) / (on + off + 1e-12)
        if sc > best[0]: best = (sc, f0)
    print(f"step {st + 1:2d}  {note(best[1]) if best[1] else '-':8s} {best[1]:7.1f} Hz  clarity {best[0]:.2f}  level {10 * np.log10(P[m].sum() / used + 1e-12):6.1f} dB")
