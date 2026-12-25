"""Per block of bars, the chroma correlation of REF bar b with OURS bar b+k, per beat, for k in bars.
Usage: lagcorr.py REF REF_BPM REF_DOWN OURS OUR_BPM OUR_DOWN BAR0 BAR1 BLOCK [LO HI]"""
import sys, numpy as np
SR = 22050
a = sys.argv
if len(a) < 10: sys.exit(__doc__)
def load(p): return np.fromfile(p, np.float32).reshape(-1, 2).mean(1)
r, rb, rd = load(a[1]), float(a[2]), float(a[3])
o, ob, od = load(a[4]), float(a[5]), float(a[6])
b0, b1, blk = int(a[7]), int(a[8]), int(a[9])
lo = float(a[10]) if len(a) > 10 else 180; hi = float(a[11]) if len(a) > 11 else 1600
NF = 8192; w = np.hanning(NF); f = np.fft.rfftfreq(NF, 1 / SR)
sel = (f > lo) & (f < hi)
pc = (np.round(12 * np.log2(f[sel] / 440)) % 12).astype(int)
def chroma(x, bpm, down, bar, bt):
    beat = 60 / bpm; t0 = down + ((bar - 1) * 4 + bt) * beat
    acc = np.zeros(sel.sum()); c = 0
    for cc in range(int(t0 * SR), int((t0 + beat) * SR), NF // 8):
        s = cc - NF // 2
        if s < 0 or s + NF > len(x): continue
        acc += np.abs(np.fft.rfft(x[s:s + NF] * w))[sel] ** 2; c += 1
    ch = np.bincount(pc, acc, 12)
    ch = np.log10(ch + 1e-12); ch -= ch.mean(); return ch / (np.linalg.norm(ch) + 1e-12)
import os
L = int(os.environ.get("LAGS", "4")); lags = list(range(-L, L + 1))
print("bars     " + "".join(f"{k:>6}" for k in lags))
for B in range(b0, b1, blk):
    sc = []
    for k in lags:
        v = []
        for bar in range(B, min(B + blk, b1)):
            for bt in range(4):
                if bar + k < 1: continue
                v.append(chroma(r, rb, rd, bar, bt) @ chroma(o, ob, od, bar + k, bt))
        sc.append(np.mean(v) if v else 0)
    print(f"{B:4d}-{min(B + blk, b1) - 1:<4d}" + "".join(f"{s:6.2f}" for s in sc))
