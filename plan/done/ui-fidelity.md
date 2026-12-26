# UI fidelity: knobs, drawn editors, mixer console and layout

§36. A milestone spec for `web/` only. Built and merged.

## 36. UI fidelity (11 December 2026)

The user said that the UI is all simple sliders and buttons, and asked for more graphical fidelity
and a friendlier UI, paired with Codex. Claude and Codex each proposed options (Codex independently,
session `01a26020`), shown as a mockup. The user chose knobs over value bars and asked for every
option. No engine change: everything reads the song, the contract and the status words the engine
already sends (channel and master peaks at 30 Hz, trigger bits).

### 36.1 Knob control

`paramControl` in `ui/dom.ts` draws a rotary knob for every continuous param. Every panel changes
at once.

- **Look:** an SVG arc from the default to the value, so moved values stand out. The arc's colour
  comes from the param's family (amp, pitch, filter, tone, space, modulation). The value is under
  the knob, the label under that.
- **Mouse:** drag up or down, 200 px for the whole range, Shift for a tenth. The wheel moves it only
  while the knob has focus, so panels still scroll. Double-click the knob to reset to the default.
  The undo snapshot is taken at a gesture's first real change, so a click that changes nothing
  keeps the redo history.
- **Keys:** arrows move 1 % of the range, Shift 0.1 %, PgUp and PgDn 10 %, Home and End to the ends,
  Backspace or Delete to the default. Tab moves focus to the next control. While a knob, fader,
  switch or segment has focus, only Space (knobs and faders only), the backquote and undo reach the
  tracker.
- **Typed values:** click the value (or press Enter) to type one. Units are understood: `1.2k`,
  `350ms`, `2s`, `-3`. Enter sets it, Escape cancels.
- **Kept behaviour:** `role="slider"` with `aria-valuetext`, `data-param-id` for MIDI learn, one
  `begin()` (undo snapshot) per gesture: per drag, per typed value, and per run of key or wheel
  steps, which ends when it pauses or the knob loses focus. A cancelled pointer ends the gesture.
  The element has `update(v)` so macros can move it. In learn mode, a click or double-click on a
  control arms it and changes nothing. A live hold in Perform lets go when focus leaves the whole
  control, not when it moves to the control's own typed value.
- **Toggles** become small switches. **Enums** with up to four values become segmented buttons, and
  longer ones stay selects.
- **Layout:** consecutive knobs flow into a grid, about four across in a 330 px panel.

### 36.2 Live-state badges

Each control with a param id shows a badge: `LIVE` (a held live move), `LATCH` (held with latch on),
`REC` (held while recording) or `AUTO`. `AUTO` says that the param has a lane in the edited pattern
or the song, not that the lane is what sounds now: a lane can be empty at the current row, or a
command can win over it. A new hold or release notifies the app, so badges update while stopped too.

### 36.3 Side panel and grid

- The side panel's left edge drags, from 280 to 720 px, kept in this browser.
- The grid stops at the pattern's ends: row 00 sits at the top when the cursor is near it. A setting
  ("Cursor row") brings back the centred cursor.
- Channel colours: a palette of eight theme colours, by channel index. The grid draws a colour
  strip per channel, a mark at each note, a faint tint over the rows until the channel's next note
  or note off, and a small volume bar per note. The tint shows the spacing between events, not how
  long a note sounds: gates, envelopes and chance decide that. Channel headers, mixer strips, the
  order list and the song view use the same colours.
- Opening the panel that already shows does not rebuild it.

### 36.4 Drawn sound editors

Above an instrument's knobs, an SVG graph of its shape, with handles that drag the same params
(through the same setters, so undo and presets behave as for the knobs). Each graph is a preview
computed from the params, not from the engine.

- **Amp envelope** (every type): attack, decay, sustain, release.
- **Kick:** the pitch drop (`pitchEnv`, `pitchDecay`) over the amp curve.
- **Sub, stab, membrane:** the pitch envelope (`pitchStart`, `pitchEnd`, `pitchHold`, `pitchTime`).
- **Stab:** the filter response (`filterCutoff`, `filterRes`) and where the envelope and sweep move it.
- **Sampler:** the sample's waveform with start, end, loop and slices, from the decoded sample
  outside the audio thread, with min and max per pixel cached.

### 36.5 Mixer console and dub bus pictures

- A switcher above the grid: Pattern, Mixer, Song. The Mixer view shows every channel as a strip:
  colour, name, pan knob, delay and reverb send knobs, a volume fader with a stereo meter and peak
  hold (from `channelPeaks`), mute and solo. Clicking a strip selects the channel. A master strip
  shows `masterGain` and `masterPeak`.
- **Solo** is new, and it is a layer over the live values. Codex's plan review showed that writing
  mute at encode time fails: a mute lane or a live mute wins over the base value, and changing the
  base clears sequence values. Instead every live write passes through `App.soloMask`, which keeps
  a silenced channel's mute at 1, and `sendSolo` sends 1 to every silenced channel. On unsolo it
  sends back the live value held underneath, or a release. It goes again after each replace load
  (which drops live values) and so after an engine restart. Solo is not saved with the song, and
  exports ignore it. Undo and redo keep it when the channel count stays the same. Loading a song,
  or a change to the channel count, clears it. Shared delay and reverb tails of a silenced channel
  still ring out.
- **Keys:** while the Mixer or Song view shows, keys that edit the pattern do nothing. Order moves,
  Escape, perform throws, Space and undo still work.
- Channel meters are one bar each: the engine sends one peak per channel. Only the master has left
  and right.
- **Dub bus tab:** a picture of the echoes over two bars (main head, taps, feedback) and a clickable
  signal path (channels, sends, ducker, delay, reverb, glue and limiter, master) above the knobs.

### 36.6 Layout, song view and meters

- **Icon rail:** the eleven tabs group into six places (Edit: Cell, Generate. Sound: Instruments,
  Samples. Mix: Mixer, Dub bus. Move: Automation, Perform. Song: Song, Reference. Help: Keys). The
  side panel shows its group's tabs as a segmented row and a breadcrumb of what it edits.
- **Song view:** the order as coloured blocks along time, with each pattern's note density and the
  playhead. Clicking a block selects that order entry. Song lanes draw underneath, read-only.
- **Top bar:** a small spectrum from an `AnalyserNode` on the engine output, connected only while
  the song plays and the page is visible, and a stereo meter with a dB scale and peak hold.
- **First-run checklist:** play a demo, pick a channel, shape its sound, generate a pattern, accept
  it. Each step ticks itself. It can be dismissed and comes back from Settings.
  Changed on 27 December 2026, because the app now opens with an empty song and the old steps played nothing. The steps are now: make a beat (`web/src/gen/firstBeat.ts` writes ghosts for the starter song's sounds), play it, keep the ghosts, shape a sound while it plays, and hear a finished song. "Play it" ticks only when a channel sounds.

### 36.7 Checks

Japanese strings for every new text (`i18n.test.ts`), both themes, `npx tsc -p web --noEmit`, the
web and tools tests, and Playwright screenshots of each view at 1600 and 1100 px. Codex reviews each
slice's code. `web/src/ui/fidelity.test.ts` checks typed units, knob families, the amp preview
against the engine's formulas, the echo picture and the colours. `tools/smoke.ts` now drives knobs
and the rail, and checks a drag's undo step, Tab, Delete, learn on a switch, keys in the Mixer view
and solo's live mutes.

### 36.8 Status

Built on branch `ui-fidelity`. Codex reviewed the plan (session `01a26020`), and its points are in
36.1, 36.2, 36.3 and 36.5. Its code review found nine defects, all fixed and confirmed by Codex:

1. Enter on a signal-path box also accepted ghost cells. The boxes now keep Enter and Space.
2. A Perform switch let go of its live value at once. Switches are now lasting choices, as enums
   are, with the ↺ release.
3. The grid's last row could sit under the channel scrollbar. The end position now leaves the
   scrollbar out and rounds down.
4. Dragging the filter handle sideways changed the resonance. Resonance now follows only the
   vertical part of a drag, from where the press began, and never at the 6 dB slope.
5. The filter previews left out velocityToFilter, assumed 48 kHz and drew the 6 dB slope as an
   analogue filter. They now use the engine's sample rate, cutoff limits and one-pole response.
6. Opening and leaving a typed value rounded it (1234 Hz became 1200). Typing now starts from the
   exact value and commits only changed text.
7. Mixer readings went stale while stopped. `App.sync()` now tells every view on the next frame,
   and each control reads its value again.
8. Resizing the side panel left headers and canvases stale. It now redraws them.
9. Drag listeners piled up. Each gesture now removes all of its listeners together.

Checks: 165 web tests, 49 tools tests and the browser smoke test pass. The smoke test ran before
the last fix (the resonance drag's starting point), which was checked in the browser on its own.
The user has not tried it yet.
