// Keyboard handling for the pattern editor and performance mode.
import { BLOB, CHORDS, COMMANDS } from "../contract.gen.ts";
import type { App } from "../app/app.ts";
import { chordDrop, chordInversion, chordSpread, chordType, makeChord } from "../model/music.ts";
import { FLAG_SONG_CHORD, isSongChord, previewChordArg } from "../model/songChords.ts";
import { acceptGhosts, rejectGhosts } from "../gen/generators.ts";
import { chooseVariation } from "./panels/generate.ts";
import { t } from "./i18n.ts";

// Physical key → semitone offset from the current octave (layout independent via e.code).
const PIANO: Record<string, number> = {
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11,
  Comma: 12, KeyL: 13, Period: 14, Semicolon: 15, Slash: 16,
  KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21,
  Digit7: 22, KeyU: 23, KeyI: 24, Digit9: 25, KeyO: 26, Digit0: 27, KeyP: 28,
};

const COMMAND_LETTERS = new Set(COMMANDS.map((c) => c.letter));

export function installKeys(app: App) {
  const held = new Map<string, () => void>(); // code → release action

  window.addEventListener("keydown", (e) => {
    const target = e.target as HTMLElement;
    if (target.closest("input, select, textarea, [contenteditable]")) return;
    // A focused knob or fader handles its own keys. Tab moves focus as usual, and only the
    // transport and undo reach the tracker. A switch or segment keeps Space and Enter.
    const control = target.closest("[role=slider], [role=switch], [role=radio]");
    if (control) {
      const ctrl = e.ctrlKey || e.metaKey;
      const passes = (e.code === "Space" && control.getAttribute("role") === "slider") || e.code === "Backquote" ||
        (ctrl && (e.code === "KeyZ" || e.code === "KeyY"));
      if (!passes) return;
    }
    if (handle(app, e, held)) e.preventDefault();
  });

  window.addEventListener("keyup", (e) => {
    const release = held.get(e.code);
    if (!release) return;
    held.delete(e.code);
    release();
  });
  // Losing focus means the key-ups never arrive: release every hold. A Space hold ends without
  // toggling playback.
  window.addEventListener("blur", () => {
    app.spaceUsed = true;
    for (const release of held.values()) release();
    held.clear();
  });
}

function handle(app: App, e: KeyboardEvent, held: Map<string, () => void>): boolean {
  const ctrl = e.ctrlKey || e.metaKey;
  const c = app.cursor;

  // ---------------- global keys
  // Space toggles playback when it is released, unless the hold was used to pan or zoom the grid.
  if (e.code === "Space") {
    if (e.repeat || app.spaceHeld) return true;
    const fromCursor = e.shiftKey;
    app.spaceHeld = true;
    app.spaceUsed = false;
    held.set("Space", () => {
      app.spaceHeld = false;
      if (!app.spaceUsed) void app.togglePlay(fromCursor);
      app.spaceUsed = false;
      app.changed();
    });
    app.changed();
    return true;
  }
  if (e.code === "Backquote") { app.perform = !app.perform; app.say(app.perform ? t("Perform mode: hold 1-8 for delay throws.") : t("Edit mode.")); return true; }
  if (ctrl && e.code === "KeyZ") { if (e.shiftKey) app.redo(); else app.undo(); return true; }
  if (ctrl && e.code === "KeyY") { app.redo(); return true; }
  // In the Mixer and Song views the grid is hidden, so only order moves, Escape and perform
  // throws work there, and nothing edits a pattern you cannot see.
  if (app.view !== "pattern") {
    if (ctrl && e.code === "ArrowLeft") { app.selectOrder(app.orderIndex - 1); return true; }
    if (ctrl && e.code === "ArrowRight") { app.selectOrder(app.orderIndex + 1); return true; }
    if (e.code === "Escape") { app.engine?.panic(); return true; }
    const m = /^Digit([1-8])$/.exec(e.code);
    if (app.perform && m && !ctrl && !e.altKey && !e.repeat) {
      const ch = Number(m[1]) - 1;
      held.set(e.code, () => app.throwOff(ch));
      app.throwOn(ch);
      return true;
    }
    return false;
  }
  if (ctrl && e.code === "KeyC") { app.block.copy(false); return true; }
  if (ctrl && e.code === "KeyX") { app.block.copy(true); return true; }
  if (ctrl && e.code === "KeyV") { app.block.paste(); return true; }
  if (ctrl && e.code === "KeyA") {
    const r = app.region();
    const wholeChannel = r && r.row0 === 0 && r.row1 === app.rows - 1 && r.ch0 === r.ch1;
    app.selAnchor = { row: 0, ch: wholeChannel ? 0 : c.ch };
    app.cursor = { ...c, row: app.rows - 1, ch: wholeChannel ? app.channels - 1 : c.ch };
    app.changed();
    return true;
  }
  if (ctrl && e.code === "ArrowLeft") { app.selectOrder(app.orderIndex - 1); return true; }
  if (ctrl && e.code === "ArrowRight") { app.selectOrder(app.orderIndex + 1); return true; }
  const variation = /^Digit([1-4])$/.exec(e.code);
  if (e.altKey && variation) { chooseVariation(app, Number(variation[1]) - 1); return true; }
  if (e.altKey && (e.code === "ArrowUp" || e.code === "ArrowDown")) {
    app.block.transpose((e.code === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 12 : 1));
    return true;
  }

  // ---------------- navigation and selection
  // In the horizontal layout the arrows turn with the grid: Left and Right move through the rows,
  // and Up and Down move through the fields and channels.
  const hz = app.horizontal;
  const nav: Record<string, () => void> = {
    ArrowUp: () => (hz ? app.moveCursor(0, -1) : app.moveCursor(-1, 0)),
    ArrowDown: () => (hz ? app.moveCursor(0, 1) : app.moveCursor(1, 0)),
    ArrowLeft: () => (hz ? app.moveCursor(-1, 0) : app.moveCursor(0, -1)),
    ArrowRight: () => (hz ? app.moveCursor(1, 0) : app.moveCursor(0, 1)),
    PageUp: () => app.moveCursor(-16, 0),
    PageDown: () => app.moveCursor(16, 0),
    Home: () => { c.row = 0; app.changed(); },
    End: () => { c.row = app.rows - 1; app.changed(); },
    Tab: () => { c.ch = (c.ch + (e.shiftKey ? app.channels - 1 : 1)) % app.channels; c.field = 0; app.changed(); },
  };
  if (nav[e.code]) {
    if (e.shiftKey && e.code.startsWith("Arrow") || e.shiftKey && e.code.startsWith("Page")) {
      app.selAnchor ??= { row: c.row, ch: c.ch };
    } else if (e.code !== "Tab") {
      app.selAnchor = null;
    }
    nav[e.code]();
    return true;
  }
  if (e.code === "Escape") { app.selAnchor = null; app.engine?.panic(); app.changed(); return true; }

  // ---------------- ghosts, locks
  if (e.code === "Enter") {
    let n = 0;
    app.edit(() => { n = acceptGhosts(app.pattern, app.region()); });
    app.say(t("Accepted {n} ghost cells.", { n }));
    return true;
  }
  if (e.code === "Backspace") {
    let n = 0;
    app.edit(() => { n = rejectGhosts(app.pattern, app.region()); });
    app.say(t("Rejected {n} ghost cells.", { n }));
    return true;
  }
  if (e.code === "Backslash") { app.block.toggleLock(); return true; }

  // ---------------- octave and edit step
  if (e.code === "BracketLeft" || e.code === "BracketRight") {
    const d = e.code === "BracketLeft" ? -1 : 1;
    if (e.shiftKey) app.editStep = Math.max(0, Math.min(16, app.editStep + d));
    else app.octave = Math.max(0, Math.min(8, app.octave + d));
    app.say(t("Octave {oct}, edit step {step}.", { oct: app.octave, step: app.editStep }));
    return true;
  }

  if (ctrl || e.altKey) return false;

  // ---------------- performance mode
  if (app.perform) {
    const m = /^Digit([1-8])$/.exec(e.code);
    if (m && !e.repeat) {
      const ch = Number(m[1]) - 1;
      held.set(e.code, () => app.throwOff(ch));
      app.throwOn(ch);
      return true;
    }
    return false;
  }

  // ---------------- clearing
  if (e.code === "Delete") {
    if (e.shiftKey || app.region()) { app.block.clear(); return true; }
    clearField(app);
    app.advance();
    return true;
  }

  // ---------------- data entry by field
  const cell = app.cell();
  const f = c.field;
  if (f === 0) {
    if (e.code === "Digit1") {
      enterNoteOff(app);
      return true;
    }
    const semi = PIANO[e.code];
    if (semi === undefined || e.repeat) return false;
    const release = enterNote(app, semi);
    if (release) held.set(e.code, release);
    return true;
  }
  if (f === 5) return chordKey(app, e);
  if (f === 8 || f === 11) {
    const letter = e.key.toUpperCase();
    if (letter.length === 1 && COMMAND_LETTERS.has(letter)) {
      const key = f === 8 ? "fx1c" : "fx2c";
      app.setCell(c.row, c.ch, { [key]: letter.charCodeAt(0) });
      app.moveCursor(0, 1);
      return true;
    }
    return false;
  }
  // digit fields
  const hex = /^[0-9a-fA-F]$/.test(e.key) ? parseInt(e.key, 16) : -1;
  const dec = /^[0-9]$/.test(e.key) ? Number(e.key) : -1;
  const setDigit = (key: "inst" | "vol" | "prob", hi: boolean, max: number, empty: number) => {
    if (dec < 0) return false;
    let cur = cell[key] === empty ? 0 : cell[key];
    cur = hi ? dec * 10 + (cur % 10) : Math.floor(cur / 10) * 10 + dec;
    cur = Math.min(max, cur);
    app.setCell(c.row, c.ch, { [key]: cur });
    if (hi) app.moveCursor(0, 1);
    else { app.moveCursor(0, -1); app.advance(); }
    return true;
  };
  // Two decimal digits reach 64: the instrument goes up to the song's count M.
  if (f === 1 || f === 2) return setDigit("inst", f === 1, app.instruments, 0);
  if (f === 3 || f === 4) return setDigit("vol", f === 3, 64, BLOB.volumeEmpty);
  if (f === 6 || f === 7) return setDigit("prob", f === 6, 99, BLOB.probAlways);
  if (hex >= 0 && (f === 9 || f === 10 || f === 12 || f === 13)) {
    const key = f <= 10 ? "fx1p" : "fx2p";
    const cmdKey = f <= 10 ? "fx1c" : "fx2c";
    const hi = f === 9 || f === 12;
    const cur = cell[key];
    const next = hi ? (hex << 4) | (cur & 15) : (cur & 0xf0) | hex;
    const patch: Record<string, number> = { [key]: next };
    if (!cell[cmdKey]) patch[cmdKey] = "S".charCodeAt(0);
    app.setCell(c.row, c.ch, patch);
    if (hi) app.moveCursor(0, 1);
    else { app.moveCursor(0, -1); app.advance(); }
    return true;
  }
  return false;
}

/**
 * Play the note `semi` semitones above the current octave's C, and write it at the cursor.
 * Returns what ends the sound, or null if the note is out of range. With `start`, the audio starts
 * first if it is off, and the note sounds if it is still held by then.
 */
export function enterNote(app: App, semi: number, start = false): (() => void) | null {
  const c = app.cursor, cell = app.cell();
  const note = (app.octave + 1) * 12 + semi;
  if (note > 127) return null;
  const inst = cell.inst || app.currentInst, ch = c.ch;
  const chord = previewChordArg(cell.chord, cell.flags), vol = cell.vol === BLOB.volumeEmpty ? 64 : cell.vol;
  let held = true;
  const sound = () => { if (held) void app.engine?.previewOn(ch, note, inst, chord, vol); };
  if (app.engine || !start) sound();
  else app.startEngine().then(sound, (e) => app.say(t("Audio could not start: {error}", { error: String(e) })));
  if (app.setCell(c.row, ch, { note, inst })) app.advance();
  return () => { held = false; app.engine?.previewOff(ch); };
}

export function enterNoteOff(app: App) {
  if (app.setCell(app.cursor.row, app.cursor.ch, { note: BLOB.noteOff, inst: 0, chord: 0 })) app.advance();
}

/** Clear the field under the cursor. */
export function clearField(app: App) {
  const c = app.cursor;
  const f = c.field;
  const patch =
    f === 0 ? { note: 0, inst: 0, vol: BLOB.volumeEmpty, chord: 0 }
    : f <= 2 ? { inst: 0 }
    : f <= 4 ? { vol: BLOB.volumeEmpty }
    : f === 5 ? { chord: 0 }
    : f <= 7 ? { prob: BLOB.probAlways }
    : f <= 10 ? { fx1c: 0, fx1p: 0 }
    : { fx2c: 0, fx2p: 0 };
  app.setCell(c.row, c.ch, patch);
}

function chordKey(app: App, e: KeyboardEvent): boolean {
  const c = app.cursor;
  const b = app.cell().chord;
  let type = chordType(b), inv = chordInversion(b), spread = chordSpread(b), drop = chordDrop(b);
  // A song chord keeps its flag while only its voicing changes. Choosing a type picks a built-in one.
  let song = isSongChord(app.cell().flags);
  switch (e.code) {
    case "Comma": type = song ? CHORDS.length : (type + CHORDS.length) % (CHORDS.length + 1); song = false; break;
    case "Period": type = song ? 1 : (type + 1) % (CHORDS.length + 1); song = false; break;
    case "KeyI": inv = (inv + 1) % 4; break;
    case "KeyO": spread = !spread; break;
    case "KeyP": drop = !drop; break;
    default: {
      const d = /^Digit(\d)$/.exec(e.code);
      if (!d) return false;
      type = Number(d[1]);
      song = false;
    }
  }
  if (type === 0 && !song) { inv = 0; spread = false; drop = false; }
  const flags = song ? app.cell().flags : app.cell().flags & ~FLAG_SONG_CHORD;
  app.setCell(c.row, c.ch, { chord: type || song ? makeChord(type, inv, spread, drop) : 0, flags });
  if (song) {
    app.say(t("Song chord {chord}, inversion {inv}{spread}{drop}.", { chord: app.song.chords[type]?.name ?? t("(empty)"), inv, spread: spread ? t(", spread") : "", drop: drop ? t(", drop") : "" }));
    return true;
  }
  const label = CHORDS.find((x) => x.id === type)?.key ?? t("none");
  app.say(type
    ? t("Chord {chord}, inversion {inv}{spread}{drop}.", { chord: label, inv, spread: spread ? t(", spread") : "", drop: drop ? t(", drop") : "" })
    : t("Chord {chord}.", { chord: label }));
  return true;
}
