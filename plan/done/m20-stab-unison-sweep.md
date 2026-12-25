# M20: stab unison, filter sweep and noise gain

§35. A milestone spec. Built and merged. The CPU check it still needs is in
`../pending/open-items.md` (§25.3). Section numbers continue
from the original single `PLAN.md` (see the index in `../../PLAN.md`).

## 35. M20: stab unison, filter sweep and noise gain (29 November 2026)

The user listened to Salt Lantern (§31) and said that its riffs still sound wrong, and asked for
engine updates as required. Spectrograms of the breakdown (bars 85 to 91), where bcn's riffs play
alone, show a sound that the stab cannot make (§31.11):

- Riff 2 and the pad are unison saws. Each partial is smeared about ±25 cents, in proportion to its
  frequency. The stab has two oscillators a note, which give two lines that beat.
- Riff 2's filter opens from about 500 Hz to 1.3 kHz over 0.6 s. The stab's filter envelope only
  falls.
- A noise as strong as the harmonics passes through the same filter. The stab's noise at 1 is about
  30 dB under its saws.

The slice is small, so Codex reviews and builds it in one round, as M15 (§29) and M17 (§32) were.
Codex records any change to this spec, with its reason, in `engine/M20_REPORT.md`. Song version 19,
`since: 19`. ABI 6 and status 7 are unchanged.

### 35.1 Spec

Five new stab parameters. At their defaults, the voice's arithmetic and random draws are today's, bit
for bit.

- **`unison` (stab 36):** 2 to 8, a whole number, default and legacy 2. The main oscillators of each
  note. At 2, today's pair at ± `detune`. At n above 2, n oscillators share the note's waveform
  (`oscMix`, `pulseWidth`), with offsets from -`detune` to +`detune` cents. The outer two are at
  ± `detune`. The inner ones are spaced unevenly by a fixed table, so that the differences of adjacent
  offsets are not equal and the sum has no short common beat. The sum is scaled by sqrt(2/n), so the
  power stays that of the pair. Each oscillator's start phase is seeded and random, from a stream that
  no other draw shares, latched at the trigger. Pitch envelope, drift, `N` slides and LFO pitch apply
  to all. `phaseVariation` then has no further effect. It latches on fresh voices, as `filterSlope`
  does.
- **`filterSweep` (stab 37):** -72 to 72 semitones, default and legacy 0. An offset that the cutoff
  approaches after `filterSweepDelay`, as (1 - exp(-(t - delay)/`filterSweepTime`)) × `filterSweep`. It adds
  to the filter envelope and the velocity offset, for both filter slopes, and is evaluated per sample
  as the filter envelope is.
- **`filterSweepDelay` (stab 38):** 0 to 2 s, default 0.
- **`filterSweepTime` (stab 39):** 0.005 to 4 s, exp, default and legacy 0.3.
- **`noiseGain` (stab 40):** 0 to 48 dB, default and legacy 0. Gain on the stab's noise before the
  filter. Not normalised, as `bedGain` is not.

A held voice restored by the note chase starts as the chase starts any stab voice today. Codex says
what its sweep and phases do there, and keeps that consistent with the existing envelopes.

### 35.2 Acceptance

- Every existing golden renders bit for bit, and version 1 to 18 blobs decode the new parameters as
  their legacy values whatever the reserved slots hold, NaN included.
- **Unison:** a saw at 110 Hz, `detune` 25, `unison` 7, filter open, 4 s: the power at each harmonic
  (within ± 30 cents) is within 1.5 dB of `unison` 2's, the 8th harmonic shows 7 resolvable lines, and
  no two adjacent offsets differ by the same cents within 5%. Two triggers on one song differ in phase
  and are the same on every render.
- **Sweep:** white noise through it (`noiseGain` 48, no oscillators is not possible, so use a 30 Hz saw
  at minimum level against the noise): the -3 dB corner at t = delay + T is within 5% of
  cutoff × 2^(0.632 × sweep / 12), for +24 and -24 semitones.
- **Noise gain:** +20 dB raises the noise by 20 ± 0.1 dB.
- **CPU:** paired runs against M19 on this machine show no cost at the defaults beyond the A/A spread.
  Report the cost of a 4-note chord at `unison` 7. Absolute gates wait for the quiet-machine run. Do
  not attempt it.

### 35.3 Status

Accepted on 29 November 2026, with the quiet-machine CPU run pending (as for M13 to M19). The wasm is
`905f9e4e…`, 95 goldens and 446 native tests pass (Codex, `engine/M20_REPORT.md`), and 208 web tests pass.

- **Checked by Claude:** five demos render byte for byte as on M19. Unison 7 has its power within 0.1 dB of
  the pair per harmonic (a saw at 110 Hz, to the 20th) and seven uneven lines at the 8th. The sweep's corner is
  within about 2% of the spec, up and down. 20 dB of noise gain measures 19.9 dB in the mix. The app's
  build gives Codex's wasm byte for byte.
- **Stack:** the larger voices need a 2 MiB wasm stack, set in `engine/.cargo/config.toml`. Cargo reads it only
  from inside `engine/`, so `npm run build:engine` now builds from there. A build from the repository root made a
  wasm that crashed at start-up.
- **CPU (a loaded machine):** the final paired runs show no cost at the defaults beyond the A/A spread, after several
  earlier campaigns did (1 to 2%, and one 4-note stab run at 21% while the load fell). Codex removed
  a per-sample cost and changed the harness to interleaved windows before the passing run, without changing the
  threshold. The report keeps every run. Four notes at unison 7 cost 14 to 16 µs per 128 frames more than at unison 2
  (12 to 14%). The quiet-machine run must confirm this.
