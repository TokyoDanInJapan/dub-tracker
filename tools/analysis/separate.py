"""Split a track into stems with a Demucs model, on the GPU when available.

Usage: python separate.py MODEL INPUT OUTDIR
Decodes with ffmpeg to 44.1 kHz stereo float, runs the model, and writes one WAV per stem
(OUTDIR/<stem>.wav) with soundfile, avoiding torchaudio's file I/O entirely.
"""
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model

model_name, src, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)

raw = subprocess.run(
    ["ffmpeg", "-v", "error", "-i", src, "-ac", "2", "-ar", "44100", "-f", "f32le", "-"],
    check=True, capture_output=True,
).stdout
audio = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).T.copy()  # (2, frames)

model = get_model(model_name)
model.eval()
device = "cuda" if torch.cuda.is_available() else "cpu"
print(f"model {model_name}, stems {model.sources}, device {device}, {audio.shape[1] / 44100:.1f} s", flush=True)

wav = torch.from_numpy(audio)
ref = wav.mean(0)
mean, std = ref.mean(), ref.std()
with torch.no_grad():
    stems = apply_model(model, ((wav - mean) / std)[None], device=device, shifts=1, split=True, overlap=0.25, progress=False)[0]
stems = stems * std + mean

for name, stem in zip(model.sources, stems):
    sf.write(out / f"{name}.wav", stem.cpu().numpy().T, 44100, subtype="FLOAT")
    print(f"wrote {out / (name + '.wav')}", flush=True)
