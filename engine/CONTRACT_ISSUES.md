# Contract interpretations

The JSON contract and generated Rust constants are unchanged. No blocking wire-format
conflict was found. These otherwise unspecified cases have the following behavior:

- **Preview ABI:** every `dt_preview_on` argument is a `u32`. `volume` uses the
  tracker byte scale: 0..64, with gain `(volume/64)^2`; 255 means 64. It is not a
  normalised float. Invalid preview arguments are ignored. Instrument 0 uses the
  scheduler's inherited instrument, which can already include the lookahead row;
  pass an explicit slot for editor previews. Previews never change inheritance.
- **Validation:** finite continuous values outside their declared range return
  `limitExceeded`; invalid/fractional enums return `badEnum`. Reserved header and
  order-padding bytes, and unused parameter slots, must be zero (`badHeader`).
  Non-finite parameters return `nonFiniteParam`, including unused slots. Both the
  blob's totalLength and the upload length must match the exact calculated layout.
  Pattern/order counts must be nonzero. Invalid mode returns `badEnum`.
- **Empty instruments:** type 0 is valid with zero parameters; a hit referencing
  it is silent. Instrument records contain exactly **63 parameters (0..62)**,
  despite the parameter-id stride of 64. Instrument live ids are ignored: §3
  explicitly limits `dt_set_live` to global and channel ids. Instrument edits use
  a song load.
- **Initialization / invalid controls:** a second successful-rate `dt_init`
  returns `badHeader` without allocating or changing the instance. Invalid rates
  return `badSampleRate`. Before initialization, pointers return 0, void controls
  are no-ops, and process/load return `notInitialised`. Zero frames returns
  `framesTooLarge`. Invalid play positions and live ids are ignored. Finite live
  values clamp to range; enum values round, NaN clears, infinities are ignored.
- **Default instrument:** inheritance resets on play/replace using the effective
  `defaultInstrument` (including any live override retained on play). Edits to
  that default do not replace an already inherited instrument mid-play.
- **Same-frame ordering:** row commands run in channel/fx order, then slide ticks,
  then queued gates, then hits. Equal-frame hits retain scheduling order. Releases
  from an old gate cannot release the new group of a gliding sub. A note-off is
  subject to its cell probability/condition, and does not set a trigger bit.
  When an initial source hit is clamped, ratchets and gates are relative to its
  clamped start. Queue capacity counts hits/retriggers/gates; two frozen row
  snapshots and the current row's tick cursor are stored separately, so overflow
  cannot lose the transport clock. Overflow drops individual new events.
- **Loop/order edits:** the next row already scheduled remains frozen when the
  loop flag or orders change. The first unscheduled successor uses the new order
  list, reducing a removed order index modulo the new order length.
- **Instrument type edits:** parameters of sounding voices update on the next
  sample after an edit. A slot changed to a different synthesis type leaves old
  voices using their previous type/parameters until they end; future triggers
  use the new type. This avoids interpreting one instrument's parameters as
  another's. Frequencies/filter cutoffs are limited below Nyquist.
- **Modulation and DSP:** LFO depth is a signed normalised-domain offset of
  `[-depth,+depth]`; smoothRandom interpolates seeded random endpoints with
  smoothstep. Envelopes use linear attack/exponential decay and release. Filter
  coefficients are refreshed on an absolute 16-sample grid, and immediately on
  loads/row commands/live changes; parameter smoothing and oscillator/envelope
  processing remain per sample. This preserves block-partition invariance.
  The 32 voices have 32 separate 2 ms fade slots. Repeated stealing carries
  the preceding tail's last output into a fixed residual ring, preserving its
  routing and a separate 2 ms deadline without retaining sample references.
- **Status:** frame count is the next absolute frame to render; position/tick
  describe the last rendered sample (play also sets its starting position).
  `activeVoices` excludes auxiliary steal tails. Channel peaks are after filter,
  drive, fader/pan and duck; master peaks are after clipping. `trigBits` includes
  sounding preview triggers and zero-volume hits, but not empty slots/note-offs.
  Ack clears only errorFlags, trigBits and all peaks. `lastLoadError` persists
  until the next load; success clears it. Replace clears position but does not
  reset absolute frames or acknowledge accumulated status. Stop releases voices
  and keeps tails, live overrides, sequenced state and the last position.


Sampler ABI 2 follows frozen §18.4 without wire-format changes. The generated
contract was not edited. One protocol limitation requires host cooperation:

- **Stale uploads after replacement:** `write(slot, offset, count)` and
  `commit(slot)` contain no generation token. Empty/ready state, duplicate or
  nonsequential offsets, and incomplete commits are rejected. A stale queued
  chunk with an offset matching a replacement reservation is indistinguishable
  from new data; likewise a stale commit after all new data was written. Hosts
  must cancel older upload jobs when replacing/freeing a slot. Internal slot
  generations protect voices and tails; they cannot authenticate host chunks.

The following edge cases are resolved within the frozen semantics:

- **Error precedence:** invalid slot/geometry/rate returns `badSample`. A
  `frames * channels` overflow in u32 is invalid on both native and wasm.
  Otherwise an oversized or fragmented reservation returns `samplePoolFull`,
  including a disabled pool. Writes/commits on empty or ready slots return
  `badSampleState`; zero/oversized counts, nonsequential offsets and writes past
  the reservation return `badSampleRange`. Non-finite chunks return
  `nonFiniteSample` after range validation and advance/copy nothing. Repeated
  commit returns `badSampleState`. Successful calls clear `lastSampleError` but
  never clear accumulated flags.
- **Region rejection:** actual frame geometry depends on the ready sample and
  is validated at trigger. Empty regions, collapsed/short loops, and invalid
  slice selections are silent and allocate no voice. Slices combined with any
  loop are also rejected at song decode with `badSample`; the active song and
  pool stay unchanged. Sample-trigger rejection does not fabricate an ABI call
  error. Trigger bits record nonempty-instrument hits even if sample readiness
  or geometry prevents a voice.
- **Loop coordinates:** all normalized markers refer to the whole sample, with
  loop markers clamped into the selected region. Unsynced loops play the intro
  in the chosen direction; synced loops start within the loop at its post-overlap
  phase. Crossfade seconds round to the nearest whole source frame, capped at the
  floored half-loop length. Reverse uses the same overlap in playback order.
  Ping-pong starts at the directional loop endpoint and mirrors without overlap.
- **Slice tuning and previews:** unsynced slices suppress note transposition,
  retaining common tune; sync suppresses both. Previews latch the currently
  loaded tempo, since they have no launching row. Scheduled hits retain the
  launching row's straight beat length, including ratchets and negative microtime.
- **Residual capacity:** a fixed 384-frame-by-eight-channel ring covers the
  maximum supported output rate's 2 ms fade. New detach/steal contributions sum
  into their own future frames, so repeated actions cannot prolong older fades,
  change their dry/throw routing, or retain references to released PCM.


M8 slice 1 consumes the regenerated blob-3 contract unchanged. No blocking
contract issue was found. The unspecified DSP details are resolved as follows:

- **Width split:** a complementary bilinear one-pole split (6 dB/oct) on side,
  with high = side − low. Applying only the width delta preserves the original
  L/R bits at unity; a full M/S round trip would introduce rounding. Width does
  not affect mid. The plate's existing mono input discards side, so delay width
  has no intentional audible effect on delay-to-reverb; delay EQ does.
- **HP bypass:** a finite 5 ms linear wet/dry crossfade, with the last active
  cutoff retained on fade-out. The zero sentinel is taken from the resolved
  target, avoiding an asymptotic frequency sweep that never reaches bypass.
  Mid-fade retargeting preserves the maximum slope. Bell Q is 0.707; HP Q is
  1/sqrt(2). Effective frequencies clamp to 0.45 times the output rate.
- **Neutral smoothing:** only new (`since >= 3`) controls snap to their target
  when f32 smoothing stops advancing, or the remaining difference is below
  `1e-7 * max(1, abs(target))`. This makes zero EQ and unity widths reachable
  exact bypasses without changing any legacy parameter's smoothing arithmetic.
- **Version migration:** fields introduced after a blob's version are replaced
  with `ParamSpec.legacy` before examining their bytes, including non-finite
  values in those former reserved slots. Still-unused slots retain strict zero
  and finite validation. Failed loads never swap the active bank. Version 3
  uses exactly the version-2 lane layout and validation, including rejecting
  `duckRouting` as a lane target (`automation: none`).
