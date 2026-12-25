// Renders isolated previews (PLAN.md §20.3) off the main thread with the same engine module.
import { renderPreview, type SampleData } from "./wasm.ts";

export interface PreviewWorkRequest {
  id: number;
  module: WebAssembly.Module;
  blob: ArrayBuffer;
  sampleRate: number;
  seconds: number;
  latencyFrames: number;
  fadeSeconds: number;
  samples: { slot: number; sample: SampleData }[];
}

export type PreviewWorkResult =
  | { id: number; type: "done"; left: Float32Array; right: Float32Array }
  | { id: number; type: "error"; message: string };

self.onmessage = (ev: MessageEvent<PreviewWorkRequest>) => {
  const r = ev.data;
  const post = (m: PreviewWorkResult, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
  try {
    const out = renderPreview(r.module, r.blob, r);
    post({ id: r.id, type: "done", left: out.left, right: out.right }, [out.left.buffer, out.right.buffer]);
  } catch (e) {
    post({ id: r.id, type: "error", message: String(e) });
  }
};
