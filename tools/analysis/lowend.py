"""Bars where the low end drops out: 45-75 Hz, 60 to 180 ms after each downbeat, ours minus the reference's mix. Bars
more than 8 dB below the song's median suggest that the kick and sub cancel. Confirm by rendering each alone and both
together. Run it on a render without joins (tools/render.ts), because fullrender.sh can lose a held sub at its joins.
Usage: lowend.py REF.json RENDER.f32"""
import os, sys; sys.path.append(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) != 3: sys.exit(__doc__)
from refsong import *
c = cfg(sys.argv[1]); r = ref(c, 'mix').mean(1); o = rd(sys.argv[2]).mean(1); n = int(.12 * SR)
f = np.fft.rfftfreq(1 << 14, 1 / SR); band = (f >= 45) & (f <= 75); rows = []
def low(x, t):
    y = x[int((t + .06) * SR):][:n]
    return None if len(y) < n else 10 * np.log10((abs(np.fft.rfft(y * np.hanning(n), 1 << 14)) ** 2)[band].sum() + 1e-9)
for b in range(1, int(len(o) / SR / c['step'] / 16)):
    u, v = low(r, tref(c, b)), low(o, tour(c, b))
    if u is not None and v is not None: rows.append((b, u, v))
top = max(u for _, u, _ in rows); loud = [(b, v - u) for b, u, v in rows if u > top - 10]; med = np.median([d for _, d in loud])
bad = [f'{b} ({d - med:+.0f})' for b, d in loud if d - med < -8]
print('median %+.1f dB, %d loud bars, %d far below:' % (med, len(loud), len(bad)), ' '.join(bad) or 'none')
