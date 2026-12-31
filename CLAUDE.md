# Dubtracker

A keyboard-driven tracker for dub techno, drum and bass and techno. `engine/` is Rust compiled to WebAssembly, `web/` is the TypeScript app, `tracks/` holds the demo songs as code, and `tools/` renders, measures and compares. `README.md` has the setup.

## Commands

```sh
scripts/check.sh             # every check except the engine tests, about 2 minutes
scripts/check.sh --engine    # those and the engine tests, for any change in engine/ or to the contract
npm run dev                  # the app, at http://localhost:5317
npm run gen                  # after a change to spec/contract.json
node tools/build-demos.ts KEY
```

Plain `cargo test` stops at the first failing program, and needs release mode. Use `scripts/check.sh --engine`.

## Rules

- **The contract:** `spec/contract.json` is the source of truth for the song format and every parameter, and `spec/rules.md` has the rules it cannot express. Never edit `engine/src/contract.rs` or `web/src/contract.gen.ts` by hand.
- **Old songs must sound the same.** A change to the format needs a new version, a migration and a test with an older file.
- **Japanese:** every text in the app has a translation in `web/src/ui/i18n/`. Contract descriptions are keys there, so change both.
- **Demos:** change the module in `tracks/`, then rebuild its set and commit both. Never edit a set by hand.
- **Do not commit** recordings (`input/`), renders, or `tracks/out/`.
- **Text:** clear, plain British English.
- **Commit, push or merge** only when the user asks. `main` takes pull requests only.

## Changing the engine

Do this only when the user asks for it.

1. Before the change, render every demo and keep the WAVs. `DUB_WASM` pins a copy of the engine.
2. Make the change, with tests that fail without it.
3. Render the demos again. They must match byte for byte (`cmp`), unless the user agreed to a new sound.
4. Run `scripts/check.sh --engine`.

## Music

Read `docs/making-tracks.md` before you write or change a track. The skills in `.claude/skills/`:

| Skill | Use it to |
| --- | --- |
| `sketch-ideas` | make short, contrasting loops to choose from |
| `write-track` | write an original track from a brief |
| `track-from-reference` | model a track on a recording |
| `refine-track` | fix what the user says sounds wrong |
| `compare-versions` | make a listening page at matched loudness |
| `study-track` | explain how a sound or track works, with an example to play with |
| `ship-change` | check, open and merge pull requests |

Remember which version the user chose, and what they rejected and why, in your private memory. This repository is public, so do not write it here.
