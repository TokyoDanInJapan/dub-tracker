# M10: sound shaping

§21.1 to §21.3. This is a record of implemented work. Section numbers are those of the original
single `PLAN.md`, so references such as §21.2 in code comments still apply. Gap lists here are as
measured on the date given. The current open items are in `../pending/open-items.md`.

## 21. M10: sound shaping (draft, 15 November 2026)

- **Why:** measured against ld1 (§20.20), Low Drift has the right beats but not the right
  sounds, and the gaps are in the engine:
  - **The wobble is pitch movement.** Every ld1 bass note holds F#2 for about 90 ms, then slides
    down 5 semitones to C#2 in about 30 ms. Its harmonics make the bending shapes between 150 and
    420 Hz. The sub and stab have no pitch envelope, the effect column has no slide, and the sub
    glides only between overlapping notes.
  - **The snare has a noise body.** ld1's falls 12 dB over about 40 ms. The rim fires a fixed
    1.5 ms burst into two band-passes, so its noise is gone within 10 ms.
  - **The stab pulses in 16ths** (level swings of about 13 dB every 150 ms). The channel LFO
    runs in Hz, not note lengths, and moves only cutoff, sends or pan.
  - **Out of scope:** the kick's bounce (it falls from 82 to 54 Hz in 40 ms, then rises to about
    62 Hz). The kick keeps its single sweep.
- **Versions:** blob version 9 (accepted versions 1 to 9). Every new parameter has `since: 9`
  and a legacy value that reproduces today's sound, so older songs render bit for bit as before.
  The ABI and status are unchanged.

### 21.1 Slice 1 draft: pitch envelopes, slides, snare body and synced LFOs

- **Pitch envelope** (sub and stab, new instrument parameters):
  - `pitchStart` and `pitchEnd`: −24 to +24 semitones, default 0.
  - `pitchHold`: 0 to 2 s, default 0.
  - `pitchTime`: 0.001 to 2 s, exponential, default 0.05.
  - Each voice's pitch offset is `pitchStart` from note-on until `pitchHold`. After that it
    approaches `pitchEnd` exponentially, with time constant `pitchTime`. It restarts on every
    retrigger, and all voices of a chord share it.
  - It adds to the note, the `tune` parameter, glide, drift and the pitch LFO.
  - Start and end both 0 means no pitch movement, which is the legacy value.
  - ld1's bass is start 0, end −5, hold 0.09 s and time 0.012 s.
- **Slide command `Nxx`** (the effect column):
  - On a cell with a note, voices still sounding on the channel glide to the new note over `xx`
    ticks (00 counts as 1), linear in semitones, without retriggering. Their envelopes, pitch
    envelope and filter carry on.
  - With nothing sounding (no voice, or only releasing voices), the note plays normally.
  - **Sub:** its one voice glides.
  - **Stab:** voices glide to the chord notes at the same sorted index. Extra old voices
    release, and extra new notes start fresh.
  - **Other types:** they ignore `N` and play the note normally.
  - The cell's volume, if set, sets the gliding voices' level, smoothed like the channel fader.
- **Snare body** (rim, new instrument parameters):
  - `body`: 0 to 1, default 0, which is today's sound.
  - `bodyDecay`: 0.005 to 1 s, exponential, default 0.12.
  - `bodyHp`: 200 to 8000 Hz, exponential, default 1500.
  - White noise, high-passed at `bodyHp`, decays with time constant `bodyDecay` from note-on. It
    is added after the two resonators, so their calibration stays. The voice envelope still
    shapes the whole sound.
  - Calibration: `body` 1 alone peaks near the rim's −10 dB target at unity gain.
- **LFO sync and targets** (channel parameters):
  - **`lfoSync`:** an enum, default 0 (off, the rate in Hz as today). The other values are
    1/16, 1/8, 3/16, 1/4, 1/2, 1 bar, 2 bars and 4 bars.
  - **Synced phase:** when synced, the phase is the song position in beats (row, tick and
    fraction, after swing) divided by the division, modulo 1. It is the same whether a position
    is played through, chased or prerolled, and it holds while stopped.
  - **Synced smooth random:** each cycle's random targets come from a hash of the seed, the
    channel and the cycle index, not from the shared random streams. Synced LFOs therefore never
    shift other random values.
  - **New target 4, volume:** the channel's gain is multiplied by `1 − depth · (1 − wave) / 2`.
    At depth 1 it swings from silence to full. It applies before the sends and ducking, so
    echoes carry the pulse.
  - **New target 5, pitch:** voices on the channel shift by `wave · depth · 12` semitones. This
    applies to kick, sub, stab and sampler voices. Other types ignore it.
  - Existing targets and unsynced LFOs are unchanged.
- **Web (Claude):**
  - **Controls:** the new instrument parameters in the instrument editor, an LFO sync control
    and the two new targets in the mixer, and `N` in the effect column and the Keys tab.
  - **Songs and presets:** migration to song version 9, and presets that carry the new
    parameters.
  - **Previews:** audition notes play the pitch envelope.
- **Tests:**
  - **Engine:**
    - **Pitch envelope:** its pitch contour, measured offline, follows the formula within 5
      cents.
    - **Slide:** `N` timing and stab voice mapping, and `N` with nothing sounding.
    - **Snare body:** its decay times.
    - **Volume LFO:** a synced volume LFO's envelope.
    - **Pitch LFO:** a pitch LFO's depth.
    - **Synced phase and random values:** a synced LFO's output is the same whether a position
      is played through, chased or prerolled. Synced random values do not move other random
      values.
    - **Legacy:** blob versions 1 to 8 render bit for bit as before, including the three demos.
  - **Web:** song migration, the new controls, the `N` command entry, and a smoke step.
- **Acceptance** (Low Drift reworked with these):
  - **Bass:** its median pitch contour holds for 90 ± 20 ms, then falls 5 ± 0.5 semitones by
    130 ± 20 ms.
  - **Snare:** the presence band falls 12 dB at 40 ± 15 ms.
  - **Stab:** the mids show a 1/16 level pulse of at least 8 dB.
  - **Balance:** the third-octave balance stays within 5 dB of §20.20.

### 21.2 Slice 1 frozen: sound shaping (15 November 2026)

Frozen from Codex's review of §21.1. The slice is §21.1 with the changes below, which take
precedence over it.

- **Contract allocation:**

  | Record | Indices | Parameters |
  | --- | --- | --- |
  | sub | 11–14 | `pitchStart`, `pitchEnd`, `pitchHold`, `pitchTime` |
  | stab | 22–25 | the same |
  | rim | 12–14 | `body`, `bodyDecay`, `bodyHp` |
  | channel | 20 | `lfoSync` |

  - **Curves:** pitch endpoints are `bipolar`, hold and body `lin`, and pitch time, body decay
    and body HP `exp`. Ranges and defaults are as drafted.
  - **Flags:** every new parameter has `since: 9`, legacy equal to its default and `smoothMs: 0`.
  - **`lfoSync`:** an enum 0 to 8, default and legacy 0. The beat lengths are off, 0.25, 0.5,
    0.75, 1, 2, 4, 8 and 16, with step automation.
  - **`lfoTargets`:** volume and pitch are appended. Channel parameter 11's maximum becomes 5,
    and its existing `since` is unchanged.
  - **`N`:** added to the commands with `kind: "perHit"` and no parameter target.
  - Record sizes, the ABI and the status stay unchanged.
- **Old LFO-target automation:** for versions up to 8, each nonempty `lfoTarget` point is
  decoded against the old range, then re-encoded against 0 to 5. In the blob,
  `k = floor(3q/65534 + 0.5)` and `q9 = round(k · 65534/5)`. This applies to pattern lanes,
  version 8 song lanes and the web migration. Song-lane decoding also gains the `spec.since`
  version check that it lacks today.
- **Pitch envelope, exact form:**
  - At sample age `n`, `t = n/sr`. The offset is `start` while `t ≤ hold`, and otherwise
    `end + (start − end) · exp(−(t − hold)/time)`.
  - The four parameters latch at trigger, and `E` does not scale them.
  - Ordinary sub legato and `N` do not restart the envelope. Fresh notes and ratchets do.
  - It applies after the base glide and before oscillator frequency limiting. The final
    oscillator increment is capped at 0.45. When the new modulation is bypassed, the original
    arithmetic is kept exactly.
- **`N`, complete:**
  - **Eligible voices:** active, held, on the same channel, the same instrument slot and the same
    preview domain. Without eligible voices, the note triggers normally.
  - **Stab mapping:** voices are sorted by their current unmodulated pitch, with allocation order
    breaking ties.
  - **Slide:** from the current base pitch to the destination over `max(xx, 1)` ticks of the
    launching row, frozen after swing. It reaches the endpoint exactly. `N` overrides the sub's
    glide, and another `N` retargets from the current pitch.
  - **State:** mapped voices keep their oscillator, filter, envelope state and pan. Extra notes
    start fresh.
- **Command interactions:**
  - Probability, conditions, microtiming and `D` apply normally.
  - Each `X` event applies `N`. A duplicate `N` uses the second column.
  - Empty cells ignore `N`, and note-off releases normally.
  - Reused voices adopt the new hit group and throw, and keep their envelope scale. Old gates no
    longer address them; the new `G` does.
  - An empty volume keeps the level. An explicit volume targets `(v/64)²` through a 20 ms
    one-pole.
- **Synced position:**
  - `beats = (order · 64 + row + fraction)/4`, where `fraction` is the samples elapsed since the
    scheduled row boundary divided by that swung row's length.
  - The phase is `fract(beats/division)` and the cycle is `floor(beats/division)`.
  - Song and pattern wraps return to their addressed position. A stopped transport keeps its
    last position, which starts at zero.
  - Preroll uses its private clock and translated row boundaries, never host time.
  - The chase guarantee covers only the raw synced waveform and its hash targets. Chase does not
    rebuild voices or smoothing history.
- **Random streams:**
  - The existing free-running LFO state, its initial draws and its wrap draws keep advancing as
    a shadow while a channel is synced. Synced values make no extra draws from the shared streams.
  - The rim body reuses the rim's existing per-sample noise draw.
  - Synced smooth random uses `probability_hash(seed ^ 0x9e3779b9, cycle_lo, cycle_hi,
    channel, 0)`, mapped by the existing high-24-bit bipolar conversion. It smoothsteps between
    cycles `k` and `k + 1`.
- **Routing:**
  - Volume modulation multiplies the dry signal, the ordinary sends and the throws, before their
    duck gains. It does not change the duck detector. The formula uses the smoothed depth
    directly, with no further fader smoothing.
  - Pitch modulation multiplies the sampler's latched playback increment by `2^(offset/12)` in
    every playback mode, including sync and slices, so durations change. This needs changes to
    `sample.rs`, whose one-shot position and termination assume a constant rate.
  - Release and steal tails follow pitch modulation.
- **Snare body:**
  - A 12 dB/oct Butterworth high-pass at a fixed frequency, independent of note and tune,
    capped at 0.45 · sr. Its amplitude is `exp(−t/bodyDecay)`, before the common envelope.
  - **Calibration:** the isolated body branch, with the other rim parameters at their defaults,
    MIDI 60, volume 64, unity gain, seed 1 and 48 kHz, peaks at −10 ± 1 dBFS.
  - The common envelope compounds the decay. For about 40 ms to −12 dB, use the rim's `decay`
    near 0.20 with sustain 0.
- **Ownership and acceptance:**
  - **Claude** reworks Low Drift and its presets.
  - **Measurements** use isolated stems rendered with the other channels muted.
  - **Balance reference:** the third-octave comparison of bars 17 to 92 in §20.20, after the
    setting fixes. The bands must stay within 5 dB, with 79 Hz, 126 Hz and 1.27 kHz excepted.
- **Engine tests and cost (Codex):**
  - **Goldens:** capture version 8 and demo goldens before changing anything, including songs
    with `lfoTarget` lanes.
  - **Equivalence and determinism:** test that a neutral version 9 song renders the same, and
    test both random streams. Cover swing, wraps, chase, preroll and block partitions.
  - **Benchmark:** enabled modulation with 32 voices plus steal tails, and preroll. Keep the
    existing CPU gates, including under 75% of a quantum for a warmed preroll.
  - **Efficiency:** cache filter coefficients and hash endpoints. Compute pitch-LFO ratios once
    per channel per sample.

### 21.3 Status: slice 1 done, sound shaping (15 November 2026)

- **Engine (Codex):** §21.2 as frozen:
  - **Features:** the pitch envelope on sub and stab, the `N` slide with stab voice mapping,
    the rim's snare body (isolated calibration −9.99 dBFS), and synced LFOs with the frozen hash.
  - **LFO targets:** volume, applied to the dry signal, the sends and the throws; and pitch, on
    kick, sub, stab and sampler, including a sampler rate that varies in every playback mode.
  - **Versions:** blob version 9, with the version 8 `lfoTarget` re-encoding.
  - **Old songs:** versions 1 to 8 and all three demos render bit for bit as before (four full
    PCM goldens, over 64 million frames).
  - **Tests:** 280 native tests, 26 integration tests and 24 preroll PCM/status comparisons pass,
    with Clippy and the release wasm build.
- **Timing:** two host problems complicated the timing work. The host stopped Codex's first two
  runs for low memory, while other applications held most of its 60 GiB.
  - **Spike:** a repeatable 3.2 ms spike in the 48 kHz one-bar M10 preroll came from the
    benchmark harness, not the engine. Node's global `performance` getter tiered up partway
    through, and the clock from `node:perf_hooks` removed it.
  - **Final figures, load about 6:** M10 means of 797 and 812 µs (gate 900). M10 preroll peaks of
    1.69 and 1.79 ms at 48 kHz (gate 2 ms) and 0.65 and 0.66 ms at 96 kHz (gate 1 ms).
  - **Song-lane gate:** the existing gate (900 µs) fails under load by the same margin on the code
    before and after M10 (1325 and 1320 µs at load 22 to 24, then 912 µs at load 5). It passed at
    842 µs on a quiet machine in slice 5, so a quiet rerun is still owed.
- **Web (Claude):**
  - **Contract:** the parameters, the `lfoSyncs` table (exported as `LFO_SYNCS` and
    `LFO_SYNC_BEATS`), acceptance of version 9, and `N`.
  - **Migration:** song migration re-encodes `lfoTarget` points in pattern and song lanes.
  - **Mixer:** a mixer LFO section with sync, where the rate hides while synced.
  - **Commands:** `N` in the effect column and the Keys tab.
  - **Grid:** a hand cursor over the horizontal scrollbar's thumb, a pointer over its track, and
    a grabbing hand while dragging (the user's request).
- **Low Drift reworked** (measured on isolated stems, bars 41 to 72):
  - **Bass:** it holds F#2 for 80 to 100 ms, then falls 5 semitones to C#2 by 120 to 140 ms
    (pitchEnd −5, hold 0.09 s, time 0.012 s).
  - **Snare:** its 1.5 to 5 kHz band falls 12 dB at 30 ms (body 1, bodyDecay 0.14 s, high-pass at
    1 kHz, channel low-pass at 5 kHz).
  - **Stab:** the delay's 1/16 tap gives a 10 dB pulse after each stab, so no volume LFO was
    needed.
  - **Balance:** third-octave bands are within 5 dB of ld1 except the agreed 79 Hz, 126 Hz and
    1.27 kHz. The centroid is 153 Hz, as in ld1.
- **Tests:** 124 TypeScript tests, and a smoke run covering `N`, the sync control and the
  scrollbar cursor.
- **Tests:** after the review fixes below, 125 TypeScript tests pass.
- **Cross-review:**
  - Claude found no engine defects. It checked the pitch-envelope formula and latching, `N`
    eligibility and mapping, the synced position and hash, and the volume and pitch routing.
  - Codex checked the web migration against the engine's decode for all 65,535 nonempty points
    and found two web defects, both fixed with a test:
    - Version 8 song lanes kept `lfoSync` automation that the engine rejects. Song lanes are now
      filtered by `since`, as pattern lanes are.
    - A malformed `songLanes` value threw before sanitising. It now reads as none.
- **Known gap:** synced LFOs have no phase offset. A 1/16 volume pulse dips on the grid lines
  rather than after them. Low Drift did not need it.
