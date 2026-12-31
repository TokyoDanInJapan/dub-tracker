// Structural edits: they change how many of something the song has, or its numbering, so
// everything that names it by number has to follow, and most of them wait for playback to stop.
import { LIMITS, LOAD_MODE, decodeInsertParamId, decodeInstrumentParamId } from "../contract.gen.ts";
import { addChannel, canAddChannel, canRemoveChannel, idAfterRemove, removeChannel } from "../model/channels.ts";
import {
  addInstrument, canAddInstrument, canRemoveInstrument, instrumentIdAfter, moveInstrument, refAfter, removeInstrument,
  type SlotEdit, type SlotMap,
} from "../model/instruments.ts";
import { remapSongLanes, type OrderEdit, type SongLane } from "../model/songLanes.ts";
import { setPatternRows, validRows } from "../model/patternRows.ts";
import { MAX_INSTRUMENTS, channelCount, newPattern, type Song } from "../model/song.ts";
import { t } from "../ui/i18n.ts";
import type { App } from "./app.ts";
import type { HeldSlot } from "./history.ts";

/** Adds, removes and moves order entries, channels, effects and instrument slots. */
export class Structure {
  private app: App;

  constructor(app: App) {
    this.app = app;
  }

  // ------------------------------------------------------------------ patterns and order list

  newPatternAfter(duplicate: boolean) {
    if (this.blockStructuralEdit()) return;
    if (this.app.song.patterns.length >= LIMITS.maxPatterns) return this.app.say(t("Pattern limit reached."));
    if (this.app.song.order.length >= LIMITS.maxOrders) return this.app.say(t("Order list is full."));
    // Duplicate copies this entry's song lane points into the new entry. New starts empty.
    const lanes = this.remapOrNull({ kind: "insert", at: this.app.orderIndex + 1, copyFrom: duplicate ? this.app.orderIndex : undefined });
    if (!lanes) return;
    this.app.edit((s) => {
      const p = duplicate ? structuredClone(this.app.pattern) : newPattern("", channelCount(s));
      if (!duplicate) setPatternRows(p, this.app.rows);
      p.name = duplicate ? `${this.app.pattern.name}+` : `p${String(s.patterns.length).padStart(2, "0")}`;
      s.patterns.push(p);
      s.order.splice(this.app.orderIndex + 1, 0, s.patterns.length - 1);
      s.songLanes = lanes;
    });
    this.app.selectOrder(this.app.orderIndex + 1);
  }

  /** Set how many rows the edited pattern plays. The rows past its end keep what they hold. */
  setRows(rows: number) {
    const n = validRows(rows);
    if (n === this.app.rows) return this.app.changed();
    if (this.app.status?.playing) { this.app.say(t("Stop playback to change a pattern's length.")); return; }
    this.app.edit(() => setPatternRows(this.app.pattern, n));
    this.app.selAnchor = null;
    this.app.changed();
  }

  /** Repeat the current entry after itself, with its song lane points. */
  orderRepeat() {
    if (this.blockStructuralEdit()) return;
    if (this.app.song.order.length >= LIMITS.maxOrders) return this.app.say(t("Order list is full."));
    const lanes = this.remapOrNull({ kind: "insert", at: this.app.orderIndex + 1, copyFrom: this.app.orderIndex });
    if (!lanes) return;
    this.app.edit((s) => {
      s.order.splice(this.app.orderIndex + 1, 0, s.order[this.app.orderIndex]);
      s.songLanes = lanes;
    });
  }

  /** Remove the current entry and its song lane points. */
  orderRemove() {
    if (this.blockStructuralEdit()) return;
    if (this.app.song.order.length <= 1) return;
    const lanes = this.remapOrNull({ kind: "remove", at: this.app.orderIndex });
    if (!lanes) return;
    this.app.edit((s) => {
      s.order.splice(this.app.orderIndex, 1);
      s.songLanes = lanes;
    });
    this.app.selectOrder(Math.min(this.app.orderIndex, this.app.song.order.length - 1));
  }

  /**
   * While playing, queued rows and the heard position still refer to the old order list, so
   * structural order edits wait until playback stops.
   */
  private blockStructuralEdit(): boolean {
    if (!this.app.status?.playing) return false;
    this.app.say(t("Stop playback to insert, repeat or remove order entries."));
    return true;
  }

  /** Song lanes after an order edit, or null (with a message) if a lane would pass its cap. */
  private remapOrNull(edit: OrderEdit): SongLane[] | null {
    const lanes = remapSongLanes(this.app.song.songLanes, edit);
    if (!lanes) this.app.say(t("Not changed: a song lane would pass {n} points, or all the song lanes {total}.", { n: LIMITS.maxSongLanePoints, total: LIMITS.maxSongLanePointsTotal }));
    return lanes;
  }

  // ------------------------------------------------------------------ channels

  /** While playing, a change of channel count waits for stop: the engine needs a replace load. */
  private blockChannelEdit(): boolean {
    if (!this.app.status?.playing && this.app.pendingPlay === null) return false;
    this.app.say(t("Stop playback to add or remove channels."));
    return true;
  }

  /** Append a channel with default settings, as one undo step, and move the cursor to it. */
  addChannel() {
    if (this.blockChannelEdit()) return;
    if (!canAddChannel(this.app.song)) return this.app.say(t("A song has at most {n} channels.", { n: LIMITS.channels }));
    this.app.snapshot();
    const ch = addChannel(this.app.song);
    this.app.cursor = { ...this.app.cursor, ch, field: 0 };
    this.afterStructuralEdit();
    this.app.say(t("Added channel {ch}.", { ch: ch + 1 }));
  }

  /**
   * Remove channel k and close the gap, as one undo step: its cells, settings,
   * lanes, macro targets and MIDI bindings go, and higher channels move down one. The caller asks
   * the user first.
   */
  removeChannel(k: number) {
    if (this.blockChannelEdit()) return;
    if (!(k >= 0 && k < this.app.channels)) return;
    if (!canRemoveChannel(this.app.song)) return this.app.say(t("A song needs at least one channel."));
    // The channels after k move down one, so solo would land on the wrong ones.
    this.app.solo.clear();
    const name = this.app.song.channels[k].name;
    this.app.snapshot(true);
    removeChannel(this.app.song, k);
    this.app.midi?.remapBindings((id) => idAfterRemove(id, k));
    const at = (ch: number) => Math.min(ch > k ? ch - 1 : ch, this.app.channels - 1);
    this.app.cursor = { ...this.app.cursor, ch: at(this.app.cursor.ch) };
    if (this.app.selAnchor) this.app.selAnchor = { ...this.app.selAnchor, ch: at(this.app.selAnchor.ch) };
    this.afterStructuralEdit();
    this.app.say(t("Removed channel {ch} ({name}).", { ch: k + 1, name }));
  }

  /**
   * A structural edit of channel ch's effects: add, remove, move, change type or
   * paste. One undo step. `fn` edits the song and returns the id map it applied to lanes and
   * macros, and MIDI bindings follow the same map. Live overrides on the channel's effects are
   * dropped first, because their slots may now hold something else. It is an edit load, so the
   * music plays on: a slot whose type changed starts clean and fades in.
   */
  insertEdit(ch: number, fn: (song: Song) => ((id: number) => number | null) | void) {
    this.app.snapshot(true);
    this.app.overrides.drop(this.app.overrides.heldIds().filter((id) => decodeInsertParamId(id)?.ch === ch));
    const map = fn(this.app.song);
    if (map) this.app.midi?.remapBindings(map);
    this.app.sync();
    this.app.changed();
  }

  // ------------------------------------------------------------------ instrument slots

  /** Keep the selected slot and the generators' slots within 1..M. */
  clampSlots() {
    const m = this.app.instruments;
    const fit = (s: number) => Math.max(1, Math.min(m, Math.round(s) || 1));
    this.app.currentInst = fit(this.app.currentInst);
    this.app.genInst.euclid = fit(this.app.genInst.euclid);
    this.app.genInst.walk = fit(this.app.genInst.walk);
  }

  /**
   * While playing or preparing a chase, a structural instrument edit waits for stop: it needs a
   * replace load, which would stop the music.
   */
  blockInstrumentEdit(): boolean {
    if (!this.app.transportActive) return false;
    this.app.say(t("Stop playback to add, remove or move instrument slots."));
    return true;
  }

  /** Append an empty instrument slot, as one undo step, and select it. */
  addInstrumentSlot() {
    if (this.blockInstrumentEdit()) return;
    if (!canAddInstrument(this.app.song)) return this.app.say(t("A song has at most {n} instruments.", { n: MAX_INSTRUMENTS }));
    const slot = this.app.instruments + 1;
    this.instrumentEdit(addInstrument, slot);
    this.app.say(t("Added instrument slot {slot}.", { slot }));
  }

  /**
   * Remove instrument slot k (1-based) and close the gap, as one undo step.
   * References to higher slots move down one. Cells, ghosts and channel defaults that named k
   * fall back to slot 1. The caller asks the user first.
   */
  removeInstrumentSlot(k: number) {
    if (this.blockInstrumentEdit()) return;
    if (!(Number.isInteger(k) && k >= 1 && k <= this.app.instruments)) return;
    if (!canRemoveInstrument(this.app.song)) return this.app.say(t("A song needs at least one instrument slot."));
    const name = this.app.song.instruments[k - 1]?.name ?? t("(empty)");
    this.instrumentEdit((s) => removeInstrument(s, k));
    this.app.say(t("Removed instrument slot {slot} ({name}).", { slot: k, name }));
  }

  /** Move instrument slot `from` to position `to` (both 1-based), as one undo step. Every note keeps its instrument. */
  moveInstrumentSlot(from: number, to: number) {
    if (this.blockInstrumentEdit()) return;
    const m = this.app.instruments;
    if (!(Number.isInteger(from) && from >= 1 && from <= m && Number.isInteger(to) && to >= 1 && to <= m) || from === to) return;
    this.instrumentEdit((s) => moveInstrument(s, from, to));
    this.app.say(t("Moved instrument slot {from} to {to}.", { from, to }));
  }

  /**
   * Run a structural instrument edit as one undo step. What names slots by number outside the
   * song follows the edit (a slot that went falls back to slot 1), auditions in flight and pinned
   * targets are dropped, and the engine gets a replace load. `select` is the slot to select.
   */
  private instrumentEdit(fn: (song: Song) => SlotEdit, select?: number) {
    // The contract keeps instrument ids out of MIDI bindings. If any are stored, they follow too.
    const bound = !!this.app.midi && [...this.app.midi.bindings.values()].some((id) => decodeInstrumentParamId(id));
    const step = this.app.snapshot(bound);
    const { forward, back } = fn(this.app.song);
    step.slots = { to: back, from: forward, lost: this.remapHeldSlots(forward) };
    if (bound) this.app.midi!.remapBindings((id) => instrumentIdAfter(id, forward));
    if (select !== undefined) this.app.currentInst = select;
    this.clampSlots();
    this.afterStructuralEdit();
  }

  /**
   * Move the slots that the app holds by number, outside the song: the selected ones and the
   * clipboard's. Those that fell back to slot 1 are returned, and an undo passes them back as
   * `lost`, to put back unless they have changed since.
   */
  remapHeldSlots(map: SlotMap, lost: readonly HeldSlot[] = []): HeldSlot[] {
    const back = lost.filter((h) => h.at[h.key] === 1);
    const fell: HeldSlot[] = [];
    const move = (at: Record<string, number>, key: string) => {
      const was = at[key];
      if (was >= 1 && map(was) === null) fell.push({ at, key, was });
      at[key] = refAfter(map, was);
    };
    move(this.app as unknown as Record<string, number>, "currentInst");
    move(this.app.genInst, "euclid");
    move(this.app.genInst, "walk");
    for (const c of this.app.block.copied) move(c as unknown as Record<string, number>, "inst");
    for (const h of back) h.at[h.key] = h.was;
    return fell;
  }

  /** After an edit of the channel or instrument slots: drop what named them by number, and replace the song in the engine. */
  private afterStructuralEdit() {
    this.app.overrides.releaseAll();
    this.app.previews.cancel();
    this.app.epoch++; // pinned chord and preset targets name channels and slots by number
    this.app.endRecordRun();
    this.app.sync(LOAD_MODE.replace);
    this.app.changed();
  }
}
