// The Cell panel: every field of the cell under the cursor.
import { BLOB, CHANNEL_PARAMS, CHORDS, COMMANDS, GLOBAL_PARAMS } from "../../contract.gen.ts";
import {
  byteToValue, chordDrop, chordInversion, chordSpread, chordType, formatValue, makeChord, noteName,
} from "../../model/music.ts";
import { cellIndex } from "../../model/song.ts";
import { h, keyLabel } from "../dom.ts";
import { t } from "../i18n.ts";
import { songChordEditorSig } from "../songChordsPanel.ts";
import { FLAG_SONG_CHORD, isSongChord } from "../../model/songChords.ts";
import { FIELD_NAMES } from "../grid.ts";
import { blurAfter, type Panel } from "./common.ts";
import { chordBrowser } from "./chordBrowser.ts";

/** The chord menu lists song chord i as this plus i. */
const SONG_CHORD_OPTION = 100;

export const cellPanel: Panel = {
  id: "cell", title: t("Cell"),
  sig: (app) => `${app.editPattern}:${app.cursor.row}:${app.cursor.ch}:${app.cursor.field}:${JSON.stringify(app.cell())}:${JSON.stringify(app.pattern.ghosts[cellIndex(app.cursor.row, app.cursor.ch, app.channels)])}:${JSON.stringify(app.song.chords)}:${songChordEditorSig()}`,
  build(app) {
    const { row, ch, field } = app.cursor;
    const c = app.cell();
    const set = (patch: Record<string, number>) => app.setCell(row, ch, patch);
    const num = (label: string, value: number, min: number, max: number, onSet: (v: number) => void, title = "") =>
      h("label", { class: "param", title }, h("span", { class: "plabel" }, label),
        blurAfter(h("input", { type: "number", min, max, value, onchange: (e: Event) => onSet(Number((e.target as HTMLInputElement).value)) })));
    const sel = (label: string, value: number, options: [number, string][], onSet: (v: number) => void) => {
      const s = h("select", { class: "pselect", onchange: (e: Event) => onSet(Number((e.target as HTMLSelectElement).value)) });
      for (const [v, text] of options) s.append(h("option", { value: v, selected: v === value }, text));
      return h("label", { class: "param" }, h("span", { class: "plabel" }, label), blurAfter(s));
    };
    const ct = chordType(c.chord);
    const songChord = isSongChord(c.flags);
    const condA = c.cond >> 4, condB = c.cond & 15;
    const cmdOptions: [number, string][] = [[0, t("none")], ...COMMANDS.map((x): [number, string] => [x.code, `${x.letter}  ${t(x.doc)}`])];
    const fxDoc = (code: number, p: number) => {
      const spec = COMMANDS.find((x) => x.code === code);
      if (!spec) return "";
      if (spec.target) {
        const list = spec.target.scope === "global" ? GLOBAL_PARAMS : CHANNEL_PARAMS;
        const ps = list[spec.target.index];
        return `${keyLabel(spec.target.key)} = ${formatValue(ps, byteToValue(ps, p))}`;
      }
      return t(spec.doc);
    };
    const ghost = app.pattern.ghosts[cellIndex(row, ch, app.channels)];
    return h("div", { class: "panel-body" },
      h("p", { class: "hint" }, t("Row {row}, channel {ch} ({name}), field: {field}", { row, ch: ch + 1, name: app.song.channels[ch].name, field: t(FIELD_NAMES[field]) })),
      ghost ? h("p", { class: "hint ghost-note" }, t("Ghost here: {note}. Enter accepts, Backspace rejects.", { note: noteName(ghost.note) })) : null,
      sel(t("note"), c.note, [[0, t("empty")], [254, t("note off")], ...Array.from({ length: 96 }, (_, i): [number, string] => [i + 24, noteName(i + 24)])], (v) => set({ note: v })),
      sel(t("instrument"), c.inst, [[0, t("keep current")], ...app.song.instruments.map((ins, i): [number, string] => [i + 1, `${i + 1} ${ins?.name ?? t("(empty)")}`])], (v) => set({ inst: v })),
      num(t("volume"), c.vol === BLOB.volumeEmpty ? 64 : c.vol, 0, 64, (v) => set({ vol: Math.max(0, Math.min(64, v)) })),
      // Song chords sit after the built-in ones, as 100 + slot, and set the cell's flag bit 1.
      sel(t("chord"), songChord ? SONG_CHORD_OPTION + ct : ct, [
        [0, t("none")], ...CHORDS.map((x): [number, string] => [x.id, t(x.key)]),
        ...app.song.chords.flatMap((x, i): [number, string][] => (x ? [[SONG_CHORD_OPTION + i, `♪ ${x.name}`]] : [])),
      ], (v) => {
        const song = v >= SONG_CHORD_OPTION, type = song ? v - SONG_CHORD_OPTION : v;
        set({
          chord: type || song ? makeChord(type, chordInversion(c.chord), chordSpread(c.chord), chordDrop(c.chord)) : 0,
          flags: song ? c.flags | FLAG_SONG_CHORD : c.flags & ~FLAG_SONG_CHORD,
        });
      }),
      ct || songChord ? h("div", { class: "row" },
        sel(t("inversion"), chordInversion(c.chord), [[0, "0"], [1, "1"], [2, "2"], [3, "3"]], (v) => set({ chord: makeChord(ct, v, chordSpread(c.chord), chordDrop(c.chord)) })),
        h("label", { class: "param toggle" }, t("spread"), blurAfter(h("input", { type: "checkbox", checked: chordSpread(c.chord), onchange: (e: Event) => set({ chord: makeChord(ct, chordInversion(c.chord), (e.target as HTMLInputElement).checked, chordDrop(c.chord)) }) }))),
        h("label", { class: "param toggle" }, t("drop"), blurAfter(h("input", { type: "checkbox", checked: chordDrop(c.chord), onchange: (e: Event) => set({ chord: makeChord(ct, chordInversion(c.chord), chordSpread(c.chord), (e.target as HTMLInputElement).checked) }) })))) : null,
      h("h4", {}, t("Chance and timing")),
      num(t("probability %"), c.prob === BLOB.probAlways ? 100 : c.prob, 0, 100, (v) => set({ prob: v >= 100 ? BLOB.probAlways : Math.max(0, v) }), t("100 = always")),
      h("div", { class: "row" },
        sel(t("play on pass"), condA, [[0, t("every")], ...Array.from({ length: 15 }, (_, i): [number, string] => [i + 1, String(i + 1)])], (a) => set({ cond: a ? (a << 4) | Math.max(a, condB || a) : 0 })),
        sel(t("of"), condB, [[0, "-"], ...Array.from({ length: 15 }, (_, i): [number, string] => [i + 1, String(i + 1)])], (b) => set({ cond: condA && b >= condA ? (condA << 4) | b : 0 }))),
      num(t("micro (1/96 row)"), c.micro, -48, 48, (v) => set({ micro: Math.max(-48, Math.min(48, Math.round(v))) }), t("negative = early")),
      h("h4", {}, t("Effects")),
      sel("fx1", c.fx1c, cmdOptions, (v) => set({ fx1c: v })),
      c.fx1c ? num(t("fx1 param (0-255)"), c.fx1p, 0, 255, (v) => set({ fx1p: v & 255 }), fxDoc(c.fx1c, c.fx1p)) : null,
      c.fx1c ? h("p", { class: "hint" }, fxDoc(c.fx1c, c.fx1p)) : null,
      sel("fx2", c.fx2c, cmdOptions, (v) => set({ fx2c: v })),
      c.fx2c ? num(t("fx2 param (0-255)"), c.fx2p, 0, 255, (v) => set({ fx2p: v & 255 })) : null,
      c.fx2c ? h("p", { class: "hint" }, fxDoc(c.fx2c, c.fx2p)) : null,
      h("label", { class: "param toggle" }, t("locked (generators skip it)"),
        blurAfter(h("input", { type: "checkbox", checked: (c.flags & 1) !== 0, onchange: (e: Event) => set({ flags: (e.target as HTMLInputElement).checked ? c.flags | 1 : c.flags & ~1 }) }))),
      chordBrowser(app),
    );
  },
};
