# M16: up to 64 channels

§30. A milestone spec. Built and merged. The CPU check it still needs is in
`../pending/open-items.md` (§25.3). Section numbers
continue from the original single `PLAN.md` (see the index in `../../PLAN.md`).

## 30. M16: up to 64 channels (frozen 27 November, accepted 28 November 2026)

The user asked for up to 64 channels (27 November 2026). M14 gave 64 automation lanes, and the
channel count stayed at 16 (`limits.channels`). Undertow, Low Drift and Halflight use all 16.
More channels are a user requirement, not the fix for a measured gap: the gaps that once
waited for a free channel are now tuning items (§25.4). Claude drafted, Codex reviewed, and the
spec is frozen (30.3). Codex builds the engine and Claude the web side, as in M13 and M14. Song version 15
(after M15's 14), `since: 15`.

### 30.1 Draft

- **Count per song.** A song declares its channel count N, from 1 to 64, in the header's
  existing `channels` byte. Cells are stored in rows of N, as versions 1 to 6 store rows of 8.
  Versions 7 to 14 decode as N = 16 and render bit for bit as before. A new song starts with 16,
  and the user adds or removes channels.
- **Sizes.** A full pattern at N = 64 is 64 × 64 × 12 = 49,152 bytes, and 64 patterns are
  3.1 MB, more than the 2,097,152-byte `uploadCapacity`. A proposal: patterns of N channels as
  now, with `uploadCapacity` raised to fit 64 patterns at N = 64 plus the M14 lanes. Sparse
  patterns (only channels with content) are the alternative. Storage is still allocated at
  start-up for the maximum.
- **Channel parameters.** The section holds N records of 32 params. Every offset after it
  follows from N.
- **Parameter IDs.** Channel IDs are `256 + slot × 32 + index`. At 64 channels that runs into
  the instrument range at 1024. A proposal: channels 0 to 15 keep their IDs, so lane targets,
  macros and saved songs keep working, and channels 16 to 63 take a new base after the
  instruments (for example `2048 + (slot − 16) × 32 + index`).
- **Voices.** `maxVoices` stays 32 unless Codex's review says otherwise. Voice stealing is
  global, as now. A song with 64 busy channels steals more, and the user hears that.
- **Status.** `channelPeak0` has 16 words and `trigBits` one u32. Both grow to 64 channels, so
  the status layout and `statusVersion` change. The ABI changes only if the status buffer's
  size or the exports must.
- **Everything indexed by channel** follows N: the duck source, mute and solo, channel LFOs,
  throws, sends, width, the note chase and preroll, macros and lane targets. Codex lists any
  fixed 16 in the engine.
- **CPU.** Channel strips cost CPU per sample. A strip with no voices, no tails and settled
  filters should cost almost nothing, so a song pays for the channels it uses. The gates stay:
  950 µs audio mean, 900 µs preparation peak, 100 ms for an 8191-row preparation, and preroll
  under 2 ms and 1 ms at 48 and 96 kHz. New workloads cover 64 channels with 16 busy, 64 with
  32 busy at the voice limit, and 64 with all busy as a stress case.
- **Web (Claude).** The model's channel count, the encoder and parser, legacy conversion, the
  pattern grid (it scrolls already in the horizontal layout), the mixer, keyboard movement,
  adding and removing channels, meters, generators and the demos. `padChannels` pads to the
  song's count.

### 30.2 Questions for Codex's review

- Where the engine assumes 16 channels or a u16 mask over channels, and the cost of each.
- The channel ID scheme: whether to keep channels 0 to 15 at their IDs, and the new base.
- Dense patterns of N channels against sparse patterns, and the `uploadCapacity` each needs.
- Whether `maxVoices` 32 is enough at 64 channels, and the CPU cost of raising it.
- How to make an idle channel strip cheap and still exact: when a strip may skip work, and how
  it resumes without a click.
- The status layout for 64 meters and trigger bits, and whether the ABI must change.
- The gate workloads in 30.1, and which of them must pass on this machine, given the
  exceptions accepted in §27.5.
- Compatibility: versions 1 to 14 render bit for bit as before.

### 30.3 Review and frozen spec

Codex's review is in `engine/M16_SPEC_REVIEW.md`. Claude accepted every change in it, and its
sections 1 to 8 are the frozen form of 30.1. Where 30.1 and the review differ, the review holds.
The main decisions:

- **Counts and IDs:** song version 15, N from 1 to 64 in header byte 12, 16 for a new song.
  Channels 0 to 15 keep IDs 256 to 767, and channels 16 to 63 take 2048 to 3583 (stride 32,
  `since: 15`). One generated codec encodes and decodes IDs everywhere.
- **Blob:** dense rows of N channels. The largest version 15 blob is 3,830,980 bytes, and
  `uploadCapacity` becomes 4,194,304. Sparse patterns save nothing at the worst case.
- **Voices:** 32 voices and 32 steal fades, unchanged. 64 channels are for arrangement, not a
  promise of 64 notes at once. The event queue grows to 1024 entries, with a logical capacity
  of 256 for versions 1 to 14 and `max(256, 16·N)` for version 15.
- **Idle strips:** a strip skips DSP only when its inputs and every history are exactly zero.
  Its controls, LFOs and random draws keep advancing, so waking is exact and click-free.
  Channels 16 to 63 get their own random streams, so old songs keep theirs.
- **Status and ABI:** ABI 6 and status 7, 98 words: 64 meters, two trigger words and the
  channel count. The export signatures are unchanged.
- **Duck source:** 0 to 64, with 64 meaning none. Old songs' "none" (8 or 16) migrates to 64 in
  base values, lane points and macros.
- **Structural edits:** a change of channel count needs a replace load. Removing a channel in the
  web app compacts the patterns, settings, lanes, macros and bindings as one undoable edit.
- **Compatibility:** versions 1 to 14 render bit for bit as before. Goldens are captured from
  the accepted M15 engine before any change.
- **CPU:** the gate matrix in the review's section 8. Every ordinary case with 16 or 32 busy
  channels must pass on this machine. Only the 64-busy overload row is diagnostic. The five
  exceptions of §27.5 carry over unchanged and do not extend to the new workloads.
- **Order:** Codex builds M16 on the accepted M15 result, then Claude the web side (§7 of the
  review for the structural edits).

### 30.4 Status (28 November 2026): accepted with exceptions, quiet-machine run pending

- **Built** in the worktree `~/.cache/dub-techno-sep/wt-m16` (branch `m16`), then merged into
  main. Codex built the engine in four rounds (`engine/M16_REPORT.md`, one section a round).
  Claude made the contract and generator changes, and an agent working for Claude the web side.
- **Checked by Claude** after round 4, in the worktree and on merged main:
  - `cargo test --release` passes 390 tests, and clippy with warnings denied is clean.
  - The wasm Claude built matches Codex's (SHA-256 `e6f118d9…`).
  - The web and tools suites pass 165 tests on merged main. `gen-contract.ts --check` passes.
  - All five demos render byte for byte the same on M16 as on M15 (44.1 kHz WAV).
- **Web side:**
  - A pattern row is N cells wide, the same in memory, JSON and the blob.
  - The version 15 encoder writes the same bytes as version 14 for N = 16, apart from the
    version and a duck source of "none" (64 in place of 16).
  - The Mixer has "+ Channel" and "Remove channel". A removal compacts the cells, ghosts,
    settings, lanes, macros, MIDI bindings and duck selectors as one undo step, and a count
    change reaches the engine as a replace load. Both are blocked while playing.
  - The undo history also has a size limit, about 256 MB of song JSON, keeping at least the
    newest 10 steps.
- **CPU, passing:** all 47 retained workloads against M15 in paired runs (median about 3%
  faster), the padding budget for normal playback (N64 against N16 with 16 busy within
  0.5 µs), rows and tails, and most expanded lane and service cases.
- **Accepted exceptions.** The user accepted M16 on 28 November 2026 with these recorded:

  | Gate | Measured (round 4) | Limit |
  | --- | --- | --- |
  | Expanded mid-song start, 16 or 32 busy, all 16 cases (peak) | 1.8 to 12.8 ms | 2 ms at 48 kHz, 1 ms at 96 kHz |
  | Expanded lanes, 32 busy, 128 moving exponential lanes (mean) | 961 to 1176 µs | 950 µs |
  | Maximum-blob and count-change service at 96 kHz (peak) | 1448 to 2483 µs | 1333 µs |
  | Scheduled prefix with chase, 16 or 32 busy (peak) | 1163 to 1793 µs | 900 µs |

  - The mid-song start peaks come from the hidden pre-roll, which renders up to 256 frames per
    callback at 48 kHz, of a workload that costs about 950 µs per 128 frames (128 moving lanes,
    full effects, width 2). Exact replays show the same cost at N16 and N64.
  - Round 4 ran at loads of 4 to 10, and its inventory has 75 failing rows, against 39 in
    round 3 at loads of 1 to 2. The extra rows are absolute limits on retained workloads
    whose paired comparison against M15 passes. The five §27.5 exceptions carry over.
- **Still to do:**
  - Rerun the M13 to M16 gates on a quiet machine (§25.3).
  - Use more than 16 channels in a demo, where a gap needs it.
