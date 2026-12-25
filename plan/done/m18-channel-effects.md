# M18: channel effects

§33. A milestone spec. Built and merged. The CPU check it still needs is in
`../pending/open-items.md` (§25.3). Section numbers continue
from the original single `PLAN.md` (see the index in `../../PLAN.md`).

## 33. M18: channel effects (frozen 28 November 2026, accepted 29 November 2026)

The M17 tuning passes proposed four engine ideas (§25.1). The user asked for them on 28 November
2026, built so that the interface lets people tailor effects in a friendly and extensible way.

Until now, each new sound control became one more fixed channel param. The channel uses 26 of
its 32 param slots, and the Channel panel lists each param by hand. That cannot grow much
further. M18 adds an **insert chain** to every channel instead: a few slots, each holding an
effect of a type that the contract defines with its params. The engine processes a type, and the
interface builds its controls from the contract. A later effect type needs a contract entry, its
DSP and its labels, and no new panel code (§33.3).

The four ideas map onto M18 as follows:

| Idea (§25.1) | M18 item | Why this form |
| --- | --- | --- |
| A second bell per channel | The `eq` insert type (§33.1.2) | Up to four more bands of any shape, on any channel |
| A width limited to the low band | Channel 26 `widthTopHz` (§33.1.3) | The widener works on the post-pan mid (§27.4), so it stays part of the fixed strip |
| A saw-down LFO | LFO shapes 3 to 5 (§33.1.4) | Shapes are an enum, so this is three new values |
| A chord for B3 E4 G4 B4 E5 | Song chords (§33.1.5) | All 16 chord values are used. 16 chords per song, chosen by a cell flag, cost no cell space |

Codex reviewed the draft (`engine/M18_SPEC_REVIEW.md`), answered §33.2 and proposed a frozen
form. §33.5 freezes it, with one change for the interface. Where §33.1 and §33.5 differ, §33.5
holds. Song version 17, `since: 17`.

### 33.1 Draft spec (as reviewed)

#### 33.1.1 The insert chain

- **Slots:** each channel has 4 insert slots (`limits.insertSlots`). The strip processes them in
  slot order, after its built-in stages and before the fader:
  `high-pass → filter → drive → bell → insert 1 → … → insert 4 → volume → width → fader and pan → sends`.
  Throws keep their current place (pre-filter and pre-fader).
- **Slot record:** a type (`insertTypes`, 0 = empty) and 15 params, indices 0 to 14.
  - Params 0 and 1 are common to every type, as `instrumentCommonParams` are:
    - 0 `on`: toggle, default 1. A change crossfades between the dry and processed signal over
      10 ms, so it does not click.
    - 1 `mix`: 0 to 1, default 1, lin, `smoothMs` 20. Output = dry + mix × (wet − dry).
  - Type params start at index 2.
  - At `on` 1 and `mix` 1 the output is the effect's output, bit for bit. At `on` 0, once the
    fade ends, the output is the input, bit for bit, and the effect costs nothing.
- **Contract:** `insertCommonParams` and `insertTypes`, shaped like `instrumentCommonParams` and
  `instrumentTypes`: each type has `id`, `key`, `doc`, `since` and `params` (index, key, min,
  max, default, curve, unit, `smoothMs`). An enum param also lists its value keys, so the
  interface can name them without code.
- **Param IDs:** a new bank, `id = 8192 + (channel × 4 + slot) × 16 + paramIndex`, so 8192 to
  12287 for 64 channels. Every insert param is a lane, macro, MIDI and live-override target, as
  channel params are. The type is not a param, so it cannot be automated.
- **Blob version 17:** after the N channel records, N × 4 insert records of 64 bytes (a u32 type,
  then 15 f32 params). Unused param slots are 0.0. A type-0 record must be all zero.
- **Lanes:** a lane whose target is in an empty slot, or at an index that the slot's type does
  not use, is invalid (`badLane`). The interface removes such lanes when it empties a slot or
  changes its type.
- **State:** insert state is part of the strip. The idle-strip rule, note chase, preroll and
  stop treat it as they treat the bell's state.
- **Cost:** an empty slot costs nothing. Songs of versions 1 to 16 have no inserts.

#### 33.1.2 Insert type 1, `eq`

One filter band. A channel with four `eq` inserts has a five-band EQ with the built-in bell.

| Index | Key | Range | Default | Curve | Notes |
| --- | --- | --- | --- | --- | --- |
| 2 | `shape` | 0 to 5 | 0 | enum | `bell`, `lowShelf`, `highShelf`, `highPass`, `lowPass`, `notch` |
| 3 | `hz` | 20 to 20000 Hz | 1000 | exp | Limited to 0.45 × the sample rate |
| 4 | `db` | -24 to 24 dB | 0 | bipolar | Bell and shelves only |
| 5 | `q` | 0.3 to 12 | 0.707 | exp | Shelves read it as the shelf slope |
| 6 | `slope` | 0 to 1 | 0 | enum | `12`, `24` dB per octave, high-pass and low-pass only |

- **Formulas:** RBJ cookbook biquads, with coefficients refreshed on the 16-sample control grid,
  as the channel bell does. `slope` 24 cascades two identical sections.
- **Smoothing:** `hz`, `db` and `q` smooth over 30 ms, as `eqHz`, `eqDb` and `eqQ` do.
- **Acceptance (engine):** on white noise at 48 kHz:
  - a bell at 933 Hz, -9 dB, Q 5 matches the M17 channel bell at the same settings within
    0.05 dB from 40 Hz to 16 kHz
  - a low shelf and a high shelf at ±12 dB measure ±6 ± 0.2 dB at `hz`
  - a high-pass and a low-pass at Q 0.707, slope 12, measure -3 ± 0.2 dB at `hz`, and at slope
    24 measure -6 ± 0.3 dB at `hz` and twice the 12 dB slope an octave beyond
  - a notch at Q 2 is at least 30 dB down at `hz`
- **Acceptance (tuning, Claude):** Halflight's sub 6th at -35 ± 1 dB, while its 3rd stays at
  -16 ± 1 dB and the rest of the series moves 1 dB at most (§25.1).

#### 33.1.3 Width's upper edge (channel 26 `widthTopHz`)

- 100 to 20000 Hz, default 20000, exp, `smoothMs` 20, `since: 17`, legacy 20000, automatable.
- A 12 dB/oct low-pass on the added side, after the `widthHz` high-pass, at
  `min(widthTopHz, 0.45 × sr)`. The added side then covers the band from `widthHz` to
  `widthTopHz`.
- At 20000 the low-pass is bypassed, and the strip is bit for bit the M17 strip.
- **Acceptance (engine):** with `width` 1, `widthHz` 100 and `widthTopHz` 150 on a centred mono
  source, side over mid is within 3 dB of the M17 width at 100 Hz, and at least 12 dB lower at
  600 Hz.
- **Acceptance (tuning, Claude):** Undertow's side/mid below 150 Hz at -23.6 ± 1 dB in bars
  89-168, with 150 Hz-1 kHz within 1 dB of ps1 (§25.1).

#### 33.1.4 LFO shapes 3 to 5

- `lfoShapes` gains 3 `sawDown`, 4 `sawUp` and 5 `square`. Channel `lfoShape` max becomes 5.
- For a cycle phase p from 0 to 1 (the song position when synced, the running phase when free):
  `sawDown` = 1 − 2p, `sawUp` = 2p − 1, `square` = 1 below p 0.5 and −1 from 0.5.
- The jumps are smoothed over 1 ms, so they do not click. Codex chooses the smoothing.
- Depth, targets and phase work as for the existing shapes.
- **Acceptance (engine):** a synced 1/16 `sawDown` on volume gives four levels per 16th, one per
  64th, that follow 1 − 2p within 0.2 dB, and the jump settles within 1.5 ms.
- **Acceptance (tuning, Claude):** Halflight's exact sub, bars 82-129, demodulated at 38.89 Hz
  per 64th of a beat, within 1 dB of p1's 0, -1.2, -3.1 and -5.2 dB per 16th, with the ±14.9 Hz
  sidebands within 3 dB of -24 and -21 dB, and the 38.89 Hz line kept (§25.1).

#### 33.1.5 Song chords

- A song holds up to 16 chords of its own (`limits.songChords`). Each has 1 to 6 distinct
  intervals from -24 to +48 semitones from the cell's note, stored in ascending order. Its name
  is kept in the song file only.
- **Cell flag bit 1 (`songChord`):** when set, bits 0-3 of the chord byte select song chord 0 to
  15 instead of a built-in type. Inversion, spread and drop apply as for built-in chords
  (`$chordVoicing`). With the flag clear, the chord byte means what it does now.
- A cell that selects an unused song chord plays its note alone. A deleted chord then cannot
  stop a song from loading.
- **Blob version 17:** a section of 16 records of 8 bytes: a u8 count (0 = unused, 1 to 6), six
  i8 intervals (unused ones 0), and a reserved u8 0. Codex places it.
- **Acceptance:** song chord [0, 5, 8, 12, 17] on B3 plays B3 E4 G4 B4 E5, one voice a note. With
  drop it plays B3 E4 E4 G4 B4, as a built-in chord with the same intervals would. Versions 1 to
  16 reject flag bit 1 as now (`badCell`).

#### 33.1.6 Metadata

- `blobVersion` 17, `acceptedVersions` 1 to 17. ABI 6 and status 7 unchanged, unless the review
  shows a need.
- Versions 1 to 16 decode with no inserts, `widthTopHz` 20000 and no song chords.

### 33.2 Questions for the review

1. **Chain position:** can the inserts sit between the bell and the volume gain in the per-side
   strip loop, including the drive-oversampling path and the idle-strip rule, without changing
   any legacy arithmetic?
2. **Slot count and record:** are 4 slots and 15 params right? Give the memory and worst-case
   CPU at 64 channels with every slot an `eq` at slope 24, and say how you estimated them.
3. **`on` and `mix`:** confirm the bit-exact ends (effect output at 1 and 1, input at 0 after the
   fade), and give the crossfade's exact form.
4. **`eq`:** confirm the shapes and the slope-24 definition, or propose better ones. Should the
   built-in bell and the `eq` bell share code?
5. **LFO jumps:** the 1 ms smoothing, and how it interacts with the synced LFO's phase and
   `lfoPhase`.
6. **Song chords:** the section's position, the interval range, and the drop acceptance list.
7. **Lanes on empty slots:** reject at load (`badLane`) or ignore? Rejecting keeps songs exact,
   and the interface keeps them valid.
8. **Upload size:** the worst-case blob with 64 channels, 4 inserts each, full patterns, lanes
   and song chords against `uploadCapacity` (4 MiB, §30).
9. **`widthTopHz`:** the exact bypass at 20000, and the smoothing of its low-pass.
10. **Future types:** does the slot record leave room for effects with state, such as a
    compressor, a chorus or a bit crusher, without another format change? Name anything the
    record or the chain would need.

### 33.3 Web side (Claude)

The interface treats an effect as data. Every control below comes from the contract, so a new
effect type appears in the interface without new panel code.

- **The chain in the Channel panel:** an "Effects" section shows the channel's signal path in
  order, as a list of cards:
  - **Built-in stages** (high-pass, filter, drive, bell, width) are fixed cards. They cannot be
    moved or removed. Each one shows a one-line summary, or "off" at its neutral value, and opens
    on a click.
  - **Insert cards** show the type name, an on switch, mix, move up, move down and remove, and
    the type's controls.
- **Adding an effect:** a "+ Effect" button lists the insert types with their one-line `doc`.
  It is disabled when all 4 slots are full.
- **Controls from the contract:** each card builds its controls from `INSERT_TYPES` in
  `contract.gen.ts`: range, curve, unit and enum names. A small per-type table hides controls
  that a value makes irrelevant (for example `db` on a high-pass), as atmos does for its noise
  models.
- **EQ curve:** the Effects section draws the channel's combined EQ response (the built-in bell
  and every `eq` insert), computed in TypeScript from the same formulas.
- **Presets:** each effect type has factory and user presets, as instruments do. "Copy chain"
  and "Paste chain" copy all four slots between channels.
- **Automation:** insert params appear in the lane, macro and MIDI target pickers as, for
  example, "ch 3 · fx 2 eq · hz". Moving or removing a slot, or changing its type, remaps or
  removes the lanes, macro targets and MIDI bindings on that slot. If anything would be removed,
  the panel asks first, and undo restores it.
- **Perform panel:** insert params take live overrides, as channel params do.
- **LFO and width:** the shape picker gains the three new shapes. The width group gains "top",
  with a hint that the added side covers the band between "from" and "top".
- **Song chords:** the chord browser gains a "Song chords" section:
  - up to 16 chords, each with a name and its intervals, entered as numbers or by clicking keys
    on a two-octave keyboard
  - "Save as song chord" stores the chord under the cursor
  - choosing one writes the cell's chord byte and flag bit 1
  - the grid shows a song chord by its name
  - deleting a chord that cells use asks first, and offers another chord in its place
- **Japanese:** labels and docs for every new key. The i18n contract test already fails when a
  contract key has no label, so a new type cannot ship unlabelled.
- **Encoder:** version 17, the insert and song-chord sections, and `sanitiseSong` rules for
  both.

**To add an effect type later:**

1. Add it to `insertTypes` in `spec/contract.json` and run `npm run gen`.
2. Build its DSP in the engine (Codex).
3. Add its Japanese labels.
4. Optionally add a hidden-control rule and factory presets.

### 33.4 Compatibility and CPU

- **Goldens first:** before any change, capture the six demos as committed at the M18 start, and
  keep every M13 to M17 golden. Versions 1 to 16 and the demos render bit for bit as before.
- **CPU:** the new paths cost nothing when unused (empty slots, `widthTopHz` 20000, the old LFO
  shapes, no song chords). In paired, alternating runs against M17 (`915024cc…`), the retained
  audio workloads must not be slower by more than 1% in median. Add workloads for one `eq` insert
  on 16 channels, four on 16 channels, one on 64 channels, `widthTopHz` below 20000 and `sawDown`.
  The §27.5 and §30.4 exceptions carry over. A full quiet-machine run is not part of this slice.

### 33.5 Frozen form (28 November 2026)

The review's parts 2 to 13 are the frozen form, with the changes below. The review gives the
exact formulas, layouts and gate workloads. This section lists the decisions that change the
draft, so that a reader does not need the review for them.

- **Chain position:** the inserts process the stereo pair after the bell and before the volume
  LFO, one call per stereo frame. A channel with no inserts keeps the old loop and its arithmetic
  (part 4).
- **IDs:** `insertId(ch, slot, i) = 8192 + 64 × ch + 16 × slot + i`, with i from 0 to 14. Index
  15 of every slot is invalid. IDs 4096 to 8191 are reserved (part 2).
- **Blob version 17:** the inserts follow the channel records, and a fixed 128-byte song-chord
  section follows the instruments, before the orders. The largest blob is 3,847,492 bytes, under
  the 4 MiB upload buffer (part 3).
- **`on` and `mix`:** `on` is a step-automated toggle with a linear fade of exactly
  `ceil(0.010 × sr)` samples. `mix` smooths over 20 ms. Both ends are exact branches. At `mix` 0
  the effect still runs, so its state stays warm. A slot that is off clears its state once the
  fade ends and then costs nothing (part 4).
- **`eq`:** the existing TPT state-variable filters, with the built-in bell's code shared.
  Shelves get their own `shelfSlope` (index 7, 0.1 to 1, default 1), because a Q above 1 makes
  the shelf coefficients invalid. Slope 24 is two identical sections, and the interface labels
  it "24 dB/oct, cascaded". A shape or slope change crossfades between two prepared paths
  (part 5).
- **`widthTopHz`:** 20000 means off, exactly, at every sample rate. Switching the low-pass in or
  out fades over 20 ms (part 6).
- **LFO shapes:** a jump is corrected over `ceil(0.001 × sr)` samples on the output waveform. The
  volume mapping is unchanged: gain = 1 − depth × (1 − wave) / 2. Old `lfoShape` lane points must
  be re-encoded from the 0 to 2 range to 0 to 5, in the engine and in the web loader, as was done
  for `lfoTarget` in version 9 (parts 7 and 13).
- **Song chords:** the cell's flag bit 1 selects song chord 0 to 15. The scheduled hit carries
  the chord's intervals, so ratchets, chase and queued rows are not affected by a later table
  edit. Previews pass bit 8 of the u32 chord argument. ABI 6 and status 7 are unchanged
  (part 8).
- **Lanes:** a lane on an empty slot, on index 15 or on an index that the slot's type does not
  define is `badLane`, in both lane scopes. Hidden but defined params stay valid targets
  (part 9).
- **Contract metadata:** enum options carry `{id, key}`, and a param can carry a declarative
  `visibleWhen` (`{param, in}`), so the interface hides controls without per-type code
  (part 2).
- **Future types:** a new type gets a new type ID with `since` 17 and needs no format change.
  An older engine rejects an unknown type with `badEnum`. A type's schema is frozen when it is
  added (part 10).

**One change to the review, for the interface:** the review made adding, removing, retyping and
reordering slots a structural edit that needs a stopped engine and a replace load. Effects are
added and moved while music plays, so M18 allows these as edit loads instead:

- A slot whose type changes, including to or from empty, starts with cleared state. It fades in
  over the `on` fade, as if switched on, and the old effect is not heard after the edit.
- A slot that keeps its type keeps its state, and its params smooth to the new values. A reorder
  of two slots of the same type is therefore click-free, though not state-preserving.
- The whole song is still validated before it applies, so lanes must match the new types in the
  same load. The interface sends the remapped song in one edit.
- If Codex finds this unsafe or too costly, the report says why, and the build falls back to the
  review's rule.

### 33.6 Status (29 November 2026): accepted with exceptions, CPU check pending

- **Built by Codex** in the worktree `~/.cache/dub-techno-sep/wt-m18` (branch `m18`), with the
  web side by Claude, and merged into main. Codex's report is `engine/M18_REPORT.md`, with round 1
  and "Round 2 — CPU".
- **Checked by Claude:** `cargo test --release` passes 424 tests, clippy with warnings denied is
  clean, the wasm matches Codex's (SHA-256 `0acc1830…`, 631,673 bytes), and the web and tools
  suites pass 179 tests. The six demos on main, including Salt Lantern after §31.7, render bit
  for bit as on M17 (`915024cc…`).
- **Features:** every DSP acceptance in the report's "DSP and functional acceptance" table
  passes. Examples:
  - The `eq` bell at 933 Hz, -9 dB and Q 5 gives -9.000 dB, and it matches the M17 bell sample
    for sample.
  - `widthTopHz` 150 leaves 100 Hz within 0.8 dB of bypass and cuts the added side at 600 Hz by
    24.1 dB.
  - `sawDown` at depth 0.6 matches 20·log10(1 − 0.6p) within 0.2 dB.
  - All 65,535 old `lfoShape` lane values keep their shape after re-encoding.
  - The largest blob is 3,847,492 bytes. The new storage is 425 KiB, and the callback makes no
    allocations.
- **CPU, round 2:** Codex profiled round 1 and cut the per-strip and control work. On the
  production wasm, one bell per channel now costs 1.6 µs a block at width 0 (3.9 in round 1),
  and four bells cost 1.0 µs each (2.7). The final run made 4,018 observations at one-minute
  loads of 3 to 35:
  - **Old songs against M17:** the median of the 189 retained workloads is 1.006, with ratios
    from 0.91 to 1.09. 69 workloads are above 1.01. The lanes family has a median of 1.013 (23
    of 36 above 1.01), tails 1.025 and the M17 set 1.025. Round 1 measured 1.028 in the same
    runs.
  - **New workloads:** all 124 produce the same PCM in rounds 1 and 2. 13 of 111 miss the 950 µs
    mean at 48 kHz, all heavy cases: four 24 dB bands on 64 channels with 32 voices, Hz and Q
    lane sweeps, slot transitions and tails on all 64 channels. 4 of 12 miss the 96 kHz peak.
  - **Service and starts:** 4 of 24 service peaks miss at 96 kHz with 64 channels, 6 of 12
    prefix peaks miss with 32 voices, and all 8 preroll peaks miss. The preroll peaks reach 70 ms
    in some runs and not others, which reads as scheduler stalls.
  - **Padding:** `padding/true/B16` costs 117 µs more at 64 channels than at 16, against a
    25 µs budget. The same workload measures 0.97 against M17, so M18 did not add the cost.
- **Accepted:** the user accepted M18 with these exceptions on 29 November 2026. The relative
  misses and every absolute gate move to the quiet-machine run (§25.3).
