"""Stem levels against the mix, to attribute a mix gap to a part. For the reference (its mix and
separated stems) and ours (our mix and exact channel renders from demo-stem.ts), each stem's
level per band in dB relative to its own mix's total level, over bars BAR0 to BAR1, and ours
minus the reference. Judge a stem only in its own range: where Demucs bleeds (for example a bass
stem above 500 Hz) only the mix comparison counts.
Usage: stemcmp.py REFDIR REF_DOWN OURDIR OUR_DOWN BPM BAR0 BAR1 NAME=REFSTEM:OURSTEM[+OURSTEM] ...
Each directory holds mix.f32 and the named stems as STEM.f32. A DOWN may be written T@B: bar B is
at T seconds (a render cut to start at bar 61 has 0@61)."""
import sys, numpy as np
SR = 22050; a = sys.argv
rd, od, bpm, b0, b1 = a[1], a[3], float(a[5]), int(a[6]), int(a[7])
bar = 240 / bpm
def downarg(s):
    t, _, b = s.partition("@"); return float(t) - (int(b) - 1) * bar if b else float(t)
rdown, odown = downarg(a[2]), downarg(a[4])
bands = [(30, 60), (60, 120), (120, 250), (250, 500), (500, 1000), (1000, 2000), (2000, 4000), (4000, 8000), (8000, 11000)]
def spec(path, down):
    x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1); s = int((down + (b0 - 1) * bar) * SR); e = int((down + b1 * bar) * SR)
    if s < 0 or e > len(x): sys.exit(f"stemcmp.py: bars {b0}-{b1} are outside {path}")
    x = x[s:e]; N = 8192; w = np.hanning(N); f = np.fft.rfftfreq(N, 1 / SR); acc = 0; c = 0
    for i in range(0, len(x) - N, N // 2): acc = acc + np.abs(np.fft.rfft(x[i:i + N] * w)) ** 2; c += 1
    acc /= c; return np.array([acc[(f >= lo) & (f < hi)].sum() for lo, hi in bands])
db = lambda v, t: 10 * np.log10(v / t + 1e-15)
rm = spec(f"{rd}/mix.f32", rdown); om = spec(f"{od}/mix.f32", odown); rt = rm.sum(); ot = om.sum()
print("band      " + " ".join(f"{lo:>5d}" for lo, _ in bands))
print("mix  ref  " + " ".join(f"{v:5.0f}" for v in db(rm, rt))); print("mix  ours " + " ".join(f"{v:5.0f}" for v in db(om, ot)))
for arg in a[8:]:
    name, pair = arg.split("="); r, o = pair.split(":")
    R = spec(f"{rd}/{r}.f32", rdown); O = sum(spec(f"{od}/{s}.f32", odown) for s in o.split("+"))
    print(f"{name:5s}ref  " + " ".join(f"{v:5.0f}" for v in db(R, rt))); print(f"{name:5s}ours " + " ".join(f"{v:5.0f}" for v in db(O, ot)))
    print(f"{name:5s}diff " + " ".join(f"{v:+5.0f}" for v in db(O, ot) - db(R, rt)))
