# M19 spec review (written as M18) — proposed frozen §34.1

This review was written on 29 November 2026 as the M18 review of §33. The milestone became M19
(§34, song version 18) the same day, because the unmerged channel-effects milestone already held
M18. Read version 17 as 18 and M17 as M18 below. §34.3 lists the re-check due before building.

Reviewed 29 November 2026. Review only: this file is the sole change made by this review. No builds, tests, benchmarks, or state-changing git commands were run. Sizes and operation counts below are calculations from the code and contract; historical timings are identified separately. The pre-existing changes to `PLAN.md` and the draft M18 plan were left alone.

**Recommendation:** blob version 17, instrument count M in header byte 15, 1–64 slots, a second instrument ID bank at 8192, and replacement for any count change. Keep the existing same-count edit/voice/chase semantics, 32 primary voices, 32 steal fades, ABI 6, status 7, and the 4 MiB upload buffer. Maximum blob: **3,843,268 bytes**, leaving **351,036 bytes**. Do not expand live automation to instruments as part of M18.

Sections 1–7 below are the proposed frozen replacement for §33.1; section 8 indexes every §33.2 answer. This is a recommendation for the plan's review/freeze process, not a declaration that M18 is implemented or accepted.

Sources: `../spec/contract.json`; `src/{contract,song,engine,voice,note_chase,scheduler,params,memory,lib,membrane,shaping}.rs`; the M16/M17 compatibility tests and workload encoders/harnesses; `../scripts/gen-contract.ts`; web song/parameter/encoder, macro, audio bridge, preview and preset application paths; `../tools/legacy.ts`; the M18 draft and its motivating Salt Lantern §31.7 (`../plan/done/demo-salt-lantern.md`); §30.3–30.4 in `../plan/pending/m16-64-channels.md`; `M16_SPEC_REVIEW.md`; §32.1–32.4 in `../plan/pending/m17-eq-q-chord-rim-chase.md`; §27.5 and §29.4 in the M14/M15 plans; relevant M16/M17 reports. The checked-out contract is blob **16**, ABI **6**, status **7**. M16's review predates its implementation; §30.4, rather than the review's original acceptance hopes, is authoritative about its CPU status.

## 1. Counts, header, validation and ABI

| Item | Frozen value |
| --- | --- |
| Current blob version / accepted versions | 17 / explicitly 1–17 |
| Maximum / new-song / historical instrument counts | 64 / 16 / 16 |
| v17 instrument count | Header offset 15, one unsigned byte named `instrumentCount`, integer 1–64 |
| v1–16 offset 15 | Reserved, must remain 0; decoded M is exactly 16 |
| Header size / other reserved header bytes | 64 bytes / offsets 32–63 remain zero |
| Instrument record | 256 bytes: u32 kind, then 63 f32 parameters, indices 0–62 |
| Channel count | Existing N=1–64 in byte 12 for v15–17; historical rules unchanged |
| Cell / rows / patterns / orders | 12 bytes / 64 / at most 64 / at most 128 |
| Pattern lanes / song lanes / points | 64 per pattern / 64 / 4096 per song lane, 32768 aggregate |
| Primary voices / steal fades / chord members | 32 / 32 / at most 6 |
| Sample slots | 64, independent of instrument slots |
| Upload capacity | 4,194,304 bytes |
| ABI / status | 6 / 7, still 98 words = 392 bytes; export signatures unchanged |

Add separate generated limits `defaultInstrumentSlots=16` and `fixedLayoutInstrumentSlots=16`, and `blob.variableInstrumentsSince=17`. `limits.instrumentSlots=64` is capacity, never a historical wire count. Store decoded `Song.instrument_count` independently of its allocated array length. Initial engine state and new web songs have M=16, retaining the existing initial instrument contents. Appending adds an empty kind-0 record. Removing the last slot is forbidden: M cannot become zero.

The v17 header's zero, 65–255, and an old-version header with a nonzero byte 15 produce `badHeader` (-12). Do not interpret zero as 16 in v17. Unknown versions remain `unsupportedVersion` (-2). Preserve checked offset arithmetic, exact total length, zero padding, finite values, kind/parameter validation, and transactional bank application.

For v17, cell instrument values are **0 or 1–M**, including instrument-only cells and note-off cells; above M is `badCell` (-8). Zero retains the channel's inherited instrument; it is not a new silent-slot selector. Empty kind-0 slots are valid references and produce no new voice. Older cells retain the 0–16 bound, irrespective of allocated capacity.

`channel.defaultInstrument` stays parameter index 8, default 1, enum, `smoothMs=0`, `automation=none`, originally `since:1`. Its current metadata maximum becomes 64, with a documented range expansion since 17. Decode explicitly validates **1–16 for v1–16**, **1–M for v17**, returning `badEnum` (-7) for an invalid finite selector. Do not set the whole parameter's `since` to 17: that would discard old defaults. Nonfinite handling remains the existing `nonFiniteParam` (-6).

Live writes to this *channel* parameter retain historical behavior on old songs: round and clamp to 1–16. On v17, round and clamp to the public 1–64 domain, then ignore results above M. Infinity remains ignored and NaN releases the override. Changing a default does not retroactively rewrite current inherited instruments, frozen rows, queued hits or playing voices; retain the existing reset/play rules. Preview arguments likewise accept 0 (inherit) or 1–M; values above M are ignored before narrowing the u32 argument to u8. Keep old previews limited to 16.

**Validation-cache requirement:** `song.rs` currently keys reuse of validated cell bytes only by version (`validated_cell_version`, near lines 655–715). That is insufficient once validity depends on M. Key it by `(version, M)` or conservatively invalidate on any M change. A bank that validated instrument 64 must not accept the same cell bytes in an M=16 blob. This matters even on a count-change *edit* that will ultimately be rejected, since decoding into the inactive bank happens before the structural check. Keep the failed-partial-pass invalidation and within-invocation repeated-row optimization. Channel-count changes do not create an instrument bound; M does.

No ABI/status bump is needed: neither exports, status words, nor upload capacity change. Older ABI-6 engines reject v17 as an unsupported blob before applying it. Ship matching generated metadata and wasm, handle that error, and track both last-sent counts in the web bridge; on rejection mark them unknown and force the next load to replace, as the channel bridge does today. No `instrumentCount` status word is introduced.

## 2. Exact wire layout and maximum

For v17 let P=pattern count, O=order count, A=sum of counted pattern lanes, S=song-lane count, Q=aggregate song-lane points. Define `align4(x)=(x+3)&~3`. N and M are independent. All scalar values are little-endian.

| Section | Offset and bytes |
| --- | --- |
| Header | 0, 64 |
| Global parameters | 64, 64 × 4 = 256 |
| Channel parameters | 320, 128N |
| Instruments | `I=320+128N`, 256M |
| Orders | `D=320+128N+256M`, 2O; zero-pad to `C=align4(D+2O)` |
| Dense pattern cells | C, `P×64×N×12 = 768NP` |
| Pattern-lane count table | `L=C+768NP`, P u16 counts, zero-pad to `align4(2P)` bytes |
| Pattern-lane records | `L+align4(2P)`, 132A, pattern-major |
| Song-lane suffix | Immediately following, 4 bytes, including when S=0 |
| Song lanes | S records, each 8-byte header followed by 4 bytes per point; `8S+4Q` aggregate |

```
totalLength = align4(320 + 128N + 256M + 2O)
            + 768NP + align4(2P) + 132A + 4 + 8S + 4Q
```

Bounds: `1<=N,M,P<=64`, `1<=O<=128`, `0<=A<=64P`, `0<=S<=64`, `0<=Q<=32768`, at most 4096 points per song lane. Preserve lane-target uniqueness, interpolation permissions, point order/position bounds, and rejection of counted `laneUnused`, truncation and trailing bytes. Instruments still cannot be lane targets.

At N=M=P=64, O=128, A=4096, S=64, Q=32768:

| Component | Bytes |
| --- | ---: |
| Header + globals | 320 |
| Channels | 8,192 |
| Instruments | 16,384 |
| Orders (no padding at this O) | 256 |
| Cells | 3,145,728 |
| Lane count table | 128 |
| Pattern lanes | 540,672 |
| Song suffix + lane headers | 516 |
| Song points | 131,072 |
| **Maximum** | **3,843,268** |
| **4 MiB minus maximum** | **351,036** |

The prefix through orders is 25,152 bytes. The margin is approximately 8.369% of capacity. The v16 maximum is 3,830,980 bytes: M18 adds exactly `48×256=12,288`, approximately 0.321%. At N=16,M=64 the maximum is 1,477,828; at N=M=16 it is 1,465,540. The minimum v17 blob, N=M=P=O=1 with no lanes, is 1,484 bytes. These figures were checked by a small integer calculation, not by rendering or loading a blob.

Do not rewrite historical layout constants. v1–6 have 8 wire channels, instrument/order offsets 1344/5440, and 16 instruments. v7–14 have 16 wire channels and offsets 2368/6464. v15–16 have `I=320+128N`, `D=I+4096`. Only v17 has `D=I+256M`. Historical cell widths, v1's absent lanes, v2–12 dense eight-lane records, v13+ counted lanes, and v8+ song suffix remain as implemented. Legacy encoders/converters must use 16 explicitly and restore byte 15 to zero; raising `LIMITS.instrumentSlots` must not make `tools/legacy.ts` copy 64 records from an old fixed offset. Reject unsupported down-conversion rather than truncating high slots or references.

## 3. Instrument parameter IDs and actual consumers

Freeze **one-based** slot `s`, parameter namespace index `i`:

```
instrumentParamId(s,i) = 1024 + (s-1)*64 + i     for 1 <= s <= 16
                     = 8192 + (s-17)*64 + i    for 17 <= s <= 64
0 <= i < 64
```

Add generated Rust/TypeScript codecs alongside the channel codecs. Encoding noninteger arguments or values outside these slot/index bounds fails (`None`/`undefined`); decoding noninteger/out-of-bank IDs fails. Decode returns `(slot,index,bankSince)`, with bankSince 1 or 17. The codec describes a namespace, not whether a parameter is assigned or supported by an API. Index 63 remains reserved and has **no f32 field**; index 0 is common gain, not the record's kind. Validate assigned parameters against instrument kind and parameter `since` wherever a consumer actually needs that information.

Contract banks: `{base:1024, firstSlot:1, slotCount:16, stride:64, since:1}` and `{base:8192, firstSlot:17, slotCount:48, stride:64, since:17}`. Keep `paramIdSpace.instrument.slots=64`: it denotes namespace width, not the number of instruments; existing web parameter arrays use this minus one to allocate 63 values.

| IDs | Meaning |
| --- | --- |
| 0–63 | Global namespace, assigned parameters only |
| 64–255 | Reserved |
| 256–767 | Channels 0–15 |
| 768–1023 | Reserved |
| 1024–2047 | Instrument slots 1–16 |
| 2048–3583 | Channels 16–63 |
| 3584–4095 | Reserved |
| 4096–4103 | Existing eight web MIDI macro bindings |
| 4104–8191 | Reserved |
| 8192–11263 | Instrument slots 17–64 |
| 11264–65534 | Unassigned/reserved |
| 65535 | Existing laneUnused sentinel |

Examples: `(16,0)=1984`, `(16,63)=2047`, `(17,0)=8192`, `(17,63)=8255`, `(64,0)=11200`, `(64,63)=11263`. A contiguous `1024+64*(s-1)` expansion would collide with both channels and macros; it is forbidden.

**Current usage:** Rust's `Params::set_live` accepts global and channel IDs only (`params.rs:1018`); `target_key`/lane validation likewise exclude instruments. Web `model/params.ts::paramForId` explicitly excludes instruments, and macros require automatable global/channel targets. There is currently no engine instrument-ID edit API. Instrument knob changes/preset application alter the song's parameter arrays and send an edit blob. Preset/chord auditions in `app/preview.ts` render a separate preview song in a worker; the low-level `dt_preview_on` accepts a slot number, not a parameter ID. Cells, defaults, `Hit.instrument`, voice references and note chase all carry slot numbers, not these public parameter IDs.

M18 preserves that boundary: instrument IDs from **both** banks remain ignored by `dt_set_live`, rejected as `badLane` by both lane formats, and invalid as macro targets. No extra Params, smoothing tables, automation targets or target masks are created for them. Internal lane target storage remains **2112 keys** (`64+64×32`). The codecs reserve a consistent namespace without inventing an instrument automation feature.

## 4. Load modes, slot identity, voices and chase

Load modes remain **edit=0**, **replace=1**; other mode values return `badEnum` (-7).

| Operation | Required behavior |
| --- | --- |
| Edit with changed effective N or M | Reject with `badHeader` (-12), after candidate validation if necessary, before swapping/applying |
| Replace with changed or unchanged counts | Accept valid blob; perform the existing stop/panic/reset policy |
| Edit with same N and M, including type/parameter/cell changes | Accept valid blob; retain ordinary edit semantics below |
| Slot deletion/compaction, insertion or reorder | Structural web operation; send replace. A same-count permutation has no identity/remap description in the blob, so the engine cannot detect it |
| Failed load | Preserve active bank, applied revision, voices, frozen rows/events, live controls and chase; only existing load-error reporting changes |

v1–16 have effective M=16 for this comparison. A v16↔v17 M=16 edit is allowed when effective N also matches. Count equality does not exempt malformed defaults/cells from validation.

**Removing a slot is not an edit-mode voice-remap operation.** The rejected edit leaves all voices/chase untouched. A successful replacement stops playback, clears primary voices, steal fades, sampler residuals, queued events, current/next rows and audio histories; resets live overrides, sequencing, inheritance and RNG under the existing replace policy; cancels preparation/preroll and applies the new revision. It does not resume playback automatically. Sample-pool data remain allocated/ready: removing an instrument does not free its sample. No old voice, queued hit or saved inherited slot survives to read the renumbered records.

**Type change with the same M:** preserve the existing behavior of `Voice::prepare` (`voice.rs:298–325`). A playing voice stores its birth kind and its own parameter/state copy. On the 16-sample refresh grid it copies live record parameters only when the record kind equals its birth kind; membrane copies only its common first eight parameters. Thus a change from stab to rim, or to empty kind 0, does **not** immediately kill, retrigger or convert the old stab, nor automatically give it a 2 ms fade. It continues with its last applicable parameters and DSP state, until the existing envelope, gate, note-off, retrigger/steal or transport rules end it. Steal fades obey the same refresh rule. If the slot changes back to that birth kind while the voice still exists, matching-kind refresh resumes. There is no slot-generation identity latch in the current engine; M18 does not add one.

Same-kind edits keep each instrument's current live-versus-trigger-latched behavior, including sampler geometry and membrane modal state. Do not relatch pitch envelopes, sampler playback or other trigger-only settings just because M grew. New hits use the active bank's record at trigger time. Already queued hits retain their numeric slot/timing/group, but do not contain a frozen instrument record: they will trigger the new kind, or nothing if the record is empty. Retain note-off, gate and frozen-row ordering. Parameter-keyed pristine-start/modal caches must remain exact after type A→B→A, emptying and bank reuse; they are caches, not playing voices.

**Note chase:** inherited slots and logical held groups are per channel, not per instrument. Keep their existing 64-channel arrays, u8 slot numbers, and at most six members per channel. A successful same-count edit during `chaseState=1` restarts preparation (including hidden preroll), clears logical groups/pending restoration and the replay queue, and replays the edited song toward the same destination/generation, clamping the order index as today. It retains the original request's initial-inheritance snapshot and current live overrides under the existing restart semantics; it does not reinterpret slot numbers because M is unchanged. Eligibility is recomputed from edited records: current sustained-kind rules are 1,2,4,5,6 with their sustain checks, not every kind. Pending gates and microtimed/ratcheted events are rebuilt in replay order with remaining times preserved at launch. The warmup counter restarts.

After launch (`chaseState=2`), an ordinary edit does not initiate another historical replay; already-restored voices obey the playing-voice rule above. A fresh chase reads the new song. Replace cancels chase instead of restarting it. A rejected edit does neither. These rules preserve M17's actual engine behavior: §32.4 found the alleged lost-gate bug in the cut-render tool, not in engine chase. M18 must not reintroduce a purported engine fix or require control-only chase to reproduce uninterrupted oscillator/FX history.

**Web deletion mapping:** block structural slot changes while playing or preparing a chase, matching the channel workflow. Appending at M<64 adds one empty record. Removing one-based slot k at M>1 yields M'=M−1. Existing explicit references below k stay; references above k decrement. Freeze a deterministic fallback for references exactly to k: **slot 1 of the resulting song** for both cell instruments and channel defaults (even if that slot is empty). Existing zero cell instruments stay zero. This fallback is a proposed product choice: deletion can change those notes' sound, but does not silently turn an explicit reference into inheritance. It must be included in the undoable edit and described in the removal UI.

In the web model use the instrument array length as M, validate 1–64 on v17 import, and migrate older saved songs to exactly 16 slots before normal editing. The encoder writes that count and exactly that many records; generators and editors use the song count, not capacity. Keep the default count 16 in preview-song construction as well. Update Japanese labels and the instrument list/editor, preset targets and cell entry limits.

Apply the mapping to all patterns and ghost cells, channel defaults, selections and any stored slot targets, with explicit conversion between zero-based UI indices and one-based wire slots. Invalidate pending preset/chord audition jobs rather than applying a stale result to the fallback slot; higher persistent slot targets decrement. If any stored instrument parameter IDs exist, decode/map/re-encode across the 17→16 bank boundary, dropping bindings to the deleted slot. Current global/channel macro IDs and MIDI macro IDs do not move. Preserve sample indices. Undo/redo restores the entire operation and selects replace whenever counts/identities change. Do not require a replace for a normal same-slot preset parameter edit.

## 5. Engine audit and costs

The draft's “an instrument is a parameter set” is substantially right for steady rendering, but incomplete for decoded storage and trigger caches. A bank-capacity change alone must not add a per-sample scan over 64 instruments.

| Source / assumption today | Change and cost, derived from code |
| --- | --- |
| `contract.rs` generated top-level `INSTRUMENT_SLOTS=16`; contract's defaultInstrument max 16 | Capacity 64 plus distinct default/fixed-layout counts. Changing metadata alone would weaken historical selector validation and corrupt v15/v16 offsets. Range checks stay constant work per selector. |
| `song.rs:226,254`: fixed instrument arrays in both banks | 4096→16384 record bytes per bank, **+12288 per bank / +24576 across two banks**. These counts follow the u32 plus 63 f32 representation; they exclude allocator/container padding. Fallible/preallocated initialization, no allocation during loads/process. |
| `song.rs:504–516,619`: offsets and decode loop use capacity as wire count | Decode M records, 16 for all old versions. 16→64 is 4× instrument-record validation: **48 additional kind reads and 3024 additional f32 parameter-slot visits** (`48×63`), plus each kind's metadata indexing and sampler consistency check. This is not 4× the whole decoder. Unused parameters still require finite zero under the current rules; empty slots are not free to validate. |
| `song.rs:655–715`: cached cell validation and literal `a[1]>16` | Validate against M and include M in the validation-cache key. First decode after a bound change can revalidate up to **262144 cells / 524288 command bytes**, calculated as `64×64×64` and twice that; this is already the channel maximum, not a larger cell allocation. A stale comment still says 131072 command bytes. |
| `engine.rs:384–398`: structural-load guard checks only channels | Add effective M comparison before swap. Constant comparison cost; count replacement invokes the existing reset paths rather than attempting O(voices+events) slot remapping. |
| `engine.rs:923`, `voice.rs:1083`: literal preview/trigger upper bound 16 | Use decoded M. Add/retain bounds before any record indexing, including trigger status and note-chase reads. Slot u8 handles 64; no widened Hit/event record required. |
| `params.rs::load/set_live`, `engine.rs::reset_inherit` | Carry the active M for version/count-aware defaultInstrument writes; no instrument Param bank. Inheritance/reset loops remain bounded by channels/touched masks, not M. |
| `voice.rs:929,988`: per-slot membrane patch cache | **16→64 Option<Patch> entries**, +48; keyed lookup at trigger remains O(1), with 21 parameter-bit key entries. New slots can cause cold patch preparation; no all-slot render scan. |
| `voice.rs:932,989,1263`: pristine kick/stab starts | **96→384 Option<Voice> entries**, +288 (`48×6`). These hold full Voice state, so heap growth is materially more than 12288 bytes. Exact added payload is `288×size_of::<Option<Voice>>()`, plus `48×size_of::<Option<Patch>>()` for the previous row. Rust layout is target/compiler dependent; this review did not build a size diagnostic and does not invent a byte total. Report actual native/wasm allocation sizes during implementation. |
| `voice.rs::render_samples_cached` and `Voice::prepare` | Still at most 32 primary and 32 fade voices, each indexing its slot; existing refresh is every 16 samples. More declared slots add **zero instrument-loop iterations per rendered sample**. A larger record/cache working set can affect locality; a timing equality claim still needs paired measurements. |
| `scheduler.rs::Hit`, `note_chase.rs::Notes`, engine inherit/initial_inherit | Already slot u8 and channel-indexed storage. No 16-instrument mask found. Chase work remains proportional to rows/events/occupied channels and chord members, not declared M. Add bounds/invariant tests; do not enlarge per-channel arrays or queue. |
| `voice.rs::articulation` and atmos trigger seeding | Slot number participates in the seed shifted by 16 bits; 1–64 fits without overlapping the channel field at bit 24. Preserve formula and RNG draw order. Moving a patch to another slot can change its sound; unused padding without renumbering cannot. |
| Fixture writers, generator and web encoder/legacy conversion | Replace historical uses of the maximum with fixed 16; compute v17 offsets with M. Existing `param_id::INSTRUMENT_SLOTS=64` already means namespace width and is unrelated to top-level capacity. Avoid a global replacement of every literal 16 (refresh cadence, ticks, channel RNG banks, and channel cache segmentation also use it). |

Preallocate maximum instrument/cache storage at init; unreachable records must not leak through bank reuse, previews or defaults. Either initialize absent slots to empty or maintain a proved unreachable invariant and fully overwrite before exposure. Do not eagerly instantiate DSP for every instrument on each edit or clear every start cache merely because a bank changed: existing exact keys can retain reusable starts. Keep init fallible and avoid large temporary stack copies on wasm. Assert no post-init allocation or wasm memory growth in the future functional/service tests.

Cost model: `T = existing voice/strip/FX/lane/event work + record decode + upload/copy work + cache effects`. At fixed N, voices and references, increasing M adds no algorithmic steady-state DSP loop. At fixed maximum song dimensions, upload bytes grow only 0.321%, but the instrument-validation portion grows 4× and M changes invalidate the cell-validation reuse. If measured copy bandwidth is B bytes/µs, the copy-only increment is `12288/B µs`; no B was measured here, so there is no defensible absolute microsecond estimate. The cache payload formula above and the operation counts are estimates of storage/work, not measured CPU time. No polyphony increase is justified or proposed.

## 6. Gate workloads and acceptance on this machine

These are future implementation gates. **Run none as part of this review.** On the presently loaded machine, correctness and paired relative checks can establish their own results; absolute real-time acceptance waits for the quiet-machine run. Record every absolute result if measured, but do not label a miss a pass because Blender/Unreal were running. Host noise is not evidence of a regression either: inconclusive relative results remain pending, with individual failures reported. An aggregate median cannot waive failed workload medians.

Baseline is the accepted M17 source/wasm as actually captured before implementation (plan/report identifies wasm `915024cc…`); retain full hashes, contract, encoded inputs and callback schedules. Compare the same backend/toolchain/runtime, pin the same core, record host load, use **five adjacent alternating A/B pairs**, no trimming, and median of the five **paired ratios per workload**, not a ratio of independently aggregated medians. Retain cold observations separately. Preserve existing harness bodies and timing boundaries.

For new ordinary audio cases use 48 kHz, **100 warmup groups + 1000 measured groups**, each 128 frames; keep both process(128) and the retained preview/steal train of 128 process(1) calls. Report mean and peak. For service use **10 warmups + 100 measured operations per case**, at **48 and 96 kHz**. For preparation/preroll use **10 warmup traversals + 10 measured traversals**, keeping first-request data. Freeze fixture bytes before timing.

| Workload | Exact dimensions and acceptance |
| --- | --- |
| Retained compatibility/CPU | All **191 retained M17 audio workloads**, plus its five additional/default-control workloads, M13–M17 goldens and six demos; retain M16 prefix/preroll/service families separately (they were outside M17's audio A/B). Every retained audio median M18/M17 ratio **<=1.01**. Existing stricter gates remain. No global average substitution. |
| Empty and padding playback | v17 M=16 vs 64, same N separately at 16 and 64; identical first 16 records and every other musical/control byte. Append 48 zero kind-0 records only. Stopped, empty playing, post-tail silence, then 16 and 32 primary voices. For N=16, sub uses 16 held mono voices and stab uses eight held triads plus eight mono notes to reach 32; for N=64 use 16 or 32 held mono channels. Set sustain=1 for steady occupancy. Sub and stab steady variants, mixed/kick/membrane percussive and one-frame steal variants; width 0/2, oversampling off/on, zero lanes and retained full 64+64 lane settings. Assert occupancy (32+32 in steal stress). Require **exact PCM** and median paired M=64 / M=16 audio mean **<=1.01**. This 1% is a proposed acceptance budget, not a measured cost. |
| High slots and cache use | M=64,N=64, exercise 1,16,17,32,33,63,64 across all eight nonempty kinds; defaults, explicit cells, instrument-only cells, inherited previews, gates, ratchets, slides, same-kind edits and type/empty transitions. Rotate through all 64 slots using `slot=1+(hitOrdinal%64)` on 32 channels, and include six-member stab/membrane chords. Measure cold triggers and repeat with all slot caches warm; 32 voices/32 fades remain the cap. Ordinary audio retains **<950 µs mean**. High-slot RNG PCM is checked against an independent/reference execution of the same slot IDs, not against renumbered low slots. |
| Mid-song padding | Matched M=16/M=64 blobs at N=16 and 64, P=64,O=128, destination **(127,63)=8191**; same first-16-slot notes; N=16 has 16 busy channels (16 mono voices or the 32-voice stab arrangement above), N=64 has 16/32 busy channels. Chase off/on. Pattern lanes 64 each; song-point layouts **64×512**, **8×4096**, **64×0**. At N=16 use the retained valid 128-target mix; at N=64 use the expanded 128 distinct exponential targets. Run control-only chase and preroll **16/32 rows**, at 48/96 kHz. Require exact launched PCM, matching launch-relative event/gate times and preparation callback counts; median paired **M=64 / M=16 mean preparation-callback cost and total preparation CPU <=1.01**, and hidden-audio mean ratio **<=1.01**. Also report per-traversal peaks and scheduled launch time; no peak spikes discarded. These relative budgets apply to padding with unchanged musical content, not a high-slot rewrite. |
| Maximum load/edit service | Exactly **3,843,268-byte** v17 blob with N=M=P=64,O=128,A=4096,S=64,Q=32768. Use 64 valid nonempty records cycling kinds 1–8 with legal defaults, and variants with unused extra records empty; 32 busy channels, full FX/width and maximum distinct moving lanes. Alternate both banks; exercise first decode, byte-identical cache reuse, edits to slot 64 and cells, and a tiny-pattern same-count blob. Both edit and replace, ordinary playback and preparation/hidden preroll, and serial sample upload interleaving. Time **upload copy + decode/apply + next process(128)** together: peak **<2666.667 µs at 48 kHz**, **<1333.333 µs at 96 kHz**. Report components too. Compare to the matched 16-record v17 case and the retained M17 maximum; record the added decode cost rather than imposing the padding-only 1% gate on the necessarily larger load. |
| Count/rejection service | N fixed at 64, M pairs **16↔64**, **1↔64**; count change edit rejects, replace succeeds. Include maximum→small→maximum bank reuse, malformed last instrument parameter, invalid final cell, invalid final song-lane point, truncation and extra bytes. In particular reuse identical cell bytes containing slot 64 under M=16 to expose the cache bug. Timing uses the same combined deadlines above, even on rejection. Correct active-state/revision/chase preservation and no growth are mandatory regardless of timing. |

The high-slot cases need real high-slot references; padding alone does not test caches or dispatch. Conversely, padding comparisons must not change slot numbers, voice occupancy, lane targets, sample readiness or seeds. New fixtures can reuse M16's `m14-encoder::workload` patch/FX settings, note **33**, velocity **32**, E scale **1**, and its lane sequence `q=1000+((379*i+7919*k)%62000)`; include M17's nonlegacy EQ-Q/rim/chord variants as retained inputs. Steady/percussive/steal occupancy must be asserted, not inferred from the nominal number of hits. No requirement promises 64 simultaneous primary notes.

Keep existing absolute budgets: **950 µs ordinary audio mean at 48 kHz**, **900 µs preparation peak**, **100 ms** for an 8191-row control preparation/launch in both tight and scheduled forms, and hidden-preroll peaks **<2000/<1000 µs at 48/96 kHz**. The 100 ms condition is not a requirement to synthesize arbitrarily long preroll windows in 100 ms. Preserve **256 prefix rows per process call**; first **32 hidden-audio callbacks at most 128 frames** each, then **256 at 48 kHz / 128 at 96 kHz**. Do not reduce budgets, skip records, drop voices or spread a synchronous successful load across callbacks to obtain a timing pass.

All new ordinary cases remain required for unqualified CPU acceptance on this machine when quiet; relative criteria apply on paired runs meanwhile. Only the retained **64-busy overload** category is timing-diagnostic, with determinism, finite output, bounds and correct overflow/steal reporting still mandatory. M=64 by itself is not overload. Systematic new service/preparation stalls need investigation even if audio ratios pass. A new absolute miss or unresolved relative result must be recorded as such, not silently inherited as an exception.

Carry forward the following history without widening it:

| Source | Existing accepted exception or pending check |
| --- | --- |
| §27.5 | Full-feature stab one-frame steals/128 lanes/width 2: 989 µs mean vs 950; full M14 96 kHz preroll 16/32 rows: 7836/1291 µs peaks vs 1000; M9 dense cold first prefix: 10051 vs 900; note-chase preparation: worst 1264 vs 900, one repeat in three per layout. These are historical measurements, not new limits. |
| §30.4 | Expanded mid-song start, all 16 cases: 1.8–12.8 ms peaks vs 2/1 ms; expanded 32-busy/128-moving-exp means 961–1176 vs 950 µs; maximum/count-change 96 kHz service peaks 1448–2483 vs 1333 µs; scheduled prefix with chase, 16/32 busy, peaks 1163–1793 vs 900 µs. Round 4 had 75 failing rows under load, against 39 in round 3; the other retained absolute misses and raw evidence stay visible. |
| §29.4 | M15 accepted, CPU unverified: two A/B runs had 20 and 11 of 47 medians above 1%; overall median 1.002, loads 6–22. Its relative rerun is pending. |
| §32.4 | M17 accepted, CPU unverified: 34 of 191 medians above 1%; overall median about .997, ratios .94–1.05, legacy rim about 1.6% slower, under load. Its A/B moved to the quiet-machine run. |

M18's comparison against M17 measures the *incremental* change; it cannot close M15/M17's historical regressions. The accepted M16 maximum-blob service exception does not automatically authorize a new maximum-v17 service failure. Keep the inherited M13–M17 quiet-machine work and new M18 acceptance results separate.

## 7. Compatibility and implementation validation

Versions **1–16 must retain bit-for-bit PCM on the same backend/toolchain and the same control/callback schedule**, including edits and chased starts, against the captured accepted M17 baseline. Preserve earlier committed goldens; do not regenerate them to agree with M18. Capture the actual six demos and v16-specific Q, toneDecay and chord-15 cases before implementation. Native and wasm each compare to their own baseline; no cross-backend bit-equality promise is added.

Preserve old wire counts/offsets, defaultInstrument validation and live clamping, parameter `since`/legacy rules (including reserved NaNs for not-yet-assigned parameters), all RNG streams/seeds, floating-point accumulation, channel processing, note eligibility, same-count type-edit behavior and frozen rows. Queue storage remains **1024**, logical capacity **256 for v1–14**, **max(256,16N) for v15–17**. Keep deterministic overflow/drop order, 32-primary stealing, six-member ordering, 2 ms fades, sample detach, latency and chase budgets. No new normalization, instrument gain compensation, or demo retuning.

Neutral conversion of a v16 blob to v17 at M=16 changes only version bytes and header byte 15 from 0 to 16: section offsets and total length are identical. Its PCM must match. Older-version conversion must still perform existing migrations such as duck-none and legacy parameter materialization; merely changing the version number is not a valid general v1–15 conversion.

Required focused implementation checks, without adding them during this review:

- M=1,15,16,17,31,32,33,63,64; N=1,16,64; v1–16 legacy headers and boundary selectors; M=0/65/255, cell M+1, invalid defaults, invalid previews, both ID-bank endpoints and reserved holes. Exhaustively round-trip **64×64=4096** instrument namespace IDs; separately prove index 63/unassigned indices grant no live/lane permission.
- Old→max→old and max→small→max across both banks, including failed candidate decodes; exact maximum and minimum length calculations; last-field invalidity; no stale validation under a different M. Test byte-identical cell cache hits, within-call repeated rows, and invalidation after partial failure.
- Type A→B→A and A→0→A with held voices and fades; same-kind live/latched parameter behavior; sampler references to sample slots 0 and 63; high-slot pristine/modal cache reuse and invalidation. Snapshot state around rejected loads.
- High-slot inherited/default/explicit notes, previews and note chase with expired and remaining G gates, N slides, ratchets, negative microtiming and destination-boundary events. Edit while control preparation or hidden audio is active; replace/cancel; edit after launch. Compare to the existing fresh-voice chase oracle, retaining M17's corrected cut-tool behavior.
- Web new-song M=16, actual record-count round trip, 0x10/0x11/0x40 cell entry, deletion at first/middle/last including 17→16, the slot-1 fallback, one-step undo/redo, async audition invalidation, and effective-load-mode selection after rejection. Channel counts, samples and macro IDs must remain independent.
- Existing engine/web/tool suites and generated-contract checks, plus no allocation/memory growth after initialization. Record target-specific cache memory and init-stack behavior in the implementation report; no build or benchmark result is claimed here.

## 8. Answers to §33.2, indexed

1. **Where 16 is assumed and its cost:** section 5 inventories capacity, offsets, decode/cell checks, default selector range, preview/trigger bounds and per-slot caches. The nonobvious costs are **+24576 record bytes across both banks**, **+288 cached Voice entries**, **+48 modal cache entries**, **+3024 f32 visits per maximum decode**, and cell-cache invalidation when M changes. Render/chase/event/channel capacity does not grow.
2. **Header and count load mode:** byte **15**, u8 **1–64**, `since:17`; old byte stays reserved zero and M=16. Any effective M or N change requires **replace=1**; edit=0 rejects transactionally with **badHeader=-12** (sections 1 and 4).
3. **ID bank and consumers:** slots 17–64 use **8192–11263**, stride 64; slots 1–16 retain **1024–2047**. Generated codecs, no new live/lane support. Current instrument edits use song blobs and auditions use isolated preview songs or slot-number preview calls (section 3).
4. **Removal/type changes and voices/chase:** removal is structural replacement, clearing voices/events/chase rather than remapping them. Same-count type edits preserve existing birth-kind voice behavior and queued numeric slot references; preparing chase restarts, launched chase does not. The exact return-to-old-kind and empty-slot cases are specified in section 4.
5. **Largest blob and margin:** **3,843,268 bytes**, **351,036 bytes spare** in **4,194,304**; complete layout and arithmetic in section 2.
6. **Gates and what must pass:** section 6 freezes padding, high-slot, cache, start, maximum-load and rejection workloads; retains **<=1% per-workload paired audio** and explicit padding preparation checks. New ordinary absolute gates await the quiet machine; correctness remains mandatory, existing exceptions stay scoped, and M15/M17 CPU checks stay pending.
7. **Compatibility:** old raw v1–16 and control/edit/chase schedules remain bit-exact against accepted M17 on each backend; historical selector bounds, bank layouts, RNG, queue and voice semantics remain. Capture goldens first, retain old expected outputs, and test neutral v16→v17 conversion (section 7).

## Re-check against merged M18 (29 November 2026)

Review only. This addendum supersedes conflicting values in sections 1–8 above; it does not
implement M19 or change the plan. Checked the merged `src/{contract,song,engine,params,voice,
note_chase,scheduler,inserts,width,jump_lfo}.rs` behavior, `../spec/contract.json`, the generated
codec/generator and web model/encoder/parameter consumers, `M18_SPEC_REVIEW.md`, and
`M18_REPORT.md`, including its final Round 2 completion. The current contract is **blob 17,
accepted versions 1–17, ABI 6, status 7**. M19 means **blob 18, accepted versions 1–18**.
Only this file was edited. No build, test, render, benchmark or state-changing git command
was run; size arithmetic and a read-only hash of the supplied baseline were checked.

### 1. Header, counts and selectors — still holds, with explicit version boundaries

**Byte 15 is still free.** The contract calls it `reserved0`; `Song::decode` still rejects
`x[15] != 0`, including for v17 (`src/song.rs`, header validation). M18 consumes no new
header byte. Freeze byte 15 as unsigned `instrumentCount=M`, **1–64 in v18**, with zero and
65–255 rejected as **badHeader=-12**. Versions **1–17** must retain zero there and decode
exactly **16** instruments. Header size stays **64**, bytes **32–63** stay reserved zero,
and channel byte 12 retains its existing version-dependent rules. Unknown versions remain
**unsupportedVersion=-2**.

The proposed separate capacity/default/wire-count constants still hold:
`instrumentSlots=64`, `defaultInstrumentSlots=16`, `fixedLayoutInstrumentSlots=16`, and
`variableInstrumentsSince=18`. Store the decoded count independently of array capacity.
Keep initial/new-song M=16 and existing contents: the engine initializes slots 1–6 with
kinds 1–6 and slots 7–16 empty; the web's empty song initializes 16 empty slots. Appending
adds kind 0. M cannot become zero. ABI **6**, status **7 / 98 words / 392 bytes**, upload
**4,194,304 bytes**, **32 primary voices + 32 fades**, six chord members and 64 independent
sample slots all remain unchanged. An M18 engine rejects v18 before applying it.

`defaultInstrument` remains channel index **8**, default **1**, enum, no smoothing and
`automation=none`, with original `since=1`. Expand its metadata maximum to **64** with a
range change since **18**, while decoding **1–16 in v1–17** and **1–M in v18**. Invalid
finite selectors return **badEnum=-7**, nonfinite values **nonFiniteParam=-6**. This needs
an explicit version/count check: merely increasing the generated maximum is unsafe.
Retain live rounding/clamping to **1–16 on old songs**; on v18 round/clamp to **1–64**, then
ignore values above M. Infinity remains ignored; NaN releases the override. No default
edit retroactively changes inherited slots or existing hits/voices. Previews keep **0=inherit**,
accept **1–M**, and reject above M before narrowing u32 to u8; old songs stay limited to 16.

### 2. Public IDs and consumers — bank must change

**8192–11263 is invalid for the new instrument bank.** M18 reserves the entire insert
namespace **8192–12287**, using `8192+64*ch+16*slot+i`, with ch=0–63, slot=0–3 and valid
namespace indices i=0–14. Every i=15 address is invalid/reserved, including 12287; the
largest codec-valid insert ID is **12286**. Those holes cannot be reused for instruments.

Use the first unallocated address after that namespace, **12288**, for the new bank:

```text
instrumentParamId(s,i) = 1024  + 64*(s-1)  + i   for 1 <= s <= 16
                      = 12288 + 64*(s-17) + i   for 17 <= s <= 64
0 <= i < 64
```

The second contract bank is `{base:12288, firstSlot:17, slotCount:48, stride:64, since:18}`;
the first remains `{base:1024, firstSlot:1, slotCount:16, stride:64, since:1}`. Examples:
**(16,0)=1984**, **(16,63)=2047**, **(17,0)=12288**, **(17,63)=12351**,
**(64,0)=15296**, **(64,63)=15359**. Generated Rust/TypeScript codecs must reject
out-of-domain inputs, round-trip all **4096** namespace IDs and return bankSince 1 or 18.
Index **63** remains reserved with no f32 field; index **0** is gain, not kind.
`paramIdSpace.instrument.slots=64` continues to mean namespace stride/width.

The complete allocation, including holes and the proposed M19 bank, is:

| IDs | Allocation / permission |
| --- | --- |
| 0–63 | Global namespace; only assigned indices are usable |
| 64–255 | Reserved |
| 256–767 | Channels 0–15, stride 32; unassigned parameter indices remain unusable |
| 768–1023 | Reserved |
| 1024–2047 | Instruments 1–16, stride 64; per-record index 63 reserved |
| 2048–3583 | Channels 16–63, stride 32, since 15 |
| 3584–4095 | Reserved |
| 4096–8191 | Entire range reserved from engine parameter allocation; the web uses 4096–4103 for its eight MIDI macro bindings |
| 8192–12287 | M18 inserts, since 17; every low nibble 15 reserved; currently EQ defines indices 0–7, indices 8–14 have no assigned EQ parameter |
| 12288–15359 | Proposed M19 instruments 17–64, since 18; per-record index 63 reserved |
| 15360–65534 | Unallocated, no live/lane permission; leave unused |
| 65535 | `laneUnused` sentinel |

No existing/reserved allocation is displaced. The old review's blanket label
“11264–65534 unassigned/reserved” was not a separate reservation of this entire future
space; the merged contract allocates inserts through 12287 and assigns nothing at 12288.

**Consumer boundary still holds for instruments, but the description of other targets
changes.** `Params::set_live`, `Song::resolve_param`, `target_key`, web `paramForId` and
macros now support **global, channel and insert** targets. Insert resolution depends on
song version, channel count and slot type; empty/undefined targets are rejected, including
zero-point lanes. Both instrument banks must remain ignored by live writes, **badLane=-13**
in both lane scopes, and invalid macro targets. Instrument editing still uses song blobs;
preview calls carry slot numbers, not parameter IDs. Keep u32 live-ID validation before
any narrowing. Preserve all existing insert IDs and macro bindings during instrument edits.

**Internal target capacity is now 6208, not 2112:** `INSERT_KEY=64+32*64=2112`,
`TARGET_KEYS=2112+64*64=6208` (`src/song.rs`). Its packed scratch bitsets use **97 u64s**.
M19 adds **zero** target keys, automation slots or instrument smoothing banks. Retain the
M18 insert-aware lookup and queued-lane invalidation paths.

### 3. Wire layout and historical conversion — replace section 2's formulas

Keep M18's section order. All M instrument records are contiguous **after the insert
chains and before the 128-byte song-chord table**. For M>16, the extra records start at
`I+4096`; they move the chord table and every following section by `256*(M-16)`. They do
not form a new section after the chords. For M<16 there is no padding to 16 instruments.

Let N,M,P=1–64, O=1–128, A=0–64P, S=0–64, Q=0–32768 (at most 4096 per song lane), and
`align4(x)=(x+3)&~3`. The exact v18 layout is:

| Section | Offset | Bytes |
| --- | --- | ---: |
| Header / global parameters | 0 / 64 | 64 + 256 |
| Channel records | 320 | 128N |
| Four insert records per channel, channel-major then slot-major | `F=320+128N` | 256N |
| M instrument records | `I=320+384N` | 256M |
| Sixteen song-chord records | `H=I+256M` | 128 |
| Orders and zero padding | `D=H+128=448+384N+256M` | `align4(2O)` |
| Dense cells | `C=align4(D+2O)` | 768NP |
| Pattern-lane count table and zero padding | `L=C+768NP` | `align4(2P)` |
| Pattern-lane records | `R=L+align4(2P)` | 132A |
| Song-lane suffix, even when S=0 | `U=R+132A` | 4 |
| Song-lane headers, each immediately followed by its own points | `U+4` | 8S+4Q |

```text
totalLength = align4(448 + 384N + 256M + 2O)
            + 768NP + align4(2P) + 132A + 4 + 8S + 4Q
```

Insert records remain **64 bytes = u32 type + 15 f32**; all 4N records exist even when
empty. Chords remain **16×8=128 bytes** even when unused. Preserve their existing type,
positive-zero reserved-word, finite/range and interval/padding validation, as well as
checked offsets, exact final length and both lane formats' constraints. Sample-pool
audio is uploaded separately and is not a song-blob section.

Historical offsets remain: v1–6 **I=1344, D=5440**, v7–14 **I=2368, D=6464**,
v15–16 **I=320+128N, D=I+4096**; v17 **I=320+384N, H=I+4096,
D=H+128=4544+384N**. All old versions have exactly 16 wire instruments. M18's
`Song::decode` currently uses `c::INSTRUMENT_SLOTS` for both instrument length and chord
offset, so both calculations need the effective wire count. Update the web `blobLayout`
and converter similarly during implementation; historical `tools/legacy.ts` copies must
use fixed 16 and restore byte 15 to zero. Reject unsupported down-conversion.

**Neutral conversion is now v17→v18 with M=16:** change only the version and byte 15
from 0 to 16; length and all section offsets are identical, including inserts/chords.
The earlier v16→v17 two-byte-only claim is false against merged M18: that conversion
also needs insert/chord sections and M18 migrations. Keep old lfoShape 0–2 validation,
both-scope normalized lane migration for v1–16, earlier lfoTarget/duckSource migrations,
and legacy reserved channel index 26 materialization as widthTopHz=20000. Do not migrate
v17 shape points again or move M18 features' `since:17` to 18.

### 4. Largest and smallest blobs — corrected exact values

At **N=M=P=64, O=128, A=4096, S=64, Q=32768**, with **256 full insert records**, all
64 instrument records, all 16 chords, and every other section at its maximum:

| Component | Bytes |
| --- | ---: |
| Header + globals | 320 |
| Channels | 8192 |
| Inserts: 64×4×64 | 16384 |
| Instruments: 64×256 | 16384 |
| Song chords: 16×8 | 128 |
| Orders, no padding at O=128 | 256 |
| Cells: 64×64×64×12 | 3145728 |
| Lane count table | 128 |
| Pattern lanes: 4096×132 | 540672 |
| Song-lane suffix | 4 |
| Song-lane headers: 64×8 | 512 |
| Song points: 32768×4 | 131072 |
| **Total** | **3859780** |
| **4194304 − total** | **334524** |

```text
320 + 8192 + 16384 + 16384 + 128 + 256 + 3145728
    + 128 + 540672 + 4 + 512 + 131072 = 3859780
```

Maximum offsets: **F=8512, I=24896, extra slot 17=28992, H=41280, D=41408,
C=41664, L=3187392, R=3187520, U=3728192**, first song-lane header **3728196**.
Song headers/points are interleaved, not two physical contiguous sections.
The spare buffer is **7.975674%**. This is M18's **3,847,492 + 12,288** bytes, a
**0.319377%** increase; equivalently the original review's 3,843,268 plus **16,384+128**.
No capacity or ABI increase is needed.

The other section-2 figures become **1,482,052** bytes for N=16,M=64 and **1,469,764**
for N=M=16, with other dimensions maximal. Minimum v18, N=M=P=O=1 and no lanes, is
**1,868 bytes**: 320+128+256+256+128+4+768+4+4. Empty inserts/chords still occupy space.
The historical v16 maximum **3,830,980** remains correct.

### 5. Cells, frozen events, load modes and web operations — retain with M18 additions

**Cell-bound/cache recommendation still holds.** `Song::decode` still tests literal
`a[1]>16` and caches validated bytes using only `validated_cell_version` and a validated
cell count. In v18 validate **0–M** even for instrument-only/note-off cells; v1–17 remain
**0–16**. Key reuse by **(version,effective M)** or invalidate on any M change, before
possible byte-identical reuse. Retain failed-partial-pass invalidation, complete 12-byte
comparison and within-invocation repetition checks at distances 1 and 2. Candidate decode
precedes the structural edit guard, so rejected M changes also need safe validation.

**Preserve the M18 flag gate:** cell byte 7 permits mask **0x01 for v1–16**, **0x03 for
v17–18**. Bit 0 is UI lock; bit **1 (0x02)** selects song chord `(chord & 15)`, including
index 0. It is not available for an instrument extension. Built-in chord `since` checking
applies when bit 1 is clear. An unused song-chord entry is legal and plays the unvoiced
root, so cell-cache validity does not depend on current chord contents. The chord section
itself must be validated each load. Preserve preview **bit 8 (0x100)**, packed as
`(chordByte & 255) | (songChord ? 256 : 0)`, rejecting bits 9–31; its availability starts
at **v17**, not v18. Keep frozen song intervals in rows, hits, ratchets, gates, previews
and chase; editing the table does not retune already queued or launched notes.

**Section 4's instrument semantics still hold.** Add M to the existing effective-N edit
guard: edit=0 with either count changed rejects **badHeader=-12** before swap, replace=1
resets transport/voices/events/chase/live state, and failure preserves active state except
load-error reporting. Other modes remain **badEnum=-7**. Same-N/M v17↔v18 M=16 edits are
allowed. Same-count instrument type changes retain birth-kind voices and their previous
parameters when kinds differ; matching-kind refresh can resume after A→B→A. Membrane
still refreshes only its first eight common parameters. Queued hits keep numeric slots
but read the instrument at trigger time; M18 additionally freezes their chord intervals.
Preparing chase restarts after a successful edit; launched chase does not replay again;
replacement cancels it. Preserve original inheritance snapshots and sustained-kind rules.

Do not confuse this with **insert** type edits: M18 immediately clears changed insert
history/overrides, fades a new enabled type in over **ceil(0.010×sampleRate)** samples,
and invalidates changed-slot lanes in current/lookahead rows while retaining note/chord
snapshots. Same-type inserts retain history. Keep this behavior for v18 instrument edits
and retain insert/width/LFO reset behavior on replacement.

The section-4 web mapping still holds: structural append/remove/reorder uses replace and
is blocked during playback/chase preparation; deleted-slot references fall back to resulting
slot 1, higher references decrement, zero remains inheritance. Map patterns/ghosts/defaults/
stored slot targets atomically with undo, invalidate stale auditions, preserve samples, and
re-encode any stored instrument IDs across the new 17→16 bank boundary. Insert targets and
global/channel/MIDI macro IDs do not change. Keep bridge tracking of both counts and force
replacement after rejected/unknown load state. Ordinary same-slot parameter edits remain edits.

### 6. Storage, dispatch and fast paths — costs still hold, preserve M18 optimizations

The section-5 audit remains applicable to the merged source: the fixed instrument array,
decode loop, literal preview/voice bound 16, per-slot membrane cache and six-member pristine
start cache are still present. Capacity growth adds **12,288 record bytes per song bank /
24,576 across two banks**, **48 Option<Patch> entries**, and **288 Option<Voice> entries**
(96→384 starts). A maximum decode adds **48 kind reads + 3024 f32-slot visits**. A changed
validation bound may revalidate **262,144 cells / 524,288 command bytes**. These are source
counts, not measured timings. M18's chord payload can affect Voice layout; retain the formula
`288*sizeof(Option<Voice>)+48*sizeof(Option<Patch>)` and measure target-specific allocation
during implementation rather than reusing an M17 byte size. M18's already-incurred insert
storage is part of the baseline, not an additional M19 allocation.

Preallocation/fallible init, unreachable-slot safety, no post-init allocation/memory growth,
exact keyed cache reuse and no eager DSP creation still hold. u8 slots and existing channel
arrays suffice. Queue storage remains **1024**, logical capacity **256 in v1–14** and
**max(256,16N) in v15–18**. Slot seeding at bit 16 still fits 1–64 below channel bit 24;
retain RNG draw order and do not compare renumbered patches for PCM equality.

**M18 fast paths are now explicit preservation requirements.** Block entry dispatches on
insert presence and modern width/LFO use (`Engine::process`); Params also has an insert-free
lane path. Feature detection includes base settings and both lane scopes, with modern live
changes latched until replacement. Keep idle-strip masks, insert awake/dirty/moving/refresh
masks, occupied-slot masks, settled single-bell dispatch and the 16-frame coefficient grid.
Do not route every v18 song through the full path just because M is variable or 64.

Idle detection includes insert and width histories/fades, not only voice occupancy. Preserve
zero-input tails, full-width versus legacy idle tests, stop/panic clearing, and reactivation
when controls/type/topology change. `mix=0` keeps wet state warm; settled `on=0` clears it.
The 20000 Hz width sentinel and legacy arithmetic remain exact. Padding M alone must add
**zero per-sample instrument scans** and change none of these path selections. Verify the
existing optimized-versus-forced-strip oracle with high slots and both empty/populated insert
chains when building M19. The copy increment remains **12288/B µs** for measured bandwidth
B bytes/µs; no bandwidth or absolute M19 CPU cost was measured here.

### 7. CPU baseline, workloads and goldens — expand the retained set

**Replace the M17 baseline with final M18 Round 2.** Use
`~/.cache/dub-techno-sep/wasm/m18-r2-0acc1830.wasm`, **631,673 bytes**, SHA-256
**`0acc1830f44f8b4e6c5730dcb270211886f05bccb3bfc67ad03b24ba644b9379`**.
The supplied file's hash was verified read-only. Do not use M17 `915024cc…`, M18 Round 1
`186af57b…`, or an unchecked default build output as the M19 baseline. Preserve source,
contract, frozen input/schedule and toolchain provenance. Diagnostic runs must identify their
own artifact: final M18 diagnostic SHA-256 is
`cb88b4ba12b724a3d8e401bff7ea75d18a5b620ecd7f467196a9a166270a05d4`; do not describe its
timings as production-wasm measurements.

**Section 6's M19 gates still hold, with corrected inputs and retention.** Keep five adjacent
alternating pairs, per-workload median paired **M19/M18 <=1.01**, no trimming or aggregate
waiver, and exact PCM for M=16/64 padding. Retain the **196** historical audio cases
(191+5), identifying their **189 ordinary + seven declared stress** cases, and M18's
**124 new-feature cases (123 ordinary + one declared stress)**, its focused production
cases, padding, service, prefix and preroll families. Preserve existing harness boundaries
and warmups; for new M19 ordinary audio retain **100 warmup + 1000 measured 128-frame groups**,
including the separate 128×process(1) train, service **10+100**, preparation/preroll **10+10**.
Keep cold results and actual occupancy/overflow checks.

Exercise padding, high-slot/cache rotation, edits, default/explicit/inherited notes and
mid-song starts through both insert-free and insert-enabled M18 paths, mixed insert/global/
channel lanes, song chords, new LFO shapes and width-top controls. The maximum service
fixture is now **3,859,780-byte v18**, with four valid nonempty insert records on every
channel, 64 valid instruments, a fully populated valid chord table and all other maxima.
Also keep empty-extra-instrument variants, invalid final instrument/chord/cell/lane fields,
both-bank reuse and rejected count changes. Compare service to matched **v18 M=16** and
retained **v17 M=16 (3,847,492 bytes)**, reporting the added decode cost separately from
the padding-only 1% gate. High slots do not increase polyphony or automatically mean overload.

Retain **<950 µs** ordinary 48 kHz mean, M18's **<1333.333 µs** ordinary 96 kHz callback
peak, **<900 µs** preparation peak, **<100 ms** control preparation/launch, preroll peaks
**<2000/<1000 µs at 48/96 kHz**, and combined upload-copy+decode/apply+next-process service
peaks **<2666.667/<1333.333 µs**. Keep **256 prefix rows/callback**, the first **32** hidden
callbacks limited to **128 frames**, then **256/128 frames at 48/96 kHz**. M19 padding
preparation/hidden-audio ratios remain **<=1.01** with identical launch PCM, event/gate times
and callback counts. M18's existing channel-padding gate **<=min(25 µs, 5% of N16)** remains
separate from the instrument-padding gate.

The original “only 64-busy overload” wording needs qualification: retain M18's already
declared four-effects-per-64-active-history and maximum 256-effect dual-topology stress
categories as timing diagnostics too. This does not exempt an ordinary M19 workload or
the synchronous maximum-blob service deadline. Ordinary insert-enabled variants inherit no
new exception. Keep deterministic/finite/bounds/overflow correctness even for stress cases.

**Merged does not mean CPU accepted.** M18's final report says CPU acceptance remains
unmet: **69/189** retained ordinary R2/M17 medians exceed 1.01 (overall median **1.00607**),
new audio has **13/111** 48 kHz mean and **4/12** 96 kHz peak misses; service **4/24**, prefix
**6/12**, preroll **8/8** miss their peak/total gates. These are historical report results,
not measurements from this review or new exceptions. Its unrun scheduled-chase, width/OS/
lane cross-products, high-bank 96 kHz, free-rate/cutoff/pitch LFO, width transition stress,
every-sample edit, hidden-upload and quiet-machine timing checks remain pending. Preserve
the exact §27.5/§30.4 exception scopes and M15/M17 pending checks. An M19 incremental pass
does not close M18's misses or any inherited quiet-machine work.

**Compatibility expands to raw versions 1–17 against M18**, on each original backend and
matching callback/control schedule. Preserve all M13–M18 fixtures, hashes and oracles;
never regenerate expected PCM to match M19. M18's retained native/wasm inventory contains
**17 M13, 8 M14, 6 M15, 12 M16, 6 M17** captures per backend and its six frozen demos:
**Deep Station, Undertow, Low Drift, Halflight, Pale Harbour, Salt Lantern**. Keep
`tests/fixtures/m18/{provenance.json,inputs.json,native.sha256,wasm.json}` and Round 2
PCM/provenance evidence, plus the M18 idle/chase/neutral-v17 checks. Before implementation,
freeze additional M18 v17 feature/control/edit/chase schedules against the production
baseline as needed; existing historical references remain untouched. Add neutral
**v17→v18 M=16** equivalence, including song chords and insert automation. No demo retuning,
RNG change, gain compensation, migration replay or cross-backend bit-equality promise.

The focused implementation checklist in section 7 and the seven indexed answers in section
8 otherwise stand, using this addendum's version boundaries, bank, layout, sizes, target
capacity and baseline. Add explicit preservation tests for M18 flags, inserts, frozen song
chords and fast paths. This re-check supplies no implementation or timing acceptance.

### Changes needed in the plan's frozen form (§34.3)

- Replace the high instrument bank with **12288–15359**, formula
  **12288+64*(slot−17)+index**, `since:18`; reserve all M18 insert addresses unchanged.
- Replace layout/size values with **I=320+384N, H=I+256M, D=H+128**, then the aligned
  cells/lanes above; maximum **3,859,780 bytes**, spare **334,524**. Extra instruments precede chords.
- Make version boundaries explicit: **v1–17 M=16**, **v18 byte 15=1–64**; keep M18
  insert/song-chord/LFO gates at **17**, flag masks **1/3**, and neutral conversion **v17→v18**.
- Correct current consumers to global/channel/**insert**, internal target capacity to
  **6208**, and require preservation of M18 idle/insert-free paths and frozen chord semantics;
  instrument IDs still gain no live/lane/macro support.
- Name the **0acc1830… M18 Round 2 production baseline**, retain all M13–M18 goldens and
  six demos, expand gates to M18 workloads, and record M18 CPU misses/pending checks separately
  from M19 acceptance. Make this addendum authoritative over conflicting original-review text.
