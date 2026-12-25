"""Arrangement difference: per N bars, the levels (dB) of six mix bands in the reference, and
ours minus the reference after one offset. It shows at a glance where a section, fade or part
is missing or too loud. The offset is the mean difference of the 30-90 Hz band over bars
BAR0-BAR1 (default: all bars both files cover). The range sets only the offset: the table
still lists every block both files cover. OFFSET "band" takes one offset per band, and
"none" compares absolute levels (for two renders of our own).
Usage: arrdiff.py REF REF_DOWN OURS OUR_DOWN BPM N [BAR0 BAR1 [band|none]]
A DOWN may be written T@B: bar B is at T seconds. A render cut to start at bar 61 has OUR_DOWN
0@61. Blocks that a file does not cover in full are left out."""
import sys, numpy as np
SR = 22050
a = sys.argv
bands = [(30, 90), (90, 250), (250, 600), (600, 1500), (1500, 4000), (4000, 11000)]
bpm, N = float(a[5]), int(a[6]); bar = 240 / bpm
def downarg(s):
    t, _, b = s.partition("@"); return float(t) - (int(b) - 1) * bar if b else float(t)
def levels(path, down, nb):
    x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
    n = 4096; w = np.hanning(n); f = np.fft.rfftfreq(n, 1 / SR); out = []
    for b in range(1, nb + 1, N):
        s, e = int((down + (b - 1) * bar) * SR), int((down + (b - 1 + N) * bar) * SR)
        if s < 0 or e > len(x): out.append([np.nan] * len(bands)); continue
        acc = sum(np.abs(np.fft.rfft(x[i:i + n] * w)) ** 2 for i in range(s, e - n, n // 2)) / len(range(s, e - n, n // 2))
        out.append([10 * np.log10(acc[(f >= lo) & (f < hi)].sum() + 1e-12) for lo, hi in bands])
    return np.array(out)
rd, od = downarg(a[2]), downarg(a[4])
nb = int((len(np.memmap(a[1], np.float32, "r")) / 2 / SR - rd) / bar)
R, O = levels(a[1], rd, nb), levels(a[3], od, nb)
ok = ~np.isnan(R[:, 0]) & ~np.isnan(O[:, 0])
first = np.arange(len(R)) * N + 1
r0, r1 = (int(a[7]), int(a[8])) if len(a) > 8 else (1, nb)
sel = ok & (first >= r0) & (first <= r1)
if not sel.any(): sys.exit("arrdiff.py: no block is covered by both files in that bar range")
mode = a[9] if len(a) > 9 else "kick"
off = np.mean(O[sel] - R[sel], axis=0) if mode == "band" else 0.0 if mode == "none" else np.mean(O[sel, 0] - R[sel, 0])
print(f"offset {np.round(off, 1)} dB.  bar | ref levels (30-90 90-250 250-600 600-1.5k 1.5-4k 4-11k) | ours-ref")
for i in np.where(ok)[0]:
    print(f"{first[i]:4d} | " + " ".join(f"{v:5.1f}" for v in R[i]) + " | " + " ".join(f"{v:+5.0f}" for v in O[i] - off - R[i]))
