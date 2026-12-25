// Live overrides with owners (PLAN.md §20.1). Every live write in the web goes through here, so a
// release can only undo what its owner wrote last, and one gesture reaches the engine as one batch.

/**
 * `param:<id>:<source>` for a direct control, `macro:<slot>:<source>` or `throw:<ch>`. The source
 * (`ui` or `midi`) is part of the owner, so letting go of a slider never cuts a MIDI move made since.
 */
export type Owner = string;

export interface Clock {
  set(fn: () => void, ms: number): number;
  clear(handle: number): void;
}

interface Held { value: number; owner: Owner; token: number }

export class LiveOverrides {
  private held = new Map<number, Held>();
  private timers = new Set<number>();
  private nextToken = 1;

  /**
   * `send` gets one gesture's id and value pairs (NaN releases). `latch` is read when a timer fires.
   */
  private send: (pairs: [number, number][]) => void;
  private clock: Clock;
  private latch: () => boolean;
  private prepare: () => void;

  /**
   * `prepare` runs before a write is recorded. The app uses it to send a queued replace load
   * first: the engine drops every override when it applies one, and so does `reset`.
   */
  constructor(send: (pairs: [number, number][]) => void, clock: Clock, latch: () => boolean, prepare: () => void = () => {}) {
    this.send = send;
    this.clock = clock;
    this.latch = latch;
    this.prepare = prepare;
  }

  /** Hold these values for an owner. With `timeoutMs`, release them after that long without a newer write. */
  write(owner: Owner, pairs: [number, number][], timeoutMs?: number) {
    if (!pairs.length) return;
    this.prepare();
    const tokens: [number, number][] = [];
    for (const [id, value] of pairs) {
      const token = this.nextToken++;
      this.held.set(id, { value, owner, token });
      tokens.push([id, token]);
    }
    this.send(pairs);
    if (timeoutMs === undefined) return;
    const handle = this.clock.set(() => {
      this.timers.delete(handle);
      if (this.latch()) return; // latch keeps what a timer would have released
      const mine = new Map(tokens);
      this.releaseWhere((id, h) => h.token === mine.get(id), [...mine.keys()]);
    }, timeoutMs);
    this.timers.add(handle);
  }

  /** Release what this owner holds (only `ids`, if given). Params another owner wrote since stay. */
  release(owner: Owner, ids?: number[]) {
    const list = ids ?? [...this.held].filter(([, h]) => h.owner === owner).map(([id]) => id);
    this.releaseWhere((_, h) => h.owner === owner, list);
  }

  /** Release these params whoever holds them, and send the release even if nothing is held. */
  drop(ids: number[]) {
    for (const id of ids) this.held.delete(id);
    if (ids.length) this.send(ids.map((id) => [id, NaN]));
  }

  /** Release every override, in one batch. */
  releaseAll() {
    const ids = [...this.held.keys()];
    this.reset();
    if (ids.length) this.send(ids.map((id) => [id, NaN]));
  }

  /** Forget everything without sending: the engine has already dropped its overrides. */
  reset() {
    for (const t of this.timers) this.clock.clear(t);
    this.timers.clear();
    this.held.clear();
  }

  value(id: number): number | undefined {
    return this.held.get(id)?.value;
  }

  owner(id: number): Owner | undefined {
    return this.held.get(id)?.owner;
  }

  get size() {
    return this.held.size;
  }

  /** The ids held now. */
  heldIds(): number[] {
    return [...this.held.keys()];
  }

  /** Release those of `ids` whose held entry passes `ours`, in one batch. */
  private releaseWhere(ours: (id: number, h: Held) => boolean, ids: number[]) {
    const out: [number, number][] = [];
    for (const id of ids) {
      const h = this.held.get(id);
      if (!h || !ours(id, h)) continue;
      this.held.delete(id);
      out.push([id, NaN]);
    }
    if (out.length) this.send(out);
  }
}
