"""How well our level follows the reference's, half step by half step, in bands: per band the bias
(ours minus the reference), the spread of the error about it, and the correlation of the two dB
contours. Third octaves averaged over a section can match while a part is wrong in kind (a held chord for
short hits). The contour then
shows it. In Salt Lantern's riffs, held chords scored 0.55 at 590-720 Hz and the rebuilt line 0.83.
Usage: contourcmp.py REF REF_DOWN OURS OUR_DOWN BPM BARS [BANDS=340-400,430-500,590-720,700-1000,1000-1300,1300-2500] [GAIN]
BARS: 94,95,97 or 61-67 (power-averaged per half step: choose bars that play the same pattern). OURS is raised
by GAIN dB, or by the RMS difference over those bars. A DOWN may be written T@B. Give it several times with the old and the new
render to compare. The spread counts quiet gaps as much as loud hits, and correlation ignores a level error: read both."""
import sys, numpy as np
SR = 22050; a = sys.argv
if len(a) < 7: sys.exit(__doc__)
def downarg(s, bar):
    t, _, b = s.partition("@"); return float(t) - (int(b) - 1) * bar if b else float(t)
def barlist(s):
    return [k for p in s.split(",") for k in (range(int(p.split("-")[0]), int(p.split("-")[1]) + 1) if "-" in p else [int(p)])]
bpm = float(a[5]); bar = 240 / bpm; bars = barlist(a[6])
bands = [tuple(float(v) for v in b.split("-")) for b in (a[7] if len(a) > 7 else "340-400,430-500,590-720,700-1000,1000-1300,1300-2500").split(",")]
n = int(bar / 32 * SR); w = np.hanning(n); N = 4096; f = np.fft.rfftfreq(N, 1 / SR)
def load(path, down):
    x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1); d = downarg(down, bar); P = np.zeros((32, len(f))); e = 0; c = 0
    for b in bars:
        s0 = int((d + (b - 1) * bar) * SR); s1 = int((d + b * bar) * SR)
        if s0 < 0 or s1 > len(x): sys.exit(f"contourcmp.py: bar {b} is outside {path}")
        e += (x[s0:s1] ** 2).sum(); c += s1 - s0
        for k in range(32):
            s = int((d + (b - 1 + k / 32) * bar) * SR); P[k] += np.abs(np.fft.rfft(np.pad(x[s:s + n], (0, n - len(x[s:s + n]))) * w, N)) ** 2
    return P / len(bars), 10 * np.log10(e / c)
R, rr = load(a[1], a[2]); O, oo = load(a[3], a[4]); g = float(a[8]) if len(a) > 8 else rr - oo
print(f"gain {g:+.1f} dB\nband Hz        bias  spread  corr")
for lo, hi in bands:
    m = (f >= lo) & (f < hi); p, q = 10 * np.log10(R[:, m].sum(1) + 1e-12), 10 * np.log10(O[:, m].sum(1) + 1e-12) + g
    print(f"{lo:5.0f}-{hi:<6.0f} {(q - p).mean():6.1f} {(q - p).std():7.1f} {np.corrcoef(p, q)[0, 1]:6.2f}")
