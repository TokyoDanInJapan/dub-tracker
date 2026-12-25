M15 compatibility references

Captured from the unchanged M14 DSP at f496c58, with only Claude's generated
v14 contract metadata present in the native build. The production wasm is
2518889be5f5a55e1ec5f7f17a2ab10f95a646d2935e1a67639da70e50b81f51.
`inputs.json` freezes the demo sources and binary input hashes. Each demo is
rendered for its entire order list plus two seconds after stop, at 48 kHz.
Native and wasm hashes are separate references (their math libraries differ).

`sweep.dubt` uses the retained M10 stress writer, encoded as v12. A held sub
preview runs for 101 x 8192 frames, with drive stepping from 0 through 1 in
increments of 0.01 via live reloads (thus exercising the 20 ms drive ramp).
The first step is zero; subsequent steps preserve oscillator and blocker state.

`tests/m15-inputs.ts` generated these blobs before DSP changes. In every M14
input, sub slot 20 is zero: M14 rejects nonzero reserved slots. M15 must ignore
that slot and install legacy 0.2. No baseline hash should be updated to make a
compatibility failure pass. Capture is opt-in and intended only for the frozen
baseline; normal test runs compare against these references.

Raw PCM and the retained baseline wasm are outside the repository, under
`$TMPDIR/m15/`. The sandbox makes the requested sibling `m15/` directory read
only, so TMPDIR is the persistent disk-backed artifact destination for this run.

Reproduce checks from engine/:

```
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
cargo test --release --test m15_compat
node tests/m15-goldens.mjs
```

`cpu-ab.json` retains every measured pair; `scripts/m15-run-ab.py` runs the
unchanged M13 enabled-audio/preroll suite and the full M14 workload matrix,
pinned to CPU 7 with V8 `--no-liftoff`. M14 requires its original contract
without the v14 reserved field; `DT_CONTRACT` supplies the frozen writer input.

The second CPU round (`cpu-adjacent.json`) places both engines next to each
other for each workload and alternates the first build. Reproduce it with
`scripts/m15-adjacent-ab.py`. `cost-isolation.json` records two unpromoted
inlining/counter-layout probes against the validated M15. The report states
the remaining CPU acceptance failures; no gate or exception was changed.
