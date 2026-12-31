"""Stacked linear-frequency spectrograms of the same bars in several files, to compare by eye. One
voice shows as evenly spaced lines, a chord as uneven ones, a moving filter as a moving edge, and
noise as texture. Grid: red at bars, yellow at beats, grey dots at 16ths.
Usage: specpair.py OUT.png BPM BAR0 NBARS FMIN FMAX N PATH DOWN [PATH DOWN ...]
NBARS may be a fraction. N is the window in samples: 1024 for attacks, 2048 in general, 3072 or more for pitch.
A DOWN may be written T@B: bar B is at T seconds. Each panel has its own scale: 45 dB under its
99.7th percentile. So compare shapes and timing here, not levels."""
import sys, zlib, struct, numpy as np
SR = 22050; W, H = 1500, 430
def downarg(s, bar):
    t, _, b = s.partition("@"); return float(t) - (int(b) - 1) * bar if b else float(t)
a = sys.argv
if len(a) < 10 or len(a) % 2: sys.exit(__doc__)
out, bpm, b0, nb, fmin, fmax, n = a[1], float(a[2]), float(a[3]), float(a[4]), float(a[5]), float(a[6]), int(a[7])
bar = 240 / bpm; rows = []
for path, down in zip(a[8::2], a[9::2]):
    x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
    t0 = downarg(down, bar) + (b0 - 1) * bar
    if t0 < 0 or (t0 + nb * bar) * SR > len(x): sys.exit(f"specpair.py: {path}: bars {b0:g} to {b0 + nb:g} are outside the file")
    x = np.concatenate([np.zeros(n, np.float32), x, np.zeros(n, np.float32)])
    c = ((t0 + np.arange(W) / W * nb * bar) * SR).astype(int) + n
    w = np.hanning(n); bins = np.clip(np.round(np.linspace(fmax, fmin, H) / (SR / (2 * n))).astype(int), 1, n)
    img = np.stack([20 * np.log10(np.abs(np.fft.rfft(x[k - n // 2:k + n // 2] * w, 2 * n))[bins] + 1e-9) for k in c], 1)
    v = np.clip((img - np.percentile(img, 99.7) + 45) / 45, 0, 1)
    rgb = np.stack([np.clip(v * 2 - 0.6, 0, 1), np.clip(v * 1.6 - 0.7, 0, 1), np.clip(np.sin(v * np.pi) * 0.9 + (v > 0.9) * v, 0, 1)], -1)
    rgb = (rgb * 255).astype(np.uint8)
    for k in range(int(nb * 16) + 1):
        col = min(W - 1, int(k / (nb * 16) * W))
        rgb[::1 if k % 16 == 0 else 3, col] = [200, 60, 60] if k % 16 == 0 else [160, 160, 40] if k % 4 == 0 else [70, 70, 70]
    rows += [rgb, np.full((6, W, 3), 255, np.uint8)]
im = np.concatenate(rows[:-1])
def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
raw = b"".join(b"\x00" + r.tobytes() for r in im)
open(out, "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, im.shape[0], 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))
