# M9: performance and arrangement

§20, except the demo sections. This is a record of implemented work. Section numbers are those of
the original single `PLAN.md`, so references such as §21.2 in code comments still apply. Gap lists
here are as measured on the date given. The current open items are in `../pending/open-items.md`.

## 20. M9: performance and arrangement (draft, 15 November 2026)

Codex scoped M9 from §17.4 items 2 to 6 and ranked them by value per unit of effort for
generative and hand-played dub techno. The slices, in order:

1. Dub macros: morph several sends, filters and returns at once, from the screen or MIDI.
   Web only.
2. A chord and preset browser, with voiced previews and saved patches. Web only.
3. Song-level automation across order entries. Engine, web and contract (blob version 7).
4. Parameter and instrument chase, so playback from any row starts with the right state.
5. Audio preroll, so a section starts with its preceding tails.
6. The reference A/B panel. Web only.

Song-level automation comes before chase, because chase must know how song lanes behave.

### 20.1 Slice 1 frozen: dub macros (15 November 2026)

- **Model:** a song holds 8 macro slots in a new optional JSON field, `macros`: an array of 8
  entries, each a macro or `null`. Slots are fixed. Deleting a macro empties its slot and never
  moves the others, so MIDI bindings to a slot stay meaningful.
  - A macro is `{ name, targets }`, with 1 to 8 targets.
  - A target is `{ id, a, b }`: an automatable global or channel param id (the lane rule), and
    its values at the two ends, A and B, in the param's own units.
  - A param appears at most once in a macro. Two macros may share a param.
- **Compatibility:** the engine blob, ABI and status are unchanged, so the song version stays 6.
  The current build's `parseSong` keeps unknown top-level fields, so an older build carries
  `macros` through a save unchanged without using it.
- **Sanitising** (`parseSong`, in this order):
  - A missing or non-array field becomes 8 empty slots. Entries past 8 are dropped, and a short
    array is padded with `null`. A non-object entry becomes `null`.
  - A name is a trimmed string of at most 24 characters, or `macro N` (N is the slot number).
  - A target needs an integer id that is automatable, and finite a and b. Otherwise it is
    dropped. The first valid target for a param wins, and later duplicates are dropped.
  - a and b are clamped into range, and enum and toggle values are rounded.
  - Only then is the target list cut to 8. A macro with no targets left becomes `null`.
- **Morph:** a macro's position m is clamped to 0..1, and a non-finite m is ignored. At m = 0 and
  m = 1 a target takes a and b exactly. For a step-only target (`isStepOnly`), the value is a
  below m = 0.5 and b from 0.5 on, in either direction. Any other target takes
  `fromNorm(spec, (1 − m)·toNorm(spec, a) + m·toNorm(spec, b))`, so exp params (cutoff, delay
  tone) morph evenly in pitch. Positions are runtime state, not saved. Every slot starts at 0
  on load, and loading sends nothing.
- **Override owners:** one tracker in the web, `LiveOverrides`, holds every live override:
  `{ value, owner, token, timer }` per param.
  - Owners are `param:<id>:<source>` (a direct control), `macro:<slot>:<source>` and
    `throw:<ch>`, where the source is `ui` or `midi`. Letting go of a slider therefore never cuts
    a MIDI move made since. (Amended after the cross-review, which found that case.) Throws,
    which bypassed tracking, move into the tracker. A mixer edit of a base value drops the
    override on that param, whoever holds it.
  - A write sets the value and owner, gives the param a new token and sends the value. The last
    write wins in both directions: a macro over a direct control, and a direct control over a
    macro.
  - A release by an owner, and a timer, act only on the params whose owner and token still
    match. A released param goes back to whatever the song plays now (base, lane or command).
    The engine masks lanes and commands under an override without cancelling them. A release
    never brings back an earlier owner's value.
  - The tracker sends every write and release of one gesture in a single `liveBatch` worklet
    message. The worklet handler makes one ordered `dt_set_live` call per pair, with no render
    in between. The engine, ABI and status are unchanged.
- **Release rules** (unchanged in meaning, now per owner):
  - Latch off: a screen slider releases its owner's params when the pointer lifts, focus leaves
    or it is double-clicked. While recording, MIDI releases them 400 ms after its last move, and
    otherwise holds them.
  - Latch on: nothing releases by itself. A timer that fires while latch is on keeps the
    override. Turning latch off releases nothing.
  - Release all releases every override.
- **Lifecycle:**
  - The engine clears every live override on a replace load, including the one that Play sends
    after a limiter or oversampling change. The tracker therefore clears its state, without
    sending, whenever the web flushes a replace load. A live write first flushes any queued
    replace load, so the replace cannot erase it.
  - Undo, redo, loading a song and New song release every override (one batch) and reset every
    macro position to 0.
  - An engine restart or crash clears the tracker without sending. A crashed engine takes no
    live moves until Restart audio, and a retired engine sends no queued loads or callbacks.
  - Removing a target releases its override only if that macro owns it. Deleting a macro
    releases what it owns.
- **Capture:** Capture A and Capture B set every target's end from the tracker's held value
  for that param, or the song's base value when nothing holds it ("held or base"). Smoothing,
  LFOs, lanes and commands are not visible to the web, and the hint says so. Capture edits only
  the ends. It does not move the macro or send anything, and it is one undo step. A new target
  starts with a = b = its held or base value. A new macro is created with its first target.
- **Recording:** with Rec on during playback, every move (direct or macro) is recorded as one
  transaction. It resolves `heardPosition()` once. Then it counts the move's params that have no
  lane in that pattern. If `lanes.length + missing > 8`, it records nothing, leaves the song and
  the undo history unchanged, and says why. The live move still applies. Otherwise one
  `recordEdit` creates the missing lanes (`newLane`) and writes every point. Existing lanes keep
  their interpolation, and the whole run stays one undo step. Undo removes lanes that the run
  created, which fixes the current bug where undo left a new lane behind empty.
- **MIDI:** Learn binds a CC to a macro slot as it does to a param. The binding stores
  `macroIdBase + slot` (`macroIdBase` = 4096, outside every param id space) in the existing
  per-browser binding list, and existing param bindings are unchanged. A slot binding drives
  whatever macro the loaded song has in that slot, and does nothing for an empty slot. Labels
  read "macro 3 (Dub out)".
- **UI:**
  - A Macros section at the top of the Perform panel. Each macro has its name, a position slider
    (MIDI-learnable), Capture A and Capture B. Its target list shows A → B, with × to remove a
    target and a select to add one.
  - New macro takes the first empty slot. Its name can be renamed, and the macro deleted.
  - The panel rebuilds when the macros or the bindings change. A slider follows MIDI moves in
    place.
- **Demo:** two macros. "Dub out" raises delay feedback, the stab's delay send and the reverb
  return, and lowers the stab cutoff. "Wash" opens the pad's reverb send and the delay tone.
- **Tests:**
  - Sanitising, called directly: a non-array field, `null` and non-object entries, too many
    slots, strings and floats as ids, non-automatable ids, NaN, ±Infinity and huge numbers,
    out-of-range values, first-duplicate-wins, more than 8 valid targets after filtering, and
    long names. Also a save and load round trip.
  - Morph: exact ends at 0 and 1, the geometric midpoint for exp params, the step switch at 0.5
    in both directions, clamping, and ignored non-finite positions.
  - Tracker, with a fake clock and a recording sender:
    - 399 ms holds and 400 ms releases.
    - Ownership in both directions, a throw over a macro, and stale timers.
    - Latch on, then off.
    - Clear on a replace flush, release on undo, removing a target and deleting a macro.
    - One batch per gesture.
  - Recording: a move that does not fit changes neither the song nor the undo history. One that
    fits creates lanes, keeps existing interpolation and undoes as one step, lanes included.
  - Engine, through `EngineInstance`: a batch and the same pairs as single calls, both before a
    render on identical instances, give identical output, which differs from an untouched
    baseline. A live override over a moving master-gain lane, once released, returns to the
    lane: the last quarter matches a render with the lane alone within 0.01 dB.
  - The demo's macros survive sanitising.

### 20.2 Status: slice 1 done (15 November 2026)

- **Web (Claude):**
  - `model/macros.ts`: 8 fixed macro slots, sanitising, and morphing in each param's
    normalised domain, with exact ends and a step switch at 0.5.
  - `app/overrides.ts`: `LiveOverrides`, the tracker for every live override, with owners,
    tokens, timers and single-batch sends. Direct controls, macros and throws all use it.
  - The worklet gained a `liveBatch` message. The engine, the blob, the ABI and the status are
    unchanged, so the song version stays 6.
  - Recording is one transaction per move. Lanes are created inside the recorded edit, which
    fixes undo leaving an empty lane behind.
  - A Macros section in the Perform panel, and MIDI Learn for macro slots.
  - The demo has two macros, "Dub out" and "Wash", whose A ends are the mix as written.
- **Tests:** 45 web unit tests (15 new) and 19 integration tests (2 new: a batch equals the same
  writes as single calls, and a released override hands the param back to its moving lane). The
  browser smoke test drags "Dub out" while recording. It also checks the ownership rules through
  the real app and engine wiring.
- **Cross-review (Codex):**
  - A queued replace flush could reset the tracker after it had stored a write, which left an
    untracked override. The tracker now sends a queued replace before it records a write.
  - Letting go of a slider could cut a MIDI move made since on the same macro. Owners now
    include the source.
  - Mixer edits, a retired engine's queued loads and callbacks, and moves after a crash all
    bypassed or confused the tracker. All three are fixed, with regression checks.
- **Found while testing:** the tracker's timer compared each param's current token with itself,
  so a stale timer could release a newer move. The fake-clock tests caught it before review.
  The smoke test's macro check was too weak at first, because the demo already had lanes on
  three of the four "Dub out" targets. It now counts new or changed points per target.

### 20.3 Slice 3 frozen: chord and preset browser (15 November 2026)

Frozen from Codex's review of the draft. The demo picker it also covered is done (§20.5).

- **Goal:** find a chord voicing or an instrument sound by ear, without stopping playback or
  touching the song until you choose. Web only. The blob, ABI and status are unchanged.
- **Previews, isolated from playback:** every audition is rendered offline in a worker and played
  over the engine's output. It never takes a channel's voice, never changes an instrument slot and
  never appears in an export.
  - **Builder** (`model/preview.ts`, pure): a fresh song with one empty pattern and one order
    entry. It copies tempo, swing, ticks per row, seed and the base globals, with no lanes,
    ghosts, commands, probability, conditions or microtiming. Channel 1 takes the target channel's
    base params, unmuted. Every other channel is muted. Slot 1 holds a clone of the auditioned
    instrument, and only the sample reference it needs is kept. Row 0 holds the note (root 1 to
    127, otherwise C3 = 48), the chord byte and volume 48. A note-off ends a 2-second gate, at the
    first row at or after 2 s.
  - **Renderer** (`renderPreview` in `audio/wasm.ts`): an `EngineInstance` at the audio context's
    rate renders the gate plus 0.5 s of release, then a 40 ms fade. It drops the preview song's
    own processing latency (`expectedLatencyFrames` of the preview's globals) from the start. It
    returns float PCM, transferred. Exports are unchanged.
  - **Level:** no normalisation and no second master gain. A preview plays at unity while
    stopped and at −6 dB while the song plays, to leave headroom for the sum, which bypasses
    the engine's limiter.
  - **Lifecycle:** one preview worker, separate from export workers. A newer request supersedes
    an older one. A render already running is terminated and the worker restarted, and stale
    results are dropped by request id and app generation. Song replacement, undo, redo and an
    engine restart cancel pending previews. A new preview fades the previous one out over 20 ms.
    Errors are reported in the status line.
  - **Cache:** LRU, at most 32 entries and 64 MB. The key is the preview blob's hash, the sample
    rate, a render-policy version, the engine build (the wasm module's byte hash) and the content
    hashes of referenced samples.
  - **Budget** (measured and reported, not a gate): click to sound under 250 ms cold and 50 ms
    cached, while the song plays.
- **Chord browser** (a "Chords" section in the Cell panel):
  - The root is the cursor cell's note, or C3. The instrument is the cell's, else the channel's
    default instrument.
  - A grid of chord types (rows) against inversions 0 to 3 (columns), with spread and drop as two
    toggles. Each cell shows its notes from `voiceChord(makeChord(...))` above the root, with the
    engine's pitch limits. A text filter matches keys and labels.
  - Only the stab instrument is polyphonic. For other types, auditions play the root alone, and
    the section says so.
  - Clicking a cell auditions it. Double-click, or Enter in the grid, applies it to the target cell
    as one undo step. Enter does not reach the tracker's own shortcuts. Apply writes the note and
    chord byte, plus the auditioned instrument when the cell had none. A locked cell is left alone.
  - The browser's selection lives outside the DOM. Each audition pins `{ epoch, pattern, row,
    channel }`, and Apply revalidates that target before it takes a snapshot.
- **Preset browser** (a "Presets" section in the Instruments panel):
  - **Factory presets:** every non-sampler instrument of the demo songs, named after its demo,
    so they never drift from the demos. That gives at least two for each of kick, hat, rim, sub,
    stab and atmos.
  - **User presets:** `localStorage` key `dubtracker.presets`, as
    `{ format: "dubtracker-presets", version: 1, presets: [{ id, name, type, params, songVersion }] }`.
    Names are at most 32 characters. Ids are random and stable. Importing a duplicate name adds
    " (2)".
  - **Migration:** one helper, `migrateInstrument(type, params, fromVersion)`, shared with
    `parseSong`. It applies defaults, then `since` and legacy values, then the pre-v4 reserved
    groups, then sanitising to 63 params. A preset with a future version, an unknown type or the
    sampler type is rejected. Exports are restamped with the current song version.
  - **Audition and apply:** the list shows presets for the current slot's type, and clicking one
    auditions it on the cursor channel's settings. The audition note is fixed per type: kick
    C2 (36), hat and rim C4 (60), sub C2 (36), stab C3 (48) as a minor 7 chord, and atmos C4.
    Apply copies cloned params into the slot as one undo step and keeps the slot's name. The
    pinned `{ epoch, slot, type }` is revalidated first.
  - **Management:** save the current slot as a preset, rename, delete, and export or import a
    JSON file. Import skips invalid entries and reports loaded and skipped counts. Storage
    failures are caught and reported, and existing data is kept.
  - The sampler type is excluded on save, import and apply.
- **Tests:**
  - The builder: muting, row 0, the gate row, no lanes, copied globals, one sample reference, a
    valid blob, the fallback root for empty and note-off, and empty slots rejected.
  - The renderer: exact length, sound from a known audible fixture, no non-finite samples, and
    the latency trim with the limiter and oversampling.
  - Chord grid voicings against independent expectations from the contract's intervals, for
    every type, inversion, spread and drop.
  - Preset storage: round trip, migration of a v3 preset with reserved groups, rejection of
    future versions, unknown and sampler types, import counts, and the duplicate-name rule.
  - Apply: one undo step, keeps the slot name, leaves locked cells alone, refuses a stale target.
  - The cache key changes with sample rate, engine build and sample content.
  - Smoke: audition a chord and a preset while playing. No browser message reaches the live
    engine, and identical scheduled renders with and without previews match.

### 20.6 Slice 2 frozen: 16 channels (15 November 2026)

The user asked for more than 8 channels and chose 16, ahead of the chord and preset browser
(now slice 3). Song-level automation (slice 4) will need its own blob version, 8.

- **Contract:** `limits.channels` 16. Blob version 7 (accepted 1 to 7), `abiVersion` 3,
  `statusVersion` 4, `uploadCapacity` 1 MiB (1 048 576 bytes).
- **Unchanged limits:** 32 voices, 16 instrument slots, 64 sample slots, 8 lanes per pattern, and
  8 macro slots of 8 targets. `paramIdSpace.channel.slots` stays 32, because it counts params
  per channel.
- **Layouts**, both generated from the contract (`blob` for v7, `blob.legacyLayout` for v1 to
  v6):

| | v1 to v6 | v7 |
| --- | --- | --- |
| Header byte 12 (channels) | 8 | 16 |
| Channel params | 320, 8 × 128 | 320, 16 × 128 |
| Instruments | 1344 | 2368 |
| Orders | 5440 | 6464 |
| Cells | `align4(orders + 2 × n)`, rows of 8 | `align4(6464 + 2 × n)`, rows of 16 |
| Lanes | after the cells (none in v1) | after the cells, 8 × 132 bytes per pattern |

  - Total length = cells offset + patterns × 64 × channels × 12 + (v ≥ 2: patterns × 8 × 132).
    It must match exactly, as today.
  - The v7 maximum is 860 736 bytes (64 patterns, 128 orders), leaving 187 840 bytes free. There
    is no extension mechanism inside v7.
  - A header whose channel byte does not match its version is rejected with `badHeader`.
- **Decoding v1 to v6:**
  - Read with 8-channel strides throughout. Channels 8 to 15 take the channel defaults, and
    their cells are empty. The engine resets them on every load into a reused bank.
  - Lane targets must be below 512 (channels 0 to 7), or `badLane`.
  - `duckSource` keeps `since: 1`. Old values are validated against 0 to 8, then 8 (none)
    becomes 16. In lane points on `duckSource`, decode the old value with the old range 0 to 8,
    map 8 to 16 and encode against 0 to 16, keeping empty points empty.
  - The v1 to v6 frozen renders stay bit-identical.
- **`duckSource`:** 0 to 16, with 16 meaning none. Its doc says so.
- **Param ids:** a channel id is `256 + ch × 32 + index` for ch 0 to 15, so 256 to 767. Channels
  0 to 7 keep their ids. In a blob, a lane target of 768 or above is `badLane`.
  `dt_set_live` ignores unknown ids, as now. Reserved param ids stay invalid.
- **Randomness:** channels 0 to 7 keep their exact use of the shared RNG. Channels 8 to 15 draw
  their LFO phases and other randomness from a separate generator, seeded from the song seed. The
  output of a song that uses only channels 0 to 7 therefore matches its v6 render, including
  long renders that cross LFO wraps.
- **Engine:**
  - Every per-channel structure grows to 16. That covers strips, filters, high-passes and EQs,
    drive oversamplers, LFOs, slides, voice buses, throws, sampler residuals, scheduler row
    snapshots, instrument inheritance, preview bounds, command loops, lane cancellation and
    every reset path.
  - The command order is unchanged: ascending channel, fx1 then fx2, and a later global command
    wins. Playback still does no chase.
  - The event queue keeps its 256 events and its overflow flag. Overflow drops the newest event
    deterministically. A test fills 16 channels with ratchets and gates on overlapping rows.
  - A channel strip may skip work only when doing so changes nothing. Its dry and throw inputs
    must be zero, and its high-pass, filter, EQ and oversampler histories all zero. Smoothing,
    LFO and RNG advancement, high-pass crossfades and coefficient updates still run. Muting or
    having no voice is not a reason to skip. A test compares skipping with not skipping through
    silence, automation, reactivation, oversampling and detached sampler tails.
- **Status v4**, 40 words:

| Words | Field |
| --- | --- |
| 0 to 11 | unchanged |
| 12 to 27 | `channelPeak0`, 16 entries |
| 28, 29 | master peaks L and R |
| 30 | last load error |
| 31 | pass count |
| 32, 33 | row start frame |
| 34 to 38 | sampler fields |
| 39 | output latency |

  `trigBits` uses bits 0 to 15. `dt_status_ack` clears the accumulated words 12 to 29 and
  `trigBits`, as before, and keeps the persistent fields. The web checks the status version and
  length, and an ABI mismatch is rejected.
- **CPU and memory:**
  - The gate is `engine/tests/wasm.mjs`'s warmed benchmark: 100 warm-up groups and 1000 measured
    groups of 128 one-frame calls, at 48 kHz, on the reference machine.
  - The existing cases keep their 800 µs and 900 µs gates. A new case drives all 16 channels
    (notes, lanes and live moves) and must stay under 900 µs. If it cannot, the build reports
    the figure and the gate is reviewed before shipping.
  - Memory grows by at least 1.25 MiB (cells and upload). There is no allocation or memory
    growth after init, across loads and sample operations. Capacity + 1 is tested by passing the
    length, without writing past the upload buffer.
- **Web:**
  - Song version 7. `parseSong` maps v1 to v6 cells and ghosts with `old[row × 8 + ch] →
    new[row × 16 + ch]`, pads channels to 16 with defaults, and migrates `duckSource` values,
    lanes and macro ends (8 → 16 before sanitising). A learned MIDI CC on `duckSource` now spans
    the larger range.
  - The grid shows 16 channels and scrolls sideways to keep the cursor in view. Hit-testing works
    when scrolled. Tab wraps at 16. The mixer and Perform panels list 16 strips. Ghost indices,
    param lookup and enumeration, and the status decode all use 16.
  - Throws stay on keys 1 to 8 for channels 1 to 8, and the default MIDI CC map is unchanged.
    MIDI Learn reaches every channel.
  - Generators and every channel select offer 16 channels. The demos fill channels 8 to 15 with
    empty strips named `ch9` to `ch16`.
- **Tests:**
  - Genuine fixtures: frozen v1 to v6 blobs and their renders, unchanged. Not a v7 blob with an
    edited header.
  - A v7 round trip with notes, lanes and live moves on channels 8 to 15. Loads in the order v7,
    legacy, v7 into reused banks. Mismatched version and channel combinations are rejected.
  - `duckSource` migration of values, lane points and macro ends.
  - The maximum v7 blob is accepted, and capacity + 1 is rejected.
  - Channel-15 lanes and live ids work. A lane target of 768 is `badLane`.
  - Status peaks for all 16 channels, `trigBits` bits 8 to 15, and acknowledgement.
  - Partition equality at 22.05, 48 and 192 kHz. The idle-skip equality test. Event-queue
    overflow. CPU and memory as above.
  - Web: v6 JSON migration (cells in the right column, ghosts, lanes, `duckSource`, macros), a
    channel-15 generator, macro capture, recording and release on channel 15, MIDI Learn,
    scrolled hit-testing and Tab wrapping. The smoke test plays a note on channel 16.

### 20.7 Status: slice 2 done, 16 channels (15 November 2026)

- **Engine (Codex):**
  - Every channel path is 16 wide. v1 to v6 blobs decode with their 8-channel layout, with
    `duckSource` values and lane points remapped. The padded strips and cells are reset on every
    reused-bank load.
  - Channels 9 to 16 draw randomness from their own generator, seeded from the song seed.
  - Silent strips skip their work only when the skip is bit-exact.
  - Status v4, 40 words. ABI 3.
  - 197 Rust tests pass (13 new). The genuine v1 to v6 frozen renders are bit-identical.
  - Worst 16-channel CPU case: 886 µs per 128 frames, under the 900 µs gate but with little
    room left. Memory grows by exactly 1.25 MiB, and nothing is allocated after init.
- **Web (Claude):**
  - Song version 7. JSON songs from versions 1 to 6 widen cell for cell from 8 to 16 columns.
    `duckSource` moves from 8 to 16 in values, lane points and macro ends.
  - The fixes cover Tab wrapping, ghost indices, param ids up to 767 and the 16 meters. Both
    demos pad their strips to 16. The grid already scrolled sideways, and it follows the cursor
    to channel 16.
  - `tools/legacy.ts` re-packs a blob into the genuine 8-channel layout for tests. An 8-channel
    song renders bit for bit the same from its v6 and v7 blobs, which checks the separate RNG
    end to end.
- **Tests:** 51 web unit tests, 21 integration tests and the smoke test, which reaches channel
  16 with Tab, wraps, and plays a note there.
- **Cross-review:** Claude found no engine issues. Codex found six in the web side, all fixed:
  - `duckSource` lane points skipped the engine's point quantisation, so 0.3125 and 0.9375
    landed one channel off.
  - A second Ctrl+A selected only 8 channels.
  - The legacy test encoder copied `duckSource` lane points without converting their range.
  - Status packets were decoded without checking their length and version.
  - Two tests still used 8-wide strides.
  - The sample-song tool wrote 8 strips.

### 20.8 Undertow on 16 channels, and grid zoom and scrolling (15 November 2026)

- **Undertow, remodelled with 16 channels** (the user's request). A per-16th pitch analysis of
  ps1 on the corrected beat grid showed the bass line more exactly:
  - E1 on the "and" of beats 1 and 3, then G1 on the last 16th of beats 2 and 4, ringing into the
    next beat. The pickup is a G1 bass note, not the "D3 pulse" first assumed. D3 is its third
    harmonic.
  - Each note's third harmonic (B2, D3) is 4 to 5 dB louder than its fundamental. The engine's
    saturation cannot produce that, so the bass is built additively: fundamentals on the sub,
    octaves on the sub octave and third harmonics on a new "pulse" channel. Every harmonic's
    per-step level is now within 2 dB of ps1.
  - New channels: pulse (9), a high Em9 pad for the intro's upper partials (10) and a wide noise
    bed for the top (11).
  - Result against ps1:

| | ps1 | Undertow |
| --- | --- | --- |
| RMS / peak / crest | −17.0 / −1.4 dBFS / 15.1 dB | −16.9 / −1.0 dBFS / 14.8 dB |
| Power 20-50 / 50-90 / 90-150 / 150-300 Hz | 24 / 33 / 31 / 11% | 19 / 35 / 34 / 10% |
| Low peak | 48.4 Hz | 48.4 Hz |
| Side/mid above 5 kHz, mid correlation | −1.9 dB, 0.85 | −3.6 dB, 0.83 |
| Third-octave bands, 40 Hz to 10 kHz | | all within 4 dB |

  - The mids stay steadier between hits than ps1's (−10 against −14 dB).
- **Grid** (the user could not scroll the 16 channels):
  - Shift+wheel or a sideways swipe scrolls the channels without moving the cursor. A
    draggable scrollbar runs along the bottom. The view follows the cursor only when the cursor
    changes channel.
  - Ctrl+wheel or a pinch zooms (8 to 24 px). Top-bar buttons offer −, + and fit, and the
    choice is kept in the browser.
  - The wheel moves through the rows at about 3 rows per notch, and smoothly on a trackpad. Alt
    moves a beat at a time.
  - The smoke test covers scrolling, zoom, fit and the wheel.

### 20.9 Status: slice 3 done, chord and preset browser (15 November 2026)

- **Web (Claude), no engine change:**
  - `model/preview.ts` builds a minimal preview song: one note through one channel's settings
    and one instrument, gated at 2 s with swing taken into account. `renderPreview` renders it to
    a fixed length in `audio/preview.worker.ts`, dropping the preview's own latency.
  - `app/preview.ts` (`PreviewPlayer`) claims and snapshots each request before any wait, checks
    for staleness after every wait, terminates superseded renders, caches by blob, rate, policy,
    engine build and sample content (32 entries, 64 MB), plays at −6 dB while the song plays,
    and follows transport changes.
  - A Chords section in the Cell panel: chord types against inversions, spread and drop, and a
    filter. A click auditions a voicing. A double-click or Enter writes it, using the pin from the
    audition (cell, chord, root and instrument).
  - A Presets section in the Instruments panel: factory presets from both demos and your own,
    kept in the browser with a versioned file format. Migration shares `migrateInstrument` with
    `parseSong`. It covers audition, apply (the slot keeps its name), save, rename, delete,
    import and export. The sampler is excluded. If stored presets cannot be read, they are never
    overwritten.
- **Measured** (headless Chromium while the song plays): a new audition takes 190 to 250 ms from
  click to sound, and a cached one about 1 ms. The live engine receives no messages from
  auditions.
- **Tests:** 63 web unit tests (12 new), 22 integration tests (1 new: exact length, sound, fade,
  and the onset unchanged by the limiter and oversampling) and the smoke browser step.
- **Cross-review:** Codex found 11 defects, all fixed:
  - A song change during engine start-up could bring back a stale preview.
  - Apply recomputed its target instead of using the pinned audition.
  - Opening storage could throw outside the error handling, and a failed read could let a later
    save overwrite the stored presets.
  - Some pipeline errors escaped. Missing samples gave a silent preview that was cached.
  - The preview level ignored transport changes, and a cached request left an old render running.
  - Swing was ignored in the gate timing, and the fade ate into the release.
  - Out-of-range voices were hidden. Apply kept focus, so the sliders did not refresh.
  - The smoke check filtered out messages instead of requiring none.
  - Codex's confirmation pass found three more, also fixed. Apply accepted a cell whose
    instrument had changed since the audition. A sampler with no sample could render and cache
    silence. An engine start-up failure escaped the audition's error handling.
- **Seen once:** the smoke test's macro-recording step failed in one run and passed in the next
  four. That step depends on live playback timing in a headless browser.

### 20.10 Slice 4 frozen: song-level automation (15 November 2026)

Frozen from Codex's review of the draft.

- **Goal:** automation that runs across the arrangement, such as a filter that opens over 32
  bars of several patterns, or a feedback swell that crosses a pattern boundary. Each use of a
  repeated pattern can be automated on its own. Pattern lanes (§15.1) stay as they are.
- **Model:**
  - A song has up to 8 song lanes. Each has a target (the pattern lane rules: an automatable
    global or channel param, step only for enums), step or linear interpolation, and up to 4096
    sparse points. That allows half density across a full 128-entry song.
  - A point is `(position, value)`. The position is `orderIndex × 64 + row`, at most 8191. The
    value is 0 to 65534, quantised like pattern lane points.
  - Positions are strictly increasing and below `orderLength × 64`. Two song lanes may not share
    a target. A song lane and a pattern lane may. A lane with no points is valid.
- **Contract:** `limits.maxSongLanes` 8 and `limits.maxSongLanePoints` 4096, plus a generated
  song-lane record layout. Blob version 8 (accepted 1 to 8). `abiVersion` and the status are
  unchanged. Legacy offsets and exact lengths stay as they are.
- **Blob v8 layout**, little-endian with no padding:
  - The pattern lanes are followed by a suffix that every v8 blob has, even when empty:
    `u16 songLaneCount` (0 to 8) and `u16 reserved` (0).
  - Then each lane: `u16 target`, `u8 interp`, `u8 reserved` (0), `u16 pointCount` (0 to 4096),
    `u16 reserved` (0), and `pointCount × (u16 position, u16 value)`.
  - The maximum is 860 736 + 4 + 8 × (8 + 4096 × 4) = 991 876 bytes, which leaves 56 700 bytes
    of the 1 MiB upload.
  - `badLane` covers counts over the caps, a target of `laneUnused` or a non-automatable target,
    an enum target with linear interpolation, duplicate targets, nonzero reserved fields,
    positions out of order or out of range, and a value of `pointEmpty`.
  - `badLength` covers truncation, a header length that does not match and trailing bytes. Every
    read is checked.
  - A v1 to v7 blob has no song lanes. Decoding into a reused bank clears its song lanes.
    Failure is transactional because decoding uses the inactive bank.
- **Precedence**, applied every sample, not only at row start:
  - An armed pattern lane masks the song lane on the same target. The song lane keeps evaluating
    underneath and takes over again when the pattern lane disarms.
  - A set command, or `L` on cutoff, disarms both scopes on that target. Each scope re-arms only
    at its own next explicit point. An explicit cutoff point in either scope stops a running
    slide.
  - At row start the order is song lanes, pattern lanes, then channel commands for channels 0 to
    15 (fx1 then fx2), then tick-zero slides.
  - Each `(scope, target)` arms on its own, through lane slot compaction. Removal, retargeting,
    emptying, base edits and live masking follow the pattern lane rules.
- **Arming and loops:**
  - No chase. Only explicit points the playhead reaches arm a song lane. Finding the segment that
    contains a row never arms it.
  - Ordinary forward pattern boundaries keep song arming, so ramps continue. The order list
    wrapping to 0 cancels song arming and keeps the values. With Loop pattern on, each row 63 to
    row 0 transition does the same, before any destination-row point applies. Song lanes never
    interpolate cyclically.
  - Turning Loop pattern on or off affects only rows not yet scheduled.
- **Snapshots and cost:**
  - Each scheduled row holds its frozen song position and 8 value-only song segments
    (predecessor and successor), found by one bounded binary search per lane per scheduled row.
    Nothing is searched per sample.
  - Both banks' point storage is preallocated (256 KiB of packed points, plus metadata and
    snapshots). The enlarged `Row` copies in the sample loop are audited. The coefficient
    refresh stays on its absolute 16-frame grid, and there is no per-sample `dirty` flag.
- **Web:**
  - Song version 8, with a `songLanes` field: `{ target, interp, points: [{ pos, value }] }`, values
    normalised 0 to 1. Older songs get none.
  - Sanitising enforces unique targets, sorted positions (for a duplicate position, the last in
    the file wins), clamped values, the caps and positions inside the order list. When import
    drops invalid order entries, surviving points are remapped to the new indices first.
  - **Order edits** use one helper, `remapSongLanes`:
    - Inserting an entry (New pattern) shifts later points by 64.
    - Repeat and Duplicate pattern also copy the source entry's points into the new entry.
    - Remove drops the entry's points and shifts later ones back.
    - Changing an entry's pattern (Pat ±) keeps its points.
    - The whole edit is checked first. If a lane would pass 4096 points, the order, pattern and
      automation changes are all refused, with no undo entry.
  - **While playing,** structural order edits (insert, repeat, duplicate, remove) are disabled
    in this slice, because queued rows and the heard position still refer to the old order list.
    Pat ± stays allowed.
  - **Recording:** a "Rec to: pattern / song" choice. Each move is one atomic mutation inside the
    existing run (one undo step per run). Changing the destination ends the run. The move
    resolves the heard position once and removes duplicate targets. It checks every new lane and
    point first. Writing at an existing position is a replacement and always fits. If the move
    does not fit, the song, history and upload are unchanged, the live move still applies, and
    the reason is shown.
  - **Editor:** the Automation panel gains a Song view. It is a timeline of the whole order list,
    with entry boundaries marked and the playhead shown. Drag to draw (one point per song row
    crossed) and Alt-drag to erase. Drawing has the same cap rule. Lanes can be added and
    removed, and their interpolation toggled.
- **Tests:**
  - Engine:
    - Frozen v1 to v7 renders are unchanged, and v8 songs with no song lanes render the same.
    - v8 decoding with every rejection above, the maximum blob, zero-point lanes, and bank reuse
      in the order v8, legacy, v8.
    - Frame-exact step and linear values across a forward boundary, across two occurrences of
      the same pattern, and at partitions 1, 37 and 128 at 22.05, 48 and 192 kHz.
    - Masking by a pattern lane, then resumption. Cancellation by a set command and by `L`, then
      re-arming. Wrap and Loop pattern cancellation, Loop toggles, and edit boundaries.
    - CPU: the reference benchmark adds 8 pattern and 8 song exponential ramps on distinct
      targets, with every song table full, on top of the existing DSP stress, and stays under
      900 µs.
    - The time to copy and decode the maximum blob is measured and reported. There is no
      allocation or memory growth.
  - Web:
    - Migration, sanitising (including the remap of dropped entries) and the v8 round trip.
    - `remapSongLanes` for each edit, and the refusal at the cap.
    - Song recording atomicity and refusal. Structural order edits are blocked while playing.
    - Drawing and erasing.
    - Integration: a song lane on master gain gives exact expected levels across two patterns.

### 20.11 Status: slice 4 done, song-level automation (15 November 2026)

- **Engine (Codex):**
  - Blob v8 with the song-lane suffix, decoded with checked reads and every rejection in
    §20.10. Point storage is preallocated (256 KiB). Row snapshots hold frozen song segments.
  - Song lanes have their own arming. An armed pattern lane masks a song lane every sample, and
    the song lane resumes underneath. Commands and `L` disarm both scopes. The wrap and each
    Loop-pattern repeat cancel song arming.
  - Frozen v1 to v7 renders, and v8 songs without song lanes, are bit-identical. 221 Rust tests
    pass.
  - Copying and decoding the maximum blob takes about 224 µs in wasm. Memory grew by 256 KiB,
    with no allocation after init.
- **CPU:** the first build left the worst case at 899.86 µs against the 900 µs gate. Codex
  then made exact optimisations, verified bit-identical:
  - Constants are cached at row boundaries, and unarmed and masked lanes are skipped.
  - Evaluation is shared between lanes whose ramps are bit-identical.
  - DSP coefficient work is lighter.
  - Sharing made the original fixture (16 identical ramps) unrepresentative. Claude asked for
    cases with 16 distinct ramps: 891 µs before the further work and 841 µs after, under the
    unchanged 900 µs gate. Both demos still render byte-identical to their earlier renders.
- **Web (Claude):**
  - Song version 8 with `songLanes`. `model/songLanes.ts` covers sanitising, order-edit remaps
    with the cap check, and point editing. The encoder writes the v8 suffix.
  - Repeat and Duplicate copy their entry's points, New inserts an empty entry, and Remove drops
    the entry's points. Structural order edits, and undo or redo of them, wait for stop.
  - "Rec to: pattern / song" in the top bar. Song recording is one checked, atomic write per
    move.
  - The Automation panel has a Song view, a timeline across the order list: draw, erase,
    lanes, interpolation and the playhead.
- **Tests:** 70 web unit tests (7 new). 23 integration tests, including a song-lane ramp on
  master gain whose level matches the expected gain within 2% at six positions across two
  occurrences of one pattern. The smoke test covers blocked order edits and undo while playing,
  Rec to song, and drawing and erasing.
- **Cross-review:**
  - Claude found no engine defects, but challenged the CPU benchmark (above).
  - Codex found six web defects, all fixed:
    - Import capped points before dropping invalid entries.
    - Drawing past the cap applied partly and snapshotted when nothing changed.
    - Undo could change the order list's structure while playing.
    - Focused lane buttons kept stale indices.
    - Following playback rebuilt the Song view mid-drag.
    - Point counts went stale.
  - Codex's confirmation found one more, also fixed: redrawing identical values made an undo step
    and cleared redo.

### 20.13 Slice 5 frozen: fast parameter and instrument chase (15 November 2026)

Codex drafted an exact chase, a hidden engine replaying the whole prefix with audio. The user
chose a fast, musically right chase instead: starting 5 minutes in must not take seconds. This
spec is frozen from Codex's review of the fast draft.

- **Goal:** Play from the cursor, or from an order entry, starts within about 50 ms with the
  control state that uninterrupted playback from the top has at that point. It supersedes the
  "no chase" start rules of §15.1 and §20.10. Ordinary playback is unchanged.
- **Reference point:** the oracle is uninterrupted playback from entry 0, row 0, with Loop
  pattern off, observed immediately before the first sample of the destination row's first
  arrival. The chase replays the linear order prefix with looping off. Loop pattern applies only
  from launch.
- **Exact (control state), from a replay without audio:**
  - The replay follows `clock()` exactly. For each row it applies boundary cancellation, then
    begins lanes, samples lanes, applies channel commands in channel order (fx1 then fx2), then
    tick-zero slides. Later ticks apply their slides.
  - Commands and instrument inheritance apply even when a cell's note fails its probability or
    condition.
  - Row timing uses the same cumulative `f64` row starts and `ceil` boundaries. Each skipped row's
    lanes are evaluated at that row's last rendered sample, not at fraction 1, because cancellation
    keeps that value. Slide multipliers repeat the same `f32` multiplications per tick.
  - It covers instrument inheritance on all 16 channels, sequenced values, `(scope, target)`
    arming, segments of pattern and song lanes, slides and multipliers, and pass counts per
    pattern as `reserve` keeps them. Probability decisions therefore match.
  - Lookahead: `play()` reserves and schedules the current and next rows, and inheritance runs
    through the next row. The chase reproduces those reservations exactly once at the
    destination. Prefix voices and events are discarded. Destination notes with negative
    microtiming are clamped as `play()` does today.
- **Not reproduced, by design**, all reset at launch as an unchased play does:
  - Both shared RNG streams, and LFO phases and endpoints.
  - Voices: phases, envelopes, sample cursors, and articulation, drift and noise seeds. Voice
    seeds use absolute trigger frames.
  - Filter, EQ and oversampler histories. Delay, reverb, duck, glue and limiter histories.
  - Preparation never advances any of these.
- **Smoothers at launch:** each param's smoother value becomes its resolved target (live over
  sequenced over base). This happens after the destination row's lanes, commands and tick-zero
  slides are applied once, and before its first audio sample.
- **Live layer:** live overrides keep masking the chased sequence, and releasing one reveals it.
  Live writes during preparation are kept and never overwritten at launch. Inheritance's initial
  defaults are captured when the request is made. A replace load still clears live overrides,
  including the replace that `togglePlay` may send for limiter or oversampling changes. Macros are
  unchanged.
- **Engine API and preparation:**
  - `dt_play(order, row)` keeps its unchased meaning for previews, exports and tests.
  - New `dt_play_chased(order, row, generation)` starts preparation. Each call of `process`
    (one host block of up to 128 frames) then replays at most 256 prefix rows (control only),
    skips all DSP and outputs silence. On the call after the prefix completes, it launches at
    the destination row.
  - The worst prefix (8191 rows) takes 32 preparation calls, about 85 ms at 128 frames and
    48 kHz. The bound is at most 100 ms from the last successful (re)start, measured on the
    reference machine, including launch. (Amended after the build: 512 rows per call left a
    compiled peak of 854 µs against the 900 µs gate, so the budget was halved for headroom.)
  - Every preparation call stays under the 900 µs gate as a measured peak on the reference
    machine. That is separate from the warmed-mean benchmark, which keeps its gates.
    Before the wasm is fully compiled (the first calls of a session), a preparation call can
    run longer. Its output is silence either way, so an overrun drops a moment of silence and
    nothing audible.
- **State machine:**

| Event | Effect |
| --- | --- |
| `dt_play_chased` | idle or launched → preparing, with the new generation and destination |
| Successful edit load while preparing | restart from the latest revision (same destination, clamped to the new order list) |
| Replace load, stop, panic | preparing → idle, and nothing launches |
| Rejected load | no effect |
| Newer `dt_play_chased` | restart with the newer request |
| Loop toggle while preparing | applies at launch |
| Prefix complete | preparing → launched at the next call |

- **Status 5**, 48 words. Words 0 to 39 are unchanged.

| Word | Field |
| --- | --- |
| 40 | `chaseState`: 0 idle, 1 preparing, 2 launched |
| 41 | `chaseGeneration` |
| 42, 43 | destination order index and row |
| 44, 45 | launch frame lo, hi (valid in state 2) |
| 46 | last chase error (0 none) |
| 47 | reserved (0) |

  `playing` is 0 while preparing. These words survive acknowledgement. `abiVersion` 4. Blob and
  song versions stay 8.
- **Web:**
  - Play, Play from cursor and playing from an order entry use `dt_play_chased` with a new
    generation. The web tracks the pending play locally and does not rely on a status arriving
    while preparation lasts.
  - A second Play while preparing cancels with Stop. Statuses with an older generation are
    ignored for transport and recording. An async `resume()` that finishes after a cancel does
    not restart anything.
  - `heardPosition()` returns null until the latency-adjusted audible time reaches the launch
    frame, so recording never lands in rows that were only chased.
  - Previews and export keep `dt_play`.
- **Tests:**
  - **Control state, bit-exact:** at the reference point for many destinations, compare
    instrument per channel, every param's `seq`, base and resolved target, arming, segments, slide
    multipliers and pass counts between chase and uninterrupted playback. Destinations: `(0, 0)`,
    `(0, 1)`, mid-ramp, `(1, 0)`, repeated patterns, row 63, the last row, and a destination whose
    lookahead wraps.
  - Fixtures cover fractional BPM and swing, ticks 1 and 16, `[A, B, A]` pass counts, Loop
    pattern on at request time, order wrap, channel 15, command and `L` cancellation, masked
    song ramps, failed probabilities with instrument-only cells, and live overrides and their
    release.
  - **Audio:** a deterministic retrigger fixture, where every voice retriggers at the
    destination with no LFOs and the excluded histories reset in the reference, matches sample
    for sample from launch.
  - State-machine races: edits, replace, stop, a newer play, rejected loads. No allocation.
  - Timing: the 8191-row prefix within 100 ms, and the preparation peak per call under 900 µs.
  - `dt_play` renders, frozen renders and existing v8 renders stay byte-identical.
  - Web: generation handling, cancel on a second Play, and `heardPosition` null until audible
    launch.

### 20.15 Status: slice 5 done, fast chase (15 November 2026)

- **Engine (Codex):**
  - `dt_play_chased` replays the prefix's control state in `clock()` order without audio. That
    covers inheritance, sequenced values, `(scope, target)` arming, lane segments at each row's
    last rendered sample, per-tick slide multiplications and pass counts. It reproduces the
    destination's lookahead reservations once, and launches with excluded state reset and
    smoothers at their targets.
  - Preparation runs inside `process`, at most 256 rows per call, with no DSP and silent
    output. It follows the §20.13 state machine. Status 5 adds the chase words, and the ABI is 4.
  - 238 Rust tests pass (17 new), including bit-exact control-state comparisons and a
    deterministic retrigger audio fixture. `dt_play`, frozen renders and both demo renders are
    byte-identical.
  - 8191 rows take 32 preparation calls, about 88 ms at 48 kHz. Compiled preparation peaks were
    193 to 443 µs per call. The first build used 512 rows per call, with a compiled peak of
    854 µs against the 900 µs gate, so the budget was halved.
- **Load:** while this slice was built, the user's machine was running three Unreal Editor
  processes (load average 8 to 10 on 16 cores), and some wasm gates failed. A rerun at load
  about 1.5 passed every gate:

| Case | Worst figure | Gate |
| --- | --- | --- |
| 16-channel stress | 761.91 µs warmed mean | 900 µs |
| Song-lane stress (distinct ramps) | 841.94 µs warmed mean | 900 µs |
| Chase preparation peak per call | 186 to 873 µs (dense fixture highest) | 900 µs |
| Chase latency, 8191 rows | 88.65 ms | 100 ms |

- **Web (Claude):**
  - Play, Play from cursor and order-entry starts use the chased path with a new generation.
    The app tracks the pending play and shows "Preparing". A second press cancels it, and
    statuses from older generations do not count as playing.
  - A request cancelled during the audio resume is never sent. The worklet reports each
    request's result with its generation.
  - `heardPosition()` is null until the launch is audible, so recording waits for it. Previews
    and export stay unchased.
- **Tests:** 70 web unit tests and 24 integration tests. The new integration test chases into
  the middle of a song-lane ramp on master gain: one silent preparation call, then a launch at
  the ramp's level within 3%, where an unchased start plays at the base gain. The smoke test
  covers a cancel while preparing, a cancel during start-up, the launch, and no heard position
  before it.
- **Cross-review:** Claude found no engine defects. Codex found four web defects and a test gap,
  all fixed:
  - A cancel during resume could restart playback.
  - A queued launch status could revive a cancelled play.
  - "Preparing" could stick after a panic, replace, crash or failed start-up.
  - Rejections were reported under the wrong generation.
  - Codex's confirmation pass found two more, also fixed. A failed audio resume left the app
    preparing. The smoke race never reached a deferred resume, and it now suspends the context
    and holds `resume()` open while it cancels.
- **Found while fixing them:** the first version of the replace rule cancelled every play,
  because the engine's own start-up replace triggered it. Only replaces after the request
  reaches the engine cancel it now.

### 20.16 Slice 6 frozen: audio preroll (15 November 2026)

Frozen from Codex's review of the draft.

- **Goal:** a chased start in mid-song begins with the tails it would have had: the delay and
  reverb wash, and notes still sounding. Slice 5 starts with these empty.
- **Option, not a song setting:** preroll trades start quality against waiting time, so it is a
  playback preference (`off`, `1 bar` or `2 bars`, default `1 bar`). It is kept per browser and
  captured with each play request. The blob and song versions stay 8.
- **Window:** `D = order × 64 + row` and `S = max(0, D − 16 × P)`. The control chase (§20.13)
  covers `[0, S)`, and the preroll renders `[S, D)` with full DSP. A start at the top
  (`S = D = 0`) has no preroll and is instant. Loop pattern stays off for the whole
  preparation and applies from `D`. Cumulative `f64` timing, pass counts and lookahead
  reservations carry on unbroken. Negative-microtimed destination notes sound inside the
  preroll. Only notes before `S` are clamped.
- **Sequence:** `launch_chase` splits into an internal initialisation and the public launch.
  - At `S`: clear audio, RNG and LFOs once, reserve and schedule the current and next rows once,
    run `clock()`, then `Params::settle()` and `Tape::settle_time()`. Then render.
  - During the preroll, rendering is ordinary playback: voices, delay, reverb, dynamics, lanes
    and commands. The mute sits after the whole DSP chain, the limiter included.
  - At `D`: no clearing, settling, reseeding or rescheduling. Continuous DSP state is what
    "seamless" means here. A gate opening onto a nonzero waveform could still click, which the
    tests watch for.
- **Clocks:**
  - The preroll runs on a private render clock that is continuous from `S`, with its own seed
    origin. It drives scheduling, voice seeds and the 16-frame coefficient grid.
  - The public host clock advances only with host callbacks. The private clock maps onto it
    from the launch.
  - Rendering stops before `D`'s first sample, even mid-block. That callback finishes silent, and
    the launch happens on the next callback.
  - Until then, `playing` is 0 and `chaseState` is 1, and the hidden trigger, peak and voice
    telemetry stays out of the status.
- **Launch frame:** it keeps its source-timeline meaning: the host frame at which `D` enters the
  engine. `heardPosition()` already subtracts the engine's output latency. The warmed limiter
  and oversampler first output pre-`D` material, and recording stays null until `D` reaches the
  listener.
- **Speed:** the audio deadline applies whether or not the output is silent. Each preparation
  callback renders at most `K` blocks of 128 frames.
  - `K = 2` at 48 kHz and below, and `K = 1` above. The first 32 preparation callbacks use
    `K = 1`, while the wasm tiers up, a warm-up added after the first build. The measured
    callback peak must stay under 75% of the quantum (2 ms at 48 kHz) with warmed code on an
    idle machine. Under external load or before compilation finishes, an overrun drops a
    quantum of silence and nothing audible.
  - At 112 BPM and 48 kHz, 1 bar takes about 1.07 s, and 2 bars about 2.14 s, plus the control
    chase. For `P > 0` this supersedes slice 5's 100 ms bound.
  - Every other callback cost (resets, transitions, uploads, status, edit handling) counts toward
    the same budget.
- **Edits and cancellation:**
  - A successful edit load during preparation restarts it. That means recomputing `S` after
    clamping the destination, keeping the generation, `P` and the live overrides, and discarding
    the old DSP first. The latency bound runs from the last restart.
  - Stop, panic, a replace, a newer request, or an unchased `dt_play` cancels. Cancelling clears
    the hidden audio (voices, delay, reverb, dynamics), so no preroll tail is ever heard.
  - Live writes during preparation apply to the preroll as in normal playback, and are kept.
    Replacing a sample restarts the preparation.
- **Contract:** ABI 5 adds `dt_play_chased_preroll(order, row, generation, preroll_rows)`.
  `dt_play_chased` keeps its exact slice 5 behaviour, which is `P = 0`. Status 6: word 47
  becomes `chasePrerollRemaining`, the rows left to render, 0 outside the preroll and on cancel.
- **Web:**
  - A "Preroll" choice in the Song panel (off, 1 bar or 2 bars), kept per browser.
  - Play paths pass it. "Preparing" stays on until launch, and `heardPosition()` stays null
    until `D` is audible. Previews and export are unchanged.
- **Tests:**
  - `dt_play_chased` and `P = 0` behaviour are byte-identical to slice 5.
  - **Oracle:** a test-only reference engine, set up at `S` with independently verified control
    state, the same resets, cumulative timing and private frame origin, renders one sample at a
    time through `D`. The accelerated preroll's output from `D` must match it sample for sample.
    Cases cover `K` 1 and 2, block sizes, fractional BPM and swing, pattern boundaries, negative
    microtiming, seeded voices and output latency.
  - **Tail fixture:** a single delayed impulse before `D`. Its echo must appear after `D` at the
    expected frame and level, and be absent with `P = 0`.
  - Cancelling during the preroll gives silence afterwards. Edits restart the preparation.
    `heardPosition` is null until `D` is audible.
  - Timing: the callback peak stays under 75% of the quantum at 48 and 96 kHz, and preparation
    meets the stated time per bar. No allocation.

### 20.17 Status: slice 6 done, audio preroll (15 November 2026)

- **Engine (Codex):**
  - `dt_play_chased_preroll` chases to `S = max(0, D − 16 P)`, then renders `[S, D)` with full DSP
    on a private render clock, muted after the whole chain. It launches at `D` with no
    clearing, settling or rescheduling, so voices, delay, reverb and dynamics carry on.
  - It renders up to 2 blocks per callback at 48 kHz and below, after a 32-callback warm-up at 1,
    and 1 block above 48 kHz.
  - Cancelling clears the hidden audio, and edits and sample replacements restart preparation.
    Status word 47 reports the preroll rows remaining. ABI 5, status 6.
  - 251 Rust tests pass, including a one-sample-at-a-time oracle compared sample for sample
    across `K`, block sizes, fractional BPM and swing, boundaries, negative microtiming, seeded
    voices and latency. `dt_play_chased` and preroll 0 are byte-identical to slice 5, and both
    demo renders are unchanged.
  - Preparation at 48 kHz takes 1.12 s for 1 bar and 2.19 s for 2 bars at 112 BPM. That is twice
    as long at 96 kHz, where `K` is 1.
- **Timing under load:** the warmed preroll peaks passed (1407 µs of 2000 µs at 48 kHz, 984 µs
  of 1000 µs at 96 kHz) at load averages of 7 to 9, from the user's Unreal Editor processes. Under
  that load the full wasm suite missed the existing song-lane gate (921 µs), which passed at
  842 µs on a quiet machine during slice 5. A rerun when the machine is idle is still owed.
- **Web (Claude):**
  - A Preroll preference (off, 1 bar or 2 bars, default 1 bar), kept per browser, in a
    Playback section of the Song panel. It is captured with each play request and sent through
    `dt_play_chased_preroll`. The status decodes the remaining preroll rows.
- **Tests:** 105 TypeScript tests. The new integration test plays a single hit into a delay just
  before the start point. With 1 bar of preroll its echoes sound in the first half second after
  launch, with no click at the boundary (the launching callback is included). Without preroll
  that half second is silent. The smoke test polls for the launch and sees preroll rows reported
  while preparing.
- **Cross-review:**
  - Codex found no web defects, only that the tail test skipped the launching callback. That is
    fixed.
  - Claude found no engine defects. The warm-up was added after the first build's cold peaks
    (up to 4.2 ms under load).

### 20.18 Slice 7 frozen: reference A/B panel (15 November 2026)

Frozen from Codex's review of the draft.

- **Goal:** compare the mix by ear and by numbers with a reference track, at matched
  loudness, while working. Web only. The blob, ABI, status and exports are unchanged.
- **Reference audio:**
  - A local file, mono or stereo (more channels are refused), at most 100 MB encoded and
    12 minutes decoded.
  - One decode at a time. A newer load supersedes an older one by a generation number. The old
    buffer is released before the new decode starts.
  - It is decoded with `decodeAudioData` at the context's rate and kept in memory for the
    session only (about 265 MiB for 12 minutes of stereo at 48 kHz). Only its name is
    remembered. It never enters the song or git.
  - Loudness analysis runs in a worker, fed in 1 s chunks.
  - Acceptance: with the demo playing, loading a 7-minute reference causes no audible dropout
    in the smoke run, and the engine's status keeps arriving.
- **Monitor graph** (owned by a `Monitor` controller):
  - The engine node's direct connection to the destination is replaced by: engine node → mix
    meter (tap) → mix select gain → monitor bus.
  - The reference runs reference source → reference meter (tap) → reference level gain →
    reference select gain → monitor bus.
  - The monitor bus feeds a monitor meter, then the destination.
  - Taps pass stereo through unfiltered and keep running when the select gains are 0.
  - Level and select gains are separate, so matching never fights A/B.
  - The mix's gain is never loudness-normalised. Only the A/B selection changes it.
  - States: Mix (1, 0), Reference (0, 1), and Both (0.5, 0.5) for headroom. Switching ramps
    linearly over 20 ms, retargeted from the current value.
  - The monitor meter shows a clip warning when the monitor bus passes 0 dBFS.
  - Previews keep their own path to the destination and bypass the monitor. They are audible
    in every state, which the panel says.
  - Exports render offline and are untouched.
- **Reference transport:**
  - Play and stop, a cue point set by clicking the overview, and an optional loop between two
    marks at least 1 s apart.
  - Each start or seek creates a new one-shot source, with 10 ms fades. Position comes from the
    context's time. Stop returns to the cue.
  - At the end of the file it stops at the cue. A loop uses the source's native loop points,
    which may click at the wrap.
  - It is independent of the song transport. Decode, analysis and `onended` callbacks are
    guarded by generation numbers.
  - Engine restart or crash: the monitor graph is rebuilt on the new context, and the decoded
    buffer is reused if the rate matches, or the file is decoded again otherwise. Song
    replacement and edits do not affect the reference.
  - All state lives outside the panel's DOM. Meters update in place, even while a control has
    focus.
- **Loudness** (one shared module, `audio/loudness.ts`, used by both the worker and the
  worklets):
  - ITU-R BS.1770-4 K-weighting. The shelf (f0 1681.974 Hz, gain 3.99984 dB, Q 0.7071752) and the
    RLB high-pass (f0 38.13547 Hz, Q 0.5003270) are derived per sample rate by the bilinear
    transform. At 48 kHz they reproduce the published coefficients to 1e-6.
  - Filter state continues across chunks. 400 ms blocks, 100 ms hops, mean square of linear
    energy summed over channels, then `−0.691 + 10 log10`.
  - Momentary (400 ms) and short-term (3 s) are ungated. Integrated applies the −70 LUFS
    absolute gate, then a −10 LU relative gate derived from the blocks that passed it. It is
    computed from a histogram of block energies in 0.1 dB bins, so it never rescans history
    and its cost stays bounded. Incomplete windows and all-silent input read "—".
  - Channel mapping is the same offline and live. Mono is duplicated to two channels, so it
    reads as a centred stereo signal. Stereo stays stereo.
- **Matching:**
  - The reference's integrated loudness is that of the whole file, or of its loop region when
    a loop is set. The panel labels which.
  - Match captures the mix's gated integrated loudness over 10 s of song playback, then holds.
    Re-match repeats. A capture with no gated blocks (silence) or interrupted by Stop is
    invalid. The previous match is kept and the reason shown.
  - Applied level: `appliedDb = min(6, matchDb + manualDb)`, with `matchDb = mix − reference`
    and a manual trim of −12 to +12 dB. Changes ramp over 50 ms, linear in gain and retargeted
    from the current value.
- **Comparison** (a "dubtracker-meter" AudioWorklet on each tap, sharing one FFT pipeline):
  - Over 3 s windows: a Hann FFT of 4096 frames with a hop of 2048. The L and R spectra give mid
    `M = (L + R)/2` and side `S = (L − R)/2` by linearity.
  - Band level: unweighted stereo power per band (20-60, 60-120, 120-250, 250-600, 600-1500,
    1500-4000 and 4000-11000 Hz), relative to the total from 20 Hz to 11 kHz, in dB.
  - Crest factor: the sample peak of `max(|L|, |R|)` against the stereo RMS.
  - Side/mid: `10 log10(Pside / Pmid)` in three bands (below 150 Hz, 150 Hz to 1 kHz, and 1 to
    11 kHz). It reads "mono" when side is 0, and is capped at +40 dB when mid is 0.
  - Each meter posts a summary about 10 times a second. Budget: p99 time per 128-frame
    quantum under 10% of the quantum on the reference machine, measured on the processor class
    in Node, and no dropouts in a 60 s smoke run.
- **UI:** a Reference tab with load, a waveform overview with cue and loop marks, play and stop,
  Mix/Reference/Both, Match/Re-match, manual trim, loudness readouts (momentary, short-term,
  integrated and applied trim) and the comparison table.
- **Tests:**
  - Loudness, on EBU Tech 3341 synthetic cases built in the test:
    - A 1 kHz stereo sine at −23 dBFS reads −23.0 LUFS, and at −33 dBFS −33.0, within 0.1 LU.
    - At −20 dBFS: −20.0 in stereo, −23.0 on one channel.
    - The gating cases with 20 s at −26, 20 s at −20 and 20 s at −26 dBFS read −23.0.
    - Coefficients at 44.1, 48 and 96 kHz, with 48 kHz matching the published table.
    - Silence reads "—". Chunk boundaries do not change results. The worker and worklet paths
      agree to 0.01 LU.
  - Matching: the arithmetic, the cap, invalid captures, Re-match, and Hold across a breakdown.
  - Analyser: band levels and side/mid on synthetic signals (an anti-phase pair reads side ≫
    mid, a mono signal reads "mono"), and crest factor on a sine (3.01 dB) and on an impulse
    between polls.
  - Crossfades in an OfflineAudioContext (smoke): a constant input gives the expected envelope,
    with endpoints within one sample, and rapid switches stay continuous.
  - Smoke: load a generated reference, switch states, Match while the demo plays, and check
    the trim against the known level difference within 0.5 dB after the 10 s capture. An export
    is byte-identical in the Mix and Reference states.

### 20.19 Status: slice 7 done, reference A/B panel (15 November 2026)

- **Scope:** web only. The blob, ABI, status and exports are unchanged, and Codex had no engine
  work in this slice.
- **Loudness** (`audio/loudness.ts`): BS.1770-4 as frozen. The K-weighting is derived per rate
  and matches the published 48 kHz table to 1e-6. The EBU Tech 3341 cases read within 0.1 LU at
  44.1, 48 and 96 kHz. Mono is counted as duplicated stereo, offline and live.
- **Comparison** (`audio/analysis.ts`, `audio/meterCore.ts`, `audio/meter.worklet.ts`):
  - One packed L/R FFT per 2048-frame hop gives band levels and side/mid by linearity.
  - Crest factor uses the peak of every sample, so an impulse between polls is caught.
  - The meter's whole path per 128-frame quantum costs 137 µs at p99 against the 267 µs budget.
    That covers loudness, analysis, an active capture, and summaries cloned for posting.
- **Monitor** (`app/monitor.ts`, `app/match.ts`, `audio/ramp.ts`):
  - **Graph:** the engine no longer connects to the destination itself. The graph is as frozen.
    If the meter worklet fails to load, the mix goes straight to the speakers.
  - **Ramps:** every gain change goes through `retarget`. It uses `cancelAndHoldAtTime` mid-ramp,
    and an explicit value when idle, because Chrome inserts no hold on an idle param.
  - **Decodes:** one runs at a time, and the newest request wins. A restart reuses the buffer at
    the same rate, and decodes again (keeping cue, loop and match) otherwise. A crash detaches
    the graph.
  - **Loop loudness:** the loop region's loudness is measured exactly in the worker for each
    loop.
  - **Captures:** a capture is tied to the play generation, so a result that arrives after Stop
    or a new play is refused.
- **Panel** (`ui/referencePanel.ts`): a Reference tab with every control and reading updated in
  place. It rebuilds only when audio starts.
- **Tests:** 121 TypeScript tests. Smoke results:
  - **Loading:** a 7-minute reference loaded while the demo played took 1.2 s. The longest gap
    in the status stream was 46 ms.
  - **Matching:** the 10 s capture agrees with an independent recorder over the same frames to
    1e-14 dB. The applied trim is within 0.05 dB of the level difference measured in Node.
  - **Continuity:** over a separate 60 s with mix and reference both playing, the longest status
    gap was 52 ms and the output clock drifted 1 ms. A headless run cannot hear dropouts, so these stand
    in for that check.
  - **Level:** the reference heard alone on the bus reads the matched loudness within 0.05 dB.
  - **Edge cases:**
    - A loop over a silent region reads silent.
    - Three rapid loads decode twice, one at a time, and the last file wins.
    - A restart keeps the buffer and loop.
  - **Crossfades:** offline crossfades stay within one ramp step per sample, with endpoints
    within one sample.
  - **Exports:** an export is byte-identical in the Mix and Reference states.
- **Cross-review:** Codex found eight defects in the first build, all fixed:
  - concurrent decodes
  - restart and crash guards
  - a capture accepted after Stop
  - an unrecorded fade-in
  - loop loudness rounded outward to 100 ms hops
  - controls left stale while one had focus
  - a smoke check that compared the capture with itself, with no 60 s run
  - a budget test that timed only the analysis

  Its confirming review found two more, also fixed. The trim thumb went stale after a
  double-click reset, and the 60 s window overlapped the load and the capture.

### 20.23 Reference-track tools, skill and workflow (16 November 2026)

- **Tools:** the analysis scripts from §20.5 to §20.22 are now in `tools/analysis/` (Python with
  numpy, run with `python3 -I`), with a README giving each script's arguments. Constants that
  were specific to ps1 are now arguments.
  - `separate.sh` decodes a track, splits it with Demucs and writes the mix and each stem as
    22.05 kHz stereo float32. It took 37 s for ld1 on the RTX 5070 Ti.
  - `demo-stem.ts` mutes all but chosen channels of a demo, for isolated stem renders.
- **Setup:** `scripts/init.sh --analysis` installs the tools. It checks for ffmpeg and numpy,
  installs uv after asking, and creates the separation environment in `~/.cache/dub-techno-sep`
  (or `$DUBTRACKER_SEP_ENV`), with CUDA PyTorch when an NVIDIA GPU is present and the CPU build
  otherwise. Demucs is installed without its pinned torchaudio, because `separate.py` reads and
  writes audio itself.
- **Skill:** `.claude/skills/track-from-reference/SKILL.md` gives the method (separate first,
  then tempo, arrangement, harmony and melody on the other stem, sounds on each stem, build,
  compare stem to stem, finish) and the lessons from Undertow and Low Drift.
- **Workflow:** `.claude/workflows/track-from-reference.js` runs the method with up to ten
  agents:
  - one to prepare (separation, tempo, sections)
  - three analysts in parallel (harmony and melody, drums and bass, arrangement and balance)
  - one builder
  - a measured comparison, then up to two rounds of fix and re-measure
  It takes `{reference, key, name?, notes?}`, never commits, and returns the final gaps.
- **Ignored:** `*.f32` and `__pycache__/` are now in `.gitignore`.
