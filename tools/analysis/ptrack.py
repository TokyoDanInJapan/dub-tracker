"""Pitch track: the strongest peak in a band per frame (parabolic interpolation), in cents from a
reference note, every hop, across a time range. Also its level. To see bends and vibrato."""
import sys, numpy as np
SR = 22050
path, t0, t1, lo, hi = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])
n = int(sys.argv[6]) if len(sys.argv) > 6 else 4096; hop = 256
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
f = np.fft.rfftfreq(n * 4, 1 / SR); w = np.hanning(n); m = np.where((f >= lo) & (f < hi))[0]
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
out = []
for a in range(int(t0 * SR), int(t1 * SR), hop):
    p = np.abs(np.fft.rfft(x[a:a + n] * w, n * 4)); k = m[np.argmax(p[m])]
    y0, y1, y2 = np.log(p[k - 1:k + 2] + 1e-12); d = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2)
    fr = (k + d) * SR / (n * 4); mi = 69 + 12 * np.log2(fr / 440); r = int(round(mi))
    out.append((a / SR + n / 2 / SR, fr, f"{PCS[r%12]}{r//12-1}{(mi-r)*100:+3.0f}", 20 * np.log10(p[k] + 1e-12)))
mx = max(o[3] for o in out)
for t, fr, nm, lv in out[::2]:
    print(f"{t:7.3f} {fr:7.2f} {nm:>8s} {lv - mx:5.0f} " + "#" * max(0, int(30 + lv - mx)))
