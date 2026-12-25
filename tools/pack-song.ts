// Pack a song file and its samples into one set (PLAN.md §40) that the app opens with "Load song".
// Usage: node tools/pack-song.ts SONG.dubtracker.json [--samples DIR] [-o OUT.dubtracker.zip]
//   DIR holds the samples (default: the DUB_SAMPLES variable). The default output is beside the song.
import { readFileSync, writeFileSync } from "node:fs";
import { parseSong } from "../web/src/model/song.ts";
import { openSongFile, packSet, SET_EXTENSION } from "../web/src/samples/set.ts";
import { resolveSamples } from "./render.ts";

const args = process.argv.slice(2), value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined), src = args[0];
if (!src || src.startsWith("-")) { console.error("usage: node tools/pack-song.ts SONG.dubtracker.json [--samples DIR] [-o OUT.dubtracker.zip]"); process.exit(2); }
const song = parseSong(readFileSync(src, "utf8")), dir = value("--samples") ?? process.env.DUB_SAMPLES, out = value("-o") ?? src.replace(/(\.dubtracker)?\.json$/, "") + SET_EXTENSION;
if (song.samples.length && !dir) throw new Error(`the song uses ${song.samples.length} samples: pass --samples DIR`);
const found = new Map((dir ? await resolveSamples(song, dir) : []).map((x) => [song.samples.find((r) => r.slot === x.slot)!.hash, x.sample]));
const { bytes, missing } = await packSet(song, async (hash) => found.get(hash));
if (missing.length) throw new Error(`missing samples: ${missing.join(", ")}`);
writeFileSync(out, bytes);
const check = await openSongFile(new Uint8Array(readFileSync(out)));
console.log(`wrote ${out}: "${check.song.name}" with ${check.samples.length} samples, ${(bytes.length / 1e6).toFixed(1)} MB`);
