# Dubtracker plan

Dubtracker is a keyboard-driven tracker for dub techno, drum and bass, techno and other electronic music. A Rust audio engine compiled to
WebAssembly runs in an AudioWorklet. A TypeScript UI edits patterns and runs generators that
suggest material for the user to accept or reject.

`spec/contract.json` holds the machine-readable contract. The plan holds the rules that the JSON
cannot express. If the two disagree, fix the disagreement before you write code.

## How the plan is kept

- **Done:** `plan/done/` records implemented work, one file per milestone or demo. Each file holds
  the frozen spec and the status as built, with the figures measured at the time.
- **Pending:** `plan/pending/` holds what is not yet done. `open-items.md` is the current list.
  A draft spec for a new milestone goes in its own file there, and moves to `plan/done/` when
  it is merged. A check that is still to do then stays in `open-items.md`.
- **Section numbers** are kept from the original single `PLAN.md`. Code comments and engine
  reports refer to them (for example §21.2), so never renumber a section. New sections continue
  from §42.

## Where each section is

| File | Sections |
| --- | --- |
| `plan/done/foundations.md` | 1 to 13 |
| `plan/done/mvp-and-m6.md` | 14, 15 to 15.3, 16 |
| `plan/done/fidelity-phase1.md` | 17 to 17.5 |
| `plan/done/m7-sampler.md` | 18 to 18.5 |
| `plan/done/m8-mix.md` | 19 to 19.14 |
| `plan/done/m9-performance.md` | 20 to 20.3, 20.6 to 20.11, 20.13, 20.15 to 20.19, 20.23 |
| `plan/done/demo-undertow.md` | 20.5, 20.12, 20.14, 20.21, 20.22, 20.24 to 20.29 |
| `plan/done/demo-low-drift.md` | 20.20, 21.4 to 21.12 |
| `plan/done/m10-sound-shaping.md` | 21 to 21.3 |
| `plan/done/m11-drum-skins.md` | 22 to 22.3 |
| `plan/done/demo-halflight.md` | 23 to 23.10 |
| `plan/done/m12-halflight-engine.md` | 24 to 24.3 |
| `plan/pending/open-items.md` | 25 |
| `plan/done/m13-kick-tail-sub-drive.md` | 26 (built, CPU gates pending) |
| `plan/done/m14-width-knock-lanes.md` | 27 to 27.5 (accepted with exceptions, quiet-machine run pending) |
| `plan/done/demo-pale-harbour.md` | 28 to 28.7 |
| `plan/done/m15-sub-drive-bias.md` | 29 to 29.4 (accepted, CPU check pending) |
| `plan/done/m16-64-channels.md` | 30 to 30.4 (accepted with exceptions, quiet-machine run pending) |
| `plan/done/demo-salt-lantern.md` | 31 to 31.11 |
| `plan/done/m17-eq-q-chord-rim-chase.md` | 32 to 32.4 (accepted, CPU check pending) |
| `plan/done/m18-channel-effects.md` | 33 to 33.6 (accepted, CPU check pending) |
| `plan/done/m19-64-instruments.md` | 34 to 34.4 (accepted with exceptions, CPU check pending) |
| `plan/done/m20-stab-unison-sweep.md` | 35 to 35.3 (accepted, CPU check pending) |
| `plan/done/ui-fidelity.md` | 36 to 36.8 |
| `plan/done/demo-night-ferry.md` | 37 to 37.5 |
| `plan/done/refactor-december.md` | 38 to 38.3 |
| `plan/done/demo-salmon.md` | 39 to 39.3 |
| `plan/done/song-sets.md` | 40 to 40.2 |
| `plan/done/demo-sets.md` | 41 to 41.2 |
