# Making tracks

What every track built in code needs, whatever its source. The skills in `.claude/skills/` build on this guide.

## The files

| File | Purpose |
| --- | --- |
| `tracks/KEY.ts` | The track, as a module that exports `make(): Song`. `tracks/iron-tide.ts` and `tracks/far-carrier.ts` are good models. |
| `tracks/_NAME.ts` | A version or sketch for a comparison. Git ignores it. Delete it when the user has chosen. |
| `tracks/samples/KEY.ts` | The hashes of a track's samples, written by the build. |
| `tracks/out/` | Song files, samples and listening pages. Git ignores it. |
| `web/public/demos/KEY.dubtracker.zip` | The finished set of a built-in demo. |

```sh
node tools/write-track.ts tracks/KEY.ts                                    # the song file, in tracks/out
node tools/analysis/checksong.ts tracks/out/KEY.dubtracker.json            # it plays to its end, and no voices run out
node tools/render.ts tracks/out/KEY.dubtracker.json -o /tmp/KEY.wav        # audio, from the real engine
node tools/analysis/demo-stem.ts tracks/KEY.ts line.wav 3 35 44            # channel 3 alone, order entries 35 to 43
node tools/build-demos.ts KEY                                              # a demo's samples, song and set
```

A track with samples also needs `node tools/instruments/build.ts tracks/KEY.ts` before these, and `DUB_SAMPLES=tracks/out/samples/KEY` set for them.

## How to write the module

- **Header comment:** the tempo, key and length, the sections by bar, and one line for each part that says what it is and why it is there.
- **One function or grid per part,** and named curves for the form, for example a value from 0 to 1 per bar that drives filters, density and echo together.
- **Song lanes** (`barLanes` in `web/src/model/songKit.ts`) for slow changes. They set a value at every bar, so playback can start anywhere. A lane wins over the fader.
- **Helpers:** take `put`, `fx`, `dbv`, `db`, `inRange` and `barLanes` from `songKit.ts`. Do not copy them.
- **Randomness:** seed it, so that the same module always gives the same song.
- **No recorded audio from other people's music,** not even one drum hit.

## What the engine offers

`spec/contract.json` has every parameter, with its range and a description.

- **Stab:** `unison` (2 to 8 oscillators over ±`detune`), `filterSweep` with its delay and time (opens or closes
  the filter), `filterRes`, and `noise` with `noiseGain` through the same filter.
- **Acid line:** a `stab` with one saw (`oscMix` 0, no `detune` or `spread`), high `filterRes`, a filter envelope that velocity opens further, slides between
  some notes, channel `drive`, and a synced LFO on the cutoff. The line in `tracks/iron-tide.ts` is an example.
- **Pitch:** the pitch envelope (`pitchStart`, `pitchEnd`, `pitchHold`, `pitchTime`) and `Nxx`
  slides.
- **Snare:** the rim `body`.
- **LFOs:** synced LFOs with volume and pitch targets.
- **Delay:** extra delay taps.
- **Pure tones:** the sub instrument played high.
- **Chords:** chord types (see `CHORDS` in `contract.gen.ts`). There is no dominant 7th type.
  For any other voicing, add a song chord (`song.chords[i] = { name, intervals }`) and select it
  with cell flag bit 1 (`FLAG_SONG_CHORD` in `model/songChords.ts`).
- **Effects:** up to four insert effects a channel (`channel.inserts[slot] = newInsert(type, {...})` from `model/inserts.ts`):
  - `eq`: extra bells, shelves, high-pass, low-pass and notch bands, for example to cut one harmonic of a sub.
  - `compressor`: `source` can be another channel, so a drone can make room for the kick.
  - `chorus`: widens a sound, or bends its pitch like worn tape in `vibrato` mode.
  - `crusher`: fewer bits and a lower sample rate. A little is enough: set `mix` low and listen.
- **Width:** channel `width` with `widthHz` and `widthTopHz` limits the added side to a band.
- **LFO shapes:** `sawDown`, `sawUp` and `square` as well as the smooth ones. A synced
  `sawDown` on volume gives a pulse that falls and resets every cycle.
- **Samplers:** beat-fitted loops that follow the tempo, and slices that can loop until the note ends.
- **Pattern lengths:** a pattern has an even number of rows, 2 to 64 (`rows`). A short one gives odd phrase lengths.

## Units and limits

- MIDI 60 is C4, so C5 is 72 and D6 is 86. Check octaves against your comments.
- A cell volume `v` has gain `(v/64)²`, so halving it costs 12 dB.
- `spec/contract.json` (`limits`) has the limits: 64 patterns, 128 order entries, 64 channels, 64 instruments, 64 sample slots, 64 song lanes and 32 voices.
  Aim for 24 voices at most, and leave the user room to add notes.
- A gate is one byte of ticks. At 12 ticks a step, a gate over 21 steps is cut short with no error, so use a note-off.

## Synth or sample

Decide this for each part, and write the choice in the module's header.

| The part | Use |
|---|---|
| Kick, sub, bass, pad, drone, dub chord, acid line, pluck, noise | A synth. It takes automation of its filter and pitch, and costs no sample memory. |
| A drum with a natural skin, wood or metal sound: snare, tom, hat, shaker, crash, claps | Try a recording when the synth version sounds weak or plain. |
| A real acoustic instrument that the track is about: piano, plucked bass, guitar, solo strings | A recording. A synth does not pass for one. |
| An acoustic sound in a dark electronic track | Offer a synth first. Recorded leads and strings often sound out of place there. |

Do not add samples because they are there. One recorded drum in a synth track can be enough (Cold Relay has 4 samples, all of one tom).
If you are not sure, make both, match their loudness and let the user choose by ear.

**Sources, in this order:**

1. `tools/instruments/recorded.ts`: CC0 recordings. `BANKS` has the pitched instruments, and functions such as `snareDrum`, `malletTom`,
   `closedHat`, `shakerStroke`, `claps` and `fullCrash` give the drums. A build fetches each file once, and needs `curl` and `ffmpeg`.
2. `tools/instruments/models.ts`: computed instruments, for sounds that no recording has, such as Iron Tide's metal.
3. The user's own files. Ask where they come from and whether they may be published before they go into a demo.

To add a library, check that its licence is CC0, fix its commit in `LIBRARIES`, and add it to `tools/instruments/README.md`.

**How to build with them** (`tracks/slack-water.ts` has a full kit, and `tracks/cold-relay.ts` a small one):

1. Write the song as usual in `compose()`, one instrument slot for each part.
2. Add a `kit()` that says how to make the sound of each sampled slot. Leave the synth slots out:

   ```ts
   const kit = (): Kit => ({
     [SNARE]: { name: "snare", drum: true, takes: 2, params: { gain: 1, release: 0.1 }, make: ({ take }) => snareDrum("center", 4, take, 0.6) },
     [PIANO]: { name: "piano", share: 2, params: { gain: 1, release: 0.3 }, make: ({ notes }) => played(BANKS.uprightSoft, notes.map((n) => [n]), 3) },
   });
   export const plan = () => planKit(compose(), "KEY", kit(), HASHES);
   export const make = (): Song => plan().song;
   ```

   `planKit` finds the notes and chords that each slot plays, plans a sample for each and points the song at samplers.
   `takes` alternates recordings of a repeated hit, `layers` adds loudness layers, `share` lets notes a few semitones apart use one sample,
   and `half` stores a dark sound in half the memory.
3. `HASHES` comes from `tracks/samples/KEY.ts`. For a new track, create it with `export const HASHES: Record<string, string> = {};`. The build fills it in.
4. Build the samples before the song file, and again after any change to the kit or to the notes of a sampled part:

   ```sh
   node tools/instruments/build.ts tracks/KEY.ts        # the WAVs, and their hashes
   node tools/write-track.ts tracks/KEY.ts              # the song file
   export DUB_SAMPLES=tracks/out/samples/KEY            # render.ts and the analysis tools need it
   node tools/pack-song.ts tracks/out/KEY.dubtracker.json --samples $DUB_SAMPLES -o KEY.dubtracker.zip
   ```

**What to watch:**

- **Limits:** 64 sample slots and 64 instruments, and each sample takes one of both. Every different chord is a sample of its own.
  The build prints how much of the app's sample memory the kit uses.
- **Levels:** the build gives every sample the same loudness, so set the part with the kit's `gain` and the fader. After you change a part from synth
  to sample or back, compare the two versions with `partlevels.ts`. Check the melody against its backing too.
- **Length:** a sample ends by itself, but a sustained synth does not. When you replace a sampled pad with a synth, add its note-offs.
  A gate is one byte of ticks: at 12 ticks a step, a gate over 21 steps is cut short with no error.
- **Room:** a recording can carry its own room. Keep the channel's reverb send low, or the strike disappears.
- **Low end:** after a change of kick sample, check that it does not cancel the sub.
- **Pitch:** check a recorded drum's ring against the key, and the lowest and highest notes of a bank by ear. Some library files are mislabelled.

## Checks on the sound

Do these on a full render before the user listens:

- **Voices and errors:** `checksong.ts` says OK.
- **Overload:** `tools/analysis/headroom.ts` shows how much the limiter takes off. The final peak hides it.
- **Low end:** render the kick and the sub alone and together. If the pair is quieter than the louder one, they cancel: move the bass a few milliseconds later (`micro`) or change its tune.
- **Sudden stops:** look for bars where nearly everything drops out at once. They sound like a fault. Keep a drone, an echo or a room going through a break.
- **Loudness:** compare LUFS with the other demos (`ffmpeg -i x.wav -af ebur128 -f null -`). They are near -12.
- **Change over time:** each section must differ from the last in something a listener notices, and no loop may run for 16 bars with nothing moving.

You cannot hear the result. Say what you measured, and never call a sound good. The user decides by ear.
