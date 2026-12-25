# M19: up to 64 instrument slots

§34. A milestone spec. Built and merged. The CPU check it still needs is in
`../pending/open-items.md` (§25.3). Section numbers
continue from the original single `PLAN.md` (see the index in `../../PLAN.md`).

## 34. M19: up to 64 instrument slots (frozen, 29 November 2026)

The user asked why the demos stop at 16 instruments (29 November 2026). The limit is the
engine's: `limits.instrumentSlots` is 16, a song stores exactly 16 instrument records, and a
cell's instrument field is defined as 1 to 16. Salt Lantern uses all 16. Its riff 1 pass (§31.7)
needed a second tuning for one part, and the only way to free a slot was to move the low synth
onto riff 2's instrument. M16 raised the channels to 64, and this slice does the same for
instruments. It was first written as M18 (§33). It became M19 (§34) on 29 November 2026, when the
unmerged channel-effects milestone, which already held the name M18, §33 and song version 17,
was found. Channel effects lands first. Claude drafts, Codex reviews, then the spec is frozen. Codex builds the engine and
Claude the web side, as in M16. Song version 18 (after M18's 17), `since: 18`.

### 34.1 Draft

- **Count per song.** A song declares its instrument count M, from 1 to 64, in a header byte
  (byte 15, `reserved0` today, or another reserved field the review prefers). Versions 1 to 16
  decode as M = 16 and render bit for bit as before. A new song starts with 16 slots, and the
  user adds or removes slots.
- **Records.** The instrument section holds M records of `instrumentRecordSize` (256) bytes.
  Every offset after it follows from M, as the offsets after the channel parameters follow from
  N since M16.
- **Cells.** The cell's instrument byte is 0 (keep the channel's instrument) or 1 to M. A value
  above M is invalid in version 18.
- **Parameter IDs.** Instrument IDs are `1024 + (slot - 1) × 64 + index`, filling 1024 to 2047
  for slots 1 to 16. M16 put channels 16 to 63 at 2048 to 3583, and the web's MIDI macro
  bindings use 4096 to 4103. A proposal, as M16 did for channels: slots 1 to 16 keep their IDs,
  and slots 17 to 64 take a new bank above 4103, for example `8192 + (slot - 17) × 64 + index`
  (8192 to 11263), with generated `instrumentParamId` and `decodeInstrumentParamId` beside the
  channel codec.
- **What refers to a slot:** the cell instrument byte, the channel's `defaultInstrument`, live
  instrument edits and preset auditions, the note chase's saved instrument per channel, the
  voices' instrument reference, and the web's instrument list, presets and generators. Codex
  lists any fixed 16 in the engine.
- **Sizes.** 48 more records are 12,288 bytes per song. The largest version 18 blob is the
  largest version 16 blob plus 12,288 bytes. It fits the 4 MiB `uploadCapacity` if the review
  confirms the margin.
- **CPU.** An instrument is a parameter set, not a voice, so playback cost does not depend on M.
  Decoding and validating 64 records costs more on every load and edit. The gates stay as they
  are, with the accepted exceptions of §27.5, §30.4 and the CPU checks pending for M15 and M17.
  New cases: the largest version 18 blob in the load and edit service gate at 48 and 96 kHz,
  and M = 64 against M = 16 in ordinary playback and in a mid-song start (a padding comparison,
  as in M16).
- **Web (Claude).** The model's instrument count, the encoder and parser, the instrument list and
  editor, the cell's instrument field and its keyboard entry (two hex digits already reach 64),
  presets, generators, adding and removing slots, the Japanese strings and the tests. Removing
  slot k renumbers every cell, channel default and preset target that names a higher slot, as
  one undoable edit, as channel removal does since M16.

### 34.2 Questions for Codex's review

- Where the engine assumes 16 instrument slots, and the cost of each.
- The header field for M, and whether a count change needs a replace load, as a channel count
  change does.
- The instrument ID bank for slots 17 to 64, and whether live instrument edits and anything else
  use instrument IDs today.
- What happens to playing voices and to the note chase when a slot is removed or its type changes
  in an edit load.
- The largest version 18 blob and the `uploadCapacity` margin.
- The gate workloads in 34.1, and which must pass on this machine. The machine is loaded (the
  user runs Blender and Unreal Editor), so absolute gates wait for the quiet-machine run and
  paired A/B runs carry the relative checks.
- Compatibility: versions 1 to 16 render bit for bit as before.

### 34.3 Review and frozen spec

Codex's review is in `engine/M19_SPEC_REVIEW.md`. Claude accepted every change in it, and its
sections 1 to 7 are the frozen form of 34.1. Where 34.1 and the review differ, the review holds.
The review was written against M17. Its last section, "Re-check against merged M18", checks it
against the merged M18 and corrects it, and that section holds over sections 1 to 8. The main
decisions, as corrected:

- **Counts:** song version 18, M from 1 to 64 in header byte 15 (`instrumentCount`), 16 for a new
  song and for versions 1 to 17. N and M are independent. ABI 6, status 7 and the 4 MiB upload
  buffer are unchanged.
- **Layout:** M18's section order stays. The M instrument records of 256 bytes start at
  `I = 320 + 384N`, after the insert chains. The 128-byte song-chord table follows at
  `H = I + 256M`, and the orders at `H + 128`. The largest blob is 3,859,780 bytes (M18's
  3,847,492 plus 48 records), leaving 334,524 bytes of the upload buffer. Converting a version
  17 song to 18 with M = 16 changes only the version and byte 15.
- **Cells and defaults:** a version 18 cell's instrument is 0 or 1 to M, and a channel's
  `defaultInstrument` 1 to M. Older songs keep 1 to 16. The engine's cell-validation cache is
  keyed by version and M.
- **IDs:** slots 1 to 16 keep 1024 to 2047. Slots 17 to 64 take 12288 to 15359, as
  `12288 + 64 × (slot − 17) + index` (`since: 18`), because M18's inserts hold 8192 to 12287.
  Generated instrument codecs sit beside the channel ones. Instrument IDs stay outside live
  control, lanes and macros, as now.
- **M18 behaviour stays:** the song-chord flag (cell byte 7, bit 1) and its version 17 gates,
  the insert IDs and lanes, the 6,208 internal targets, and the insert-free and idle-strip fast
  paths. A variable or large M must not send a song down the full processing path.
- **Load modes:** any change of N or M needs a replace load. Removing or reordering slots in the
  app is a structural edit, blocked while playing, as for channels. A same-count type change keeps
  the existing birth-kind voice behaviour.
- **Removing slot k:** references above k decrement. References to k itself, in cells and channel
  defaults, fall back to slot 1, and the removal dialog says so. It is one undoable edit.
- **Gates:** the review's section 6, as widened by the re-check. The baseline is the M18
  round 2 production wasm (`0acc1830…`). Every retained audio workload, including M18's new
  ones, against M18 within 1% in
  paired runs, M = 64 against M = 16 padding within 1% in playback and mid-song starts with exact
  PCM, high-slot and cache cases, and the largest-blob and count-change service at 48 and 96 kHz.
  The machine is loaded, so absolute limits wait for the quiet-machine run and the paired runs
  carry the relative checks. The exceptions of §27.5, §30.4 and §33.6 carry over unchanged, and
  M19's own results are reported apart from M18's open misses.
- **Compatibility:** versions 1 to 17 render bit for bit as before, against goldens captured from
  the accepted M18 engine before any change. All M13 to M18 fixtures and the six demos are kept.
- **Re-checked (29 November 2026):** Codex re-checked the review against the merged M18. Byte 15
  is still free. The ID bank, the layout, the largest blob and the baseline changed, as above.
  Claude checked the size sum, the header byte and the insert ID range against the source.

### 34.4 Status (29 November 2026): accepted with exceptions, CPU check pending

- **Built by Codex** in the worktree `~/.cache/dub-techno-sep/wt-m19` (branch `m19`), with the
  web side by Claude, and merged into main. Codex's report is `engine/M19_REPORT.md`.
- **Checked by Claude:** `cargo test --release` passes 440 tests, clippy with warnings denied is
  clean, the wasm matches Codex's (SHA-256 `2d919050…`, 632,901 bytes), and the web and tools
  suites pass 208 tests. The six demos render bit for bit as on M18 (`0acc1830…`), both as version
  17 and as version 18 songs. Claude has not read all of the interface code.
- **Checked by Codex:** 65 of 65 native and 65 of 65 wasm reference captures match, including the
  55 from M13 to M18. The callback makes no allocations after start-up. The caches add 448,896
  bytes, and the instrument records 24,576.
- **Removed slots:** the slot number is part of a voice's random seed, so a song whose slots are
  renumbered by a removal differs slightly in noise, phase and drift. The web test for it compares
  levels.
- **CPU:** Codex's runs were on a loaded machine, at one-minute loads of 3 to 90. M18 against
  itself moved by more than 1% in most families, and the report marks those too noisy to judge at
  1%, along with the padding and start comparisons.
  - **Against M18:** 88 ordinary cases of the 312 production audio cases are above 1.01, and 177
    miss an absolute limit at least once.
  - **64 slots against 16, with the same PCM:** 49 of 112 padding cases are above 1.01, as are 16
    of 24 start cases.
  - **Service:** 18 of 36 variants miss their peak. The largest 64-slot song takes 2,030 µs at
    96 kHz against 1,333 µs. The version 17 layout missed in the same run at 7,932 µs.
  - **Older prefix and preroll limits:** M18 misses them as often as M19.
- **Accepted:** the user accepted M19 with these exceptions on 29 November 2026. The relative
  misses and every absolute gate move to the quiet-machine run (§25.3).
