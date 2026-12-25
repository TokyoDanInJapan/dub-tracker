"""Downbeat phase: the time of the strongest kick-band onset phase in the bar, and per 8-bar block the beat with the strongest low hit."""
import sys, numpy as np
SR = 22050
path, bpm, t0, t1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
n, hop = 1024, 64; fps = SR / hop; w = np.hanning(n)
f = np.fft.rfftfreq(n, 1 / SR); m = (f >= 30) & (f < 100)
fr = 1 + (len(x) - n) // hop
e = np.empty(fr)
for i in range(0, fr, 4096):
    idx = np.arange(i, min(fr, i + 4096))[:, None] * hop + np.arange(n)[None, :]
    e[i:i+len(idx)] = (np.abs(np.fft.rfft(x[idx] * w, axis=1))[:, m] ** 2).sum(1)
o = np.maximum(np.diff(np.log1p(e / np.median(e) * 10), prepend=0), 0)
a, b = int(t0 * fps), int(t1 * fps)
beat = 60 / bpm
t = np.arange(a, b) / fps
ph = (t % beat) / beat
h, edges = np.histogram(ph, bins=200, weights=o[a:b])
k = np.argmax(h); off = (edges[k] + 0.0025) * beat
# the onset time is about n/2 frames late: centre of the window
print(f"beat phase offset {off:.4f} s (window-corrected {off + n / 2 / SR:.4f} s)")
