// Check a finished song: saving changes nothing, voices per order entry, voice overflow, finite output, and that it plays
// to the end. Exit 1 on a problem. The peak is after the limiter, so it does not show overload: use headroom.ts.
// Usage: node tools/analysis/checksong.ts SONG      (a demo key, tracks/<key>.ts or a song file)
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { STATUS, STATUS_FLAGS } from "../../web/src/contract.gen.ts";
import { parseSong, sanitiseSong, serialiseSong } from "../../web/src/model/song.ts";
import { args, openSong, startEngine, visit } from "./songrun.ts";

const [ref] = args(1, "usage: node tools/analysis/checksong.ts SONG");
const song = await openSong(ref);
let bad = 0, shown = 0;

/** Report each value that saving changes, for example one over a limit. */
function compare(a: unknown, b: unknown, path: string): void {
  if (a && typeof a === "object") {
    const x = a as Record<string, unknown>, y = (b ?? {}) as Record<string, unknown>;
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) compare(x[k], y[k], `${path}.${k}`);
  } else if (!Object.is(a, b)) {
    bad++;
    if (shown++ < 25) console.log("CHANGED ON SAVE", path, a, "->", b);
  }
}
const text = serialiseSong(song);
if (ref.endsWith(".ts")) {
  const mod = await import(pathToFileURL(resolve(ref)).href);
  const raw = (mod.make ?? mod.default)();
  compare(JSON.parse(serialiseSong(raw)), JSON.parse(serialiseSong(sanitiseSong(structuredClone(raw)))), "");
}
if (serialiseSong(parseSong(text)) !== text) { bad++; console.log("ROUND TRIP DIFFERS"); }

const saved = parseSong(text), e = startEngine(saved, 22050), voices: number[] = [], over = new Set<number>();
let peak = 0, nonFinite = 0;
visit(saved, e, 22050, 0, 0, saved.order.length, 256, (entry, _, l, r) => {
  voices[entry] = Math.max(voices[entry] ?? 0, e.status[STATUS.activeVoices]);
  if (e.status[STATUS.errorFlags] & STATUS_FLAGS.voiceOverflow) over.add(entry);
  e.ex.dt_status_ack();
  for (let i = 0; i < l.length; i++) {
    const a = Math.max(Math.abs(l[i]), Math.abs(r[i]));
    if (a < 1e6) peak = Math.max(peak, a); else nonFinite++;
  }
});
console.log(`${song.name}: ${song.bpm} BPM, ${song.order.length} entries, ${song.patterns.length} patterns, ${song.channels.length} channels, ${song.instruments.filter(Boolean).length} instruments`);
console.log(`most voices ${Math.max(...voices)}; per entry ${voices.join(" ")}`);
console.log("voice overflow in entries:", [...over].join(" ") || "none");
console.log(`peak ${(20 * Math.log10(peak)).toFixed(2)} dBFS at 22 kHz, non-finite ${nonFinite}, entries played ${voices.length}/${song.order.length}`);
if (nonFinite || over.size || voices.length !== song.order.length) bad++;
console.log(bad ? `PROBLEMS: ${bad}` : "OK");
process.exit(bad ? 1 : 0);
