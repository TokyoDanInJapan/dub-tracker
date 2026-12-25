"""How close renders are to the reference, per section: mean error in dB and correlation of the third-octave levels
of every 16th, against the mix. Score the OLD and NEW render together: a pass must not make a section worse.
Usage: sectionscore.py REF.json RENDER.f32 [RENDER.f32 ...]
REF.json is described in refsong.py. The renders are whole songs, with bar 1 at 0 s."""
import os, sys; sys.path.append(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 3: sys.exit(__doc__)
from refsong import *
c = cfg(sys.argv[1]); paths = sys.argv[2:]; n = min(1920, int(c['step'] * SR))
R = ref(c, 'mix'); X = [rd(p) for p in paths]
print('%-22s' % 'section', ' | '.join('err  corr  ' + p.split('/')[-1] for p in paths))
for name, a, b in c['sections']:
    grid = [(bar, s) for bar in range(a, b + 1) for s in range(1, 17)]
    A = steplevels(R, [tref(c, *g) for g in grid], n); floor = A.max() - 55; p = np.maximum(A, floor); cells = []
    for x in X:
        q = np.maximum(steplevels(x, [tour(c, *g) for g in grid], n), floor)
        cells.append('%4.1f  %.2f' % (abs(p - q).mean(), np.corrcoef((p - p.mean(0)).ravel(), (q - q.mean(0)).ravel())[0, 1]))
    print('%-22s' % f'{name} {a}-{b}', '         | '.join(cells))
