"""Absolute level of six bands per block of bars, ours minus the reference, and the side/mid of both. No offset is
taken out, so it also shows a mix that is too quiet.
Usage: bandblocks.py REF.json RENDER.f32 [BLOCK=8] [STEM=mix] [BAR0=1]
RENDER may be one part's exact render (then give its STEM), cut to start at BAR0. A dot marks a band silent in both."""
import os, sys; sys.path.append(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 3: sys.exit(__doc__)
from refsong import *
a = sys.argv + [None] * 6
c = cfg(a[1]); o = rd(a[2]); block = int(a[3] or 8); r = ref(c, a[4] or 'mix'); bar0 = int(a[5] or 1)
BANDS = [(35, 90), (90, 250), (250, 600), (600, 1500), (1500, 4000), (4000, 10500)]
n = 4096; w = np.hanning(n)[:, None]; f = np.fft.rfftfreq(n, 1 / SR); masks = [(f >= p) & (f < q) for p, q in BANDS]
def levels(x):
    mid = side = 0; k = 0
    for i in range(0, max(1, len(x) - n), n // 2):
        X = np.fft.rfft(seg(x, i / SR, n) * w, axis=0); k += 1
        mid = mid + abs(X[:, 0] + X[:, 1]) ** 2 / 4; side = side + abs(X[:, 0] - X[:, 1]) ** 2 / 4
    g = lambda p: np.array([10 * np.log10(p[m].sum() / k / n / n * 8 + 1e-10) for m in masks])
    return g(mid + side), g(side) - g(mid)
print('bands Hz', BANDS); T = int(16 * block * c['step'] * SR)
for b in range(bar0, c['bars'] + 1, block):
    t = tour(c, b, 1, bar0)
    if t * SR + T / 2 > len(o): break
    A, sa = levels(seg(r, tref(c, b), T)); O, so = levels(seg(o, t, T)); row = lambda v: ' '.join('%4.0f' % x for x in v)
    print('%4d' % b, 'ref', row(A), '| ours-ref', ' '.join('%+4.0f' % (y - x) if max(x, y) > -65 else '   .' for x, y in zip(A, O)), '| s/m ref', row(sa), 'ours', row(so))
