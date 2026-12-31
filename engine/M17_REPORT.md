# M17 — EQ Q, min9Fifth, rim tone decay and chase investigation

**Built; CPU acceptance is not met.** All 401 release tests, retained native and
wasm goldens, six HEAD demo comparisons, clippy and release wasm build pass.
The literal Q 4 EQ flank criterion fails mathematically; this report records
its correction to Q 5. Of 191 retained audio workloads, **34 five-pair medians
exceed 1.01**; the added legacy `toneDecay = 0` control is **1.01566**. No CPU
threshold or inherited exception is waived, and M17 is not marked accepted.

## Scope and frozen references

Only engine files and disk-backed temporary artifacts were written. No commit,
state-changing git command, contract edit, or generator invocation was made.
Claude's generated `src/contract.rs` was already present. ABI 6 and status 7 stay
unchanged; generated metadata accepts blob versions 1–16.

The frozen source is HEAD `5fa54a8caaec2954c143b69c29962ff422794520`.
`git archive` supplied the original demos, encoder and contract, so concurrent
web changes cannot enter the fixtures. All six full demos were captured before
production DSP edits, at 48 kHz, with their complete order lists and two seconds
after stop. Native and wasm have separate references, since their math-library
rounding is not assumed identical. Capture-only files use exclusive creation.

Raw inputs, native/wasm interleaved float PCM, source archive, binaries and logs
are under `$TMPDIR/m17/`, with
`TMPDIR=$HOME/.cache/dub-techno-sep/tmp`. Repository artifacts contain hashes,
small audit records and test code only. Build directories were moved under
`$TMPDIR/m17/build-target/`; symlinks inside the ignored `engine/target/` retain
the normal build paths without leaving large build outputs in the worktree.
Existing M13–M16 reference hashes and fixtures are unchanged; their inventory is in
`tests/fixtures/m17/provenance.json`. The M16 input files under `$TMPDIR/m16/`
remain the existing retained suite's inputs.

Preserved M16 production SHA-256:
`e6f118d986fcfaf5ec1b76be378a5499e6984a843981dfb4398ca1053ea503d8`.
The benchmark build from archived HEAD reproduces the recorded M16 benchmark:
`b249033800ed9e7047c405110015c2b451b64d2938e464fd7015617bae4bcccb`.

## Chase cause and fix for Claude

**The reported bug is in `tools/analysis/demo-stem.ts`'s synthetic cut/chase,
not the engine's note chase and not an off-by-one cut position.**

`heldAt()` remembers the last note until a literal note-off. It does not execute
`G`, delay, ratchet, probability, condition, instrument inheritance or natural
voice expiry. `cutSong()` then puts that old cell at row zero, forcing probability
and condition, zeroing microtiming, and clearing **both** effect columns. Thus it
both resurrects notes whose gates already ended and removes the gates from the
newly struck notes. The tool does not invoke the engine chase API.

The HEAD audit is saved in `tests/fixtures/m17/cut-audit.json`:

- **Low Drift, entry 16:** channel 8's entry 15/row 60 `G9` ends about 1.5 rows
  later (plus its 22/96-row microtiming), before the cut. Channels 9, 10 and 12
  have row 38 `G66`, ending at row 49. Channel 11's row 32 `G24` ends at row 36.
  Channel 15's row 54 `G11`, even with its +48 microtiming, also ends before
  the cut. The tool inserts all of them with the gates removed. Channel numbers
  here are zero-based, as in the tool.
- **Salt Lantern, entry 6:** channel 13's entry 5/row 48 `G78` lasts 13 rows,
  ending at row 61, before the cut. Channel 0's row 29 `G4` is also expired.
  Both are reinserted with their gates removed. The tool additionally retriggers
  an old rim hit, which cannot reproduce its already-decayed state.

For analysis that must match uninterrupted PCM, render the original song and
crop the resulting audio at the destination sample. For a fast chased start,
keep the original order list and use the engine's `dt_play_chased` or
`dt_play_chased_preroll` API at `(fromOrder, 0)`; discard preparation callbacks
and stop at the requested end position. Do not recreate held notes by copying
cells. A partial tool fix that only preserves `G` would still give each copied
note a new full gate; it would not fix expired notes or remaining-time semantics.
The tool was read but not edited, as requested.

The engine already drains events strictly before the boundary, reduces gate
releases against their note groups, translates the remaining event queue, and
restores matching group identities. No engine chase code was changed. The
existing 11 chase tests passed on the pre-change build, including expired,
exact-boundary and remaining gates, delayed events, and fresh-voice PCM oracles.

`m17_reported_cuts_match_existing_fresh_voice_oracle` adds both real destinations
to that oracle. It advances the uninterrupted control clock to the destination,
then applies the established fresh-voice/reset policy and independently
reconstructs pending events. **16,384 stereo frames per destination match
sample for sample, with zero tolerance.** The wasm test separately compares
both chased starts against the retained M16 binary and finds identical PCM.

An ordinary uninterrupted full-mix waveform is not the same oracle: metadata
chase restarts oscillator phases/envelopes/RNG and clears effect histories;
preroll warms only its bounded window. There is no justified numerical PCM
error tolerance against that different state. Gate/event times and held-group
identity must still agree exactly. No tolerance was widened and no chase
behavior was changed to conceal the cut-tool error.

## Feature implementation and acceptance

### Channel eqQ

Channel parameter 25 feeds the existing pre-fader/pre-pan bell. The new Q is
part of its coefficient cache and uses the generated exponential 0.3–8 mapping
and 30 ms smoothing, including live edits and automation on channel 63.
Return EQs retain fixed Q 0.707. The formula remains `k = 1 / (Q * A)`;
at Q 0.707 all floating-point operations on the signal remain the legacy ones.
At `eqDb = 0`, bypass returns the input bits exactly, even with filter history.

A deterministic periodic white-noise test at 48 kHz projects complete periods
at the three specified frequencies after two settling periods. Results:

| Q | 635 Hz | 933 Hz | 1270 Hz |
| --- | ---: | ---: | ---: |
| 4 | −0.927814 dB | −8.999965 dB | −1.363276 dB |
| 5 | −0.623322 dB | −9.000029 dB | −0.936340 dB |

**The literal Q 4 acceptance in §32.1 is inconsistent with the existing
constant-Q bell.** An independent double-precision transfer-function calculation
predicts −1.363272 dB at 1270 Hz. The implemented Q retains its standard meaning;
it is not secretly rescaled to fit the test. The corrected acceptance fixture
uses **Q 5**, with the same center gain and both original flank limits. The
original Q 4 result is retained and tested rather than hidden. This is a spec
correction recorded here; the plan and contract files were not edited.

### min9Fifth

Generated chord 15 supplies `[0, 3, 7, 10, 14, 19]` to the existing six-member
allocator. No new chord expansion path is necessary. E3 (MIDI 52), inversion 2,
produces **59, 62, 64, 66, 67, 71 = B3 D4 E4 F#4 G4 B4**, exactly six active
voices, one for each pitch. All 16 inversion/spread/drop combinations fit six
members; the existing exhaustive member-identity test now covers type 15 too.
The decoder rejects chord 15 in v15 and accepts it in v16.

### Rim toneDecay

At zero, the exact old 1.5 ms burst and two Q-normalized SVFs are retained.
At a positive value, the same resonators' state transitions are radially scaled
so their conjugate pole radius is `exp(-1 / (toneDecay * sampleRate))`. Their
pole angle and Q-normalized excitation remain the existing ones; free decay
is independent of Q. The common envelope, body noise, note release and steal
tails still apply. Coefficients are cached, with no per-sample exponential.
Retargeting preserves resonator state. Very small positive values can decay to
zero in one sample; they are not silently clamped to an unadvertised minimum.

For the acceptance measurement both tones are set to 520 Hz to isolate that
partial, with noise/body off, a 0.5 ms attack and sustain 1. Choosing
`toneDecay = 0.07962066 s` (110 ms divided by ln(10)×12/20) gives **111.75 ms**
from the peak to the first cycle peak at or below −12 dB, at 48 kHz and Q 8.
Across 22.05/48/96/192 kHz and Q 1/8/40, the measured range is
**110.839–111.760 ms**, inside 110 ±15 ms. The cycle-peak method quantizes the
crossing by approximately one 520 Hz period. Tests also cover tiny positive
values, one second, live transitions through zero, and release.

The contract remains **linear 0–1 s, no smoothing**, as explicitly instructed.
This differs from §32.1's proposed exponential positive region. A future UI
mapping could use a separate zero/legacy detent and an exponential 5 ms–1 s
positive region for finer short-decay control. A plain exponential mapping with
minimum zero is undefined; adding that detent requires schema/UI work. No
contract curve, range or smoothing edit was made or is required by this DSP.

### Version compatibility

Tests poison the new reserved slots with NaN, infinity, out-of-range and valid
values. Versions 1–15 install Q 0.707 and toneDecay 0 before validating reserved
bytes. Versions 1–6 have only sixteen physical parameter slots per channel, so they have no
eqQ bytes to poison; their decoded extension still receives the legacy value.
Version 16 validates and preserves the new parameters. Tests also verify
versioned chord decoding and high-channel Q automation.

## Spec changes recorded in this report

1. The EQ acceptance fixture changes Q 4 to Q 5. The original constant-Q bell
   necessarily cuts 1270 Hz by 1.363 dB at Q 4; Q 5 meets both original flank
   limits. The original Q 4 failure remains explicitly recorded above.
2. `toneDecay` uses the supplied linear 0–1 s contract instead of the spec's
   proposed exponential positive region. Zero remains the legacy sentinel;
   no hidden positive lower bound or smoothing was added. The reason and
   possible future zero-detent UI mapping are described above.

The CPU threshold and existing exceptions are unchanged. The chase finding
requires a tool fix, as already allowed by the spec's conditional acceptance.

## Compatibility results

All **43 retained wasm references** pass: M13 17, M14 8, M15 6 and M16 12,
including their neutral-value and callback-partition variants. The six new HEAD
demo wasm hashes also match exactly. All **401 release tests pass**, including
every retained native golden and all six new HEAD demo native hashes. No existing reference was regenerated.
Demo hashes are frozen in `tests/fixtures/m17/native.sha256` and `wasm.json`.
**Demo PCM changes caused by an engine chase fix: none; there is no engine
chase fix.** Both reported chased starts are also unchanged on wasm.

## CPU

Five adjacent alternating pairs per retained audio
workload at 48 kHz, CPU 7 on an AMD Ryzen 7 9800X3D, Node 26.12.0 with
`--no-liftoff`, original callback bodies/warmups/counts. Rust is 1.99.1.
Every run logs uptime before and after; no sample trimming or quiet-machine
claim. This matrix covers ordinary audio and one-frame stress. Prefix,
hidden-preroll and service timing are outside this comparison. Existing §27.5
and §30.4 exceptions are not changed.

The retained M13/M14/M15 runner's historical `M15`/`M16` JSON labels mean
**M16 baseline / M17 candidate** here; the actual wasm hashes are logged.
M16's expanded audio runner uses `before`/`after`. The report tables use the
correct milestone names and median **paired** M17/M16 ratios.

Expanded labels use A16 = channels 0–15, A32 = 0–31, B32 = 32–63. Those runs
have 64 declared channels; empty and padding labels explicitly give their
channel count. Busy labels encode set/voice/width/oversampling/variant; lane
labels encode set/width/pattern-lane-count/song-lane-count/interpolation mode;
row labels encode ticks/swing/overload. The inherited workloads retain their
original occupancy checks. Correctness jobs also ran during parts of this
shared-machine campaign; this is not an isolated-core or quiet-machine result.

<!-- CPU_TABLE -->
Five pairs completed for **191 retained audio workloads** and five
additional/default-control workloads. **34/191 retained medians exceed
1.01**. The median paired ratio across retained workloads is
0.99729; that aggregate does not waive
individual failures. The two added legacy-value controls have
1/2 medians above 1.01. Recorded one-minute loads span
6.67–18.26.

The unchanged absolute 950 µs gates are recorded in the raw logs. Inherited
exceptions apply only where already specified; they do not excuse a new relative
regression. The timing results do not establish quiet-machine performance.

Each time column is the median of five means, in µs per 128-frame callback
(or the inherited equivalent train of 128 one-frame calls). The ratio is the
median of five **paired** ratios, so it need not equal the quotient of the
time columns. Bold ratios exceed 1.01. Every paired mean and load range is retained in
`tests/fixtures/m17/cpu-summary.json`; the full logs remain under `$TMPDIR/m17/`.

| Workload | M16 µs | M17 µs | Paired ratio | 1-minute load range |
| --- | ---: | ---: | ---: | --- |
| m13-wasm/0 | 804.62 | 819.66 | 1.00976 | 11.65–16.32 |
| m13-wasm/1 | 876.44 | 874.96 | 1.00958 | 11.94–15.65 |
| m13-wasm/2 | 893.76 | 892.26 | 1.00311 | 11.94–16.24 |
| m13-wasm/3 | 849.73 | 830.88 | 1.00134 | 11.94–16.24 |
| m13-wasm/4 | 879.30 | 891.42 | 0.99981 | 11.62–16.24 |
| m13-wasm/5 | 844.92 | 868.91 | 1.00793 | 11.62–16.70 |
| m13-wasm/6 | 892.01 | 880.81 | 0.99287 | 11.62–16.70 |
| m13-wasm/7 | 932.75 | 912.97 | 0.99581 | 12.21–17.53 |
| m13-wasm/8 | 853.44 | 849.24 | 1.00145 | 12.21–17.53 |
| m13-wasm/9 | 904.29 | 904.84 | 1.00242 | 12.21–17.53 |
| m15-sub-wasm/0 | 847.59 | 838.42 | 0.98918 | 13.22–17.48 |
| m15-sub-wasm/1 | 855.23 | 856.15 | 0.99151 | 13.20–17.48 |
| m15-sub-wasm/2 | 895.71 | 875.93 | **1.02297** | 13.20–18.25 |
| m15-sub-wasm/3 | 868.01 | 891.67 | **1.01600** | 12.71–18.25 |
| m14-wasm/0 | 617.06 | 643.46 | **1.04280** | 12.71–18.25 |
| m14-wasm/1 | 680.84 | 660.90 | 1.00279 | 12.71–17.58 |
| m14-wasm/2 | 745.24 | 736.90 | **1.04769** | 12.71–17.58 |
| m14-wasm/3 | 811.87 | 827.77 | **1.02503** | 12.25–18.26 |
| m14-wasm/4 | 895.50 | 888.33 | **1.02265** | 12.25–18.26 |
| m14-wasm/5 | 757.00 | 778.89 | **1.01226** | 11.91–18.26 |
| m14-wasm/6 | 647.76 | 623.40 | 0.99159 | 11.91–18.26 |
| m14-wasm/7 | 669.95 | 653.69 | 1.00719 | 11.91–17.36 |
| m14-wasm/8 | 784.26 | 760.97 | 0.98794 | 11.91–17.36 |
| m14-wasm/9 | 1038.31 | 1095.20 | **1.05479** | 12.39–17.36 |
| m14-wasm/10 | 990.77 | 1003.30 | 0.98108 | 11.88–16.69 |
| m14-wasm/11 | 852.63 | 884.02 | 1.00824 | 11.88–16.69 |
| m14-wasm/12 | 962.78 | 899.99 | 0.94213 | 11.88–16.20 |
| m14-wasm/13 | 840.39 | 879.07 | **1.04704** | 11.49–16.82 |
| m14-wasm/14 | 844.91 | 915.31 | 1.00544 | 11.49–16.82 |
| m14-wasm/15 | 866.45 | 875.44 | 0.95789 | 11.49–16.82 |
| m14-wasm/16 | 820.15 | 853.61 | **1.03520** | 11.29–16.12 |
| m14-wasm/17 | 876.96 | 870.94 | **1.04401** | 11.29–16.12 |
| m14-wasm/18 | 867.73 | 964.07 | 0.99150 | 11.29–15.39 |
| m14-wasm/19 | 836.43 | 862.21 | **1.03082** | 11.34–15.39 |
| m14-wasm/20 | 860.81 | 873.42 | 0.99635 | 11.08–15.20 |
| m14-wasm/21 | 825.68 | 932.52 | 0.99861 | 11.08–15.20 |
| m14-wasm/22 | 1204.66 | 1120.59 | 0.99650 | 11.08–15.98 |
| m14-wasm/23 | 872.67 | 895.26 | 0.99947 | 12.75–15.98 |
| m14-wasm/24 | 1038.87 | 1030.65 | 0.99723 | 12.21–16.38 |
| m14-wasm/25 | 870.02 | 889.85 | 0.99648 | 12.21–16.38 |
| m14-wasm/26 | 1220.51 | 1285.08 | **1.05141** | 12.21–17.04 |
| m14-wasm/27 | 696.06 | 633.45 | 1.00113 | 12.21–17.04 |
| m14-wasm/28 | 1147.59 | 964.11 | 0.99337 | 12.67–17.04 |
| m14-wasm/29 | 236.76 | 235.12 | 0.99308 | 12.67–17.04 |
| m14-wasm/30 | 244.46 | 249.53 | **1.02078** | 12.67–17.04 |
| m14-wasm/31 | 746.79 | 705.09 | 0.99711 | 12.37–16.32 |
| m14-wasm/32 | 807.03 | 943.63 | 0.99729 | 12.37–16.32 |
| m16/empty/stopped/1 | 54.31 | 58.11 | **1.02468** | 13.37–14.06 |
| m16/empty/stopped/16 | 57.26 | 53.56 | 1.00901 | 13.37–14.06 |
| m16/empty/stopped/64 | 59.26 | 56.68 | 0.97120 | 13.37–14.54 |
| m16/empty/steady/1 | 63.78 | 54.07 | 0.92332 | 13.37–14.54 |
| m16/empty/steady/16 | 57.71 | 57.31 | 0.99516 | 13.37–14.54 |
| m16/empty/steady/64 | 55.75 | 55.11 | 0.98838 | 13.37–14.54 |
| m16/empty/tails/1 | 54.89 | 53.03 | 0.96609 | 13.03–14.54 |
| m16/empty/tails/16 | 59.19 | 56.21 | **1.02497** | 13.03–14.54 |
| m16/empty/tails/64 | 56.90 | 60.64 | **1.01803** | 13.03–14.54 |
| m16/padding/false/16/A16 | 500.91 | 516.15 | **1.03232** | 11.15–13.03 |
| m16/padding/false/64/A16 | 505.03 | 502.31 | 0.99462 | 10.66–12.54 |
| m16/padding/false/64/B16 | 498.48 | 512.11 | **1.02602** | 10.66–12.54 |
| m16/padding/true/16/A16 | 725.59 | 736.72 | 1.00835 | 10.66–12.54 |
| m16/padding/true/64/A16 | 747.63 | 739.22 | 0.99751 | 10.66–12.10 |
| m16/padding/true/64/B16 | 828.22 | 855.69 | 1.00280 | 10.66–12.10 |
| m16/busy/A32/kick/0/0/percussive | 695.10 | 675.72 | 0.99810 | 8.25–12.69 |
| m16/busy/A32/kick/0/0/steals | 841.53 | 819.34 | 0.99558 | 7.99–12.69 |
| m16/busy/A32/kick/0/1/percussive | 846.33 | 853.95 | **1.02562** | 7.99–13.36 |
| m16/busy/A32/kick/0/1/steals | 969.33 | 966.88 | 0.99918 | 7.75–13.36 |
| m16/busy/A32/kick/2/0/percussive | 718.42 | 724.92 | 0.97314 | 7.75–13.36 |
| m16/busy/A32/kick/2/0/steals | 892.11 | 849.93 | 0.99718 | 7.75–13.36 |
| m16/busy/A32/kick/2/1/percussive | 854.41 | 858.05 | 1.00426 | 7.75–12.85 |
| m16/busy/A32/kick/2/1/steals | 981.83 | 984.53 | 0.99408 | 8.47–12.85 |
| m16/busy/A32/sub/0/0/steady | 594.24 | 614.13 | **1.01184** | 8.57–12.78 |
| m16/busy/A32/sub/0/0/steals | 805.43 | 809.63 | **1.01441** | 8.44–12.78 |
| m16/busy/A32/sub/0/1/steady | 712.09 | 713.04 | 0.99781 | 8.44–12.78 |
| m16/busy/A32/sub/0/1/steals | 917.13 | 917.53 | 1.00575 | 8.44–12.48 |
| m16/busy/A32/sub/2/0/steady | 599.45 | 598.63 | 0.99616 | 8.17–15.16 |
| m16/busy/A32/sub/2/0/steals | 813.83 | 804.20 | 1.00335 | 8.17–15.16 |
| m16/busy/A32/sub/2/1/steady | 730.31 | 751.12 | 1.00064 | 8.17–15.16 |
| m16/busy/A32/sub/2/1/steals | 930.00 | 941.44 | 1.00841 | 7.99–15.16 |
| m16/busy/A32/stab/0/0/steady | 511.66 | 513.99 | 1.00494 | 7.99–14.67 |
| m16/busy/A32/stab/0/0/steals | 698.72 | 681.28 | 0.98354 | 7.99–14.67 |
| m16/busy/A32/stab/0/1/steady | 626.46 | 620.89 | 0.99554 | 7.99–14.67 |
| m16/busy/A32/stab/0/1/steals | 830.99 | 851.27 | **1.03259** | 8.33–14.53 |
| m16/busy/A32/stab/2/0/steady | 555.49 | 556.96 | 0.99154 | 8.33–14.53 |
| m16/busy/A32/stab/2/0/steals | 710.82 | 724.86 | **1.01879** | 8.33–14.09 |
| m16/busy/A32/stab/2/1/steady | 684.14 | 670.52 | 0.98552 | 8.31–14.09 |
| m16/busy/A32/stab/2/1/steals | 841.57 | 837.56 | 1.00519 | 8.31–14.09 |
| m16/busy/A32/membrane/0/0/percussive | 508.37 | 479.92 | 0.95948 | 8.31–13.76 |
| m16/busy/A32/membrane/0/0/steals | 612.12 | 605.63 | 0.98335 | 8.31–13.76 |
| m16/busy/A32/membrane/0/1/percussive | 623.67 | 597.50 | 0.95493 | 8.31–13.78 |
| m16/busy/A32/membrane/0/1/steals | 727.88 | 706.18 | 0.97689 | 8.36–13.78 |
| m16/busy/A32/membrane/2/0/percussive | 558.60 | 477.63 | 0.91548 | 8.17–13.78 |
| m16/busy/A32/membrane/2/0/steals | 677.88 | 741.95 | **1.04758** | 8.17–13.78 |
| m16/busy/A32/membrane/2/1/percussive | 650.52 | 626.08 | 0.96859 | 8.17–13.32 |
| m16/busy/A32/membrane/2/1/steals | 836.52 | 771.85 | 0.97712 | 8.17–13.32 |
| m16/busy/A32/mixed/0/0/percussive | 704.38 | 634.13 | 0.94670 | 8.32–14.25 |
| m16/busy/A32/mixed/0/0/steals | 741.08 | 734.56 | 0.99121 | 8.32–14.25 |
| m16/busy/A32/mixed/0/1/percussive | 714.19 | 715.23 | 0.99074 | 8.32–14.25 |
| m16/busy/A32/mixed/0/1/steals | 875.35 | 868.93 | 0.99837 | 8.64–14.25 |
| m16/busy/A32/mixed/2/0/percussive | 631.19 | 640.04 | **1.04917** | 8.64–13.83 |
| m16/busy/A32/mixed/2/0/steals | 786.35 | 783.90 | 0.99689 | 8.57–13.83 |
| m16/busy/A32/mixed/2/1/percussive | 759.79 | 739.16 | 0.97525 | 8.57–13.83 |
| m16/busy/A32/mixed/2/1/steals | 899.85 | 900.32 | 0.98196 | 8.57–13.45 |
| m16/busy/B32/kick/0/0/percussive | 703.13 | 694.70 | 0.95782 | 8.57–13.45 |
| m16/busy/B32/kick/0/0/steals | 830.16 | 843.35 | **1.01584** | 8.67–13.45 |
| m16/busy/B32/kick/0/1/percussive | 784.62 | 778.82 | 0.99260 | 8.67–12.93 |
| m16/busy/B32/kick/0/1/steals | 972.68 | 960.77 | 1.00574 | 8.54–13.41 |
| m16/busy/B32/kick/2/0/percussive | 714.33 | 718.06 | 0.99651 | 8.54–13.41 |
| m16/busy/B32/kick/2/0/steals | 866.11 | 854.65 | 1.00752 | 8.54–13.41 |
| m16/busy/B32/kick/2/1/percussive | 843.16 | 822.76 | 0.99491 | 8.34–13.41 |
| m16/busy/B32/kick/2/1/steals | 989.49 | 972.92 | 0.98575 | 8.34–12.82 |
| m16/busy/B32/sub/0/0/steady | 577.17 | 575.91 | 1.00085 | 8.34–12.82 |
| m16/busy/B32/sub/0/0/steals | 778.44 | 769.60 | 1.00263 | 8.07–13.48 |
| m16/busy/B32/sub/0/1/steady | 699.52 | 688.00 | 0.99366 | 8.07–13.48 |
| m16/busy/B32/sub/0/1/steals | 964.94 | 919.92 | 1.00721 | 7.82–13.48 |
| m16/busy/B32/sub/2/0/steady | 633.23 | 629.97 | 0.99485 | 7.82–12.88 |
| m16/busy/B32/sub/2/0/steals | 834.80 | 838.46 | **1.01342** | 7.82–12.88 |
| m16/busy/B32/sub/2/1/steady | 744.52 | 751.01 | 1.00553 | 7.82–13.13 |
| m16/busy/B32/sub/2/1/steals | 939.68 | 952.17 | 1.00368 | 8.56–13.13 |
| m16/busy/B32/stab/0/0/steady | 536.34 | 519.66 | 0.96556 | 8.56–13.13 |
| m16/busy/B32/stab/0/0/steals | 695.73 | 697.16 | 0.99331 | 8.27–13.13 |
| m16/busy/B32/stab/0/1/steady | 647.02 | 639.12 | 0.98869 | 8.27–13.60 |
| m16/busy/B32/stab/0/1/steals | 787.75 | 770.78 | 0.98183 | 8.27–13.60 |
| m16/busy/B32/stab/2/0/steady | 535.07 | 531.85 | 0.99221 | 8.01–13.60 |
| m16/busy/B32/stab/2/0/steals | 682.04 | 697.31 | 1.00240 | 8.01–13.60 |
| m16/busy/B32/stab/2/1/steady | 670.48 | 680.03 | 0.98976 | 8.01–13.07 |
| m16/busy/B32/stab/2/1/steals | 849.16 | 829.64 | 0.98561 | 7.77–13.07 |
| m16/busy/B32/membrane/0/0/percussive | 499.62 | 465.12 | 0.94666 | 7.77–13.07 |
| m16/busy/B32/membrane/0/0/steals | 612.71 | 606.57 | 0.98997 | 7.77–12.98 |
| m16/busy/B32/membrane/0/1/percussive | 625.08 | 607.21 | 0.96920 | 7.55–12.98 |
| m16/busy/B32/membrane/0/1/steals | 761.37 | 716.79 | 0.95052 | 7.55–12.98 |
| m16/busy/B32/membrane/2/0/percussive | 537.43 | 500.52 | 0.91265 | 7.55–12.98 |
| m16/busy/B32/membrane/2/0/steals | 646.56 | 638.88 | 0.96240 | 7.55–12.42 |
| m16/busy/B32/membrane/2/1/percussive | 633.87 | 608.19 | 0.95842 | 7.55–12.42 |
| m16/busy/B32/membrane/2/1/steals | 769.59 | 737.20 | 0.96282 | 8.24–12.42 |
| m16/busy/B32/mixed/0/0/percussive | 595.60 | 574.54 | 0.98122 | 8.46–11.91 |
| m16/busy/B32/mixed/0/0/steals | 749.00 | 766.41 | **1.01385** | 8.46–11.91 |
| m16/busy/B32/mixed/0/1/percussive | 716.03 | 713.36 | 0.98750 | 8.46–11.91 |
| m16/busy/B32/mixed/0/1/steals | 871.50 | 854.37 | 0.96566 | 8.53–11.52 |
| m16/busy/B32/mixed/2/0/percussive | 593.21 | 583.62 | 0.98634 | 8.53–11.52 |
| m16/busy/B32/mixed/2/0/steals | 731.63 | 768.20 | 1.00562 | 8.53–11.52 |
| m16/busy/B32/mixed/2/1/percussive | 704.62 | 696.32 | 0.99098 | 8.25–11.07 |
| m16/busy/B32/mixed/2/1/steals | 864.58 | 864.99 | 1.00005 | 8.25–11.07 |
| m16/lanes/A16/0/0/0/distinct | 395.22 | 403.84 | 1.00221 | 7.19–8.76 |
| m16/lanes/A16/0/8/8/distinct | 430.83 | 434.51 | 1.00226 | 7.19–8.96 |
| m16/lanes/A16/0/64/0/distinct | 586.47 | 612.66 | 0.99604 | 7.19–8.96 |
| m16/lanes/A16/0/0/64/distinct | 742.61 | 773.84 | 1.00479 | 7.19–8.96 |
| m16/lanes/A16/0/64/64/distinct | 913.18 | 915.50 | 1.00162 | 7.09–9.76 |
| m16/lanes/A16/0/64/64/identical | 735.19 | 727.64 | 0.99131 | 7.09–9.76 |
| m16/lanes/A16/0/64/64/constant | 398.98 | 396.20 | 1.00141 | 7.09–9.76 |
| m16/lanes/A16/0/64/64/step | 704.38 | 692.42 | 0.98302 | 7.09–9.76 |
| m16/lanes/A16/0/64/64/masked | 611.56 | 619.64 | **1.01387** | 7.65–9.76 |
| m16/lanes/A16/2/0/0/distinct | 408.55 | 418.63 | **1.01810** | 7.65–9.38 |
| m16/lanes/A16/2/8/8/distinct | 442.63 | 452.63 | 1.00856 | 7.65–9.38 |
| m16/lanes/A16/2/64/0/distinct | 626.10 | 629.01 | 1.00621 | 7.65–9.38 |
| m16/lanes/A16/2/0/64/distinct | 796.14 | 790.55 | 0.99520 | 8.01–9.38 |
| m16/lanes/A16/2/64/64/distinct | 932.23 | 925.20 | **1.01054** | 8.01–8.95 |
| m16/lanes/A16/2/64/64/identical | 745.68 | 749.63 | 0.99508 | 7.85–8.95 |
| m16/lanes/A16/2/64/64/constant | 389.88 | 392.28 | 1.00615 | 7.85–8.95 |
| m16/lanes/A16/2/64/64/step | 676.52 | 704.22 | 0.99816 | 7.85–8.63 |
| m16/lanes/A16/2/64/64/masked | 637.35 | 629.61 | 0.99275 | 7.85–9.14 |
| m16/lanes/A32/0/0/0/distinct | 717.67 | 720.41 | 1.00381 | 7.72–9.46 |
| m16/lanes/A32/0/8/8/distinct | 751.08 | 755.17 | 1.00656 | 7.56–9.46 |
| m16/lanes/A32/0/64/0/distinct | 920.46 | 909.42 | 0.99109 | 7.56–9.46 |
| m16/lanes/A32/0/0/64/distinct | 1030.58 | 1017.51 | 0.98732 | 7.42–9.46 |
| m16/lanes/A32/0/64/64/distinct | 1156.12 | 1146.48 | 0.99940 | 7.27–9.55 |
| m16/lanes/A32/0/64/64/identical | 978.38 | 967.94 | 0.99169 | 7.27–9.55 |
| m16/lanes/A32/0/64/64/constant | 699.32 | 707.82 | 1.00789 | 7.01–9.55 |
| m16/lanes/A32/0/64/64/step | 952.68 | 933.39 | 0.97389 | 7.01–10.23 |
| m16/lanes/A32/0/64/64/masked | 913.03 | 916.11 | 0.99800 | 6.85–10.23 |
| m16/lanes/A32/2/0/0/distinct | 737.29 | 738.76 | 1.00199 | 6.85–10.23 |
| m16/lanes/A32/2/8/8/distinct | 776.11 | 790.40 | **1.01936** | 6.85–10.23 |
| m16/lanes/A32/2/64/0/distinct | 934.55 | 930.67 | 0.99306 | 6.85–9.89 |
| m16/lanes/A32/2/0/64/distinct | 1058.58 | 1049.57 | 0.99259 | 7.01–9.89 |
| m16/lanes/A32/2/64/64/distinct | 1167.98 | 1221.69 | **1.03061** | 7.51–9.42 |
| m16/lanes/A32/2/64/64/identical | 1006.65 | 1010.55 | 0.99414 | 7.50–9.42 |
| m16/lanes/A32/2/64/64/constant | 726.42 | 721.76 | 0.99996 | 7.50–8.99 |
| m16/lanes/A32/2/64/64/step | 986.89 | 962.71 | 0.98478 | 7.38–8.99 |
| m16/lanes/A32/2/64/64/masked | 937.39 | 932.40 | 0.99777 | 7.38–8.99 |
| m16/rows/1/0/false | 739.92 | 731.52 | 0.98748 | 6.94–8.40 |
| m16/rows/1/0/true | 754.45 | 759.68 | 0.99699 | 6.79–8.40 |
| m16/rows/1/0.45/false | 718.91 | 732.79 | 1.00737 | 6.79–8.13 |
| m16/rows/1/0.45/true | 739.67 | 729.63 | 0.99376 | 6.79–8.13 |
| m16/rows/16/0/false | 732.89 | 727.06 | 0.98025 | 6.79–8.13 |
| m16/rows/16/0/true | 635.63 | 640.21 | 1.00722 | 6.85–8.01 |
| m16/rows/16/0.45/false | 730.77 | 723.36 | 0.98989 | 6.85–8.01 |
| m16/rows/16/0.45/true | 691.44 | 692.24 | 0.99580 | 6.94–8.01 |
| m16/tails/0 | 687.97 | 673.72 | 0.98879 | 7.15–8.45 |
| m16/tails/1 | 787.37 | 785.07 | 1.00275 | 7.15–8.45 |
| m16/overload/mixed | 1435.06 | 1437.01 | 1.00767 | 8.04–9.26 |
| m16/overload/stab | 1584.64 | 1569.79 | 0.98207 | 8.04–9.26 |
| m16/overload/sub | 1456.36 | 1432.27 | 0.99562 | 8.30–9.88 |
| new/eqQ-default | 937.81 | 936.79 | 1.00300 | 6.67–7.70 |
| new/eqQ-4 | 936.22 | 940.20 | 1.00719 | 6.67–7.70 |
| new/eqQ-ramp | 935.83 | 972.69 | **1.05022** | 6.73–8.26 |
| new/toneDecay-0 | 661.02 | 674.74 | **1.01566** | 6.73–8.26 |
| new/toneDecay-0.08 | 664.14 | 715.01 | **1.07974** | 6.67–8.26 |

Retained M13/M14/M15 controls by row index:

| Row | Controls |
| --- | --- |
| m13-wasm/0 | on=0, voice=kick |
| m13-wasm/1 | on=0, voice=sub |
| m13-wasm/2 | on=0, voice=ramp |
| m13-wasm/3 | on=0, voice=mixed |
| m13-wasm/4 | on=0, voice=mixed-ramp |
| m13-wasm/5 | on=1, voice=kick |
| m13-wasm/6 | on=1, voice=sub |
| m13-wasm/7 | on=1, voice=ramp |
| m13-wasm/8 | on=1, voice=mixed |
| m13-wasm/9 | on=1, voice=mixed-ramp |
| m15-sub-wasm/0 | variant=zero |
| m15-sub-wasm/1 | variant=maximum |
| m15-sub-wasm/2 | variant=bias-ramp |
| m15-sub-wasm/3 | variant=both-ramp |
| m14-wasm/0 | variant=normal, pattern=0, song=0, width=0, effectiveLanes=0, exponentialLanes=0 |
| m14-wasm/1 | variant=normal, pattern=8, song=8, width=0, effectiveLanes=16, exponentialLanes=16 |
| m14-wasm/2 | variant=normal, pattern=64, song=0, width=0, effectiveLanes=64, exponentialLanes=64 |
| m14-wasm/3 | variant=normal, pattern=0, song=64, width=0, effectiveLanes=64, exponentialLanes=64 |
| m14-wasm/4 | variant=normal, pattern=64, song=64, width=0, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/5 | variant=normal, pattern=64, song=64, mode=identical, width=0, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/6 | variant=normal, pattern=64, song=64, mode=constant, width=0, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/7 | variant=normal, pattern=64, song=64, mode=step, width=0, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/8 | variant=normal, pattern=64, song=64, mode=masked, width=0, effectiveLanes=64, exponentialLanes=64 |
| m14-wasm/9 | variant=edits, pattern=64, song=64, width=1, oversampling=0, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/10 | variant=edits, pattern=64, song=64, width=1, oversampling=1, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/11 | variant=edits, pattern=64, song=64, width=2, oversampling=0, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/12 | variant=edits, pattern=64, song=64, width=2, oversampling=1, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/13 | variant=steals, pattern=0, song=0, width=0, voice=kick, knock=0.305, decay=0.002, scale=0.0625, effectiveLanes=0, exponentialLanes=0 |
| m14-wasm/14 | variant=steals, pattern=0, song=0, width=0, voice=kick, knock=0.305, decay=0.002, scale=15.9375, effectiveLanes=0, exponentialLanes=0 |
| m14-wasm/15 | variant=steals, pattern=0, song=0, width=0, voice=kick, knock=0.305, decay=0.1, scale=0.0625, effectiveLanes=0, exponentialLanes=0 |
| m14-wasm/16 | variant=steals, pattern=0, song=0, width=0, voice=kick, knock=0.305, decay=0.1, scale=15.9375, effectiveLanes=0, exponentialLanes=0 |
| m14-wasm/17 | variant=steals, pattern=0, song=0, width=0, voice=kick, knock=1, decay=0.002, scale=0.0625, effectiveLanes=0, exponentialLanes=0 |
| m14-wasm/18 | variant=steals, pattern=0, song=0, width=0, voice=kick, knock=1, decay=0.002, scale=15.9375, effectiveLanes=0, exponentialLanes=0 |
| m14-wasm/19 | variant=steals, pattern=0, song=0, width=0, voice=kick, knock=1, decay=0.1, scale=0.0625, effectiveLanes=0, exponentialLanes=0 |
| m14-wasm/20 | variant=steals, pattern=0, song=0, width=0, voice=kick, knock=1, decay=0.1, scale=15.9375, effectiveLanes=0, exponentialLanes=0 |
| m14-wasm/21 | variant=normal, pattern=64, song=64, width=2, voice=kick, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/22 | variant=steals, pattern=64, song=64, width=2, voice=kick, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/23 | variant=normal, pattern=64, song=64, width=2, voice=mixed, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/24 | variant=steals, pattern=64, song=64, width=2, voice=mixed, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/25 | variant=normal, pattern=64, song=64, width=2, voice=stab, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/26 | variant=steals, pattern=64, song=64, width=2, voice=stab, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/27 | variant=normal, pattern=64, song=64, width=2, voice=membrane, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/28 | variant=steals, pattern=64, song=64, width=2, voice=membrane, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/29 | oversampling=0 |
| m14-wasm/30 | oversampling=1 |
| m14-wasm/31 | variant=edits, pattern=64, song=64, width=1, voice=kick, effectiveLanes=128, exponentialLanes=79 |
| m14-wasm/32 | variant=rows, pattern=64, song=64, width=2, dense=True, turnover=True, effectiveLanes=115, exponentialLanes=66 |

New workloads use 32 voices plus 32 steal tails on 32 busy channels. EQ cases
set 933 Hz / −9 dB with Q 0.707, Q 4, or alternating Q 0.707/4 live edits.
Rim cases set tone2 520 Hz / Q 8 with toneDecay 0 or 0.08 s. The M16 side uses
its legacy value because it cannot implement the new controls. The ramp's M17
measurement includes the live writes. The three enabled-path costs are
descriptive; the two additional default-value controls are still subject to the
legacy-cost requirement. Enabled-path timings do not show that a feature costs zero.

## Build and reproduction

Production wasm SHA-256:
`915024cc9ec4bd597fd06516e710550b4d2279cbbf04a2ed06c4f475a2336621`.
Benchmark wasm SHA-256:
`f9e196e16f85907b01ac7d271c9b9d53982ecf1be52e50eebd9f9fad7bb99263`.

`cargo test --release --no-fail-fast` passes all **401 tests**. The final targeted
M17 checks, `cargo fmt --check`, clippy with warnings denied, and the release
wasm build pass. No-allocation and existing chase/preroll regressions also pass.
Commands from `engine/`:

```sh
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
cargo test --release
cargo clippy --all-targets --release -- -D warnings
cargo build --release --target wasm32-unknown-unknown
node tests/m17-wasm.mjs
node tests/m17-goldens.mjs
python3 scripts/m17-run-audio-ab.py
python3 scripts/m17-expanded-audio.py
taskset -c 7 node --no-liftoff tests/m17-new-audio.mjs
```

The timing scripts use the preserved `$TMPDIR/m17/m16-bench.wasm` and
`m17-bench.wasm`. `scripts/m17-freeze-inputs.mjs` reconstructs input blobs from
the archived HEAD source; it refuses to overwrite captures. Existing golden
runners are `tests/m{13,14,15,16}-goldens.mjs`; new demo native capture/verification
is `tests/m17_compat.rs`.
