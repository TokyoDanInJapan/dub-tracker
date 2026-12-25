"""Average envelope (dB, per 10 ms) of a band after chosen 16th steps, over a bar range, for a
track. Shows each instrument's attack, length and decay. Also the time to fall 6, 12, 20 dB."""
import sys, numpy as np
SR = 22050
path, bpm, down, b0, b1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
step = 60 / bpm / 4
n, hop = 512, 110  # ~5 ms hop
f = np.fft.rfftfreq(n, 1 / SR); w = np.hanning(n)
tests = {"kick 30-90 @beats": ((30, 90), [1, 5, 9, 13]), "bass 80-110 @3,11": ((80, 110), [3, 11]),
         "snare 1.5-5k @5,13": ((1500, 5000), [5, 13]), "mids 300-1200 @2,7,14": ((300, 1200), [2, 7, 14]),
         "hat 6-11k @3,7,11,15": ((6000, 11000), [3, 7, 11, 15])}
L = int(0.6 * SR / hop)
for name, ((lo, hi), steps) in tests.items():
    m = (f >= lo) & (f < hi); acc = np.zeros(L); cnt = 0
    for b in range(b0 - 1, b1):
        for s in steps:
            a = int((down + (b * 16 + s - 1) * step) * SR) - 2 * hop
            idx = a + np.arange(L)[:, None] * hop + np.arange(n)[None, :]
            if idx[-1, -1] >= len(x): continue
            acc += (np.abs(np.fft.rfft(x[idx] * w, axis=1))[:, m] ** 2).sum(1); cnt += 1
    e = 10 * np.log10(acc / cnt + 1e-12); pk = int(np.argmax(e[:20])); e -= e[pk]
    floor = np.median(e[int(0.5 * SR / hop):]) if False else None
    t = lambda d: next(((i - pk) * hop / SR * 1000 for i in range(pk, L) if e[i] < -d), float('nan'))
    rise = (pk - 2) * hop / SR * 1000
    print(f"{name:24s} peak@{rise:4.0f}ms  -6dB {t(6):4.0f}ms  -12dB {t(12):4.0f}ms  -20dB {t(20):4.0f}ms | " + " ".join(f"{v:.0f}" for v in e[pk:pk + 100:5]))
