# M15 — sub drive bias

**Acceptance status: DSP, compatibility and validation pass; CPU acceptance is
not met.** The two five-pair comparisons have 20/47 and 11/47 audio medians
above the 1% limit. Neither isolated optimization candidate resolved the
remaining cost. M15 is not marked accepted; no CPU threshold or exception is waived.

Implementation follows frozen §29.1 and §26.3. No spec or contract change is requested.
Only engine files were edited. Claude's generated `src/contract.rs` was already present;
no generator, commit, or state-changing git command was run.

## DSP and compatibility design

Sub parameter 20 now reaches voice creation and parameter refresh. Drive and bias
share a finite 20 ms linear ramp, restarted from their current values on retarget.
Bias edits keep the wet-only 5 Hz blocker history. Creation, clear, glide, steals,
the aliasing fade, wet/dry mix and settled-zero clearing retain the M13 rules.

The wet unit-sine fundamental is tabulated on 257 drive knots × 41 bias knots,
using 32,768-point periodic quadrature and bilinear interpolation. Bias 0.2 uses
the original M13 normalization table, settled tanh subtraction and ramp lookup.
The settled sample path still has one tanh, one normalization division and the
original blocker/mix arithmetic. Non-default ramps use a 1,025-entry tanh table
for the subtraction term, so they add no transcendental evaluation per sample.

Independent quadrature at all 10,240 interpolation-cell centres and the domain
corners found a worst normalization error of **0.000864726 dB** (limit 0.01 dB).
The subtraction lookup error is below 0.000002. An independent copy of the old
M13 drive code checks exact sample bits across four rates, four initial drives,
retargets, settled zero and the frequency fade.

No decoder special case was needed: generated `since: 14, legacy: 0.2` metadata
already takes precedence over reading/validating the slot. Tests cover versions
1–13 with 0, 0.1, 0.2, 0.3, 0.4, NaN, infinity, -1 and 1; every one installs 0.2.
Version 14 preserves valid values and rejects non-finite/out-of-range values.
The wasm test independently checks v13/v14 decoding and identical v13 versus
v14/bias-0.2 PCM.

## Harmonics (§29.2)

Held D#1, measured frequency 38.890872955 Hz, 48 kHz, drive 0.4, harmonic2 1,
harmonics 0.3, low-pass 900 Hz, sustain 1. The isolated voice has no channel
processing (channel drive 0). One second settles the voice and blocker, followed
by four seconds of Hann-windowed complex projection at each exact harmonic.
Values below are dB relative to each render's fundamental.

| Harmonic | Bias 0 | Bias 0.1 | Bias 0.2 | Bias 0.3 | Bias 0.4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2 | -19.403 | -17.419 | -14.048 | -11.242 | -9.042 |
| 3 | -12.678 | -13.059 | -14.269 | -16.582 | -20.248 |
| 4 | -26.386 | -23.005 | -19.411 | -17.586 | -17.306 |
| 5 | -20.413 | -21.278 | -23.733 | -25.359 | -22.731 |
| 6 | -28.090 | -25.986 | -23.851 | -23.728 | -25.095 |
| 7 | -25.838 | -26.859 | -28.599 | -27.687 | -26.405 |
| 8 | -30.727 | -29.370 | -28.345 | -28.992 | -29.200 |
| 9 | -30.459 | -31.333 | -31.924 | -30.917 | -30.726 |
| 10 | -33.843 | -32.998 | -32.720 | -33.272 | -32.955 |
| 11 | -34.598 | -35.204 | -35.199 | -34.720 | -34.848 |
| 12 | -37.208 | -36.710 | -36.783 | -36.949 | -36.709 |
| 13 | -38.485 | -38.861 | -38.711 | -38.644 | -38.730 |
| 14 | -40.699 | -40.430 | -40.597 | -40.594 | -40.600 |
| 15 | -42.245 | -42.468 | -42.362 | -42.468 | -42.535 |
| 16 | -44.262 | -44.134 | -44.295 | -44.316 | -44.460 |

**All harmonic gates pass.** Zero bias has H2 -19.403 dB and
H4 -26.386 dB. H10–H16 differ from bias 0.2 by at most
1.123 dB (limit 2 dB). The fundamental differs by +0.01500 dB
(limit ±0.5 dB). Fundamental amplitudes for the five biases are
0.802012959, 0.802109540, 0.800628907, 0.797752460, 0.794250328.

All five measured biases satisfy the H10–H16 and fundamental-level limits;
the largest fundamental deviation across the full set is 0.06948 dB.

## Live edits

Tests exercise 0.2 → 0 → 0.4 → 0.2, plus simultaneous drive/bias retargeting at
22.05, 48, 96 and 192 kHz. The blocker recurrence is checked sample by sample,
and its state is unchanged at retarget. Ramps finish at exactly 20 ms; repeated
refreshes do not restart them. State is also checked through glide and steals.

At 48 kHz, the largest adjacent sample step during edits is 0.022556633;
the maximum ordinary steady waveform step across these biases is 0.022471622.
The largest deviation from the unedited next sample at a ramp's onset is
0.000051141. The test bounds both excess waveform slope and edit-onset change,
rather than treating the normal steep driven waveform as a click.

## Frozen references

Before changing DSP, all existing native and wasm M13/M14 goldens passed.
The five full demos match the sources committed at `f496c58` (verified with a
read-only diff). Native and wasm PCM for all five demos, plus a 101-step drive
sweep from 0 through 1, were captured before the DSP edit. Each demo renders its
full order list plus two seconds after stop. The sweep holds a live sub for
101 × 8,192 frames and reloads drive every step, including its 20 ms ramp.
All sweep blocks are audible: RMS spans approximately 0.11250–0.12125.

The native baseline had Claude's new generated metadata, with unchanged M14
DSP; its existing frozen native references pass. The wasm baseline is exactly
`2518889be5f5a55e1ec5f7f17a2ab10f95a646d2935e1a67639da70e50b81f51`.
The preserved matching M14 benchmark module is
`cf9d20035920f41f3545a218f6c07227fa2eea6b4c56c0c96ff715d9a845dff2`.

`tests/fixtures/m15/` contains input blobs, source/input hashes, separate native
and wasm PCM hashes, and the raw-file hash manifest. Native and wasm are compared
to their own baselines; their math-library rounding is not assumed identical.
Existing reference hashes were not changed. The v13 migration writer now limits
new defaults to `since <= 13`: otherwise the v14 contract would incorrectly put
0.2 into M14's reserved slot, which M14 rejects. Frozen demo inputs leave that
slot zero, as the original v13 encoder did.

The requested `$HOME/.cache/dub-techno-sep/m15/` directory is read-only in this
sandbox. Raw PCM, baseline wasm copies and detailed logs instead live in
`$HOME/.cache/dub-techno-sep/tmp/m15/`, on the persistent disk filesystem.
No raw PCM is in the repository or RAM-backed `/tmp`. Every command uses the
requested disk-backed TMPDIR where temporary storage is needed.

## Build

Production wasm SHA-256:
`54e80ffe28ba76ac9045bb608333d4a220894e49d374193c93bdcaea95f5fe17`.
Benchmark wasm SHA-256:
`7fa81944a16bdba1867dd6ac92e4a20620af39331ec39de0c68857347b23fcda`.
The production module is 462,711 bytes (M14: 419,300), with no imports,
22 production exports, ABI 5, status 6 and unchanged upload/record layouts.

The final wasm reproduces every existing M13/M14 golden, all five f496c58 demos
and the drive sweep exactly.
`cargo clippy --all-targets --release -- -D warnings`, the release wasm build,
M15 wasm decoding checks, M14 ABI checks and the retained M14 DSP test pass.
The old M13 metadata test now checks unsupported versions above the current
version, while the M15 test asserts version 14 and the exact new metadata.

## Validation and CPU

All **367 release tests** pass, including every retained native M13/M14 golden
and the six new native PCM references. All wasm golden suites pass against the
final production module. The M15 DSP tests were rerun after extending the
harmonic assertions to all five biases, and clippy is clean with warnings denied.

## CPU A/B results

Both rounds ran after validation, on CPU 7 of an AMD Ryzen 7 9800X3D, with V8
`--no-liftoff`. Each round contains five pairs for all 99 cases: the retained
18-case M13 suite, four new bias cases, and the full 77-case M14 matrix.
All timed callbacks contribute to the original means and peaks; none are trimmed.
Uptime is logged before and after every runner process. Baseline and candidate
wasm hashes appear above and in both logs.

The first round follows `scripts/m14-run-ab.py`'s suite-level ordering. Large
swings, including in kick cases, motivated a second round with the builds next
to each other for each workload. It alternates the first build between pairs.
Generated wrappers only select modules and tag records: workload bodies,
warmups, measurement counts, occupancy assertions and absolute gates are unchanged.
Both rounds are retained; the second does not erase the first.

The four additional cases compare M14's fixed 0.2 bias to M15's bias 0, bias 0.4,
a 0↔0.4 bias ramp, and a simultaneous bias/drive ramp (drive 0.25↔1).
They assert 32 voices plus 32 steal tails, just like the retained M13 audio tests.

| Round | Audio medians > 1.01 | Median ratio across audio cases | Worst audio median | All metrics > 1.01 | 1-minute load range |
| --- | ---: | ---: | ---: | ---: | --- |
| Suite-adjacent | 20/47 | 1.00193 | 1.26889 | 47/141 | 11.23–22.16 |
| Workload-adjacent | 11/47 | 1.00206 | 1.05412 | 39/141 | 5.75–15.09 |

An aggregate ratio does not waive individual workload failures. The 1% limit
and the original absolute gates have not been relaxed. These measurements do
not close the deferred quiet-machine work or alter the exceptions in §27.5.

The tables use **median pairwise M15/M14 ratios**. Time columns are separate
medians of the five aggregate means/peaks, converted to microseconds; consequently
a displayed ratio need not equal the quotient of the displayed time medians.
Ratios over 1.01 are bold. Every individual pair is available in
`tests/fixtures/m15/cpu-ab.json` and `cpu-adjacent.json`; complete per-run records,
gate-failure messages and uptime are in `$TMPDIR/m15/ab*.log` and `ab*-runs.json`.
No failing measurement was discarded. M14 cases without an explicit voice use
the original mixed-voice default; all other unspecified controls retain the
original runner defaults.

### Audio means

| Case / metric | Controls | First M14 µs | First M15 µs | First ratio | Adjacent M14 µs | Adjacent M15 µs | Adjacent ratio |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| m13-wasm/0/audio/meanUs | on=0, voice=kick | 835.72 | 912.87 | **1.10123** | 812.73 | 808.70 | 0.99845 |
| m13-wasm/1/audio/meanUs | on=0, voice=sub | 984.34 | 962.39 | **1.05831** | 862.73 | 842.79 | 1.00446 |
| m13-wasm/2/audio/meanUs | on=0, voice=ramp | 1003.08 | 1030.48 | **1.13215** | 883.26 | 931.06 | **1.05412** |
| m13-wasm/3/audio/meanUs | on=0, voice=mixed | 936.27 | 981.73 | **1.12006** | 816.47 | 806.20 | 0.97831 |
| m13-wasm/4/audio/meanUs | on=0, voice=mixed-ramp | 945.64 | 995.08 | **1.06005** | 807.06 | 803.85 | 0.99401 |
| m13-wasm/9/audio/meanUs | on=1, voice=kick | 892.97 | 916.05 | 1.00900 | 814.24 | 800.82 | 1.00057 |
| m13-wasm/10/audio/meanUs | on=1, voice=sub | 956.43 | 926.07 | 0.99885 | 820.68 | 875.08 | 1.00206 |
| m13-wasm/11/audio/meanUs | on=1, voice=ramp | 974.80 | 978.58 | 0.96918 | 836.90 | 913.92 | 1.00086 |
| m13-wasm/12/audio/meanUs | on=1, voice=mixed | 928.28 | 909.02 | 0.98445 | 828.29 | 784.96 | 0.99072 |
| m13-wasm/13/audio/meanUs | on=1, voice=mixed-ramp | 934.20 | 944.84 | **1.07894** | 777.27 | 771.37 | 0.99240 |
| m15-sub-wasm/0/audio/meanUs | variant=zero | 944.98 | 913.90 | 0.97865 | 822.68 | 884.92 | **1.04110** |
| m15-sub-wasm/1/audio/meanUs | variant=maximum | 915.26 | 920.26 | 0.95456 | 864.23 | 843.68 | **1.01613** |
| m15-sub-wasm/2/audio/meanUs | variant=bias-ramp | 908.87 | 955.64 | **1.02194** | 826.95 | 880.19 | **1.03394** |
| m15-sub-wasm/3/audio/meanUs | variant=both-ramp | 920.72 | 940.70 | 1.00837 | 900.21 | 821.45 | 0.98183 |
| m14-wasm/0/audio/meanUs | variant=normal, pattern=0, song=0, width=0 | 696.72 | 703.88 | **1.03487** | 633.03 | 616.77 | 0.99450 |
| m14-wasm/1/audio/meanUs | variant=normal, pattern=8, song=8, width=0 | 737.89 | 736.17 | **1.01725** | 632.81 | 629.71 | 0.99682 |
| m14-wasm/2/audio/meanUs | variant=normal, pattern=64, song=0, width=0 | 856.56 | 846.61 | 0.99265 | 746.38 | 730.55 | 1.00582 |
| m14-wasm/3/audio/meanUs | variant=normal, pattern=0, song=64, width=0 | 840.29 | 808.58 | 0.96226 | 750.35 | 713.98 | 0.98904 |
| m14-wasm/4/audio/meanUs | variant=normal, pattern=64, song=64, width=0 | 965.17 | 993.98 | 0.95812 | 877.17 | 789.24 | 0.94526 |
| m14-wasm/5/audio/meanUs | variant=normal, pattern=64, song=64, mode=identical, width=0 | 821.83 | 816.61 | 0.93586 | 688.59 | 696.09 | 1.00538 |
| m14-wasm/6/audio/meanUs | variant=normal, pattern=64, song=64, mode=constant, width=0 | 740.68 | 729.26 | 0.95986 | 614.90 | 628.91 | **1.02009** |
| m14-wasm/7/audio/meanUs | variant=normal, pattern=64, song=64, mode=step, width=0 | 735.21 | 785.99 | 0.98335 | 662.84 | 650.57 | 0.99305 |
| m14-wasm/8/audio/meanUs | variant=normal, pattern=64, song=64, mode=masked, width=0 | 841.11 | 827.41 | 0.99859 | 718.82 | 715.00 | 1.00132 |
| m14-wasm/9/audio/meanUs | variant=edits, pattern=64, song=64, width=1, oversampling=0 | 874.31 | 858.02 | 0.97084 | 759.04 | 768.52 | **1.01392** |
| m14-wasm/10/audio/meanUs | variant=edits, pattern=64, song=64, width=1, oversampling=1 | 878.60 | 1082.37 | 1.00193 | 827.37 | 815.90 | 1.00163 |
| m14-wasm/11/audio/meanUs | variant=edits, pattern=64, song=64, width=2, oversampling=0 | 786.76 | 884.01 | **1.12361** | 752.73 | 758.76 | 0.99996 |
| m14-wasm/12/audio/meanUs | variant=edits, pattern=64, song=64, width=2, oversampling=1 | 950.15 | 971.37 | **1.02233** | 826.10 | 852.14 | **1.02065** |
| m14-wasm/13/audio/meanUs | voice=kick, variant=steals, pattern=0, song=0, width=0, knock=0.305, decay=0.002, scale=0.0625 | 874.06 | 886.82 | **1.04073** | 862.30 | 856.05 | 1.00550 |
| m14-wasm/14/audio/meanUs | voice=kick, variant=steals, pattern=0, song=0, width=0, knock=0.305, decay=0.002, scale=15.9375 | 913.00 | 927.39 | 0.98748 | 841.67 | 823.69 | 0.99046 |
| m14-wasm/15/audio/meanUs | voice=kick, variant=steals, pattern=0, song=0, width=0, knock=0.305, decay=0.1, scale=0.0625 | 954.30 | 893.41 | 0.97671 | 817.22 | 804.97 | 1.00964 |
| m14-wasm/16/audio/meanUs | voice=kick, variant=steals, pattern=0, song=0, width=0, knock=0.305, decay=0.1, scale=15.9375 | 902.32 | 929.00 | 0.92754 | 808.70 | 857.01 | 0.99871 |
| m14-wasm/17/audio/meanUs | voice=kick, variant=steals, pattern=0, song=0, width=0, knock=1, decay=0.002, scale=0.0625 | 1130.83 | 940.06 | 0.83130 | 808.14 | 803.55 | 1.00717 |
| m14-wasm/18/audio/meanUs | voice=kick, variant=steals, pattern=0, song=0, width=0, knock=1, decay=0.002, scale=15.9375 | 1017.54 | 899.36 | 0.95552 | 810.53 | 825.16 | 1.00603 |
| m14-wasm/19/audio/meanUs | voice=kick, variant=steals, pattern=0, song=0, width=0, knock=1, decay=0.1, scale=0.0625 | 907.02 | 891.79 | 0.98982 | 831.35 | 804.86 | **1.01369** |
| m14-wasm/20/audio/meanUs | voice=kick, variant=steals, pattern=0, song=0, width=0, knock=1, decay=0.1, scale=15.9375 | 885.51 | 901.25 | 1.00079 | 797.71 | 839.16 | **1.01976** |
| m14-wasm/21/audio/meanUs | voice=kick, variant=normal, pattern=64, song=64, width=2 | 794.82 | 791.73 | 1.00745 | 693.25 | 734.24 | 1.00010 |
| m14-wasm/22/audio/meanUs | voice=kick, variant=steals, pattern=64, song=64, width=2 | 1151.98 | 1205.76 | **1.12295** | 1013.79 | 1018.06 | 1.00826 |
| m14-wasm/23/audio/meanUs | voice=mixed, variant=normal, pattern=64, song=64, width=2 | 948.38 | 945.21 | **1.06957** | 797.86 | 803.15 | 1.00117 |
| m14-wasm/24/audio/meanUs | voice=mixed, variant=steals, pattern=64, song=64, width=2 | 1282.02 | 1146.11 | 0.89398 | 961.64 | 979.77 | 1.00776 |
| m14-wasm/25/audio/meanUs | voice=stab, variant=normal, pattern=64, song=64, width=2 | 954.21 | 950.17 | 0.98379 | 837.05 | 855.64 | **1.02220** |
| m14-wasm/26/audio/meanUs | voice=stab, variant=steals, pattern=64, song=64, width=2 | 1252.48 | 1259.94 | **1.03783** | 1176.30 | 1110.83 | 0.99937 |
| m14-wasm/27/audio/meanUs | voice=membrane, variant=normal, pattern=64, song=64, width=2 | 682.09 | 719.65 | **1.05506** | 619.98 | 618.15 | 1.00688 |
| m14-wasm/28/audio/meanUs | voice=membrane, variant=steals, pattern=64, song=64, width=2 | 960.39 | 906.01 | 0.94441 | 811.14 | 814.76 | 1.00153 |
| m14-wasm/29/width-release-tails-settled-zero/meanUs | oversampling=0 | 261.47 | 290.57 | **1.01706** | 209.13 | 211.00 | 1.00891 |
| m14-wasm/30/width-release-tails-settled-zero/meanUs | oversampling=1 | 302.73 | 400.81 | **1.06982** | 262.23 | 247.27 | 0.99979 |
| m14-wasm/31/audio/meanUs | voice=kick, variant=edits, pattern=64, song=64, width=1 | 1013.81 | 1025.25 | **1.01129** | 725.13 | 732.01 | 1.00310 |
| m14-wasm/32/audio/meanUs | variant=rows, pattern=64, song=64, width=2, dense=True, turnover=True | 886.67 | 1057.35 | **1.26889** | 809.60 | 820.09 | **1.03355** |

### Preparation, preroll and service

| Case / metric | Controls | First M14 µs | First M15 µs | First ratio | Adjacent M14 µs | Adjacent M15 µs | Adjacent ratio |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| m13-wasm/5/preroll/peakMs | on=0, sr=48000, rows=16 | 1945.68 | 4265.58 | **2.06176** | 1610.44 | 1552.22 | 1.00677 |
| m13-wasm/6/preroll/peakMs | on=0, sr=48000, rows=32 | 2164.70 | 2420.90 | **1.07151** | 1626.36 | 1631.95 | 0.99816 |
| m13-wasm/7/preroll/peakMs | on=0, sr=96000, rows=16 | 1309.66 | 1394.79 | **1.10066** | 984.88 | 916.48 | 0.89949 |
| m13-wasm/8/preroll/peakMs | on=0, sr=96000, rows=32 | 1385.97 | 1319.97 | 0.96259 | 1090.06 | 986.12 | 0.91625 |
| m13-wasm/14/preroll/peakMs | on=1, sr=48000, rows=16 | 1624.97 | 1645.34 | 1.00177 | 1549.50 | 1510.59 | 0.99138 |
| m13-wasm/15/preroll/peakMs | on=1, sr=48000, rows=32 | 4508.76 | 1652.37 | 0.35452 | 1503.94 | 1535.58 | **1.01052** |
| m13-wasm/16/preroll/peakMs | on=1, sr=96000, rows=16 | 1226.14 | 1055.47 | 0.96962 | 949.47 | 921.68 | 0.95457 |
| m13-wasm/17/preroll/peakMs | on=1, sr=96000, rows=32 | 2987.65 | 1019.35 | 0.35634 | 869.19 | 1055.35 | **1.25120** |
| m14-wasm/33/prefix/peakUs | pattern=64, song=64, points=512, chase=0 | 651.12 | 631.29 | 0.98805 | 619.05 | 606.49 | 0.96940 |
| m14-wasm/33/prefix/totalMs | pattern=64, song=64, points=512, chase=0 | 17937.96 | 20598.69 | **1.15874** | 18659.61 | 14864.01 | 0.78323 |
| m14-wasm/33/prefix/scheduledMs | pattern=64, song=64, points=512, chase=0 | 88755.56 | 88849.30 | 1.00117 | 88727.84 | 88732.61 | 1.00013 |
| m14-wasm/34/prefix/peakUs | pattern=64, song=64, points=512, chase=1 | 1362.61 | 1465.85 | **1.05675** | 1323.24 | 1292.90 | 1.00903 |
| m14-wasm/34/prefix/totalMs | pattern=64, song=64, points=512, chase=1 | 39372.69 | 40842.12 | **1.16308** | 36907.42 | 36546.06 | **1.02306** |
| m14-wasm/34/prefix/scheduledMs | pattern=64, song=64, points=512, chase=1 | 88867.07 | 88885.98 | 1.00069 | 88777.58 | 88804.77 | 1.00021 |
| m14-wasm/35/prefix/peakUs | pattern=64, song=8, points=4096, chase=0 | 431.05 | 418.50 | 0.99274 | 405.05 | 410.43 | 1.00804 |
| m14-wasm/35/prefix/totalMs | pattern=64, song=8, points=4096, chase=0 | 13831.98 | 12498.53 | 1.00528 | 9881.61 | 9966.46 | 0.98162 |
| m14-wasm/35/prefix/scheduledMs | pattern=64, song=8, points=4096, chase=0 | 88792.51 | 88751.06 | 0.99911 | 88644.92 | 88649.58 | 0.99973 |
| m14-wasm/36/prefix/peakUs | pattern=64, song=8, points=4096, chase=1 | 1271.16 | 1293.88 | **1.01787** | 1065.09 | 1150.47 | **1.10015** |
| m14-wasm/36/prefix/totalMs | pattern=64, song=8, points=4096, chase=1 | 32782.47 | 35149.50 | **1.03688** | 24824.71 | 29454.97 | **1.02575** |
| m14-wasm/36/prefix/scheduledMs | pattern=64, song=8, points=4096, chase=1 | 88820.14 | 88886.22 | 1.00036 | 88600.80 | 88793.50 | 1.00145 |
| m14-wasm/37/prefix/peakUs | pattern=64, song=64, points=0, chase=0 | 535.51 | 539.84 | 1.00809 | 518.18 | 513.94 | 1.00523 |
| m14-wasm/37/prefix/totalMs | pattern=64, song=64, points=0, chase=0 | 15116.13 | 17631.93 | **1.01692** | 16032.55 | 12425.88 | 1.00580 |
| m14-wasm/37/prefix/scheduledMs | pattern=64, song=64, points=0, chase=0 | 88821.39 | 88806.27 | 0.99983 | 88710.34 | 88665.89 | 1.00011 |
| m14-wasm/38/prefix/peakUs | pattern=64, song=64, points=0, chase=1 | 1295.80 | 1274.08 | 0.99078 | 1209.38 | 1226.12 | **1.01183** |
| m14-wasm/38/prefix/totalMs | pattern=64, song=64, points=0, chase=1 | 37327.95 | 38409.23 | **1.02897** | 35191.74 | 31548.34 | 1.00655 |
| m14-wasm/38/prefix/scheduledMs | pattern=64, song=64, points=0, chase=1 | 88796.97 | 88851.31 | 1.00118 | 88772.20 | 88796.46 | 1.00027 |
| m14-wasm/41/preroll/peakMs | sr=48000, rows=16 | 2352.63 | 2219.38 | 0.97290 | 2087.93 | 1945.28 | 0.96910 |
| m14-wasm/42/preroll/peakMs | sr=48000, rows=32 | 2766.93 | 2780.51 | **1.18009** | 2248.88 | 2131.01 | 0.95113 |
| m14-wasm/43/preroll/peakMs | sr=96000, rows=16 | 1424.86 | 1371.35 | **1.08232** | 1157.03 | 1162.22 | 0.98423 |
| m14-wasm/44/preroll/peakMs | sr=96000, rows=32 | 1851.57 | 4276.35 | **2.14074** | 2547.08 | 1411.36 | 0.48126 |
| m14-wasm/45/service/servicePeakUs | sr=48000, mode=0, hidden=False, blob=maximum | 1370.30 | 1299.08 | 0.95517 | 1198.17 | 1292.65 | **1.11507** |
| m14-wasm/45/service/meanUs | sr=48000, mode=0, hidden=False, blob=maximum | 1001.34 | 910.68 | 0.99537 | 871.51 | 875.85 | **1.01508** |
| m14-wasm/46/service/servicePeakUs | sr=48000, mode=0, hidden=False, blob=sparse | 1161.09 | 1161.31 | 1.00085 | 1078.79 | 1156.68 | **1.05908** |
| m14-wasm/46/service/meanUs | sr=48000, mode=0, hidden=False, blob=sparse | 875.59 | 818.28 | 0.95328 | 761.37 | 764.71 | **1.01975** |
| m14-wasm/47/service/servicePeakUs | sr=48000, mode=0, hidden=False, blob=legacy | 1123.18 | 1048.17 | 1.00372 | 1033.09 | 1034.61 | **1.07597** |
| m14-wasm/47/service/meanUs | sr=48000, mode=0, hidden=False, blob=legacy | 903.42 | 791.26 | 0.96812 | 775.26 | 761.07 | **1.04720** |
| m14-wasm/48/service/servicePeakUs | sr=48000, mode=0, hidden=False, blob=last-record-rejected | 1054.28 | 983.69 | 0.98397 | 944.09 | 951.13 | **1.02194** |
| m14-wasm/48/service/meanUs | sr=48000, mode=0, hidden=False, blob=last-record-rejected | 769.71 | 716.28 | 1.00489 | 707.04 | 700.94 | **1.01314** |
| m14-wasm/49/service/servicePeakUs | sr=48000, mode=1, hidden=False, blob=maximum | 661.93 | 678.50 | **1.01447** | 625.55 | 635.53 | **1.01990** |
| m14-wasm/49/service/meanUs | sr=48000, mode=1, hidden=False, blob=maximum | 488.16 | 452.50 | **1.01421** | 430.36 | 425.59 | 0.98892 |
| m14-wasm/50/service/servicePeakUs | sr=48000, mode=1, hidden=False, blob=sparse | 569.36 | 550.88 | 0.87504 | 501.73 | 498.90 | **1.01654** |
| m14-wasm/50/service/meanUs | sr=48000, mode=1, hidden=False, blob=sparse | 379.60 | 352.15 | 0.86921 | 331.14 | 330.17 | **1.01035** |
| m14-wasm/51/service/servicePeakUs | sr=48000, mode=1, hidden=False, blob=legacy | 424.53 | 422.11 | 0.97045 | 394.89 | 401.81 | **1.03655** |
| m14-wasm/51/service/meanUs | sr=48000, mode=1, hidden=False, blob=legacy | 324.33 | 295.37 | 0.91175 | 275.25 | 285.57 | **1.03749** |
| m14-wasm/52/service/servicePeakUs | sr=48000, mode=1, hidden=False, blob=last-record-rejected | 1042.53 | 1049.92 | 0.98960 | 953.32 | 963.32 | 0.99736 |
| m14-wasm/52/service/meanUs | sr=48000, mode=1, hidden=False, blob=last-record-rejected | 811.84 | 742.09 | 0.96952 | 692.30 | 684.48 | 0.98870 |
| m14-wasm/53/service/servicePeakUs | sr=48000, mode=0, hidden=True, blob=maximum | 1817.10 | 1777.40 | 0.97815 | 1619.78 | 1566.53 | 0.96713 |
| m14-wasm/53/service/meanUs | sr=48000, mode=0, hidden=True, blob=maximum | 1320.11 | 1211.22 | **1.01489** | 1210.80 | 1171.05 | 0.93383 |
| m14-wasm/54/service/servicePeakUs | sr=48000, mode=0, hidden=True, blob=sparse | 396.16 | 400.04 | 1.00979 | 365.54 | 364.15 | 1.00222 |
| m14-wasm/54/service/meanUs | sr=48000, mode=0, hidden=True, blob=sparse | 299.00 | 258.37 | 1.00859 | 232.72 | 233.70 | 1.00419 |
| m14-wasm/55/service/servicePeakUs | sr=48000, mode=0, hidden=True, blob=legacy | 206.22 | 195.19 | 0.95912 | 195.69 | 188.14 | 1.00143 |
| m14-wasm/55/service/meanUs | sr=48000, mode=0, hidden=True, blob=legacy | 145.82 | 136.63 | **1.02133** | 128.11 | 125.16 | 0.96575 |
| m14-wasm/56/service/servicePeakUs | sr=48000, mode=0, hidden=True, blob=last-record-rejected | 1441.85 | 1367.77 | 0.98495 | 1292.33 | 1310.80 | 0.99179 |
| m14-wasm/56/service/meanUs | sr=48000, mode=0, hidden=True, blob=last-record-rejected | 1061.98 | 998.89 | **1.01648** | 939.64 | 952.56 | 1.00646 |
| m14-wasm/57/service/servicePeakUs | sr=48000, mode=1, hidden=True, blob=maximum | 698.20 | 701.41 | **1.04187** | 646.00 | 628.64 | 0.97313 |
| m14-wasm/57/service/meanUs | sr=48000, mode=1, hidden=True, blob=maximum | 519.14 | 459.60 | **1.03549** | 434.30 | 421.95 | 0.97699 |
| m14-wasm/58/service/servicePeakUs | sr=48000, mode=1, hidden=True, blob=sparse | 538.51 | 537.35 | 0.99494 | 525.50 | 504.65 | 0.94896 |
| m14-wasm/58/service/meanUs | sr=48000, mode=1, hidden=True, blob=sparse | 382.55 | 407.21 | **1.04367** | 328.29 | 328.23 | **1.01470** |
| m14-wasm/59/service/servicePeakUs | sr=48000, mode=1, hidden=True, blob=legacy | 447.85 | 417.90 | 0.95935 | 392.14 | 412.60 | **1.01436** |
| m14-wasm/59/service/meanUs | sr=48000, mode=1, hidden=True, blob=legacy | 333.13 | 305.32 | 0.93651 | 273.50 | 281.29 | **1.02521** |
| m14-wasm/60/service/servicePeakUs | sr=48000, mode=1, hidden=True, blob=last-record-rejected | 1413.98 | 1407.68 | **1.01944** | 1330.99 | 1339.55 | **1.03022** |
| m14-wasm/60/service/meanUs | sr=48000, mode=1, hidden=True, blob=last-record-rejected | 1077.57 | 1014.73 | 0.94842 | 948.35 | 962.16 | 1.00423 |
| m14-wasm/61/service/servicePeakUs | sr=96000, mode=0, hidden=False, blob=maximum | 1342.14 | 1271.29 | 0.94435 | 1282.16 | 1201.59 | 0.90327 |
| m14-wasm/61/service/meanUs | sr=96000, mode=0, hidden=False, blob=maximum | 1039.82 | 911.53 | 0.94112 | 868.57 | 843.95 | 0.96938 |
| m14-wasm/62/service/servicePeakUs | sr=96000, mode=0, hidden=False, blob=sparse | 1177.77 | 1093.22 | 0.98576 | 1071.57 | 1090.32 | 1.00048 |
| m14-wasm/62/service/meanUs | sr=96000, mode=0, hidden=False, blob=sparse | 916.59 | 798.70 | 0.91980 | 757.21 | 753.44 | 0.99632 |
| m14-wasm/63/service/servicePeakUs | sr=96000, mode=0, hidden=False, blob=legacy | 1150.16 | 1050.41 | 0.90598 | 1029.77 | 1032.66 | 0.99979 |
| m14-wasm/63/service/meanUs | sr=96000, mode=0, hidden=False, blob=legacy | 910.77 | 795.08 | 0.95139 | 750.46 | 747.28 | 0.99853 |
| m14-wasm/64/service/servicePeakUs | sr=96000, mode=0, hidden=False, blob=last-record-rejected | 1040.17 | 969.02 | 0.91907 | 926.23 | 942.61 | **1.02903** |
| m14-wasm/64/service/meanUs | sr=96000, mode=0, hidden=False, blob=last-record-rejected | 780.42 | 711.48 | 1.00827 | 692.67 | 664.11 | 0.99697 |
| m14-wasm/65/service/servicePeakUs | sr=96000, mode=1, hidden=False, blob=maximum | 697.46 | 714.74 | 0.95960 | 645.95 | 675.82 | 1.00833 |
| m14-wasm/65/service/meanUs | sr=96000, mode=1, hidden=False, blob=maximum | 516.95 | 512.02 | 0.96205 | 438.45 | 448.40 | 0.99615 |
| m14-wasm/66/service/servicePeakUs | sr=96000, mode=1, hidden=False, blob=sparse | 539.77 | 580.91 | **1.09183** | 510.21 | 510.46 | 0.97866 |
| m14-wasm/66/service/meanUs | sr=96000, mode=1, hidden=False, blob=sparse | 400.25 | 370.02 | 0.96546 | 351.66 | 343.54 | 0.96593 |
| m14-wasm/67/service/servicePeakUs | sr=96000, mode=1, hidden=False, blob=legacy | 468.99 | 448.24 | 1.00192 | 427.78 | 418.68 | 0.96244 |
| m14-wasm/67/service/meanUs | sr=96000, mode=1, hidden=False, blob=legacy | 334.58 | 326.22 | 0.96972 | 311.01 | 297.40 | 0.93830 |
| m14-wasm/68/service/servicePeakUs | sr=96000, mode=1, hidden=False, blob=last-record-rejected | 1048.62 | 1001.35 | 0.98664 | 945.90 | 946.65 | 0.99247 |
| m14-wasm/68/service/meanUs | sr=96000, mode=1, hidden=False, blob=last-record-rejected | 812.41 | 743.50 | 0.91904 | 666.23 | 665.89 | 0.99949 |
| m14-wasm/69/service/servicePeakUs | sr=96000, mode=0, hidden=True, blob=maximum | 1772.77 | 1675.21 | 0.89541 | 1611.81 | 1528.22 | 0.85299 |
| m14-wasm/69/service/meanUs | sr=96000, mode=0, hidden=True, blob=maximum | 1377.20 | 1270.39 | 0.96500 | 1235.50 | 1139.98 | 0.88755 |
| m14-wasm/70/service/servicePeakUs | sr=96000, mode=0, hidden=True, blob=sparse | 398.01 | 392.35 | 0.98578 | 386.63 | 365.51 | 0.96537 |
| m14-wasm/70/service/meanUs | sr=96000, mode=0, hidden=True, blob=sparse | 287.31 | 255.99 | **1.03261** | 241.96 | 238.10 | **1.03290** |
| m14-wasm/71/service/servicePeakUs | sr=96000, mode=0, hidden=True, blob=legacy | 453.11 | 196.50 | 0.91606 | 193.49 | 191.86 | 0.95447 |
| m14-wasm/71/service/meanUs | sr=96000, mode=0, hidden=True, blob=legacy | 163.75 | 139.82 | 0.98427 | 136.81 | 127.98 | 0.92070 |
| m14-wasm/72/service/servicePeakUs | sr=96000, mode=0, hidden=True, blob=last-record-rejected | 1424.57 | 1423.90 | 0.99508 | 1342.95 | 1297.38 | 0.95325 |
| m14-wasm/72/service/meanUs | sr=96000, mode=0, hidden=True, blob=last-record-rejected | 1108.36 | 1054.48 | 1.00830 | 976.89 | 960.30 | 0.97788 |
| m14-wasm/73/service/servicePeakUs | sr=96000, mode=1, hidden=True, blob=maximum | 700.94 | 717.86 | 0.99215 | 651.02 | 704.77 | **1.03413** |
| m14-wasm/73/service/meanUs | sr=96000, mode=1, hidden=True, blob=maximum | 533.81 | 497.96 | **1.04999** | 441.61 | 445.50 | 1.00422 |
| m14-wasm/74/service/servicePeakUs | sr=96000, mode=1, hidden=True, blob=sparse | 568.33 | 559.06 | 0.99871 | 510.86 | 542.97 | **1.06015** |
| m14-wasm/74/service/meanUs | sr=96000, mode=1, hidden=True, blob=sparse | 428.65 | 454.13 | **1.05944** | 340.35 | 340.45 | 1.00471 |
| m14-wasm/75/service/servicePeakUs | sr=96000, mode=1, hidden=True, blob=legacy | 458.16 | 450.48 | 1.00388 | 434.72 | 435.12 | 1.00332 |
| m14-wasm/75/service/meanUs | sr=96000, mode=1, hidden=True, blob=legacy | 377.84 | 328.71 | 0.91912 | 307.94 | 303.26 | **1.02363** |
| m14-wasm/76/service/servicePeakUs | sr=96000, mode=1, hidden=True, blob=last-record-rejected | 1520.04 | 1402.68 | 0.93721 | 1272.94 | 1297.16 | 1.00749 |
| m14-wasm/76/service/meanUs | sr=96000, mode=1, hidden=True, blob=last-record-rejected | 1118.86 | 1042.80 | **1.02729** | 955.90 | 961.63 | 1.00938 |

### Absolute gates retained

Counts below are individual workload/run measurements that miss the unchanged
absolute limits (five measurements per workload/build in each round). They are
not discarded and are separate from the relative 1% requirement. Preparation
100 ms checks combine total and scheduled duration, as the original runner does.

| Round / build | Audio means ≥950 µs | Preroll peaks ≥2/1 ms | Preparation peaks ≥900 µs | Preparation ≥100 ms | Service deadline misses |
| --- | ---: | ---: | ---: | ---: | ---: |
| Suite-adjacent / M14 | 87 | 49 | 17 | 4 | 37 |
| Suite-adjacent / M15 | 90 | 49 | 15 | 0 | 19 |
| Workload-adjacent / M14 | 24 | 27 | 14 | 0 | 10 |
| Workload-adjacent / M15 | 29 | 27 | 15 | 0 | 10 |

### Exact-arithmetic optimization probes

Two isolated copies under `target/` tested forced inlining of drive processing
and lookup helpers, and packing the ramp counters into u16 (the maximum supported
20 ms ramp is 3,840 frames). Neither changes the intended floating-point
arithmetic. They were not applied to the validated source or production wasm.
Each candidate had five workload-adjacent pairs against the validated M15,
alternating the first build. These diagnostics use six identical M15 workloads
on both sides, including explicit default-bias steady and drive-ramp controls.

Ratios below are candidate/validated-M15, not candidate/M14. Full individual
pairs are in `tests/fixtures/m15/cost-isolation.json`; build hashes and uptime
are in `$TMPDIR/m15/cost-isolation.log`.

| Case | Force-inline median | Packed-counter median |
| --- | ---: | ---: |
| zero | 1.00413 | 0.99390 |
| maximum | 1.01504 | 0.99373 |
| bias-ramp | 0.98017 | 0.99147 |
| both-ramp | 1.00190 | 0.99330 |
| default | 1.00154 | 1.00121 |
| default-ramp | 0.99871 | 1.00044 |

Inlining trades a bias-ramp improvement for a maximum-bias regression. Packing
counters yields less than 1% on the non-default cases and essentially no change
on the default ramp. Neither demonstrates a fix for the full required matrix,
so neither is promoted on the strength of a favorable subset.

### Acceptance conclusion

DSP behavior, harmonic acceptance, legacy decoding, live-state handling, all
367 release tests, clippy, release wasm, ABI checks and every required native
and wasm golden pass. **The measured per-workload CPU requirement remains unmet.**
In the tighter run, the retained chase-off sub drive ramp is 1.05412; the added
zero-bias, maximum-bias and bias-only ramp cases are 1.04110, 1.01613 and 1.03394.
Seven full-M14 audio cases also exceed 1.01 (listed in the tables). Overall audio
medians near one do not establish compliance for those cases.

The variation between runs prevents attributing every miss to the DSP change,
but does not justify claiming a pass. Further performance work or a sufficiently
stable measurement environment is needed before M15 can satisfy §29.2. No change
to the frozen CPU requirement is proposed, and no new exception is assumed.

Reproduce from `engine/` with the preserved baseline artifacts:

```sh
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
cargo test --release
cargo clippy --all-targets --release -- -D warnings
cargo build --release --target wasm32-unknown-unknown
cargo build --release --target wasm32-unknown-unknown --features bench-internals --target-dir target/m15-bench
node tests/m13-goldens.mjs
node tests/m14-goldens.mjs
node tests/m15-goldens.mjs
node tests/m15-wasm.mjs
python3 scripts/m15-run-ab.py
python3 scripts/m15-adjacent-ab.py
```

The CPU scripts require `$TMPDIR/m15/m14-bench.wasm` and the frozen
`m14-contract.json`. The latter excludes the v14 reserved sub field so both
builds receive valid identical historical workloads. The input contract hash
is logged, and the original production wasm copy is `$TMPDIR/m15/m14.wasm`.
No files outside engine source/tests/scripts/report were edited, apart from
the explicitly described disk-backed temporary artifacts. No commit was made.
