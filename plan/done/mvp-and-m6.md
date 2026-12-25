# MVP status and M6: automation lanes

§14 to §16. This is a record of implemented work. Section numbers are those of the original single
`PLAN.md`, so references such as §21.2 in code comments still apply. Gap lists here are as
measured on the date given. The current open items are in `../pending/open-items.md`.

## 14. Status at the end of the MVP (13 November 2026)

M0 to M5 are complete.

- Engine: 27 Rust tests pass. The release wasm is about 150 KB with no imports. A worst case
  of 32 voices costs about 233 µs per 128-frame block at 48 kHz, which is about 9% of the budget.
- Web: 21 TypeScript unit and integration tests pass, using the real wasm. The browser smoke
  test (`node tools/smoke.ts`) covers playback, note entry, undo and the ghost workflow.
- Cross-review: Codex found 12 web bugs and Claude found 4 engine issues (rim gain, level
  calibration, stab filter stepping, throws bypassing mute). All are fixed, with regression tests.
- Instrument levels are calibrated and tested: kick and sub −6 dBFS, stab −8, rim −10,
  hat −12, atmos −18 (default params, full volume, dry).

Next candidates: automation lanes, MIDI learn, density/mutate generators, a variation
browser, sample import for atmos, and listening tests to tune the delay and reverb by ear.

## 15. M6: automation lanes and more human-in-the-loop tools

Codex reviewed the draft on 14 November 2026. Section 15.1 includes its changes and is frozen.
The contract (`spec/contract.json`) now describes blob version 2.

### 15.1 Automation lanes (engine + contract, owner: Codex)

Goal: record and replay mixer moves (cutoff sweeps, feedback rides, send swells) with
ramps, which per-row effect commands cannot express smoothly.

**Layout (blob version 2).**
- `patternsOffset = align4(5440 + 2 × orderLength)`. `lanesOffset = patternsOffset + numPatterns × 6144`.
  Version 2 length = `lanesOffset + numPatterns × 1056`. The maximum is 466 496 bytes, which
  leaves 57 792 bytes of the 512 KiB upload buffer free.
- The lanes section holds `numPatterns × 8` records, pattern-major then lane-major, with no
  padding. All values are little-endian.
- A lane record is 132 bytes: `u16 target` at 0, `u8 interp` at 2, `u8 reserved` at 3, and
  `64 × u16 points` at 4. A point is `0..65534`, and `65535` means no point on that row.
- An unused record has `target = 65535`, `interp = 0`, `reserved = 0` and every point `65535`.
  The encoder writes exactly this.
- The engine accepts versions 1 and 2. Version 1 decodes as having no lanes, and the engine
  clears the reused bank storage. Each version must have its exact length. `abiVersion` and
  `statusVersion` stay at 1.

**Targets.**
- Defined global and channel params only. Reserved ids and instrument ids are rejected.
- Each param's `automation` in the generated contract says what it allows. Toggles and
  `channel.defaultInstrument` allow none. Enums allow step only. Lin, exp and bipolar params
  allow step or linear.
- Two active lanes in one pattern must not share a target, even if one has no points. An active
  lane with no points is valid.
- Any other violation, a nonzero reserved byte, or an enum target with linear interpolation
  returns `badLane` (−13). `badLength` stays for structural length errors. Validation is
  transactional, as for the rest of the blob.

**Point conversion.** With `n = q / 65534`:
- lin and bipolar: `min + (max − min) × n`, so pan centre is exactly 32767.
- exp: `min × (max / min)^n`.
- enum: `floor(min + (max − min) × n + 0.5)`.
- This differs from the command-byte curves. The engine must not reuse `command_value`.

**Interpolation.** A point applies at the start of its row. Step interpolation sets the value
and holds it. Linear interpolation works in fractional row position, the same as the web lane
display. Between points `(a, A)` and `(b, B)` in the same lane and pattern, the value at row `r`
is `A + (B − A) × (r + f − a) / (b − a)`. Here `f = (frame − S) / (E − S)`,
`S = ceil(row.start)` and `E = ceil(row.start + row.length)`. Swing and tempo change the speed
within each row, so the slope is not constant in seconds across swung rows. The engine
evaluates from absolute frames, never from block-relative increments. After the last point of
a pattern, the value holds.

**Row snapshots.** Each scheduled row copies its lane targets, interpolation and segment
endpoints, and never keeps references into a song bank. Only newly scheduled rows recompute
segments. An edit to either endpoint can therefore change the curve from the first unscheduled
row, possibly with a jump. Normal smoothing still applies.

**Precedence at row start.**
1. Lane writes, in lane order.
2. Channel commands for channels 0 to 7, with `fx1` before `fx2`.
3. Tick-zero slides.

A set command on a target cancels that target's ramp until the lane's next explicit point. A
cutoff point stops an `L` slide that is already running, and a later `L` takes over and cancels
the ramp. A cancelled ramp must not restart from a snapshotted continuation segment.

**Lifetimes.**
- No chase: when play starts mid-pattern, only points that the playhead reaches arm automation.
  Before the first point, the lane leaves the sequenced layer alone.
- Pattern boundaries, including loops, cancel ramps but keep sequenced values.
- Stop and panic cancel ramps and keep the last value. Play clears the sequenced layer and ramp
  state. A replace load also clears the live layer.
- A base edit clears that target's sequenced value and cancels its ramp. Only a later explicit
  point arms it again.
- Removing or retargeting a lane cancels its old continuation at the first unscheduled row and
  keeps its last value.

**Params layers.** Automation writes the sequenced layer. Live overrides mask it while the ramp
continues underneath. The engine resolves the layers, applies the LFO, then smooths as before.
Curve endpoints are sequenced targets, not exact audible values. Enums change at once, and a
change of delay division still uses the delay's crossfade.

**Cost.** Both lane banks and the row snapshots are preallocated. Points are scanned when a row
is scheduled, and at most eight ramps update per sample. Automation stays outside the 256-event
note queue. The DSP coefficient refresh stays on its absolute 16-frame grid, and ramps do not set
the global `dirty` flag on every sample.

**Engine tests.** Partition invariance with ramps, repeated bank swaps and edits during ramps,
command conflicts, validation of every rule above, no allocation, and CPU with eight exponential
ramps.

**Recording.** For M6, a recorded point goes on the row that was audible when the gesture
happened, from `heardPosition`. A point recorded into a row that is already scheduled takes
effect on the next pass. An acknowledgement from the worklet with the frame where it applied the
move is a possible later refinement.

### 15.2 Recording and control (web, owner: Claude)

- **Perform panel:** large controls for each channel's delay send, reverb send and cutoff,
  plus delay feedback, delay division and reverb decay. Moving a control sets a live override.
  Releasing it clears the override unless "latch" is on.
- **Recording:** with Rec on during playback, every live move also writes a point into the
  lane for that param in the pattern being heard, at the heard row. A missing lane is created.
- **Release rules (touch mode):** with latch on, nothing releases by itself. With latch off, a
  panel control releases when the pointer lifts, wherever it lifts. A MIDI control has no
  release, so while recording it releases 400 ms after its last move. Outside recording, a MIDI
  move holds until "Release all". After a release, the param returns to its sequenced value
  through normal smoothing, which is close to the recording but not a seamless handoff.
- **MIDI learn:** "Learn" arms the next param control clicked. The next CC that moves binds
  to it. Bindings persist in the browser. The fixed default mapping applies to CCs that are
  not bound.
- **Automation panel:** a canvas with 64 rows and one column per lane, aligned with the
  playhead. Drag to draw points. Alt-drag erases. Select the target and interpolation per lane.

### 15.3 Generators and variations (web, owner: Claude)

- **Density and humanise:** thin or fill hits on a channel towards a target density, with
  seeded choices. Optionally jitter volume and micro-timing and set probabilities.
- **Mutate:** rotate, shift by rows, swap neighbouring hits, or reverse a selection.
- **Dub-move sprinkler:** place `T00` throws, `S` sends and `F` feedback swells on musically
  sensible rows (before bar ends, on offbeat stabs), with a density control.
- **Variation browser:** run any generator 4 times with different seeds. Keys 1 to 4 (in the
  panel) audition a candidate as ghosts while playback continues. Enter keeps it.

All generators stay pure and seeded, respect locks, and write ghosts only.

## 16. Status at the end of M6 (14 November 2026)

M6 is complete. Automation lanes, recording, MIDI learn, the Perform and Automation panels,
the new generators and the variation browser all work end to end.

- **Engine:** blob version 2 with lanes, and version 1 is still accepted. 45 Rust tests pass,
  including 17 for automation. Clippy is clean with warnings denied. Eight exponential ramps
  cost about 183 µs for each 128-frame block.
- **Web:** 20 unit tests and 13 integration tests against the real wasm pass. The browser smoke
  test draws a lane, records a live move during playback and checks that the control holds
  while the pointer is down.
- **Cross-review:** Claude found one engine problem. Lane continuation followed the slot, so
  deleting a lane froze the next lane's ramp. Continuation now follows the target. Codex found
  11 web problems, and all are fixed. They covered the recorded row, undo runs, stale
  variations, panel refresh, release rules, latch timing, toggle lanes, generator swells, the
  density grid, pointer cancel and MIDI note-off.

Open points for later:
- Recording uses the row heard when the gesture happened. A worklet acknowledgement with the
  frame where the engine applied the move would make this exact.
- Enum controls in the Perform panel hold until "Release all".
