"""Per block of N bars: fold over P bars and print the strongest note per 16th (harmonic-summed,
bed-subtracted) on one line per bar of the period, to see where a sequence changes."""
import sys, numpy as np
SR = 22050
path, bpm, down, block, period, lo, hi = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), int(sys.argv[6]), int(sys.argv[7])
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
name = lambda m: f"{PCS[m % 12]}{m // 12 - 1}"
step = 60 / bpm / 4; win = int(step * SR); nz = 1 << 16
f = np.fft.rfftfreq(nz, 1 / SR); w = np.hanning(win)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
notes = list(range(lo, hi + 1))
idx = [[np.where((f > hz(m) * h * 2 ** (-1 / 30)) & (f < hz(m) * h * 2 ** (1 / 30)))[0] for h in (1, 2, 3)] for m in notes]
total = int((len(x) / SR - down) / step)
E = np.zeros((total, len(notes))); L = np.zeros(total)
for k in range(total):
    a = int((down + k * step) * SR); seg = x[a:a + win]
    if len(seg) < win: break
    p = np.abs(np.fft.rfft(seg * w, nz)) ** 2
    E[k] = [p[i1].max() + 0.5 * p[i2].max() + 0.25 * p[i3].max() for i1, i2, i3 in idx[:len(notes)]]
S_ = period * 16
for b0 in range(0, total // 16, block):
    seg = E[b0 * 16:(b0 + block) * 16]
    if len(seg) < S_: break
    fold = np.array([seg[s::S_].mean(0) for s in range(S_)])
    db = 10 * np.log10(fold + 1e-12); rel = db - np.median(db, 0)
    lvl = 10 * np.log10(fold.sum() / S_ + 1e-12)
    t = down + b0 * 16 * step
    for pb in range(period):
        cells = []
        for s in range(16):
            r = rel[pb * 16 + s]; i = int(np.argmax(r))
            cells.append(f"{name(notes[i]):>4}" if r[i] > 6 else "   .")
        tag = f"{b0+1:3d} {int(t//60)}:{int(t%60):02d} {lvl:5.1f}" if pb == 0 else " " * 15
        print(f"{tag} |" + "".join(cells))
