---
name: study-track
description: "Teach how a track, artist style or sound works, from one of the user's recordings, a demo or a technique they name, and build a small Dubtracker example that they can open, hear and change. Use when the user asks how something is made, why it works, or wants to learn a technique or production skill."
---

# Study a track

The user learns by hearing one thing change and then doing it. Give a short explanation and something to play with.

## 1. Settle the question

Find out what they want to understand: a sound, a groove, the space, the form or the harmony. If they name a whole track, choose the one or two techniques that matter most, and say so.

## 2. Find out how it works

- **A demo:** read the module's header and code, and render the parts alone with `demo-stem.ts`.
- **A recording of theirs:** use steps 1 to 4 of `track-from-reference` for the part in question only. The recording stays in `input/`, and is never committed.
- **A technique or an artist:** use what is well known, and search the web when you are not sure. Say which claims are measured, which come from a source and which are your guess.

## 3. Build the example

Write `tracks/_study-NAME.ts`: 4 to 8 bars, the fewest parts that show the technique, and clear channel names. Where it helps, make the technique grow in steps:

1. the plain sound
2. with the first change
3. with all of it

Make a page with `compare-versions` that plays the steps in order. Give the user the song file too, with how to open it (**Song** tab, **Load song**).

Do not copy the tune, riff or audio of someone else's track. Show the technique with other notes.

## 4. Explain

Keep it to one screen:

- **What you hear,** in plain words.
- **How it is made,** in 3 to 5 steps, with the control in Dubtracker that does each one.
- **Why it works:** one or two sentences.
- **Try this:** 2 or 3 changes to make in the example, with what to listen for. Include one that breaks the effect, because that shows what matters.
- **Where else it is used,** in the demos if there is one.

Explain a term the first time you use it. Then offer to use the technique in one of their tracks.
