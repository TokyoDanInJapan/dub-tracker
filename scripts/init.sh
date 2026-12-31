#!/usr/bin/env bash
# Install everything Dubtracker needs to build, run and test, then build the engine.
#
# Usage: scripts/init.sh [--yes] [--no-browser] [--test] [--analysis]
#   --yes         Install rustup (and uv, with --analysis) without asking, if missing.
#   --no-browser  Skip the Playwright Chromium download (only the smoke test needs it).
#   --test        Run the full test suite at the end.
#   --analysis    Also install the reference-track tools (stem separation with Demucs and
#                 PyTorch, about 7 GB, in ~/.cache/dub-techno-sep or $DUBTRACKER_SEP_ENV).
#                 Only the track-from-reference skill needs them.
#
# The script is safe to run again. It skips anything that is already installed.
set -euo pipefail

cd "$(dirname "$0")/.."

YES=0 BROWSER=1 TEST=0 ANALYSIS=0
for arg in "$@"; do
  case "$arg" in
    --yes) YES=1 ;;
    --no-browser) BROWSER=0 ;;
    --test) TEST=1 ;;
    --analysis) ANALYSIS=1 ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done

NODE_MIN="22.18.0" # first release that runs .ts files without a flag
step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
ok() { printf '    %s\n' "$*"; }
fail() { printf '\n\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
version_ge() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -1)" = "$2" ]; }

# Rustup installs into ~/.cargo/bin, which may not be on PATH yet in this shell.
[ -d "$HOME/.cargo/bin" ] && export PATH="$HOME/.cargo/bin:$PATH"

# ---------------------------------------------------------------- Rust
step "Rust"
if ! have rustup && have mise; then
  ok "Installing Rust with mise (from mise.toml)"
  mise install rust
  eval "$(mise env -s bash)"
fi
if ! have rustup; then
  if [ "$YES" -eq 0 ]; then
    if [ ! -t 0 ]; then fail "Rust is missing. Run again with --yes to install rustup, or install it from https://rustup.rs"; fi
    read -r -p "    Rust is missing. Install rustup from https://rustup.rs now? [y/N] " reply
    [[ "$reply" =~ ^[Yy]$ ]] || fail "Rust is required. Install it from https://rustup.rs and run this script again."
  fi
  have curl || fail "curl is needed to install rustup."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
  export PATH="$HOME/.cargo/bin:$PATH"
fi
ok "$(rustc --version)"
ok "Adding the wasm32 target, rustfmt and clippy"
rustup target add wasm32-unknown-unknown >/dev/null
rustup component add rustfmt clippy >/dev/null

# ---------------------------------------------------------------- Node
step "Node"
node_ok() { have node && version_ge "$(node --version | sed 's/^v//')" "$NODE_MIN"; }
if ! node_ok; then
  if have mise; then
    ok "Node $NODE_MIN or later is missing. Installing the LTS release with mise"
    mise install node@lts
    PATH="$(mise where node@lts)/bin:$PATH"
    export PATH
    ok "To use it in your shell, run: mise use node@lts"
  else
    fail "Node $NODE_MIN or later is required. Install it from https://nodejs.org or with your package manager, then run this script again."
  fi
fi
ok "node $(node --version), npm $(npm --version)"

# ---------------------------------------------------------------- packages
step "npm packages"
npm ci --no-audit --no-fund

if [ "$BROWSER" -eq 1 ]; then
  step "Playwright Chromium (for the smoke test)"
  npx playwright install chromium
fi

# ---------------------------------------------------------------- build
step "Engine"
npm run --silent check:gen
npm run --silent build:engine
ok "web/public/engine.wasm is ready"

# ---------------------------------------------------------------- analysis (optional)
if [ "$ANALYSIS" -eq 1 ]; then
  step "Reference-track analysis tools"
  have ffmpeg || fail "ffmpeg is needed to decode reference tracks. Install it with your package manager, then run this script again."
  ok "$(ffmpeg -version | head -1 | cut -d' ' -f1-3)"
  # The analysis scripts run on the system Python with numpy.
  python3 -c "import numpy" 2>/dev/null || fail "The analysis scripts need numpy for python3 (for example python-numpy or python3-numpy), then run this script again."
  ok "python3 $(python3 -c 'import sys, numpy; print(sys.version.split()[0] + ", numpy " + numpy.__version__)')"
  [ -d "$HOME/.local/bin" ] && export PATH="$HOME/.local/bin:$PATH"
  if ! have uv; then
    if [ "$YES" -eq 0 ]; then
      if [ ! -t 0 ]; then fail "uv is missing. Run again with --yes to install it, or install it from https://docs.astral.sh/uv/"; fi
      read -r -p "    uv (a Python environment manager) is missing. Install it from https://astral.sh/uv now? [y/N] " reply
      [[ "$reply" =~ ^[Yy]$ ]] || fail "uv is required for --analysis. Install it from https://docs.astral.sh/uv/ and run this script again."
    fi
    have curl || fail "curl is needed to install uv."
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="$HOME/.local/bin:$PATH"
  fi
  ok "$(uv --version)"
  SEP_ENV="${DUBTRACKER_SEP_ENV:-$HOME/.cache/dub-techno-sep}"
  if [ -x "$SEP_ENV/bin/python" ] && "$SEP_ENV/bin/python" -c "import torch, demucs" 2>/dev/null; then
    ok "Separation environment already at $SEP_ENV"
  else
    ok "Creating the separation environment at $SEP_ENV (Python 3.12)"
    uv venv --python 3.12 "$SEP_ENV" >/dev/null
    # PyTorch with CUDA where an NVIDIA GPU is present (about 80 s per track), otherwise the CPU build.
    if have nvidia-smi && nvidia-smi -L >/dev/null 2>&1; then TORCH_INDEX=https://download.pytorch.org/whl/cu128; else TORCH_INDEX=https://download.pytorch.org/whl/cpu; fi
    ok "Installing PyTorch from $TORCH_INDEX (several GB)"
    VIRTUAL_ENV="$SEP_ENV" uv pip install --quiet torch --index-url "$TORCH_INDEX"
    VIRTUAL_ENV="$SEP_ENV" uv pip install --quiet numpy soundfile einops julius openunmix pyyaml tqdm dora-search
    # Demucs pins an old torchaudio; tools/analysis/separate.py does its own audio I/O instead.
    VIRTUAL_ENV="$SEP_ENV" uv pip install --quiet --no-deps demucs
  fi
  ok "$("$SEP_ENV/bin/python" -c 'import torch; print("torch " + torch.__version__ + (", CUDA " + torch.cuda.get_device_name(0) if torch.cuda.is_available() else ", CPU"))')"
  ok "Separate a track with: tools/analysis/separate.sh input/songs/track.m4a OUTDIR"
fi

if [ "$TEST" -eq 1 ]; then
  step "Tests"
  npm test
fi

step "Done"
ok "Start the app with: npm run dev"
