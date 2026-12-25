"""Per-16th energy at chosen pitches, folded over many bars on the beat grid."""
import sys, numpy as np
SR = 22050
path, bpm, down, t0, t1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])
notes = [(n, float(f)) for n, f in (x.split("=") for x in sys.argv[6].split(","))]
raw = np.fromfile(path, np.float32).reshape(-1, 2); mono = raw.mean(1); side = (raw[:, 0] - raw[:, 1]) / 2
step = 60 / bpm / 4; win = int(step * SR); nz = 1 << 15
f = np.fft.rfftfreq(nz, 1 / SR)
acc = {n: np.zeros(16) for n, _ in notes}; cnt = np.zeros(16)
k = 0
while True:
    t = down + k * step
    k += 1
    if t < t0: continue
    if t + step > t1: break
    a = int(t * SR); s = (k - 1) % 16
    p = np.abs(np.fft.rfft(mono[a:a+win] * np.hanning(win), nz)) ** 2
    for n, hz in notes:
        m = (f > hz * 0.985) & (f < hz * 1.015); acc[n][s] += p[m].sum()
    cnt[s] += 1
print("step   " + "".join(f"{i+1:>5}" for i in range(16)))
for n, _ in notes:
    v = 10 * np.log10(acc[n] / cnt + 1e-12); 
    print(f"{n:6s} " + "".join(f"{x - v.max():5.0f}" for x in v) + f"   (max {v.max():.0f})")
