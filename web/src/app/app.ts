// Application state: the song, cursor and selection, the engine and its transport, and live moves.
// The other areas are parts of App, one file each: see the fields after `epoch`.
import { Loading } from "./loading.ts";
import { SampleManager } from "./samples.ts";
import { CH, LOAD_MODE } from "../contract.gen.ts";
import { Engine, type EngineStatus } from "../audio/engine.ts";
import { starterSong } from "../model/starter.ts";
import { channelId } from "../model/params.ts";
import { LiveOverrides } from "./overrides.ts";
import { Monitor } from "./monitor.ts";
import { PreviewPlayer } from "./preview.ts";
import { recordMoves, recordSongMoves } from "../ui/automation.ts";
import {
  ROWS, cellIndex, channelCount, expectedLatencyFrames, instrumentCount, isLocked, newPattern, parseSong,
  serialiseSong, type Cell, type Pattern, type Song,
} from "../model/song.ts";
import type { Region } from "../gen/generators.ts";
import type { Midi } from "./live.ts";
import { BlockEdits } from "./block.ts";
import { ChordAuditions } from "./chords.ts";
import { History, type UndoStep } from "./history.ts";
import { MacroControls } from "./macros.ts";
import { songPosition, type SongPosition } from "./position.ts";
import { PresetStore } from "./presetStore.ts";
import { Solo } from "./solo.ts";
import { Structure } from "./structure.ts";
import { t } from "../ui/i18n.ts";
import { patternRows } from "../model/patternRows.ts";

export const FIELDS = 14; // sub-columns per channel, see grid.ts

export interface Cursor { row: number; ch: number; field: number }

const AUTOSAVE_KEY = "dubtracker.autosave";

const PREROLL_KEY = "dubtracker.preroll";
function loadPreroll(): 0 | 1 | 2 {
  try {
    const v = Number(localStorage.getItem(PREROLL_KEY) ?? 1);
    return v === 0 || v === 2 ? v : 1;
  } catch { return 1; }
}

export class App {
  song: Song;
  engine: Engine | null = null;
  midi: Midi | null = null;
  status: EngineStatus | null = null;

  /** Index into song.order that is being edited and shown. */
  orderIndex = 0;
  /** Pattern shown when it is not reached through the order list. */
  editPattern = 0;
  cursor: Cursor = { row: 0, ch: 0, field: 0 };
  selAnchor: { row: number; ch: number } | null = null;
  octave = 3;
  editStep = 1;
  /** The selected instrument slot (1-based), used for new notes. */
  currentInst = 1;
  /** The instrument slots (1-based) the Euclidean and chord walk generators write. */
  readonly genInst = { euclid: 2, walk: 5 };
  follow = true;
  loopPattern = false;
  auditionGhosts = false;
  perform = false;
  /** The grid's layout: rows across the screen and channels as lanes, or (the default) rows down. */
  horizontal = false;
  /** What the centre shows: the pattern grid, the mixer console or the song. */
  view: "pattern" | "mixer" | "song" = "pattern";
  /** Keep the cursor row in the middle of the grid, as ProTracker does, instead of stopping at the pattern's ends. */
  centreCursor = false;
  /** Space is held down. While it is, dragging pans the grid and the wheel zooms it. */
  spaceHeld = false;
  /** The current Space hold panned or zoomed the grid, so releasing Space does not toggle playback. */
  spaceUsed = false;
  record = false;
  message = "";
  /** Sample slots in the engine, kept in step with song.samples. */
  readonly samples = new SampleManager();
  /** Songs and imports that are loading, for the indicator. */
  readonly loading = new Loading(() => this.changed());
  /** Increments whenever the song object is replaced (undo, redo, load). Panels rebuild on change. */
  epoch = 0;

  // What the app does, by area. Each part holds its own state and works on this app's song.
  readonly history = new History(this);
  readonly block = new BlockEdits(this);
  readonly structure = new Structure(this);
  readonly solo = new Solo(this);
  readonly macros = new MacroControls(this);
  readonly chords = new ChordAuditions(this);
  readonly presets = new PresetStore(this);

  private listeners = new Set<() => void>();
  private saveTimer = 0;
  private syncFrame = 0;
  private starting: Promise<void> | null = null;
  /** Every live override the web holds, with its owner. */
  readonly overrides = new LiveOverrides(
    (pairs) => this.engine?.liveBatch(this.solo.mask(pairs)),
    { set: (fn, ms) => window.setTimeout(fn, ms), clear: (t) => clearTimeout(t) },
    () => this.latch,
    () => this.engine?.flushReplace(),
  );
  /** Set when the engine crashes: live moves stop until Restart audio. */
  private engineDown = false;
  /** The engine while it runs, or null once it has crashed. */
  get liveEngine(): Engine | null { return this.engineDown ? null : this.engine; }
  /** The reference A/B monitor. The engine's output reaches the speakers through it. */
  readonly monitor = new Monitor(() => ({ playing: !!this.status?.playing, generation: this.playGeneration }));
  /** Isolated chord and preset auditions, rendered offline. */
  readonly previews = new PreviewPlayer(() => this.engine?.ctx ?? null, () => !!this.status?.playing, (m) => this.say(m));

  constructor() {
    this.monitor.onChange = () => this.changed();
    this.song = this.restore() ?? starterSong();
    if (this.presets.error !== null) this.message = t("Could not read your presets ({error}). They are left as they were.", { error: this.presets.error });
  }

  // ------------------------------------------------------------------ change notification

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  changed() {
    // The pattern in view can be shorter than the last one.
    if (this.song && this.cursor.row >= this.rows) this.cursor.row = this.rows - 1;
    for (const fn of this.listeners) fn();
  }

  say(msg: string) {
    this.message = msg;
    this.changed();
  }

  // ------------------------------------------------------------------ engine

  startEngine(): Promise<void> {
    if (this.engine) return Promise.resolve();
    this.starting ??= this.createEngine().finally(() => (this.starting = null));
    return this.starting;
  }

  private async createEngine(): Promise<void> {
    const eng = await Engine.create();
    try {
      await this.monitor.attach(eng.ctx, eng.output);
    } catch (e) {
      // Without the monitor the mix still plays, straight to the speakers.
      eng.output.connect(eng.ctx.destination);
      this.say(t("The reference monitor could not start: {error}", { error: String(e) }));
    }
    this.engine = eng;
    this.engineDown = false;
    eng.setAuditionGhosts(this.auditionGhosts);
    eng.onStatus = (s) => {
      if (this.engineDown) return;
      // A status from an older play request does not count as playing.
      if (s.playing && s.chaseGeneration !== this.playGeneration) s = { ...s, playing: false };
      if (this.pendingPlay !== null && s.chaseGeneration === this.pendingPlay) {
        if (s.chaseError !== 0) {
          this.pendingPlay = null;
          this.say(t("Playback could not start (chase error {code}).", { code: s.chaseError }));
        } else if (s.chaseState === 2) {
          this.pendingPlay = null; // launched
        }
      }
      const wasPlaying = this.status?.playing;
      this.status = s;
      this.previews.transport(s.playing);
      if (s.playing && this.follow) {
        this.cursor.row = s.row;
        const idx = s.orderIndex;
        if (idx < this.song.order.length) {
          this.orderIndex = idx;
          this.editPattern = this.song.order[idx];
        }
      }
      if (s.playing || wasPlaying) this.changed();
    };
    eng.onCrash = (m) => {
      this.engineDown = true;
      this.status = null;
      this.cancelPendingPlay();
      this.overrides.reset();
      this.previews.cancel();
      this.monitor.detach();
      this.say(t("Engine crashed: {error}. Press Restart audio.", { error: String(m) }));
    };
    eng.onReplace = () => {
      this.overrides.reset();
      // The engine drops live values with the replace load, so solo goes again after it is sent.
      if (this.solo.size) queueMicrotask(() => this.solo.send());
      // A replace load cancels a chase the engine is already preparing. Replaces
      // sent before the request (start-up, the pre-play replace) do not.
      if (this.pendingPlay !== null && this.sentPlay === this.pendingPlay) this.cancelPendingPlay();
    };
    eng.onChaseResult = (gen, rc) => {
      if (rc !== 0 && gen === this.pendingPlay) {
        this.cancelPendingPlay();
        this.say(t("Playback could not start there (chase error {code}).", { code: rc }));
      }
    };
    eng.onLoadError = (rc) => this.say(t("Engine rejected the song (error {code}).", { code: rc }));
    eng.load(this.song, LOAD_MODE.replace);
    eng.flush();
    eng.setLoop(this.loopPattern);
    this.samples.reset();
    this.samples.onChange = () => this.changed();
    void this.syncSamples();
  }

  /** Load the song's samples into the engine and free slots it no longer uses. */
  syncSamples(): Promise<void> {
    return this.samples.sync(() => this.engine, () => this.song);
  }

  async restartEngine() {
    const old = this.engine;
    this.engine = null;
    this.status = null;
    this.overrides.reset();
    this.previews.cancel();
    this.cancelPendingPlay();
    this.monitor.detach();
    await old?.close();
    await this.startEngine();
  }

  /**
   * Push the song to the engine (coalesced) and autosave. Views hear of it on the next frame, so a
   * value edited in one place shows in the others, the mixer console and the side panel among them.
   */
  sync(mode: number = LOAD_MODE.edit) {
    this.engine?.load(this.song, mode);
    if (!this.syncFrame) this.syncFrame = requestAnimationFrame(() => { this.syncFrame = 0; this.changed(); });
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.autosave(), 500);
  }

  /**
   * Bars of audio preroll before a chased start, so tails are present. A
   * playback preference kept per browser, not a song setting.
   */
  prerollBars: 0 | 1 | 2 = loadPreroll();

  setPrerollBars(bars: 0 | 1 | 2) {
    this.prerollBars = bars;
    try { localStorage.setItem(PREROLL_KEY, String(bars)); } catch { /* storage blocked */ }
    this.changed();
  }

  /** The play request that has reached the engine (sent with playChased). */
  private sentPlay: number | null = null;
  /** The latest play request, and the one still preparing (null once launched or cancelled). */
  playGeneration = 0;
  pendingPlay: number | null = null;

  /**
   * Drop the play request in flight and invalidate its generation, so its statuses (a launch
   * already queued, say) no longer count as playing, and playing state clears at once.
   */
  private cancelPendingPlay() {
    this.pendingPlay = null;
    this.playGeneration++;
    if (this.status?.playing) this.status = { ...this.status, playing: false };
    this.monitor.transportChanged();
  }

  /** True while preparing or playing: Play then means Stop. */
  get transportActive(): boolean {
    return this.pendingPlay !== null || !!this.status?.playing;
  }

  /**
   * Play from the top of the current order entry, or from the cursor, with a chased start
   *. The destination is captured before any await. A second press while
   * preparing or playing stops, and a start that was cancelled meanwhile never resumes.
   */
  async togglePlay(fromCursor = false) {
    if (this.transportActive) {
      this.cancelPendingPlay();
      this.engine?.stop();
      this.changed();
      return;
    }
    const order = this.orderIndex, row = fromCursor ? this.cursor.row : 0;
    const prerollRows = this.prerollBars * 16; // captured with the request
    const gen = ++this.playGeneration;
    this.pendingPlay = gen;
    this.changed();
    try {
      await this.startEngine();
    } catch (e) {
      if (this.pendingPlay === gen) { this.cancelPendingPlay(); this.say(t("Audio could not start: {error}", { error: String(e) })); }
      return;
    }
    if (this.pendingPlay !== gen) return; // cancelled while the engine started
    // The first notes need their samples, so wait for those still on their way into the engine. Resume the audio at once,
    // while the key press or click still counts for the browser's autoplay rule. playChased reports a failure.
    if (this.samples.busy) {
      void this.engine!.ctx.resume().catch(() => {});
      await this.samples.settled();
      if (this.pendingPlay !== gen) return; // cancelled, or another song was loaded, while waiting
    }
    const eng = this.engine!;
    {
      // The limiter and drive oversampling apply only on a replace load. While stopped, a replace
      // costs nothing. The engine's latency word shows what it has applied, once the status has
      // caught up with the last replace sent. Otherwise, replace anyway.
      const st = eng.status;
      if (!st || !eng.replaceSettled() || st.outputLatencyFrames !== expectedLatencyFrames(this.song.globals, eng.ctx.sampleRate)) {
        eng.load(this.song, LOAD_MODE.replace);
      }
      try {
        await eng.playChased(order, row, gen, () => {
          const ok = this.pendingPlay === gen && this.engine === eng;
          if (ok) this.sentPlay = gen; // checked after the flush, so the pre-play replace never cancels it
          return ok;
        }, prerollRows);
      } catch (e) {
        // A failed audio resume must not leave the app preparing.
        if (this.pendingPlay === gen) { this.cancelPendingPlay(); this.say(t("Audio could not start: {error}", { error: String(e) })); }
      }
    }
  }

  setLoop(on: boolean) {
    this.loopPattern = on;
    this.engine?.setLoop(on);
    this.changed();
  }

  setAudition(on: boolean) {
    this.auditionGhosts = on;
    this.engine?.setAuditionGhosts(on);
    this.sync();
    this.changed();
  }

  // ------------------------------------------------------------------ editing

  /** The rows that the edited pattern plays. */
  get rows(): number {
    return patternRows(this.pattern);
  }

  get pattern(): Pattern {
    return this.song.patterns[this.editPattern];
  }

  /** The song's channel count N. */
  get channels(): number {
    return channelCount(this.song);
  }

  cell(row = this.cursor.row, ch = this.cursor.ch): Cell {
    return this.pattern.cells[cellIndex(row, ch, this.channels)];
  }

  /** Run a mutation with an undo snapshot, then sync the engine. */
  edit(fn: (song: Song) => void, opts: { mode?: number; snapshot?: boolean } = {}) {
    if (opts.snapshot !== false) this.snapshot();
    fn(this.song);
    this.sync(opts.mode);
    this.changed();
  }

  /** True while a run of recorded live moves shares one undo step. */
  private recordRun = false;

  /** Take an undo step. With `bindings`, it keeps the MIDI bindings too. */
  snapshot(bindings = false): UndoStep {
    this.recordRun = false;
    return this.history.push(bindings);
  }

  undo() { this.history.undo(); }
  redo() { this.history.redo(); }

  /** The next recorded move starts a new undo step. */
  endRecordRun() { this.recordRun = false; }

  /**
   * Swap in another song object. History is kept, so callers that replace the whole song
   * (new, load) take a snapshot first and the change can be undone.
   * With `resetView`, the cursor goes to the start and the engine gets a replace load. `mode`
   * asks for a load mode other than the one `resetView` implies.
   */
  replaceSong(song: Song, resetView = true, mode?: number) {
    // Undo, redo and loads hand every param back to the song, and macros start again from A.
    this.overrides.releaseAll();
    this.macros.pos.fill(0);
    this.previews.cancel();
    // A start that is still being prepared was for the song before this one.
    if (resetView && this.pendingPlay !== null) this.cancelPendingPlay();
    // A loaded song, or a restored one with another channel count, starts without solo. An undo
    // or redo that keeps the channels keeps it.
    if (resetView || channelCount(song) !== this.channels) this.solo.forget();
    this.song = song;
    this.epoch++;
    void this.syncSamples();
    this.recordRun = false;
    if (resetView) {
      this.orderIndex = 0;
      this.cursor = { row: 0, ch: 0, field: 0 };
      this.selAnchor = null;
    }
    this.orderIndex = Math.min(this.orderIndex, song.order.length - 1);
    this.editPattern = song.order[this.orderIndex] ?? 0;
    // An undo can change the channel count: keep the cursor and selection on channels that exist.
    // The engine gets a replace load for the new count (Engine.load sees to that).
    const last = this.channels - 1;
    this.cursor.ch = Math.min(this.cursor.ch, last);
    if (this.selAnchor) this.selAnchor.ch = Math.min(this.selAnchor.ch, last);
    // The same for the instrument count: keep the selected slots on slots that exist.
    this.structure.clampSlots();
    this.sync(mode ?? (resetView ? LOAD_MODE.replace : LOAD_MODE.edit));
    this.changed();
  }

  setCell(row: number, ch: number, patch: Partial<Cell>, snapshot = true) {
    if (isLocked(this.cell(row, ch)) && !("flags" in patch)) {
      this.say(t("Cell is locked (press \\ to unlock)."));
      return false;
    }
    this.edit(() => Object.assign(this.pattern.cells[cellIndex(row, ch, this.channels)], patch), { snapshot });
    return true;
  }

  advance() {
    this.moveCursor(this.editStep, 0);
  }

  moveCursor(dRow: number, dField: number) {
    const c = this.cursor;
    const rows = this.rows;
    c.row = (((c.row + dRow) % rows) + rows) % rows;
    let f = c.field + dField;
    let ch = c.ch;
    while (f < 0) { ch--; f += FIELDS; }
    while (f >= FIELDS) { ch++; f -= FIELDS; }
    const n = this.channels;
    c.ch = ((ch % n) + n) % n;
    c.field = f;
    this.changed();
  }

  // ------------------------------------------------------------------ selection and clipboard

  region(): Region | null {
    if (!this.selAnchor) return null;
    const a = this.selAnchor, c = this.cursor;
    return { row0: Math.min(a.row, c.row), row1: Math.min(this.rows - 1, Math.max(a.row, c.row)), ch0: Math.min(a.ch, c.ch), ch1: Math.max(a.ch, c.ch) };
  }

  /** Selection, or the cursor cell when nothing is selected. */
  regionOrCursor(): Region {
    return this.region() ?? { row0: this.cursor.row, row1: this.cursor.row, ch0: this.cursor.ch, ch1: this.cursor.ch };
  }

  /** Visit the region's cells, on the channels the song has. */
  forRegion(reg: Region, fn: (cell: Cell, row: number, ch: number) => void) {
    const n = this.channels;
    for (let r = Math.max(0, reg.row0); r <= Math.min(this.rows - 1, reg.row1); r++) {
      for (let ch = Math.max(0, reg.ch0); ch <= Math.min(n - 1, reg.ch1); ch++) fn(this.pattern.cells[cellIndex(r, ch, n)], r, ch);
    }
  }

  // ------------------------------------------------------------------ patterns and order list

  selectOrder(i: number) {
    this.orderIndex = Math.max(0, Math.min(this.song.order.length - 1, i));
    this.editPattern = this.song.order[this.orderIndex];
    this.changed();
  }

  // ------------------------------------------------------------------ instrument slots

  /** The song's instrument count M. */
  get instruments(): number {
    return instrumentCount(this.song);
  }

  // ------------------------------------------------------------------ live performance

  /**
   * Apply a recorded automation write. The first write of a run takes one undo snapshot, which
   * also clears redo. A run ends at any other snapshot, undo, redo, song change or Rec toggle.
   */
  recordEdit(fn: (song: Song) => void) {
    this.edit(fn, { snapshot: !this.recordRun });
    this.recordRun = true;
  }

  /** Where live moves record: this pattern's lanes, or the song lanes. */
  recordTo: "pattern" | "song" = "pattern";

  setRecordTo(to: "pattern" | "song") {
    this.recordTo = to;
    this.recordRun = false; // a new destination starts a new undo step
    this.changed();
  }

  setRecord(on: boolean) {
    this.record = on;
    this.recordRun = false;
    this.changed();
  }

  /** With latch on, live overrides stay until "Release all". */
  latch = false;

  /**
   * Move a global or channel param live. While recording, the move is also written as automation.
   * Release rules: latch on, nothing releases by itself. Latch off, a UI control releases when the
   * pointer lifts (the panel calls liveRelease). A MIDI control has no release, so while recording
   * it releases 400 ms after its last move and the recorded automation plays from there.
   */
  liveMove(id: number, value: number, source: "midi" | "ui" = "ui") {
    this.moveParams(`param:${id}:${source}`, [[id, value]], source);
  }

  /** Hand a param moved on screen back to the song, unless another control has moved it since. */
  liveRelease(id: number) {
    const before = this.overrides.size;
    this.overrides.release(`param:${id}:ui`, [id]);
    if (this.overrides.size !== before) this.changed();
  }

  /** A mixer edit changed this param's base value: drop any live override on it, whoever holds it. */
  baseEdited(id: number) {
    this.overrides.drop([id]);
  }

  liveReleaseAll() {
    this.overrides.releaseAll();
    this.say(t("Released all live controls."));
  }

  get liveCount() {
    return this.overrides.size;
  }

  /**
   * Where a param's value comes from now: a held live move (recording, latched or
   * plain), an automation lane in the edited pattern or the song, or null for the song's own value.
   */
  paramState(id: number): "rec" | "latch" | "live" | "lane" | null {
    if (this.overrides.owner(id) !== undefined) return this.record && this.status?.playing ? "rec" : this.latch ? "latch" : "live";
    if (this.pattern.lanes.some((l) => l.target === id) || this.song.songLanes.some((l) => l.target === id)) return "lane";
    return null;
  }

  /** Hold params live for an owner, and record them when Rec is on. */
  moveParams(owner: string, pairs: [number, number][], source: "midi" | "ui") {
    if (!this.engine || this.engineDown) return;
    const recording = this.record && !!this.status?.playing;
    const timeout = recording && source === "midi" && !this.latch ? 400 : undefined;
    const before = this.overrides.size;
    this.overrides.write(owner, pairs, timeout);
    // A new hold shows on its control's badge. Moves of a held param do not re-render.
    if (this.overrides.size !== before) this.changed();
    if (!recording) return;
    // Record at the row where the engine applied the move, from its status at that moment
    //, not at an estimate of the row heard. Playback then repeats the take.
    const to = this.recordTo, generation = this.playGeneration;
    this.engine.mark((st) => {
      if (!this.record || this.recordTo !== to || this.playGeneration !== generation) return;
      const pos = this.positionAt(st, st.frames);
      if (pos) (to === "song" ? recordSongMoves : recordMoves)(this, pairs, pos);
    });
  }

  // ------------------------------------------------------------------ throws

  /** Hold a delay throw on a channel. With record on, write S commands into fx2. */
  throwOn(ch: number) {
    if (!this.engine || this.engineDown || !(ch >= 0 && ch < this.channels)) return;
    this.overrides.write(`throw:${ch}`, [[channelId(ch, CH.delaySend), 1]]);
    this.recordCommand(ch, "S".charCodeAt(0), 0xff);
  }

  throwOff(ch: number) {
    this.overrides.release(`throw:${ch}`);
    if (!(ch >= 0 && ch < this.channels)) return;
    const base = this.song.channels[ch].params[CH.delaySend];
    this.recordCommand(ch, "S".charCodeAt(0), Math.round(base * 255));
  }

  private recordCommand(ch: number, cmd: number, param: number) {
    if (!this.record || !this.engine) return;
    // At the row nearest to where the engine applied the throw.
    const generation = this.playGeneration, channels = this.channels;
    this.engine.mark((st) => {
      if (!this.record || this.playGeneration !== generation || this.channels !== channels) return;
      const pos = this.positionAt(st, st.frames, true);
      if (!pos) return;
      const pat = this.song.patterns[pos.pattern];
      const cell = ch < this.channels ? pat?.cells[cellIndex(pos.row, ch, this.channels)] : undefined;
      if (!cell || isLocked(cell)) return;
      this.edit(() => { cell.fx2c = cmd; cell.fx2p = param; });
    });
  }

  /**
   * The row the listener hears now, resolved from the last status snapshot across swing and
   * order boundaries. With `nearest`, round to the closest row start (for recording).
   */
  heardPosition(nearest = false): SongPosition | null {
    const st = this.status, eng = this.engine;
    if (!st || !eng) return null;
    const sr = eng.ctx.sampleRate;
    const latency = (eng.ctx.outputLatency || 0) + (eng.ctx.baseLatency || 0);
    // The engine's own processing latency (the limiter's lookahead) delays what you hear too.
    const audible = st.frames + ((performance.now() - st.receivedAt) / 1000 - latency) * sr - st.outputLatencyFrames;
    return this.positionAt(st, audible, nearest);
  }

  /** The song position at an engine frame, from a status snapshot (see songPosition). */
  positionAt(st: EngineStatus, frame: number, nearest = false): SongPosition | null {
    if (!this.engine) return null;
    return songPosition(st, frame, this.song, { sampleRate: this.engine.ctx.sampleRate, generation: this.playGeneration, loop: this.loopPattern }, nearest);
  }

  // ------------------------------------------------------------------ persistence

  /** A song opened from a link, as it was then, and what to do at its first edit. */
  private visiting: { text: string; edited: () => void } | null = null;

  /** Show a song without saving it over the one kept in this browser, until it is edited or replaced. */
  visitSong(song: Song, edited: () => void) {
    this.autosave(); // an edit just before this may still wait for its timer
    this.snapshot();
    this.replaceSong(song);
    this.visiting = { text: serialiseSong(this.song), edited };
  }

  autosave() {
    const text = serialiseSong(this.song);
    if (this.visiting) {
      if (text === this.visiting.text) return;
      this.visiting.edited();
      this.visiting = null;
    }
    try {
      localStorage.setItem(AUTOSAVE_KEY, text);
    } catch { /* storage full or blocked */ }
  }

  private restore(): Song | null {
    try {
      const s = localStorage.getItem(AUTOSAVE_KEY);
      return s ? parseSong(s) : null;
    } catch {
      return null;
    }
  }

  /** Start an empty song, with the starter's sounds and mix. */
  newSong() {
    this.snapshot();
    this.replaceSong(starterSong());
  }
}
