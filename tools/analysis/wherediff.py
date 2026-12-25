"""Where a section's error comes from: mean absolute error (and signed mean) against the mix, per third octave and
per 16th step. Use it when sectionscore.py shows a section that got worse.
Usage: wherediff.py REF.json BAR0 BAR1 RENDER.f32 [RENDER.f32 ...]
BAR1 is included. The renders are whole songs, with bar 1 at 0 s."""
import os, sys; sys.path.append(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 5: sys.exit(__doc__)
from refsong import *
c = cfg(sys.argv[1]); grid = [(b, s) for b in range(int(sys.argv[2]), int(sys.argv[3]) + 1) for s in range(1, 17)]
A = steplevels(ref(c, 'mix'), [tref(c, *g) for g in grid], 1700); floor = A.max() - 55; A = np.maximum(A, floor)
for path in sys.argv[4:]:
    e = (np.maximum(steplevels(rd(path), [tour(c, *g) for g in grid], 1700), floor) - A).reshape(-1, 16, len(EDGES) - 1)
    print(path.split('/')[-1], 'mean abs %.2f' % abs(e).mean())
    print('  by band  ', ' '.join('%d:%.1f(%+.0f)' % v for v in zip(EDGES, abs(e).mean((0, 1)), e.mean((0, 1)))))
    print('  by step  ', ' '.join('%d:%.1f(%+.0f)' % (i + 1, v, m) for i, (v, m) in enumerate(zip(abs(e).mean((0, 2)), e.mean((0, 2))))))
