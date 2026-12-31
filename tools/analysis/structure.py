"""Per 8 bars: band levels, side/mid above 150 Hz, top chroma 120-1500 Hz and bass chroma 35-120 Hz. Usage: structure.py PATH BPM"""
import sys, numpy as np
SR = 22050
path, bpm = sys.argv[1], float(sys.argv[2])
raw = np.fromfile(path, np.float32).reshape(-1, 2); L, R = raw[:, 0], raw[:, 1]; mono = (L + R) / 2; side = (L - R) / 2
bar = 240 / bpm
seg = 8 * bar
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
n = 8192
f = np.fft.rfftfreq(n, 1 / SR)
w = np.hanning(n)
def spec(x):
    hop = n // 2
    fr = 1 + (len(x) - n) // hop
    acc = np.zeros(n // 2 + 1)
    for i in range(fr): acc += np.abs(np.fft.rfft(x[i*hop:i*hop+n] * w)) ** 2
    return acc / max(fr, 1)
bands = [(20, 60), (60, 120), (120, 250), (250, 600), (600, 1500), (1500, 4000), (4000, 11000)]
print(f"{'time':>5} {'bar':>4} | " + " ".join(f"{lo}-{hi}".rjust(8) for lo, hi in bands) + " | side | chroma 120-1500 top4 | bass 35-120 top2")
t = 0.0; b = 1
while t + seg <= len(mono) / SR + 1:
    a, e = int(t * SR), int(min(len(mono), (t + seg) * SR))
    if e - a < n * 2: break
    p = spec(mono[a:e]); ps = spec(side[a:e])
    row = []
    for lo, hi in bands:
        m = (f >= lo) & (f < hi); row.append(10 * np.log10(p[m].sum() + 1e-12))
    sd = 10 * np.log10(ps[(f > 150)].sum() / (p[(f > 150)].sum() + 1e-12))
    m = (f >= 120) & (f < 1500)
    pc = np.round(69 + 12 * np.log2(f[m] / 440)).astype(int) % 12
    ch = np.array([p[m][pc == i].sum() for i in range(12)]); ch /= ch.max()
    mb = (f >= 35) & (f < 120)
    pcb = np.round(69 + 12 * np.log2(f[mb] / 440)).astype(int) % 12
    bc = np.array([p[mb][pcb == i].sum() for i in range(12)]); bc /= bc.max()
    top = " ".join(f"{PCS[i]}{ch[i]:.1f}" for i in np.argsort(-ch)[:4])
    btop = " ".join(f"{PCS[i]}{bc[i]:.1f}" for i in np.argsort(-bc)[:2])
    print(f"{int(t//60)}:{int(t%60):02d} {b:4d} | " + " ".join(f"{v:8.1f}" for v in row) + f" | {sd:4.0f} | {top} | {btop}")
    t += seg; b += 8
