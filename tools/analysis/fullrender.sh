#!/usr/bin/env bash
# Render a whole song quickly, in 3 cuts at once (through slot.sh), and join them as 22.05 kHz stereo .f32.
# Notes and tails that sound across the 2 joins are lost there, so check a finding near a join on tools/render.ts.
#
# Usage: tools/analysis/fullrender.sh SONG OUT.f32 [CHANNELS=all]
#   SONG   a demo key, tracks/<key>.ts or a song file. It is frozen first, as OUT.f32.song.json, so
#          an edit while the cuts wait cannot mix two versions. The cuts stay as OUT.f32.part1.f32 to part3.f32.
set -euo pipefail
[ $# -ge 2 ] || { sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
song=$1 out=$2 channels=${3:-all}
here=$(cd "$(dirname "$0")" && pwd)
node "$here/demo-stem.ts" "$song" "$out.song.json" all >/dev/null
entries=$(python3 -I -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["order"]))' "$out.song.json")
from=0; pids=(); cuts=()
for i in 1 2 3; do
  to=$((entries * i / 3))
  bash "$here/slot.sh" node "$here/demo-stem.ts" "$out.song.json" "$out.part$i.f32" "$channels" $from $to >/dev/null &
  pids+=($!); cuts+=($from $to); from=$to
done
for p in "${pids[@]}"; do wait "$p"; done
python3 -I - "$out" "${cuts[@]}" <<'PY'
import json, sys, numpy as np
out, *cuts = sys.argv[1:]; cuts = [int(c) for c in cuts]; parts = []
entry = 64 * 60 / json.load(open(out + '.song.json'))['bpm'] / 4 * 22050  # frames in an order entry of 64 rows
for i in range(3):
    a, b = cuts[2 * i:2 * i + 2]; n = round(b * entry) - round(a * entry)
    x = np.fromfile(f'{out}.part{i + 1}.f32', np.float32).reshape(-1, 2)[:n]
    parts.append(np.vstack([x, np.zeros((n - len(x), 2), np.float32)]))
x = np.concatenate(parts).astype(np.float32); x.tofile(out)
print('peak %.2f dB rms %.2f dB nonfinite %d, %.1f s' % (20 * np.log10(abs(x).max() + 1e-9), 10 * np.log10((x ** 2).mean() + 1e-12), (~np.isfinite(x)).sum(), len(x) / 22050))
PY
