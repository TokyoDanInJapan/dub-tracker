---
name: write-track
description: "Write an original Dubtracker track in code from a brief: a mood, a genre, reference artists, a tempo or a chosen sketch. Plans the form, writes the parts and the slow movement, checks the mix, and gives the user a render to judge. Use when the user asks for a new track, a new demo or a full rewrite of one that is not modelled on a specific recording (for that, use track-from-reference)."
---

# Write a track

Read `docs/making-tracks.md` first, and your notes on what the user likes.

## 1. Agree the brief

Settle the mood, tempo, length and what the track is for. Take the rest from the user's notes. If they gave artists, write down 3 to 5 techniques that those artists use, in general terms, such as "one chord for six minutes, with only the filter moving". Use the techniques. Never copy a tune, riff or sample.

If the brief is open, use `sketch-ideas` first, and let the user pick a loop.

## 2. Choose one idea

Write one sentence that says what makes this track different from the others in `tracks/`. Iron Tide: "iron struck every 5 and 7 steps against a straight kick, which meet every 35 bars". Read the headers of the other modules, so that you do not repeat a tempo, key and idea.

The idea must give the form: what grows, what meets and what is taken away.

## 3. Plan the form

Write the section list with bar numbers in the header before any notes. For each section, name what enters, what leaves and what changes slowly. Dub techno and deep drum and bass need few events and constant movement:

- **Few parts:** 8 to 14, each with its own register and rhythm.
- **Cycles:** give some parts a cycle of 3, 5, 6 or 7 steps, or a phrase of an odd number of bars, so the loop does not repeat exactly.
- **Slow curves:** let one or two curves per bar drive filter, density, echo feedback and level together.
- **Contrast:** at least one section must take away the kick or the bass, with something still sounding.

## 4. Build in this order

1. Kick, sub and their relation. Check that they do not cancel.
2. The main idea, on its own over the kick. If it does not hold for 32 bars, change it before you add anything.
3. The space: delay, reverb and a bed of noise or drone.
4. Drums, then the small events: throws, fills and one-off sounds.
5. The curves over the whole song.

Render after each step, and measure. For each part, note in the header what kind of sound it is.

## 5. Review

- Go through "Checks on the sound" in the guide.
- Then have a fresh agent, or another model if the user allows it, review the module and the measurements without your own opinion. Ask for the five weakest points, ranked by what a listener would notice, with bar numbers.
- Fix what you agree with, and check again.

## 6. Hand over

- Give the user the render, a list of times to listen to, and the song file. For a second opinion on a choice, make two versions and use `compare-versions`.
- Expect changes, and use `refine-track` for them.
- To make it a demo, register it in `web/src/model/demos.ts` with a Japanese description in `web/src/ui/i18n/ja-panels.ts`, and run `node tools/build-demos.ts KEY`.
