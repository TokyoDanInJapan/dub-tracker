# M15: sub drive bias

§29. A milestone spec. Built and merged. The CPU check it still needs is in
`../pending/open-items.md` (§25.3). Section numbers continue
from the original single `PLAN.md` (see the index in `../../PLAN.md`).

## 29. M15: sub drive bias (frozen 27 November, accepted 28 November 2026)

The M14 tuning passes (§20.26, §21.9, §23.4, §28.5) closed every gap but one that needs the
engine. Halflight's sub has its 4th and 6th harmonics at -20 and -24 dB against the
fundamental, and p1's at -26 and -36 (§23.4). The sub drive's fixed bias of 0.2 (§26.3) makes
them, and no setting of the current parameters lowers them without losing the series above the
8th. This slice makes the bias a parameter. Song version 14, `since: 14`.

The slice is small, so Codex reviews and builds it in one round. Codex records any change to
this spec, with its reason, in `engine/M15_REPORT.md`. Where the report and this section differ,
Claude reviews the change before the merge.

### 29.1 Spec

- **Parameter:** sub 20 `driveBias`, 0 to 0.4, default 0.2, lin, `since: 14`, legacy 0.2,
  `smoothMs: 20`, no instrument automation. Doc: "The sub drive's offset before the clip. Lower
  is more symmetric, with weaker even harmonics. 0.2 is the M13 sound."
- **Behaviour:** with `b = driveBias` and the M13 `g = 1 + 8 · drive`, the wet signal is
  `u = (tanh(g · (x + b)) − tanh(g · b)) / g_norm(d, b)`, after the full oscillator sum and
  before `lp`, as in §26.3. Everything else in §26.3 stays: the wet-only 5 Hz DC blocker, the
  dry/wet mix `w = min(2d, 1) · fade(f)`, the aliasing fade, the blocker state rules and the
  20 ms ramp.
- **Normalisation:** `g_norm(d, b)` keeps the wet fundamental's level as M13's `g_norm(d)` does,
  for every `b`. A precomputed table over `d` and `b`, interpolated, within 0.01 dB of the exact
  value. At `b = 0.2` the M13 values and arithmetic are kept.
- **Live changes:** a change of `driveBias` ramps over 20 ms with the drive's ramp, without
  resetting the blocker.
- **Bit-exact:** at `driveBias` 0.2 the arithmetic is the M13 path, bit for bit. Songs of
  version 1 to 13 decode with 0.2 whatever the reserved slot holds, NaN included.
- **Metadata:** `blobVersion` 14, `acceptedVersions` 1 to 14. ABI 5, status 6, record sizes,
  offsets and ID strides are unchanged.

### 29.2 Acceptance

- **Harmonics:** a held D#1 (38.9 Hz) at 48 kHz, sub with `drive` 0.4, `harmonic2` 1,
  `harmonics` 0.3, `lp` 900 and channel drive 0:
  - `driveBias` 0: the 4th is at or below -25 dB against the fundamental, and the 2nd between
    -18 and -21 dB.
  - The 10th to 16th stay within 2 dB of the same voice at `driveBias` 0.2.
  - The fundamental's level stays within 0.5 dB of the `driveBias` 0.2 voice.
  - Report the 2nd to 16th at `driveBias` 0, 0.1, 0.2, 0.3 and 0.4.
- **Compatibility:** every M13 and M14 golden, native and wasm, renders bit for bit as before.
  The five demos as committed at `f496c58` render bit for bit as before.
- **CPU:** the bias changes the table lookups on parameter refresh, not the per-sample work.
  In an interleaved A/B against M14 (`2518889b…`), the sub audio workloads and the full M14
  stress workloads must not be slower by more than 1% in median. The existing gates and the
  exceptions accepted in §27.5 stay as they are. A full quiet-machine run is not part of this
  slice.

### 29.3 Web side (Claude)

- The contract entry, `npm run gen`, the Japanese label and description, and the encoder's
  version 14.
- Halflight then drops its channel drive on the sub and uses `driveBias` (§23.4). That also
  removes the 0.004 DC offset that the channel drive leaves (§25.1), with no DC blocker that
  would change every song using channel drive.

### 29.4 Status (28 November 2026): accepted, CPU check pending

- **Built by Codex** in the worktree `~/.cache/dub-techno-sep/wt-m15` (branch `m15`), then merged
  into main. Its report is `engine/M15_REPORT.md`, with no change to this spec.
- **Checked by Claude:** `cargo test --release` passes 367 tests, clippy with warnings denied is
  clean, the wasm matches Codex's (SHA-256 `54e80ffe…`), and the M13, M14 and M15 golden
  scripts pass. The web suite passes after the Japanese label and description for `driveBias`.
  Halflight renders on M15 byte for byte as on M14 before it uses the new parameter.
- **Harmonics (§29.2):** with `driveBias` 0, the held D#1's 2nd is -19.4 dB and its 4th -26.4,
  and the 10th to 16th are within 1.2 dB of the 0.2 voice. Halflight uses it (§23.6).
- **CPU:** not verified. Codex's two five-pair A/B runs against M14 had 20 and 11 of 47 audio
  medians over the 1% limit, with a median ratio of 1.002 over all cases. They ran at loads of
  6 to 22, alongside four tuning agents. The default bias runs the M13 code. The user accepted
  M15 on 28 November 2026 and moved the A/B to the quiet-machine run (§25.3).
