"""Independent M20 spectral acceptance (NumPy; inputs from m20_tests).
M20_MEASURE_DIR=... cargo test --release --lib m20_tests -- --nocapture
python3 tests/m20-spectrum.py PATH
"""
import json
import sys
from pathlib import Path
import numpy as np

root = Path(sys.argv[1])
sr = 48000
powers = []
for n in [2, 7]:
    x = np.fromfile(root / f"unison{n}.f32", dtype="<f4").astype(float)
    assert len(x) == 4 * sr
    powers.append(abs(np.fft.rfft(x * np.hanning(len(x)))) ** 2)
f = np.fft.rfftfreq(4 * sr, 1 / sr)
# Above h28 the requested ±30-cent windows overlap adjacent harmonics.
# Measure every disjoint band, rather than attributing neighbours to one harmonic.
deltas = []
for h in range(1, 29):
    mask = (f >= 110 * h * 2 ** (-30 / 1200)) & (f <= 110 * h * 2 ** (30 / 1200))
    delta = float(10 * np.log10(powers[1][mask].sum() / powers[0][mask].sum()))
    assert abs(delta) <= 1.5, (h, delta)
    deltas.append(delta)
y = powers[1]
peaks = np.where((y[1:-1] > y[:-2]) & (y[1:-1] > y[2:]))[0] + 1
band = (f > 880 * 2 ** (-30 / 1200)) & (f < 880 * 2 ** (30 / 1200))
peaks = [k for k in peaks if band[k] and y[k] > y[band].max() / 100]
assert len(peaks) == 7, peaks
cents = 1200 * np.log2(f[peaks] / 880)
gaps = np.diff(cents)
for i in range(6):
    for j in range(i + 1, 6):
        assert abs(gaps[i] - gaps[j]) / max(gaps[i], gaps[j]) > 0.05
results = {"harmonic_deltas_db": deltas, "eighth_harmonic_hz": f[peaks].tolist(), "measured_gap_cents": gaps.tolist(), "sweeps": []}
# H1 transfer estimate: 32 independently seeded actual voice/noise pairs,
# 8192-point Hann windows centred at 0.8 s = delay + T. No oscillator removal.
# This averages noise variance while retaining the continuously moving filter.
for slope in [0, 1]:
    for sweep in [-24, 24]:
        x = np.fromfile(root / f"input{slope}_{sweep}.f32", dtype="<f4").reshape(32, 8192)
        y = np.fromfile(root / f"sweep{slope}_{sweep}.f32", dtype="<f4").reshape(32, 8192)
        window = np.hanning(8192)
        xf, yf = np.fft.rfft(x * window), np.fft.rfft(y * window)
        transfer = abs((yf * xf.conj()).sum(axis=0) / (abs(xf) ** 2).sum(axis=0)) ** 2
        freq = np.fft.rfftfreq(8192, 1 / sr)
        expected = 700 * 2 ** (0.632 * sweep / 12)
        # Interpolate the first half-power crossing in the expected corner region.
        crossings = np.where((freq[1:] > 0.7 * expected) & (transfer[:-1] >= 0.5) & (transfer[1:] < 0.5))[0]
        assert len(crossings), (slope, sweep)
        k = crossings[0]
        corner = freq[k] + (0.5 - transfer[k]) / (transfer[k + 1] - transfer[k]) * (freq[k + 1] - freq[k])
        error = float(corner / expected - 1)
        assert abs(error) < 0.05, (slope, sweep, corner, expected, error)
        results["sweeps"].append({"slope": slope, "semitones": sweep, "expected_hz": expected, "measured_hz": float(corner), "relative_error": error})
print(json.dumps(results, indent=2))
