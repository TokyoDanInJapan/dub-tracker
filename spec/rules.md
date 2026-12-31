# Playback rules

The rules that `contract.json` cannot express: timing, scheduling, notes, parameters and signal routing. If the two disagree, fix the disagreement before you write code.
These are the basic rules. Later features, such as inserts, song lanes and independent ducking, are described by the `doc` strings in `contract.json`.

## Musical clock and scheduling

- A row is a 1/16 note. The straight row length is `R = sampleRate * 60 / (bpm * 4)` samples.
- Swing `s` (0 to 0.45): even rows last `R*(1+s)` and odd rows `R*(1-s)`. Row parity is the
  row index in the pattern. A pattern has an even number of rows, 2 to 64, so parity is continuous across patterns.
- Ticks divide the actual (swung) row into `ticksPerRow` equal parts.
- The clock uses an `f64` frame position, so rounding errors do not accumulate.
- A cell's event time is `rowStart + micro * R / 96 + D * tickLength`. Micro uses the straight `R`.
- Lookahead: when row `n` starts, the engine schedules all events of row `n+1`. The smallest
  swung row is `0.55 R` and the earliest micro offset is `-0.5 R`, so every event lands at or
  after the start of row `n`. On `dt_play`, the engine schedules rows `n` and `n+1`. Events
  of row `n` with negative micro start at frame 0.
- An event queue holds up to 256 pending events. On overflow, the engine drops the event
  and sets `eventOverflow`.
- Order advance: after the pattern's last row, go to the next order entry, wrapping to entry 0 at the end.
  With loop-pattern on, the current entry repeats.

## Probability, conditions and passes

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

## Notes, instruments and chords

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

## Parameter state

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
- Within one row, commands apply in channel order, `fx1` then `fx2`. The last write wins.

## Signal routing and DSP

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
- Reverb: Dattorro plate with modulated all-passes. Its size is fixed.
- Oscillators are band-limited (PolyBLEP). The master drive and delay saturation use
  `tanh`. Optional 2× oversampling of the channel and master drive is off by default.
- Flush denormals by adding a tiny DC offset or by zeroing tiny recursive states.
