# Dubtracker

Dubtracker is a keyboard-driven tracker for dub techno, drum and bass, techno and other electronic music, in the tradition of ProTracker.
A Rust audio engine compiled to WebAssembly runs in an AudioWorklet. Generators suggest
rhythms and chord progressions as ghost cells, which you accept or reject.

**Try it at [dubtracker.hebberd.com](https://dubtracker.hebberd.com).**

## Quick start

```sh
scripts/init.sh    # install the prerequisites and build the engine
npm run dev        # build the engine, then serve http://localhost:5317
```

The init script installs or checks the following:

- Rust, with the `wasm32-unknown-unknown` target, rustfmt and clippy. If Rust is missing, the
  script uses mise when it is available, or offers to install rustup.
- Node 22.18 or later. If Node is missing or too old, the script installs the LTS release with
  mise. Without mise, it stops and tells you where to get Node.
- The npm packages, from `package-lock.json`.
- Playwright's Chromium, for the smoke test. Skip it with `--no-browser`.

Add `--test` to run the full test suite at the end, and `--yes` to install rustup without a
prompt. You can run the script again at any time.

`--analysis` also installs the reference-track tools. These are Demucs stem separation and
PyTorch, about 7 GB, in `~/.cache/dub-techno-sep`, with CUDA when an NVIDIA GPU is present. The
script checks for ffmpeg and numpy, and installs uv if it is missing (it asks first). Only
modelling a track on a recording needs these. See `tools/analysis/README.md`, the
`track-from-reference` skill in `.claude/skills/`, and the `track-from-reference` workflow in
`.claude/workflows/`.

The app opens with an empty song. To hear one, open the **Song** tab, choose a demo and press Space. Each demo is a set of up to 23 MB, and the app fetches it when you choose it. To link to a demo, add its key to the address, for example `?demo=slack-water`. The keys are the names of the sets in `web/public/demos/`. The song kept in the browser is not replaced until you edit the demo. The **Keys** tab lists every shortcut.

On a phone or a small tablet, the app changes to a layout for touch. The panels open from the bar at the bottom, and a touch keyboard writes the notes. In **Perform** mode, a button for each channel holds a delay throw.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Build the engine and start the dev server |
| `npm run build` | Check the contract, build the engine and the production app into `dist/` |
| `npm test` | Contract check, Rust tests, TypeScript unit and integration tests |
| `npm run render -- --demo=slack-water -o demo.wav` | Render a song offline with the real engine |
| `node tools/build-demos.ts [KEY...]` | Build the demo sets again from their modules in `tracks/` |
| `node tools/smoke.ts` | Browser smoke test of the production build (needs `npm run build`) |
| `node tools/smoke-phone.ts` | The same for the phone layout, with touch |
| `scripts/check.sh [--engine]` | Run every check at once, and with `--engine` the engine's too |
| `node tools/compare.ts SPEC.json` | Make a listening page that compares versions at the same loudness |
| `npm run gen` | Regenerate `engine/src/contract.rs` and `web/src/contract.gen.ts` |

## Checks before merging

`main` only accepts changes that pass CI (`.github/workflows/ci.yml`). Push a branch and open a pull request. When the **CI passed** check is green, you can merge it.

CI leaves out the browser smoke test and five engine tests that need input files from outside the repository. It runs the speed tests of the engine and the loudness meter for information only.

## Deploy to Cloudflare

The app is a static site at [dubtracker.hebberd.com](https://dubtracker.hebberd.com). Cloudflare Workers serves the files, and there is no server code. After a push to `main` passes the checks, CI publishes the app that it built.

- `deploy/wrangler.jsonc` holds the settings, with the address of the site. For your own copy, change `name` and `routes`.
- `web/public/_headers` holds the HTTP headers.
- `scripts/build-site.sh` installs the right Rust and builds the app.

CI needs two secrets in the GitHub environment `production`: `CLOUDFLARE_API_TOKEN`, from Cloudflare's **Edit Cloudflare Workers** template, and `CLOUDFLARE_ACCOUNT_ID`.

Cloudflare accepts files of up to 25 MiB, so a demo set must stay below that.

## How it fits together

- `spec/contract.json` is the single source of truth for the engine interface: the binary
  song format, param ids and ranges, effect commands, chords and status words.
  `npm run gen` generates the Rust and TypeScript constants from it.
- `spec/rules.md` has the rules that the contract cannot express: timing, scheduling, notes, parameters and routing.
- `engine/` is the Rust engine: sequencer, voices, tape delay, reverb and sidechain.
- `web/` is the TypeScript app: song model, encoder, AudioWorklet bridge, canvas grid
  editor, panels and generators. `web/src/app/app.ts` holds the state, with one file beside it for each
  area (undo, block edits, structure, solo, macros, chords and presets). Each side panel is a file in
  `web/src/ui/panels/`.
- `tracks/` holds the demo songs as code, on the helpers in `web/src/model/songKit.ts`. `tools/instruments/` models their samples,
  and `web/public/demos/` holds the finished sets.
- `docs/making-tracks.md` is the guide to writing a track in code. The skills in `.claude/skills/` use it to sketch, write, refine, compare and study tracks with Claude Code.
- `tools/` holds the Node offline renderer and the integration and smoke tests.

## Pattern cells

```
C-4 05 48 m9 50 S80 T00
│   │  │  │  │  │   └─ effect 2
│   │  │  │  │  └───── effect 1 (command letter + hex param)
│   │  │  │  └──────── probability % (·· = always)
│   │  │  └─────────── chord (stab instrument)
│   │  └────────────── volume 0-64
│   └───────────────── instrument 1-64 (·· = keep the channel's current one)
└───────────────────── note (OFF = note off)
```

Each cell also has a micro-timing offset, a pass condition ("play on pass A of B") and
a lock flag. Edit them in the **Cell** panel. A small dot before the note shows a micro
offset or a condition. A red bar shows a lock.

The dub commands are the core of the sound:

| Command | Effect |
| --- | --- |
| `Sxx` / `Rxx` | Channel delay / reverb send |
| `Txx` | Throw: this hit also feeds the delay (`T00` = full) |
| `Fxx` / `Jxx` / `Hxx` | Delay feedback / feedback tone / time division |
| `Cxx` / `Qxx` / `Lxy` | Channel cutoff / resonance / cutoff slide |
| `Xxy` / `Gxx` / `Dxx` / `Exx` | Ratchet / gate / delay by ticks / envelope scale |
| `Pxx` / `Vxx` / `Kxx` / `Wxx` | Pan / channel volume / reverb decay / tape wow |

## Pattern length

A pattern plays up to 64 steps. Set **Pattern length**, below the order list, to any even number
from 2 to 64, for example 48 for a 3-bar cycle. A new pattern takes the length of the one you
are on. Notes past the end stay in the pattern, silent, until you make it longer again. Stop
playback to change a length.

## Live performance

Press `` ` `` for perform mode, then hold 1 to 8 to throw a channel into the delay. With
**Rec** on, throws are written into the fx2 column while the song plays.

The **Perform** panel has large controls for the sends, cutoffs and dub bus. A move there
overrides the song until you lift the pointer. **Latch** keeps every override until you press
**Release all**. The live counter in the top bar shows how many overrides are active.

## Automation

Each pattern has up to 8 automation lanes, one param each. A lane has a point on any row it
needs, and it either steps between points or ramps smoothly. Enum params, such as the delay
division, always step.

- Draw lanes in the **Automation** panel. Drag to draw, and Alt-drag to erase.
- With **Rec** on during playback, every live move writes a point into the lane for that
  param, in the pattern you can hear. The lane is created if it does not exist.
- Automation sets the same layer as the effect commands. A live move overrides both.

## MIDI

A MIDI controller works with a fixed mapping:

- CC 1 to 8 set the channel delay sends.
- CC 9 sets the delay feedback.
- CC 10 to 17 set the channel cutoffs.
- Notes preview on the cursor channel.

To map a CC yourself, press **Learn** in the Perform panel, click a control, then move the
CC. Your own mappings replace the fixed ones and stay in the browser. While recording, a MIDI
move releases 400 ms after the knob stops, so the recorded automation plays from there.

## Samples

The sampler instrument plays one-shots and loops. Samples stay in your browser, and a song
file (JSON) stores only a reference to each one (its file name and a hash of its contents).
Audio stays out of git, except the modelled samples in the demo sets.

To move or share a song with its samples, press **Save with samples** in the **Song** tab. It
writes one `.dubtracker.zip` file, and **Load song** opens it and adds the samples to your
library. `node tools/pack-song.ts SONG.json --samples DIR` makes the same file.

1. Open the **Samples** tab and press **Import files** or **Import folder**. The app reads WAV
   at its own sample rate, and other formats through the browser.
2. Press **Use** next to a sample. It goes into a free sample slot, and a new sampler instrument
   is set up for it. The app reads hints from the file name: `_F_` sets the root note, and
   `_110bpm` turns a loop of whole bars into a synced loop.
3. Type notes with that instrument. A one-shot follows the note's pitch. A synced loop lasts
   exactly its number of beats at the song tempo. It is repitched to fit, so its key moves
   when the tempo differs from the loop's own.

The sampler's settings are in the **Instruments** tab: region start and end, reverse, loop
mode and points, sync to beats, which follows the tempo, slices (a note picks a slice, which can loop) and a filter.

To build a song from a local sample pack and render it without the browser:

```sh
node tools/make-sample-song.ts input/samples          # writes input/deep-station-samples.dubtracker.json
node tools/render.ts input/deep-station-samples.dubtracker.json --samples input/samples -o samples.wav
```

## Generators

Generators write ghost cells. Press Enter to accept them and Backspace to reject them. Locked
cells never change.

- **Euclid** and **Chord walker** write rhythms and progressions.
- **Density** thins or fills hits towards a target, and can humanise volume and timing.
- **Mutate** rotates, reverses or swaps hits in a selection.
- **Dub moves** sprinkle throws, send swells and feedback swells into free effect slots.
- **Variations** runs a generator 4 times with different seeds. Alt+1 to Alt+4 auditions a
  candidate while the song plays.

## Licence

Dubtracker and its demo songs are by Daniel Hebberd.

The code is under the [MIT License](LICENSE).

The demo songs, in `tracks/` and `web/public/demos/`, are under [CC BY-NC 4.0](tracks/LICENSE): you can share and change them if you credit Daniel Hebberd, but not for commercial use. The acoustic recordings inside them are CC0, from the libraries that `tools/instruments/README.md` lists.
