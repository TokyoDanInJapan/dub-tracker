# Instruments for the demo tracks

Samples of acoustic instruments, from two sources: models, which compute the sound from how the real instrument works, and public-domain recordings. Slack Water, Glass Meridian,
Long Exposure and Cold Relay use recordings, and Iron Tide uses models. The other demos have no samples: they use only the app's synths.
The skill `.claude/skills/track-from-reference` says when to choose a sample and when a synth.

- `models.ts`: piano, electric piano, marimba, vibraphone, kalimba, glass, bell, guitars, harp, double bass, bowed strings, wind, and drums.
- `recorded.ts`: an upright and a grand piano, violins, violas, cellos, a solo violin, a double bass, a harp, a flute, a clarinet, a French horn, a marimba, a vibraphone, a nylon and an electric guitar, hand chimes, wine glasses, claps, a drum kit, a cymbal roll and a shaker, from CC0 libraries (VCSL, VSCO 2 Community Edition, Big Rusty Drums, Virtuosity Drums, FreePats Spanish Classical Guitar and Black And Green Guitars).
  A build fetches each file the first time it needs it, at a fixed commit, into `~/.cache/dub-tracker/recordings`. It needs `curl` and `ffmpeg`. Another version of ffmpeg can change the hashes.
- `dsp.ts`: decaying tones, filters, rooms, tape drift, and the WAV writer. All random numbers are seeded, so a build is repeatable.
- `kit.ts`: `planKit()` takes a song written for synth instruments and a kit (how to make the sound for each instrument slot). It finds the notes and
  chords that each slot plays, plans a sample for each, and points the song at sampler instruments.
- `build.ts`: makes the samples of a track and records their hashes. It gives every sample of an instrument the same loudness, so a kit's `gain` sets the level of
  the part, and it stores sounds marked `half` at half the sample rate (for dark sounds, half the memory).

```sh
node tools/instruments/build.ts tracks/slack-water.ts     # WAVs in tracks/out/samples/slack-water, hashes in tracks/samples/slack-water.ts
node tools/write-track.ts tracks/slack-water.ts           # the song file, in tracks/out
DUB_SAMPLES=tracks/out/samples node tools/render.ts tracks/out/slack-water.dubtracker.json -o slack-water.wav
```

To open such a song in the app, pack it with its samples and press **Load song** in the **Song** tab:

```sh
node tools/pack-song.ts tracks/out/slack-water.dubtracker.json --samples tracks/out/samples/slack-water
```

`tools/analysis/partlevels.ts` compares two versions of a song part by part, to set levels after a change of instruments. The analysis tools find the samples
through `DUB_SAMPLES`.

A room's `wet` is its level against the dry sound in dB. Struck and plucked notes need it well under 0, or the room hides the strike. A kick's `fall` sets how its
wave meets a held bass: after a change to either, check that no kick and bass note cancel.

After a change in `models.ts` or `dsp.ts`, build and write every track that uses them again: the hashes change.
