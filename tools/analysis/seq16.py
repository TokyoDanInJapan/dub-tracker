"""Fold a section over N bars at 16th steps; score each MIDI note by harmonic-summed energy
(fundamental + 2nd + 3rd), subtract each note's median over the steps (the static bed), and
print the strongest notes per step. Resolves sequenced lines better than single peaks."""
import sys, numpy as np
SR = 22050
path, bpm, down, t0, t1, bars, lo, hi = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5]), int(sys.argv[6]), int(sys.argv[7]), int(sys.argv[8])
top = int(sys.argv[9]) if len(sys.argv) > 9 else 3
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
name = lambda m: f"{PCS[m % 12]}{m // 12 - 1}"
step = 60 / bpm / 4; win = int(step * SR * 1.0); nz = 1 << 16
f = np.fft.rfftfreq(nz, 1 / SR); w = np.hanning(win)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
notes = list(range(lo, hi + 1))
def bandE(p, c):
    k = (f > c * 2 ** (-1 / 30)) & (f < c * 2 ** (1 / 30)); return p[k].max() if k.any() else 0
S_ = bars * 16
acc = np.zeros((S_, len(notes))); cnt = np.zeros(S_)
k = 0
while True:
    t = down + k * step
    if t < t0: k += 1; continue
    if t + step > t1: break
    a = int(t * SR); p = np.abs(np.fft.rfft(x[a:a + win] * w, nz)) ** 2
    s = k % S_
    acc[s] += [bandE(p, hz(m)) + 0.5 * bandE(p, 2 * hz(m)) + 0.25 * bandE(p, 3 * hz(m)) for m in notes]
    cnt[s] += 1; k += 1
db = 10 * np.log10(acc / cnt[:, None] + 1e-12)
rel = db - np.median(db, axis=0)
print(f"folded {int(cnt.min())} repeats of {bars} bars; notes {name(lo)}-{name(hi)}; dB above each note's median")
for b in range(bars):
    cells = []
    for s in range(16):
        r = rel[b * 16 + s]; o = np.argsort(-r)[:top]
        cells.append("/".join(f"{name(notes[i])}{r[i]:+.0f}" for i in o if r[i] > 2) or ".")
    print(f"bar {b+1}:")
    for s in range(16): print(f"   {s+1:2d} {cells[s]}")
