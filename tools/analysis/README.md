# Reference-track analysis tools

These scripts measure a reference track (and our own renders) so a track can be modelled on it. The method, and the traps they help avoid, are in the `track-from-reference` skill
(`.claude/skills/track-from-reference/SKILL.md`). `plan/done/demo-undertow.md`,
`demo-low-drift.md` and `demo-halflight.md` record how they were used for three songs, which are now in the dub-tracker-songs repository.

## Setup

```sh
scripts/init.sh --analysis      # ffmpeg and numpy checks, uv, and the Demucs environment
```

Stem separation runs in its own environment (`~/.cache/dub-techno-sep`, or
`$DUBTRACKER_SEP_ENV`): PyTorch (CUDA when an NVIDIA GPU is present) and Demucs, about 7 GB. The
Python scripts here need only `python3` with numpy.

## Format and conventions

- Every script reads **22.05 kHz stereo float32 raw** files (`.f32`). `separate.sh` writes the
  mix and each stem in that format. For a single file:
  `ffmpeg -i in.m4a -ac 2 -ar 22050 -f f32le out.f32`.
- Run the Python scripts with `python3 -I`. Isolated mode stops a script's own folder shadowing
  standard modules.
- **Timing arguments:**
  - `BPM` is the measured tempo. `DOWN` is the time in seconds of a downbeat (bar 1 of the
    analysis).
  - Bar arguments count from that downbeat, from 1. Steps are 16ths of the bar, from 1.
  - In the comparison tools (`cmp2.py`, `arrdiff.py`, `stemcmp.py`, `chordcorr.py`), a `DOWN`
    may be written `T@B`: bar B is at T seconds. A render cut to start at bar 61 has `0@61`,
    and compares with the reference over the same bar numbers.
- **Per-step levels** (`grid16.py`, `hitgrid.py`, `bandfold.py`, `stepbands.py`) are measured
  from each step's start: the peak, or the energy, in a short window just after it. A frame at a
  fixed offset in the step reads short hits 10 to 15 dB low, and a frame late in the step reads
  the next step's attack.
- **Our own renders:** `demo-stem.ts` writes and renders our track in one go, as `.f32`:
  - The whole song: `node tools/analysis/demo-stem.ts tracks/out/KEY.dubtracker.json x.f32 all`
    (a demo: `... KEY x.f32 all`). Its downbeat is 0.
  - One part, exactly: give its channels, for example `... x.f32 0,1,2,3`.
  - A cut of order entries, for a quick test (5 to 8 s for a few sections): `... all 15 30`.
    Bar 1 of the cut is the first bar of entry 15 (song bar 61 with 4-bar entries), so its
    `DOWN` is `0@61`. Song lanes keep their values at the cut. A plain cut starts silent: notes
    struck before it, decays and delay and reverb tails are lost. `--chase` renders from the
    song's start and keeps the audio from the cut, so it is exact, at the cost of rendering the
    entries before it.
  - A variant: `--patch '{"inst":{"2":{"decay":0.1}},"ch":{"1":{"volume":0.5}},"g":{...}}'`
    changes params by key, without editing the track.
  - It renders with the same engine as `tools/render.ts`, so set `DUB_WASM` to pin it.

- **REF.json:** `sectionscore.py`, `wherediff.py`, `bandblocks.py`, `hitcmp.py`, `lowend.py` and `fitsound.ts` take one
  file that describes the reference, in place of `BPM DOWN` and paths:

  ```json
  { "bpm": 174.0, "downs": [[1, 0.4317]], "bars": 216, "stems": "../../stems/KEY",
    "sections": [["intro", 1, 16], ["drop 1", 49, 80]] }
  ```

  `downs` holds the first bar a grid applies to, and the time of **bar 1** on that grid. Add a second pair when the
  recording jumps. `stems` is the output folder of `separate.sh`, relative to the file. Without it, they are read from
  `~/.cache/dub-techno-sep/stems/`, in the folder with the same name as REF.json's.
- **Order entries:** the engine tools (`headroom.ts`, `voices.ts`) take `FROM TO` as in `demo-stem.ts`: TO is not included.
- **Heavy jobs:** when several agents or jobs run at once, start each render through `slot.sh`.

## Preparing

| Script | Usage | What it gives |
| --- | --- | --- |
| `separate.sh` | `separate.sh INPUT OUTDIR [htdemucs_ft\|htdemucs_6s]` | `mix.f32`, plus a `.wav` and `.f32` per stem: drums, bass, other (chords and melody) and vocals |
| `separate.py` | `separate.py MODEL INPUT OUTDIR` (with the environment's python) | The separation itself. `separate.sh` calls it |
| `demo-stem.ts` | `node tools/analysis/demo-stem.ts SONG OUT CHANNELS\|all [FROM TO] [--patch JSON] [--chase] [--tail S]` | A song (demo key, `tracks/<key>.ts` module or `.json` file) with all but some channels muted, optionally cut to order entries FROM to TO (TO not included, so `4 8` gives entries 4 to 7) and patched. A plain cut starts silent. `--chase` renders from the song's start and keeps the audio from FROM, so held notes, gates and tails are exact. `OUT.json` writes the song, and `OUT.f32` also renders it for these tools |
| `fullrender.sh` | `fullrender.sh SONG OUT.f32 [CHANNELS]` | The whole song as `.f32` in about 30 s, rendered as 3 cuts at once. It freezes the song first. Held notes and tails are lost at the 2 joins |
| `slot.sh` | `slot.sh COMMAND...` | Runs a command in one of 4 shared slots at low priority, and waits while all are taken |

## Tempo, grid and structure

| Script | Usage | What it gives |
| --- | --- | --- |
| `bpmguess.py` | `bpmguess.py PATH T0 T1` | A first tempo for `fold.py`, from onset autocorrelation in three bands |
| `fold.py` | `fold.py PATH BPM0 T0 T1` | A refined tempo near `BPM0`, and onsets and levels per band folded over the bar |
| `down.py` | `down.py PATH BPM T0 T1` | The beat phase: where the downbeat falls |
| `structure.py` | `structure.py PATH BPM` | Per 8 bars: band levels, side/mid, chord chroma and bass chroma |
| `arr.py` | `arr.py PATH BPM DOWN N` | The arrangement: band levels and side/mid per N bars |
| `notelvl.py` | `notelvl.py PATH BPM DOWN N LO_MIDI HI_MIDI [TUNE=0] [BAR0 BAR1]` | Each semitone's level per N bars, to follow held pitches over a song |
| `grid16.py` | `grid16.py PATH BPM DOWN T0 T1` | Per 16th, folded: onsets and levels of kick, bass, chord, presence and hat bands |
| `hitgrid.py` | `hitgrid.py PATH BPM DOWN BAR0 BAR1 LO HI [DIV=16] [digits\|db\|json] [LEN_MS=60] [N=1024]` | One band's level at each 16th (or each beat, DIV 4), one row per bar. `json` gives per-bar strings to encode measured events |
| `stepbands.py` | `stepbands.py PATH BPM DOWN BAR0 BAR1 [LEN_MS=80] [FMIN=40] [FMAX=10000] [rel\|abs\|sm\|lr]` | Third-octave levels of the first LEN_MS after each 16th, folded: which part hits where, and per-step targets. `sm` gives side/mid and `lr` left minus right |
| `bandfold.py` | `bandfold.py PATH BPM DOWN REPS BARS LO HI` | One band's level per 16th, folded over a BARS period |
| `envfold.py` | `envfold.py PATH BPM DOWN BAR0 BAR1 LO HI` | One band's level per 1/32 over 2 bars: sustained, pumped or struck |

## Pitch and harmony

| Script | Usage | What it gives |
| --- | --- | --- |
| `repet.py` | `repet.py PATH BPM DOWN REPS LO HI stab\|melody` | Separation by repetition on the 16th grid, over REPS 8-bar repeats (cut to those that fit). `stab` gives the 2-bar layer minus the bed; `melody` gives the 8-bar fold minus the 2-bar layer. Best on the **other** stem |
| `seq16.py` | `seq16.py PATH BPM DOWN T0 T1 BARS LO_MIDI HI_MIDI [TOP]` | The strongest notes per 16th, harmonic-summed and bed-subtracted, folded over BARS |
| `seqmap.py` | `seqmap.py PATH BPM DOWN BLOCK PERIOD LO_MIDI HI_MIDI` | The strongest note per 16th in each block, to see where a sequence changes |
| `hitpeaks.py` | `hitpeaks.py PATH BPM DOWN REPS BARS LO HI BAR:STEP ...` | The notes in a hit (bed-subtracted peaks with cents) |
| `notegrid.py` | `notegrid.py PATH BPM DOWN BAR0 BAR1 LO_MIDI HI_MIDI [DIV=16] [N=2048] [GATE=20]` | The strongest note at each 16th, one row per bar, to see where a line varies |
| `peaks.py` | `peaks.py PATH BPM DOWN BAR0 BAR1 LO HI [STEPS=all] [LEN=1] [N=16384] [TOP=20]` | Spectral peaks with cents over a bar range, or only at chosen steps (run once per hit step) |
| `partials.py` | `partials.py PATH BPM DOWN BAR0 BAR1 MIDI STEPS [LEN=1]` | A note's partials at 0.5x to 6x, relative to the fundamental: sub-octaves, fifths, and harmonics that read as chord tones |
| `chordfold.py` | `chordfold.py PATH BPM DOWN BAR0 BAR1 STEPS` | Absolute energy per semitone (B3 to G5) at chosen steps over 2 bars |
| `narrow.py` | `narrow.py PATH BPM DOWN T0 T1 "NAME=HZ,..."` | Energy per 16th at chosen frequencies |
| `steppeaks.py` | `steppeaks.py PATH BPM DOWN BAR0 BAR1 LEN STEPS LO HI` | Precise peaks (with cents) at chosen steps |
| `cleanline.py` | `cleanline.py PATH BPM DOWN REPS BARS LO HI [SUB]` | A bed-subtracted line with cents, several readings per 16th |
| `structure.py`, `chordcorr.py` | see their tables | Chroma, and a harmony score |

## Sounds

| Script | Usage | What it gives |
| --- | --- | --- |
| `env.py` | `env.py PATH BPM DOWN BAR0 BAR1` | Attack and decay (6, 12 and 20 dB) of kick, bass, snare, mids and hats |
| `bandenv.py` | `bandenv.py PATH BPM DOWN BAR0 BAR1 LO HI STEPS [DUR_MS=480] [N=1024] [HOP_MS=10]` | Any band's envelope after chosen steps, with centred frames, and its times to fall 3 to 30 dB |
| `contour.py` | `contour.py PATH BPM DOWN BAR0 BAR1 LO HI STEPS [N]` | The median pitch and level contour after hits: slides and sweeps |
| `mprobe.py` | `mprobe.py PATH BPM DOWN REPS BAR:STEP:MIDI ...` | A melody note's pitch contour (vibrato, bends), decay and harmonics, bed-subtracted |
| `ptrack.py` | `ptrack.py PATH T0 T1 LO HI [N]` | A raw pitch track of the strongest peak |
| `kickbright.py` | `kickbright.py DRUMS.f32 BPM DOWN BAR0 BAR1` | The kick's spectrum relative to 40 to 120 Hz. Run it on a **drums** stem |
| `specpair.py` | `specpair.py OUT.png BPM BAR0 NBARS FMIN FMAX N PATH DOWN [PATH DOWN ...]` | Linear spectrograms of the same bars, stacked: the reference above our exact render. Do this first. It shows whether a part is the same kind of sound |
| `combscan.py` | `combscan.py PATH BPM DOWN BAR0 BAR1 [F0LO F0HI LO HI LEN]` | The low note that best explains each 16th's upper harmonics: finds a filtered or high-passed mono line. BAR1 is included |
| `hittrack.py` | `hittrack.py PATH BPM DOWN BARS STEP F0LO F0HI [OFFS_MS] [WIN_MS] [NH]` | One hit over time: pitch, each harmonic's level and the floor between them, and a test of one voice against a chord |
| `repeathit.py` | `repeathit.py PATH BPM DOWN BARS STEPS [LEN_MS]` | Whether a hit is the same in every bar (so that averaging bars is safe) |
| `noisefloor.py` | `noisefloor.py PATH BPM DOWN PCT BARS [BARS ...]` | The steady noise per third octave and section (a percentile of 46 ms frames) |
| `specpng.py` | `specpng.py PATH OUT.png T0 DUR BPM [FMIN FMAX N]` | A log-frequency spectrogram with 16th gridlines, to look at. Frames are centred, so events sit on their gridlines |
| `hitcmp.py` | `hitcmp.py REF.json STEM RENDER.f32 BAR0 LO HI BAR:STEP,... [OFFSET] [N]` | The same hits in the reference and in ours: partials with cents, envelope per 15 ms and centroid |
| `fitsound.ts` | `node tools/analysis/fitsound.ts REF.json SONG SPEC.json [EVALS]` | Suggests instrument and channel params that bring a sound closer to its stem, by rendering it many times. The file's header describes SPEC.json |

## Checking a finished song

These run the real engine, and set `DUB_WASM` to pin it. They need no reference.

| Script | Usage | What it gives |
| --- | --- | --- |
| `checksong.ts` | `node tools/analysis/checksong.ts SONG` | Whether saving changes anything, the most voices per order entry, voice overflow, and that the song plays to its end. Exit 1 on a problem |
| `headroom.ts` | `node tools/analysis/headroom.ts SONG FROM TO [CHANNELS]` | Per 16th: the peak before the drive and limiter, and how many dB they take off. The final peak hides an overload, because the limiter always holds it down |
| `partlevels.ts` | `node tools/analysis/partlevels.ts OLD NEW [CHANNELS]` | Every part alone in two versions of a song: level, crest and energy per band, and the fader change that makes the levels equal. For songs with samples, set `DUB_SAMPLES` to their folder |
| `voices.ts` | `node tools/analysis/voices.ts SONG FROM TO` | The voices each channel holds at each 16th, to see what to gate |

## Comparing a render with the reference

| Script | Usage | What it gives |
| --- | --- | --- |
| `sectionscore.py` | `sectionscore.py REF.json OLD.f32 NEW.f32` | Error in dB and correlation per section, for each render: whether a pass made any section worse |
| `wherediff.py` | `wherediff.py REF.json BAR0 BAR1 RENDER.f32 ...` | The bands and the 16th steps that a section's error comes from |
| `bandblocks.py` | `bandblocks.py REF.json RENDER.f32 [BLOCK] [STEM] [BAR0]` | Six bands per block of bars, ours minus the reference with no offset taken out, and the side/mid of both |
| `lowend.py` | `lowend.py REF.json RENDER.f32` | The bars whose low end drops out after the downbeat, often because the kick and sub cancel |
| `cmp2.py` | `cmp2.py REF DEMO REF_BPM REF_DOWN DEMO_BPM DEMO_DOWN BAR0 BAR1 [--fine]` | RMS, crest, centroid, power shares, side/mid and third-octave differences. `--fine` prints the third octaves to 0.1 dB |
| `contourcmp.py` | `contourcmp.py REF REF_DOWN OURS OUR_DOWN BPM BARS [BANDS] [GAIN]` | Per band, how well our level follows the reference's half step by half step: bias, spread and correlation. It catches a held part where the reference has short hits, which third octaves cannot |
| `lagcorr.py` | `lagcorr.py REF REF_BPM REF_DOWN OURS OUR_BPM OUR_DOWN BAR0 BAR1 BLOCK [LO HI]` | Per block of bars, the per-beat chroma correlation of the reference's bar b with ours at bar b+k, for k from -4 to 4 (`LAGS` sets the range). A best lag other than 0 means a chord cycle is shifted. A 2-bar fold (`repet.py`) cannot see a 2-bar shift of a 4-bar cycle |
| `arrdiff.py` | `arrdiff.py REF REF_DOWN OURS OUR_DOWN BPM N [BAR0 BAR1 [band\|none]]` | Per N bars, six mix bands, ours minus the reference after one offset: missing sections, fades and parts at a glance |
| `stemcmp.py` | `stemcmp.py REFDIR REF_DOWN OURDIR OUR_DOWN BPM BAR0 BAR1 NAME=REFSTEM:OURSTEM[+OURSTEM] ...` | Each stem's band levels relative to its own mix, the reference's separated stems against our exact channel renders: which part a mix gap belongs to |
| `chordcorr.py` | `chordcorr.py REF REF_BPM REF_DOWN DEMO DEMO_BPM DEMO_DOWN BAR0 BAR1 [PERIOD]` | A harmony pattern score (r). Use it on **other** stems of both. It is a coarse guide, and the bar-by-bar `repet.py` reading is the real check |
| `bandlvl.py` | `bandlvl.py PATH BPM DOWN BAR0 BAR1 [LO HI]` | A band's share of the total per 8 bars, for level matching over a song |
