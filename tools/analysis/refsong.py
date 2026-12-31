"""Shared by sectionscore.py, bandblocks.py, wherediff.py, hitcmp.py and lowend.py: the reference's grid and stems.
REF.json describes one reference:
  {"bpm": 174.0, "downs": [[1, 0.4317]], "bars": 216, "stems": "path/to/stems",
   "sections": [["intro", 1, 16], ["drop", 49, 64]]}
downs: [first bar it applies to, seconds of BAR 1 on that grid]. Give a second pair when the recording jumps.
stems: the output folder of separate.sh, relative to REF.json. Without it, the stems are read from
~/.cache/dub-techno-sep/stems/<name of REF.json's folder> (or $DUBTRACKER_SEP_ENV/stems/...).
Our own render always has bar 1 at 0 s, or bar BAR0 for a cut."""
import json, os, numpy as np
SR = 22050
NAMES = 'C C# D D# E F F# G G# A A# B'.split()

def cfg(path):
    c = json.load(open(path)); here = os.path.dirname(os.path.abspath(path))
    env = os.environ.get('DUBTRACKER_SEP_ENV') or os.path.expanduser('~/.cache/dub-techno-sep')
    c['stems'] = os.path.join(here, os.path.expanduser(c['stems'])) if 'stems' in c else f'{env}/stems/{os.path.basename(here)}'
    c['step'] = 60 / c['bpm'] / 4
    return c

def rd(path): return np.fromfile(path, np.float32).reshape(-1, 2)
def ref(c, stem): return rd(f"{c['stems']}/{stem}.f32")

def tref(c, bar, step=1):
    """Seconds of a bar and step in the reference."""
    d = c['downs'][0][1]
    for first, t in c['downs']:
        if bar >= first: d = t
    return d + ((bar - 1) * 16 + step - 1) * c['step']

def tour(c, bar, step=1, bar0=1):
    """Seconds of a bar and step in our render, which starts at bar0."""
    return ((bar - bar0) * 16 + step - 1) * c['step']

def note(f):
    m = 69 + 12 * np.log2(f / 440); r = int(round(m))
    return f'{NAMES[r % 12]}{r // 12 - 1}{100 * (m - r):+.0f}'

def seg(x, t, n):
    """n samples from t seconds, with silence outside the file."""
    i = int(round(t * SR)); a = max(0, i); y = x[a:max(a, i + n)]; pre = min(n, a - i)
    if pre: y = np.vstack([np.zeros((pre, 2)), y])[:n]
    return y if len(y) == n else np.vstack([y, np.zeros((n - len(y), 2))])

EDGES = [40 * 2 ** (i / 3) for i in range(25)]

def steplevels(x, times, n):
    """Third-octave levels in dB, one row per time: n samples from each, Hann window."""
    w = np.hanning(n)[:, None]; f = np.fft.rfftfreq(4096, 1 / SR); out = []
    for t in times:
        p = (abs(np.fft.rfft(seg(x, t, n) * w, 4096, axis=0)) ** 2).sum(1)
        out.append([p[(f >= a) & (f < b)].sum() for a, b in zip(EDGES, EDGES[1:])])
    return 10 * np.log10(np.array(out) / n / n * 8 + 1e-9)
