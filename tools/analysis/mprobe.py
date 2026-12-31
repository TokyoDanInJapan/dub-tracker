"""Melody note probe: for a note at (bar of an 8-bar phrase, 16th step), median pitch contour and
level over all repeats of the phrase, in a band around the note. Plus the level of harmonics 1-6
in the 100-300 ms after onset, relative to the fundamental."""
import sys, numpy as np
SR = 22050
path, bpm, down, reps = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4])
specs = [s.split(":") for s in sys.argv[5:]]  # bar:step:midi
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
step = 60 / bpm / 4; n = 2048; hop = 220; L = 45
f = np.fft.rfftfreq(n * 8, 1 / SR); w = np.hanning(n)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
# The static bed: the median power spectrum over every 16th of the analysed repeats, subtracted
# before peak picking, so held chord notes and their harmonics do not mask the melody.
bed = np.median([np.abs(np.fft.rfft(x[int((down + k * step) * SR) - n // 2:int((down + k * step) * SR) + n // 2] * w, n * 8)) ** 2
                 for k in range(0, reps * 128, 1)], 0)
for bar, st, mi in specs:
    bar, st, mi = int(bar), int(st), int(mi)
    c = hz(mi); m = np.where((f > c * 2 ** (-1.5 / 12)) & (f < c * 2 ** (1.5 / 12)))[0]
    F = []; E = []; H = []
    for r in range(reps):
        t = down + (r * 128 + (bar - 1) * 16 + st - 1) * step
        fr = []; lv = []; hs = np.zeros(6)
        for k in range(L):
            a = int(t * SR) + k * hop - n // 2
            p = np.maximum(np.abs(np.fft.rfft(x[a:a + n] * w, n * 8)) ** 2 - bed, 1e-9); i = m[np.argmax(p[m])]
            fr.append(1200 * np.log2(f[i] / c)); lv.append(10 * np.log10(p[i] + 1e-12))
            if 10 <= k < 30:
                for h in range(6):
                    mh = (f > c * (h + 1) * 2 ** (-0.5 / 12)) & (f < c * (h + 1) * 2 ** (0.5 / 12))
                    hs[h] += p[mh].max()
        F.append(fr); E.append(lv); H.append(10 * np.log10(hs + 1e-12))
    F = np.median(F, 0); E = np.median(E, 0); E -= E.max(); H = np.median(H, 0); H -= H[0]
    print(f"bar {bar} step {st} note {mi}: cents/dB every 20 ms: " + " ".join(f"{F[k]:+.0f}/{E[k]:.0f}" for k in range(0, L, 2)))
    print(f"   harmonics 2-6 vs fundamental (dB): " + " ".join(f"{v:+.0f}" for v in H[1:]))
