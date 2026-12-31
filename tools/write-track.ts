// Write a track built in code to a song file that the app opens (Song tab, Load song) and
// tools/render.ts renders.
// Usage: node tools/write-track.ts tracks/<key>.ts [-o out.dubtracker.json]
//   The module exports `make(): Song` (or a default function). The default output is
//   tracks/out/<key>.dubtracker.json, which git ignores.
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { sanitiseSong, serialiseSong, type Song } from "../web/src/model/song.ts";
import { MAX_SONG_LANES, sanitiseSongLanes } from "../web/src/model/songLanes.ts";

const args = process.argv.slice(2);
const src = args.find((a) => !a.startsWith("-") && args[args.indexOf(a) - 1] !== "-o");
if (!src) {
  console.error("usage: node tools/write-track.ts tracks/<key>.ts [-o out.dubtracker.json]");
  process.exit(2);
}
const key = basename(src).replace(/\.ts$/, "");
const out = args.includes("-o") ? args[args.indexOf("-o") + 1] : `tracks/out/${key}.dubtracker.json`;
const mod = await import(pathToFileURL(resolve(src)).href);
const make = (mod.make ?? mod.default) as (() => Song) | undefined;
if (typeof make !== "function") {
  console.error(`${src} must export make(): Song or a default function`);
  process.exit(2);
}
const song = make();
// Saving would keep only the first lanes, so a track over the limit is an error.
const lanes = sanitiseSongLanes(song.songLanes, song.order.length, Infinity, Infinity, undefined, song.channels.length).length;
if (lanes > MAX_SONG_LANES) {
  console.error(`${src} has ${lanes} song lanes; a song can have at most ${MAX_SONG_LANES}`);
  process.exit(1);
}
// Write it exactly as the app would save it, so loading and saving round-trip.
const text = serialiseSong(sanitiseSong(song));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, text);
console.log(`wrote ${out}: "${song.name}", ${song.bpm} BPM, ${song.order.length} order entries`);
console.log(`render: node tools/render.ts ${out} -o ${key}.wav   open: Song tab, Load song`);
