// The Generate panel: generators that write ghost cells, and their variations.
import { CHANNEL_PARAMS, CHORDS, GLOBAL_PARAMS } from "../../contract.gen.ts";
import type { App } from "../../app/app.ts";
import { valueToByte } from "../../model/music.ts";
import {
  SCALES, STAB_RHYTHMS, acceptGhosts, applyGhosts, generateChordWalk, generateDensity, generateEuclid, generateMutate,
  generateSprinkle, hasGhosts, rejectGhosts,
  type ChordWalkParams, type DensityParams, type EuclidParams, type Ghost, type MutateOp, type Region,
} from "../../gen/generators.ts";
import { h } from "../dom.ts";
import { t } from "../i18n.ts";
import { blurAfter, type Panel } from "./common.ts";

// The instrument slots these generators write live in the app (app.genInst), so that structural
// slot edits can renumber them.
const euclidState: Omit<EuclidParams, "inst"> = { channel: 1, hits: 5, steps: 16, rotate: 2, rowsPerStep: 1, note: 60, vol: 40, humanise: 0.3, prob: 70, clear: true };
const walkState: Omit<ChordWalkParams, "inst"> = { channel: 4, key: 48, scale: "minor", vocabulary: [2, 3, 12], rhythm: "dub 3+3+2", barsPerChange: 2, vol: 50, throwChance: 0.2, prob: 100 };
const densityState: DensityParams = { channel: 1, density: 0.4, rowsPerStep: 1, humanise: 0.2, microJitter: 0, prob: 60 };
const mutateState = { op: "rotate" as MutateOp, amount: 2 };
const sprinkleState = { density: 0.4, throws: true, sendSwells: true, feedbackSwells: true };
let genSeed = 1;
type GenKind = "euclid" | "walk" | "density" | "mutate" | "sprinkle";
const GEN_LABELS: Record<GenKind, string> = { euclid: t("Euclidean"), walk: t("chord walker"), density: t("density"), mutate: t("mutate"), sprinkle: t("dub moves") };
let lastKind: GenKind = "euclid";
/** Variation browser: candidates of the last generator run, and the one being auditioned. */
let variations: { kind: GenKind; seeds: number[]; ghosts: Ghost[][]; region: Region; epoch: number; pattern: number } | null = null;
let chosen = -1;

/** The region a generator writes to: the selection for mutate, otherwise the cursor channel. */
function genRegion(app: App, kind: GenKind): Region {
  const ch = app.cursor.ch;
  return kind === "mutate" ? app.region() ?? { row0: 0, row1: app.rows - 1, ch0: ch, ch1: ch } : { row0: 0, row1: app.rows - 1, ch0: ch, ch1: ch };
}

function runGenerator(app: App, kind: GenKind, seed: number): Ghost[] {
  const p = app.pattern;
  const ch = app.cursor.ch;
  switch (kind) {
    case "euclid": return generateEuclid(p, { ...euclidState, channel: ch, inst: app.genInst.euclid, instruments: app.instruments }, seed);
    case "walk": return generateChordWalk(p, { ...walkState, channel: ch, inst: app.genInst.walk, instruments: app.instruments }, seed);
    case "density": return generateDensity(p, { ...densityState, channel: ch }, seed);
    case "mutate": return generateMutate(p, { ...mutateState, region: genRegion(app, "mutate") }, seed);
    case "sprinkle": {
      const sendSpec = CHANNEL_PARAMS.find((x) => x.key === "delaySend")!;
      const fbSpec = GLOBAL_PARAMS.find((x) => x.key === "delayFeedback")!;
      return generateSprinkle(p, {
        ...sprinkleState, channel: ch,
        baseSendByte: valueToByte(sendSpec, app.song.channels[ch].params[sendSpec.index]),
        baseFeedbackByte: valueToByte(fbSpec, app.song.globals[fbSpec.index]),
      }, seed);
    }
  }
}

/** Replace the ghosts in a region with a new set. */
function showGhosts(app: App, region: Region, ghosts: Ghost[]) {
  app.edit(() => {
    rejectGhosts(app.pattern, region);
    applyGhosts(app.pattern, ghosts);
  }, { snapshot: false });
}

/** Candidates belong to the song and pattern they were made from. Drop them if either changed. */
function currentVariations(app: App) {
  if (variations && (variations.epoch !== app.epoch || variations.pattern !== app.editPattern)) {
    variations = null;
    chosen = -1;
  }
  return variations;
}

export function chooseVariation(app: App, i: number) {
  const variations = currentVariations(app);
  if (!variations?.ghosts[i]) return;
  chosen = i;
  showGhosts(app, variations.region, variations.ghosts[i]);
  if (!app.auditionGhosts) app.setAudition(true);
  app.say(t("Auditioning variation {i} of {n} (seed {seed}). Enter keeps it.", { i: i + 1, n: variations.ghosts.length, seed: variations.seeds[i] }));
}

export const genPanel: Panel = {
  id: "gen", title: t("Generate"),
  sig: (app) => `${app.cursor.ch}:${app.editPattern}:${hasGhosts(app.pattern)}:${app.auditionGhosts}:${chosen}:${currentVariations(app)?.seeds.join()}:${!!app.region()}`,
  build(app) {
    currentVariations(app);
    const ch = app.cursor.ch;
    const numIn = (label: string, obj: any, key: string, min: number, max: number, step = 1) =>
      h("label", { class: "param" }, h("span", { class: "plabel" }, label),
        blurAfter(h("input", { type: "number", min, max, step, value: obj[key], onchange: (e: Event) => (obj[key] = Number((e.target as HTMLInputElement).value)) })));
    const selIn = (label: string, obj: any, key: string, options: string[]) => {
      const s = h("select", { class: "pselect", onchange: (e: Event) => (obj[key] = (e.target as HTMLSelectElement).value) });
      for (const o of options) s.append(h("option", { value: o, selected: obj[key] === o }, t(o)));
      return h("label", { class: "param" }, h("span", { class: "plabel" }, label), blurAfter(s));
    };
    const checkIn = (label: string, obj: any, key: string) =>
      h("label", { class: "param toggle" }, blurAfter(h("input", { type: "checkbox", checked: obj[key], onchange: (e: Event) => (obj[key] = (e.target as HTMLInputElement).checked) })), label);
    const seedIn = h("input", { type: "number", value: genSeed, onchange: (e: Event) => (genSeed = Number((e.target as HTMLInputElement).value) | 0) });
    const run = (kind: GenKind, reroll: boolean) => {
      if (reroll) genSeed = (Math.random() * 1e9) | 0;
      seedIn.value = String(genSeed);
      lastKind = kind;
      variations = null;
      chosen = -1;
      app.snapshot();
      showGhosts(app, genRegion(app, kind), runGenerator(app, kind, genSeed));
      app.say(t("{gen} ghosts on channel {ch} (seed {seed}). Enter accepts, Backspace rejects.", { gen: GEN_LABELS[kind], ch: app.cursor.ch + 1, seed: genSeed }));
    };
    const makeVariations = () => {
      const base = (Math.random() * 1e9) | 0;
      const seeds = [0, 1, 2, 3].map((i) => (base + i * 7919) >>> 0);
      app.snapshot();
      variations = { kind: lastKind, seeds, ghosts: seeds.map((sd) => runGenerator(app, lastKind, sd)), region: genRegion(app, lastKind), epoch: app.epoch, pattern: app.editPattern };
      chooseVariation(app, 0);
    };
    const buttons = (kind: GenKind) => h("div", { class: "row buttons" },
      h("button", { class: "primary", onclick: () => run(kind, false) }, t("Generate")),
      h("button", { onclick: () => run(kind, true) }, t("Reroll")));
    const vocab = h("div", { class: "chips" }, ...CHORDS.map((c) => {
      const cb = h("input", { type: "checkbox", checked: walkState.vocabulary.includes(c.id), onchange: (e: Event) => {
        const on = (e.target as HTMLInputElement).checked;
        walkState.vocabulary = on ? [...walkState.vocabulary, c.id] : walkState.vocabulary.filter((x) => x !== c.id);
      } });
      return h("label", { class: "chip" }, blurAfter(cb), t(c.key));
    }));
    const section = (title: string, open: boolean, ...body: (HTMLElement | null)[]) =>
      h("details", { class: "gen", open }, h("summary", {}, title), ...body);
    // A clicked button gives up focus, because a panel with focus in it is not drawn again when the cursor changes channel.
    const release = (e: Event) => (e.target as HTMLElement).closest("button")?.blur();
    return h("div", { class: "panel-body", onclick: release },
      h("p", { class: "hint" }, t("Target: channel {ch} ({name}). Generators write ghost cells and never touch locked cells.", { ch: ch + 1, name: app.song.channels[ch].name })),
      h("div", { class: "row" },
        h("label", { class: "param" }, h("span", { class: "plabel" }, t("seed")), blurAfter(seedIn)),
        h("label", { class: "param toggle" }, t("audition ghosts"), blurAfter(h("input", { type: "checkbox", checked: app.auditionGhosts, onchange: (e: Event) => app.setAudition((e.target as HTMLInputElement).checked) })))),
      h("div", { class: "row buttons" },
        h("button", { onclick: () => { let n = 0; app.edit(() => { n = acceptGhosts(app.pattern, null); }); variations = null; chosen = -1; app.say(t("Accepted {n} ghost cells.", { n })); }, disabled: !hasGhosts(app.pattern) }, t("Accept all")),
        h("button", { onclick: () => { let n = 0; app.edit(() => { n = rejectGhosts(app.pattern, null); }); variations = null; chosen = -1; app.say(t("Rejected {n} ghost cells.", { n })); }, disabled: !hasGhosts(app.pattern) }, t("Reject all"))),
      h("h4", {}, t("Variations")),
      h("p", { class: "hint" }, t("Four candidates from the last generator ({gen}). Click one, or press Alt+1 to Alt+4, to hear it while playing.", { gen: GEN_LABELS[lastKind] })),
      h("div", { class: "row buttons" },
        h("button", { onclick: makeVariations }, t("Make 4")),
        ...[0, 1, 2, 3].map((i) => h("button", { class: chosen === i ? "on" : "", disabled: !variations, onclick: () => chooseVariation(app, i) }, String(i + 1)))),
      section(t("Euclidean rhythm"), true,
        h("div", { class: "grid2" },
          numIn(t("hits"), euclidState, "hits", 0, 64), numIn(t("steps"), euclidState, "steps", 1, 64),
          numIn(t("rotate"), euclidState, "rotate", 0, 63), numIn(t("rows per step"), euclidState, "rowsPerStep", 1, 16),
          numIn(t("note"), euclidState, "note", 1, 127), numIn(t("instrument"), app.genInst, "euclid", 1, app.instruments),
          numIn(t("volume"), euclidState, "vol", 1, 64), numIn(t("humanise"), euclidState, "humanise", 0, 1, 0.05),
          numIn(t("off-beat prob %"), euclidState, "prob", 0, 100)),
        buttons("euclid")),
      section(t("Chord walker"), false,
        h("div", { class: "grid2" },
          numIn(t("key (MIDI)"), walkState, "key", 24, 84), selIn(t("scale"), walkState, "scale", Object.keys(SCALES)),
          selIn(t("rhythm"), walkState, "rhythm", Object.keys(STAB_RHYTHMS)), numIn(t("bars per change"), walkState, "barsPerChange", 0, 4),
          numIn(t("instrument"), app.genInst, "walk", 1, app.instruments), numIn(t("volume"), walkState, "vol", 1, 64),
          numIn(t("throw chance"), walkState, "throwChance", 0, 1, 0.05), numIn(t("off-beat prob %"), walkState, "prob", 0, 100)),
        h("p", { class: "hint" }, t("Chord vocabulary")), vocab,
        buttons("walk")),
      section(t("Density and humanise"), false,
        h("p", { class: "hint" }, t("Thins or fills the channel towards a density. Weak positions go first; new hits favour offbeats.")),
        h("div", { class: "grid2" },
          numIn(t("density 0-1"), densityState, "density", 0, 1, 0.05), numIn(t("rows per step"), densityState, "rowsPerStep", 1, 16),
          numIn(t("humanise 0-1"), densityState, "humanise", 0, 1, 0.05), numIn(t("micro jitter"), densityState, "microJitter", 0, 48),
          numIn(t("new hit prob %"), densityState, "prob", 0, 100)),
        buttons("density")),
      section(t("Mutate"), false,
        h("p", { class: "hint" }, app.region() ? t("Works on the selection.") : t("Works on the cursor channel. Select a block to limit it.")),
        h("div", { class: "grid2" },
          selIn(t("operation"), mutateState, "op", ["rotate", "reverse", "swap", "shuffle velocity"]),
          numIn(t("amount"), mutateState, "amount", -63, 63, 0.1)),
        buttons("mutate")),
      section(t("Dub moves"), false,
        h("p", { class: "hint" }, t("Adds throws (T00) on hits near bar ends, delay send swells and feedback swells on the cursor channel.")),
        h("div", { class: "grid2" }, numIn(t("density 0-1"), sprinkleState, "density", 0, 1, 0.05)),
        h("div", { class: "row" }, checkIn(t("throws"), sprinkleState, "throws"), checkIn(t("send swells"), sprinkleState, "sendSwells"), checkIn(t("feedback swells"), sprinkleState, "feedbackSwells")),
        buttons("sprinkle")),
    );
  },
};
