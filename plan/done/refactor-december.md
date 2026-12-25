# Refactor of the web app and the engine

§38. No change to behaviour, sound or the song format.

## 38. Refactor (22 and 23 December 2026)

The user asked for ways to improve the project and chose six: shared demo helpers, `panels.ts` and
`app.ts` split up, named engine parameters, shorter engine functions and a tidier plan. Claude did the
web and plan work, and Codex did the engine work (session `01a29d4e`).

### 38.1 Web

- **Demo helpers:** `web/src/model/songKit.ts` holds `put`, `fx`, `dbv`, `db`, `inRange`, `barLanes`
  and the spec helpers. All seven encoded songs are byte-identical to those before the change.
- **Panels:** `web/src/ui/panels.ts` went from 1,110 to 132 lines, with one file per panel in
  `web/src/ui/panels/`. The HTML of all 11 panels is identical in the old and new builds, for three
  demos in English and Japanese.
- **App:** `web/src/app/app.ts` went from 1,283 to 639 lines. Undo, block edits, structure, solo,
  macros, chords and presets each have a file beside it. The 14 tests in `app.test.ts` were written
  and passed on the old code first.

### 38.2 Engine

- **Names:** the code uses the generated constants in place of bare parameter numbers. No number was wrong.
- **Splits:** the mixer (`engine/render.rs`), voice synthesis and triggering (`voice/`) and the song
  decoder (`song/decode.rs`). The longest function went from 585 to 162 lines.
- **Report:** `engine/REFACTOR_REPORT.md`. The wasm is `a9aca60b…`.

### 38.3 Status

Accepted on 23 December 2026. 180 web tests, 50 tools tests, 451 native tests, Clippy and the browser
smoke test pass.

- **Sound:** Codex compared all seven demos at 44.1 and 48 kHz with the M20 engine. Claude repeated
  the 48 kHz renders with a separate script. Every sample is the same.
- **CPU (a loaded machine):** Claude's paired runs of new against old give medians of 0.992 on
  Undertow, 0.991 on Low Drift and 0.973 on Night Ferry. Codex's give 0.981 to 1.005. The
  quiet-machine run (§25.3) must use this engine.
