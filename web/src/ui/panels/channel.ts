// The Mixer panel: the settings of the channel under the cursor.
import { CH, CHANNEL_PARAMS, G, LFO_SHAPES, LFO_SYNCS, LFO_TARGETS, LIMITS, type ParamSpec } from "../../contract.gen.ts";
import { h, keyLabel, paramControl } from "../dom.ts";
import { t } from "../i18n.ts";
import { effectsSection, insertsSig } from "../effects.ts";
import { channelId } from "../../model/params.ts";
import type { Panel } from "./common.ts";

export const mixerPanel: Panel = {
  id: "mixer", title: t("Mixer"),
  sig: (app) => `${app.channels}:${app.cursor.ch}:${app.song.channels[app.cursor.ch].name}:${app.song.globals[G.duckRouting]}:${app.song.channels[app.cursor.ch].params[CH.lfoSync] ? 1 : 0}:${insertsSig(app.song.channels[app.cursor.ch].inserts)}`,
  build(app) {
    const ch = app.cursor.ch;
    const chan = () => app.song.channels[ch];
    const ctl = (p: ParamSpec, enumLabels?: readonly string[]) => paramControl({
      spec: p, enumLabels, paramId: channelId(ch, p.index),
      get: () => app.song.channels[ch].params[p.index],
      begin: () => app.snapshot(),
      set: (v) => {
        app.song.channels[ch].params[p.index] = v;
        app.baseEdited(channelId(ch, p.index));
        app.sync();
        // Sync changes which controls the panel shows, so it rebuilds however the value was set.
        if (p.index === CH.lfoSync) app.changed();
      },
    });
    const by = (k: string) => CHANNEL_PARAMS.find((p) => p.key === k)!;
    const nameIn = h("input", { type: "text", value: chan().name, maxlength: 10 });
    nameIn.addEventListener("change", () => { app.edit(() => (chan().name = nameIn.value || `ch${ch + 1}`)); nameIn.blur(); });
    // Removing a channel is destructive, so it asks first, as deleting a preset does. It can be undone.
    const remove = () => {
      if (confirm(t("Remove channel {ch} ({name})? Its cells, lanes, macro targets and MIDI bindings go, and the channels after it move down one. Undo brings it back.", { ch: ch + 1, name: chan().name }))) app.structure.removeChannel(ch);
    };
    return h("div", { class: "panel-body" },
      h("p", { class: "hint" }, t("Channel {ch} of {n}. Tab moves to the next channel.", { ch: ch + 1, n: app.channels })),
      h("div", { class: "row buttons" },
        h("button", { title: t("Add a channel after the last one, with default settings"), disabled: app.channels >= LIMITS.channels, onclick: () => app.structure.addChannel() }, t("+ Channel")),
        h("button", { title: t("Remove this channel and close the gap"), disabled: app.channels <= 1, onclick: remove }, t("Remove channel"))),
      h("label", { class: "param" }, h("span", { class: "plabel" }, t("name")), nameIn),
      ...["volume", "pan", "delaySend", "reverbSend", "duckAmount", "mute"].map((k) => ctl(by(k))),
      ...effectsSection(app, ch),
      h("h4", {}, t("Send ducking")),
      h("p", { class: "hint" }, app.song.globals[G.duckRouting] ? t("Each send ducks by its own amount.") : t("Linked routing: sends duck with the dry signal. Choose independent routing in the Dub bus tab.")),
      ...["delaySendDuckAmount", "reverbSendDuckAmount", "throwDuckAmount"].map((k) => ctl(by(k))),
      paramControl({
        // Only the song's own slots, 1 to M.
        spec: by("defaultInstrument"), enumLabels: app.song.instruments.map((ins, i) => `${i + 1} ${ins?.name ?? t("(empty)")}`),
        enumValues: app.song.instruments.map((_, i) => i + 1),
        get: () => chan().params[by("defaultInstrument").index], begin: () => app.snapshot(),
        set: (v) => { chan().params[by("defaultInstrument").index] = v; app.sync(); },
      }),
      h("h4", {}, "LFO"),
      ctl(by("lfoSync"), LFO_SYNCS.map((d) => t(d.label))),
      ...(chan().params[CH.lfoSync]
        ? [h("p", { class: "hint" }, t("Synced: the LFO follows the song position, and the rate is ignored. Phase moves the cycle earlier, in fractions of a cycle.")), ctl(by("lfoPhase"))]
        : [ctl(by("lfoRate"))]),
      ctl(by("lfoDepth")), ctl(by("lfoTarget"), LFO_TARGETS.map(keyLabel)), ctl(by("lfoShape"), LFO_SHAPES.map((x) => t(x))),
    );
  },
};
