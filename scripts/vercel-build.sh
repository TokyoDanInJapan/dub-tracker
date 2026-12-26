#!/usr/bin/env bash
# The build on Vercel (vercel.json). Vercel's build image has no Rust, so this installs it, then runs the normal build.
# The contract check in "npm run build" needs rustfmt.
# RUST_VERSION is fixed so that every deployment builds the same engine. Raise it by hand, and run the tests with the new version.
set -euo pipefail
cd "$(dirname "$0")/.."

RUST_VERSION="1.100.1"
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"

if ! command -v rustup >/dev/null; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none --no-modify-path
fi
rustup toolchain install "$RUST_VERSION" --profile minimal --component rustfmt --target wasm32-unknown-unknown
export RUSTUP_TOOLCHAIN="$RUST_VERSION"
npm run build
