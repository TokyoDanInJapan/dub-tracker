---
name: refine-track
description: "Improve an existing Dubtracker track or demo from listening feedback, such as \"weak at 1:14\", \"too happy\", \"the lead does not fit\" or \"make it darker\". Finds the part responsible, makes several different fixes, and lets the user choose by ear. Use for any complaint or wish about how a track sounds, except matching a reference recording (track-from-reference)."
---

# Refine a track

Read `docs/making-tracks.md` first, and your notes on what the user likes.

## 1. Find what they mean

- **A time** such as 2:38 is a bar: `bar = floor(seconds x BPM / 240) + 1`. List the parts that start or change within 2 bars of it, from the module's section comment and lanes.
- **Render the suspects alone** (`demo-stem.ts` with one channel) and look at each: level against the rest, length of the notes, frequency range and movement.
- **A word** is a clue to the cause. Check it before you act on it:

| They say | Look at |
| --- | --- |
| weak, thin | Level against the mix, no body from 150 to 500 Hz, notes too short, one static oscillator, or masked by another part |
| does not fit | The kind of sound (an acoustic lead over synths), its room, or its register |
| too happy | Major chords, a bright high melody, busy syncopation, or a fast answer to every phrase |
| boring, static | No change over 8 to 16 bars in filter, density, echo or rhythm |
| harsh | 2 to 5 kHz, resonance, drive, crusher mix |
| muddy | Several parts from 150 to 400 Hz, long reverb on low sounds |
| sudden stop | Several parts that end on the same step, with no tail or drone left |

- If two causes are possible, make a version for each. Ask only when you cannot tell which part they mean.

## 2. Make different fixes

Make 2 to 4 versions that solve it in different ways, for example:

1. the same part with a better sound
2. another kind of instrument for it
3. the part rewritten, or played less
4. the part removed: a weak part is sometimes not needed

When the complaint is about the whole track, make one version that keeps its identity and one bold rewrite. Do not lead with the cautious one by habit.

## 3. Check, then compare

- Check that nothing else changed: the other parts keep their levels, and `checksong.ts` says OK.
- Go through "Checks on the sound" in `docs/making-tracks.md`.
- Use the `compare-versions` skill to make the page.

## 4. Apply the choice

- Put the version into the module and update its header comment.
- For a demo, run `node tools/build-demos.ts KEY`, and update its description in `web/src/model/demos.ts` and `web/src/ui/i18n/ja-panels.ts` if it no longer fits.
- Run `scripts/check.sh`. Offer to commit, and use `ship-change` when the user agrees.
- If the user rejects every version, ask what was closest and what was wrong with it. After two rounds on one part, try another kind of sound or remove the part.
