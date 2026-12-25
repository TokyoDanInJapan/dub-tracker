# M16 spec review — proposed frozen §30.1

Reviewed 27 November 2026. This is a review, not an implementation or CPU acceptance. Only `engine/M16_SPEC_REVIEW.md` was written. No builds, benchmarks or state-changing git commands were run. Byte counts and operation counts below are calculations; timings explicitly attributed to M14 are historical measurements, not measurements from this review.

The draft is implementable with the decisions below. Keep 32 voices, use dense rows of N channels and a 4 MiB upload buffer, preserve the first 16 channel IDs, and introduce ABI 6/status 7. The major risks are control work on silent channels, RNG compatibility, expanded exponential-lane workloads, and synchronous edit service. Increasing `CHANNELS` alone is insufficient.

Sources read: `../spec/contract.json`; the engine's song, scheduler, parameter, lane-power, voice, DSP, width, oversampling, shaping, note-chase, memory and ABI code; `../plan/pending/m16-64-channels.md` (§30), `m14-width-knock-lanes.md` (§27.4–27.5), `m15-sub-drive-bias.md` (§29), `open-items.md` (§25.4); the relevant M9 rules in `../plan/done/m9-performance.md` (§20.6 and chase/preroll); `M14_SPEC_REVIEW.md`, `M14_REPORT.md`, and the M14 wasm workload/service harnesses. Web parameter lookup, macros, status and upload consumers were also inspected.

The checked-out contract is **blob 13, ABI 5, status 6**. M15's frozen plan specifies blob 14; its implementation and CPU results belong to the separate run. Implement M16 on the accepted M15 result, retain its report's reviewed decisions, and capture that actual source/wasm as the compatibility baseline. This review makes no claim that version 14 has already passed. Also, §30's introductory examples are stale relative to current §25.4: it now calls Undertow's B7 a tuning item and Low Drift's missing peak-2 top a separation artefact. More channels remain a user requirement, but those examples are not outstanding demonstrated engine defects.

## 1. Counts, channel IDs and validation

Freeze these limits:

| Item | Frozen value |
| --- | ---: |
| Song/blob version | 15; explicitly accept versions 1–15 |
| Maximum channels / new-song count | 64 / 16 |
| Version-15 channel count N | Integer 1–64, header byte 12 |
| Rows / maximum patterns / maximum orders | 64 / 64 / 128 |
| Instrument slots / sample slots | 16 / 64, unchanged |
| Channel parameter slots / instrument record bytes | 32 / 256, unchanged |
| Active voices / steal-fade slots / maximum chord members | 32 / 32 / 6, unchanged |
| Pattern lanes / song lanes | 64 / 64, unchanged |
| Points per song lane / aggregate points | 4096 / 32768, unchanged |
| Maximum block frames / sample-upload chunk floats | 128 / 4096, unchanged |

Store both source version and declared channel count in the decoded song. Versions 1–6 require a wire count of 8; versions 7–14 require 16. Version 15 requires 1–64. Invalid version/count combinations are `badHeader`, not an instruction to infer a different stride. Historical instrument counts, cell widths and lane formats must not depend on the new maximum.

Use this **piecewise public ID scheme**, with zero-based channel `ch` and parameter index `i`:

```
channel_id(ch, i) = 256  + 32*ch        + i     for 0 <= ch < 16
                 = 2048 + 32*(ch-16)   + i     for 16 <= ch < 64
0 <= i < 32
```

| Public ID range | Meaning |
| --- | --- |
| 0–63 | Global slots; only assigned slots valid |
| 64–255 | Reserved |
| 256–767 | Channels 0–15 |
| 768–1023 | Reserved, still invalid |
| 1024–2047 | Existing 16 instrument-slot namespaces, stride 64 |
| 2048–3583 | Channels 16–63 |
| 3584–4095 | Reserved |
| 4096–4103 | Existing web MIDI macro binding IDs, unchanged |

Boundary examples: `(15,31)=767`, `(16,0)=2048`, `(31,31)=2559`, `(32,0)=2560`, `(63,31)=3583`. Reserving an index does not make it a valid parameter: currently only channel indices 0–24 are assigned. The instrument range is not a new live-control or lane API. All IDs still fit u16; laneUnused remains 65535.

Add explicit channel-bank metadata to the contract/generator: legacy bank `{base:256, firstChannel:0, channelCount:16, stride:32}`, extension bank `{base:2048, firstChannel:16, channelCount:48, stride:32, since:15}`. The existing `paramIdSpace.channel.slots=32` means parameter slots per channel, not the number of channels (§20.6); do not turn it into 64. Generate one encoder/decoder pair for IDs and use it everywhere. Do not retain the old broad `base + LIMITS.channels*stride` membership test: it would accept instrument IDs as channels.

Validate decoded lane targets against **both** parameter metadata and the song's version/count. Version 15 targets must address `ch < N`; extension-bank IDs require version >=15 even when the underlying parameter has an older `since`. Old pattern lanes retain their original 8/16-channel restrictions, and old song lanes their original 16-channel restriction. Reject malformed/unassigned/instrument/nonexistent-channel lane targets with `badLane`. Unknown live IDs, live channel IDs outside the addressable count, extension live IDs on old blobs, and out-of-range preview channels are ignored. NaN live values continue to mean release of the override.

Internally use dense target keys `global index` or `64 + 32*ch + i`: exactly **2112** keys. Convert public IDs at boundaries and retain ascending channel/slot iteration. This avoids scanning a mostly empty public ID space. A u128 target-mask table then occupies **33,792 bytes**, versus today's 12,288; a chase pending-f32 table occupies **8,448 bytes**, versus 3,072. These are storage calculations, not CPU measurements. The combined lane masks remain u128, with song bits 0–63 and pattern bits 64–127; they are not channel masks.

## 2. Exact blob layout and dense versus sparse

Freeze **dense cells in rows of N** for version 15. No compression, sparse-cell records or new per-pattern channel map in this milestone. Keep M14's sparse *automation-lane* section unchanged.

Let `P` be pattern count, `O` order count, `A` total counted pattern-lane records, `S` song-lane count and `Q` aggregate song-lane points. `align4(x)=(x+3)&~3`. All values are little-endian; checked multiplication/addition precedes slicing or copying.

| Section | Version-15 offset / size |
| --- | --- |
| Header | Offset 0, 64 bytes; existing fields/reserved-zero rules |
| Global parameters | Offset 64, 64 f32 = 256 bytes |
| Channel parameters | Offset 320, N × 32 f32 = 128N bytes |
| Instruments | `I=320+128N`, 16 × 256 = 4096 bytes |
| Orders | `D=4416+128N`, O × u16; zero padding to 4-byte boundary |
| Pattern cells | `C=align4(D+2O)`, P × 64 × N × 12 bytes |
| Pattern-lane count table | `L=C+768NP`, P × u16 counts, padded with zeros to `align4(2P)` bytes |
| Pattern-lane records | `L+align4(2P)`, A × 132 bytes, pattern-major |
| Song-lane suffix | Immediately after records, 4 bytes, present even with S=0 |
| Song-lane records/points | S records, each 8-byte header followed by its 4-byte points; 8S+4Q bytes total |

```
totalLength = align4(4416 + 128N + 2O)
            + 768NP + align4(2P) + 132A + 4 + 8S + 4Q
```

Counts satisfy `1<=P<=64`, `1<=O<=128`, `A<=64P`, `S<=64`, `Q<=32768`, and each song lane <=4096 points. Counted pattern records cannot use laneUnused. Keep uniqueness within each scope, enum step-only rules, reserved bytes, padding, order references, point ordering/positions, exact total length, truncation and trailing-byte validation. Failure never swaps the active bank, applies its revision or disturbs audio/chase state, apart from existing error reporting.

At `N=64,P=64,O=128,A=4096,S=64,Q=32768`:

| Component | Bytes |
| --- | ---: |
| Header, globals, channels, instruments and orders | 12,864 |
| Cells: 64 × 64 × 64 × 12 | 3,145,728 |
| Lane counts | 128 |
| Pattern-lane records | 540,672 |
| Song suffix and headers | 516 |
| Song points | 131,072 |
| **Maximum version-15 blob** | **3,830,980** |
| **uploadCapacity** | **4,194,304 (4 MiB)** |
| Spare capacity | 363,324 |

At N=16 the same maximum is **1,465,540 bytes**, exactly M14's maximum; at N=32 it is **2,254,020**. A full 64-channel pattern is **49,152 bytes**. Generated code must expose dynamic version-15 offsets without overwriting historical constants: v1–6 instruments/orders remain 1344/5440; v7–14 remain 2368/6464. Versions 1–6 keep rows of 8, versions 7–14 rows of 16; v1 has no lanes, v2–12 eight dense lane records per pattern, v13–15 the count table, and v8+ the song suffix.

For a concrete alternative, a sparse-pattern format could put a fixed **8-byte channel bitset per pattern**, followed by one complete 64×12-byte column for each set bit, in ascending channel order. Omitted columns decode to the exact default cell, including volume/probability 255; instrument-only, command-only and UI-lock cells must not be discarded as empty. If `K` is the sum of populated columns, its cell section is `8P+768K`. Keeping the rest identical gives maximum **3,831,492 bytes**: 512 bytes *larger* than dense, and still needs **4,194,304 uploadCapacity**. With 16 populated columns in each of 64 patterns at N=64 and maximum lanes/points it is **1,472,196 bytes**; with none it is **685,764**. These counts describe this specific alternative, not every possible sparse encoding.

Sparse columns save transfers for lightly occupied songs, but not worst-case capacity or dense decoded memory. They introduce an additional layout, omission rules, indexing and validation. Dense N already avoids paying for undeclared channels; choose it now. Sparse storage is not a remedy for per-sample strip cost. Neither option by itself guarantees synchronous edit deadlines.

Allocate maximum storage fallibly at init, including both cell banks. Cells alone become **3,145,728 bytes per bank / 6,291,456 bytes total**, an increase of **4,718,592 bytes**. Lane and point pools stay 1,081,344 and 262,144 bytes across both banks. Width rings for 64 strips are **368,640 bytes at 48 kHz**, **737,280 at 96 kHz**, and **1,474,560 at 192 kHz**, calculated as `64*ceil(.030*sr)*4`. Sampler-detach residual storage grows from 98,304 to **393,216 bytes** (`384*64*16`), even at lower rates in the current implementation. Two channel-parameter banks grow by 12,288 bytes. Upload growth, these cell/width/residual/parameter increases, and the 200-byte status increase alone total **8,229,064 extra bytes at 192 kHz**, before Params, queue, RNG and other state. Do not construct multi-megabyte reset temporaries on the wasm stack; no post-init allocation or memory growth.

## 3. Engine audit: what actually assumes 16, and its cost

The present engine does **not** use a u16 channel-occupancy/mute/solo mask. Its u16 fields are largely IDs, points and orders. M14 already widened lane masks. The immediate channel-bit bug is `Engine::trigger`'s `1 << hit.ch` into one **u32** status word. New internal channel masks should be u64, constructed with `1u64 << ch`; handle N=64 without shifting by 64. Web masks require two u32s or sets/arrays, not JS `1 << ch` above 31 and not a Number storing 64 exact bits.

| Location / assumption | Required change and cost consequence |
| --- | --- |
| `song.rs`: `Song.channels`, maximum cells, `cell()`, decoder rows and fixed offsets | Separate capacity 64 from wire N and historical layouts. Cell storage is 4×; maximum cell validation/copy is 4×. Decode has two command-byte checks per cell: 131,072 becomes 524,288 at maximum. Avoid clearing whole unused banks on every small edit when invalidating unreachable contents suffices. |
| `song.rs::lane_spec`, pattern `targets:[bool;768]`, target-range checks | Piecewise IDs plus version/N validation; use dense-key duplicate checks. At most 64+64 active lane records are still evaluated at a row, not one lane per channel. |
| `params.rs`: channel arrays/slides; `target_masks`, `ChaseValues.pending`, `previous` and loops bounded by 768 | Expand channel storage and dense target map. Replace every raw `(id-256)/32`, `(256..768)`, `256+ch*32` in live writes, commands, cancellation, scope transitions, sample evaluation and chase. Iterate pending/active keys, not all 2112 keys per row/sample. |
| `lane_power.rs::for_target` | Resolve the new bank through the common ID decoder. Current modulo happens to work because both bases are multiples of 32, but that is no substitute for range validation. Retain exact native/wasm power arithmetic and M14 grouping. |
| `engine.rs::sample`: `cp`, pitch/volume arrays, all-channel control and strip loops | Today's idle branch comes **after** LFO evaluation, all 25 assigned channel Param updates, width preparation and coefficient refresh. Naively adding 48 channels adds 153,600 Param visits and 6144 LFO waveform evaluations per 128 frames, plus 768 LP `tan` evaluations on an aligned 16-frame refresh grid (two SVFs × 48 × 8). Counts assume existing loops; they are not timed estimates. Cache unchanged coefficients and settled controls. |
| `engine.rs`: filters, HP/EQ, width, drive, inherit, reset/clear/recovery, preview bounds | Preallocate 64, operate on the appropriate song/control extent and active histories. Preserve dirty/16-sample refresh semantics and tail lifecycle. Most resets/copies are O(N); width logical clear remains O(1) per strip. |
| `engine.rs::reset_random` and LFO wrap; `voice.rs::render_samples_split` | Currently 0–7 use `rng`, 8–15 `upper_rng`; a broad `else` would add 48 channels' draws to the latter and change old PCM. Separate the extension's RNG streams as specified below. |
| `scheduler.rs::Row`, `engine.rs::schedule_at`, row commands | Row cell snapshot grows from 192 to 768 bytes. Cell/command scans grow up to 4×; keep ascending channel, fx1 then fx2 order. Later global commands still win. Probability hash uses channel number unchanged. |
| `scheduler.rs::Queue` | Fixed 256 events, compact heap, radix packing assumes 8-bit rank/9-bit shift. Queue policy below needs explicit version/count limits and larger storage; it is not fixed by growing Row. Heap work scales with actual events, worst-case log2 capacity rises 8 to 10. |
| `note_chase.rs`, `Chase.initial_inherit`, launch sort | Groups/pending entries grow to 64; at most 384 logical chord members (64×6). Use explicit array initialization where the current derived Default relies on short-array trait implementations. Flush scans O(N); launch sort O(N log N) instead of sorting 16 entries. Control replay still must not instantiate DSP or consume audio RNG. |
| `voice.rs`: buses, throws, pitch state, residual ring | Buses/throws and residual rows are 4× wide; a naively unconditional residual row read/clear touches 1024 bytes instead of 256 every sample. Track empty residual frames/channels to avoid unnecessary traffic without changing accumulation order. Voice/fade synthesis remains bounded by 32+32. |
| `engine.rs`: meter write `12+ch`, trigger/ack/hidden-status paths | Use the layout below, clear both trigger words, and include 64 peaks in every ack/reset path. Status grows 192→392 bytes per snapshot; audio metering remains O(audible strips). |
| Web `model/params.ts`, `macros.ts`, `audio/wasm.ts`, status consumers and `main.ts` | Shared ID codec, N-aware enumeration, two trigger words and generated sizes. Macros are web-side, 8 slots × 8 targets, not engine channel masks. There is no dedicated solo state/API in the inspected engine or web source; the draft must not imply an existing u16 solo mask. If web solo is added, implement N-aware mute orchestration without a new DSP parameter. |

Do not mechanically change unrelated 16/32/64 literals: 16 instrument slots/ticks-per-row, the 16-sample coefficient grid, 32 voices, 64 rows/sample slots/global slots, chord bits and hash shifts have different meanings. Also audit generated fixture builders and `../tools/legacy.ts`, so changing the current contract cannot rewrite historical fixtures with 64-channel strides.

## 4. Voices and event capacity

**Keep maxVoices=32 and 32 steal-fade slots.** More arrangement channels are useful without 64 simultaneous oscillators. Thirty-two is not sufficient for a promise of 64 sustained single-note channels, or 64 six-note chords; M16 must not make that promise. All channels share the existing allocation/stealing policy, chord-member order, voiceOverflow reporting and 2 ms fades. Do not reserve voices per strip, make high channels lower priority, or discard notes based on a CPU estimate. UI/help should distinguish channel count from polyphony.

Increasing to 64 voices would require changing hard-coded `[Voice;32]`, `[Fade;32]`, glide mapping arrays and occupancy diagnostics, not just contract metadata. It would change stealing and therefore old PCM unless old songs retained a 32-voice policy. For identical heavy voices, a simple cost model is `T=F+V*d+Tails*f`: going from 32+32 to 64+64 approximately doubles the voice/fade portion, not necessarily the whole block. Its delta is `32*d+32*f`, plus allocation scans and additional active strips. M14's full-feature stab mean was already **988.51 µs** against 950 (§27.5/report round 4), so there is no measured headroom supporting that increase. No measured `d` or `f` is available here; a microsecond prediction would be invented. Defer increased polyphony to a separately measured slice.

Freeze event storage at **1024 entries**, with logical capacity **256 for every v1–14 song** and **`max(256,16*N)` for v15**. This preserves the established event budget for N<=16 and scales the budget at the same 16-events-per-channel ratio above it. It also preserves overflow behaviour for old files and their N=16 v15 equivalents. The larger array is preallocated, not a promise that every legal ratchet/gate combination fits.

One Xf1+Gxx cell can enqueue 16 note events plus 16 gates: **2048 events for 64 channels from one row**, before overlap. Long gates and ratchets can span later rows. Keep deterministic drop-newest overflow and eventOverflow; retain existing serial/group advancement and gate-before-note priority. The 64-busy stress fixture must report event loss separately from voice stealing. Implement a 10-bit rank and gate bit 10 (timestamp shift 11, rank mask 1023) in the packed sort, or an equivalent exact ordering. Update its span overflow guard, scratch arrays and radix passes; copying the old `<<9`/`&255` path is incorrect. Preserve all 256-capacity legacy queue tests and add wrap/tie/overflow tests for 1024.

## 5. Exact idle-strip rule and RNG compatibility

Distinguish **silent DSP** from **dormant controls**. A channel with no voice, a zero crossing, a mute, or a zero fader is not sufficient for either.

The DSP may skip a sample only if its actual dry and throw input pairs are exactly zero; both LP states, HP and EQ histories are exactly zero; both drive oversamplers report idle; the widener has zero nonzero-history horizon, zero HP history and no tap crossfade; and width/widthHz ramps are settled. Voice-steal fades and sampler-detach residuals must already be included in the input buses. Preserve existing `zap` (<1e-20) state cleanup; introduce no additional amplitude threshold, tail timeout or approximate silence detector.

Control advancement continues when DSP is skipped: smoothing/modulation, free LFO phase and wrap RNG draws, synced LFO state, slides/lanes/live state, HP bypass crossfade, width control transitions and the 16-sample coefficient schedule. Advance idle oversampler position exactly as today. Do not stop global delay/reverb/duck/master state because channel inputs are silent. Width zero invalidates its ring/filter once in O(1), as §27.4 requires.

Make settled channels cheap using a second, cached control fast path:

1. Track dirty targets, moving Param states, effective LFO modulation, HP/width transitions, lane applications and pending events. Re-evaluate eligibility whenever any of them changes. A settled Param must be a true fixed point of the existing recurrence, including signed-zero behaviour; legacy smoothers can stall short of the target, so `value!=target` alone is not a sufficient list of *moving* controls.
2. Cache the 32-value channel snapshot and coefficients. Do not rebuild it or recompute unchanged `tan`/EQ powers on each sample. Preserve the exact arithmetic and the frame on which a changed coefficient becomes observable. Dirty state is processed before the first affected sample, including a live write or command arriving between one-frame process calls.
3. Continue the free-running f64 LFO recurrence and wrap draws in their original order even at depth zero. Waveform math may be omitted when its value has no consumer (effective depth exactly zero), provided pure synced-noise caches are refreshed correctly when observed. Do not replace repeated phase additions or smoothing with an elapsed-time multiplication/power: different rounding breaks exactness. Active modulation and ramps still pay their full control cost on a silent strip.
4. On wake, use the already-advanced controls and existing zero/aged histories. Do not reset phases, catch up a frozen ramp in one sample, introduce a wake fade, replay stale width samples or alter pan/send multiplication order. A normal trigger's attack is unchanged. This guarantees no *additional* discontinuity due to the idle optimization; it does not make every deliberately abrupt live parameter change click-free.

The required equivalence is PCM-bit equality against a version-matched, always-advance reference, through silence, reactivation, width tap edits/tails, HP transitions, automation, free/synced random LFOs, mute/unmute, oversampling, stolen voices and sample detaches. Also compare control/RNG state where observable. A conservative implementation may keep inexpensive clock bookkeeping on every declared strip; “almost nothing” is enforced by the padded-channel cost gate below, not by freezing time.

Preserve the legacy random schedule explicitly:

- Channels 0–7 and global FX keep the original `rng=Rng::new(seed)` and all its draw ordering. Channels 8–15 keep `upper_rng=Rng::new(seed ^ 0xa511e9b3)` and their original ordering. Initialize the same first 16 LFOs with the same two draws each.
- For v1–6, retain the current **16-strip legacy control extent**, including padded channels 8–15. Their wire count is still 8. For v7–14 the control extent is 16. New channels must neither initialize from nor draw from those shared streams. This avoids changing old upper-channel noisy voices merely because the capacity grew.
- For v15, retain those two streams for the first 16 slots. Keep absent slots below 16 as default, silent clock slots, so an N<16 song and its default-padded N=16 form have the same low-channel random schedule. They are not addressable by v15 notes, lanes or previews. Declared channels 16–63 each get a separate `Rng::new(probability_hash(seed ^ 0xa511e9b3,0,0,ch,0))`; its LFO consumes the first two draws and its voices/fades use that same per-channel stream in existing render order. Reset only under existing reset semantics, never on idle wake.
- Default-padding a v15 N=16 song to N=64 must leave its PCM unchanged. Extra declared strips cannot perturb the first 16 RNG streams. Adding actual voices can of course change global voice stealing, sends and the mix. Do not promise isolation from those musical effects.

## 6. Status layout and ABI

Freeze **ABI 6, statusVersion 7, 98 u32 words = 392 bytes**, with unchanged production export signatures. Keeping ABI 5 is unsafe: `audio/wasm.ts` checks ABI before creating fixed-size views/copying into `dt_upload_ptr()`, while the old engine exposes only a 2 MiB upload buffer. A status-only bump would not reliably prevent that host/engine mismatch. This is an ABI layout/capacity break even though the function list is unchanged.

Keep the first 12 words, extend the contiguous meters, shift subsequent old fields by 48, and append the second trigger word and channel count:

| Word(s) | Field / type |
| --- | --- |
| 0 | statusVersion = 7, u32 |
| 1, 2 | framesLo, framesHi |
| 3 | playing |
| 4, 5, 6, 7 | orderIndex, pattern, row, tick |
| 8, 9 | appliedRevision, errorFlags |
| 10 | trigBitsLo (former trigBits), channels 0–31 |
| 11 | activeVoices, primary voices only, maximum 32 |
| 12–75 | channelPeak0..63, f32 bits |
| 76, 77 | masterPeakL, masterPeakR, f32 bits |
| 78 | lastLoadError, i32 |
| 79 | passCount |
| 80, 81 | rowStartFrameLo, rowStartFrameHi |
| 82 | samplePoolUsed |
| 83, 84 | samplesReadyLo, samplesReadyHi |
| 85 | samplePoolCapacity |
| 86 | lastSampleError, i32 |
| 87 | outputLatencyFrames |
| 88, 89 | chaseState, chaseGeneration |
| 90, 91 | chaseOrderIndex, chaseRow |
| 92, 93 | chaseLaunchFrameLo, chaseLaunchFrameHi |
| 94 | chaseError, i32 |
| 95 | chasePrerollRemaining |
| 96 | trigBitsHi, channels 32–63 |
| 97 | channelCount, persistent; current addressable count |

Other fields are u32 unless marked otherwise. `channelCount` is 16 for decoded v1–14 (including legacy padding), N for v15, and 16 initially. A failed load leaves it unchanged. Bits use `1u32 << (ch & 31)` in word 10 or 96; high-word bit 31 is channel 63. `dt_status_ack` clears words **9,10,12–77,96** only. All other persistent fields survive, including last errors with their existing semantics. Apply the same trigger/peak clearing to hidden-preroll and reset paths; removed/nonaddressable channels have zero meters/bits after replacement. The status layout does not vary with N.

Ship matching generated Rust/TS contracts, worklet and wasm. Reject ABI mismatch before views/uploads, and check status version/word count before decoding. Status indices change in every fixture/benchmark using raw offsets. Old recorded status traces must be compared field-by-field after this documented remapping; raw status-buffer equality is not a compatibility requirement. PCM equality is.

## 7. Compatibility, duckSource and structural edits

Preserve v1–14 PCM bit for bit on the same backend/toolchain and semantic control schedule. Keep existing goldens; before implementing M16 capture M15-enabled driveBias values 0/0.1/0.2/0.3/0.4, ramps and steals, M14 width/knock/128-lane cases, and all five demos as actually committed after M15. Hash source, contract, input blobs, native/wasm artifacts and callback schedules. Do not silently refresh old expected PCM. No claim of native/wasm cross-backend bit equality is added.

In particular, preserve floating-point summation and command/event order, first-16 RNG use, 32-voice allocation/stealing, legacy 256-event overflow, frozen-row behaviour, chase ordering and budgets, note eligibility and all `since`/legacy parameter migrations. M15 bias 0.2 stays its exact M13 branch; v1–13 reserved bias bytes still install 0.2 even if NaN. M14 width/knock neutral paths remain exact. Channel expansion does not reset or rescale historical lanes, introduce automatic gain compensation, or change note-chase's documented inability to recover voices lost to historical steals.

Freeze `duckSource` at **0–64, 64=none**, with channel indices 0–63, default 0, enum/step-only automation, still `since:1`. It must not use N as its sentinel: that would reinterpret data whenever the count changed. A v15 explicit base value must be an integer `<N` or 64 (`badEnum` otherwise). A v15 duck lane point must decode to `<N` or 64 (`badLane` otherwise). For live v15 writes, keep existing round/clamp-to-range behaviour, then ignore selectors in `[N,63]`; NaN releases. The detector checks the song's addressable count, not just maximum capacity.

Migrate old values **before** validation against the new range:

- v1–6: validate 0–8, map 8→64; real channels 0–7 unchanged.
- v7–14: validate 0–16, map 16→64; real channels 0–15 unchanged.
- Old pattern duck points are step-only. Decode their selected enum using the old f32 operation order/range (8 for v1–6, 16 for v7–14), map the old none selector to 64, then encode `q'=round(value*65534/64)`. Keep pointEmpty=65535 untouched. Apply the same 0–16 migration to **song-lane points in v8–14**. Do not reinterpret an old q directly over 0–64 or simply multiply q: that selects different channels.
- Keep compatibility for old live callers on an old loaded blob: their duckSource live selector still uses the historical runtime 0–16 domain and maps 16→64 internally. The ABI-6 web path migrates saved songs to v15 and sends the canonical 0–64 domain. This distinction belongs in the loaded-song version policy, not in generic parameter `since` handling.
- Saved-song JSON migration maps duck base values, normalized pattern/song points, and **macro endpoints in parameter units** before sanitizing. First apply all earlier migrations, then 16→64. Legacy MIDI control scaling must be version-aware when retaining raw old playback; newly migrated UI bindings expose the current range. A neutral v15 conversion of a legacy eight-channel file uses N=16, retaining the existing padding model.

Require an exhaustive small conversion test over all 65,535 nonempty point codes for each historical duck range, especially half-step boundaries: compare actual old enum selection to new selection after migration. Quantization is safe for selected integers (new step spacing is roughly 1024 codes), but the test must use the old f32 evaluation, not assume ideal-real rounding. Unrelated lane point bytes stay unchanged.

Count edits are structural: **changing effective channel count requires replace mode (1)**. An edit-mode (0) load with a different effective count returns `badHeader` transactionally; v1–14 effective count here is 16. Replacement follows current stop/panic/reset policy, so removed-strip voices, fades, queued events, width history, live overrides and chase state cannot leak into another channel. Ordinary same-count edits retain current history and frozen-row rules. Do not add an implicit all-channel reset to ordinary legacy edits.

Web additions append default strips/cells and preserve existing IDs. Removing channel k compacts every pattern row (and ghosts), channel settings, selections, channel-bound MIDI bindings, macros and pattern/song lane targets: remove references to k, decrement higher channel numbers, and re-encode IDs, including the 16↔15 bank boundary. Duck selectors on k become 64; higher selectors decrement; migrate both base and step points and macro endpoints. This is one undoable edit using existing destructive-edit UX, never a partial mutation. Fixed macro binding IDs 4096–4103 remain fixed. Enforce N in grid/mixer/navigation/generators/previews/meter display, and make `padChannels` use the song's count rather than the maximum. Preserve existing throw shortcut and MIDI defaults; do not retune demos in the engine expansion.

Compatibility tests must include old→max→old bank reuse, N=1/15/16/17/31/32/33/63/64, live/lane/command/chase access at both ID-bank boundaries, bits 31/32/63 and ack, duck none and high-channel sources, sparse lane compaction/precedence, probability/conditions, negative microtiming, overlapping gates/ratchets, previews, failed loads and hidden edit/sample restarts. Test empty/fewer-pattern decoding so stale cells and removed targets never become reachable. Retain the existing supported sample-rate behaviour; M16 does not resolve the unrelated contract-vs-ABI minimum-rate discrepancy (contract says 8000, current `dt_init` accepts >=22050).

## 8. CPU gates and what must pass

These are **proposed future acceptance workloads**, not work performed during this review. Use the existing reference machine after M15's measurement run has finished, pinned core, same Node/compiler/backend and original harness timing boundaries. Record source/wasm/input hashes, occupancy, active strip histories, effective lanes, rate, warmup and host load. Ordinary audio: 100 warmup groups and 1000 timed groups, each representing 128 frames at 48 kHz. Retain both actual 128-frame calls and the existing 128 one-frame preview/steal calls. Report peaks even where the pass/fail gate is a mean. Retain cold requests separately; do not discard GC/JIT or scheduling spikes.

“Busy” below counts channels producing voice or strip-tail audio, not a claim of one primary voice per channel. Choose explicit channel sets: A16=0–15, B16=48–63, A32=0–31, B32=32–63, ALL=0–63. The separated sets expose high-index/second-bank costs; channel allocation order remains deterministic.

Build the new audio fixtures from the existing `tests/m14-encoder.mjs::workload` instrument/global settings, with the listed channel/voice/lane overrides, MIDI note **33**, velocity **32**, and E scale **1** unless an existing extreme test specifies otherwise. Use single-note hits for per-channel occupancy fixtures; keep the existing six-note stab chords in retained steal stress. For new distinct lane i at point k, use `q=1000+((379*i+7919*k)%62000)`, i=0–127 across both scopes, with pattern points on every row and song positions `floor(k*8192/pointCount)`. Put cutoff in pattern lanes and widthHz in song lanes for the 128-exp case. Steady 32-primary/no-fade occupancy uses held sub or single-note stab with sustain 1; percussive variants use the existing 32 preview hits before each 128-frame block, while continuous-steal variants issue one rotating hit before each one-frame call. Assert the resulting occupancy rather than assuming a decaying membrane stays alive for the full run. Freeze encoded fixtures/hashes before timing, so these variants cannot silently become cheaper between builds.

| Gate | Exact workload and acceptance |
| --- | --- |
| Retained baseline | Run the unchanged M14/M15 workload matrix on the accepted M15 and M16 binaries, adapting only the documented ABI/status reader. Existing absolute gates and the narrowly inherited exceptions below apply. Five interleaved A/B pairs; median per-workload audio mean ratio M16/M15 <=1.01. Do not weaken a stricter retained gate. |
| Empty capacity | v15 N=1,16,64; no notes/lanes, default channels, then silence after nonzero tails have drained. Measure controls, row boundaries and stopped/playing output. N=64 versus N=16 median added cost <=min(25 µs, 5% of N=16 mean) per 128 frames. This numeric margin is a proposed acceptance budget, not an estimated measurement. |
| 64 declared, 16 busy | N=16/A16 versus N=64/A16, identical instruments/notes/32 primary voices, first with zero lanes/width, then retained M14 64+64 lanes (79 exponential), full FX and width 2 on busy strips. Extras have default settled controls. Require exact padded-song PCM, <950 µs mean and the same <=min(25 µs,5%) padding delta. Also run N=64/B16 for high-channel functional coverage and <950 µs; do not demand its noise PCM equal A16. |
| 64 declared, 32 busy | N=64/A32 and B32, 32 sustained mono notes, one per channel, no steals in the steady variant. Separately rotate retriggers so the existing 32+32 primary/fade limit is reached. Test kick, sub with M15 drive/bias, single-note stab, membrane and mixed variants; width 0 and 2, drive oversampling off/on, full FX. All ordinary variants must meet <950 µs. A chord fixture must assert actual voice/strip counts rather than calling 32 chords “32 voices.” |
| Maximum lanes at expanded count | N=64, exactly 64 pattern +64 song lanes on disjoint targets, **128 distinct moving exponential targets**, all unmasked; distinct endpoint sequences defeat grouping. There are now 15+64×4=271 available exponential targets, so M14's 79-exp+49-other workload no longer covers the maximum. Choose cutoff and widthHz on all 64 channels, one target per scope/channel; sweep within legal ranges. Run with 16 and 32 busy strips, widths 0/2, <950 µs. Separately retain 0,8+8,64+0,0+64, identical, constant, step and masked lane cases. |
| Tails and wake | Rotate note bursts through ALL; stop primary voices and let width/LP/HP/EQ/drive/fade/detach histories remain. Width 2, delays 1 and 30 ms, cutoff 100/8000, simultaneous 20 ms tap edits, width-zero settling, oversampling off/on. Include 64 simultaneous nonzero strip histories with <=32 primary voices. <950 µs mean, exact skip-on/off PCM; no silent tail drop. |
| Row/event work | 240 BPM, ticks 1 and 16, swing 0 and .45, commands on all 64 strips including no-note cells, pattern/order wraps and target turnover, probability/conditions and microtiming ±48. An ordinary 64-note/no-ratchet row must not overflow the 1024 queue; assert occupancy/trigger bits. Measure boundary peaks and <950 µs mean. Separate Xf1+Gff overlap deliberately exceeds capacity: assert deterministic flags/order and retain its timing as overload stress. |
| Prefix preparation | N=64,P=64,O=128, destination `(127,63)`=8191; 64 lanes/pattern, song layouts 64×512 points, 8×4096, and 64×0. Chase off/on; 16-busy and 32-busy sustained-group variants, controls on all strips, unique exponential ramps/cache pressure and target turnover. Preserve 256 prefix rows per process call, <900 µs preparation peak and both tight-loop and scheduled launch <100 ms. Repeat 10 warmed traversals after 10 warmups, plus retained cold-request records. Do not lower row budget to hide cost. |
| Preroll/launch | N=64 with 16 and 32 busy, full lanes/width/M15 DSP, existing 16/32-row matrix at 48/96 kHz, chase off/on, pending gates/microtiming, restore/edit/sample restart and cancel. Preserve existing budgets: the first 32 hidden-audio callbacks render at most 128 frames each; subsequent callbacks render at most 256 at 48 kHz and 128 at 96 kHz. Restart that warmup counter on every preparation, as now, and preserve launch protocol. New ordinary cases must meet <2000 µs/<1000 µs peak respectively. Count actual restored/steal occupancy. |
| Load/edit service | Maximum **3,830,980-byte** dense blob, tiny N=1, N=16 legacy, and invalid-final-record blobs; both banks, replace/edit where count-compatible, during ordinary audio and hidden preparation. 10 warmups+100 measured services, at 48/96 kHz. Time upload copy + synchronous decode/apply + next process(128) against <2666.667/<1333.333 µs. Include same-count maximum→small-pattern reuse, count-change rejection/replacement, and existing serial sample-upload interleaving. Report component and combined times. No memory growth. |
| 64 busy overload | ALL triggered every row and rotating one-frame previews, chord and long-release variants, full FX/width/128 moving lanes, 32 primary +32 fades where attainable. All 64 can carry audio histories, but cannot hold 64 primary voices. Report means/peaks, voice steals/event overflow and finite deterministic output; **950 µs is diagnostic for this overload row, not a newly promised acceptance limit**. No crash, corrupt state, missed required status or nondeterminism is allowed. |

All new ordinary 16-/32-busy, lane, tail, preparation, preroll and service cases above **must pass** on this machine before unqualified M16 acceptance. Merely exceeding 16 channels does not make a case exempt. The declared overload row is intentionally performance-informational; this distinction does not authorize dropping channels, lanes, tails or control updates in any render. If ordinary cases fail after exact optimization, report the failure and obtain an explicit scope/acceptance decision; this review does not grant one.

Keep §27.5's **five specific inherited exceptions**, without turning their observed values into new limits:

| Inherited workload | Recorded M14 result | Original limit |
| --- | ---: | ---: |
| Full-feature stab, one-frame steals, 128 lanes, width 2 mean | 989 µs (988.51 in report) | 950 µs |
| Full M14 96 kHz preroll, 16 rows peak | 7836 µs | 1000 µs |
| Full M14 96 kHz preroll, 32 rows peak | 1291 µs | 1000 µs |
| M9 dense prefix, cold first request peak | 10051 µs | 900 µs |
| Note-chase preparation peaks, one repeat in three per layout | Worst 1264 µs | 900 µs |

Rerun and retain these raw failures in the shared baseline comparison; do not require M16 to fix the historical M14 quiet-machine backlog as a precondition. Conversely, do not copy an exception onto a larger N=64 fixture just because its label says “preroll” or “stab.” Include paired preparation/preroll peak distributions and totals, investigate systematic new regression, and preserve the requested quiet-machine follow-up separately. The <=1% median audio regression condition does not excuse new extreme callback stalls. §27.5 recorded GC/JIT explanations for some spikes, but also unexplained misses; there is no blanket GC waiver, no accepted service exception and no accepted 100 ms preparation-total exception.

### Cost estimates and their limits

The relevant model for adding channels is `T = shared FX + voice/fade DSP + active-strip DSP + channel controls + lane/event work`. Increasing the channel count does not multiply all of T by four, and keeping 32 voices does not keep T constant.

- The naive extra-control operation counts in §3 explain why an early silent-control fast path matters. For 48 extra idle channels, the proposed 25 µs budget allows **25,000/(48×128)=4.07 ns per extra strip-sample**, including all extra copies, scans and row work. This is a budget division, not a claim that the current or proposed code reaches it. The 5% condition can be stricter.
- M14's 128-lane mean of **754.79 µs** leaves **195.21 µs** under 950. Spending all that on 48 extra strips would allow 4.07 µs per strip/block, or 31.77 ns per strip-sample. That is only a headroom calculation for that recorded fixture; new voices/tails/controls compete for the same margin.
- Moving from 79 to 128 exponential lanes adds **49×128=6272 exponential evaluations per block** in the distinct case (16,384 instead of 10,112). M14's exact prepared-power path reduces each evaluation's cost but does not eliminate it. No timings here establish that those evaluations fit the margin.
- Maximum upload bytes grow by **3,830,980/1,465,540 ≈ 2.614×** relative to M14's maximum, while cell validation grows 4×. The report's older **16–19 µs** copy measurement used a **991,876-byte v12** blob. A copy-only extrapolation from that measurement is **16–19 × (3,830,980/991,876) ≈ 62–73 µs**, assuming equal effective bandwidth. This is not a matched v15 prediction and must not be used for acceptance. Decode includes validation, bank reuse and resets and cannot be inferred from the transfer ratio. In particular, M14's round-3 hidden 96 kHz service peak **1289.79 µs** had only **43.55 µs** to spare. Larger loads require a real combined-service gate; passing process-only audio is insufficient.
- Full DSP on 32 active strips rather than 16 adds approximately `16*c_strip` per block at equal per-strip settings, plus control changes; 64 active histories add `48*c_strip`. `c_strip` has not been isolated here and varies with width, drive and filters. No absolute microsecond estimate for it or for doubling voices is justified by aggregate M14 measurements.

If synchronous service fails, redesign the load path explicitly before acceptance; the 4 MiB allocation alone is not a solution. Keep atomic application/revision and serialization with sample operations. This review freezes the current synchronous ABI shape, not an undocumented asynchronous success protocol.

## 9. Answers to §30.2, indexed

1. **Fixed 16/u16 assumptions and cost:** §3 inventories the code paths and provides memory/operation counts. There is no current Rust u16 channel mask to widen; status is u32, lane masks already u128, and raw ID-indexed maps are a separate problem.
2. **Channel IDs:** preserve 256–767; add 2048–3583, stride 32, extension since 15; leave instruments and macro IDs unchanged (§1).
3. **Dense/sparse and upload:** dense N wins for this slice; maximum 3,830,980 bytes, upload 4,194,304. The specified sparse-column alternative tops out at 3,831,492 and needs the same capacity (§2).
4. **Voices:** keep 32+32 fades; adequate for expanded arrangements, explicitly not 64-note guaranteed polyphony. Raising the limit lacks measured headroom and needs a separate compatibility policy (§4).
5. **Idle strip:** exact zero histories/inputs, full tail accounting, continuing controls/RNG, cached fixed-point controls and coefficients, no wake reset/fade; verify exact reference equality and padded-capacity cost (§5).
6. **Status/ABI:** 98 words/392 bytes, 64 contiguous meters, two trigger u32s, channel count, status 7 and ABI 6, unchanged export signatures (§6).
7. **Gates/exceptions:** all new ordinary cases must pass; 64-busy overload timing is explicitly diagnostic. Carry only the five named historical exceptions and keep raw failures/regression comparisons (§8).
8. **Compatibility:** old wire formats, RNG schedules, float/event ordering, 32 voices and old overflow limits remain; migrate duck base/pattern/song/macro/live semantics explicitly; capture actual M15 goldens before implementation (§7).

Sections 1–8 are the proposed replacement/frozen form of §30.1. They are recommendations awaiting the plan's normal review/freeze process, not a claim that this review modified or accepted the milestone.
