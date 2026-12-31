// The Keys panel: shortcuts and effect commands.
import { COMMANDS } from "../../contract.gen.ts";
import { h } from "../dom.ts";
import { t } from "../i18n.ts";
import type { Panel } from "./common.ts";

const KEYS: [string, string][] = [
  ["Space / Shift+Space", t("play or stop / play from cursor row (on release)")],
  [t("Arrows, PgUp/PgDn, Home/End, Tab"), t("move")],
  [t("Shift+arrows, Ctrl+A"), t("select (Ctrl+A again: whole pattern)")],
  [t("Z–M, Q–P rows"), t("notes (two octaves), preview while held")],
  ["1", t("note off")],
  ["[ ]  /  { }", t("octave  /  edit step")],
  ["Delete / Shift+Delete", t("clear field / clear cells")],
  ["Ctrl+C X V, Ctrl+Z Y", t("copy, cut, paste, undo, redo")],
  ["Alt+Up/Down (+Shift)", t("transpose a semitone (octave)")],
  ["Enter / Backspace", t("accept / reject ghost cells")],
  ["\\", t("lock or unlock cells")],
  [t("Chord column"), t(", . cycle type, 0-9 type, I inversion, O spread, P drop")],
  [t("Effect column"), t("type a command letter, then two hex digits")],
  ["Ctrl+Left/Right", t("previous / next order entry")],
  ["`", t("perform mode: hold 1-8 for delay throws")],
  [t("wheel"), t("move through the rows (Alt: a beat at a time)")],
  [t("Shift+wheel, sideways swipe"), t("scroll the channels")],
  [t("Ctrl+wheel, pinch"), t("zoom the grid (or − + fit in the top bar)")],
  [t("Space+drag"), t("pan the grid: channels sideways, rows up and down")],
  [t("Space+wheel"), t("zoom the grid")],
  [t("Horizontal layout"), t("Left and Right move through the rows; Up and Down through the fields")],
  ["Esc", t("clear selection, silence")],
  [t("Touch: tap"), t("move the cursor")],
  [t("Touch: drag"), t("scroll the rows or the channels")],
  [t("Touch: press and hold, then drag"), t("select cells")],
  [t("Touch: two fingers"), t("zoom the grid")],
];

export const helpPanel: Panel = {
  id: "help", title: t("Keys"),
  sig: () => "help",
  build: () => h("div", { class: "panel-body" },
    h("table", { class: "keys" }, ...KEYS.map(([k, d]) => h("tr", {}, h("th", {}, k), h("td", {}, d)))),
    h("h4", {}, t("Effect commands")),
    h("table", { class: "keys" }, ...COMMANDS.map((c) => h("tr", {}, h("th", {}, `${c.letter}xx`), h("td", {}, t(c.doc))))),
  ),
};
