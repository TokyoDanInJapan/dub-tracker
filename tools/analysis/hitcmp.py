"""The same hits in the reference and in ours, side by side: partials with cents and levels, the envelope per 15 ms
(from 30 ms before the hit), and the centroid per 30 ms.
Usage: hitcmp.py REF.json STEM RENDER.f32 BAR0 LO HI BAR:STEP,BAR:STEP,... [OFFSET=.03] [N=2600]
BAR0 is the render's first bar. RENDER '-' prints the reference only. Steps may be fractional. The partials are read
from OFFSET seconds after the hit, over N samples."""
import os, sys; sys.path.append(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 8: sys.exit(__doc__)
from refsong import *
a = sys.argv[1:]; c = cfg(a[0]); lo, hi = float(a[4]), float(a[5]); hits = [(int(b), float(s)) for b, s in (h.split(':') for h in a[6].split(','))]
off = float(a[7]) if len(a) > 7 else .03; n = int(a[8]) if len(a) > 8 else 2600
def show(tag, x, t):
    M = max(16384, n); w = np.hanning(n)[:, None]; f = np.fft.rfftfreq(M, 1 / SR)
    P = np.mean([(abs(np.fft.rfft(seg(x, t(*h) + off, n) * w, M, axis=0)) ** 2).sum(1) for h in hits], 0); d = 10 * np.log10(P / n / n * 8 + 1e-12)
    p = [i for i in range(2, len(d) - 2) if lo < f[i] < hi and d[i] == d[i-2:i+3].max() and d[i] >= d[max(0, i-9):i+10].max()]
    p = sorted(sorted(p, key=lambda i: -d[i])[:14])
    print(tag, 'peaks', ' '.join(f'{f[i]:.0f}/{note(f[i])}:{d[i]:.0f}' for i in p))
    env = []
    for h in hits:
        y = seg(x, t(*h) - .03 - 2000 / SR, 2000 + int(.42 * SR) + 4000); F = np.fft.rfft(y, axis=0); g = np.fft.rfftfreq(len(y), 1 / SR)
        F[(g < lo) | (g > hi)] = 0; y = np.fft.irfft(F, len(y), axis=0)[2000:]
        env.append([(y[int(k * .015 * SR):int((k + 1) * .015 * SR)] ** 2).sum(1).mean() for k in range(28)])
    print('    env     ', ' '.join('%.0f' % v for v in 10 * np.log10(np.mean(env, 0) + 1e-9)))
    cen = []; g = np.fft.rfftfreq(700, 1 / SR); m = (g > lo) & (g < hi)
    for u in np.arange(-.02, .32, .03):
        P = sum((abs(np.fft.rfft(seg(x, t(*h) + u, 700) * np.hanning(700)[:, None], axis=0)) ** 2).sum(1) for h in hits)
        cen.append((g[m] * P[m]).sum() / (P[m].sum() + 1e-20))
    print('    centroid', ' '.join('%.0f' % v for v in cen))
show('ref', ref(c, a[1]), lambda b, s: tref(c, b, s))
if a[2] != '-': show('our', rd(a[2]), lambda b, s: tour(c, b, s, int(a[3])))
