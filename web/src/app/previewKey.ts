// The preview cache key (PLAN.md §20.3), apart from the player so tests can load it in Node.
import { PREVIEW_POLICY } from "../model/preview.ts";

/** Everything that changes a preview's rendered audio. */
export function previewKey(parts: { blobHash: string; sampleRate: number; buildId: string; sampleHashes: string[] }): string {
  return [parts.blobHash, parts.sampleRate, PREVIEW_POLICY, parts.buildId, ...parts.sampleHashes].join("|");
}
