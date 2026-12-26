# Demo sets

## 41. New demos, and the old songs in their own repository (26 December 2026)

The five demos are now Slack Water, Glass Meridian, Last Platform, Cold Relay and Long Exposure. The eight earlier demos (Deep Station, Undertow, Low Drift, Halflight, Pale Harbour, Salt Lantern, Night Ferry and Salmon) and TPP 1 to 13 are in the dub-tracker-songs repository, each as its module and as a song file. Their plan files stay here, because the engine reports and the code refer to their sections.

### 41.1 How a demo works

- **Source:** `tracks/KEY.ts`, with the hashes of its samples in `tracks/samples/KEY.ts`.
- **Set:** `web/public/demos/KEY.dubtracker.zip` (§40). `tools/build-demos.ts` makes it. A test checks that the set holds the song that the module makes.
- **App:** the picker fetches a set when the user chooses it, adds its samples to the library and replaces the song. Undo brings the user's song back.

### 41.2 What replaced Deep Station

- **At start:** the app opens with an empty song (`web/src/model/starter.ts`) that keeps Deep Station's sounds, mix and macros. "New song" gives the same one.
- **Tests:** `web/src/model/testSong.ts` is Deep Station, for the tests only.
- **Factory presets:** the 142 presets that came from the old demos are now data in `web/src/model/factoryPresets.ts`, with the same ids, names and params.
- **Engine tests:** most read their fixtures from `engine/tests/fixtures/`, and do not need the old demos. `m16_compat` to `m19_compat`, and one test in `engine_m17_tests.rs`, read inputs from `$TMPDIR` that were made on one machine from earlier versions of this repository, so they fail where those files are missing. The scripts that made them (`m15-inputs.ts` and `*-freeze-inputs.mjs`) load the old demos through `demos.ts`. They no longer run on the current tree, and need the versions from before the history was replaced on 26 December 2026.

### 41.3 Five more demos (27 December 2026)

The picker also has Iron Tide, Far Carrier, Copper Rain, North Signal and Paper Moons, from 126 to 136 BPM. They work in the same way as the first five: a module in `tracks/`, hashes in `tracks/samples/` and a set of 4 to 17 MB in `web/public/demos/`. The header of each module describes its form and parts.
