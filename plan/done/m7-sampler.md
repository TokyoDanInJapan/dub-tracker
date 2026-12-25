# M7: sampler instrument

§18. This is a record of implemented work. Section numbers are those of the original single
`PLAN.md`, so references such as §21.2 in code comments still apply. Gap lists here are as
measured on the date given. The current open items are in `../pending/open-items.md`.

## 18. M7 draft: sampler instrument (for review)

Goal: play one-shots and loops, such as the AADT pack, as a seventh instrument type, without
committing audio to git and without breaking any realtime guarantee.

### 18.1 Engine and contract (owner: Codex)

**Sample pool.**
- One preallocated pool of `samplePoolFloats` f32 values (draft: 16 Mi floats, which is 64 MiB,
  or about 3 minutes of stereo at 48 kHz). It is allocated in `dt_init`, and memory never grows.
- 64 sample slots. Each slot records offset, frames, channels (1 or 2) and source rate. Data
  is interleaved.
- Allocation is first-fit over the slot table, sorted by offset. Freeing a slot releases its range.

**ABI additions** (`abiVersion` becomes 2). None of them allocate, and none run inside `dt_process`:
- `dt_sample_alloc(slot, frames, channels, rate) -> i32` reserves space and returns the byte
  offset where the host writes the data. The slot becomes "loading", and voices that use it stop
  with the usual 2 ms steal fade. It returns a negative error if the slot, frames, channels or
  rate are invalid (`badSample`), or if there is no free range (`samplePoolFull`).
- `dt_sample_commit(slot) -> i32` marks the slot ready. The engine checks the data for
  non-finite values (`nonFiniteSample`).
- `dt_sample_free(slot)` stops its voices and releases the range.
- A slot that is empty or loading plays silence. Loading a song never changes the sample pool.

**Instrument type 7, `sampler`.** Common params plus:
- `sample` (enum 0..63), `rootNote` (0..127, default 60), `track` (toggle: follow the note
  pitch, or play at the root rate).
- `start` and `end` (0..1 of the sample), `reverse` (toggle).
- `loop` (enum 0 off, 1 forward, 2 ping-pong), `loopStart` and `loopEnd` (0..1), with a short
  crossfade at the loop point to avoid clicks.
- `syncBeats` (0..64, 0 off). When set, the region from `start` to `end` lasts exactly this many
  beats at the song tempo, by repitching. This lets the 110 BPM loops play at 118 BPM.
- `slices` (0..64, 0 off). When set, the region splits into equal slices, and `note − rootNote`
  picks one. Each slice plays at the root rate, and the slice length follows `syncBeats`.
- `filterCutoff`, `filterRes` (the stab's SVF), and `gain`.
- Interpolation: 4-point Hermite. A 1 ms fade-in at the start and a fade-out at the end
  prevent clicks.

**Contract additions:** `limits.sampleSlots`, `limits.samplePoolFloats`,
`limits.maxSampleRate`, errors `badSample`, `samplePoolFull` and `nonFiniteSample`, status word
26 `samplePoolUsed` (floats in use) and word 27 `samplesReady` (bitmask of slots 0 to 31; a
second word for 32 to 63).

### 18.2 Web (owner: Claude)

- **Library:** decoded samples live in IndexedDB, keyed by a content hash, with name, frames,
  rate and channels. File names supply defaults. `_F_` sets the root note, and `_110bpm` sets
  `syncBeats` from the duration.
- **Song references:** `song.samples` lists `{ slot, name, hash }`. Saved songs hold only the
  references. On load, the app finds each hash in the library and warns about any missing.
- **Upload:** the main thread decodes the file and transfers the Float32Array to the worklet.
  The worklet calls `dt_sample_alloc`, copies at most 64 Ki floats per `process` call so
  it never misses a deadline, then calls `dt_sample_commit`.
- **Samples panel:** drop files or a folder, audition, assign to a slot, and see the waveform
  with start, end and loop markers. The sampler instrument editor edits the params above.
- **Offline render and export:** `tools/render.ts` takes `--samples <dir>` and resolves names
  against it (a small WAV reader for PCM 16, 24 and float 32). The export worker gets the same
  sample data as the worklet.
- **Demo:** the demo stays synth-only, because samples cannot ship in git.
  `tools/make-sample-song.ts` builds a local song from the AADT pack, if `input/samples` exists.

### 18.3 Tests

- Engine: allocation, commit, free and reuse, with no memory growth. Pool full. Voices stop when a
  slot is reallocated. Hermite playback matches the reference within tolerance. `syncBeats`
  length at several tempos. Slices. Loop crossfade continuity. Partition invariance with samples.
- Web: name parsing, library round trip, chunked upload in the integration test against the
  real wasm, and a render that uses a generated test tone as a sample.

### 18.4 Frozen after Codex's review (14 November 2026)

These rules replace §18.1 wherever the two differ. The contract (`spec/contract.json`: `abi`,
`limits`, instrument type 7, `samplerLoopModes`, status words 26 to 30, errors −14 to −20) is
regenerated.

1. **Pool size at init.** `dt_init(sample_rate, sample_pool_floats)`. The default is 16 Mi floats
   (64 MiB), the maximum 64 Mi floats (256 MiB), and 0 disables samples. Allocation is checked
   and fallible (`badSamplePoolSize`, `outOfMemory`). Memory never grows after a successful init.
   Tests take their baseline after init and check buffer identity as well as length.
2. **Bounded uploads.** `alloc`, then sequential `write` chunks of at most 4096 floats from the
   upload buffer, then an O(1) `commit`. Every call returns an error code. A failed chunk
   advances nothing. A chunk with the wrong offset, a bad size or past the end returns
   `badSampleRange`. A call in the wrong phase, such as a write to a ready slot or a commit before
   every float is written, returns `badSampleState`. Sample rates
   run from 8 to 192 kHz, with 1 or 2 channels and at least one frame.
3. **Thread model.** One worklet owns the instance, and every call is serialised between
   `dt_process` calls. Message handlers only enqueue. Upload work is budgeted across the whole
   browser callback.
4. **Allocator.** Fixed metadata and an allocation-free offset index, with first fit. There is no
   compaction and nothing moves. A failed allocation leaves the slot and its voices unchanged.
   A replacement may reuse the slot's old range. Fragmentation counts as `samplePoolFull`.
5. **Freeing and replacing.** Before a range is reused, every voice that reads it, including
   steal tails, is detached and its last output faded to zero over `ceil(sr × 0.002)` frames,
   from preallocated residual state, keeping its routing. Slots carry generations. Stop, panic
   and song loads keep the pool. Panic clears residual tails.
6. **Queued hits.** A hit resolves its instrument's slot and readiness when it plays. An old queued
   hit can therefore play newly committed audio. Empty or loading slots produce no voice, and a
   commit never revives missed hits. Geometry and rate latch at trigger, which is an exception to
   §13's immediate instrument edits. Gain, envelope and filter still update live.
7. **Instrument params:** see the contract. Sustain defaults to 1. Instrument params cannot be
   automated.
8. **Regions.** Half-open frames `[a, b)` with `a = floor(start × N)` and `b = floor(end × N)`.
   `start ≥ end` plays nothing. Loop markers lie inside the region. Stereo shares one f64
   position, and mono plays on both sides. Hermite reads clamp to the region for one-shots, wrap
   in forward loops and mirror in ping-pong, and never read a neighbouring allocation. Reverse
   starts at `b − 1`.
9. **Rate.** Unsynced: `sourceRate / outputRate × 2^((tune + (track ? note − rootNote : 0)) / 12)`.
   Synced: `track` and `tune` are ignored, and the duration uses the straight beat length of the
   row that launched the note. Swing moves triggers but does not warp playback. A running voice
   keeps its launch rate. Continuous tempo-following is deferred.
10. **Slices.** `k = note − rootNote`, and a note out of range is silent. Slice boundaries are
    `a + floor(k × (b − a) / slices)`. A synced slice lasts `syncBeats / slices`. Slices with a
    loop are rejected for M7.
11. **Loop crossfade.** Forward loops use a linear overlap-add of `X` source frames, capped at half
    the loop, with an effective period of `L − X`. A synced loop makes that period last
    `syncBeats` and starts at the post-overlap phase. Ping-pong has period `2 × (L − 1)` and no
    crossfade. Loops shorter than two frames are rejected. Start and end fades are 1 ms,
    shorter for tiny regions.
12. **Cost.** Rates and filter coefficients are cached at trigger or on the 16-frame grid. Each
    stereo side has its own SVF. Benchmark 32 sampler voices plus 32 steal tails, with eight
    automation lanes, effects and an upload chunk.
13. **Versions.** `abiVersion` 2, `statusVersion` 2, `blobVersion` still 2. Status words 26 to 30
    survive `dt_status_ack`. The `sampleRejected` flag (16) accumulates until it is acknowledged.

### 18.5 Status: M7 sampler done (14 November 2026)

- **Engine (Codex):**
  - The sample pool is chosen at init, uploads arrive in bounded chunks, and allocation is first fit.
  - Voices and tails are detached with generations, and geometry latches when a note starts.
  - Hermite playback, sync, slices, loops with crossfade, ping-pong and reverse all work.
  - 82 Rust tests pass. The worst case (32 sampler voices, 32 tails, 8 lanes, effects and an
    upload) costs 700 µs per 128-frame block in wasm, about 26% of the budget at 48 kHz.
- **Web (Claude):**
  - The IndexedDB library, the WAV reader and file-name hints.
  - The upload queue in the worklet, the sample manager, and the Samples tab.
  - Sampler labels in the Instruments tab, export with samples, `render.ts --samples` and
    `make-sample-song.ts`.
  - 47 TypeScript tests and the browser smoke test pass.
- **Cross-review:**
  - Claude found a one-sample interpolation blip at loop entry, which is now fixed.
  - Codex found 14 web problems, all fixed. Four were lifecycle bugs: a blocked restart, stale
    audio from a missing replacement, uploads continuing across a song change, and leaked
    reservations.
- **Proof:** a 4:45 song built from the AADT pack renders cleanly. Peaks are at −0.9 dBFS, RMS is
  −16.3 dBFS, and the tempo holds at 110 BPM. The pack's loops give the continuous midrange wash
  of the reference tracks (envelope correlation 0.7 to 0.8 at every delay).
