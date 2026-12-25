"""Long sustained tones ("whines"): follow spectral peaks that persist, and report each one's start
(bar and 16th from the downbeat), length, pitch (note and cents), pitch movement (drift from start
to end, and its range), level and envelope (time to peak, decay to the end).

Usage: longtones.py PATH BPM DOWN T0 T1 [LO=600 HI=6000 MIN_SECONDS=1.0 MAX_GAP_FRAMES=2 MIN_LEVEL_DB=-99]
MAX_GAP_FRAMES bridges dropouts (one frame is 23 ms); MIN_LEVEL_DB hides quiet tones.
"""
import sys
import numpy as np

SR = 22050
path, bpm, down, t0, t1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])
lo = float(sys.argv[6]) if len(sys.argv) > 6 else 600.
hi = float(sys.argv[7]) if len(sys.argv) > 7 else 6000.
min_s = float(sys.argv[8]) if len(sys.argv) > 8 else 1.0
max_gap = int(sys.argv[9]) if len(sys.argv) > 9 else 2
min_level = float(sys.argv[10]) if len(sys.argv) > 10 else -99.
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
n, hop = 8192, 512
w = np.hanning(n); f = np.fft.rfftfreq(n, 1 / SR); band = np.where((f >= lo) & (f < hi))[0]
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
step = 60 / bpm / 4

frames = []
for a in range(int(t0 * SR), min(int(t1 * SR), len(x)) - n, hop):
    p = np.abs(np.fft.rfft(x[a:a + n] * w)) ** 2
    d = 10 * np.log10(p + 1e-12)
    floor = np.median(d[band])
    pk = []
    for i in band[2:-2]:
        if d[i] > d[i - 1] and d[i] >= d[i + 1] and d[i] > floor + 18 and d[i] == d[i - 6:i + 7].max():
            y0, y1, y2 = d[i - 1], d[i], d[i + 1]; off = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2)
            pk.append(((i + off) * SR / n, d[i]))
    frames.append(((a + n / 2) / SR, pk))

# Link peaks frame to frame within 40 cents; allow 2 missing frames.
tracks, live = [], []
for t, pk in frames:
    used = set()
    for tr in live:
        best = None
        for j, (fr, lv) in enumerate(pk):
            if j in used: continue
            c = abs(1200 * np.log2(fr / tr["f"][-1]))
            if c < 40 and (best is None or c < best[0]): best = (c, j)
        if best:
            j = best[1]; used.add(j); tr["t"].append(t); tr["f"].append(pk[j][0]); tr["l"].append(pk[j][1]); tr["gap"] = 0
        else:
            tr["gap"] += 1
    for j, (fr, lv) in enumerate(pk):
        if j not in used: live.append({"t": [t], "f": [fr], "l": [lv], "gap": 0})
    done = [tr for tr in live if tr["gap"] > max_gap]
    tracks += done
    live = [tr for tr in live if tr["gap"] <= max_gap]
tracks += live

def name(fr):
    m = 69 + 12 * np.log2(fr / 440); r = int(round(m)); return f"{PCS[r % 12]}{r // 12 - 1}{(m - r) * 100:+.0f}"

out = [tr for tr in tracks if tr["t"][-1] - tr["t"][0] >= min_s]
out.sort(key=lambda tr: tr["t"][0])
top = max((max(tr["l"]) for tr in out), default=0)
print(f"{len(out)} tones of at least {min_s} s between {lo:.0f} and {hi:.0f} Hz")
out = [tr for tr in out if max(tr["l"]) - top >= min_level]
print(f"{len(out)} at or above {min_level:.0f} dB")
for tr in out:
    t, fr, lv = np.array(tr["t"]), np.array(tr["f"]), np.array(tr["l"])
    k = (t[0] - down) / step; bar, st = int(k // 16) + 1, k % 16 + 1
    cents = 1200 * np.log2(fr / np.median(fr))
    pk_i = int(np.argmax(lv))
    print(f"bar {bar:4d} step {st:5.1f}  {t[-1] - t[0]:5.2f} s  {name(np.median(fr)):>8s}  drift {cents[-1] - cents[0]:+5.0f}c  range {cents.min():+4.0f}..{cents.max():+4.0f}c"
          f"  level {lv.max() - top:+5.1f} dB  peak at {t[pk_i] - t[0]:4.2f} s  end {lv[-1] - lv.max():+5.1f} dB")
