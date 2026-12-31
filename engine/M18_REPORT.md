# M18 — channel effects

The round 1 record is preserved below. The [Round 2 CPU investigation](#round-2--cpu) and updated build/results follow it.

M18 is implemented. All 422 release tests, clippy, the release wasm build,
and native/wasm compatibility checks pass. **CPU acceptance is not met** on
this shared-machine run; measured misses and unrun gates are recorded below.
No performance exception or spec change is granted by this implementation.

## Frozen decisions and web integration

§33.5 and review parts 2–13 are implemented with the requested live slot edits.
There is no fallback to replace-only editing. Changed types (including empty)
clear their history and live overrides immediately; a new enabled type fades
in over ceil(10 ms × sample rate). Unchanged types retain history and smooth
settings. Reordering equal types preserves state by position, not by identity.
The inactive song bank is fully validated before application.

No contract changes were made or requested. Claude's generated Rust contract
is consumed as supplied. The review's corrected acceptance definitions
(coherent signals, Q5, cascaded corner, volume gain mapping) remain in force.

The new DSP components are tested at 8 kHz as requested. The preexisting engine
initializer still accepts 22.05–192 kHz; its historical 8 kHz rejection is not
changed in this milestone. As already documented in README's M8 sample-rate
note, the contract's 8 kHz minimum applies to uploaded sample source rates.
The 8 kHz M18 tests exercise DSP components directly, not `dt_init`. No host
sample-rate range expansion is claimed or required.

For Claude, the v17 blob is little endian, with these exact sections:

| Section | Offset / size |
| --- | --- |
| Header and globals | 0 / 320 bytes |
| Channel records | 320 / 128N |
| Inserts | F=320+128N / 256N |
| Instruments | I=320+384N / 4096 |
| Song chords | H=I+4096 / 128 |
| Orders | D=4544+384N / 2O, zero padded to 4 bytes |
| Cells | C=align4(D+2O) / 768NP |
| Pattern lane counts | C+768NP / align4(2P) |
| Pattern lane records | 132 bytes per active record |
| Song lanes | Existing 4-byte suffix, then 8-byte headers and 4-byte points |

Maximum length is **3,847,492 bytes**, leaving 346,812 bytes in the 4 MiB upload
buffer. Both new fixed sections are mandatory even when empty. Historical
versions keep their original layouts and receive neutral new settings.

Each insert is a 64-byte record: u32 type, then 15 f32 values. Type 0 is 64
zero bytes; nonempty reserved parameter words must be positive-zero bits.
EQ type 1 uses indices on=0, mix=1, shape=2, hz=3, db=4, q=5, slope=6,
shelfSlope=7. Fill every defined field, including defaults. Unused words 8–14
are zero. `on`, `shape`, and `slope` lanes are step-only. Hidden-but-defined
controls are valid lane targets; empty slots and undefined indices are not.
Both scopes reject such lanes, even with zero points. IDs use the generated
codec, including all high channels and reserved nibble 15.

For each chord: byte 0 count 0–6, bytes 1–6 signed i8 intervals, byte 7 zero.
Used intervals are strictly ascending/distinct and within −24…48; all unused
bytes are zero. Count 0 means unused. Cell flag bit 1 selects song index 0–15
from the chord byte's low nibble. An unused slot plays the unvoiced root;
used one-member slots still apply voicing. Delete by clearing a slot, not
compacting the table. Cross-song copies must remap the referenced interval data.
Queued rows, ratchets, gates, chase and previews freeze intervals; table edits
do not retune launched voices or queued hits.

Preview packing is **`(chordByte & 255) | (songChord ? 256 : 0)`**. Keep inversion,
spread and drop in bits 4–7; put the song-table selector in bit 8, not in the
chord byte. Bits 9–31 must be zero. Load v17 successfully before offering this
preview mode. ABI 6 and status 7/98 words are unchanged.

Migrate old normalized `lfoShape` points in pattern AND song lanes when loading
JSON into v17: `k=floor(f32(f32(q/65534)*2)+0.5)`, then
`q17=round(k*65534/5)`, yielding 0/13107/26214. Preserve empty 65535.
New physical shape IDs are 3=sawDown, 4=sawUp, 5=square.
Physical enum values in old JSON/macros remain 0/1/2; persisted normalized ranges
or bindings need the same old-domain treatment. The engine migrates raw
v1–16 blobs and limits their live/base shape values to 0–2. Do not migrate a
v17 lane a second time. Retain the earlier lfoTarget/duckSource migrations.

On any slot move/type change, remap/remove both lane scopes, macros, MIDI,
recorded targets and cached live overrides atomically. The engine discards
changed-type overrides; the host must not resend stale ones. Same-type edits
retain live-over-sequence-over-base precedence. Type 0 has no common params.
`mix=0` keeps the wet DSP warm. Settled `on=0` clears histories and skips EQ
DSP/coefficient refresh. Width 20000 is an exact bypass sentinel, not a 20 kHz
filter. HP and top cutoffs are independently legal, including reversed edges.

## DSP and functional acceptance

| Feature / acceptance | Measured result |
| --- | --- |
| Bell, 933 Hz/−9 dB/Q5 | **−9.000020 dB** at 933 Hz; −0.623322 at 635 Hz; −0.936339 at 1270 Hz |
| Shared M17 bell | 100,000 isolated stereo samples match `Bell` bit for bit; the same implementation supplies the entire response, satisfying ≤0.05 dB |
| Low shelf, ±12 dB, 1000 Hz, S1 | **−6.000000 / +5.999998 dB** at the corner |
| High shelf, same controls | **−6.000002 / +6.000001 dB** |
| HP, Q.707, 12/24 cascaded | **−3.011614 / −6.023227 dB** at 1000 Hz |
| LP, same controls | **−3.011613 / −6.023225 dB** |
| HP/LP cascade octave checks | Two-section dB response equals twice one-section response within 0.1 dB at 500/2000 Hz |
| Notch, 1000 Hz/Q2 | **−127.140 dB** at the exact center |
| Width, top150 Hz relative to bypass | **−0.782825 dB at 100 Hz; −24.107674 dB at 600 Hz**, meeting ≤3/≥12 dB |
| SawDown volume, depth.6, phases 1/8,3/8,5/8,7/8 | **−0.677165, −2.213966, −4.082399, −6.466128 dB**, matching `20log10(1−.6p)` within 0.2 dB |
| Jump duration | Exact raw waveform at J=ceil(.001sr); **48 samples at 48 kHz**, tested at every event offset in a 128-frame callback |
| On envelope | Exact B=ceil(.010sr) endpoint; **480 samples at 48 kHz**, including reversal from an intermediate value |
| Width bypass envelope | Exact W=ceil(.020sr); **960 samples at 48 kHz**, cutoff held during fade-out |
| Song chord on B3, stab | **59,64,67,71,76**, five members; drop **59,64,64,67,71**, with the duplicate E4 preserved |
| Old shape migration | **All 65,535 nonempty values**, through both actual decoder scopes, retain the old enum selection |
| Maximum blob | **3,847,492 bytes**, accepted; malformed final chord byte rejected without revision change |
| Native incremental storage | **435,008 bytes (424.8125 KiB)** including heap plus Engine storage, below 512 KiB |
| Wasm initialized memory increment | **458,752 bytes (seven pages)**, below 512 KiB; no render/load memory growth |

EQ response measurements use integer-frequency coherent sinusoids at 48 kHz,
two seconds settling plus one second energy measurement. Shared-bell comparisons
are sample-exact; the notch uses a tone exactly at its center. Shelf monotonicity
is checked for S=.1/.5/1 and both gain signs. Extreme DSP tests cover 8, 22.05,
44.1, 48, 96 and 192 kHz, 20/20000 Hz, Q.3/12 and ±24 dB with 16-frame-grid
modulation. Their largest measured modulated impulse sample is **15.800065**;
resonance/gain is intentionally not constrained to unity. Outputs remain finite
and clearing/replaying produces identical samples.

The insert processor has two preallocated complete paths. Further topology
requests coalesce to the latest tuple; continuous parameters update both paths.
`on` uses a finite linear envelope; mix retains the generated 20 ms one-pole
and finite settling rule. Exact dry/wet branches preserve signed-zero endpoint
bits. Mix zero keeps histories warm; completed off clears them. Empty chains
retain the legacy strip arithmetic and send/throw placement. The context passed
to stereo processing includes sample rate, private frame, beat/BPM, channel/slot
and read-only pre-strip buses. No new RNG stream is consumed by EQ.

Tests cover enabled/off/mix-zero states, queued topology edits, finite ramps,
slot holes, high-channel live/sequence precedence, invalid u32 live IDs, type
changes while playing, maximum→small→maximum bank reuse, and obsolete queued
lane removal. On a type edit, old current/lookahead row lane references are
invalidated; note/chord snapshots remain intact. This prevents remove/re-add
from accidentally rearming the previous slot's automation.

The expanded idle oracle compares optimized and forced strip processing through
extreme-Q histories, silence, shape/on/mix/width edits, new LFO shapes, stop and
panic at 22.05/48/96 kHz. All samples match. The established fresh-state/chased
preroll oracle also matches with all four EQ slots, insert lanes, width top,
three new LFO shapes and song chords (48/96 kHz, 0/16/32 preroll rows).
Counting-allocator tests exercise new maximum chains, live changes, uploads,
edit/replace, chase, preroll, stop and panic with **zero callback allocations**.

These are engine acceptances. Halflight/Undertow harmonic, band-energy and
sideband tuning remain Claude's separate web/song work; no demo is retuned here.

## Compatibility capture and provenance

The frozen HEAD is `553f30afaa23d0e5c3158fb2fff95f5c3e1c25a3`.
`git archive HEAD` supplied the demos, encoder, contract and baseline source.
All six full demos were captured before DSP edits, at 48 kHz, complete order
lists plus two seconds after stop. PCM and build outputs live under
`$HOME/.cache/dub-techno-sep/tmp/m18/`; repository fixtures contain hashes and
small audit data only. `tests/fixtures/m18/provenance.json` inventories every
retained M13–M17 fixture and the frozen source/input hashes. Existing references
are never regenerated.

The M17 production artifact is the supplied `m17-915024cc.wasm`; a separate
benchmark build from archived HEAD provides the retained diagnostic exports.
Native and wasm have separate PCM hashes; cross-backend transcendental equality
is not assumed. The six demo references are in `tests/fixtures/m18/native.sha256`
and `wasm.json`. The v17 neutral-equivalent writer is independent of the web
encoder and performs the required old-lane conversion.

Every retained golden and every frozen HEAD demo matches **bit for bit** on
its own backend. There are **no PCM differences**:

| Reference set | Native captures | Wasm captures | Differences |
| --- | ---: | ---: | --- |
| M13 | 17 | 17 | none |
| M14 | 8 | 8 | none |
| M15 | 6 | 6 | none |
| M16 | 12 | 12 | none |
| M17 | 6 | 6 | none |
| Six demos at this worktree's frozen HEAD | 6 | 6 | none |

All six full HEAD demos also match their wasm references after neutral v17
conversion. Native neutral v17/v16 equivalence is covered by the synthetic
integration fixture. All **126 retained fixture files** have unchanged hashes.
The compatibility suites ran before DSP edits and again on the final source.

`cargo test --release --no-fail-fast` passes **422 tests** across 33 test
executables (plus zero doc tests). This includes 207 library tests, nine M18
integration tests, and 18 realtime allocation tests. The only changes to old
tests update generated metadata expectations (wire version 17 and 27 channel
parameters); no audio reference is changed. `cargo clippy --all-targets
--release -- -D warnings` and the release wasm build both pass. Production
wasm has no imports, ABI remains 6, and status remains version 7/98 words.

## CPU method and gate coverage

All final timing uses the same rebuilt production source, with diagnostic
exports enabled only in the benchmark artifact. M17's benchmark hash reproduces
its accepted recorded artifact exactly. The machine is an AMD Ryzen 7 9800X3D (8 cores/16 logical CPUs). Runs pin Node to CPU 7 with
`--no-liftoff`; ordinary audio retains 100 warmup groups and 1,000 timed groups
of 128 frames. The inherited one-frame-call workloads remain 128 separate
calls, not one 128-frame call. Uptime is recorded before and after each run.
Five adjacent pairs alternate M17/M18 ordering. Historical `M15`/`M16`
labels in the reused retained runner mean M17 baseline/M18 candidate here;
`cpu-summary.json` and this report use the actual milestone names. Expanded
`before`/`after` labels have that same baseline/candidate meaning. The final per-workload ratio
is the median of five paired ratios, not the ratio of pooled totals.

This is a shared-machine campaign. Other work, including correctness tests,
ran during portions of it. No scheduling/JIT/GC outlier is trimmed. Shared load does not establish that
contention explains the regressions; a real M18 cost increase remains possible.
Profiling and a quiet-machine repeat are still needed for CPU acceptance. Native/wasm
references and an earlier interrupted timing attempt are preserved separately;
that attempt predates the queued-lane edit correction and is excluded from the
final table. New audio/service logs retain cold observations and individual
callback durations; retained runners preserve their original timing boundaries,
per-run means and peaks. Small complete summaries are under
`tests/fixtures/m18/`; raw logs and fixture blobs remain under `$TMPDIR/m18/`.

The final coverage is:

- **Retained audio:** all 47 M13/M14/M15 audio bodies, 144 expanded M16 audio
  workloads, and five M17 EQ-Q/tone-decay workloads, each with five pairs.
  Expanded families include empty/stopped/post-tail, padding/high banks,
  busy/percussive/steals, lanes, rows, tails and declared overload.
- **New ordinary audio:** N16/A16, N64/B16, N64/A32 and N64/B32; zero/one/four
  EQs per busy channel, bell/HP24/LP24, drive oversampling off/on. Zero-slot
  cases provide matched M18 references. The 128 distinct insert-lane variants
  cover hz/q, mix/db and on/shape. Bulk live transitions change on, mix,
  shape, frequency, Q and slope. A16 means channels 0–15; B16 48–63;
  A32 0–31; B32 32–63. Voice/fade and actual active-strip counts are recorded.
- **Capacity/off:** N1/N16/N64 full EQ chains, settled off, with no lanes and
  moving hz/q controls; empty/post-tail cases also remain in the retained
  matrix. Rotating bursts exercise one/four HP24s on all 64 strips. The
  four-per-64 history case is declared overload; its measured time is retained.
- **Width/LFO:** width1/HP100/top150 with 1/30 ms taps across all four channel
  sets, matched sentinel-bypass references; shapes 3/4/5, sync1, depth.6 on
  volume, with shape0 references. A32 has additional 96 kHz EQ, width,
  saw and transition cases.
- **Upload/edit service:** 10 warmups plus 100 services per case, 48/96 kHz,
  N1/N16/N64, same-type edit, type edit, invalid final point and alternating
  maximum/small loads. Time includes copy, decode/apply and the next 128-frame
  process call. N64 reaches the full 3,847,492-byte maximum; N1/N16 use their
  channel-sized lane sets. Revisions and memory stability are asserted.
- **Chase:** N64/P64/O128, destination (127,63), 64 insert lanes per pattern,
  song layouts 64×512, 8×4096 and 64×0, A16/A32, note chase off/on. Preparation
  peak and total time use the existing 900 µs/100 ms limits.
- **Preroll:** A16/A32, 16/32 rows, 48/96 kHz, one EQ per strip plus width top
  and saw modulation, using the existing 2 ms/1 ms callback-peak limits.

**Not run as timing gates:** scheduled (wall-clock-spaced) chase, every
ordinary width0/oversampling/lane cross-product, all 96 kHz high-bank variants,
free-rate/cutoff/pitch LFO CPU variants, width sentinel/tap transitions under
CPU stress, every-sample host-edit timing, hidden upload service, and a quiet
machine repeat. Numerical/functional tests cover the corresponding finite
clocks, topology retargets, phase/rate matrices, idle/reset behavior and
preroll correctness where described above. These omissions are not passes.

The thresholds remain unchanged: retained paired ratio ≤1.01; new ordinary
48 kHz audio mean <950 µs; 96 kHz audio callback peak <1,333.333 µs; new preparation
peak <900 µs and total <100 ms; preroll peaks <2/1 ms at 48/96 kHz; service
copy+apply+next-process <2,666.667/1,333.333 µs. EQ-enabled variants inherit no
exception. Existing §27.5 exceptions (full-feature stab/one-frame steals,
two named 96 kHz prerolls, cold M9 dense prefix, specified note-chase preparation
repeats) and §30.4's actual expanded mid-song-start, 32-busy/128-exp-lane,
maximum/count-change service and scheduled-prefix exceptions keep their
original failed thresholds. This report grants no new exception or acceptance.


## CPU results

**The CPU gates are not accepted.** The 196 retained workloads have five
alternating pairs each; 160 paired medians exceed 1.01. Seven of those are
explicit overload observations (three overload voices and four overflowing row
fixtures); excluding them leaves **153 misses among 189 ordinary/retained
workloads**. The median across workload ratios is **1.02870**, with observed
ratios **0.89351–1.13056**. One-minute loads span **6.36–21.47**. These are
observations on the shared host, not attribution of the regression's cause.

Of 124 new audio cases, 123 have ordinary numeric gates: **33/111** miss the
48 kHz mean limit and **7/12** miss the 96 kHz peak deadline. The declared
four-HP24-per-64-strip overload measures **1,981.66 µs mean / 16,839.55 µs peak**
with finite output and all 64 strips active; it has no realtime pass claim.
Service misses are **4/24**; prefix preparation misses **7/12**; preroll misses
**8/8**. All timing fixtures complete without structural or memory assertions.
The padding median passes six comparisons; N64/B16 with retained lanes misses
at **108.37 µs extra**, against **25 µs**. Individual padding observations,
including transient misses in other cases, remain in `cpu-padding.json`.

The tables report microseconds per 128-frame group. Retained labels and their
complete options are in `cpu-summary.json`; `m13-wasm`, `m15-sub-wasm` and
`m14-wasm` row indices refer to the original runner order. In new labels,
`eq/N/set/slots/shape` uses shape 0=bell, 3=HP24, 4=LP24; `os0` disables drive
oversampling; `96k` changes the sample rate. `off/N/true` includes moving lanes.
Padding `true` means retained pattern/song lanes and width2, `false` neither.
New increments subtract the corresponding M18 zero-insert, width-bypass or
shape0 measurement; these are absolute observations, not five paired estimates.
Lane/transition increments include their additional automation/host-call cost.
A dash means no matched measurement or that the statistic is not applicable.
The full-four-strip overload is marked `stress`. Bold retained ratios mark
observations above 1.01, including the declared overload rows.

Five alternating pairs completed for **196 retained audio workloads**. **160 medians exceed 1.01**. No miss is waived.

| Retained workload | M17 µs | M18 µs | Paired ratio | 1-minute load |
| --- | ---: | ---: | ---: | --- |
| m13-wasm/0 | 783.62 | 781.65 | **1.02020** | 7.26–21.25 |
| m13-wasm/1 | 804.95 | 836.21 | **1.03883** | 7.00–21.25 |
| m13-wasm/2 | 879.70 | 841.16 | 0.98478 | 7.00–21.47 |
| m13-wasm/3 | 786.80 | 782.68 | 0.99935 | 7.00–21.47 |
| m13-wasm/4 | 802.79 | 819.06 | **1.01020** | 7.00–21.47 |
| m13-wasm/5 | 762.43 | 767.71 | **1.01323** | 7.00–21.47 |
| m13-wasm/6 | 788.38 | 823.32 | **1.04432** | 7.00–19.99 |
| m13-wasm/7 | 822.30 | 819.67 | **1.01258** | 7.00–19.99 |
| m13-wasm/8 | 766.48 | 768.29 | 1.00614 | 7.00–18.71 |
| m13-wasm/9 | 778.78 | 797.93 | **1.02806** | 6.76–18.71 |
| m15-sub-wasm/0 | 781.50 | 796.79 | 0.99565 | 6.76–18.73 |
| m15-sub-wasm/1 | 788.74 | 782.70 | 0.99270 | 6.76–18.73 |
| m15-sub-wasm/2 | 809.51 | 802.93 | **1.01801** | 6.54–18.73 |
| m15-sub-wasm/3 | 808.44 | 812.42 | **1.02472** | 6.54–17.63 |
| m14-wasm/0 | 559.05 | 567.26 | **1.01750** | 6.54–17.63 |
| m14-wasm/1 | 634.46 | 603.19 | 0.99542 | 7.01–17.63 |
| m14-wasm/2 | 692.03 | 697.68 | 1.00535 | 7.01–17.42 |
| m14-wasm/3 | 687.03 | 697.79 | **1.01567** | 6.77–17.42 |
| m14-wasm/4 | 773.72 | 826.89 | **1.03110** | 6.77–17.42 |
| m14-wasm/5 | 736.29 | 713.05 | 1.00775 | 6.77–17.23 |
| m14-wasm/6 | 569.50 | 576.28 | **1.01764** | 6.77–17.23 |
| m14-wasm/7 | 609.51 | 611.83 | **1.02873** | 6.77–17.23 |
| m14-wasm/8 | 688.50 | 689.47 | 1.00185 | 6.95–16.97 |
| m14-wasm/9 | 743.96 | 743.34 | **1.02029** | 6.95–16.97 |
| m14-wasm/10 | 795.17 | 815.07 | **1.02145** | 6.79–16.97 |
| m14-wasm/11 | 730.82 | 810.00 | **1.05935** | 6.79–15.93 |
| m14-wasm/12 | 824.77 | 841.18 | **1.01650** | 6.79–15.93 |
| m14-wasm/13 | 778.70 | 780.99 | 0.99792 | 6.57–15.93 |
| m14-wasm/14 | 784.04 | 797.79 | **1.01753** | 6.57–15.14 |
| m14-wasm/15 | 776.99 | 782.75 | **1.01713** | 6.57–15.14 |
| m14-wasm/16 | 778.60 | 789.97 | **1.01459** | 6.36–15.14 |
| m14-wasm/17 | 809.09 | 815.00 | **1.01430** | 6.36–14.24 |
| m14-wasm/18 | 789.05 | 804.83 | 1.00622 | 6.36–14.24 |
| m14-wasm/19 | 779.90 | 810.39 | **1.02013** | 6.36–14.24 |
| m14-wasm/20 | 821.28 | 799.25 | 1.00962 | 7.70–13.42 |
| m14-wasm/21 | 719.64 | 693.46 | **1.01027** | 7.70–13.42 |
| m14-wasm/22 | 1049.52 | 1039.65 | **1.01710** | 7.70–13.42 |
| m14-wasm/23 | 837.93 | 815.04 | **1.01060** | 7.80–12.91 |
| m14-wasm/24 | 973.24 | 999.07 | **1.02739** | 7.58–13.08 |
| m14-wasm/25 | 810.64 | 818.07 | **1.01743** | 7.58–13.08 |
| m14-wasm/26 | 1115.18 | 1116.77 | **1.03712** | 7.58–13.51 |
| m14-wasm/27 | 589.32 | 606.33 | **1.03407** | 7.37–13.51 |
| m14-wasm/28 | 784.06 | 802.61 | **1.01320** | 7.37–13.51 |
| m14-wasm/29 | 151.98 | 171.22 | **1.10980** | 7.37–13.79 |
| m14-wasm/30 | 166.22 | 182.25 | **1.11250** | 7.37–13.79 |
| m14-wasm/31 | 731.56 | 745.33 | **1.02833** | 7.26–13.79 |
| m14-wasm/32 | 766.20 | 814.24 | **1.02861** | 7.26–13.79 |
| m16/empty/stopped/1 | 57.11 | 55.49 | 0.96813 | 11.49–13.79 |
| m16/empty/stopped/16 | 58.27 | 53.10 | 0.89351 | 11.49–13.79 |
| m16/empty/stopped/64 | 57.35 | 56.56 | 1.00717 | 11.49–13.64 |
| m16/empty/steady/1 | 57.63 | 55.01 | 0.94739 | 11.49–13.64 |
| m16/empty/steady/16 | 58.15 | 56.12 | 0.98322 | 11.49–13.64 |
| m16/empty/steady/64 | 57.07 | 57.35 | 0.97606 | 11.49–13.64 |
| m16/empty/tails/1 | 58.43 | 57.29 | 0.98049 | 11.49–13.08 |
| m16/empty/tails/16 | 58.85 | 57.20 | 0.97188 | 11.49–13.08 |
| m16/empty/tails/64 | 60.75 | 58.52 | 0.96344 | 11.88–13.64 |
| m16/padding/false/16/A16 | 512.35 | 517.43 | 1.00992 | 10.15–12.40 |
| m16/padding/false/64/A16 | 512.85 | 516.53 | **1.01789** | 10.06–12.40 |
| m16/padding/false/64/B16 | 512.11 | 517.44 | 1.00770 | 10.06–12.69 |
| m16/padding/true/16/A16 | 764.22 | 768.97 | 1.00692 | 10.06–12.69 |
| m16/padding/true/64/A16 | 761.81 | 766.55 | 1.00457 | 9.66–12.69 |
| m16/padding/true/64/B16 | 853.93 | 871.50 | **1.02030** | 9.66–12.69 |
| m16/busy/A32/kick/0/0/percussive | 703.38 | 724.29 | **1.02689** | 9.58–13.39 |
| m16/busy/A32/kick/0/0/steals | 889.20 | 879.32 | **1.01958** | 9.36–13.39 |
| m16/busy/A32/kick/0/1/percussive | 880.16 | 869.96 | 0.99620 | 9.36–14.08 |
| m16/busy/A32/kick/0/1/steals | 990.52 | 1021.26 | **1.02449** | 9.36–14.08 |
| m16/busy/A32/kick/2/0/percussive | 723.36 | 783.09 | **1.07191** | 10.29–14.08 |
| m16/busy/A32/kick/2/0/steals | 873.21 | 919.38 | **1.05779** | 9.94–15.03 |
| m16/busy/A32/kick/2/1/percussive | 850.75 | 883.97 | **1.05108** | 9.94–15.03 |
| m16/busy/A32/kick/2/1/steals | 982.28 | 1046.83 | **1.04202** | 9.94–15.11 |
| m16/busy/A32/sub/0/0/steady | 604.35 | 611.20 | **1.01784** | 9.70–15.11 |
| m16/busy/A32/sub/0/0/steals | 820.95 | 812.24 | **1.01333** | 9.63–15.11 |
| m16/busy/A32/sub/0/1/steady | 709.44 | 720.51 | **1.01636** | 9.63–15.11 |
| m16/busy/A32/sub/0/1/steals | 922.95 | 959.82 | **1.03027** | 9.41–14.38 |
| m16/busy/A32/sub/2/0/steady | 612.95 | 647.08 | **1.05678** | 9.26–14.38 |
| m16/busy/A32/sub/2/0/steals | 831.68 | 858.13 | **1.04524** | 9.26–14.38 |
| m16/busy/A32/sub/2/1/steady | 737.25 | 777.14 | **1.05195** | 8.97–13.63 |
| m16/busy/A32/sub/2/1/steals | 932.32 | 991.40 | **1.04828** | 8.97–13.63 |
| m16/busy/A32/stab/0/0/steady | 515.22 | 540.51 | **1.04070** | 8.97–13.02 |
| m16/busy/A32/stab/0/0/steals | 714.25 | 721.51 | **1.01018** | 8.97–13.02 |
| m16/busy/A32/stab/0/1/steady | 641.76 | 675.86 | **1.07056** | 9.08–13.02 |
| m16/busy/A32/stab/0/1/steals | 838.60 | 859.99 | **1.02550** | 9.15–13.02 |
| m16/busy/A32/stab/2/0/steady | 565.75 | 591.42 | **1.06994** | 9.15–12.38 |
| m16/busy/A32/stab/2/0/steals | 735.39 | 782.26 | **1.04870** | 9.15–12.38 |
| m16/busy/A32/stab/2/1/steady | 684.48 | 721.82 | **1.06369** | 9.38–12.75 |
| m16/busy/A32/stab/2/1/steals | 856.85 | 892.81 | **1.05021** | 9.38–12.75 |
| m16/busy/A32/membrane/0/0/percussive | 475.75 | 485.54 | **1.03695** | 10.22–12.75 |
| m16/busy/A32/membrane/0/0/steals | 618.19 | 628.15 | **1.03357** | 10.27–13.33 |
| m16/busy/A32/membrane/0/1/percussive | 591.26 | 604.62 | **1.01340** | 10.27–13.33 |
| m16/busy/A32/membrane/0/1/steals | 715.54 | 741.29 | **1.03599** | 9.85–13.33 |
| m16/busy/A32/membrane/2/0/percussive | 518.78 | 537.19 | **1.04915** | 9.85–13.33 |
| m16/busy/A32/membrane/2/0/steals | 622.11 | 664.34 | **1.05675** | 9.85–13.33 |
| m16/busy/A32/membrane/2/1/percussive | 621.40 | 664.07 | **1.06100** | 9.46–12.66 |
| m16/busy/A32/membrane/2/1/steals | 766.77 | 777.25 | **1.03557** | 9.46–12.66 |
| m16/busy/A32/mixed/0/0/percussive | 584.88 | 598.71 | **1.02080** | 9.46–12.66 |
| m16/busy/A32/mixed/0/0/steals | 726.90 | 768.71 | **1.05458** | 9.46–12.05 |
| m16/busy/A32/mixed/0/1/percussive | 730.16 | 750.19 | **1.02044** | 9.46–12.05 |
| m16/busy/A32/mixed/0/1/steals | 869.67 | 904.23 | **1.03500** | 9.89–12.05 |
| m16/busy/A32/mixed/2/0/percussive | 631.42 | 666.04 | **1.05566** | 9.89–11.48 |
| m16/busy/A32/mixed/2/0/steals | 788.99 | 824.50 | **1.04500** | 9.57–11.48 |
| m16/busy/A32/mixed/2/1/percussive | 747.26 | 777.75 | **1.04935** | 9.57–12.60 |
| m16/busy/A32/mixed/2/1/steals | 916.94 | 947.68 | **1.04666** | 9.21–12.60 |
| m16/busy/B32/kick/0/0/percussive | 715.81 | 718.33 | 1.00532 | 9.21–12.60 |
| m16/busy/B32/kick/0/0/steals | 864.27 | 880.24 | **1.01848** | 9.21–12.60 |
| m16/busy/B32/kick/0/1/percussive | 826.62 | 851.41 | **1.01811** | 8.95–11.99 |
| m16/busy/B32/kick/0/1/steals | 967.74 | 1010.26 | **1.01680** | 8.95–12.71 |
| m16/busy/B32/kick/2/0/percussive | 738.38 | 767.63 | **1.03594** | 8.95–12.71 |
| m16/busy/B32/kick/2/0/steals | 880.98 | 921.09 | **1.04553** | 8.63–12.71 |
| m16/busy/B32/kick/2/1/percussive | 857.21 | 879.85 | **1.03737** | 8.63–12.71 |
| m16/busy/B32/kick/2/1/steals | 996.65 | 1024.62 | **1.03280** | 8.42–12.57 |
| m16/busy/B32/sub/0/0/steady | 599.86 | 618.90 | **1.02870** | 8.42–12.57 |
| m16/busy/B32/sub/0/0/steals | 826.84 | 847.33 | **1.01674** | 8.42–13.25 |
| m16/busy/B32/sub/0/1/steady | 736.99 | 738.75 | 1.00814 | 8.15–13.25 |
| m16/busy/B32/sub/0/1/steals | 948.96 | 970.85 | **1.02229** | 8.15–13.87 |
| m16/busy/B32/sub/2/0/steady | 644.21 | 672.23 | **1.04349** | 8.15–13.87 |
| m16/busy/B32/sub/2/0/steals | 858.77 | 884.30 | **1.03309** | 8.15–13.87 |
| m16/busy/B32/sub/2/1/steady | 758.37 | 798.62 | **1.05237** | 8.30–13.87 |
| m16/busy/B32/sub/2/1/steals | 956.04 | 977.32 | 0.97720 | 8.30–13.24 |
| m16/busy/B32/stab/0/0/steady | 525.74 | 541.32 | **1.03969** | 8.30–13.24 |
| m16/busy/B32/stab/0/0/steals | 700.97 | 721.32 | **1.02731** | 9.15–13.24 |
| m16/busy/B32/stab/0/1/steady | 639.84 | 654.52 | **1.02712** | 9.15–13.14 |
| m16/busy/B32/stab/0/1/steals | 814.61 | 856.04 | **1.03167** | 8.98–13.14 |
| m16/busy/B32/stab/2/0/steady | 551.97 | 595.92 | **1.05466** | 8.98–13.14 |
| m16/busy/B32/stab/2/0/steals | 729.10 | 763.93 | **1.03807** | 8.98–13.14 |
| m16/busy/B32/stab/2/1/steady | 689.98 | 723.78 | **1.05713** | 8.66–12.49 |
| m16/busy/B32/stab/2/1/steals | 918.69 | 888.45 | **1.03449** | 8.66–12.49 |
| m16/busy/B32/membrane/0/0/percussive | 484.63 | 504.91 | **1.03687** | 8.66–13.09 |
| m16/busy/B32/membrane/0/0/steals | 624.74 | 673.02 | **1.07362** | 8.66–13.09 |
| m16/busy/B32/membrane/0/1/percussive | 617.23 | 628.72 | **1.01862** | 9.65–13.09 |
| m16/busy/B32/membrane/0/1/steals | 736.92 | 748.20 | **1.01411** | 9.65–13.09 |
| m16/busy/B32/membrane/2/0/percussive | 523.76 | 551.91 | **1.07401** | 9.65–12.87 |
| m16/busy/B32/membrane/2/0/steals | 654.20 | 671.68 | **1.02783** | 9.28–12.87 |
| m16/busy/B32/membrane/2/1/percussive | 640.56 | 674.06 | **1.06805** | 9.28–13.45 |
| m16/busy/B32/membrane/2/1/steals | 761.23 | 888.40 | **1.07144** | 9.28–13.45 |
| m16/busy/B32/mixed/0/0/percussive | 695.00 | 630.57 | **1.02062** | 9.28–14.05 |
| m16/busy/B32/mixed/0/0/steals | 767.53 | 775.83 | **1.01688** | 9.58–14.77 |
| m16/busy/B32/mixed/0/1/percussive | 710.41 | 735.38 | **1.02814** | 9.58–14.77 |
| m16/busy/B32/mixed/0/1/steals | 897.94 | 915.33 | **1.01936** | 9.37–14.77 |
| m16/busy/B32/mixed/2/0/percussive | 629.05 | 642.69 | **1.05595** | 9.37–14.77 |
| m16/busy/B32/mixed/2/0/steals | 763.68 | 840.63 | **1.09305** | 9.37–13.91 |
| m16/busy/B32/mixed/2/1/percussive | 744.77 | 777.87 | **1.04526** | 9.37–13.91 |
| m16/busy/B32/mixed/2/1/steals | 902.15 | 982.61 | **1.08521** | 9.58–13.91 |
| m16/lanes/A16/0/0/0/distinct | 415.27 | 420.57 | **1.02308** | 9.42–13.06 |
| m16/lanes/A16/0/8/8/distinct | 486.73 | 459.81 | 0.97441 | 9.42–13.06 |
| m16/lanes/A16/0/64/0/distinct | 646.88 | 650.13 | 1.00706 | 9.42–13.86 |
| m16/lanes/A16/0/0/64/distinct | 836.87 | 828.17 | **1.02870** | 10.03–13.86 |
| m16/lanes/A16/0/64/64/distinct | 918.96 | 977.90 | **1.02696** | 10.03–13.86 |
| m16/lanes/A16/0/64/64/identical | 741.18 | 786.01 | **1.04895** | 9.94–13.86 |
| m16/lanes/A16/0/64/64/constant | 423.09 | 420.68 | **1.01330** | 9.67–13.07 |
| m16/lanes/A16/0/64/64/step | 706.18 | 742.21 | **1.05137** | 9.67–13.07 |
| m16/lanes/A16/0/64/64/masked | 621.01 | 648.17 | **1.05211** | 9.67–13.07 |
| m16/lanes/A16/2/0/0/distinct | 425.55 | 428.04 | **1.01037** | 9.67–13.07 |
| m16/lanes/A16/2/8/8/distinct | 469.30 | 483.65 | **1.03057** | 9.70–12.26 |
| m16/lanes/A16/2/64/0/distinct | 642.74 | 678.95 | **1.04205** | 9.41–12.26 |
| m16/lanes/A16/2/0/64/distinct | 813.92 | 881.57 | **1.08312** | 9.41–12.26 |
| m16/lanes/A16/2/64/64/distinct | 950.36 | 949.02 | 1.00309 | 9.41–12.26 |
| m16/lanes/A16/2/64/64/identical | 775.23 | 810.47 | **1.04546** | 9.41–11.60 |
| m16/lanes/A16/2/64/64/constant | 416.20 | 441.87 | **1.04566** | 9.28–11.60 |
| m16/lanes/A16/2/64/64/step | 748.25 | 770.72 | **1.04727** | 9.28–11.60 |
| m16/lanes/A16/2/64/64/masked | 637.30 | 660.69 | **1.05666** | 9.28–11.07 |
| m16/lanes/A32/0/0/0/distinct | 740.41 | 742.75 | 1.00316 | 9.28–11.07 |
| m16/lanes/A32/0/8/8/distinct | 772.96 | 791.05 | **1.01924** | 9.58–11.07 |
| m16/lanes/A32/0/64/0/distinct | 932.09 | 943.82 | **1.04524** | 9.57–11.07 |
| m16/lanes/A32/0/0/64/distinct | 1014.72 | 1081.10 | **1.04507** | 9.38–10.75 |
| m16/lanes/A32/0/64/64/distinct | 1170.29 | 1244.40 | **1.03448** | 9.38–10.75 |
| m16/lanes/A32/0/64/64/identical | 1007.70 | 1027.89 | **1.03118** | 9.38–10.73 |
| m16/lanes/A32/0/64/64/constant | 733.88 | 733.20 | **1.01112** | 9.41–10.84 |
| m16/lanes/A32/0/64/64/step | 967.32 | 1003.13 | **1.04718** | 9.13–10.84 |
| m16/lanes/A32/0/64/64/masked | 947.59 | 952.74 | 0.99495 | 9.13–10.84 |
| m16/lanes/A32/2/0/0/distinct | 749.37 | 767.78 | **1.03247** | 9.13–10.61 |
| m16/lanes/A32/2/8/8/distinct | 766.46 | 807.21 | **1.03646** | 8.80–10.61 |
| m16/lanes/A32/2/64/0/distinct | 912.65 | 1023.93 | **1.05965** | 8.80–11.04 |
| m16/lanes/A32/2/0/64/distinct | 1037.32 | 1099.41 | **1.04372** | 8.58–11.04 |
| m16/lanes/A32/2/64/64/distinct | 1208.23 | 1210.17 | **1.02960** | 8.58–11.84 |
| m16/lanes/A32/2/64/64/identical | 1070.09 | 1130.68 | **1.09151** | 8.58–11.84 |
| m16/lanes/A32/2/64/64/constant | 763.92 | 764.96 | **1.04470** | 8.85–11.84 |
| m16/lanes/A32/2/64/64/step | 1044.52 | 1094.39 | 0.98395 | 8.85–12.20 |
| m16/lanes/A32/2/64/64/masked | 1018.19 | 1041.38 | **1.03648** | 8.46–13.06 |
| m16/rows/1/0/false | 765.43 | 793.05 | **1.03608** | 7.85–11.60 |
| m16/rows/1/0/true | 788.76 | 817.62 | **1.03659** | 7.99–11.60 |
| m16/rows/1/0.45/false | 784.94 | 794.55 | **1.04844** | 7.99–11.31 |
| m16/rows/1/0.45/true | 775.65 | 798.55 | **1.03823** | 7.99–11.31 |
| m16/rows/16/0/false | 779.81 | 795.04 | **1.03829** | 8.19–11.31 |
| m16/rows/16/0/true | 660.05 | 714.81 | **1.04326** | 7.85–11.30 |
| m16/rows/16/0.45/false | 772.84 | 802.03 | **1.04369** | 7.85–11.30 |
| m16/rows/16/0.45/true | 713.31 | 756.22 | **1.04134** | 7.85–12.40 |
| m16/tails/0 | 745.86 | 846.67 | **1.12083** | 11.80–12.40 |
| m16/tails/1 | 862.92 | 1017.83 | **1.13056** | 11.57–12.40 |
| m16/overload/mixed | 1574.67 | 1647.81 | **1.05738** | 11.57–13.57 |
| m16/overload/stab | 1726.20 | 1838.26 | **1.02438** | 11.53–13.57 |
| m16/overload/sub | 1606.41 | 1625.86 | **1.02711** | 11.53–13.57 |
| m17/eqQ-default | 1001.27 | 1022.61 | **1.03050** | 12.53–14.48 |
| m17/eqQ-4 | 1007.12 | 1039.98 | **1.02996** | 12.53–14.48 |
| m17/eqQ-ramp | 1035.41 | 1089.37 | **1.04248** | 13.01–14.48 |
| m17/toneDecay-0 | 736.99 | 754.81 | 0.99202 | 12.53–14.77 |
| m17/toneDecay-0.08 | 772.64 | 796.80 | **1.03127** | 12.53–14.77 |

Candidate N64 minus matched N16 padding costs, median of five observations; the budget is min(25 µs, 5% of that N16 mean).

| Padding workload | Extra µs | Budget µs | Gate |
| --- | ---: | ---: | --- |
| empty/stopped/64 | 1.972 | 2.655 | pass |
| empty/steady/64 | -0.165 | 2.806 | pass |
| empty/tails/64 | 0.581 | 2.860 | pass |
| padding/false/A16 | 17.978 | 25.000 | pass |
| padding/false/B16 | 4.757 | 25.000 | pass |
| padding/true/A16 | -2.414 | 25.000 | pass |
| padding/true/B16 | 108.370 | 25.000 | **MISS** |

| New workload | Mean µs | Peak µs | Increment µs | Primary/fade voices | Active strips min–max | Load before–after | Gate |
| --- | ---: | ---: | ---: | --- | --- | --- | --- |
| eq/16/A16/0/0 | 463.63 | 3368.41 | — | 16/0 | 16–16 | 12.88–12.88 | pass |
| eq/16/A16/1/0 | 522.63 | 7544.58 | 59.00 | 16/0 | 16–16 | 12.88–12.88 | pass |
| eq/16/A16/1/3 | 547.72 | 8629.59 | 84.09 | 16/0 | 16–16 | 12.88–12.49 | pass |
| eq/16/A16/1/4 | 535.07 | 8299.93 | 71.44 | 16/0 | 16–16 | 12.49–12.49 | pass |
| eq/16/A16/4/0 | 705.97 | 11908.23 | 242.34 | 16/0 | 16–16 | 12.49–12.49 | pass |
| eq/16/A16/4/3 | 777.20 | 1082.95 | 313.57 | 16/0 | 16–16 | 12.49–12.49 | pass |
| eq/16/A16/4/4 | 698.62 | 910.15 | 234.99 | 16/0 | 16–16 | 12.49–12.49 | pass |
| lanes/16/A16/hz-q | 993.80 | 10474.16 | 530.17 | 16/0 | 16–16 | 12.49–12.49 | **MISS** |
| lanes/16/A16/mix-db | 806.64 | 9293.53 | 343.01 | 16/0 | 16–16 | 12.49–12.05 | pass |
| lanes/16/A16/on-shape | 698.59 | 7616.28 | 234.95 | 16/0 | 16–16 | 12.05–12.05 | pass |
| width/16/A16/1 | 620.38 | 8628.49 | 35.27 | 16/0 | 16–16 | 12.05–12.05 | pass |
| width/16/A16/30 | 615.02 | 10602.14 | 165.55 | 16/0 | 16–16 | 12.05–12.05 | pass |
| lfo/16/A16/0 | 497.73 | 8425.42 | — | 16/0 | 16–16 | 12.05–12.05 | pass |
| lfo/16/A16/3 | 447.64 | 8439.59 | -50.09 | 16/0 | 16–16 | 12.05–12.05 | pass |
| lfo/16/A16/4 | 496.28 | 594.13 | -1.45 | 16/0 | 16–16 | 12.05–12.05 | pass |
| lfo/16/A16/5 | 453.02 | 599.05 | -44.72 | 16/0 | 16–16 | 12.05–12.05 | pass |
| transitions/16/A16 | 982.04 | 9791.92 | 518.41 | 16/0 | 16–16 | 12.05–13.09 | **MISS** |
| eq/64/B16/0/0 | 524.44 | 8414.37 | — | 16/0 | 16–16 | 13.09–13.09 | pass |
| eq/64/B16/1/0 | 541.06 | 686.66 | 16.62 | 16/0 | 16–16 | 13.09–13.09 | pass |
| eq/64/B16/1/3 | 537.80 | 719.01 | 13.35 | 16/0 | 16–16 | 13.09–13.09 | pass |
| eq/64/B16/1/4 | 621.22 | 1261.31 | 96.77 | 16/0 | 16–16 | 13.09–13.09 | pass |
| eq/64/B16/4/0 | 718.20 | 1157.31 | 193.75 | 16/0 | 16–16 | 13.09–13.09 | pass |
| eq/64/B16/4/3 | 684.48 | 944.71 | 160.04 | 16/0 | 16–16 | 13.09–14.04 | pass |
| eq/64/B16/4/4 | 678.13 | 911.09 | 153.69 | 16/0 | 16–16 | 14.04–14.04 | pass |
| lanes/64/B16/hz-q | 967.41 | 1824.33 | 442.96 | 16/0 | 16–16 | 14.04–14.04 | **MISS** |
| lanes/64/B16/mix-db | 854.05 | 1105.47 | 329.61 | 16/0 | 16–16 | 14.04–14.04 | pass |
| lanes/64/B16/on-shape | 698.39 | 898.74 | 173.95 | 16/0 | 16–16 | 14.04–14.04 | pass |
| width/64/B16/1 | 467.43 | 823.30 | -0.84 | 16/0 | 16–16 | 14.04–14.04 | pass |
| width/64/B16/30 | 469.26 | 608.67 | 15.00 | 16/0 | 16–16 | 14.04–14.04 | pass |
| lfo/64/B16/0 | 449.17 | 605.78 | — | 16/0 | 16–16 | 14.04–14.04 | pass |
| lfo/64/B16/3 | 433.10 | 580.26 | -16.08 | 16/0 | 16–16 | 14.04–14.04 | pass |
| lfo/64/B16/4 | 469.33 | 611.03 | 20.15 | 16/0 | 16–16 | 14.04–14.04 | pass |
| lfo/64/B16/5 | 454.55 | 604.73 | 5.38 | 16/0 | 16–16 | 14.04–14.04 | pass |
| transitions/64/B16 | 904.63 | 5993.16 | 380.19 | 16/0 | 16–16 | 14.04–14.04 | pass |
| eq/64/A32/0/0 | 833.83 | 1065.33 | — | 32/0 | 32–32 | 14.04–14.04 | pass |
| eq/64/A32/1/0 | 940.07 | 1571.99 | 106.25 | 32/0 | 32–32 | 14.04–14.04 | pass |
| eq/64/A32/1/3 | 967.18 | 1267.03 | 133.36 | 32/0 | 32–32 | 14.04–14.92 | **MISS** |
| eq/64/A32/1/4 | 979.72 | 1934.51 | 145.90 | 32/0 | 32–32 | 14.92–14.92 | **MISS** |
| eq/64/A32/4/0 | 1364.40 | 1494.95 | 530.57 | 32/0 | 32–32 | 14.92–14.92 | **MISS** |
| eq/64/A32/4/3 | 1584.96 | 1844.64 | 751.13 | 32/0 | 32–32 | 14.92–14.28 | **MISS** |
| eq/64/A32/4/4 | 1342.11 | 2134.29 | 508.28 | 32/0 | 32–32 | 14.28–14.28 | **MISS** |
| lanes/64/A32/hz-q | 1374.63 | 1820.72 | 540.81 | 32/0 | 32–32 | 14.28–14.28 | **MISS** |
| lanes/64/A32/mix-db | 1196.71 | 1795.97 | 362.89 | 32/0 | 32–32 | 14.28–14.28 | **MISS** |
| lanes/64/A32/on-shape | 1157.30 | 1426.21 | 323.47 | 32/0 | 32–32 | 14.28–14.98 | **MISS** |
| width/64/A32/1 | 1058.30 | 1121.30 | 227.46 | 32/0 | 32–32 | 14.98–14.98 | **MISS** |
| width/64/A32/30 | 1055.90 | 1117.46 | 214.77 | 32/0 | 32–32 | 14.98–14.98 | **MISS** |
| lfo/64/A32/0 | 1007.72 | 1088.64 | — | 32/0 | 32–32 | 14.98–14.98 | **MISS** |
| lfo/64/A32/3 | 834.13 | 2144.26 | -173.59 | 32/0 | 32–32 | 14.98–14.50 | pass |
| lfo/64/A32/4 | 1009.04 | 1080.68 | 1.31 | 32/0 | 32–32 | 14.50–14.50 | **MISS** |
| lfo/64/A32/5 | 800.15 | 2004.32 | -207.57 | 32/0 | 32–32 | 14.50–14.50 | pass |
| transitions/64/A32 | 1734.20 | 4011.58 | 900.38 | 32/0 | 32–32 | 14.50–14.50 | **MISS** |
| eq/64/B32/0/0 | 824.48 | 1274.78 | — | 32/0 | 32–32 | 14.50–15.10 | pass |
| eq/64/B32/1/0 | 920.94 | 1260.95 | 96.46 | 32/0 | 32–32 | 15.10–15.10 | pass |
| eq/64/B32/1/3 | 957.45 | 1296.41 | 132.97 | 32/0 | 32–32 | 15.10–15.10 | **MISS** |
| eq/64/B32/1/4 | 1200.27 | 1354.37 | 375.79 | 32/0 | 32–32 | 15.10–15.10 | **MISS** |
| eq/64/B32/4/0 | 1478.09 | 2536.22 | 653.61 | 32/0 | 32–32 | 15.10–15.50 | **MISS** |
| eq/64/B32/4/3 | 1494.24 | 1676.63 | 669.76 | 32/0 | 32–32 | 15.50–15.50 | **MISS** |
| eq/64/B32/4/4 | 1254.70 | 1653.09 | 430.22 | 32/0 | 32–32 | 15.50–15.50 | **MISS** |
| lanes/64/B32/hz-q | 1322.52 | 1785.89 | 498.04 | 32/0 | 32–32 | 15.50–15.50 | **MISS** |
| lanes/64/B32/mix-db | 1179.12 | 1484.00 | 354.64 | 32/0 | 32–32 | 15.50–15.29 | **MISS** |
| lanes/64/B32/on-shape | 995.49 | 1340.59 | 171.01 | 32/0 | 32–32 | 15.29–15.29 | **MISS** |
| width/64/B32/1 | 812.80 | 1967.48 | -22.74 | 32/0 | 32–32 | 15.29–15.29 | pass |
| width/64/B32/30 | 825.34 | 1133.92 | -0.72 | 32/0 | 32–32 | 15.29–15.29 | pass |
| lfo/64/B32/0 | 781.09 | 1102.84 | — | 32/0 | 32–32 | 15.29–14.95 | pass |
| lfo/64/B32/3 | 820.59 | 1228.02 | 39.50 | 32/0 | 32–32 | 14.95–14.95 | pass |
| lfo/64/B32/4 | 828.79 | 1126.32 | 47.70 | 32/0 | 32–32 | 14.95–14.95 | pass |
| lfo/64/B32/5 | 773.61 | 1123.20 | -7.48 | 32/0 | 32–32 | 14.95–14.95 | pass |
| transitions/64/B32 | 2055.03 | 2577.70 | 1230.56 | 32/0 | 32–32 | 14.95–14.39 | **MISS** |
| off/1/false | 137.14 | 4105.55 | — | 0/0 | 0–0 | 14.39–14.39 | pass |
| off/1/true | 106.66 | 128.85 | — | 0/0 | 0–0 | 14.39–14.39 | pass |
| off/16/false | 104.36 | 203.16 | — | 0/0 | 0–0 | 14.39–14.39 | pass |
| off/16/true | 436.14 | 607.08 | — | 0/0 | 0–0 | 14.39–14.39 | pass |
| off/64/false | 241.78 | 379.74 | — | 0/0 | 0–0 | 14.39–14.39 | pass |
| off/64/true | 538.08 | 825.82 | — | 0/0 | 0–0 | 14.39–14.39 | pass |
| tails/all64/1 | 1430.77 | 13464.54 | — | 32/0 | 64–64 | 14.39–14.39 | **MISS** |
| tails/all64/4 | 1981.66 | 16839.55 | — | 32/0 | 64–64 | 14.39–14.44 | stress |
| eq/16/A16/0/0/os0 | 400.01 | 519.47 | — | 16/0 | 16–16 | 14.44–14.44 | pass |
| eq/16/A16/1/0/os0 | 455.23 | 614.25 | 55.22 | 16/0 | 16–16 | 14.44–14.44 | pass |
| eq/16/A16/1/3/os0 | 469.87 | 614.64 | 69.86 | 16/0 | 16–16 | 14.44–14.44 | pass |
| eq/16/A16/1/4/os0 | 505.07 | 621.98 | 105.06 | 16/0 | 16–16 | 14.44–14.44 | pass |
| eq/16/A16/4/0/os0 | 698.23 | 738.62 | 298.22 | 16/0 | 16–16 | 14.44–14.44 | pass |
| eq/16/A16/4/3/os0 | 771.93 | 825.73 | 371.92 | 16/0 | 16–16 | 14.44–14.44 | pass |
| eq/16/A16/4/4/os0 | 775.04 | 815.05 | 375.03 | 16/0 | 16–16 | 14.44–14.25 | pass |
| width/16/A16/1/bypass | 585.11 | 610.43 | — | 16/0 | 16–16 | 14.25–14.25 | pass |
| width/16/A16/30/bypass | 449.46 | 586.04 | — | 16/0 | 16–16 | 14.25–14.25 | pass |
| eq/64/B16/0/0/os0 | 384.68 | 523.26 | — | 16/0 | 16–16 | 14.25–14.25 | pass |
| eq/64/B16/1/0/os0 | 496.99 | 615.20 | 112.31 | 16/0 | 16–16 | 14.25–14.25 | pass |
| eq/64/B16/1/3/os0 | 461.36 | 598.75 | 76.67 | 16/0 | 16–16 | 14.25–14.25 | pass |
| eq/64/B16/1/4/os0 | 486.29 | 1055.52 | 101.61 | 16/0 | 16–16 | 14.25–14.25 | pass |
| eq/64/B16/4/0/os0 | 717.45 | 6726.46 | 332.77 | 16/0 | 16–16 | 14.25–14.25 | pass |
| eq/64/B16/4/3/os0 | 766.97 | 790.78 | 382.29 | 16/0 | 16–16 | 14.25–13.67 | pass |
| eq/64/B16/4/4/os0 | 668.14 | 921.44 | 283.46 | 16/0 | 16–16 | 13.67–13.67 | pass |
| width/64/B16/1/bypass | 468.27 | 607.77 | — | 16/0 | 16–16 | 13.67–13.67 | pass |
| width/64/B16/30/bypass | 454.26 | 617.14 | — | 16/0 | 16–16 | 13.67–13.67 | pass |
| eq/64/A32/0/0/96k | 798.95 | 1073.88 | — | 32/0 | 32–32 | 13.67–13.67 | pass |
| eq/64/A32/0/0/os0 | 716.25 | 8641.07 | — | 32/0 | 32–32 | 13.67–13.67 | pass |
| eq/64/A32/1/0/96k | 957.49 | 2632.18 | 158.55 | 32/0 | 32–32 | 13.67–13.67 | **MISS** |
| eq/64/A32/1/0/os0 | 830.09 | 1060.82 | 113.84 | 32/0 | 32–32 | 13.67–14.41 | pass |
| eq/64/A32/1/3/96k | 945.48 | 1226.53 | 146.53 | 32/0 | 32–32 | 14.41–14.41 | pass |
| eq/64/A32/1/3/os0 | 839.95 | 1070.14 | 123.70 | 32/0 | 32–32 | 14.41–14.41 | pass |
| eq/64/A32/1/4/96k | 1717.06 | 19894.29 | 918.12 | 32/0 | 32–32 | 14.41–14.41 | **MISS** |
| eq/64/A32/1/4/os0 | 866.09 | 1085.82 | 149.84 | 32/0 | 32–32 | 14.41–14.06 | pass |
| eq/64/A32/4/0/96k | 1292.05 | 1495.66 | 493.11 | 32/0 | 32–32 | 14.06–14.06 | **MISS** |
| eq/64/A32/4/0/os0 | 1041.99 | 1323.66 | 325.74 | 32/0 | 32–32 | 14.06–14.06 | **MISS** |
| eq/64/A32/4/3/96k | 1424.13 | 1611.94 | 625.19 | 32/0 | 32–32 | 14.06–14.06 | **MISS** |
| eq/64/A32/4/3/os0 | 1178.91 | 1478.14 | 462.66 | 32/0 | 32–32 | 14.06–14.86 | **MISS** |
| eq/64/A32/4/4/96k | 1284.81 | 1767.42 | 485.86 | 32/0 | 32–32 | 14.86–14.86 | **MISS** |
| eq/64/A32/4/4/os0 | 1135.51 | 1445.99 | 419.26 | 32/0 | 32–32 | 14.86–14.86 | **MISS** |
| width/64/A32/1/bypass | 830.84 | 1059.85 | — | 32/0 | 32–32 | 14.86–14.86 | pass |
| width/64/A32/1/96k | 855.20 | 9721.64 | — | 32/0 | 32–32 | 14.86–14.71 | **MISS** |
| width/64/A32/30/bypass | 841.13 | 6236.63 | — | 32/0 | 32–32 | 14.71–14.71 | pass |
| width/64/A32/30/96k | 874.99 | 1070.88 | — | 32/0 | 32–32 | 14.71–14.71 | pass |
| lfo/64/A32/0/96k | 998.60 | 1065.51 | — | 32/0 | 32–32 | 14.71–14.71 | pass |
| lfo/64/A32/3/96k | 835.75 | 1089.84 | -162.86 | 32/0 | 32–32 | 14.71–14.71 | pass |
| transitions/64/A32/96k | 1687.60 | 2253.02 | 888.65 | 32/0 | 32–32 | 14.71–14.01 | **MISS** |
| eq/64/B32/0/0/os0 | 806.12 | 968.78 | — | 32/0 | 32–32 | 14.01–14.01 | pass |
| eq/64/B32/1/0/os0 | 1046.64 | 1091.19 | 240.52 | 32/0 | 32–32 | 14.01–14.01 | **MISS** |
| eq/64/B32/1/3/os0 | 876.15 | 1121.72 | 70.03 | 32/0 | 32–32 | 14.01–14.01 | pass |
| eq/64/B32/1/4/os0 | 811.27 | 1132.11 | 5.15 | 32/0 | 32–32 | 14.01–13.53 | pass |
| eq/64/B32/4/0/os0 | 982.77 | 1338.21 | 176.65 | 32/0 | 32–32 | 13.53–13.53 | **MISS** |
| eq/64/B32/4/3/os0 | 1122.59 | 1612.31 | 316.48 | 32/0 | 32–32 | 13.53–13.53 | **MISS** |
| eq/64/B32/4/4/os0 | 1128.83 | 1469.88 | 322.71 | 32/0 | 32–32 | 13.53–13.53 | **MISS** |
| width/64/B32/1/bypass | 835.55 | 1110.86 | — | 32/0 | 32–32 | 13.53–13.97 | pass |
| width/64/B32/30/bypass | 826.06 | 1058.45 | — | 32/0 | 32–32 | 13.97–13.97 | pass |

| Service / chase / preroll workload | Mean µs | Peak µs | Prefix total ms | Load before–after | Gate |
| --- | ---: | ---: | ---: | --- | --- |
| service/48000/1/same-type | 162.18 | 378.38 | — | 14.77–14.77 | pass |
| service/48000/1/type-edit | 153.14 | 272.39 | — | 14.77–14.77 | pass |
| service/48000/1/invalid-final | 120.25 | 161.16 | — | 14.77–14.77 | pass |
| service/48000/1/maximum-small-maximum | 164.04 | 220.55 | — | 14.77–14.77 | pass |
| service/48000/16/same-type | 645.79 | 814.21 | — | 14.77–14.77 | pass |
| service/48000/16/type-edit | 711.46 | 864.55 | — | 14.77–14.77 | pass |
| service/48000/16/invalid-final | 568.20 | 700.75 | — | 14.77–14.77 | pass |
| service/48000/16/maximum-small-maximum | 643.21 | 860.08 | — | 14.77–14.77 | pass |
| service/48000/64/same-type | 1739.58 | 2062.26 | — | 14.77–14.77 | pass |
| service/48000/64/type-edit | 1822.90 | 2153.70 | — | 14.77–14.77 | pass |
| service/48000/64/invalid-final | 1554.07 | 1896.12 | — | 14.77–14.62 | pass |
| service/48000/64/maximum-small-maximum | 1665.86 | 2239.65 | — | 14.62–14.62 | pass |
| service/96000/1/same-type | 156.06 | 201.73 | — | 14.62–14.62 | pass |
| service/96000/1/type-edit | 164.33 | 203.53 | — | 14.62–14.62 | pass |
| service/96000/1/invalid-final | 135.52 | 169.21 | — | 14.62–14.62 | pass |
| service/96000/1/maximum-small-maximum | 157.10 | 218.52 | — | 14.62–14.62 | pass |
| service/96000/16/same-type | 643.72 | 841.43 | — | 14.62–14.62 | pass |
| service/96000/16/type-edit | 663.90 | 862.96 | — | 14.62–14.62 | pass |
| service/96000/16/invalid-final | 593.38 | 728.54 | — | 14.62–14.62 | pass |
| service/96000/16/maximum-small-maximum | 741.15 | 1099.63 | — | 14.62–14.62 | pass |
| service/96000/64/same-type | 1744.31 | 2201.77 | — | 14.62–14.62 | **MISS** |
| service/96000/64/type-edit | 1942.89 | 2387.42 | — | 14.62–14.62 | **MISS** |
| service/96000/64/invalid-final | 1435.01 | 1832.17 | — | 14.62–14.62 | **MISS** |
| service/96000/64/maximum-small-maximum | 1526.56 | 2259.87 | — | 14.62–14.62 | **MISS** |
| prefix/16/64/512/0 | — | 856.12 | 19.03 | 14.62–14.62 | pass |
| prefix/16/64/512/1 | — | 1119.20 | 21.91 | 14.62–14.62 | **MISS** |
| prefix/16/8/4096/0 | — | 777.84 | 11.75 | 14.62–14.62 | pass |
| prefix/16/8/4096/1 | — | 881.49 | 14.74 | 14.62–14.62 | pass |
| prefix/16/64/0/0 | — | 754.22 | 14.44 | 14.62–14.62 | pass |
| prefix/16/64/0/1 | — | 784.71 | 16.66 | 14.62–14.62 | pass |
| prefix/32/64/512/0 | — | 1048.19 | 17.67 | 14.62–14.62 | **MISS** |
| prefix/32/64/512/1 | — | 1094.23 | 22.04 | 14.62–13.93 | **MISS** |
| prefix/32/8/4096/0 | — | 1062.13 | 12.60 | 13.93–13.93 | **MISS** |
| prefix/32/8/4096/1 | — | 1059.18 | 16.04 | 13.93–13.93 | **MISS** |
| prefix/32/64/0/0 | — | 1418.59 | 21.59 | 13.93–13.93 | **MISS** |
| prefix/32/64/0/1 | — | 1032.31 | 19.15 | 13.93–13.93 | **MISS** |
| preroll/16/48000/16 | — | 26270.85 | — | 13.93–12.85 | **MISS** |
| preroll/16/48000/32 | — | 3621.20 | — | 12.85–10.46 | **MISS** |
| preroll/16/96000/16 | — | 2046.72 | — | 10.46–10.28 | **MISS** |
| preroll/16/96000/32 | — | 5062.49 | — | 10.28–11.51 | **MISS** |
| preroll/32/48000/16 | — | 4086.76 | — | 11.51–9.89 | **MISS** |
| preroll/32/48000/32 | — | 4029.39 | — | 9.89–10.99 | **MISS** |
| preroll/32/96000/16 | — | 2435.98 | — | 10.99–9.23 | **MISS** |
| preroll/32/96000/32 | — | 2190.99 | — | 9.23–9.45 | **MISS** |

## Reproducing the checks

Set `TMPDIR=$HOME/.cache/dub-techno-sep/tmp` and run from `engine/`. For a
fresh temporary directory, prepare the frozen inputs (the capture script
refuses to overwrite existing blobs):

```sh
mkdir -p "$TMPDIR/m18/baseline"
git -C .. archive 553f30afaa23d0e5c3158fb2fff95f5c3e1c25a3 | tar -x -C "$TMPDIR/m18/baseline"
node scripts/m18-freeze-inputs.mjs
git -C .. show 5fa54a8caaec2954c143b69c29962ff422794520:spec/contract.json > "$TMPDIR/m18/retained-contract.json"
export CARGO_TARGET_DIR="$TMPDIR/m18/build-target"
cargo test --release --no-fail-fast
cargo clippy --all-targets --release -- -D warnings
cargo build --release --target wasm32-unknown-unknown
```

The full HEAD native golden test requires those disk-backed inputs. The six
blobs total about 2.6 MiB and their full PCM captures about 1.8 GiB across both
backends, so neither is added to the repository. The recorded input hashes
make regeneration auditable. No reference update is needed to run checks.

Use the production wasm for `tests/m13-goldens.mjs` through
`tests/m18-goldens.mjs` via `DT_WASM`; rerun the latter with `--neutral17`.
`tests/m18-wasm.mjs` uses `$TMPDIR/m18/m17-production.wasm` and
`m18-production.wasm`. The codec cross-check is `node tests/m18-codec.mjs`
after `cargo run --release --example m18_codec > "$TMPDIR/m18/codec.txt"`.
It checked all 3,840 valid IDs and all 65,536 u16 decode inputs against Claude's
generated web codec, including invalid and overflowing IDs.

Build archived HEAD and current source with `--features bench-internals`
into `m17-bench.wasm` and `m18-bench.wasm` under the same temporary directory.
Run `scripts/m18-run-audio-ab.py`, `scripts/m18-expanded-audio.py`, then
`taskset -c 7 node --no-liftoff tests/m18-audio.mjs`, and
`bash scripts/m18-final-gates.sh`. The ordinary audio runner logs uptime per
case. Finally `python3 scripts/m18-summarize.py` writes the small summaries.
The retained audio fixture generator deliberately uses the archived v15
contract above (SHA in `build.json`), preserving its original 79 exponential
targets; using the newer contract changes that historical workload.


## Final build

Production SHA-256:

`186af57bef946c455be0084cd15c8a2d323a662bd566bc5abd26a85bb44be7a0`

The 553,598-byte artifact is available at
`engine/target/wasm32-unknown-unknown/release/dubtracker_engine.wasm` from the
repository root; its backing storage is under `$TMPDIR/m18/production/`.
The independent final release rebuild has the same hash.

M18 diagnostic benchmark SHA-256:
`327d00844dab08f59c2a708acd40620fcf1b3b2209a70e09cfe1c2e5536cbc9d`.
M17 production baseline SHA-256:
`915024cc9ec4bd597fd06516e710550b4d2279cbbf04a2ed06c4f475a2336621`.
M17 archived-HEAD benchmark SHA-256:
`f9e196e16f85907b01ac7d271c9b9d53982ecf1be52e50eebd9f9fad7bb99263`.
The benchmark-only exports are absent from production. Toolchain:
Rust 1.99.1 (`58cf8f9c3`, 2026-10-13), Node v26.12.0; source hashes are in
`tests/fixtures/m18/build.json`.

Only engine files and allowed temporary artifacts were written. Claude's
concurrent web/spec/script changes are outside this report. No commit or
state-changing git command was made.

## Round 2 — CPU

Round 2 uses the accepted round 1 production artifact as a second reference,
in addition to M17. No DSP contract, reference PCM, demo, callback budget,
coefficient-update phase, or preparation protocol is changed.

### Profile before optimization

V8 Inspector sampled pinned production wasm on CPU 7, with TurboFan
(`--no-liftoff`), a 100 µs sampling interval, 1,000 warmup blocks and 6,000
profiled 128-frame blocks at 48 kHz. The fixture holds 16 sub voices, with
oversampling off, either no inserts or one 933 Hz / −9 dB / Q5 bell on each
channel. The following are **self-sample percentages**, for width 2 ms.
Inlined work belongs to its containing function; these are not additive
measurements of independently timed kernels.

| Function / work | M17, no insert | Round 1, no insert | Round 1, one bell/channel |
| --- | ---: | ---: | ---: |
| Engine sample / inlined controls and strip processing | 31.49% | 36.23% | 41.60% |
| Voice sample | 18.86% | 16.31% | 14.23% |
| Voice iteration / accumulation | 4.09% | 3.71% | 3.27% |
| Delay-line interpolation | 8.44% | 8.87% | 7.31% |
| sinf | 8.69% | 7.31% | 6.11% |
| expm1f | 8.66% | 7.53% | 6.22% |
| exp2 | 4.08% | 4.87% | 3.93% |
| exp | 3.23% | 3.36% | 3.54% |
| Plate calibration | 2.68% | 2.35% | — |
| EQ path, outside the containing strip loop | — | — | 2.61% |
| Insert idle queries | — | — | 0.97% |

The profiled round 1 width-2 means were 517.61 µs without inserts and
575.96 µs with 16 bells. Those instrumented means are diagnostic only: the
sampling overhead and changing host load make them unsuitable for acceptance.
They nevertheless localize most additional work to control/lifecycle/strip
processing, rather than the bell recurrence alone. At width 0, the engine
sample share rises from 32.89% to 38.65% with one bell/channel; the EQ path
accounts for 2.75%. With four bells/channel the EQ-path share is 9.74%.
Raw profiles and timing/uptime logs are retained under `$TMPDIR/m18/round2/`;
`tests/fixtures/m18/round2/profile.json` inventories the profiles and samples.

Follow-up profiles caught an optimization-induced compiler regression. Four
control-path specializations caused previously inlined master processing to
be outlined: on an empty song, Tape, Glue and Limiter became separate calls
accounting for 9.02%, 4.63% and 5.16% of self samples. Restoring their inline
boundaries changed the empty-family paired median against M17 from 1.08892
(stage O, five pairs) to 1.00366 (stage P, three pairs). These are separate
paired isolation runs, not a simultaneous O/P comparison.

The dense-lane profile likewise exposed a newly outlined lane-evaluation
closure (20.24% self samples, plus 2.62% in its caller) and synced-LFO call
(2.28%). M17 kept these inside their callers. Removing the unused callback
abstraction and retaining inlining brought the five-pair dense production
fixture to 0.99814 / 1.00203 against M17, at width 0 / 2 ms. The corresponding
ratios against round 1 are 0.97341 / 0.96491. This fixture has 64 channels,
32 voices, and 64 pattern plus 64 song lanes; it is an isolation check, not a
replacement for the retained matrix.

### Changes and their effects

* Insert preparation tracks awake channels, moving parameters/fades and pending
  coefficient refreshes. Settled slots no longer tick or reconstruct settings
  every sample. The final settling tick, the original 16-frame coefficient
  boundary, reversals and coalesced topology requests remain explicit.
* Occupied-slot masks skip empty slots. A cached settled mode sends fully wet
  bells directly through the existing stereo `Bell` arithmetic. A single-bell
  strip stays inline; general chains preserve slot and stereo operation order.
  Other EQ shapes dispatch once before processing their sections. No block
  reordering or floating-point reassociation is used.
* Block entry selects insert-free/full processing and legacy/full width/LFO
  processing. Feature detection includes base settings and both lane scopes;
  live edits latch the full path until replacement. Thus old songs avoid
  per-strip insert checks and new-shape/top-filter dispatch. A neutral width
  sentinel avoids redundant filter work once initialized.
* Legacy LFO jump history is recorded at host and row boundaries, where a new
  shape can first observe it. Full sample tracking remains the hidden-render
  reference. Clearing uses an inactive tag; corrected shapes retain their
  original sample-by-sample correction arithmetic.
* Lane continuation and decoder duplicate-target scratch arrays use packed
  bits instead of 6,208 booleans. Queued insert-target validation runs over
  present lanes only after a live type edit can make a queued target obsolete.
  The key table still covers all 6,208 keys; its capacity is not scanned in
  the ordinary sample loop.
* Explicit inline boundaries retain the old compiler behavior for master DSP,
  lane value evaluation and synced LFOs despite the additional callers. The
  measured isolation effects are above; source-level removal of branches alone
  was insufficient until these compiler effects were corrected.

Intermediate matched steady measurements (stage N) cut one-bell cost from
3.631 / 3.473 to 2.115 / 1.933 µs per bell at width 0 / 2 ms, and four-bell
chains from 2.374 / 2.351 to 1.014 / 0.994 µs per bell. Those measurements
precede the final single-bell inline and compiler fixes; final numbers follow
below. Individual changes were developed cumulatively, so these gains must
not be summed as independent per-change savings.

A compact voice-hit experiment removed already-expanded chord intervals from
hot voice storage. It did not improve the matched dense case and was reverted.
The frozen chord payload and its queued/chased semantics remain unchanged.
Incomplete exploratory campaigns are retained separately and excluded from
final acceptance tables.

### Final measurement method

The retained runners require the historical diagnostic exports, including
scaled-hit injection and occupancy assertions. They use the frozen M17 and
round 1 `bench-internals` artifacts whose hashes were recorded in round 1,
plus a diagnostic build of the final source. Focused timing and compatibility
use the pinned production `m17-915024cc.wasm` and `m18-186af57b.wasm` directly.
Production and diagnostic measurements are identified separately; diagnostic
results are not represented as timings of the byte-identical production files.

The final matrix uses five alternating M17 / round 1 / round 2 observations
per retained workload. Expanded workloads interleave 20 measured groups per
instance to reduce frequency/load drift; yields are outside the timers.
Each instance still receives the original 100 warmup and 1,000 timed groups,
including the inherited 128 separate one-frame calls where required. Other
retained suites alternate adjacent build runs. New workloads and preparation
use three alternating round 1 / round 2 pairs. Uptime is logged before and
after every run. Correctness tests and builds are serialized outside timing.
No observations or scheduler spikes are trimmed.

Means in the tables are medians of per-run means; ratios are medians of
paired ratios, then medians across workloads. Peaks are the maximum retained
peak across all pairs. Prefix totals are the maximum retained preparation
time. The new-workload runner also hashes every measured output block outside
the timer and requires matching round 1 / round 2 PCM. The focused steady
production runner uses five pairs, 1,000 warmup and 1,000 timed blocks, with
20-block interleaving; incremental bell costs subtract each pair's matched
zero-insert case and divide by the number of bells.

### Completion and build identity — 29 November 2026

The source was already the final Round 2 source, but the default production output at `target/wasm32-unknown-unknown/release/dubtracker_engine.wasm` was still Round 1 (`186af57bef946c455be0084cd15c8a2d323a662bd566bc5abd26a85bb44be7a0`). Rebuilding the current source reproduced both saved final Round 2 wasm files byte for byte. Because the production output was stale, this completion **reran the entire final campaign from the start**, as requested; it did not resume or pool the interrupted run. No DSP or acceptance settings changed.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Round 2 production | 631673 | `0acc1830f44f8b4e6c5730dcb270211886f05bccb3bfc67ad03b24ba644b9379` |
| Round 2 diagnostic | 637397 | `cb88b4ba12b724a3d8e401bff7ea75d18a5b620ecd7f467196a9a166270a05d4` |

The saved progress file names diagnostic hash `cb88b4ba12b724a3d8e401bff7ea75d18a5b620ecd7f467196a9a166270a05d4`. It contains **807 observations**, ending at `busy/A32/membrane/2/0/percussive`, zero-based pair 3 (round 4), 22:58:03 on 28 November. This is later than the entry described in the handoff; the file itself was used as evidence. Its SHA-256 is `7526f48cdcd73efea7a430070eb816763019d136748fa249e566e24a2884320b`.

The original files remain untouched in `$TMPDIR/m18/round2/final-r2/`, with a byte-identical copy under `target/m18-round2-completion/original/`. All 807 observations and their peaks, plus the completed empty and padding files, are preserved. The interrupted busy-run peak audit is:

| Build | Recorded observations | Largest recorded peak µs | Workload |
| --- | ---: | ---: | --- |
| M17 | 269 | 22421.029 | busy/A32/mixed/2/0/steals |
| Round 1 | 269 | 102836.190 | busy/B32/mixed/0/1/percussive |
| Round 2 | 269 | 126349.685 | busy/A32/sub/2/1/steals |

The fresh raw campaign is under `target/m18-round2-completion/final/`; generated runners, every per-run mean/peak, cold measurements, available callback distributions, PCM hashes, frozen inputs and before/after uptime strings are retained there. `tests/fixtures/m18/round2/` contains complete compact tables, failed-gate records, build/source provenance and artifact hashes. The frozen historical references are unchanged. The earlier focused production measurements under `$TMPDIR/m18/round2/final-steady.json` also remain untouched, with copies in `target/m18-round2-completion/previous-final-steady.json` and `.log`; the fresh five-pair focused run alone supplies the final focused table.

The host rebooted between the interrupted and fresh sessions. The original run reported over 11 days of uptime; this session began with:

```text
00:38:27 up  1:37,  1 user,  load average: 5.96, 4.77, 5.73
```

Correctness tests, clippy and compilation finished before the fresh timing campaign. The machine remained shared with the user’s other applications. Absolute gates below are measured results, not quiet-machine acceptance; a numeric miss is not excused as contention. The paired relative comparisons remain the available regression check.

### Final outcome

**CPU acceptance remains unmet.** All **4,018 fresh observations** completed: 2,940 retained, 744 new-feature, 264 service/preparation and 70 focused production observations. No structural/occupancy/memory assertion failed. All 124 new workloads have matching measured PCM across R1/R2 and all three pairs.

Across the **189 ordinary retained workloads**, median R2/M17 is **1.00607** and R2/R1 is **0.97671**. R1/M17, measured again in these same pairs, is 1.02839. **69/189** R2/M17 medians exceed 1.01; the workload ratios span 0.90706–1.09426. The overall median being within 1.01 does not pass the individual workload gate.

New ordinary audio has **13/111 median-mean misses at 48 kHz** and **4/12 peak misses at 96 kHz**. Service has **4/24**, prefix **6/12**, and preroll **8/8** peak/total gate misses. The tables additionally identify every individual-run mean or padding miss, including cases whose median is within its threshold. No miss receives a new exception.

The fresh observations span one-minute loads **3.25–35.52**. Full uptime is logged before and after runs, including the campaign endpoints:

```text
2026-11-29 00:59:16 +0900
 00:59:16 up  1:58,  1 user,  load average: 22.96, 13.41, 9.75
 02:29:19 up  3:28,  1 user,  load average: 5.42, 5.70, 6.54
2026-11-29 02:29:19 +0900
```

Absolute acceptance and the previously listed unrun timing variants remain pending a quiet-machine follow-up. The completed campaign supplies measured evidence; it does not close those omissions.

### Final retained audio

Each workload has five alternating three-build trials. Ratios below are medians of paired ratios; family totals are medians across workloads. R1 is measured again in this campaign. Numeric misses are not waived by the host load.

| Retained family | Workloads | R1 / M17 | R2 / M17 | R2 / R1 | R2 above 1.01 / M17 |
| --- | ---: | ---: | ---: | ---: | ---: |
| m16/busy | 80 | 1.03579 | 1.00592 | 0.97144 | 26 |
| m16/empty | 9 | 0.98955 | 1.00021 | 1.01659 | 3 |
| m16/lanes | 36 | 1.03591 | 1.01294 | 0.97670 | 23 |
| m16/padding | 6 | 0.98496 | 0.97125 | 0.98421 | 0 |
| m16/rows | 4 | 1.02649 | 0.99634 | 0.97104 | 0 |
| m16/tails | 2 | 1.09771 | 1.02491 | 0.93511 | 2 |
| m13-wasm | 10 | 1.01387 | 0.99965 | 0.98521 | 1 |
| m15-sub-wasm | 4 | 1.01292 | 1.00267 | 0.99657 | 1 |
| m14-wasm | 33 | 1.01795 | 1.00027 | 0.98431 | 10 |
| m17 | 5 | 1.01796 | 1.02466 | 0.98387 | 3 |
| **Ordinary total** | **189** | **1.02839** | **1.00607** | **0.97671** | **69** |

Complete retained results (µs per 128-frame group):

| Workload | M17 mean | R1 mean | R2 mean | R2/M17 | R2/R1 | R2 max peak | Mean misses | 1-min load |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| m16/busy/A32/kick/0/0/percussive | 857.79 | 871.17 | 874.72 | 1.01270 | 1.00172 | 24550.21 | 1/5 | 7.36–33.76 |
| m16/busy/A32/kick/0/0/steals | 988.80 | 1020.60 | 976.63 | 1.00577 | 0.97897 | 9655.98 | 3/5 | 7.36–33.76 |
| m16/busy/A32/kick/0/1/percussive | 857.18 | 884.90 | 856.62 | 1.00348 | 0.97828 | 27892.10 | 2/5 | 7.09–33.76 |
| m16/busy/A32/kick/0/1/steals | 986.38 | 1024.10 | 1002.13 | 1.00287 | 0.97855 | 31152.76 | 4/5 | 7.09–34.52 |
| m16/busy/A32/kick/2/0/percussive | 764.44 | 806.16 | 773.77 | 0.99453 | 0.96006 | 15830.62 | 0/5 | 6.76–35.52 |
| m16/busy/A32/kick/2/0/steals | 905.52 | 950.40 | 929.26 | 1.01046 | 0.97671 | 5325.60 | 2/5 | 6.76–35.52 |
| m16/busy/A32/kick/2/1/percussive | 947.74 | 977.66 | 953.43 | 1.01207 | 0.96906 | 31061.19 | 3/5 | 6.46–35.52 |
| m16/busy/A32/kick/2/1/steals | 1002.26 | 1038.20 | 1009.75 | 1.00748 | 0.97260 | 8963.60 | 4/5 | 6.26–33.96 |
| m16/busy/A32/sub/0/0/steady | 586.94 | 618.41 | 586.73 | 0.99939 | 0.95595 | 11257.88 | 0/5 | 6.26–33.56 |
| m16/busy/A32/sub/0/0/steals | 815.62 | 817.21 | 826.44 | 1.01326 | 0.97880 | 6179.20 | 1/5 | 6.26–33.56 |
| m16/busy/A32/sub/0/1/steady | 716.05 | 736.49 | 714.49 | 0.99888 | 0.97808 | 25071.25 | 1/5 | 6.26–31.11 |
| m16/busy/A32/sub/0/1/steals | 993.40 | 1005.20 | 977.46 | 0.98891 | 0.97241 | 7988.02 | 3/5 | 6.35–31.11 |
| m16/busy/A32/sub/2/0/steady | 669.15 | 709.79 | 680.48 | 1.01604 | 0.96666 | 9222.43 | 0/5 | 6.35–28.86 |
| m16/busy/A32/sub/2/0/steals | 839.05 | 876.74 | 852.84 | 1.01103 | 0.97274 | 7992.03 | 2/5 | 6.16–28.86 |
| m16/busy/A32/sub/2/1/steady | 820.43 | 859.24 | 820.14 | 0.99965 | 0.95310 | 8804.47 | 1/5 | 6.16–26.79 |
| m16/busy/A32/sub/2/1/steals | 973.76 | 991.69 | 961.44 | 1.01205 | 0.96950 | 10530.00 | 4/5 | 5.83–24.89 |
| m16/busy/A32/stab/0/0/steady | 518.60 | 542.70 | 529.19 | 1.02043 | 0.97510 | 6775.71 | 0/5 | 5.83–24.89 |
| m16/busy/A32/stab/0/0/steals | 676.69 | 693.89 | 689.58 | 1.00464 | 0.97712 | 12724.97 | 1/5 | 5.83–25.34 |
| m16/busy/A32/stab/0/1/steady | 692.67 | 713.41 | 698.24 | 0.99594 | 0.97406 | 1912.90 | 0/5 | 5.68–25.34 |
| m16/busy/A32/stab/0/1/steals | 856.14 | 882.81 | 850.24 | 0.99825 | 0.96558 | 8521.18 | 1/5 | 5.68–25.87 |
| m16/busy/A32/stab/2/0/steady | 514.00 | 551.99 | 535.15 | 1.01850 | 0.95874 | 960.34 | 0/5 | 5.47–25.87 |
| m16/busy/A32/stab/2/0/steals | 717.47 | 744.84 | 723.63 | 1.00624 | 0.96107 | 2968.78 | 0/5 | 5.47–25.87 |
| m16/busy/A32/stab/2/1/steady | 652.74 | 688.95 | 663.02 | 1.01440 | 0.96481 | 1506.07 | 0/5 | 5.27–24.28 |
| m16/busy/A32/stab/2/1/steals | 823.73 | 870.64 | 837.82 | 1.01549 | 0.96491 | 1568.42 | 1/5 | 5.27–24.28 |
| m16/busy/A32/membrane/0/0/percussive | 435.84 | 453.19 | 443.90 | 1.00554 | 0.97950 | 942.87 | 0/5 | 5.27–22.58 |
| m16/busy/A32/membrane/0/0/steals | 578.34 | 592.52 | 583.66 | 1.00921 | 0.97621 | 1258.37 | 0/5 | 5.27–22.58 |
| m16/busy/A32/membrane/0/1/percussive | 606.94 | 614.82 | 597.36 | 1.00607 | 0.97159 | 3779.74 | 0/5 | 5.41–22.58 |
| m16/busy/A32/membrane/0/1/steals | 689.20 | 710.39 | 687.33 | 1.00659 | 0.96951 | 7163.79 | 0/5 | 5.38–21.01 |
| m16/busy/A32/membrane/2/0/percussive | 468.97 | 499.84 | 479.64 | 1.02277 | 0.96014 | 7264.05 | 0/5 | 5.38–21.01 |
| m16/busy/A32/membrane/2/0/steals | 601.17 | 639.02 | 612.39 | 1.01601 | 0.96159 | 1317.09 | 0/5 | 5.38–19.57 |
| m16/busy/A32/membrane/2/1/percussive | 614.38 | 644.12 | 611.08 | 1.00804 | 0.95489 | 1181.27 | 0/5 | 5.27–19.57 |
| m16/busy/A32/membrane/2/1/steals | 764.31 | 810.53 | 772.23 | 1.01481 | 0.97130 | 3307.01 | 0/5 | 5.27–19.57 |
| m16/busy/A32/mixed/0/0/percussive | 572.51 | 580.86 | 570.34 | 1.00942 | 0.98189 | 4308.40 | 0/5 | 5.27–18.24 |
| m16/busy/A32/mixed/0/0/steals | 724.17 | 732.07 | 727.05 | 1.00739 | 0.98815 | 1255.26 | 0/5 | 5.00–18.24 |
| m16/busy/A32/mixed/0/1/percussive | 683.74 | 704.27 | 689.91 | 1.00172 | 0.97308 | 2178.60 | 0/5 | 5.00–17.10 |
| m16/busy/A32/mixed/0/1/steals | 809.81 | 831.56 | 814.28 | 1.00553 | 0.97923 | 2772.38 | 0/5 | 5.00–17.10 |
| m16/busy/A32/mixed/2/0/percussive | 592.19 | 631.30 | 601.82 | 1.00330 | 0.96770 | 1140.77 | 0/5 | 6.28–18.48 |
| m16/busy/A32/mixed/2/0/steals | 752.10 | 788.66 | 762.19 | 1.01548 | 0.96644 | 1642.72 | 0/5 | 6.28–18.48 |
| m16/busy/A32/mixed/2/1/percussive | 762.85 | 798.85 | 767.36 | 1.02083 | 0.96419 | 8253.62 | 0/5 | 7.22–18.48 |
| m16/busy/A32/mixed/2/1/steals | 875.03 | 914.40 | 899.92 | 1.00759 | 0.96278 | 3252.98 | 0/5 | 7.22–17.16 |
| m16/busy/B32/kick/0/0/percussive | 757.01 | 777.93 | 762.70 | 1.00192 | 0.98351 | 3959.61 | 0/5 | 7.29–17.16 |
| m16/busy/B32/kick/0/0/steals | 895.27 | 921.10 | 905.91 | 1.00035 | 0.97822 | 16414.32 | 2/5 | 7.29–16.11 |
| m16/busy/B32/kick/0/1/percussive | 824.77 | 841.14 | 833.16 | 0.99411 | 0.98013 | 7407.58 | 1/5 | 7.22–16.90 |
| m16/busy/B32/kick/0/1/steals | 1033.20 | 1075.40 | 1046.69 | 0.99527 | 0.97330 | 13866.29 | 4/5 | 7.22–16.90 |
| m16/busy/B32/kick/2/0/percussive | 760.47 | 775.01 | 763.40 | 1.00385 | 0.96060 | 14900.84 | 0/5 | 7.22–17.07 |
| m16/busy/B32/kick/2/0/steals | 969.90 | 1012.89 | 947.91 | 1.01284 | 0.97728 | 49739.28 | 2/5 | 7.61–25.63 |
| m16/busy/B32/kick/2/1/percussive | 911.12 | 937.31 | 906.15 | 1.00893 | 0.97047 | 20227.47 | 2/5 | 7.88–27.42 |
| m16/busy/B32/kick/2/1/steals | 1136.24 | 1114.66 | 1095.12 | 1.00299 | 0.98247 | 35793.59 | 5/5 | 7.88–28.83 |
| m16/busy/B32/sub/0/0/steady | 609.23 | 618.22 | 607.16 | 1.00535 | 0.97099 | 994.32 | 0/5 | 8.93–28.83 |
| m16/busy/B32/sub/0/0/steals | 837.71 | 862.44 | 858.79 | 1.00685 | 0.97998 | 13181.88 | 1/5 | 9.09–28.83 |
| m16/busy/B32/sub/0/1/steady | 760.94 | 786.73 | 756.89 | 0.99468 | 0.97279 | 8926.04 | 0/5 | 9.09–27.00 |
| m16/busy/B32/sub/0/1/steals | 953.28 | 976.42 | 947.25 | 0.99488 | 0.97374 | 28243.02 | 2/5 | 9.07–27.00 |
| m16/busy/B32/sub/2/0/steady | 627.56 | 651.10 | 629.27 | 1.00969 | 0.96170 | 19852.13 | 1/5 | 9.07–25.78 |
| m16/busy/B32/sub/2/0/steals | 803.92 | 845.36 | 815.87 | 1.01264 | 0.97406 | 29788.63 | 1/5 | 8.66–25.78 |
| m16/busy/B32/sub/2/1/steady | 735.64 | 763.13 | 739.28 | 1.00416 | 0.96632 | 7617.54 | 1/5 | 8.66–25.63 |
| m16/busy/B32/sub/2/1/steals | 926.72 | 970.68 | 940.53 | 1.00726 | 0.97258 | 31337.48 | 2/5 | 8.37–25.86 |
| m16/busy/B32/stab/0/0/steady | 539.91 | 552.43 | 540.08 | 1.00033 | 0.98766 | 19925.45 | 0/5 | 8.37–26.43 |
| m16/busy/B32/stab/0/0/steals | 713.21 | 741.85 | 719.12 | 1.00435 | 0.97167 | 24277.62 | 1/5 | 7.94–26.43 |
| m16/busy/B32/stab/0/1/steady | 679.86 | 700.89 | 678.48 | 0.99778 | 0.96701 | 15680.44 | 1/5 | 7.94–25.99 |
| m16/busy/B32/stab/0/1/steals | 821.16 | 824.72 | 803.78 | 1.00273 | 0.97059 | 31871.76 | 1/5 | 7.54–26.71 |
| m16/busy/B32/stab/2/0/steady | 567.04 | 598.58 | 571.32 | 1.00754 | 0.95694 | 7969.03 | 0/5 | 7.54–27.30 |
| m16/busy/B32/stab/2/0/steals | 728.43 | 760.32 | 740.67 | 1.01258 | 0.96926 | 9979.46 | 0/5 | 7.54–27.30 |
| m16/busy/B32/stab/2/1/steady | 712.63 | 745.22 | 719.39 | 1.01286 | 0.96656 | 6436.39 | 0/5 | 7.42–25.51 |
| m16/busy/B32/stab/2/1/steals | 839.38 | 876.53 | 832.46 | 1.00388 | 0.96455 | 7885.06 | 1/5 | 7.42–26.35 |
| m16/busy/B32/membrane/0/0/percussive | 453.62 | 472.94 | 458.44 | 1.00076 | 0.96936 | 52276.64 | 1/5 | 7.30–26.35 |
| m16/busy/B32/membrane/0/0/steals | 614.12 | 636.02 | 605.31 | 1.00123 | 0.97743 | 20743.38 | 0/5 | 7.30–26.35 |
| m16/busy/B32/membrane/0/1/percussive | 591.88 | 598.06 | 598.78 | 1.00262 | 0.97472 | 104166.59 | 1/5 | 7.30–27.98 |
| m16/busy/B32/membrane/0/1/steals | 688.45 | 708.08 | 683.02 | 0.99553 | 0.96460 | 13559.54 | 2/5 | 7.04–27.98 |
| m16/busy/B32/membrane/2/0/percussive | 476.96 | 502.64 | 479.18 | 1.00466 | 0.95513 | 40328.31 | 1/5 | 7.04–28.62 |
| m16/busy/B32/membrane/2/0/steals | 617.91 | 655.69 | 634.24 | 1.02217 | 0.96328 | 22716.92 | 1/5 | 7.04–28.97 |
| m16/busy/B32/membrane/2/1/percussive | 702.61 | 731.64 | 697.88 | 1.00571 | 0.95394 | 23477.99 | 2/5 | 7.84–29.45 |
| m16/busy/B32/membrane/2/1/steals | 837.36 | 853.79 | 820.17 | 0.99750 | 0.96063 | 58164.60 | 2/5 | 7.84–32.37 |
| m16/busy/B32/mixed/0/0/percussive | 709.55 | 728.43 | 718.90 | 1.01318 | 0.98692 | 58208.05 | 2/5 | 7.53–32.37 |
| m16/busy/B32/mixed/0/0/steals | 898.53 | 941.85 | 907.68 | 1.00198 | 0.97595 | 24400.30 | 2/5 | 7.53–35.23 |
| m16/busy/B32/mixed/0/1/percussive | 696.68 | 718.85 | 691.38 | 1.00041 | 0.97405 | 31835.27 | 2/5 | 7.25–35.23 |
| m16/busy/B32/mixed/0/1/steals | 938.65 | 978.65 | 951.42 | 1.01313 | 0.96443 | 29883.30 | 3/5 | 7.25–33.53 |
| m16/busy/B32/mixed/2/0/percussive | 646.69 | 681.75 | 645.56 | 1.02359 | 0.98569 | 11462.21 | 1/5 | 7.15–33.10 |
| m16/busy/B32/mixed/2/0/steals | 803.18 | 848.86 | 811.69 | 1.01857 | 0.97574 | 15198.15 | 1/5 | 7.15–33.10 |
| m16/busy/B32/mixed/2/1/percussive | 759.89 | 788.55 | 772.09 | 1.00325 | 0.96533 | 8066.55 | 1/5 | 7.14–33.41 |
| m16/busy/B32/mixed/2/1/steals | 1166.83 | 1239.55 | 1188.23 | 1.01489 | 0.96645 | 33075.54 | 3/5 | 7.14–33.41 |
| m16/empty/stopped/1 | 62.31 | 63.87 | 59.64 | 0.99721 | 1.03477 | 24886.63 | 0/5 | 18.89–23.04 |
| m16/empty/stopped/16 | 59.33 | 60.28 | 65.63 | 0.96945 | 0.96824 | 21369.57 | 0/5 | 18.89–23.04 |
| m16/empty/stopped/64 | 59.57 | 65.09 | 68.31 | 1.08644 | 0.98221 | 7093.25 | 0/5 | 18.89–23.04 |
| m16/empty/steady/1 | 54.10 | 60.71 | 57.25 | 1.04471 | 1.03195 | 9923.02 | 0/5 | 19.38–23.04 |
| m16/empty/steady/16 | 69.41 | 57.76 | 64.35 | 0.96957 | 1.00920 | 12261.31 | 0/5 | 19.38–23.04 |
| m16/empty/steady/64 | 59.75 | 53.15 | 56.08 | 0.99641 | 1.04106 | 4787.14 | 0/5 | 18.89–23.04 |
| m16/empty/tails/1 | 58.68 | 59.59 | 61.23 | 1.00021 | 1.03117 | 112.21 | 0/5 | 18.79–23.04 |
| m16/empty/tails/16 | 61.36 | 66.48 | 61.44 | 1.00134 | 1.01659 | 146.78 | 0/5 | 18.79–23.04 |
| m16/empty/tails/64 | 65.94 | 65.72 | 67.91 | 1.01122 | 1.01296 | 408.66 | 0/5 | 18.89–22.64 |
| m16/lanes/A16/0/0/0/distinct | 368.27 | 373.65 | 372.57 | 1.01167 | 0.99514 | 583.12 | 0/5 | 4.12–7.14 |
| m16/lanes/A16/0/8/8/distinct | 399.17 | 404.56 | 402.58 | 1.00985 | 0.99306 | 624.25 | 0/5 | 4.12–6.64 |
| m16/lanes/A16/0/64/0/distinct | 557.17 | 578.12 | 562.50 | 1.00785 | 0.97179 | 5826.77 | 0/5 | 4.12–6.64 |
| m16/lanes/A16/0/0/64/distinct | 701.48 | 722.32 | 708.29 | 1.00971 | 0.97488 | 1176.95 | 0/5 | 4.03–6.64 |
| m16/lanes/A16/0/64/64/distinct | 814.38 | 836.48 | 814.94 | 0.99965 | 0.97148 | 1369.12 | 1/5 | 4.03–6.43 |
| m16/lanes/A16/0/64/64/identical | 665.69 | 704.07 | 682.75 | 1.01650 | 0.96972 | 1104.73 | 0/5 | 3.94–6.43 |
| m16/lanes/A16/0/64/64/constant | 370.68 | 377.37 | 376.20 | 1.01160 | 0.99797 | 672.45 | 0/5 | 3.94–6.24 |
| m16/lanes/A16/0/64/64/step | 631.14 | 657.80 | 642.28 | 1.01840 | 0.97448 | 1048.53 | 0/5 | 3.87–6.24 |
| m16/lanes/A16/0/64/64/masked | 552.79 | 570.94 | 556.47 | 1.00664 | 0.97169 | 666.52 | 0/5 | 3.87–6.24 |
| m16/lanes/A16/2/0/0/distinct | 378.67 | 392.25 | 388.44 | 1.02253 | 0.98852 | 6844.60 | 0/5 | 3.87–5.98 |
| m16/lanes/A16/2/8/8/distinct | 412.50 | 425.39 | 420.80 | 1.02066 | 0.98968 | 666.64 | 0/5 | 3.87–5.98 |
| m16/lanes/A16/2/64/0/distinct | 568.57 | 596.32 | 579.90 | 1.01806 | 0.97068 | 890.53 | 0/5 | 3.88–5.98 |
| m16/lanes/A16/2/0/64/distinct | 711.18 | 745.23 | 724.38 | 1.01957 | 0.97356 | 1205.94 | 0/5 | 3.88–5.74 |
| m16/lanes/A16/2/64/64/distinct | 835.03 | 866.83 | 842.38 | 1.01073 | 0.97356 | 1456.03 | 1/5 | 3.88–6.31 |
| m16/lanes/A16/2/64/64/identical | 671.26 | 711.45 | 687.55 | 1.02530 | 0.96472 | 1169.52 | 0/5 | 3.89–6.31 |
| m16/lanes/A16/2/64/64/constant | 379.89 | 392.90 | 386.67 | 1.02239 | 0.98756 | 793.21 | 0/5 | 3.74–6.31 |
| m16/lanes/A16/2/64/64/step | 643.15 | 681.18 | 661.61 | 1.02870 | 0.97127 | 1096.79 | 0/5 | 3.74–6.31 |
| m16/lanes/A16/2/64/64/masked | 568.34 | 599.24 | 579.33 | 1.01984 | 0.97116 | 1015.11 | 0/5 | 3.68–6.28 |
| m16/lanes/A32/0/0/0/distinct | 655.98 | 664.56 | 659.41 | 1.00088 | 0.98950 | 998.04 | 0/5 | 3.68–6.28 |
| m16/lanes/A32/0/8/8/distinct | 694.94 | 704.55 | 696.02 | 1.00468 | 0.98991 | 1279.64 | 0/5 | 3.68–6.02 |
| m16/lanes/A32/0/64/0/distinct | 839.34 | 858.15 | 840.15 | 1.00201 | 0.97724 | 1408.27 | 1/5 | 3.70–6.02 |
| m16/lanes/A32/0/0/64/distinct | 927.70 | 948.85 | 930.71 | 1.00657 | 0.98320 | 7291.72 | 2/5 | 3.70–5.78 |
| m16/lanes/A32/0/64/64/distinct | 1042.12 | 1057.94 | 1039.42 | 0.99758 | 0.97966 | 1642.27 | 5/5 | 3.73–5.64 |
| m16/lanes/A32/0/64/64/identical | 876.86 | 907.17 | 886.02 | 1.01072 | 0.97631 | 1343.99 | 0/5 | 3.59–5.64 |
| m16/lanes/A32/0/64/64/constant | 657.64 | 668.87 | 660.13 | 1.00379 | 0.98804 | 1016.32 | 0/5 | 3.59–5.58 |
| m16/lanes/A32/0/64/64/step | 856.45 | 883.95 | 865.73 | 1.01260 | 0.97827 | 1529.46 | 0/5 | 3.46–5.58 |
| m16/lanes/A32/0/64/64/masked | 844.18 | 869.29 | 872.48 | 1.00651 | 0.97709 | 4214.03 | 1/5 | 3.46–5.67 |
| m16/lanes/A32/2/0/0/distinct | 693.45 | 717.86 | 701.36 | 1.01619 | 0.97864 | 1149.26 | 0/5 | 3.59–5.67 |
| m16/lanes/A32/2/8/8/distinct | 722.24 | 741.98 | 733.73 | 1.01591 | 0.97988 | 1475.28 | 1/5 | 3.59–5.67 |
| m16/lanes/A32/2/64/0/distinct | 848.75 | 883.78 | 857.72 | 1.01375 | 0.97387 | 1340.99 | 1/5 | 3.55–5.46 |
| m16/lanes/A32/2/0/64/distinct | 949.26 | 989.45 | 967.01 | 1.01934 | 0.97732 | 1624.27 | 5/5 | 3.55–5.73 |
| m16/lanes/A32/2/64/64/distinct | 1082.17 | 1126.21 | 1099.18 | 1.00878 | 0.97368 | 1742.97 | 5/5 | 3.55–5.73 |
| m16/lanes/A32/2/64/64/identical | 907.34 | 951.65 | 929.43 | 1.01839 | 0.96990 | 1478.21 | 2/5 | 3.90–5.63 |
| m16/lanes/A32/2/64/64/constant | 682.50 | 712.56 | 694.34 | 1.01735 | 0.98360 | 1035.08 | 0/5 | 4.23–5.94 |
| m16/lanes/A32/2/64/64/step | 877.98 | 927.88 | 898.01 | 1.02281 | 0.97072 | 1426.44 | 1/5 | 4.21–5.94 |
| m16/lanes/A32/2/64/64/masked | 873.19 | 901.90 | 880.40 | 1.01328 | 0.97533 | 1377.15 | 1/5 | 4.12–5.94 |
| m16/overload/mixed (stress) | 1278.42 | 1332.30 | 1291.55 | 1.00897 | 0.96641 | 3038.98 | stress | 3.83–5.34 |
| m16/overload/stab (stress) | 1500.00 | 1567.61 | 1488.71 | 1.01183 | 0.97160 | 3219.01 | stress | 3.77–5.07 |
| m16/overload/sub (stress) | 1381.41 | 1431.70 | 1365.02 | 1.00369 | 0.96326 | 2130.93 | stress | 3.71–4.92 |
| m16/padding/false/16/A16 | 533.25 | 518.18 | 511.93 | 0.96292 | 0.98578 | 694.45 | 0/5 | 14.88–19.39 |
| m16/padding/false/64/A16 | 535.09 | 520.76 | 513.19 | 0.97570 | 0.99301 | 772.11 | 0/5 | 14.88–19.39 |
| m16/padding/false/64/B16 | 552.42 | 538.99 | 532.36 | 0.96710 | 0.98263 | 12890.15 | 0/5 | 14.88–19.39 |
| m16/padding/true/16/A16 | 789.19 | 777.32 | 767.34 | 0.97433 | 0.98609 | 1054.56 | 0/5 | 14.88–18.15 |
| m16/padding/true/64/A16 | 799.16 | 785.37 | 775.53 | 0.97124 | 0.98174 | 1866.72 | 0/5 | 14.80–18.15 |
| m16/padding/true/64/B16 | 924.73 | 917.97 | 887.71 | 0.97126 | 0.97738 | 32486.27 | 1/5 | 14.43–17.02 |
| m16/rows/1/0/false | 675.40 | 691.52 | 671.27 | 0.99582 | 0.97102 | 1185.68 | 0/5 | 4.53–5.73 |
| m16/rows/1/0/true (stress) | 692.04 | 711.51 | 690.01 | 0.99698 | 0.97065 | 1202.25 | stress | 4.40–5.73 |
| m16/rows/1/0.45/false | 672.27 | 690.40 | 669.88 | 0.99772 | 0.97108 | 1354.75 | 0/5 | 4.40–5.73 |
| m16/rows/1/0.45/true (stress) | 676.87 | 693.29 | 674.50 | 0.99649 | 0.97157 | 1093.30 | stress | 4.21–5.51 |
| m16/rows/16/0/false | 671.11 | 688.11 | 668.14 | 0.99686 | 0.97106 | 1068.16 | 0/5 | 4.21–5.51 |
| m16/rows/16/0/true (stress) | 580.31 | 597.20 | 578.69 | 0.99652 | 0.96584 | 1161.62 | stress | 4.21–5.39 |
| m16/rows/16/0.45/false | 667.05 | 684.24 | 663.94 | 0.99566 | 0.97032 | 1150.71 | 0/5 | 4.21–5.39 |
| m16/rows/16/0.45/true (stress) | 633.71 | 647.23 | 628.82 | 0.99507 | 0.97155 | 6791.30 | stress | 4.35–5.39 |
| m16/tails/0 | 663.69 | 736.36 | 679.89 | 1.02440 | 0.92645 | 5836.28 | 0/5 | 4.35–5.76 |
| m16/tails/1 | 752.35 | 819.32 | 774.43 | 1.02543 | 0.94378 | 1474.59 | 0/5 | 5.34–5.76 |
| m13-wasm/0 | 701.15 | 718.37 | 708.74 | 1.00359 | 0.98660 | 2697.85 | 0/5 | 3.62–5.65 |
| m13-wasm/1 | 742.24 | 755.62 | 748.32 | 1.00570 | 0.99131 | 2490.53 | 0/5 | 3.62–5.65 |
| m13-wasm/2 | 784.50 | 775.47 | 760.58 | 0.98918 | 0.98423 | 1156.00 | 0/5 | 3.57–5.57 |
| m13-wasm/3 | 707.37 | 719.62 | 733.30 | 0.99974 | 0.99594 | 1333.80 | 0/5 | 3.57–5.57 |
| m13-wasm/4 | 730.35 | 795.14 | 778.51 | 1.00974 | 0.98265 | 9673.88 | 0/5 | 3.52–5.76 |
| m13-wasm/5 | 751.26 | 743.54 | 739.24 | 0.99956 | 0.98519 | 1217.60 | 1/5 | 3.52–5.76 |
| m13-wasm/6 | 821.99 | 887.05 | 776.70 | 0.96027 | 0.89129 | 1178.54 | 0/5 | 3.48–6.02 |
| m13-wasm/7 | 826.58 | 778.37 | 793.72 | 0.98830 | 0.97539 | 1158.63 | 0/5 | 3.48–6.02 |
| m13-wasm/8 | 711.22 | 785.41 | 790.65 | 0.99598 | 0.98523 | 1219.61 | 0/5 | 3.36–6.02 |
| m13-wasm/9 | 725.61 | 747.90 | 745.41 | 1.01164 | 0.99566 | 2543.87 | 0/5 | 3.36–5.86 |
| m15-sub-wasm/0 | 799.58 | 747.09 | 742.84 | 0.99514 | 0.99505 | 2358.28 | 0/5 | 3.25–5.79 |
| m15-sub-wasm/1 | 725.66 | 798.98 | 757.05 | 1.01935 | 1.00425 | 2955.69 | 0/5 | 3.25–5.79 |
| m15-sub-wasm/2 | 744.32 | 771.31 | 750.34 | 0.99855 | 0.97837 | 1151.39 | 0/5 | 3.25–5.49 |
| m15-sub-wasm/3 | 800.58 | 756.45 | 768.49 | 1.00679 | 0.99809 | 1069.54 | 0/5 | 3.66–5.49 |
| m14-wasm/0 | 541.18 | 546.59 | 552.01 | 1.00816 | 0.98116 | 1369.58 | 0/5 | 3.66–5.21 |
| m14-wasm/1 | 551.86 | 576.56 | 578.42 | 1.01563 | 0.97936 | 1360.77 | 0/5 | 3.66–5.21 |
| m14-wasm/2 | 661.02 | 676.22 | 677.83 | 0.99987 | 1.00265 | 1379.75 | 0/5 | 3.52–5.21 |
| m14-wasm/3 | 666.06 | 673.22 | 670.86 | 1.01124 | 1.00049 | 5889.26 | 0/5 | 3.52–6.95 |
| m14-wasm/4 | 727.23 | 761.94 | 729.08 | 0.98384 | 0.98265 | 2203.04 | 1/5 | 3.52–6.95 |
| m14-wasm/5 | 655.72 | 669.65 | 660.07 | 1.01184 | 0.99598 | 1425.96 | 0/5 | 3.64–6.95 |
| m14-wasm/6 | 572.19 | 552.52 | 548.75 | 1.01616 | 1.00327 | 1018.97 | 0/5 | 3.64–6.56 |
| m14-wasm/7 | 570.98 | 584.58 | 626.30 | 1.09426 | 1.03061 | 3765.42 | 0/5 | 3.83–6.56 |
| m14-wasm/8 | 674.25 | 688.38 | 653.52 | 0.97605 | 0.97506 | 1167.69 | 0/5 | 3.83–6.43 |
| m14-wasm/9 | 761.31 | 719.35 | 758.61 | 1.00636 | 0.99059 | 1397.78 | 0/5 | 3.99–6.88 |
| m14-wasm/10 | 808.10 | 789.73 | 774.01 | 0.95781 | 0.97820 | 1205.20 | 0/5 | 3.83–6.88 |
| m14-wasm/11 | 753.47 | 737.90 | 737.68 | 0.97905 | 1.01832 | 1342.36 | 0/5 | 3.83–6.88 |
| m14-wasm/12 | 852.01 | 792.51 | 795.83 | 0.90706 | 0.98076 | 1289.93 | 0/5 | 3.76–6.81 |
| m14-wasm/13 | 752.09 | 762.50 | 762.39 | 0.99714 | 0.98604 | 3671.25 | 0/5 | 3.76–6.82 |
| m14-wasm/14 | 744.25 | 758.62 | 751.70 | 1.00263 | 0.98527 | 4101.80 | 0/5 | 3.62–6.82 |
| m14-wasm/15 | 735.59 | 751.23 | 741.72 | 1.00834 | 0.98921 | 5667.16 | 0/5 | 3.62–6.82 |
| m14-wasm/16 | 742.47 | 760.00 | 747.40 | 1.00027 | 0.99041 | 6092.73 | 0/5 | 3.49–6.60 |
| m14-wasm/17 | 745.10 | 746.76 | 759.93 | 1.02402 | 0.99217 | 1040.09 | 0/5 | 3.49–6.60 |
| m14-wasm/18 | 744.80 | 773.81 | 790.68 | 1.01375 | 1.00678 | 7078.46 | 0/5 | 3.49–6.55 |
| m14-wasm/19 | 777.11 | 811.70 | 758.95 | 0.97664 | 0.94009 | 3853.29 | 0/5 | 3.45–6.55 |
| m14-wasm/20 | 735.73 | 744.44 | 756.15 | 0.99390 | 0.98431 | 1191.64 | 0/5 | 3.45–6.50 |
| m14-wasm/21 | 632.03 | 647.07 | 633.21 | 0.99942 | 0.98180 | 1615.14 | 0/5 | 3.42–6.30 |
| m14-wasm/22 | 948.60 | 976.33 | 954.94 | 1.01196 | 0.99063 | 4104.75 | 4/5 | 3.42–6.82 |
| m14-wasm/23 | 754.54 | 793.40 | 750.27 | 1.00449 | 0.98346 | 3102.29 | 0/5 | 3.54–6.82 |
| m14-wasm/24 | 911.79 | 986.40 | 1048.06 | 1.07805 | 0.99329 | 5825.91 | 3/5 | 3.50–6.59 |
| m14-wasm/25 | 800.65 | 815.26 | 747.58 | 0.99924 | 0.96547 | 1285.56 | 0/5 | 3.50–6.59 |
| m14-wasm/26 | 1104.13 | 1040.72 | 1116.28 | 0.99608 | 0.98253 | 4842.76 | 5/5 | 3.50–6.74 |
| m14-wasm/27 | 553.87 | 566.91 | 554.28 | 1.00074 | 0.97103 | 1033.91 | 0/5 | 3.62–6.74 |
| m14-wasm/28 | 741.42 | 802.29 | 761.57 | 0.98686 | 0.96785 | 2972.99 | 0/5 | 3.62–6.74 |
| m14-wasm/29 | 145.32 | 162.89 | 149.84 | 1.04118 | 0.91727 | 4553.55 | 0/5 | 3.73–6.44 |
| m14-wasm/30 | 178.24 | 172.90 | 163.08 | 0.98159 | 0.93471 | 5204.01 | 0/5 | 3.73–6.44 |
| m14-wasm/31 | 722.38 | 750.31 | 695.92 | 0.95900 | 1.00168 | 1174.46 | 0/5 | 3.67–6.44 |
| m14-wasm/32 | 740.40 | 752.26 | 759.83 | 0.99932 | 0.97174 | 1231.12 | 0/5 | 3.67–6.17 |
| m17/eqQ-default | 968.76 | 981.91 | 1001.45 | 1.04940 | 1.02206 | 1943.43 | 5/5 | 5.90–6.88 |
| m17/eqQ-4 | 955.94 | 976.11 | 964.87 | 1.02466 | 0.98387 | 1363.40 | 5/5 | 5.90–6.57 |
| m17/eqQ-ramp | 990.78 | 1010.45 | 1002.01 | 1.02887 | 0.98226 | 3382.51 | 5/5 | 5.90–6.57 |
| m17/toneDecay-0 | 708.77 | 701.86 | 683.53 | 0.96297 | 0.97389 | 1002.03 | 0/5 | 5.91–6.88 |
| m17/toneDecay-0.08 | 731.21 | 759.28 | 726.68 | 0.99984 | 0.98732 | 1034.76 | 0/5 | 5.98–6.88 |

Seven declared overload workloads retain their means, ratios and peaks above; their numeric ratios are descriptive and are excluded from the 189-workload ordinary relative gate. A peak above a callback duration is still retained even where the frozen retained gate is on the mean.

### Padding

Matched N64 minus N16 cost, with the original min(25 µs, 5% of N16) budget. Median excess pairs each delta with its own budget; individual misses remain visible.

| Workload | Median extra µs | Median budget µs | Median excess µs | Individual misses | 1-min load |
| --- | --- | --- | --- | --- | --- |
| empty/stopped/64 | 2.678 | 3.281 | -0.603 | 2/5 | 18.89–23.04 |
| empty/steady/64 | -9.178 | 3.218 | -12.396 | 1/5 | 18.89–23.04 |
| empty/tails/64 | 4.579 | 3.072 | 0.724 | 4/5 | 18.79–22.64 |
| padding/false/A16 | 4.759 | 25.000 | -20.241 | 1/5 | 14.88–19.39 |
| padding/false/B16 | 20.432 | 25.000 | -4.568 | 2/5 | 14.88–19.39 |
| padding/true/A16 | 26.410 | 25.000 | 1.410 | 3/5 | 14.80–18.15 |
| padding/true/B16 | 117.340 | 25.000 | 92.340 | 5/5 | 14.43–18.15 |

### Insert chains, width and LFO

All 124 workloads have three alternating R1/R2 pairs. Measured PCM hashes match across both builds and every pair. Means are medians, peaks are maxima. The 48 kHz gate is mean <950 µs; the 96 kHz gate is peak <1,333.333 µs. Shape 0 is bell, 3 HP24, 4 LP24; `os0` disables drive oversampling. The four-per-64 rotating-history case is declared stress.

Incremental R2 cost uses the median of each round’s workload-minus-matched-baseline mean. Lane/transition increments include automation and host calls. These runs are adjacent by case rather than finely interleaved with the zero-insert reference; the separate production experiment below gives the focused incremental bell cost.

| Workload | R1 mean µs | R2 mean µs | R2/R1 | R2 increment µs | R2 max peak µs | Gate / run misses | 1-min load |
| --- | --- | --- | --- | --- | --- | --- | --- |
| eq/16/A16/0/0 | 412.19 | 429.32 | 0.98950 | — | 8541.13 | within; 0/3 | 6.10–6.58 |
| eq/16/A16/1/0 | 512.15 | 460.59 | 0.89879 | 44.63 | 10014.50 | within; 0/3 | 6.10–6.29 |
| eq/16/A16/1/3 | 499.91 | 453.50 | 0.90717 | 35.47 | 605.78 | within; 0/3 | 5.85–6.31 |
| eq/16/A16/1/4 | 501.85 | 462.21 | 0.93482 | 45.11 | 638.58 | within; 0/3 | 5.85–6.31 |
| eq/16/A16/4/0 | 595.54 | 484.39 | 0.80983 | 64.42 | 609.64 | within; 0/3 | 5.85–6.31 |
| eq/16/A16/4/3 | 656.19 | 577.60 | 0.87873 | 153.10 | 722.83 | within; 0/3 | 5.85–7.47 |
| eq/16/A16/4/4 | 643.77 | 569.94 | 0.88681 | 163.63 | 713.57 | within; 0/3 | 5.85–7.47 |
| lanes/16/A16/hz-q | 880.94 | 844.44 | 0.95856 | 444.41 | 15994.73 | median within; 1/3 | 6.05–7.47 |
| lanes/16/A16/mix-db | 752.99 | 732.48 | 0.97277 | 324.50 | 1642.73 | within; 0/3 | 6.05–7.47 |
| lanes/16/A16/on-shape | 537.29 | 490.27 | 0.91249 | 74.60 | 824.10 | within; 0/3 | 5.80–7.42 |
| width/16/A16/1 | 446.12 | 422.03 | 0.99260 | 6.20 | 10437.29 | within; 0/3 | 5.80–7.42 |
| width/16/A16/30 | 407.21 | 423.98 | 1.01319 | 5.92 | 592.81 | within; 0/3 | 5.80–7.42 |
| lfo/16/A16/0 | 383.86 | 389.42 | 1.00905 | — | 9451.59 | within; 0/3 | 5.80–7.42 |
| lfo/16/A16/3 | 390.99 | 390.81 | 0.99966 | -7.17 | 579.33 | within; 0/3 | 5.80–7.42 |
| lfo/16/A16/4 | 406.44 | 399.39 | 0.99028 | -7.78 | 558.24 | within; 0/3 | 5.58–7.06 |
| lfo/16/A16/5 | 414.29 | 407.67 | 0.98402 | 20.40 | 559.40 | within; 0/3 | 5.58–7.06 |
| transitions/16/A16 | 899.01 | 862.37 | 0.98846 | 462.34 | 12393.29 | within; 0/3 | 5.58–7.06 |
| eq/64/B16/0/0 | 431.13 | 426.32 | 0.99352 | — | 556.20 | within; 0/3 | 5.58–7.69 |
| eq/64/B16/1/0 | 490.90 | 444.58 | 0.90259 | 18.00 | 581.26 | within; 0/3 | 5.37–7.69 |
| eq/64/B16/1/3 | 509.15 | 474.69 | 0.93232 | 45.81 | 606.33 | within; 0/3 | 5.37–7.69 |
| eq/64/B16/1/4 | 504.26 | 475.09 | 0.93744 | 41.00 | 609.58 | within; 0/3 | 5.37–7.69 |
| eq/64/B16/4/0 | 580.03 | 470.89 | 0.83010 | 46.00 | 651.27 | within; 0/3 | 5.37–8.52 |
| eq/64/B16/4/3 | 630.63 | 559.07 | 0.88652 | 134.18 | 722.80 | within; 0/3 | 5.34–8.52 |
| eq/64/B16/4/4 | 624.37 | 560.72 | 0.90003 | 133.35 | 742.85 | within; 0/3 | 5.34–8.52 |
| lanes/64/B16/hz-q | 842.84 | 814.45 | 0.96661 | 389.56 | 1287.38 | within; 0/3 | 5.34–8.52 |
| lanes/64/B16/mix-db | 728.03 | 740.33 | 0.95979 | 314.01 | 1063.31 | within; 0/3 | 5.15–8.52 |
| lanes/64/B16/on-shape | 577.19 | 458.67 | 0.79466 | 32.36 | 803.74 | within; 0/3 | 5.15–8.08 |
| width/64/B16/1 | 435.50 | 447.73 | 1.03550 | 15.25 | 584.88 | within; 0/3 | 5.15–8.08 |
| width/64/B16/30 | 432.21 | 436.67 | 1.01390 | 25.95 | 597.57 | within; 0/3 | 5.15–8.08 |
| lfo/64/B16/0 | 408.32 | 418.15 | 1.02520 | — | 1289.77 | within; 0/3 | 5.15–8.08 |
| lfo/64/B16/3 | 406.76 | 409.88 | 1.00988 | -7.38 | 566.97 | within; 0/3 | 6.18–7.67 |
| lfo/64/B16/4 | 407.93 | 407.26 | 0.99966 | -13.17 | 552.94 | within; 0/3 | 6.18–7.67 |
| lfo/64/B16/5 | 412.40 | 415.09 | 0.99916 | -3.06 | 2739.18 | within; 0/3 | 6.18–7.67 |
| transitions/64/B16 | 869.77 | 823.36 | 0.99630 | 391.40 | 3845.25 | within; 0/3 | 5.85–7.67 |
| eq/64/A32/0/0 | 725.08 | 702.60 | 0.96797 | — | 1012.43 | within; 0/3 | 5.85–7.30 |
| eq/64/A32/1/0 | 828.11 | 765.32 | 0.89467 | 40.12 | 1030.34 | within; 0/3 | 5.85–7.30 |
| eq/64/A32/1/3 | 912.48 | 817.59 | 0.87854 | 121.14 | 1076.92 | within; 0/3 | 5.62–7.30 |
| eq/64/A32/1/4 | 908.34 | 838.21 | 0.92160 | 141.76 | 1142.40 | within; 0/3 | 5.62–7.27 |
| eq/64/A32/4/0 | 1079.51 | 871.64 | 0.80744 | 172.20 | 1158.10 | within; 0/3 | 5.62–8.21 |
| eq/64/A32/4/3 | 1159.73 | 1084.66 | 0.88922 | 384.58 | 1334.96 | MISS; 3/3 | 5.62–8.21 |
| eq/64/A32/4/4 | 1148.41 | 1006.08 | 0.88340 | 309.63 | 2071.27 | MISS; 3/3 | 6.42–8.21 |
| lanes/64/A32/hz-q | 1205.22 | 1145.93 | 0.96992 | 449.48 | 1853.80 | MISS; 3/3 | 6.25–7.79 |
| lanes/64/A32/mix-db | 1120.78 | 1077.60 | 0.96786 | 345.00 | 1519.67 | MISS; 3/3 | 6.25–7.79 |
| lanes/64/A32/on-shape | 920.94 | 763.68 | 0.86489 | 65.79 | 1232.41 | within; 0/3 | 5.99–7.41 |
| width/64/A32/1 | 767.37 | 771.87 | 1.01448 | 21.34 | 1043.13 | within; 0/3 | 5.99–7.41 |
| width/64/A32/30 | 749.45 | 778.50 | 1.03325 | 12.87 | 1055.07 | within; 0/3 | 5.75–7.41 |
| lfo/64/A32/0 | 678.41 | 687.72 | 0.99955 | — | 1419.85 | within; 0/3 | 5.75–7.14 |
| lfo/64/A32/3 | 679.02 | 682.49 | 1.00170 | -1.95 | 983.60 | within; 0/3 | 5.75–7.14 |
| lfo/64/A32/4 | 729.78 | 690.31 | 0.96322 | -23.58 | 990.08 | within; 0/3 | 5.53–7.14 |
| lfo/64/A32/5 | 691.30 | 688.15 | 0.98387 | -18.94 | 990.22 | within; 0/3 | 5.53–6.80 |
| transitions/64/A32 | 1628.16 | 1632.57 | 1.00271 | 929.97 | 2305.48 | MISS; 3/3 | 5.33–7.70 |
| eq/64/B32/0/0 | 749.32 | 770.91 | 1.01078 | — | 1025.23 | within; 0/3 | 5.33–7.70 |
| eq/64/B32/1/0 | 888.93 | 788.86 | 0.88742 | 18.60 | 1023.90 | within; 0/3 | 5.33–7.70 |
| eq/64/B32/1/3 | 866.58 | 834.47 | 0.93970 | 72.19 | 1147.26 | within; 0/3 | 5.33–7.70 |
| eq/64/B32/1/4 | 868.71 | 824.63 | 0.92579 | 70.77 | 1074.43 | within; 0/3 | 6.90–7.48 |
| eq/64/B32/4/0 | 1034.95 | 837.59 | 0.80931 | 59.90 | 1787.28 | median within; 1/3 | 6.59–7.48 |
| eq/64/B32/4/3 | 1163.28 | 1057.70 | 0.88633 | 286.79 | 1373.61 | MISS; 3/3 | 6.59–7.63 |
| eq/64/B32/4/4 | 1195.87 | 1046.87 | 0.87541 | 275.96 | 1302.07 | MISS; 3/3 | 6.30–7.63 |
| lanes/64/B32/hz-q | 1248.37 | 1198.21 | 0.96318 | 427.46 | 1646.87 | MISS; 3/3 | 6.30–7.63 |
| lanes/64/B32/mix-db | 1129.52 | 1043.02 | 0.94970 | 295.02 | 1494.24 | MISS; 3/3 | 6.12–7.46 |
| lanes/64/B32/on-shape | 894.47 | 821.24 | 0.91813 | 85.66 | 1455.11 | within; 0/3 | 6.12–7.46 |
| width/64/B32/1 | 735.20 | 742.27 | 1.01405 | 33.19 | 1043.96 | within; 0/3 | 6.12–7.46 |
| width/64/B32/30 | 773.61 | 774.09 | 1.01871 | 51.02 | 1071.43 | within; 0/3 | 5.87–7.46 |
| lfo/64/B32/0 | 723.80 | 698.49 | 0.94602 | — | 950.17 | within; 0/3 | 5.87–7.80 |
| lfo/64/B32/3 | 714.02 | 703.57 | 0.98116 | -11.07 | 972.29 | within; 0/3 | 5.72–7.80 |
| lfo/64/B32/4 | 711.28 | 662.69 | 0.97988 | -13.87 | 1011.39 | within; 0/3 | 5.72–7.80 |
| lfo/64/B32/5 | 724.52 | 726.95 | 1.00335 | 28.45 | 979.09 | within; 0/3 | 5.72–7.80 |
| transitions/64/B32 | 1611.64 | 1616.09 | 1.00276 | 845.18 | 2109.37 | MISS; 3/3 | 5.72–7.55 |
| off/1/false | 62.21 | 57.91 | 0.93099 | — | 4083.50 | within; 0/3 | 5.82–8.51 |
| off/1/true | 68.34 | 69.64 | 1.01890 | — | 112.23 | within; 0/3 | 5.82–8.51 |
| off/16/false | 93.04 | 58.49 | 0.63168 | — | 90.88 | within; 0/3 | 5.82–8.51 |
| off/16/true | 362.18 | 368.41 | 1.00768 | — | 555.70 | within; 0/3 | 5.82–8.51 |
| off/64/false | 208.65 | 57.64 | 0.26993 | — | 90.89 | within; 0/3 | 5.82–8.51 |
| off/64/true | 482.60 | 444.06 | 0.92016 | — | 672.40 | within; 0/3 | 5.75–8.51 |
| tails/all64/1 | 1196.01 | 1047.45 | 0.89589 | — | 1945.57 | MISS; 3/3 | 5.75–8.51 |
| tails/all64/4 | 1715.75 | 1463.47 | 0.85390 | — | 2976.89 | stress | 5.53–8.06 |
| eq/16/A16/0/0/os0 | 346.25 | 331.96 | 0.96362 | — | 477.60 | within; 0/3 | 5.53–8.06 |
| eq/16/A16/1/0/os0 | 401.97 | 350.43 | 0.87206 | 18.47 | 502.38 | within; 0/3 | 5.53–8.06 |
| eq/16/A16/1/3/os0 | 435.88 | 374.95 | 0.90367 | 43.64 | 531.34 | within; 0/3 | 5.53–7.66 |
| eq/16/A16/1/4/os0 | 438.95 | 401.19 | 0.91399 | 69.96 | 549.73 | within; 0/3 | 5.41–7.66 |
| eq/16/A16/4/0/os0 | 530.24 | 421.92 | 0.79773 | 81.04 | 704.43 | within; 0/3 | 5.41–7.66 |
| eq/16/A16/4/3/os0 | 595.34 | 511.14 | 0.86529 | 179.18 | 630.30 | within; 0/3 | 5.41–7.66 |
| eq/16/A16/4/4/os0 | 578.38 | 507.52 | 0.87859 | 175.56 | 6505.68 | within; 0/3 | 5.41–8.01 |
| width/16/A16/1/bypass | 423.99 | 417.26 | 0.99072 | — | 549.25 | within; 0/3 | 5.41–8.01 |
| width/16/A16/30/bypass | 430.08 | 416.24 | 0.96957 | — | 545.13 | within; 0/3 | 5.94–8.01 |
| eq/64/B16/0/0/os0 | 368.32 | 360.60 | 0.97883 | — | 475.46 | within; 0/3 | 5.94–8.01 |
| eq/64/B16/1/0/os0 | 431.32 | 373.35 | 0.86618 | 11.51 | 862.83 | within; 0/3 | 5.94–8.01 |
| eq/64/B16/1/3/os0 | 438.10 | 398.52 | 0.91180 | 36.67 | 525.36 | within; 0/3 | 5.94–8.01 |
| eq/64/B16/1/4/os0 | 419.24 | 408.39 | 0.92682 | 46.54 | 525.29 | within; 0/3 | 5.70–7.61 |
| eq/64/B16/4/0/os0 | 531.43 | 398.64 | 0.76100 | 38.04 | 582.65 | within; 0/3 | 5.70–7.61 |
| eq/64/B16/4/3/os0 | 598.97 | 517.05 | 0.87323 | 159.26 | 647.49 | within; 0/3 | 5.70–7.61 |
| eq/64/B16/4/4/os0 | 582.69 | 508.78 | 0.87552 | 150.99 | 665.39 | within; 0/3 | 5.70–7.61 |
| width/64/B16/1/bypass | 428.77 | 431.11 | 0.97989 | — | 598.96 | within; 0/3 | 5.57–7.24 |
| width/64/B16/30/bypass | 426.33 | 422.82 | 0.98085 | — | 4477.99 | within; 0/3 | 5.57–7.24 |
| eq/64/A32/0/0/96k | 749.67 | 790.79 | 1.03661 | — | 11658.59 | MISS; 1/3 | 5.57–7.31 |
| eq/64/A32/0/0/os0 | 650.72 | 619.66 | 0.95528 | — | 825.78 | within; 0/3 | 5.57–8.18 |
| eq/64/A32/1/0/96k | 879.27 | 787.03 | 0.89455 | 10.44 | 1064.16 | within; 0/3 | 5.44–8.18 |
| eq/64/A32/1/0/os0 | 763.09 | 664.09 | 0.87027 | 51.18 | 1103.04 | within; 0/3 | 5.44–8.18 |
| eq/64/A32/1/3/96k | 902.50 | 829.84 | 0.92085 | 54.92 | 1045.20 | within; 0/3 | 5.24–8.18 |
| eq/64/A32/1/3/os0 | 790.27 | 705.52 | 0.89276 | 85.86 | 935.28 | within; 0/3 | 5.24–7.76 |
| eq/64/A32/1/4/96k | 904.83 | 830.61 | 0.92077 | 39.82 | 1069.33 | within; 0/3 | 5.24–7.76 |
| eq/64/A32/1/4/os0 | 786.82 | 724.80 | 0.90798 | 111.89 | 1833.67 | within; 0/3 | 5.06–7.76 |
| eq/64/A32/4/0/96k | 1062.29 | 887.32 | 0.81421 | 96.54 | 1183.88 | within; 0/3 | 5.06–7.38 |
| eq/64/A32/4/0/os0 | 972.48 | 749.69 | 0.77152 | 129.54 | 971.81 | within; 0/3 | 4.90–7.38 |
| eq/64/A32/4/3/96k | 1205.30 | 1058.36 | 0.87868 | 267.57 | 1293.37 | within; 0/3 | 4.90–7.03 |
| eq/64/A32/4/3/os0 | 1098.76 | 951.42 | 0.86877 | 331.75 | 1227.04 | MISS; 2/3 | 4.90–7.03 |
| eq/64/A32/4/4/96k | 1179.18 | 1029.85 | 0.88791 | 274.13 | 1353.50 | MISS; 1/3 | 5.95–7.03 |
| eq/64/A32/4/4/os0 | 1082.13 | 932.32 | 0.87014 | 319.41 | 1324.48 | median within; 1/3 | 5.95–6.79 |
| width/64/A32/1/bypass | 764.26 | 746.02 | 0.98339 | — | 968.12 | within; 0/3 | 5.95–6.79 |
| width/64/A32/1/96k | 763.96 | 788.03 | 1.02564 | — | 6604.20 | MISS; 1/3 | 6.23–6.75 |
| width/64/A32/30/bypass | 763.24 | 763.54 | 1.00006 | — | 976.63 | within; 0/3 | 6.23–6.75 |
| width/64/A32/30/96k | 763.68 | 778.85 | 1.01696 | — | 1023.07 | within; 0/3 | 6.23–6.48 |
| lfo/64/A32/0/96k | 719.48 | 718.00 | 1.00125 | — | 964.38 | within; 0/3 | 5.89–6.45 |
| lfo/64/A32/3/96k | 712.54 | 704.86 | 0.97723 | -15.69 | 959.85 | within; 0/3 | 5.89–6.45 |
| transitions/64/A32/96k | 1597.40 | 1591.95 | 0.99658 | 841.89 | 2275.96 | MISS; 3/3 | 5.58–6.28 |
| eq/64/B32/0/0/os0 | 653.91 | 622.73 | 0.95231 | — | 968.08 | within; 0/3 | 5.58–7.12 |
| eq/64/B32/1/0/os0 | 756.23 | 665.25 | 0.87969 | 36.76 | 870.81 | within; 0/3 | 5.58–7.12 |
| eq/64/B32/1/3/os0 | 798.11 | 715.44 | 0.89988 | 92.71 | 1894.44 | within; 0/3 | 5.45–7.12 |
| eq/64/B32/1/4/os0 | 790.88 | 721.40 | 0.91219 | 105.05 | 983.68 | within; 0/3 | 5.45–7.19 |
| eq/64/B32/4/0/os0 | 972.57 | 752.39 | 0.77043 | 123.24 | 956.18 | within; 0/3 | 5.45–7.19 |
| eq/64/B32/4/3/os0 | 1104.95 | 952.96 | 0.86882 | 337.02 | 1158.26 | MISS; 2/3 | 5.45–7.19 |
| eq/64/B32/4/4/os0 | 1033.44 | 893.67 | 0.86490 | 293.71 | 1145.82 | within; 0/3 | 6.54–7.58 |
| width/64/B32/1/bypass | 728.56 | 710.50 | 0.97868 | — | 991.76 | within; 0/3 | 6.25–7.58 |
| width/64/B32/30/bypass | 732.67 | 709.49 | 0.97332 | — | 985.33 | within; 0/3 | 6.25–7.58 |

### Focused production measurements

This is a focused diagnostic comparison, not a replacement for the retained gate matrix. Five pairs on the production wasm, 16 sustained sub voices, oversampling off, 1,000 warmup and 1,000 measured blocks, interleaved every 20 blocks. Incremental costs subtract the zero-insert observation within each pair and divide by 16 × slots. Every pair is retained.

| Width ms | Baseline | R2/baseline, zero inserts | 1-min load |
| --- | --- | --- | --- |
| 0 | m17 | 1.00084 | 5.71–7.76 |
| 0 | r1 | 0.98513 | 5.71–7.76 |
| 2 | m17 | 1.01101 | 5.42–7.41 |
| 2 | r1 | 0.96792 | 5.42–7.41 |

The focused production width-2 zero-insert ratio is **1.01101**, above 1.01. This separate diagnostic is retained alongside the complete retained matrix.

| Width ms | Build | Bells/channel | Median µs/bell/block | Range µs/bell/block |
| --- | --- | --- | --- | --- |
| 0 | r1 | 1 | 3.9448 | 3.9040–4.7109 |
| 0 | r1 | 4 | 2.6613 | 2.5681–2.7723 |
| 0 | r2 | 1 | 1.6331 | 1.0756–1.7526 |
| 0 | r2 | 4 | 1.0019 | 0.9083–1.0984 |
| 2 | r1 | 1 | 3.5592 | 3.4752–3.8839 |
| 2 | r1 | 4 | 2.4080 | 2.3943–2.7222 |
| 2 | r2 | 1 | 1.3186 | 1.2021–1.4568 |
| 2 | r2 | 4 | 0.9569 | 0.9221–1.6805 |

### Mid-song start and service

Three alternating pairs per workload. Prefix and preroll use ten cold plus ten measured preparations; service uses ten cold plus 100 measured operations. Peaks and prefix totals are maxima over all measured pairs; cold observations remain in raw data. Prefix limits remain <900 µs and <100 ms, preroll <2,000/1,000 µs at 48/96 kHz, and service <2,666.667/1,333.333 µs. Service includes copy, validation/apply and the next audio callback. These new-feature cases inherit no historical exception.

| Workload | R1 max peak µs | R2 mean µs | R2 max peak µs | R2 max total ms | Paired R2/R1 | Gate | 1-min load |
| --- | --- | --- | --- | --- | --- | --- | --- |
| service/48000/1/same-type | 278.58 | 140.38 | 188.47 | — | 0.96732 | within | 7.21–7.21 |
| service/48000/1/type-edit | 232.69 | 137.63 | 193.58 | — | 0.92060 | within | 7.21–7.21 |
| service/48000/1/invalid-final | 163.81 | 122.17 | 164.39 | — | 0.99935 | within | 7.21–7.21 |
| service/48000/1/maximum-small-maximum | 220.77 | 153.73 | 216.58 | — | 0.98521 | within | 7.21–7.21 |
| service/48000/16/same-type | 835.28 | 582.09 | 791.80 | — | 0.97306 | within | 7.21–7.21 |
| service/48000/16/type-edit | 1079.29 | 637.37 | 866.26 | — | 0.96996 | within | 7.21–7.21 |
| service/48000/16/invalid-final | 691.29 | 510.68 | 686.25 | — | 0.98229 | within | 7.21–7.21 |
| service/48000/16/maximum-small-maximum | 851.25 | 798.13 | 895.47 | — | 1.35432 | within | 7.21–7.21 |
| service/48000/64/same-type | 1999.62 | 1591.53 | 2092.99 | — | 0.99325 | within | 7.03–7.21 |
| service/48000/64/type-edit | 2314.92 | 1687.30 | 2306.78 | — | 0.99513 | within | 7.03–7.03 |
| service/48000/64/invalid-final | 1838.07 | 1233.37 | 1772.42 | — | 0.97472 | within | 7.03–7.03 |
| service/48000/64/maximum-small-maximum | 2301.85 | 1391.34 | 2223.76 | — | 0.98596 | within | 6.79–7.03 |
| service/96000/1/same-type | 632.20 | 130.38 | 192.67 | — | 0.90807 | within | 6.79–6.79 |
| service/96000/1/type-edit | 497.11 | 136.95 | 197.75 | — | 0.96917 | within | 6.79–6.79 |
| service/96000/1/invalid-final | 163.70 | 118.27 | 161.62 | — | 0.99396 | within | 6.79–6.79 |
| service/96000/1/maximum-small-maximum | 223.57 | 140.47 | 210.10 | — | 0.94576 | within | 6.79–6.79 |
| service/96000/16/same-type | 796.08 | 547.94 | 794.15 | — | 0.98357 | within | 6.79–6.79 |
| service/96000/16/type-edit | 855.13 | 610.38 | 865.15 | — | 0.99798 | within | 6.79–6.79 |
| service/96000/16/invalid-final | 713.59 | 476.70 | 685.98 | — | 0.98554 | within | 6.79–6.79 |
| service/96000/16/maximum-small-maximum | 868.54 | 534.61 | 837.52 | — | 0.97687 | within | 6.79–6.79 |
| service/96000/64/same-type | 2120.93 | 1583.18 | 2111.55 | — | 0.98703 | MISS | 6.73–6.79 |
| service/96000/64/type-edit | 2288.41 | 1741.03 | 2314.22 | — | 0.97334 | MISS | 6.73–6.73 |
| service/96000/64/invalid-final | 1646.99 | 1282.16 | 1762.38 | — | 0.93055 | MISS | 6.73–6.73 |
| service/96000/64/maximum-small-maximum | 2256.11 | 1507.07 | 1965.70 | — | 0.99576 | MISS | 6.73–7.79 |
| prefix/16/64/512/0 | 996.78 | — | 845.38 | 16.66 | 0.91409 | within | 7.79–7.79 |
| prefix/16/64/512/1 | 1069.65 | — | 894.33 | 25.26 | 0.90382 | within | 7.41–7.79 |
| prefix/16/8/4096/0 | 1010.50 | — | 819.92 | 11.06 | 0.89387 | within | 7.41–7.41 |
| prefix/16/8/4096/1 | 1007.47 | — | 831.28 | 13.49 | 0.91445 | within | 7.41–7.41 |
| prefix/16/64/0/0 | 970.30 | — | 857.58 | 12.87 | 0.84825 | within | 7.05–7.41 |
| prefix/16/64/0/1 | 1040.06 | — | 831.36 | 15.55 | 0.88622 | within | 7.05–7.05 |
| prefix/32/64/512/0 | 1307.77 | — | 1067.55 | 16.55 | 0.91600 | MISS | 7.05–7.05 |
| prefix/32/64/512/1 | 1326.72 | — | 1095.72 | 20.89 | 0.92813 | MISS | 7.05–8.01 |
| prefix/32/8/4096/0 | 1235.89 | — | 1083.38 | 11.62 | 0.89355 | MISS | 8.01–8.01 |
| prefix/32/8/4096/1 | 1295.87 | — | 1133.39 | 15.91 | 0.93146 | MISS | 7.93–8.01 |
| prefix/32/64/0/0 | 1361.12 | — | 1237.38 | 19.02 | 0.91865 | MISS | 7.93–7.93 |
| prefix/32/64/0/1 | 1277.99 | — | 1155.49 | 16.94 | 0.90233 | MISS | 7.62–7.93 |
| preroll/16/48000/16 | 56193.13 | — | 3695.75 | — | 0.57704 | MISS | 6.54–8.65 |
| preroll/16/48000/32 | 3723.99 | — | 27200.33 | — | 3.00880 | MISS | 7.68–10.40 |
| preroll/16/96000/16 | 1977.98 | — | 1817.14 | — | 0.91580 | MISS | 5.51–8.35 |
| preroll/16/96000/32 | 17771.54 | — | 2395.43 | — | 0.64464 | MISS | 3.83–9.59 |
| preroll/32/48000/16 | 4156.61 | — | 70504.78 | — | 1.15546 | MISS | 6.15–10.85 |
| preroll/32/48000/32 | 4031.47 | — | 5731.72 | — | 1.08991 | MISS | 8.29–10.86 |
| preroll/32/96000/16 | 12969.46 | — | 16541.75 | — | 0.79553 | MISS | 3.98–12.02 |
| preroll/32/96000/32 | 15417.92 | — | 17974.84 | — | 1.15635 | MISS | 3.58–7.76 |

The paired service ratio uses means, prefix uses totals, and preroll uses peaks. Maximum peaks can include scheduler stalls; none is trimmed or converted to a pass. Scheduled wall-clock-spaced chase and the other timing omissions listed in Round 1 remain unrun; this campaign does not claim those gates pass.

### Every measured gate with a miss

This table includes every failed ordinary paired relative gate and every workload with any measured R2 absolute or padding miss, even when its median is within the limit. Repeated misses are grouped by workload/gate and counted. The load column is the minimum–maximum **one-minute load** across the associated observations; complete before/after uptime strings retain all three load averages in the raw files. R1 is a comparison, not a separate M18 acceptance target. Declared overload timing is reported above, not relabeled as passing ordinary work.

| Workload | Original gate | Measured result (µs unless stated) | 1-min load |
| --- | --- | --- | --- |
| m16/busy/A32/kick/0/0/percussive | paired R2/M17 ≤1.01 | 1.01270 | 7.36–33.76 |
| m16/busy/A32/kick/0/0/percussive | mean <950 µs | median 874.72; worst 1131.90; 1/5 misses | 7.36–33.76 |
| m16/busy/A32/kick/0/0/steals | mean <950 µs | median 976.63; worst 1113.30; 3/5 misses | 7.36–33.76 |
| m16/busy/A32/kick/0/1/percussive | mean <950 µs | median 856.62; worst 1106.37; 2/5 misses | 7.09–33.76 |
| m16/busy/A32/kick/0/1/steals | mean <950 µs | median 1002.13; worst 1246.20; 4/5 misses | 7.09–34.52 |
| m16/busy/A32/kick/2/0/steals | paired R2/M17 ≤1.01 | 1.01046 | 6.76–35.52 |
| m16/busy/A32/kick/2/0/steals | mean <950 µs | median 929.26; worst 1116.88; 2/5 misses | 6.76–35.52 |
| m16/busy/A32/kick/2/1/percussive | paired R2/M17 ≤1.01 | 1.01207 | 6.46–35.52 |
| m16/busy/A32/kick/2/1/percussive | mean <950 µs | median 953.43; worst 1101.22; 3/5 misses | 6.46–35.52 |
| m16/busy/A32/kick/2/1/steals | mean <950 µs | median 1009.75; worst 1303.41; 4/5 misses | 6.26–33.96 |
| m16/busy/A32/sub/0/0/steals | paired R2/M17 ≤1.01 | 1.01326 | 6.26–33.56 |
| m16/busy/A32/sub/0/0/steals | mean <950 µs | median 826.44; worst 996.15; 1/5 misses | 6.26–33.56 |
| m16/busy/A32/sub/0/1/steady | mean <950 µs | median 714.49; worst 966.70; 1/5 misses | 6.26–31.11 |
| m16/busy/A32/sub/0/1/steals | mean <950 µs | median 977.46; worst 1228.83; 3/5 misses | 6.35–31.11 |
| m16/busy/A32/sub/2/0/steady | paired R2/M17 ≤1.01 | 1.01604 | 6.35–28.86 |
| m16/busy/A32/sub/2/0/steals | paired R2/M17 ≤1.01 | 1.01103 | 6.16–28.86 |
| m16/busy/A32/sub/2/0/steals | mean <950 µs | median 852.84; worst 1167.67; 2/5 misses | 6.16–28.86 |
| m16/busy/A32/sub/2/1/steady | mean <950 µs | median 820.14; worst 981.91; 1/5 misses | 6.16–26.79 |
| m16/busy/A32/sub/2/1/steals | paired R2/M17 ≤1.01 | 1.01205 | 5.83–24.89 |
| m16/busy/A32/sub/2/1/steals | mean <950 µs | median 961.44; worst 1351.71; 4/5 misses | 5.83–24.89 |
| m16/busy/A32/stab/0/0/steady | paired R2/M17 ≤1.01 | 1.02043 | 5.83–24.89 |
| m16/busy/A32/stab/0/0/steals | mean <950 µs | median 689.58; worst 1029.28; 1/5 misses | 5.83–25.34 |
| m16/busy/A32/stab/0/1/steals | mean <950 µs | median 850.24; worst 994.76; 1/5 misses | 5.68–25.87 |
| m16/busy/A32/stab/2/0/steady | paired R2/M17 ≤1.01 | 1.01850 | 5.47–25.87 |
| m16/busy/A32/stab/2/1/steady | paired R2/M17 ≤1.01 | 1.01440 | 5.27–24.28 |
| m16/busy/A32/stab/2/1/steals | paired R2/M17 ≤1.01 | 1.01549 | 5.27–24.28 |
| m16/busy/A32/stab/2/1/steals | mean <950 µs | median 837.82; worst 1057.36; 1/5 misses | 5.27–24.28 |
| m16/busy/A32/membrane/2/0/percussive | paired R2/M17 ≤1.01 | 1.02277 | 5.38–21.01 |
| m16/busy/A32/membrane/2/0/steals | paired R2/M17 ≤1.01 | 1.01601 | 5.38–19.57 |
| m16/busy/A32/membrane/2/1/steals | paired R2/M17 ≤1.01 | 1.01481 | 5.27–19.57 |
| m16/busy/A32/mixed/2/0/steals | paired R2/M17 ≤1.01 | 1.01548 | 6.28–18.48 |
| m16/busy/A32/mixed/2/1/percussive | paired R2/M17 ≤1.01 | 1.02083 | 7.22–18.48 |
| m16/busy/B32/kick/0/0/steals | mean <950 µs | median 905.91; worst 1140.20; 2/5 misses | 7.29–16.11 |
| m16/busy/B32/kick/0/1/percussive | mean <950 µs | median 833.16; worst 993.50; 1/5 misses | 7.22–16.90 |
| m16/busy/B32/kick/0/1/steals | mean <950 µs | median 1046.69; worst 1116.24; 4/5 misses | 7.22–16.90 |
| m16/busy/B32/kick/2/0/steals | paired R2/M17 ≤1.01 | 1.01284 | 7.61–25.63 |
| m16/busy/B32/kick/2/0/steals | mean <950 µs | median 947.91; worst 1362.99; 2/5 misses | 7.61–25.63 |
| m16/busy/B32/kick/2/1/percussive | mean <950 µs | median 906.15; worst 1052.51; 2/5 misses | 7.88–27.42 |
| m16/busy/B32/kick/2/1/steals | mean <950 µs | median 1095.12; worst 2236.24; 5/5 misses | 8.93–28.83 |
| m16/busy/B32/sub/0/0/steals | mean <950 µs | median 858.79; worst 1035.26; 1/5 misses | 9.09–28.83 |
| m16/busy/B32/sub/0/1/steals | mean <950 µs | median 947.25; worst 1024.81; 2/5 misses | 9.07–27.00 |
| m16/busy/B32/sub/2/0/steady | mean <950 µs | median 629.27; worst 1288.61; 1/5 misses | 9.07–25.78 |
| m16/busy/B32/sub/2/0/steals | paired R2/M17 ≤1.01 | 1.01264 | 8.66–25.78 |
| m16/busy/B32/sub/2/0/steals | mean <950 µs | median 815.87; worst 2145.40; 1/5 misses | 8.66–25.78 |
| m16/busy/B32/sub/2/1/steady | mean <950 µs | median 739.28; worst 1311.70; 1/5 misses | 8.66–25.63 |
| m16/busy/B32/sub/2/1/steals | mean <950 µs | median 940.53; worst 1483.10; 2/5 misses | 8.37–25.86 |
| m16/busy/B32/stab/0/0/steals | mean <950 µs | median 719.12; worst 1136.88; 1/5 misses | 7.94–26.43 |
| m16/busy/B32/stab/0/1/steady | mean <950 µs | median 678.48; worst 1070.14; 1/5 misses | 7.94–25.99 |
| m16/busy/B32/stab/0/1/steals | mean <950 µs | median 803.78; worst 1511.83; 1/5 misses | 7.54–26.71 |
| m16/busy/B32/stab/2/0/steals | paired R2/M17 ≤1.01 | 1.01258 | 7.54–27.30 |
| m16/busy/B32/stab/2/1/steady | paired R2/M17 ≤1.01 | 1.01286 | 7.42–25.51 |
| m16/busy/B32/stab/2/1/steals | mean <950 µs | median 832.46; worst 1028.07; 1/5 misses | 7.42–26.35 |
| m16/busy/B32/membrane/0/0/percussive | mean <950 µs | median 458.44; worst 1270.27; 1/5 misses | 7.30–26.35 |
| m16/busy/B32/membrane/0/1/percussive | mean <950 µs | median 598.78; worst 1191.48; 1/5 misses | 7.30–27.98 |
| m16/busy/B32/membrane/0/1/steals | mean <950 µs | median 683.02; worst 1076.20; 2/5 misses | 7.04–27.98 |
| m16/busy/B32/membrane/2/0/percussive | mean <950 µs | median 479.18; worst 1106.76; 1/5 misses | 7.04–28.62 |
| m16/busy/B32/membrane/2/0/steals | paired R2/M17 ≤1.01 | 1.02217 | 7.04–28.97 |
| m16/busy/B32/membrane/2/0/steals | mean <950 µs | median 634.24; worst 1465.01; 1/5 misses | 7.04–28.97 |
| m16/busy/B32/membrane/2/1/percussive | mean <950 µs | median 697.88; worst 1610.16; 2/5 misses | 7.84–29.45 |
| m16/busy/B32/membrane/2/1/steals | mean <950 µs | median 820.17; worst 1611.54; 2/5 misses | 7.84–32.37 |
| m16/busy/B32/mixed/0/0/percussive | paired R2/M17 ≤1.01 | 1.01318 | 7.53–32.37 |
| m16/busy/B32/mixed/0/0/percussive | mean <950 µs | median 718.90; worst 1221.53; 2/5 misses | 7.53–32.37 |
| m16/busy/B32/mixed/0/0/steals | mean <950 µs | median 907.68; worst 1242.03; 2/5 misses | 7.53–35.23 |
| m16/busy/B32/mixed/0/1/percussive | mean <950 µs | median 691.38; worst 1173.71; 2/5 misses | 7.25–35.23 |
| m16/busy/B32/mixed/0/1/steals | paired R2/M17 ≤1.01 | 1.01313 | 7.25–33.53 |
| m16/busy/B32/mixed/0/1/steals | mean <950 µs | median 951.42; worst 1761.00; 3/5 misses | 7.25–33.53 |
| m16/busy/B32/mixed/2/0/percussive | paired R2/M17 ≤1.01 | 1.02359 | 7.15–33.10 |
| m16/busy/B32/mixed/2/0/percussive | mean <950 µs | median 645.56; worst 1028.73; 1/5 misses | 7.15–33.10 |
| m16/busy/B32/mixed/2/0/steals | paired R2/M17 ≤1.01 | 1.01857 | 7.15–33.10 |
| m16/busy/B32/mixed/2/0/steals | mean <950 µs | median 811.69; worst 1163.92; 1/5 misses | 7.15–33.10 |
| m16/busy/B32/mixed/2/1/percussive | mean <950 µs | median 772.09; worst 1022.70; 1/5 misses | 7.14–33.41 |
| m16/busy/B32/mixed/2/1/steals | paired R2/M17 ≤1.01 | 1.01489 | 7.14–33.41 |
| m16/busy/B32/mixed/2/1/steals | mean <950 µs | median 1188.23; worst 1425.31; 3/5 misses | 7.14–33.41 |
| m16/empty/stopped/64 | paired R2/M17 ≤1.01 | 1.08644 | 18.89–23.04 |
| m16/empty/steady/1 | paired R2/M17 ≤1.01 | 1.04471 | 19.38–23.04 |
| m16/empty/tails/64 | paired R2/M17 ≤1.01 | 1.01122 | 18.89–22.64 |
| m16/lanes/A16/0/0/0/distinct | paired R2/M17 ≤1.01 | 1.01167 | 4.12–7.14 |
| m16/lanes/A16/0/64/64/distinct | mean <950 µs | median 814.94; worst 1009.21; 1/5 misses | 4.03–6.43 |
| m16/lanes/A16/0/64/64/identical | paired R2/M17 ≤1.01 | 1.01650 | 3.94–6.43 |
| m16/lanes/A16/0/64/64/constant | paired R2/M17 ≤1.01 | 1.01160 | 3.94–6.24 |
| m16/lanes/A16/0/64/64/step | paired R2/M17 ≤1.01 | 1.01840 | 3.87–6.24 |
| m16/lanes/A16/2/0/0/distinct | paired R2/M17 ≤1.01 | 1.02253 | 3.87–5.98 |
| m16/lanes/A16/2/8/8/distinct | paired R2/M17 ≤1.01 | 1.02066 | 3.87–5.98 |
| m16/lanes/A16/2/64/0/distinct | paired R2/M17 ≤1.01 | 1.01806 | 3.88–5.98 |
| m16/lanes/A16/2/0/64/distinct | paired R2/M17 ≤1.01 | 1.01957 | 3.88–5.74 |
| m16/lanes/A16/2/64/64/distinct | paired R2/M17 ≤1.01 | 1.01073 | 3.88–6.31 |
| m16/lanes/A16/2/64/64/distinct | mean <950 µs | median 842.38; worst 1049.52; 1/5 misses | 3.88–6.31 |
| m16/lanes/A16/2/64/64/identical | paired R2/M17 ≤1.01 | 1.02530 | 3.89–6.31 |
| m16/lanes/A16/2/64/64/constant | paired R2/M17 ≤1.01 | 1.02239 | 3.74–6.31 |
| m16/lanes/A16/2/64/64/step | paired R2/M17 ≤1.01 | 1.02870 | 3.74–6.31 |
| m16/lanes/A16/2/64/64/masked | paired R2/M17 ≤1.01 | 1.01984 | 3.68–6.28 |
| m16/lanes/A32/0/64/0/distinct | mean <950 µs | median 840.15; worst 995.63; 1/5 misses | 3.70–6.02 |
| m16/lanes/A32/0/0/64/distinct | mean <950 µs | median 930.71; worst 1114.26; 2/5 misses | 3.70–5.78 |
| m16/lanes/A32/0/64/64/distinct | mean <950 µs | median 1039.42; worst 1069.23; 5/5 misses | 3.73–5.64 |
| m16/lanes/A32/0/64/64/identical | paired R2/M17 ≤1.01 | 1.01072 | 3.59–5.64 |
| m16/lanes/A32/0/64/64/step | paired R2/M17 ≤1.01 | 1.01260 | 3.46–5.58 |
| m16/lanes/A32/0/64/64/masked | mean <950 µs | median 872.48; worst 996.56; 1/5 misses | 3.46–5.67 |
| m16/lanes/A32/2/0/0/distinct | paired R2/M17 ≤1.01 | 1.01619 | 3.59–5.67 |
| m16/lanes/A32/2/8/8/distinct | paired R2/M17 ≤1.01 | 1.01591 | 3.59–5.67 |
| m16/lanes/A32/2/8/8/distinct | mean <950 µs | median 733.73; worst 955.96; 1/5 misses | 3.59–5.67 |
| m16/lanes/A32/2/64/0/distinct | paired R2/M17 ≤1.01 | 1.01375 | 3.55–5.46 |
| m16/lanes/A32/2/64/0/distinct | mean <950 µs | median 857.72; worst 1026.41; 1/5 misses | 3.55–5.46 |
| m16/lanes/A32/2/0/64/distinct | paired R2/M17 ≤1.01 | 1.01934 | 3.55–5.73 |
| m16/lanes/A32/2/0/64/distinct | mean <950 µs | median 967.01; worst 1129.54; 5/5 misses | 3.55–5.73 |
| m16/lanes/A32/2/64/64/distinct | mean <950 µs | median 1099.18; worst 1261.15; 5/5 misses | 3.90–5.73 |
| m16/lanes/A32/2/64/64/identical | paired R2/M17 ≤1.01 | 1.01839 | 3.90–5.63 |
| m16/lanes/A32/2/64/64/identical | mean <950 µs | median 929.43; worst 1092.14; 2/5 misses | 3.90–5.63 |
| m16/lanes/A32/2/64/64/constant | paired R2/M17 ≤1.01 | 1.01735 | 4.23–5.94 |
| m16/lanes/A32/2/64/64/step | paired R2/M17 ≤1.01 | 1.02281 | 4.21–5.94 |
| m16/lanes/A32/2/64/64/step | mean <950 µs | median 898.01; worst 993.26; 1/5 misses | 4.21–5.94 |
| m16/lanes/A32/2/64/64/masked | paired R2/M17 ≤1.01 | 1.01328 | 4.12–5.94 |
| m16/lanes/A32/2/64/64/masked | mean <950 µs | median 880.40; worst 1027.38; 1/5 misses | 4.12–5.94 |
| m16/padding/true/64/B16 | mean <950 µs | median 887.71; worst 1026.80; 1/5 misses | 14.43–17.02 |
| m16/tails/0 | paired R2/M17 ≤1.01 | 1.02440 | 4.35–5.76 |
| m16/tails/1 | paired R2/M17 ≤1.01 | 1.02543 | 5.34–5.76 |
| m13-wasm/5 | mean <950 µs | median 739.24; worst 972.76; 1/5 misses | 3.52–5.76 |
| m13-wasm/9 | paired R2/M17 ≤1.01 | 1.01164 | 3.36–5.86 |
| m15-sub-wasm/1 | paired R2/M17 ≤1.01 | 1.01935 | 3.25–5.79 |
| m14-wasm/1 | paired R2/M17 ≤1.01 | 1.01563 | 3.66–5.21 |
| m14-wasm/3 | paired R2/M17 ≤1.01 | 1.01124 | 3.52–6.95 |
| m14-wasm/4 | mean <950 µs | median 729.08; worst 998.10; 1/5 misses | 3.52–6.95 |
| m14-wasm/5 | paired R2/M17 ≤1.01 | 1.01184 | 3.64–6.95 |
| m14-wasm/6 | paired R2/M17 ≤1.01 | 1.01616 | 3.64–6.56 |
| m14-wasm/7 | paired R2/M17 ≤1.01 | 1.09426 | 3.83–6.56 |
| m14-wasm/17 | paired R2/M17 ≤1.01 | 1.02402 | 3.49–6.60 |
| m14-wasm/18 | paired R2/M17 ≤1.01 | 1.01375 | 3.49–6.55 |
| m14-wasm/22 | paired R2/M17 ≤1.01 | 1.01196 | 3.42–6.82 |
| m14-wasm/22 | mean <950 µs | median 954.94; worst 1036.99; 4/5 misses | 3.42–6.82 |
| m14-wasm/24 | paired R2/M17 ≤1.01 | 1.07805 | 3.50–6.59 |
| m14-wasm/24 | mean <950 µs | median 1048.06; worst 1165.15; 3/5 misses | 3.50–6.59 |
| m14-wasm/26 | mean <950 µs | median 1116.28; worst 1281.40; 5/5 misses | 3.62–6.74 |
| m14-wasm/29 | paired R2/M17 ≤1.01 | 1.04118 | 3.73–6.44 |
| m17/eqQ-default | paired R2/M17 ≤1.01 | 1.04940 | 5.90–6.88 |
| m17/eqQ-default | mean <950 µs | median 1001.45; worst 1026.93; 5/5 misses | 5.98–6.88 |
| m17/eqQ-4 | paired R2/M17 ≤1.01 | 1.02466 | 5.90–6.57 |
| m17/eqQ-4 | mean <950 µs | median 964.87; worst 1008.26; 5/5 misses | 5.90–6.57 |
| m17/eqQ-ramp | paired R2/M17 ≤1.01 | 1.02887 | 5.90–6.57 |
| m17/eqQ-ramp | mean <950 µs | median 1002.01; worst 1023.26; 5/5 misses | 5.90–6.55 |
| empty/stopped/64 | padding ≤min(25 µs, 5% N16) | median delta 2.678, budget 3.281; median excess -0.603; 2/5 misses | 18.89–23.04 |
| empty/steady/64 | padding ≤min(25 µs, 5% N16) | median delta -9.178, budget 3.218; median excess -12.396; 1/5 misses | 18.89–23.04 |
| empty/tails/64 | padding ≤min(25 µs, 5% N16) | median delta 4.579, budget 3.072; median excess 0.724; 4/5 misses | 18.79–22.64 |
| padding/false/A16 | padding ≤min(25 µs, 5% N16) | median delta 4.759, budget 25.000; median excess -20.241; 1/5 misses | 14.88–19.39 |
| padding/false/B16 | padding ≤min(25 µs, 5% N16) | median delta 20.432, budget 25.000; median excess -4.568; 2/5 misses | 14.88–19.39 |
| padding/true/A16 | padding ≤min(25 µs, 5% N16) | median delta 26.410, budget 25.000; median excess 1.410; 3/5 misses | 14.80–18.15 |
| padding/true/B16 | padding ≤min(25 µs, 5% N16) | median delta 117.340, budget 25.000; median excess 92.340; 5/5 misses | 14.43–18.15 |
| lanes/16/A16/hz-q | mean <950 µs | median mean 844.44; worst meanUs 957.19; 1/3 misses | 6.05–7.47 |
| eq/64/A32/4/3 | mean <950 µs | median mean 1084.66; worst meanUs 1087.19; 3/3 misses | 6.42–8.21 |
| eq/64/A32/4/4 | mean <950 µs | median mean 1006.08; worst meanUs 1062.75; 3/3 misses | 6.42–8.21 |
| lanes/64/A32/hz-q | mean <950 µs | median mean 1145.93; worst meanUs 1221.63; 3/3 misses | 6.25–7.79 |
| lanes/64/A32/mix-db | mean <950 µs | median mean 1077.60; worst meanUs 1084.76; 3/3 misses | 6.25–7.79 |
| transitions/64/A32 | mean <950 µs | median mean 1632.57; worst meanUs 1719.60; 3/3 misses | 5.33–7.19 |
| eq/64/B32/4/0 | mean <950 µs | median mean 837.59; worst meanUs 962.31; 1/3 misses | 6.59–7.48 |
| eq/64/B32/4/3 | mean <950 µs | median mean 1057.70; worst meanUs 1082.02; 3/3 misses | 6.59–7.63 |
| eq/64/B32/4/4 | mean <950 µs | median mean 1046.87; worst meanUs 1058.00; 3/3 misses | 6.30–7.63 |
| lanes/64/B32/hz-q | mean <950 µs | median mean 1198.21; worst meanUs 1221.89; 3/3 misses | 6.30–7.26 |
| lanes/64/B32/mix-db | mean <950 µs | median mean 1043.02; worst meanUs 1072.71; 3/3 misses | 6.12–7.26 |
| transitions/64/B32 | mean <950 µs | median mean 1616.09; worst meanUs 1633.43; 3/3 misses | 5.82–7.42 |
| tails/all64/1 | mean <950 µs | median mean 1047.45; worst meanUs 1071.49; 3/3 misses | 5.75–8.51 |
| eq/64/A32/0/0/96k | peak <1333.333 µs | median mean 790.79; worst peakUs 11658.59; 1/3 misses | 5.57–7.24 |
| eq/64/A32/4/3/os0 | mean <950 µs | median mean 951.42; worst meanUs 974.11; 2/3 misses | 4.90–7.03 |
| eq/64/A32/4/4/96k | peak <1333.333 µs | median mean 1029.85; worst peakUs 1353.50; 1/3 misses | 5.95–6.79 |
| eq/64/A32/4/4/os0 | mean <950 µs | median mean 932.32; worst meanUs 985.69; 1/3 misses | 5.95–6.79 |
| width/64/A32/1/96k | peak <1333.333 µs | median mean 788.03; worst peakUs 6604.20; 1/3 misses | 6.25–6.75 |
| transitions/64/A32/96k | peak <1333.333 µs | median mean 1591.95; worst peakUs 2275.96; 3/3 misses | 5.89–6.18 |
| eq/64/B32/4/3/os0 | mean <950 µs | median mean 952.96; worst meanUs 960.00; 2/3 misses | 5.45–7.19 |
| service/96000/64/same-type | peak <1333.333 µs | peak 2111.55 | 6.73–6.79 |
| service/96000/64/type-edit | peak <1333.333 µs | peak 2314.22 | 6.73–6.73 |
| service/96000/64/invalid-final | peak <1333.333 µs | peak 1762.38 | 6.73–6.73 |
| service/96000/64/maximum-small-maximum | peak <1333.333 µs | peak 1965.70 | 6.73–7.79 |
| prefix/32/64/512/0 | peak <900.000 µs and total <100 ms | peak 1067.55; total 16.55 ms | 7.05–7.05 |
| prefix/32/64/512/1 | peak <900.000 µs and total <100 ms | peak 1095.72; total 20.89 ms | 8.01–8.01 |
| prefix/32/8/4096/0 | peak <900.000 µs and total <100 ms | peak 1083.38; total 11.62 ms | 8.01–8.01 |
| prefix/32/8/4096/1 | peak <900.000 µs and total <100 ms | peak 1133.39; total 15.91 ms | 7.93–8.01 |
| prefix/32/64/0/0 | peak <900.000 µs and total <100 ms | peak 1237.38; total 19.02 ms | 7.93–7.93 |
| prefix/32/64/0/1 | peak <900.000 µs and total <100 ms | peak 1155.49; total 16.94 ms | 7.62–7.93 |
| preroll/16/48000/16 | peak <2000.000 µs | peak 3695.75 | 6.54–8.65 |
| preroll/16/48000/32 | peak <2000.000 µs | peak 27200.33 | 7.68–10.40 |
| preroll/16/96000/16 | peak <1000.000 µs | peak 1817.14 | 5.51–7.28 |
| preroll/16/96000/32 | peak <1000.000 µs | peak 2395.43 | 3.83–9.59 |
| preroll/32/48000/16 | peak <2000.000 µs | peak 70504.78 | 6.15–10.85 |
| preroll/32/48000/32 | peak <2000.000 µs | peak 5731.72 | 8.70–10.86 |
| preroll/32/96000/16 | peak <1000.000 µs | peak 16541.75 | 3.98–12.02 |
| preroll/32/96000/32 | peak <1000.000 µs | peak 17974.84 | 3.58–7.76 |

### Release validation and retained evidence

| Check | Result |
| --- | --- |
| `cargo test --release` | Pass: 424 tests across 33 test binaries; zero doc tests |
| `cargo clippy --all-targets --release -- -D warnings` | Pass |
| `cargo build --release --target wasm32-unknown-unknown` | Pass; production artifact reproduces the saved final Round 2 wasm exactly |
| Frozen reference inventory | All 126 retained fixture hashes unchanged |
| Source integrity | All captured Rust source and Cargo hashes unchanged throughout this completion |

Production wasm: **631,673 bytes**, SHA-256 **`0acc1830f44f8b4e6c5730dcb270211886f05bccb3bfc67ad03b24ba644b9379`**. Diagnostic wasm: `cb88b4ba12b724a3d8e401bff7ea75d18a5b620ecd7f467196a9a166270a05d4`. The native tests and clippy finished before timing; no correctness build/test workload overlapped the fresh measurements.

Validation logs and the original report snapshot are in `target/m18-round2-completion/`. Full raw data, including cold observations and scheduling peaks, remains in its `final/` subdirectory; the original interrupted files remain byte-identical in `original/` and their initial TMPDIR location. `tests/fixtures/m18/round2/completion-artifacts.json` inventories the saved campaign/check artifacts by SHA-256. No source DSP, reference PCM, callback budget or acceptance threshold was changed in this completion. No files outside `engine/` were edited and no commit was made.

Regenerate the compact final tables from the saved raw campaign:

```sh
TMPDIR="$HOME/.cache/dub-techno-sep/tmp" \
M18_RESULTS="$PWD/target/m18-round2-completion/final" \
python tests/m18-r2-report.py
```

Final completion uptime:

```text
02:29:30 up  3:28,  1 user,  load average: 5.05, 5.61, 6.50
```
