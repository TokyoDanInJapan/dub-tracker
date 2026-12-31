---
name: sketch-ideas
description: "Make five or six short, contrasting loops in Dubtracker to find a direction for a track, sound or section, from a mood, an artist, a technique or nothing at all. Use when the user wants ideas, inspiration, something new, or does not know what they want yet, before writing a full track."
---

# Sketch ideas

The aim is a quick choice between very different directions. Do not polish. Read `docs/making-tracks.md` first, and your notes on what the user likes.

## 1. Choose starting points

Take 5 or 6, each from a different row:

| Starting point | For example |
| --- | --- |
| A rhythm against the bar | A line of 7 steps over a straight kick |
| A sound | An acid line that never opens fully, or struck metal |
| A space | One dry hit in a long, dark echo |
| A limit | Three channels only, or one note |
| A process | A phrase that loses one note every pass |
| A harmony | Two chords a semitone apart, 16 bars each |
| A technique from an artist | A half-time beat with a double-time bass |
| A tempo out of habit | 98 or 150 BPM |

- Follow the user's taste in all but one. Make that one a surprise, and say which it is.
- No two sketches may share the tempo, the main sound and the rhythm.
- Check the headers in `tracks/`, so that a sketch is not a track that exists already.

## 2. Build

- Write each one as `tracks/_sketch-NAME.ts`, 16 bars long, with 3 to 6 parts and one thing that changes slowly. Git ignores these files.
- Spend little time on each. If one does not work after two tries, replace the idea.
- Check that each plays and does not overload.

## 3. Compare

Use `compare-versions` with one version per sketch and no "Now". Leave out `places`, because the tempos differ. For each sketch, give a name and one line that says the idea and what it could become.

Ask which one or two to keep, and what they like in it. A mix is a good answer: "the rhythm of 2 with the sound of 5".

## 4. Continue

- Give the choice and its reason to `write-track`, or make a second round of 3 that vary the chosen one.
- Keep a private note of the ideas that were not chosen, and whether the user disliked them or only liked another one more.
- Delete the sketch files that you made when the track is written.
