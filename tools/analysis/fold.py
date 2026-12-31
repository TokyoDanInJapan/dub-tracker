"""Refine the tempo near BPM0 from kick-band onsets, then fold onsets and levels per band over the bar (64 bins). Usage: fold.py PATH BPM0 T0 T1"""
import sys, numpy as np
SR = 22050
path, bpm0 = sys.argv[1], float(sys.argv[2])
t0, t1 = float(sys.argv[3]), float(sys.argv[4])
raw = np.fromfile(path, np.float32).reshape(-1, 2); mono = raw.mean(1)
n, hop = 1024, 64
w = np.hanning(n).astype(np.float32); fr = 1 + (len(mono) - n) // hop
freqs = np.fft.rfftfreq(n, 1 / SR); fps = SR / hop
mags = {}
bands = (("kick", 30, 100), ("sub", 100, 200), ("low-mid", 200, 600), ("mid", 600, 3000), ("hat", 6000, 11000))
for name, lo, hi in bands: mags[name] = np.empty(fr, np.float32)
for i in range(0, fr, 4096):
    idx = np.arange(i, min(fr, i + 4096))[:, None] * hop + np.arange(n)[None, :]
    p = np.abs(np.fft.rfft(mono[idx] * w, axis=1)) ** 2
    for name, lo, hi in bands:
        mags[name][i:i+len(idx)] = p[:, (freqs >= lo) & (freqs < hi)].sum(1)
a, b = int(t0 * fps), int(t1 * fps)
def onset(e):
    e = np.log1p(e / (np.median(e) + 1e-12) * 10); return np.maximum(np.diff(e, prepend=e[0]), 0)
# refine tempo with the kick band
k = onset(mags["kick"])[a:b]
best = None
for bpm in np.arange(bpm0 - 0.3, bpm0 + 0.3, 0.005):
    bar = 240 / bpm * fps
    ph = (np.arange(len(k)) % bar) / bar
    h, _ = np.histogram(ph, bins=64, weights=k)
    sharp = (h ** 2).sum() / h.sum() ** 2
    if best is None or sharp > best[0]: best = (sharp, bpm)
bpm = best[1]
print(f"refined tempo {bpm:.3f} BPM")
bar = 240 / bpm * fps
for name, *_ in bands:
    o = onset(mags[name])[a:b]
    lvl = mags[name][a:b]
    ph = (np.arange(len(o)) % bar) / bar
    h, _ = np.histogram(ph, bins=64, weights=o)
    if name == "kick":
        rot = int(np.argmax(h))
    h = np.roll(h, -rot)
    # level envelope through the bar (dB)
    hl, _ = np.histogram(ph, bins=16, weights=lvl); cnt, _ = np.histogram(ph, bins=16)
    hl = np.roll(10 * np.log10(hl / cnt + 1e-12), -rot // 4)
    s = "".join(" .:-=+*#%@"[min(9, int(9 * v / h.max()))] for v in h)
    print(f"{name:8s} |{'|'.join(s[i:i+16] for i in range(0, 64, 16))}|  level/16th: " + " ".join(f"{v - hl.max():.0f}" for v in hl))
