"""Is a hit the same every bar? The best correlation of each bar's hit with the first bar's, over
lags of ±18 ms. Above about 0.9 is one sample or a repeatable voice, so averaging bars is safe. Low values mean another part
overlaps, a free-running oscillator or noise.
Usage: repeathit.py PATH BPM DOWN BARS STEPS [LEN_MS=160]   (BARS 85-91 or a list, STEPS 2,5,8)
A DOWN may be written T@B. Choose bars where the part plays alone."""
import sys, numpy as np
SR = 22050; a = sys.argv
if len(a) < 6: sys.exit(__doc__)
def downarg(s, bar):
    t, _, b = s.partition("@"); return float(t) - (int(b) - 1) * bar if b else float(t)
def barlist(s):
    return [k for p in s.split(",") for k in (range(int(p.split("-")[0]), int(p.split("-")[1]) + 1) if "-" in p else [int(p)])]
bar = 240 / float(a[2]); d = downarg(a[3], bar); bars = barlist(a[4]); L = int((float(a[6]) if len(a) > 6 else 160) / 1000 * SR)
x = np.fromfile(a[1], np.float32).reshape(-1, 2).mean(1)
for st in (float(v) for v in a[5].split(",")):
    seg = []
    for b in bars:
        s = int((d + (b - 1 + (st - 1) / 16) * bar) * SR)
        if s < 400 or s + L + 400 > len(x): sys.exit(f"repeathit.py: bar {b} is outside the file")
        seg.append(x[s - 400:s + L + 400])
    ref = seg[0][400:400 + L]; out = []
    for b, y in zip(bars, seg):
        c = [ref @ y[k:k + L] / np.sqrt((ref @ ref) * (y[k:k + L] @ y[k:k + L]) + 1e-20) for k in range(801)]
        k = int(np.argmax(np.abs(c))); out.append(f"{b}: {c[k]:+.2f} ({(k - 400) / SR * 1000:+.1f} ms)")
    print(f"step {st:g}  " + "  ".join(out))
