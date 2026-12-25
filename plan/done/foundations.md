# Foundations: decisions and contract rules

§1 to §13. The MVP design, signed off at M0 and built in M1 to M5. This is a record of implemented
work. Section numbers are those of the original single `PLAN.md`, so references such as §21.2 in
code comments still apply. Gap lists here are as measured on the date given. The current open
items are in `../pending/open-items.md`.

Dubtracker is a keyboard-driven tracker for dub techno. A Rust audio engine compiled to
WebAssembly runs in an AudioWorklet. A TypeScript UI edits patterns and runs generators
that suggest material for the user to accept or reject.

Reference sound: Deepchord, Echospace (Intrusion, cv313), Quantec, Fluxion.

v0 of this plan was reviewed by Codex. v1 includes the review's recommendations.
`spec/contract.json` holds the machine-readable contract. This file holds the rules
that the JSON cannot express. If the two disagree, fix the disagreement before you write code.

## 1. Decisions

| Question | Decision |
| --- | --- |
| ProTracker compatibility | Visual and workflow only. Timing is 4 rows per beat with ticks subdividing a row. There is no ProTracker "speed" command. |
| Target browsers | Current desktop Chromium and Firefox. Engine budget: under 1 ms per 128-frame block at 48 kHz with 32 voices. |
| When edits become audible | From the row after the next scheduled row (latency is at most 2 rows). |
| Delay time changes | Crossfade between two read heads by default. Tape bend is a global mode (`delayTimeMode`). |
| WAV export | In the MVP, from a browser Worker that runs the same wasm. |
| Generative workflow that must ship | Euclidean rhythm and chord walker, both writing ghost cells that the user accepts or rejects. |
| WASM bindings | Plain C ABI with `dt_` prefixed exports. No wasm-bindgen, no imports, no external crates. |
| Rust `std` | Allowed. `panic = "abort"`. No allocation after `dt_init`. |

## 2. Repository layout

```
spec/contract.json         shared contract (source of truth)
spec/fixtures/             song JSON, encoded blobs and expected event traces
scripts/gen-contract.ts    generates the two files below
engine/src/contract.rs     GENERATED, do not edit
web/src/contract.gen.ts    GENERATED, do not edit
engine/                    Rust crate (cdylib), owner: Codex
web/                       Vite + TypeScript app, owner: Claude
tools/render.ts            Node offline render with the same wasm and encoder, owner: Claude
```

Run `npm run gen` after any change to `spec/contract.json`. `npm run check:gen` fails if
the generated files are out of date.

## 3. Engine C ABI

The engine is a singleton. All exports use `u32`, `i32`, `f32` or pointers (`u32` offsets
into the exported `memory`).

| Export | Behaviour |
| --- | --- |
| `dt_abi_version() -> u32` | Returns `abiVersion`. Callable before init. |
| `dt_init(sample_rate: f32) -> i32` | Allocates everything. Valid rates are 22050 to 192000. Call once. |
| `dt_upload_ptr() -> u32` | Fixed upload buffer of `uploadCapacity` bytes. Valid after init. |
| `dt_load_song(len, mode, revision) -> i32` | Parses the upload buffer into the inactive song bank, validates it, then swaps banks. On error the active song is unchanged. Mode 0 = edit, 1 = replace. |
| `dt_play(order_index, row)` | Starts playback from a position. Resets pass counters and sequenced values. |
| `dt_stop()` | Stops the sequencer. Held voices release. Effect tails continue. |
| `dt_panic()` | Stops, kills all voices and clears delay and reverb memory. |
| `dt_set_loop_pattern(on)` | When on, the current order entry repeats. |
| `dt_set_live(id, value: f32)` | Sets a live override for a global or channel param id. `NaN` clears it. |
| `dt_preview_on(channel, note, instrument, chord, volume)` | Triggers a note outside the sequencer. |
| `dt_preview_off(channel)` | Releases preview voices on the channel. |
| `dt_process(frames) -> i32` | Renders `frames` (1..128) into the output buffers. |
| `dt_out_l() -> u32`, `dt_out_r() -> u32` | Output buffers of 128 `f32`. Pointers do not change after init. |
| `dt_status() -> u32` | Pointer to `status.words` u32 words (layout in the contract). |
| `dt_status_ack()` | Clears the accumulated status fields. |

Rules:
- Memory may grow during `dt_init` only. JavaScript creates its views after `dt_init` and
  never caches a view from before it. A test checks that `memory.buffer.byteLength` does
  not change during rendering and loading.
- `dt_load_song` must have bounded cost: copy and validate at most `uploadCapacity` bytes,
  with no allocation. Both song banks are allocated at maximum size in `dt_init`.
- `dt_process` never allocates and never panics on any valid input. Non-finite output is
  handled per sample (see §13).
- The worklet splits each browser block into chunks of at most 128 frames. Output must be
  identical for any partition of the same frames. The engine processes per sample, or in
  sub-blocks aligned to the absolute frame counter.

## 4. Musical clock and scheduling

- A row is a 1/16 note. The straight row length is `R = sampleRate * 60 / (bpm * 4)` samples.
- Swing `s` (0 to 0.45): even rows last `R*(1+s)` and odd rows `R*(1-s)`. Row parity is the
  row index in the pattern. All patterns have 64 rows, so parity is continuous across patterns.
- Ticks divide the actual (swung) row into `ticksPerRow` equal parts.
- The clock uses an `f64` frame position, so rounding errors do not accumulate.
- A cell's event time is `rowStart + micro * R / 96 + D * tickLength`. Micro uses the straight `R`.
- Lookahead: when row `n` starts, the engine schedules all events of row `n+1`. The smallest
  swung row is `0.55 R` and the earliest micro offset is `-0.5 R`, so every event lands at or
  after the start of row `n`. On `dt_play`, the engine schedules rows `n` and `n+1`. Events
  of row `n` with negative micro start at frame 0.
- An event queue holds up to 256 pending events. On overflow, the engine drops the event
  and sets `eventOverflow`.
- Order advance: after row 63, go to the next order entry, wrapping to entry 0 at the end.
  With loop-pattern on, the current entry repeats.

## 5. Probability, conditions and passes

- Each pattern index has a pass counter. The first visit to a pattern after `dt_play` is
  pass 0, whether it starts at row 0 or mid-pattern. Each later start at row 0 (order advance
  or loop) increments the counter. The scheduler reserves the pass of an upcoming pattern
  during lookahead, so early (negative micro) notes of row 0 use the new pass.
- A note cell plays only if its condition and its probability both pass.
- Condition `(A, B)` passes when `pass % B == A - 1`.
- Probability uses the hash in the contract with inputs `(seed, pattern, row, channel, pass)`.
  The hit plays when `hash % 100 < prob`. A prob of 255 always plays.
- Ratchet retriggers, throws, gates and decay scales follow the decision of their source hit.
- Effect commands (`set` and `slide` kinds) always apply, whatever the note decision.
- Every random source in the engine (noise, crackle, LFO random) uses a PRNG seeded from
  the song seed on `dt_play` and on replace loads. The same wasm, sample rate, song and
  event sequence give bit-identical output in the browser and in Node.

## 6. Notes, instruments and chords

- Note bytes are MIDI note numbers. 60 is C-4 (261.63 Hz). Frequency is `440 * 2^((n-69)/12)`.
- An instrument byte of 0 means "use the channel's current instrument". Each channel's
  current instrument starts as its `defaultInstrument` and changes when a cell names one.
  An instrument-only cell (no note) changes the current instrument without a trigger.
- A new note on a channel releases (not cuts) all voices still held on that channel. Released
  voices keep their tails. Exception: `sub` glides if its previous voice is still held and
  `glide > 0`.
- Note-off (254) releases all held voices on the channel at its event time.
- Non-polyphonic instruments use one voice per trigger. `stab` uses one voice per chord note.
  The chord column on a non-polyphonic instrument is ignored.
- Voice allocation: take a free voice, else steal the oldest released voice, else the oldest
  voice. A stolen voice fades out over 2 ms in a separate fade slot, so steals do not click.
  If all 32 voices are busy, set `voiceOverflow`.
- Chord voicing follows `$chordVoicing` in the contract. The chord byte stores the voicing,
  so the chord walker can write exact voicings.

## 7. Parameter state

Every global and channel param has these layers:

1. **Base**: the value in the song blob.
2. **Sequenced**: the last value that a `set` command wrote. It starts empty.
3. **Live**: the value that `dt_set_live` wrote. It stays until cleared with `NaN`.
4. **Modulation**: the channel LFO, for the channel params it targets.

The effective value is `live ?? sequenced ?? base`, then the LFO offset in the normalised
(0..1 curve) domain, then a clamp to the range. Continuous params are smoothed with a
one-pole filter over `smoothMs`. Enum and toggle params change at once.

Lifetimes:
- `dt_play` clears all sequenced values and slides.
- A replace load clears sequenced values, slides and live values.
- An edit load keeps sequenced and live values. If the base value of a param changes in the
  edit, its sequenced value is cleared. Mixer panel edits therefore apply even after a `C` or
  `S` command, while a held performance knob is not reset by an unrelated pattern edit.
- `set` commands apply at the row start, not at the note's micro-timed position. Use `T`
  for an exactly timed throw.
- Within one row, commands apply in channel order 0 to 7, `fx1` then `fx2`. The last write wins.

## 8. Signal routing and DSP

```
voice ─┬─────────────► channel bus ─ filter(SVF LP) ─ drive ─ fader/pan ─ duck ─┬─► master
       └─ throw (T) ─┐                                       ├─ delaySend ──┐   │
                     ▼                                       └─ reverbSend ─┼─┐ │
                  delay in ◄────────────────────────────────────────────────┘ │ │
                     │                                                        │ │
   tape delay: read heads (cubic interp) → HP → LP → saturation → feedback    │ │
                     ├─ delayReturn ─ duck(returns) ────────────────────────────┼─┤
                     └─ delayToReverb ─► reverb in ◄────────────────────────────┘ │
   reverb: predelay → HP → Dattorro plate tank (modulated) ─ reverbReturn ─ duck ──┤
                                                                                   ▼
                                                     master: gain → drive (soft clip) → out
```

- Sends are post-fader. The throw tap is post-voice and pre-channel-filter.
- Duck: an envelope follower on the `duckSource` channel bus, before its fader, with
  `duckAttack` and `duckRelease`. Gain on a ducked channel is
  `1 - duckDepth * duckAmount * env`. The delay and reverb returns use `duckReturns`
  as their amount. The feedback path is never ducked.
- Tape delay: 4-point cubic interpolation. Wow (about 0.5 Hz) and flutter (about 6 Hz plus
  filtered noise) modulate the read position. When the division or BPM changes, crossfade
  two read heads over 60 ms (mode 0) or glide the delay time over 400 ms (mode 1).
  The feedback path is `HP → LP → tanh drive`, with feedback up to 1.1 kept bounded by the
  saturation.
- Reverb: Dattorro plate with modulated all-passes. Size is fixed for the MVP.
- Oscillators are band-limited (PolyBLEP). The master drive and delay saturation use
  `tanh`. Optional 2× oversampling of the channel and master drive came in M8 (§19.13).
- Flush denormals by adding a tiny DC offset or by zeroing tiny recursive states.

## 9. Worklet and status protocol

- The main thread fetches and compiles `engine.wasm`, then creates the AudioWorkletNode
  with the `WebAssembly.Module` in `processorOptions`. The processor instantiates it
  synchronously, calls `dt_init(sampleRate)` and posts `{type: "ready"}` or `{type: "error"}`.
- The processor bundle has no imports except generated constants. Milestone 1 proves that
  the production build loads and plays.
- Messages to the processor: `load` (blob as a transferred ArrayBuffer, mode, revision),
  `play`, `stop`, `panic`, `loop`, `live`, `previewOn`, `previewOff`.
- The UI coalesces edits and sends at most one `load` per animation frame.
- The processor posts a status snapshot about 30 times per second, then calls `dt_status_ack`.
- If the wasm traps, the processor outputs silence, posts `{type: "crashed"}` and returns `true`.
  The UI offers a restart that creates a new node.
- Performance recording quantises live moves to the row that was playing when the audio
  heard them. It uses `rowStartFrame` and the frame counter, not the row on screen.

## 10. Generators and human in the loop

Generators are pure TypeScript functions: `(pattern, selection, params, seed) → ghost cells`.

- They never write to locked cells.
- The same inputs and seed give the same output.
- Ghost cells sit in a separate layer of the pattern. The grid shows them dimmed.
- With "audition ghosts" on, the encoder merges ghosts over real cells before upload.
- Accept (Enter) copies ghosts into the pattern. Reject (Backspace) clears them. Both work
  on the selection, or on the whole ghost layer when nothing is selected.

MVP generators: Euclidean rhythm, chord walker. Later: density and humanise, mutate,
dub-move sprinkler, variation browser.

## 11. Milestones

| # | Content | Owner |
| --- | --- | --- |
| M0 | Contract, generator script, fixtures, plan sign-off | Claude + Codex review |
| M1 | Engine skeleton with ABI, sine preview. Vite app and worklet load in dev and production. Node render of a blob. | Codex (engine), Claude (web) |
| M2 | Blob parsing, clock, scheduler, kick/sub/hat/rim/stab, chords | Codex |
| M2 | Song model, encoder, pattern grid editing, transport, save/load JSON | Claude |
| M3 | Tape delay, reverb, duck, effect commands, param layers | Codex |
| M3 | Mixer and dub bus panels, instrument editor, live macros | Claude |
| M4 | Probability, conditions, LFOs, atmos | Codex |
| M4 | Generators, ghost layer, locks, demo song, WAV export | Claude |
| M5 | Cross-review, block-partition and determinism tests, Playwright smoke test, tuning by ear | Both |

## 12. Tests

- Rust (`cargo test`): blob validation including malformed input, clock timing with swing and
  micro offsets, event traces, probability determinism, block-partition invariance, no NaN
  over long feedback tails, CPU time per block.
- TypeScript (`node --test`): encoder against the fixtures, generator determinism and lock
  handling, the hash against values from the Rust tests.
- Integration: `tools/render.ts` renders `spec/fixtures/*.json` with the real wasm and checks
  level, NaN, memory growth and render speed.
- Browser: a Playwright test loads the production build, presses play and checks that the
  status row advances and the master peak is above zero.

## 13. M0 sign-off rules

These rules came from the Codex sign-off review. They take precedence over earlier sections.

**Loads.**
- `appliedRevision` is the revision of the last successfully accepted load.
- A replace load stops playback. It clears queued events, voices, effect memory, the
  position and the instrument inheritance state.
- An edit load keeps the transport. Events already scheduled are a snapshot and do not
  change. Changed cells take effect from the first unscheduled row.
- Base param values from an edit load (mixer, dub bus, instruments) apply at once. They are
  exempt from the row latency rule.

**Clock changes.** Each scheduled row freezes its own timing (start, length and tick length).
A change to BPM, swing or ticks per row applies from the first unscheduled row. If a frozen
schedule would put an event of that row before its scheduling instant, the event is clamped
to the scheduling instant.

**Tick effects.**
- `D`, `X` and `G` use the tick length of their source row, even when they spill into
  later rows.
- Each ratchet retrigger inherits the per-hit effects of its source hit. Each retrigger gets
  its own gate, which releases only its own voices.
- `Lxy` multiplies the channel's sequenced cutoff by `2^((x-y)/48)` once per tick. If there
  is no sequenced cutoff, the slide starts from the base value. Row commands apply before
  the tick 0 slide step.

**Instrument inheritance.** The scheduler resolves instrument changes in musical row
order, whatever the probability decision and micro offset of each cell. Each hit stores its
resolved instrument when it is scheduled. `dt_play` and replace loads reset inheritance to
each channel's `defaultInstrument`. Previews do not change inheritance.

**Frames.**
- An event at fractional time `t` executes at frame `ceil(t)`.
- The absolute frame counter starts at 0 at `dt_init` and never resets.
- `dt_play` uses the current frame as its origin. Early events of the first row are clamped
  to that frame.
- `rowStartFrame` reports `ceil(rowStart)`.

**Non-finite recovery.** The engine checks each output sample. If a sample is not finite,
the engine outputs 0 for that sample, resets the delay and reverb state at that sample and
sets `nonFiniteOutput`. Recovery is therefore partition invariant too.
