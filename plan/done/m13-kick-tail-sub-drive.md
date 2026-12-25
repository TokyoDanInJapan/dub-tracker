# M13: kick tail and sub drive

§26. A milestone spec. Built and merged. The CPU check it still needs is in
`../pending/open-items.md` (§25.3). Section numbers
continue from the original single `PLAN.md` (see the index in `../../PLAN.md`).

## 26. M13: kick tail and sub drive (frozen, 25 November 2026)

The M12 gap measurements (§25.4) found 41 gaps between the demos and their references. Only two
need the engine: Low Drift's kick tail and Halflight's sub harmonics. This slice adds those two.
Claude drafts, Codex reviews, then the spec is frozen. Codex builds the engine and Claude the web
side, as in M10 to M12. Song version 12, `since: 12`.

### 26.1 Slice 1 draft

- **Kick tail (kick 16 `tailLevel`, kick 17 `tailDecay`):**
  - **Why:** the kick has one exponential decay. ld1's kick falls fast to about -17 dB by 140 ms,
    then slowly to -25 dB at 380 ms. Low Drift's kick is at -28 dB by 200 ms and -51 dB by
    300 ms. A longer `decay` lengthens the body as well, so the punch blurs.
  - **Rejected workaround:** `sustain` with a gate (`G`) on every hit gives a flat plateau, not a
    decay. The plateau's length also depends on the tempo and the pattern, and every kick cell
    needs the command.
  - **Form:**
    - `tailLevel`: 0 to 1, default 0, lin, `since: 12`, legacy 0, `smoothMs: 0`.
    - `tailDecay`: 0.02 to 4 s, default 0.4, exp, unit s, `since: 12`, legacy 0.4, `smoothMs: 0`.
  - **Behaviour:** with `L = tailLevel`, the amplitude becomes `(1 − L) · e(t) + L · e_tail(t)`.
    `e(t)` is the common envelope as now. `e_tail(t)` shares its attack and its release on
    note-off, but decays to 0 with the time constant `tailDecay` and has no sustain. Both start
    at 1, so the peak is unchanged. The voice stays active until both have faded. At `L = 0` the
    original arithmetic is kept, bit for bit.
  - **Target:** `tailLevel` 0.08 and `tailDecay` 0.4 should put the kick near -20 dB at 200 ms
    and -25 dB at 380 ms, with `decay` 0.45.
- **Sub drive (sub 19 `drive`):**
  - **Why:** p1's sub has a harmonic series out to the 16th (the 7th to 16th at -28 to -43 dB
    against the fundamental). Halflight's sub reaches -34 to -68 dB. Channel drive is a
    symmetric `tanh`, so it adds odd harmonics and squashes the 2nd, which p1 keeps at about
    -13 dB.
  - **Form:** 0 to 1, default 0, lin, `since: 12`, legacy 0, `smoothMs: 20`.
  - **Behaviour:** an asymmetric soft clip on the sub's oscillator sum, before its low-pass, so
    `lp` still sets how far up the series reaches. A proposal:
    - `g = 1 + 8 · drive`, a fixed bias `b = 0.2`.
    - `y = (tanh(g · (x + b)) − tanh(g · b)) / g_norm`, with `g_norm` chosen so that the
      fundamental's level stays within 1 dB of the undriven voice across the range.
    - A DC blocker (a one-pole high-pass near 5 Hz) after the clip, since the bias adds DC.
    - At `drive` 0 the original arithmetic is kept, bit for bit.
  - **Target:** at `drive` 0.5, `lp` 2000, `harmonic2` 0 and `harmonics` 0, the 2nd harmonic
    sits within 6 dB of -13 dB, and the 7th to 16th fall from about -28 to -43 dB.
  - **Aliasing:** the sub plays below about 120 Hz, so the 16th harmonic stays below 2 kHz. A
    high note (the sub played as a pure tone, §20.5) could alias at high `drive`. A proposal:
    fade the drive out above 500 Hz, as the harmonic terms already fade with frequency.

### 26.2 Questions for Codex's review

- Whether the two forms fit the voice code, the note chase (§24.2) and the preroll (§20.16).
- The calibration of `g_norm` and the bias, and the harmonic table at `drive` 0.25, 0.5 and 1.
- Whether `tailDecay` needs a range other than 0.02 to 4 s.
- The CPU cost. Both add a few operations a sample to one voice type. The 950 µs audio-mean gate
  (§24.3) and the 900 µs preparation peak gate must still pass.
- Compatibility: songs of version 11 and older render bit for bit as before.

### 26.3 Review and frozen spec

Codex's review is in `engine/M13_SPEC_REVIEW.md`. Claude accepted every change in it. Where 26.1
and this section differ, this section holds.

- **Kick tail:**
  - Two parallel envelopes, not sequential stages. Both start at 0 and share the existing linear
    attack. After the attack, the existing envelope approaches `sustain` as now, and the tail
    multiplies by `exp(-1/(tailDecay · s · sr))`, with `s` the hit's `E` scale (at least
    0.0625). `tailDecay` is a time constant, unlike `decay`.
  - The amplitude is `(1 − L) · e + L · e_tail`, applied once, after the kick's filter.
    Note-off, gate and replacement release both from their current values with the existing
    release coefficient.
  - The voice ends when both weighted parts are below 1e-5, after the attack with no effective
    sustain, or during the release. The effective sustain is `(1 − L) · sustain`. Natural
    exhaustion clears `held`.
  - Live edits refresh the parameters without resetting envelope state. The tail is tracked
    even while `L` is 0, so enabling it live does not restart it. Fresh hits reset it, and
    stolen voices carry it into the 2 ms fade.
  - `tailDecay` may be faster than the body. Its doc calls it an independent decay.
  - **Corrected target:** the draft's preset gives -16.6 dB at 200 ms and -27.1 dB at 380 ms.
    `decay` 0.234, `tailLevel` 0.144 and `tailDecay` 0.4 give -20.0 and -25.0 dB (envelope
    ratios, from the trigger, with the 1 ms attack). The default `decay` stays 0.45. A demo
    still checks its kick on an isolated render, since pitch, filter and click move the peak.
- **Sub drive:**
  - With `b = 0.2` and `g = 1 + 8 · d`, the wet signal is
    `u = (tanh(g · (x + b)) − tanh(g · b)) / g_norm(d)`, after the full oscillator sum and
    before `lp`.
  - The output is `x + w · (HP5(u) − x)` with `w = min(2d, 1) · fade(f)`, so the voice
    approaches the dry signal continuously as `d` falls to 0. Only the wet branch goes through
    the 5 Hz DC blocker, `h[n] = r · h[n−1] + (1 + r)/2 · (u[n] − u[n−1])` with
    `r = exp(−2π · 5/sr)`.
  - `g_norm(d)` normalises the wet fundamental: 1.1766, 1.2240 and 1.2405 at `d` 0.25, 0.5 and
    1. A precomputed 257-entry table over `d`, interpolated linearly, is within 0.001 dB.
  - **Smoothing:** a per-voice 20 ms linear ramp on `d` for live changes, since instrument
    `smoothMs` does nothing on its own. At a settled 0, the voice uses the original path and
    clears the blocker.
  - **Aliasing fade:** `fade(f)` is 1 below `f_off/2`, 0 above `f_off = min(1000, sr/32)`, and
    `1 − smoothstep` between, on the instantaneous frequency (glide, `N`, tune, pitch stages and
    channel pitch modulation included). At 48 kHz that is 500 to 1000 Hz.
  - **Blocker state:** copied on steals, kept on glide and `N`, reset on creation and clear.
  - **The series is uneven,** and Claude accepts that. At 55 Hz with `lp` 2000, `d` 1 gives the
    2nd at -14 dB, the 7th and 9th at -35, the 8th and 10th at -21 and -25, the 11th to 15th
    at -30 to -41, and the 16th at -58. Today's sub reaches -34 to -68 dB for the 7th to 16th.
    p1 has -28 to -43 dB. The demo can fill the 2nd and 3rd with `harmonic2` and `harmonics`.
- **Note chase:** a kick is eligible only with effective sustain above 0, so zero-sustain tails
  and `tailLevel` 1 never chase. A chased note restores fresh state at the window's start. Sub
  eligibility is unchanged.
- **Metadata:** kick 16 `tailLevel` (0 to 1, lin, default 0, legacy 0, `smoothMs` 0), kick 17
  `tailDecay` (0.02 to 4 s, exp, default 0.4, legacy 0.4, `smoothMs` 0) and sub 19 `drive`
  (0 to 1, lin, default 0, legacy 0, `smoothMs` 20). All `since: 12`, with no instrument
  automation. `blobVersion` becomes 12. ABI 5, status 6, record sizes, offsets and ID strides
  are unchanged.
- **Compatibility:** versions 1 to 12 are accepted. For version 11 and older, the decoder
  installs the legacy values whatever the reserved slots hold, NaN included, and keeps each
  source song's note-chase setting. Songs of version 11 and older, and the demos, render
  bit for bit as before: freeze native and wasm goldens before the change and compare exact PCM.
- **CPU:** the sub adds a `tanh` per enabled voice-sample, so the cost is more than a few
  operations. M12's worst audio mean was 919 to 926 µs against the 950 µs gate. Benchmark the
  enabled kick and sub, ramps and mixed cases at an asserted 32 voices plus 32 steal tails,
  alongside the existing workloads, warmed and on a quiet machine. All M12 gates stay: 950 µs
  audio mean, 900 µs preparation peak, under 100 ms for 8191-row preparation, and preroll peaks
  under 2 ms and 1 ms at 48 and 96 kHz.

### 26.4 Status (25 November 2026): built, CPU gates pending

- **Built by Codex** in a separate git worktree, then applied to the main checkout. Its report
  is `engine/M13_REPORT.md` and the raw figures are in `engine/M13_BENCHMARKS.txt`.
- **One contract fix:** Claude's contract edit left `acceptedVersions` ending at 11. Codex
  worked around it in the decoder, which also accepts `BLOB_VERSION`. Claude then added 12 to
  `acceptedVersions` and regenerated. The workaround is now redundant but harmless.
- **Checked by Claude:**
  - `cargo test --release` passes 342 tests, and clippy with warnings denied is clean.
  - The wasm Claude built matches Codex's (SHA-256 `6fe63266…`).
  - The web suite passes 138 tests on M13, after Japanese labels and descriptions for the
    three new parameters (`web/src/ui/i18n/ja-panels.ts`).
  - Halflight, Undertow and Low Drift, as tuned on 25 November 2026, render bit for bit the
    same on M13 (as version 12) and on M12 (encoded as version 11 with the M12 web code).
- **Measured by Codex on the built engine:** the kick preset gives -20.02 dB at 200 ms and
  -25.02 dB at 380 ms (envelope ratios). The sub's harmonics, measured from engine renders,
  match the table in its review within 0.01 dB.
- **CPU gates:** Codex timed them on a loaded machine (1-minute load 5.5 to 8.2 on 16 CPUs).
  All ten new M13 audio means pass the 950 µs gate (839 to 941 µs), and all preparation cases
  pass. Several M11, M12 and M13 audio means and preroll peaks failed under that load, as the
  M12 gates did on the previous engine. Rerun on a quiet machine before this slice is done.
