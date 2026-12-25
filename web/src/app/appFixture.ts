// An App under test in Node: the engine bridge records what it sends, and the browser's parts
// (audio, storage, animation frames) are stubs. Import this before anything that loads app.ts.
import { registerHooks } from "node:module";
import type { App as AppType } from "./app.ts";
import type { Engine as EngineType } from "../audio/engine.ts";
import type { Song } from "../model/song.ts";

// Vite's worker imports have no meaning in Node.
registerHooks({
  resolve: (spec, ctx, next) => (spec.includes("?worker") || spec.endsWith("?url") ? { url: "data:text/javascript,export default ''", shortCircuit: true } : next(spec, ctx)),
});
const g = globalThis as any;
/** What localStorage holds. */
export const store = new Map<string, string>();
Object.defineProperty(g, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } });
g.window = { setTimeout: () => 0 };
g.requestAnimationFrame = () => 1;
g.cancelAnimationFrame = () => {};

export interface Sent { type: string; blob?: ArrayBuffer; mode?: number; revision?: number; pairs?: number[]; id?: number }

/** A bridge whose worklet only records what it is sent. */
export async function bridge() {
  const { Engine } = await import("../audio/engine.ts");
  const sent: Sent[] = [];
  const port = { postMessage: (m: Sent) => void sent.push(m), onmessage: (_: { data: unknown }) => {} };
  const make = Engine as unknown as new (ctx: unknown, node: unknown) => EngineType;
  const eng = new make({ state: "running", sampleRate: 48000 }, { port });
  return {
    eng,
    reply: (data: unknown) => port.onmessage({ data }),
    /** The loads sent since the last call. Other messages are dropped. */
    loads: () => { eng.flush(); return sent.splice(0).filter((m) => m.type === "load"); },
    /** The live writes sent since the last call, as [id, value] pairs per batch. Other messages are dropped. */
    live: () => sent.splice(0).filter((m) => m.type === "liveBatch").map((m) => {
      const p = m.pairs!;
      return Array.from({ length: p.length / 2 }, (_, i): [number, number] => [p[2 * i], p[2 * i + 1]]);
    }),
  };
}

export async function appWith(song: Song) {
  const { App } = await import("./app.ts");
  const app: AppType = new App();
  const b = await bridge();
  app.song = song;
  app.engine = b.eng;
  app.syncSamples = async () => {};
  b.eng.load(song);
  b.loads();
  return { app, ...b };
}
