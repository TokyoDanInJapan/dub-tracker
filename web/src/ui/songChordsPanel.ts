// The Song chords part of the chord browser (PLAN.md §33.3): the song's own chords, heard and
// written like built-in ones, and an editor that takes intervals as numbers or from a keyboard.
import { CHORDS } from "../contract.gen.ts";
import type { App } from "../app/app.ts";
import type { ChordPin, ChordTarget } from "../app/chords.ts";
import { makeChord, noteName } from "../model/music.ts";
import {
  MAX_INTERVAL, MIN_INTERVAL, SONG_CHORDS, SONG_CHORD_NAME_MAX, cellChordIntervals, cleanIntervals, parseIntervals,
  replaceSongChordUses, songChordUses, voiceIntervals,
} from "../model/songChords.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

/** The editor's state, kept across panel rebuilds. */
const ed: { name: string; text: string; base: number; editing: number | null; replacing: number | null } =
  { name: "", text: "0 3 7", base: 0, editing: null, replacing: null };

/** A panel signature part: the editor's mode, so the panel rebuilds when it changes. */
export const songChordEditorSig = () => `${ed.editing}:${ed.replacing}`;

export interface ChordUiState { spread: boolean; drop: boolean; selected: number; pin: ChordPin | null; selectedSong: boolean }

export function songChordSection(app: App, target: ChordTarget, root: number, ui: ChordUiState, voicedName: (n: number) => string): HTMLElement {
  const chords = app.song.chords;
  const rows = h("div", { class: "chord-grid" });
  const box = h("div", { class: "song-chords" });

  const voicing = (i: number, inv: number) => {
    const chord = makeChord(i, inv, ui.spread, ui.drop);
    const notes = voiceIntervals(chords[i]!.intervals, chord).map((n) => root + n);
    const on = ui.selectedSong && chord === ui.selected;
    const b = h("button", {
      class: `mini chord${on ? " on" : ""}`,
      title: t("{chord}, inversion {inv}: click to hear, double-click or Enter to write", { chord: chords[i]!.name, inv }),
    }, notes.map(voicedName).join(" "));
    const pinFor = () => (ui.pin && ui.pin.songChord && ui.pin.chord === chord ? ui.pin : app.chords.pin(target, chord, true));
    const apply = () => { if (app.chords.apply(pinFor())) b.blur(); };
    b.addEventListener("click", () => {
      ui.selected = chord;
      ui.selectedSong = true;
      ui.pin = app.chords.pin(target, chord, true);
      box.closest("details")?.querySelectorAll(".chord.on").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      void app.chords.audition(ui.pin);
    });
    b.addEventListener("dblclick", apply);
    b.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      apply();
    });
    return b;
  };

  const used = chords.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  rows.replaceChildren(
    ...(used.length ? [h("span", {}), ...[0, 1, 2, 3].map((inv) => h("span", { class: "hint" }, t("inv {inv}", { inv })))] : []),
    ...used.flatMap((i) => {
      const c = chords[i]!;
      const edit = h("button", { class: "mini", title: t("Edit this chord: its name and intervals go into the editor below") }, c.name);
      edit.addEventListener("click", () => { edit.blur(); ed.editing = i; ed.name = c.name; ed.text = c.intervals.join(" "); app.changed(); });
      return [edit, ...[0, 1, 2, 3].map((inv) => voicing(i, inv))];
    }));

  // Deleting a chord that cells use asks what they should play instead.
  const replaceRow = (): HTMLElement | null => {
    const i = ed.replacing;
    if (i === null || !chords[i]) return null;
    const n = songChordUses(app.song, i);
    const sel = h("select", { class: "pselect" },
      h("option", { value: "none" }, t("no chord (the note alone)")),
      ...used.filter((j) => j !== i).map((j) => h("option", { value: `s${j}` }, chords[j]!.name)),
      ...CHORDS.map((c) => h("option", { value: `b${c.id}` }, t(c.key))));
    const go = h("button", {}, t("Delete"));
    go.addEventListener("click", () => {
      go.blur();
      const v = sel.value;
      const to = v === "none" ? null : { songChord: v[0] === "s", type: Number(v.slice(1)) };
      app.edit((s) => { replaceSongChordUses(s, i, to); s.chords[i] = null; });
      ed.replacing = null;
      if (ed.editing === i) ed.editing = null;
    });
    const cancel = h("button", {}, t("Cancel"));
    cancel.addEventListener("click", () => { cancel.blur(); ed.replacing = null; app.changed(); });
    return h("div", { class: "row buttons" },
      h("span", { class: "hint warn" }, t("{n} cells use {name}. They will play:", { n, name: chords[i]!.name })), sel, go, cancel);
  };

  // The editor: a name, intervals as numbers, and a two-octave keyboard that pages by octave.
  const nameIn = h("input", { type: "text", maxlength: SONG_CHORD_NAME_MAX, placeholder: t("name"), value: ed.name }) as HTMLInputElement;
  nameIn.addEventListener("input", () => { ed.name = nameIn.value; });
  const textIn = h("input", { type: "text", placeholder: t("intervals, for example 0 5 8 12 17"), value: ed.text, title: t("Semitones from the cell's note, {min} to {max}, up to six", { min: MIN_INTERVAL, max: MAX_INTERVAL }) }) as HTMLInputElement;
  const keys = h("div", { class: "chord-keys" });
  const drawKeys = () => {
    const set = new Set(parseIntervals(textIn.value) ?? []);
    keys.replaceChildren(...Array.from({ length: 25 }, (_, k) => {
      const iv = ed.base + k;
      const black = [1, 3, 6, 8, 10].includes(((iv % 12) + 12) % 12);
      const b = h("button", { class: `key${black ? " black" : ""}${set.has(iv) ? " on" : ""}`, title: `${iv >= 0 ? "+" : ""}${iv} · ${noteName(root + iv)}` }, "");
      b.addEventListener("click", () => {
        const now = new Set(parseIntervals(textIn.value) ?? []);
        if (now.has(iv)) now.delete(iv); else now.add(iv);
        textIn.value = ed.text = (cleanIntervals([...now]) ?? []).join(" ");
        drawKeys();
      });
      return b;
    }));
  };
  textIn.addEventListener("input", () => { ed.text = textIn.value; drawKeys(); });
  const page = (d: number) => {
    const b = h("button", { class: "mini", title: d < 0 ? t("An octave lower") : t("An octave higher") }, d < 0 ? "◀" : "▶");
    b.addEventListener("click", () => { ed.base = Math.max(MIN_INTERVAL, Math.min(MAX_INTERVAL - 24, ed.base + d)); drawKeys(); });
    return b;
  };
  drawKeys();

  const fromCell = h("button", { title: t("Fill the editor with the chord the cell plays now, as voiced") }, t("From cell"));
  fromCell.addEventListener("click", () => {
    const cell = app.cell();
    textIn.value = ed.text = cellChordIntervals(app.song.chords, cell.chord, cell.flags).join(" ");
    drawKeys();
  });
  const free = chords.findIndex((c) => !c);
  const save = h("button", {
    disabled: ed.editing === null && free < 0,
    title: ed.editing === null ? (free < 0 ? t("All {n} song chords are in use.", { n: SONG_CHORDS }) : t("Add the chord in the editor to the song")) : t("Save the editor over the chord being edited"),
  }, ed.editing === null ? t("Add song chord") : t("Save chord"));
  save.addEventListener("click", () => {
    save.blur();
    const intervals = parseIntervals(textIn.value);
    if (!intervals) return app.say(t("Type at least one interval, for example 0 3 7."));
    const at = ed.editing ?? free;
    const name = nameIn.value.trim().slice(0, SONG_CHORD_NAME_MAX) || t("chord {n}", { n: at + 1 });
    app.edit((s) => { s.chords[at] = { name, intervals }; });
    app.say(t("Song chord {n}: {name}, intervals {list}.", { n: at + 1, name, list: intervals.join(" ") }));
    ed.editing = null;
    ed.name = "";
  });
  const del = h("button", { disabled: ed.editing === null, title: t("Delete the chord being edited") }, t("Delete"));
  del.addEventListener("click", () => {
    del.blur();
    const i = ed.editing;
    if (i === null) return;
    if (songChordUses(app.song, i) > 0) { ed.replacing = i; app.changed(); return; }
    app.edit((s) => { s.chords[i] = null; });
    ed.editing = null;
  });
  const cancel = h("button", { disabled: ed.editing === null }, t("Cancel"));
  cancel.addEventListener("click", () => { cancel.blur(); ed.editing = null; ed.name = ""; app.changed(); });

  box.append(
    h("h5", {}, t("Song chords")),
    h("p", { class: "hint" }, t("Chords of this song's own, up to {n}. They voice like the chords above. Edit one to rename it, change it or delete it.", { n: SONG_CHORDS })),
    rows,
    ...[replaceRow()].filter((x): x is HTMLElement => x !== null),
    h("div", { class: "row" }, nameIn, textIn),
    h("div", { class: "row" }, page(-12), keys, page(12)),
    h("div", { class: "row buttons" }, fromCell, save, del, cancel),
  );
  return box;
}
