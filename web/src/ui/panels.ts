// The side panel: the rail, the tabs and which panel shows. Each panel is a file in panels/.
import { INSTRUMENT_TYPES } from "../contract.gen.ts";
import type { App } from "../app/app.ts";
import { h, type ParamEl } from "./dom.ts";
import { flowKnobs } from "./knob.ts";
import { t } from "./i18n.ts";
import { automationView, buildAutomationPanel } from "./automation.ts";
import { referencePanel } from "./referencePanel.ts";
import { samplesPanel } from "./samplesPanel.ts";
import { cellPanel } from "./panels/cell.ts";
import { mixerPanel } from "./panels/channel.ts";
import type { Panel } from "./panels/common.ts";
import { dubPanel } from "./panels/dubBus.ts";
import { genPanel } from "./panels/generate.ts";
import { helpPanel } from "./panels/help.ts";
import { instPanel } from "./panels/instruments.ts";
import { performPanel } from "./panels/perform.ts";
import { songPanel } from "./panels/song.ts";

const automationPanel: Panel = {
  id: "auto", title: t("Automation"),
  // Each view has its own signature: the Song view must not rebuild when playback changes pattern.
  sig: (app) => automationView.song
    ? `song:${app.song.order.length}:${JSON.stringify(app.song.songLanes.map((l) => [l.target, l.interp]))}`
    : `pattern:${app.editPattern}:${JSON.stringify(app.pattern.lanes.map((l) => [l.target, l.interp]))}`,
  build: (app) => buildAutomationPanel(app),
};

// "AUTO" says that the param has automation, not that a lane is what sounds now: a lane can be
// empty at this row, or a command can win over it.
const STATE_LABELS = { rec: t("REC"), latch: t("LATCH"), live: t("LIVE"), lane: t("AUTO") };

/**
 * Badge each control by where its value comes from, and show its value again: the
 * same param can be on screen twice, in the mixer console and a side panel, and an edit in one
 * must show in the other.
 */
export function showParamStates(app: App, root: Element) {
  for (const el of root.querySelectorAll<ParamEl>("[data-param-id]")) {
    el.sync?.();
    const state = app.paramState(Number(el.dataset.paramId));
    if ((el.dataset.state ?? null) === state) continue;
    if (state) { el.dataset.state = state; el.dataset.stateLabel = STATE_LABELS[state]; }
    else { delete el.dataset.state; delete el.dataset.stateLabel; }
  }
}

export const PANELS: Panel[] = [cellPanel, genPanel, performPanel, automationPanel, mixerPanel, dubPanel, instPanel, samplesPanel, referencePanel, songPanel, helpPanel];

/** The rail's places: each holds a few panels, shown as tabs above the panel. */
interface Group { id: string; title: string; icon: string; panels: string[] }
export const GROUPS: Group[] = [
  { id: "edit", title: t("Edit"), icon: "M4 20h4L19 9l-4-4L4 16z M13 7l4 4", panels: ["cell", "gen"] },
  { id: "sound", title: t("Sound"), icon: "M3 12h3l3-7 4 14 3-7h5", panels: ["inst", "samples"] },
  { id: "mix", title: t("Mix"), icon: "M6 4v16M12 4v16M18 4v16M4 15h4M10 8h4M16 12h4", panels: ["mixer", "dub"] },
  { id: "move", title: t("Move"), icon: "M3 17c4 0 4-10 9-10s5 10 9 10", panels: ["auto", "perform"] },
  { id: "song", title: t("Song"), icon: "M4 6h16M4 12h10M4 18h13", panels: ["song", "ref"] },
  { id: "help", title: t("Help"), icon: "M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.8.4-1 1-1 1.9M12 17v.5", panels: ["help"] },
];

/** What the panel is editing, for the breadcrumb above it. */
function crumb(app: App, p: Panel): string {
  const ch = app.cursor.ch, chan = app.song.channels[ch];
  switch (p.id) {
    case "cell": case "gen": case "mixer": return t("Channel {ch} {name}", { ch: ch + 1, name: chan?.name ?? "" });
    case "inst": {
      const ins = app.song.instruments[app.currentInst - 1];
      return t("Instrument {slot} {name}", { slot: app.currentInst, name: ins ? `${ins.name} (${t(INSTRUMENT_TYPES.find((x) => x.id === ins.type)?.key ?? "")})` : t("(empty)") });
    }
    case "auto": return t("Pattern {p} {name}", { p: app.editPattern, name: app.pattern.name });
    case "song": case "ref": return app.song.name;
    default: return "";
  }
}

const svgIcon = (d: string) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  s.append(path);
  return s;
};

export function installPanels(app: App, rail: HTMLElement, tabs: HTMLElement, crumbs: HTMLElement, host: HTMLElement, onRail: (again: boolean) => void = () => {}) {
  const byId = (id: string) => PANELS.find((p) => p.id === id)!;
  let active = PANELS[0];
  let lastSig = "";
  let lastEpoch = app.epoch;
  /** The panel each group showed last, so a group opens where you left it. */
  const lastIn = new Map(GROUPS.map((g) => [g.id, g.panels[0]]));
  const groupOf = (p: Panel) => GROUPS.find((g) => g.panels.includes(p.id))!;
  const railButtons = GROUPS.map((g) => {
    const b = h("button", { class: "rail-btn", title: g.panels.map((id) => byId(id).title).join(", ") }, svgIcon(g.icon), h("span", {}, g.title));
    b.addEventListener("click", () => { const again = groupOf(active) === g; show(lastIn.get(g.id)!); onRail(again); b.blur(); });
    rail.append(b);
    return b;
  });
  const show = (id: string) => {
    const next = PANELS.find((p) => p.id === id) ?? active;
    // The panel already showing stays as it is: rebuilding it would drop its focus and open sections.
    if (next === active && lastSig) return;
    active = next;
    lastIn.set(groupOf(active).id, active.id);
    lastSig = "";
    refresh(true);
  };
  const refresh = (force = false) => {
    const sig = `${active.id}|${app.epoch}|${active.sig(app)}`;
    crumbs.textContent = crumb(app, active);
    if (!force && sig === lastSig) return;
    // Keep a focused control alive while its value changes, except after a song change.
    if (!force && app.epoch === lastEpoch && host.contains(document.activeElement) && document.activeElement !== document.body) return;
    lastSig = sig;
    lastEpoch = app.epoch;
    const group = groupOf(active);
    railButtons.forEach((b, i) => b.classList.toggle("on", GROUPS[i] === group));
    tabs.replaceChildren(...group.panels.map((id) => {
      const p = byId(id);
      return h("button", { class: p === active ? "on" : "", onclick: (e: Event) => { show(id); (e.currentTarget as HTMLElement).blur(); } }, p.title);
    }));
    host.replaceChildren(active.build(app));
    flowKnobs(host);
    showParamStates(app, host);
  };
  app.subscribe(() => { refresh(); showParamStates(app, host); });
  // A rebuild skipped while a control had focus happens once focus leaves the panel.
  host.addEventListener("focusout", () => setTimeout(() => refresh()));
  refresh(true);
  return { show, get active() { return active.id; } };
}
