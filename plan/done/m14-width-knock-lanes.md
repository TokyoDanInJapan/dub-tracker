# M14: channel width, kick knock and 64 lanes

§27. A milestone spec. Built and merged. The CPU check it still needs is in
`../pending/open-items.md` (§25.3). Section numbers
continue from the original single `PLAN.md` (see the index in `../../PLAN.md`).

## 27. M14: channel width, kick knock and 64 lanes (frozen 26 November, accepted 27 November 2026)

The tuning passes of 25 November 2026 (§20.25, §21.8, §23.2) closed most of the gaps in §25.4.
They pointed to three engine items (§25.1): stereo width for mono voices, a brighter kick knock
and more automation lanes. This slice adds all three. Claude drafts, Codex reviews, then the spec
is frozen. Codex builds the engine and Claude the web side, as in M10 to M13. Song version 13,
`since: 13`. M13 (§26) is built but its CPU gates are still pending, so this slice builds on it.

### 27.1 Slice 1 draft

- **Channel width (channel 22 `width`, 23 `widthHz`, 24 `widthMs`):**
  - **Why:** every voice is a mono source with a pan position, apart from the atmos spread.
    ld1's stab top has 2 dB more side than mid on every hit, so Low Drift's peak 2 is 1.4 to
    1.8 dB narrow (§21.8). Halflight's top is 1.4 dB narrow and Undertow's 2.9 dB, and neither
    has a free lane or channel for a pan workaround (§25.4).
  - **Rejected:** a unison voice (two detuned copies panned apart) for the stab only. It
    doubles the stab's oscillator cost, helps one voice type, and two decorrelated copies give
    side about equal to mid, not above it.
  - **Form:** a mono-compatible mid/side widener on the channel strip.
    - `width`: 0 to 2, default 0, lin, linear automation, `smoothMs` 20.
    - `widthHz`: 100 to 8000 Hz, default 1000, exp, linear automation, `smoothMs` 20.
    - `widthMs`: 1 to 30 ms, default 12, lin, no automation, `smoothMs` 0.
  - **Behaviour:** after the channel EQ and the volume gain, before the pan and the sends:
    - `M = (L + R) / 2` and `S = (L − R) / 2`.
    - `S' = S + width · HP(M delayed by widthMs)`, where HP is a 12 dB/oct high-pass at
      `widthHz`.
    - `L = M + S'` and `R = M − S'`, then the pan and the sends as now.
    - The mono sum `L + R` is unchanged, so the widener never colours a mono fold-down.
    - Above `widthHz`, side over mid is about `width` (0 dB at 1, +6 dB at 2).
    - At `width` 0 the original arithmetic is kept, bit for bit, and the delay line is cleared
      once the ramp has settled at 0.
  - **Idle skip:** a strip with a non-empty delay line or a moving ramp is not idle.
  - **Memory:** one delay line per channel, 30 ms at 192 kHz (5760 samples), so about 23 KB a
    channel.
- **Kick knock (kick 18 `knock`, 19 `knockHz`, 20 `knockDecay`):**
  - **Why:** at kick-only steps, ld1's 600 to 1500 Hz sits 27 dB under its 30 to 90 Hz and
    Low Drift's 35 dB under, in every section. The kick's `click` is a 2 ms noise burst and its
    `drive` adds odd harmonics of the sine. Channel drive 0.15 closes the gap but drops the
    90 to 150 Hz share from 16.5 to 12.6% (ld1 16.3%), because it compresses the body
    (§21.8). The channel EQ is already used at 62 Hz.
  - **Form:**
    - `knock`: 0 to 1, default 0, lin, `smoothMs` 0.
    - `knockHz`: 200 to 4000 Hz, default 1000, exp, `smoothMs` 0.
    - `knockDecay`: 0.002 to 0.1 s, default 0.015, exp, `smoothMs` 0.
  - **Behaviour:** a damped sine at `knockHz`, from phase 0 at the trigger, with amplitude
    `knock · 0.9 · exp(−t / (knockDecay · s))`, where `s` is the hit's `E` scale as for the
    tail. It is added after the kick's `tone` low-pass, so `tone` does not darken it, and
    before the amplitude envelope, so gates and releases stop it. It does not follow the pitch
    envelope, the bounce or `N`. It stops computing once its amplitude is below 1e-5. At
    `knock` 0 the original arithmetic is kept, bit for bit.
  - **Target:** on Low Drift's kick, `knock` near 0.3 with `knockHz` 1000 should lift the
    600 to 1500 Hz energy at kick-only steps by about 8 dB, and move the 90 to 150 Hz share by
    less than 0.5 points.
- **64 lanes (`maxAutomationLanes` 8 to 64, `maxSongLanes` 8 to 64):**
  - **Why:** the tuning passes hit the lane limits in all three demos. Halflight uses all
    8 song lanes. Undertow's hats patterns and several Low Drift patterns use all 8 pattern
    lanes, which blocked a pan lane on the hats (§25.1). §22.2 deferred 16 song lanes because
    the masks, the upload buffer and the CPU gate all need changes. The user asked for up to
    64.
  - **Blob version 13, pattern lanes:** the dense layout (8 records a pattern) would grow to
    64 × 64 × 132 bytes (541 KB) for a full song. Version 13 stores them sparsely:
    - `numPatterns` × u16 `laneCount` (0 to 64), padded with zeros to a multiple of 4 bytes.
    - Then the active lane records, pattern-major, each 132 bytes as now. Unused records are
      not stored.
    - Versions 2 to 12 keep the dense layout of 8 records a pattern.
  - **Blob version 13, song lanes:** the suffix and record layout are unchanged. `count` may
    be up to 64. A new limit, `maxSongLanePointsTotal` 32768, caps the points across all
    song lanes (128 KB). Each lane keeps the 4096-point cap.
  - **Upload buffer:** a full version 12 song is already about 991 KB of the 1 MB
    `uploadCapacity`. A full version 13 song is about 1.46 MB, so `uploadCapacity` becomes
    2 MB (2097152 bytes).
  - **Engine state:** the lane masks and per-lane arrays grow from 16 to 128 entries (for
    example `u16` to `u128`, or two `u64` words). Song-lane points move to one pool of
    `maxSongLanePointsTotal` with an offset per lane, so the song does not hold
    64 × 4096 points.
  - **Rules kept:** two active lanes in one pattern must not share a target, song-lane targets
    stay unique, an armed pattern lane still masks a song lane on the same target, and live
    arming works for every lane.
  - **CPU:** the per-block cost should scale with the active lanes, not with the limit.
- **Compatibility:** versions 1 to 13 are accepted. Songs of version 12 and older, and the
  demos, render bit for bit as before.

### 27.2 Questions for Codex's review

- Where the widener sits relative to the oversampled drive, the duck and the throws, and
  whether the sends should take the widened signal (this draft says yes).
- Whether the widener's delay should be an all-pass or a plain delay, and whether a time of 1
  to 30 ms is the right range. The mono-compatibility claim depends on the side being added
  and subtracted exactly.
- The knock: whether a damped sine is enough, or whether it needs a short pitch drop of its
  own to sound like a knock and not a ping. Whether it should sit before the kick's drive.
- The sparse lane layout, the upload size and the preparation cost of a song with 64 pattern
  lanes in every pattern and 64 song lanes. The 900 µs preparation peak and the 100 ms
  8191-row preparation must still pass.
- The CPU cost of 64 song lanes and 64 pattern lanes all moving at once, against the 950 µs
  audio-mean gate. Whether a cap on lanes moving at once is needed.
- The status and the worklet: whether any status field, upload message or ABI value depends
  on the lane count.
- Compatibility, and the goldens to freeze before the change.

### 27.3 Web side (Claude)

- `npm run gen` after the contract edit, and Japanese labels for the six new parameters.
- The encoder writes the sparse lanes for version 13, and the decoder of saved songs keeps
  reading the older layouts.
- The automation panel shows up to 64 lanes in a scrolling list, with the lane count in its
  heading as now.
- Tuning passes on the three demos after the build: the widener on Low Drift's peak-2 stab,
  Halflight's A#4 tone and Undertow's hats, the knock on Low Drift's kick, and the free lanes
  where the passes ran out.

### 27.4 Review and frozen spec

Codex's review is in `engine/M14_SPEC_REVIEW.md`. Claude accepted every change in it. Where
27.1 and this section differ, this section holds. The review gives the exact formulas, and the
build follows them.

- **Channel width:**
  - **Placement:** after the EQ and the volume LFO, and after the pan gains. The injection is
    `a = width · HP(delay(m))`, with `m = (xL · pL + xR · pR) / 2` (the post-pan mid). It is
    added to the left and subtracted from the right of both the dry pair and the send pair,
    each scaled by its own gain (`gDry` with the dry duck, `gSend` without it). Throws stay on
    their own route and do not get width. The existing side of a stereo source is kept.
  - **The mono promise** is limited to this: the dry and ordinary send mono sums are kept
    before the effects and other non-linear stages, to rounding accuracy. Width can put sound
    in both outputs at hard pan.
  - **Filter and delay:** a two-pole TPT Butterworth high-pass (as `BodyHighPass`) at
    `min(widthHz, 0.45 · sr)`, with coefficients refreshed on the 16-sample grid. An integer
    feed-forward delay of `round(widthMs · sr / 1000)` frames, 1 to 30 ms. A `widthMs` edit
    crossfades between two read taps over 20 ms.
  - **Smoothing:** `width` and `widthHz` use the existing one-pole 20 ms `Param` smoothing.
  - **Bypass:** at a settled `width` of 0 the strip is bit for bit the old one. The delay and
    filter histories are invalidated once, in O(1). Idle skip, panic, replacement, preroll and
    non-finite recovery all cover the new state. No dry-path latency is added.
  - **Memory:** 5760 samples a channel at 192 kHz (360 KiB for 16 channels), allocated for the
    actual rate.
- **Kick knock:**
  - After the kick's drive and `tone` low-pass, before the M13 weighted envelope. A sine at
    `min(knockHz, 0.45 · sr)`, phase 0 on the first sample, amplitude `0.9 · knock · q`, with
    `q` multiplied each sample by `exp(−1 / (knockDecay · s · sr))`, where `s` is the hit's `E`
    scale (at least 0.0625). `knockDecay` is a time constant.
  - It ignores the note, the tune, the pitch envelope, the bounce and the channel pitch LFO. It
    does not extend the voice's life. Steals carry it into the 2 ms fade. Live edits keep its
    phase and decay state. Below an amplitude bound of 1e-5 the sine is skipped. At `knock` 0
    the old path runs bit for bit, with the same random-number draws.
  - **Acceptance:** on the default kick, with the review's measurement (48 kHz, a 50 ms
    rectangular window, 600 to 1500 Hz), `knock` 0.305 lifts the band by 8.0 ± 0.2 dB. The
    absolute 90 to 150 Hz energy moves by less than 0.1 dB. The share of 90 to 150 Hz is a
    demo goal, not an engine test: added treble lowers it even with the bass unchanged.
- **64 lanes:**
  - **Version 13 layout:** after the cells, `numPatterns` u16 lane counts (0 to 64), zero
    padding to 4 bytes, then the active 132-byte records, pattern-major. Versions 2 to 12 keep
    exactly 8 records a pattern, and versions 8 to 12 keep at most 8 song lanes. A counted
    record must have a real target. All the existing validation stays, with checked sums.
  - **Song lanes:** up to 64, each up to 4096 points, at most 32768 points in all
    (`maxSongLanePointsTotal`). The engine keeps one pool of 32768 points a bank, with an
    offset per lane.
  - **Sizes:** a full version 13 song is 1,465,540 bytes. `uploadCapacity` becomes 2,097,152.
    The decoded pattern lanes stay dense: 1,081,344 bytes for both banks. All storage is
    allocated at start-up, and none during rendering.
  - **Masks:** the target, same-value and playing masks cover 128 slots (song lanes in bits 0
    to 63, pattern lanes in 64 to 127).
  - **Row cost:** the quadratic scans (`begin_scope`, `update_playing_mask`, the all-pairs
    grouping in `begin_row_lanes`, and the per-slot searches in `Row::new`) are replaced by
    work on the active lanes, with exact arithmetic kept.
  - **No lane cap.** The contract is 64 + 64, with no quiet runtime fallback. If the gates
    fail after optimisation, the slice is not accepted until Claude and the user agree a
    change of scope.
- **Unchanged:** ABI 5, status 6 and its 48 words, the exports and the parameter ID strides.
  The note chase's eligibility stays `(1 − tailLevel) · sustain > 0`, so knock alone does not
  make a kick eligible.
- **Song upload:** it copies and decodes synchronously in the worklet's message handler. A
  service-time check covers one maximum-size edit plus rendering, against the 128-frame
  deadlines (2.667 ms at 48 kHz, 1.333 ms at 96 kHz). If it fails, the load path is
  redesigned.
- **Gates:** the review's workload table (§8 there) for audio scaling, row boundaries, width,
  knock, combined audio, preparation, preroll and load or edit. Existing gates stay: 950 µs
  audio mean, 900 µs preparation peak, 100 ms for an 8191-row preparation, and preroll under
  2 ms and 1 ms at 48 and 96 kHz.
- **Goldens first:** keep every existing fixture. Before any change, capture the new M13
  goldens the review lists (kick tail, sub drive, mixed chase and preroll, lanes and routing,
  and the demos as committed in `0abd3e5`). Versions 1 to 12, and their neutral version 13
  equivalents, must render bit for bit the same.
- **Web (Claude):** the sparse encoder, sized and written by one rule, which rejects too many
  lanes rather than dropping them. The aggregate point limit in song validation, lane editing,
  order repeats and imports, refused whole with a message. `tools/legacy.ts` and the fixture
  builders keep an explicit 8 records a pattern.

### 27.5 Status (27 November 2026): accepted with exceptions, quiet-machine run pending

- **Built by Codex** in four rounds in the worktree `~/.cache/dub-techno-sep/wt-m14` (branch
  `m14`), then merged into main. Its report is `engine/M14_REPORT.md`, with one section a round,
  and the raw figures are in `engine/M14_BENCHMARKS.txt`. The raw goldens (about 1.2 GB) are
  in `~/.cache/dub-techno-sep/m14-goldens/`. The repository keeps their hashes in
  `engine/tests/fixtures/m14/`.
- **Checked by Claude** after round 4, in the worktree and again on merged main:
  - `cargo test --release` passes 360 tests, and clippy with warnings denied is clean.
  - The wasm Claude built matches Codex's (SHA-256 `2518889b…`).
  - The web and tools suites pass 143 tests on merged main. `npm run gen` leaves the generated
    contracts unchanged.
- **Web side (§27.3), done:** the sparse encoder, the 32,768-point total in song validation,
  lane editing, order edits and imports, `tools/legacy.ts` with 8 dense records, the
  integration `badLane` test for version 13, and Japanese labels for the six new parameters.
- **CPU, passing** (1-minute load 1.6 to 2.3 on 16 CPUs):
  - Every ordinary audio workload passes 950 µs, with 128 moving lanes at 755 µs. Every shared
    M13/M14 audio workload is faster on M14 (median ratio 0.94 to 0.98).
  - The round 3 kick slowdown is gone. Width's tap conversion ran even at width 0, and it is
    now cached, with the same output.
  - Full-feature one-frame stress with 128 lanes and width 2: kick 939 µs, mixed 880 µs and
    membrane 695 µs.
  - Width edits, row boundaries, the edit-service deadlines, 48 kHz preroll and the 33.5
    million prepared-power comparisons.
- **Accepted exceptions.** The user accepted M14 on 27 November 2026 with these recorded:

  | Gate | Measured | Limit |
  | --- | ---: | ---: |
  | Full-feature stab, one-frame steals, 128 lanes, width 2 (mean) | 989 µs | 950 µs |
  | Full M14 preroll, 96 kHz, 16 rows (peak) | 7,836 µs | 1,000 µs |
  | Full M14 preroll, 96 kHz, 32 rows (peak) | 1,291 µs | 1,000 µs |
  | M9 dense prefix, cold first request (peak) | 10,051 µs | 900 µs |
  | Note-chase preparation peaks, 1 repeat in 3 per layout (worst) | 1,264 µs | 900 µs |

  - Traced multi-millisecond preroll spikes overlap V8 garbage collection of 3.4 to 4.1 ms.
    Smaller 96 kHz misses follow a concurrent JIT compilation. The engine allocates nothing
    while rendering.
  - Some shared preroll peaks fail on M13 and on M14 alike. Three M14-only misses in shared
    preroll are not explained (report, round 4, "Shared-workload comparison").
- **Still to do:**
  - Rerun the M13 and M14 gates on a quiet machine. This also closes §26.4.
  - Tuning passes that use width, knock and more lanes on Low Drift, Halflight, Undertow and
    Pale Harbour (§28).
