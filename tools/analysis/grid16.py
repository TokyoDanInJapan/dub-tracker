"""Per 16th of the bar: onset strength and level per band (kick, bass, chord, presence, hat),
folded over a time range. Usage: grid16.py PATH BPM DOWN T0 T1

"on" rows: the summed onset strength per step (0 to 9). An onset up to a quarter step early
counts for the step, since attacks lead the grid a little.
"lvl" rows: each step is measured from its own onset. Its level in a bar is the peak band power
over 1024-sample frames centred from the step's start to 60 ms after it (and never so late that
a frame reaches the next step). The rows give the power mean over bars, in dB under the loudest
step. A frame centred late in the step would catch the next step's attack, so the last 16th
before each beat would read the kick."""
import sys, numpy as np
SR = 22050
path, bpm, down, t0, t1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])
raw = np.fromfile(path, np.float32).reshape(-1, 2); mono = raw.mean(1)
n, hop = 1024, 32; w = np.hanning(n)
f = np.fft.rfftfreq(n, 1 / SR)
a, b = int(t0 * SR), int(t1 * SR)
fr = (b - a - n) // hop
bands = (("kick", 30, 90), ("bass", 90, 250), ("chord", 250, 1500), ("pres", 1500, 5000), ("hat", 6000, 11000))
masks = [(f >= lo) & (f < hi) for _, lo, hi in bands]
E = {k: np.empty(fr) for k, *_ in bands}
for i in range(0, fr, 4096):
    j = np.arange(i, min(fr, i + 4096))
    idx = a + j[:, None] * hop + np.arange(n)[None, :]
    p = np.abs(np.fft.rfft(mono[idx] * w, axis=1)) ** 2
    for (k, *_), m in zip(bands, masks): E[k][j] = p[:, m].sum(1)
t = t0 + (np.arange(fr) * hop + n / 2) / SR
step = 60 / bpm / 4
pos = ((t - down) / step) % 16  # 0 = downbeat
# Levels from each step's onset: frames centred 0 to 60 ms after the step's start.
late = max(0.0, min(0.060, step - n / 2 / SR))
offs = np.arange(0, late + 1e-9, 0.005)
k0, k1 = int(np.ceil((t0 - down) / step + 0.5)), int(np.floor((t1 - down - late) / step - 0.5))
pk = np.zeros((len(bands), 16)); cnt = np.zeros(16)
for k in range(k0, k1):
    c = ((down + k * step + offs) * SR).astype(int)
    idx = c[:, None] - n // 2 + np.arange(n)[None, :]
    if idx[0, 0] < 0 or idx[-1, -1] >= len(mono): continue
    p = np.abs(np.fft.rfft(mono[idx] * w, axis=1)) ** 2
    for j, m in enumerate(masks): pk[j, k % 16] += p[:, m].sum(1).max()
    cnt[k % 16] += 1
print("step:      " + " ".join(f"{s+1:>3}" for s in range(16)))
for j, (k, *_) in enumerate(bands):
    e = np.log1p(E[k] / np.median(E[k]) * 10); o = np.maximum(np.diff(e, prepend=e[0]), 0)
    h = np.zeros(16)
    s = np.floor(pos + 0.25).astype(int) % 16  # onset may lead a little
    np.add.at(h, s, o)
    lv = 10 * np.log10(pk[j] / np.maximum(cnt, 1) + 1e-15); lv -= lv.max()
    print(f"{k:6s} on  " + " ".join(f"{v:>3.0f}" for v in h / h.max() * 9))
    print(f"{'':6s} lvl " + " ".join(f"{v:>3.0f}" for v in lv))
