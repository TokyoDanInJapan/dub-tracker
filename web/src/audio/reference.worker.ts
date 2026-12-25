// Measures the integrated loudness of a reference track, or of a loop region of it, off the main
// thread (PLAN.md §20.18). It is fed in chunks, so the decoded audio is never copied whole.
import { LoudnessMeter } from "./loudness.ts";

export type ToReference =
  | { type: "start"; id: number; rate: number }
  | { type: "chunk"; id: number; channels: Float32Array[] }
  | { type: "end"; id: number };
export type FromReference = { type: "done"; id: number; integrated: number | null };

let current: { id: number; meter: LoudnessMeter } | null = null;

self.onmessage = (ev: MessageEvent<ToReference>) => {
  const m = ev.data;
  if (m.type === "start") {
    current = { id: m.id, meter: new LoudnessMeter(m.rate) };
  } else if (m.type === "chunk") {
    if (current?.id === m.id) current.meter.push(m.channels);
  } else if (m.type === "end" && current?.id === m.id) {
    (self as unknown as Worker).postMessage({ type: "done", id: m.id, integrated: current.meter.integrated() } satisfies FromReference);
    current = null;
  }
};
