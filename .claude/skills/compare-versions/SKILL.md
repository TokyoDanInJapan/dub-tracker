---
name: compare-versions
description: "Make a listening page that compares versions of a Dubtracker song, part or effect at the same loudness, with buttons that jump to the bars that matter. Use whenever the user has to choose by ear, asks to hear options or a before and after, or when you have changed a sound and need their decision."
---

# Compare versions

The user judges by ear, and you cannot hear. Give them a fair choice: the same loudness, clear differences and the right places to listen.

## Steps

1. **Choose the versions.** Put the current one first, called "Now". Add 2 to 4 others that differ in kind, not by a small amount of one setting. Include one that goes further than you think is right.
2. **Make each one** as `tracks/_KEY-NAME.ts`, a copy of the module with the change. Git ignores these files. Change only what is being compared.
3. **Match the part.** If you replace a sound, bring its level to the old one first with `node tools/analysis/partlevels.ts OLD NEW CHANNELS`. The page matches whole mixes only, so a louder lead still wins unfairly.
4. **Write the spec** and make the page. The header of `tools/compare.ts` describes every field:

   ```json
   { "key": "iron-tide-acid", "title": "Iron Tide: an acid theme",
     "versions": [
       { "name": "Now", "song": "iron-tide", "text": "The dull, low line." },
       { "name": "Acid, in threes", "song": "tracks/_iron-tide-b.ts", "samples": "tracks/out/samples/iron-tide",
         "text": "A saw through a resonant filter. The LFO moves it every three steps." }],
     "places": [["Theme comes in", 45], ["Peak", 141]] }
   ```

   ```sh
   node tools/compare.ts SPEC.json     # writes tracks/out/compare-KEY/index.html
   ```

5. **Check that the change is there.** The tool refuses identical versions. Also measure the thing you changed, for example the filter's movement on a render of that channel alone (`demo-stem.ts`).
6. **Give the user** the full path of the page, one line for each version, and your suggestion with its reason. Say that the suggestion comes from measurements.

## Notes

- Describe what to listen for in plain words. Leave out parameter names.
- Give 3 to 6 places, and always include the one that the user complained about.
- For an effect or a single sound, use a short beat with the hits stopping halfway, so that the tail can be heard. Also give one clip in a full beat.
- When the user has chosen, apply that version to the real module, render it and check with `cmp` that it matches the version they heard. Then delete the `_` files that you made.
- Keep a private note of the choice and the reason.
