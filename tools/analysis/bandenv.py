"""Mean envelope (dB, every HOP_MS) of a band after chosen 16th steps over bars BAR0 to BAR1,
with the times to fall 3, 6, 12, 20 and 30 dB from the peak. Frames of N samples are centred at
each time, so the times are not shifted by the frame. Use it for any band and steps, where
env.py has fixed ones. Check a decay here, not only a spectrum: a sound with the right band shape
but too short a decay reads as a level gap in a short window.
Usage: bandenv.py PATH BPM DOWN BAR0 BAR1 LO HI STEPS [DUR_MS=480] [N=1024] [HOP_MS=10]
STEPS is a comma-separated list of 16ths from 1, for example 5,13."""
import sys, numpy as np
SR = 22050
a = sys.argv; p, bpm, down, b0, b1, lo, hi = a[1], float(a[2]), float(a[3]), int(a[4]), int(a[5]), float(a[6]), float(a[7])
steps = [int(s) for s in a[8].split(",")]; D = float(a[9]) if len(a) > 9 else 480; N = int(a[10]) if len(a) > 10 else 1024
H = float(a[11]) if len(a) > 11 else 10
x = np.fromfile(p, np.float32).reshape(-1, 2).mean(1)
st = 60 / bpm / 4; w = np.hanning(N); f = np.fft.rfftfreq(N * 4, 1 / SR); m = (f >= lo) & (f < hi)
T = np.arange(-20, D, H); acc = np.zeros(len(T)); c = 0
for b in range(b0, b1 + 1):
    for s in steps:
        t0 = down + ((b - 1) * 16 + s - 1) * st
        idx = (((t0 + T / 1000) * SR).astype(int))[:, None] - N // 2 + np.arange(N)[None, :]
        if idx[0, 0] < 0 or idx[-1, -1] >= len(x): continue
        acc += (np.abs(np.fft.rfft(x[idx] * w, N * 4, axis=1))[:, m] ** 2).sum(1); c += 1
if c == 0: sys.exit("bandenv.py: no step in that bar range lies inside the file")
e = 10 * np.log10(acc / c + 1e-15); pk = int(np.argmax(e)); e -= e[pk]
def fall(d):
    for i in range(pk, len(T)):
        if e[i] < -d: return f"{T[i]:.0f}"
    return "-"
print(f"{c} hits. peak at {T[pk]:.0f} ms; -3/-6/-12/-20/-30 dB at " + " / ".join(fall(d) for d in (3, 6, 12, 20, 30)) + " ms")
print(" ".join(f"{t:.0f}:{v:.0f}" for t, v in zip(T, e)))
