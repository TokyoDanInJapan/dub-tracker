# M17: EQ width, a 6-note chord, rim tone decay and the chase gate

§32. A milestone spec. Built and merged. The CPU check it still needs is in
`../pending/open-items.md` (§25.3). Section numbers continue
from the original single `PLAN.md` (see the index in `../../PLAN.md`).

## 32. M17: EQ width, a 6-note chord, rim tone decay and the chase gate (frozen and accepted, 28 November 2026)

The M14 tuning passes left three gaps that the engine cannot close (§25.1, §25.4), and a
possible note-chase bug was seen twice (§25.3). The user asked for all four on 28 November 2026.
The slice is small, so Codex reviews and builds it in one round, as M15 was (§29). Codex records
any change to this spec, with its reason, in `engine/M17_REPORT.md`. Song version 16,
`since: 16`.

### 32.1 Spec

- **Channel EQ width (channel 25 `eqQ`):** 0.3 to 8, default 0.707, exp, `smoothMs: 30`,
  `since: 16`, legacy 0.707, automatable like `eqHz`. It sets the Q of the existing bell before
  the fader and pan. At 0.707 the arithmetic is the current path, bit for bit, and `eqDb` 0
  still bypasses exactly.
  - **Why:** Halflight's pad has one line at 933 Hz, 4 dB over p1 in bars 17-32. A Q 0.707 cut
    there moves the error to 317-635 Hz (§23.5).
  - **Acceptance:** on white noise at 48 kHz, `eqHz` 933, `eqDb` -9 and `eqQ` 4 give -9 ± 0.2 dB
    at 933 Hz and less than 1 dB of cut at 635 Hz and 1270 Hz. `eqQ` 0.707 renders every
    existing golden bit for bit.
- **Chord type 15 `min9Fifth`:** intervals 0, 3, 7, 10, 14 and 19 (a minor 9th with the fifth an
  octave up), `since: 16`. It is the last free value of the 4-bit chord field. Inversion,
  spread and drop apply as for every chord.
  - **Why:** Undertow's G voicing needs B3 D4 E4 F#4 G4 B4: E minor 9 with B4 on top, in its
    2nd inversion on E3 (§20.27).
  - **Acceptance:** a cell with chord 15 on E3 in inversion 2 plays B3 D4 E4 F#4 G4 B4, one voice
    a note.
- **Rim tone decay (rim 15 `toneDecay`):** 0 to 1 s, default 0, exp above 0 (Codex chooses the
  curve and lower bound), `since: 16`, legacy 0. At 0 the rim is today's: a fixed 1.5 ms burst
  excites the two tone resonators, and only `q` sets how long they ring. Above 0, the tones ring
  with that time constant, independent of `q`, under the common envelope.
  - **Why:** Salt Lantern's snare tone at 400-600 Hz falls 12 dB in 30 ms, bcn's in 110 ms. A
    higher `q` lengthens it but narrows it (§31, §25.4.6).
  - **Acceptance:** `tone2` 520, `q` 8 and `toneDecay` chosen for the test give a 520 Hz partial
    that falls 12 dB in 110 ± 15 ms from its peak. `toneDecay` 0 renders every existing golden
    bit for bit.
- **Note chase and gates (bug fix):** when playback starts mid-song with note chase (§20.13),
  a chased note must behave as it would in uninterrupted playback, including a `G` gate from
  its row.
  - **Seen:** in cut renders of Low Drift (from bar 65) and Salt Lantern (bars 25-32), chased
    notes rang through the cut, as if their gates were lost (§21.10, §31).
  - **Expected:** a chased note whose gate would have ended before the destination is not
    restored. A note whose gate ends after it is restored with the remaining gate. Any other
    pending timed event that the chase restores keeps its remaining time.
  - **Acceptance:** first find the cause and say whether it is in the engine, the cut tool
    (`tools/analysis/demo-stem.ts`) or the test. For an engine cause, the chased start of Low
    Drift at order entry 16 (bar 65) and of Salt Lantern at entry 6 (bar 25) match uninterrupted
    playback from the same position. Use the existing chase oracle's comparison, sample for
    sample where it applies, and say what tolerance applies otherwise.
- **Metadata:** `blobVersion` 16, `acceptedVersions` 1 to 16. ABI 6 and status 7 are unchanged.
  Versions 1 to 15 decode the new params as their legacy values whatever the reserved slots
  hold, NaN included.

### 32.2 Compatibility and CPU

- **Goldens first:** before any change, capture the six demos as committed at the M17 start,
  and keep every M13 to M16 golden. Versions 1 to 15, and the demos, render bit for
  bit as before, except where the chase fix changes a chased start. List every such change.
- **CPU:** the new paths cost nothing at their legacy values. In paired, alternating runs
  against M16 (`e6f118d9…`), the retained audio workloads must not be slower by more than 1% in
  median. Add workloads for `eqQ` not at 0.707 and for `toneDecay` above 0. The §27.5 and §30.4
  exceptions carry over. A full quiet-machine run is not part of this slice.

### 32.3 Web side (Claude)

- The contract entries, `npm run gen`, the Japanese labels and descriptions, the chord picker's
  name for type 15, and the encoder's version 16.
- Then the demos use the new parameters in their next tuning passes (§25.4).

### 32.4 Status (28 November 2026): accepted, CPU check pending

- **Built by Codex** in the worktree `~/.cache/dub-techno-sep/wt-m17` (branch `m17`), with the
  web side by Claude, and merged into main. Codex's report is `engine/M17_REPORT.md`.
- **Checked by Claude:** `cargo test --release` passes 401 tests, clippy with warnings denied is
  clean, the wasm matches Codex's (SHA-256 `915024cc…`), and the web and tools suites pass 168
  tests. All M13 to M16 goldens and the six demos render bit for bit as before.
- **Features:**
  - `eqQ`: at Q 5, `eqHz` 933 and `eqDb` -9 give -9.00 dB at 933 Hz, -0.62 at 635 Hz and -0.94
    at 1270 Hz. The spec's Q 4 could not meet the 1270 Hz limit with a constant-Q bell
    (-1.36 dB), so the acceptance uses Q 5.
  - `min9Fifth` on E3 in inversion 2 plays B3 D4 E4 F#4 G4 B4, one voice a note.
  - `toneDecay` 0.0796 s gives a 520 Hz partial that falls 12 dB in 110.8 to 111.8 ms at 22.05
    to 192 kHz and `q` 1 to 40. The contract keeps it linear, 0 to 1 s, with 0 the legacy rim.
- **Note chase:** the engine was right. `demo-stem.ts --chase` copied held notes to the cut
  without their gates, and revived notes whose gates had ended. It now renders from the song's
  start and keeps the audio from the cut: a Low Drift cut from bar 65 matches the full render
  within 1.4e-6. The engine's chased starts at both reported places match its fresh-voice
  reference sample for sample.
- **Web:** recorded moves and throws land on the row where the engine applied them (a worklet
  `mark` returns the engine's status), an enum control in the Perform panel has its own ↺
  release and releases when the song's value is chosen, and the top bar stays on one row from
  1440 px wide.
- **CPU:** not verified. The A/B against M16 ran at loads of 7 to 18: 34 of 191 retained medians
  over 1%, with a median of 0.997 and ratios from 0.94 to 1.05. The rim at its legacy value
  measured 1.6% slower. The user accepted M17 on 28 November 2026 and moved the A/B to the
  quiet-machine run (§25.3).
