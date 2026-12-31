#!/usr/bin/env bash
# Prepare a reference track for analysis: decode the mix, split it into stems with Demucs, and
# write every part as 22.05 kHz stereo float32 (raw .f32), the format the analysis scripts read.
#
# Usage: tools/analysis/separate.sh INPUT OUTDIR [MODEL]
#   INPUT   any audio file ffmpeg can read (m4a, wav, mp3, flac)
#   OUTDIR  created if needed; receives mix.f32, <stem>.wav and <stem>.f32
#   MODEL   htdemucs_ft (default: drums, bass, other, vocals) or htdemucs_6s (adds guitar, piano)
#
# Needs the separation environment: scripts/init.sh --analysis. Its location defaults to
# ~/.cache/dub-techno-sep and can be changed with DUBTRACKER_SEP_ENV.
set -euo pipefail

[ $# -ge 2 ] || { sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
input=$1 outdir=$2 model=${3:-htdemucs_ft}
env=${DUBTRACKER_SEP_ENV:-$HOME/.cache/dub-techno-sep}
here=$(cd "$(dirname "$0")" && pwd)

[ -x "$env/bin/python" ] || { echo "No separation environment at $env. Run: scripts/init.sh --analysis" >&2; exit 1; }
command -v ffmpeg >/dev/null || { echo "ffmpeg is needed." >&2; exit 1; }
[ -f "$input" ] || { echo "No such file: $input" >&2; exit 1; }

mkdir -p "$outdir"
ffmpeg -v error -y -i "$input" -ac 2 -ar 22050 -f f32le "$outdir/mix.f32"
"$env/bin/python" "$here/separate.py" "$model" "$input" "$outdir" 2>&1 | grep -E "^(model|wrote)"
for wav in "$outdir"/*.wav; do
  ffmpeg -v error -y -i "$wav" -ac 2 -ar 22050 -f f32le "${wav%.wav}.f32"
done
echo "ready: $outdir (mix.f32 and one .f32 per stem, 22.05 kHz stereo float32)"
