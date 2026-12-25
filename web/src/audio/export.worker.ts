// Renders a song to WAV off the main thread with the same engine module.
import { encodeWav, renderOffline, type SampleData } from "./wasm.ts";

export interface ExportRequest {
  module: WebAssembly.Module;
  blob: ArrayBuffer;
  bpm: number;
  orderLength: number;
  loops: number;
  tailSeconds: number;
  sampleRate: number;
  samples: { slot: number; sample: SampleData }[];
}

export type ExportMessage =
  | { type: "progress"; fraction: number }
  | { type: "done"; wav: ArrayBuffer }
  | { type: "error"; message: string };

self.onmessage = (ev: MessageEvent<ExportRequest>) => {
  const post = (m: ExportMessage, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
  try {
    const r = ev.data;
    const out = renderOffline(r.module, r.blob, {
      sampleRate: r.sampleRate, bpm: r.bpm, orderLength: r.orderLength, loops: r.loops, tailSeconds: r.tailSeconds,
      onProgress: (fraction) => post({ type: "progress", fraction }),
      samples: r.samples,
    });
    const wav = encodeWav(out.left, out.right, out.sampleRate);
    post({ type: "done", wav }, [wav]);
  } catch (e) {
    post({ type: "error", message: String(e) });
  }
};
