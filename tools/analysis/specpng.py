"""Log-frequency spectrogram PNG of a stretch of a track, with 16th-step gridlines (red at bars,
yellow at beats when T0 is a downbeat). No matplotlib.
Usage: specpng.py PATH OUT.png T0 DUR BPM [FMIN=30] [FMAX=11000] [N=4096]
Each column shows the frame of N samples centred at its time, so an event sits on its gridline.
(Frames placed by their start showed events N/2 samples early: 93 ms with N=4096.)"""
import sys, zlib, struct, numpy as np
SR = 22050
path, out, t0, dur, bpm = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])
fmin, fmax = float(sys.argv[6]) if len(sys.argv) > 6 else 30, float(sys.argv[7]) if len(sys.argv) > 7 else 11000
n = int(sys.argv[8]) if len(sys.argv) > 8 else 4096
W, H = 1400, 500
x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
mono = np.concatenate([np.zeros(n, np.float32), x, np.zeros(n, np.float32)])  # silence outside the file
w = np.hanning(n)
f = np.fft.rfftfreq(n, 1 / SR)
centres = ((t0 + np.arange(W) / (W - 1) * dur) * SR).astype(int) + n  # column j is at t0 + j/(W-1) x DUR
img = np.zeros((H, W))
logf = np.exp(np.linspace(np.log(fmax), np.log(fmin), H))
bins = np.clip(np.searchsorted(f, logf), 1, len(f) - 1)
for j, c in enumerate(centres):
    seg = mono[max(0, c - n // 2):c + n // 2]
    if len(seg) < n: seg = np.zeros(n, np.float32)
    s = np.abs(np.fft.rfft(seg * w)) ** 2
    img[:, j] = 10 * np.log10(s[bins] + 1e-12)
img -= img.max()
v = np.clip((img + 80) / 80, 0, 1)
# colour map: black -> blue -> orange -> white
r = np.clip(v * 2 - 0.6, 0, 1); g = np.clip(v * 1.6 - 0.7, 0, 1); b = np.clip(np.sin(v * np.pi) * 0.9 + (v > 0.9) * v, 0, 1)
rgb = (np.stack([r, g, b], -1) * 255).astype(np.uint8)
step = 60 / bpm / 4
for k in range(int(dur / step) + 1):
    x = int(k * step / dur * (W - 1))
    if 0 <= x < W:
        rgb[:, x] = [90, 90, 90] if k % 4 else ([200, 200, 60] if k % 16 else [255, 60, 60])
for hz in (50, 100, 200, 500, 1000, 2000, 5000, 10000):
    y = int(np.argmin(np.abs(logf - hz)))
    rgb[y, ::6] = [60, 160, 60]
raw_rows = b"".join(b"\x00" + rgb[y].tobytes() for y in range(H))
def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw_rows, 6)) + chunk(b"IEND", b"")
open(out, "wb").write(png)
