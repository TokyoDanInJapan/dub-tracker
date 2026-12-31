"""Score how well a render's harmony matches a reference: energy per 16th and semitone (B3-G5),
folded over 2 bars, as dB with each semitone's mean removed (so balance differences do not
count, only where and when each pitch sounds). Pearson correlation of the two patterns, overall
and per semitone.
Usage: chordcorr.py REF REF_BPM REF_DOWN DEMO DEMO_BPM DEMO_DOWN BAR0 BAR1 [PERIOD_BARS=2]
A DOWN may be written T@B: bar B is at T seconds (a render cut to start at bar 61 has 0@61)."""
import sys, numpy as np
SR = 22050
def pattern(path, bpm, down, b0, b1):
    x = np.fromfile(path, np.float32).reshape(-1, 2).mean(1)
    step = 60 / bpm / 4; n = 2048; f = np.fft.rfftfreq(n * 8, 1 / SR); w = np.hanning(n)
    hz = lambda m: 440 * 2 ** ((m - 69) / 12)
    idx = [np.where((f > hz(m) * 2 ** (-1 / 30)) & (f < hz(m) * 2 ** (1 / 30)))[0] for m in range(59, 80)]
    S_ = PERIOD * 16
    out = np.zeros((S_, 21))
    for k in range(S_):
        acc = np.zeros(21); c = 0
        for b in range(b0 - 1 + k // 16, b1, PERIOD):
            a = int((down + (b * 16 + k % 16) * step + 0.02) * SR)
            p = np.abs(np.fft.rfft(x[a:a + n] * w, n * 8)) ** 2
            acc += [p[i].max() for i in idx]; c += 1
        out[k] = 10 * np.log10(acc / c + 1e-12)
    return out - out.mean(0)
def downarg(s, bpm):
    t, _, b = s.partition("@"); return float(t) - (int(b) - 1) * 240 / bpm if b else float(t)
ref, rbpm, demo, dbpm, b0, b1 = sys.argv[1], float(sys.argv[2]), sys.argv[4], float(sys.argv[5]), int(sys.argv[7]), int(sys.argv[8])
rdown, ddown = downarg(sys.argv[3], rbpm), downarg(sys.argv[6], dbpm)
PERIOD = int(sys.argv[9]) if len(sys.argv) > 9 else 2
a = pattern(ref, rbpm, rdown, b0, b1)
b = pattern(demo, dbpm, ddown, b0, b1)
PCS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
print(f"overall r = {np.corrcoef(a.ravel(), b.ravel())[0,1]:.3f}")
print("per note: " + " ".join(f"{PCS[(59+i)%12]}{(59+i)//12-1}:{np.corrcoef(a[:,i], b[:,i])[0,1]:.2f}" for i in range(21)))
