// The chord browser in the Cell panel: hear a voicing, then write it.
import { CHORDS } from "../../contract.gen.ts";
import type { App } from "../../app/app.ts";
import type { ChordPin } from "../../app/chords.ts";
import { makeChord, noteName, voiceChord } from "../../model/music.ts";
import { previewRoot } from "../../model/preview.ts";
import { isPolyphonic } from "../../model/song.ts";
import { h } from "../dom.ts";
import { lang, t } from "../i18n.ts";
import { songChordSection } from "../songChordsPanel.ts";

/** Browser state lives outside the DOM, so panel rebuilds keep it (PLAN.md §20.3). */
const chordUi: { open: boolean; spread: boolean; drop: boolean; filter: string; selected: number; selectedSong: boolean; pin: ChordPin | null } =
  { open: false, spread: false, drop: false, filter: "", selected: -1, selectedSong: false, pin: null };

/** A voiced note as the grid shows it. Outside MIDI 1 to 127 the engine still plays the voice, with its pitch capped. */
const voicedName = (n: number) => (n < 1 ? "▾" + noteName(n + 12 * Math.ceil((1 - n) / 12)) : n > 127 ? "▴" + noteName(n - 12 * Math.ceil((n - 127) / 12)) : noteName(n));

export function chordBrowser(app: App): HTMLElement {
  const target = app.chords.target();
  const cell = app.cell();
  const root = previewRoot(cell.note);
  const slot = app.chords.instrumentAt(target);
  const ins = app.song.instruments[slot - 1];
  const poly = !!ins && isPolyphonic(ins.type);
  const table = h("div", { class: "chord-grid" });
  const draw = () => {
    const f = chordUi.filter.trim().toLowerCase();
    const rows = CHORDS.filter((c) => !f || c.key.toLowerCase().includes(f) || c.label.toLowerCase().includes(f) || t(c.key).toLowerCase().includes(f));
    table.replaceChildren(
      h("span", {}), ...[0, 1, 2, 3].map((inv) => h("span", { class: "hint" }, t("inv {inv}", { inv }))),
      ...rows.flatMap((c) => [
        h("span", { class: "plabel", title: t(c.key) }, t(c.key)),
        ...[0, 1, 2, 3].map((inv) => {
          const chord = makeChord(c.id, inv, chordUi.spread, chordUi.drop);
          const notes = voiceChord(chord).map((n) => root + n);
          const outside = notes.some((n) => n < 1 || n > 127);
          const b = h("button", {
            class: `mini chord${chord === chordUi.selected && !chordUi.selectedSong ? " on" : ""}`,
            title: t("{chord}, inversion {inv}: click to hear, double-click or Enter to write", { chord: t(c.key), inv }) +
              (outside ? t(". ▾ and ▴ mark notes outside the MIDI range: they still sound, with the pitch capped.") : ""),
          }, notes.map(voicedName).join(" "));
          // The pin from the click that auditioned this voicing, or a fresh one for this cell.
          const pinFor = () => (chordUi.pin && !chordUi.pin.songChord && chordUi.pin.chord === chord ? chordUi.pin : app.chords.pin(target, chord));
          const apply = () => { if (app.chords.apply(pinFor())) b.blur(); };
          b.addEventListener("click", () => {
            chordUi.selected = chord;
            chordUi.selectedSong = false;
            chordUi.pin = app.chords.pin(target, chord);
            details.querySelectorAll(".chord.on").forEach((x) => x.classList.remove("on"));
            b.classList.add("on");
            void app.chords.audition(chordUi.pin);
          });
          b.addEventListener("dblclick", apply);
          b.addEventListener("keydown", (e) => {
            if (e.key !== "Enter") return;
            // Keep Enter from the tracker's own shortcut (accept ghosts).
            e.preventDefault();
            e.stopPropagation();
            apply();
          });
          return b;
        }),
      ]));
  };
  const filter = h("input", { type: "text", placeholder: t("filter, e.g. min"), value: chordUi.filter }) as HTMLInputElement;
  filter.addEventListener("input", () => { chordUi.filter = filter.value; draw(); });
  const toggle = (label: string, key: "spread" | "drop") => {
    const cb = h("input", { type: "checkbox", checked: chordUi[key] }) as HTMLInputElement;
    cb.addEventListener("change", () => { chordUi[key] = cb.checked; draw(); cb.blur(); });
    return h("label", { class: "param toggle" }, label, cb);
  };
  draw();
  const details = h("details", { class: "gen", open: chordUi.open },
    h("summary", {}, t("Chords")),
    h("p", { class: "hint" }, [
      cell.note >= 1 && cell.note <= 127
        ? t("Root {note}, instrument {slot} {name}.", { note: noteName(root), slot, name: ins?.name ?? t("(empty)") })
        : t("Root {note} (the cell has no note), instrument {slot} {name}.", { note: noteName(root), slot, name: ins?.name ?? t("(empty)") }),
      poly ? t("Click a voicing to hear it over the playing song. Double-click or Enter writes it into this cell.") :
        t("This instrument plays one note at a time, so auditions play the root only."),
    ].join(lang === "ja" ? "" : " ")),
    h("div", { class: "row" }, toggle(t("spread"), "spread"), toggle(t("drop"), "drop")),
    filter,
    table,
    songChordSection(app, target, root, chordUi, voicedName));
  details.addEventListener("toggle", () => { chordUi.open = details.open; });
  return details;
}
