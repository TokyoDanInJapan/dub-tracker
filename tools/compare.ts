// Make a listening page that compares versions of a song or a sound, all at the same loudness.
// Usage: node tools/compare.ts SPEC.json [-o DIR] [--jobs N]
//   Writes index.html and one FLAC for each version. The default DIR is tracks/out/compare-KEY, which git ignores.
//   It renders up to N versions at once (default 3). Needs ffmpeg.
// SPEC.json (paths are relative to the working directory):
//   { "key": "iron-tide-acid", "title": "Iron Tide: an acid theme", "intro": "Optional text.",
//     "versions": [{ "name": "Now", "song": "iron-tide", "text": "What to listen for." },
//                  { "name": "Acid", "song": "tracks/_it-acid.ts", "samples": "tracks/out/samples/iron-tide" }],
//     "places": [["Theme comes in", 45], ["Peak", 141]] }
//   song     a demo key, a track module (.ts), a song file (.json, .zip) or audio that is already rendered (.wav, .flac)
//   samples  the folder that holds the song's samples, when it uses any (not needed for a demo or a .zip)
//   places   buttons that play from a bar, counted from 1. For versions that are all audio, give "bpm" too
// It stops when two versions are identical, a version is silent, or the versions differ in tempo while there are places.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { demoByKey } from "../web/src/model/demos.ts";
import { openSongFile } from "../web/src/samples/set.ts";

export interface Version { name: string; song: string; text?: string; samples?: string }
export interface Spec { key: string; title: string; intro?: string; bpm?: number; versions: Version[]; places?: [string, number][] }
interface Loudness { lufs: number; peak: number }

const isAudio = (song: string) => /\.(wav|flac)$/i.test(song);
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Throws when the spec cannot make a page. */
export function checkSpec(s: Spec): void {
  if (!/^[a-z0-9-]+$/.test(s.key ?? "")) throw new Error("key must have only a to z, 0 to 9 and hyphens");
  if (!s.title) throw new Error("title is missing");
  if (!Array.isArray(s.versions) || s.versions.length < 2) throw new Error("versions needs at least two entries");
  for (const v of s.versions) {
    if (!v.name || !v.song) throw new Error("each version needs a name and a song");
    if (!/\.(ts|json|zip|wav|flac)$/i.test(v.song) && !demoByKey(v.song)) throw new Error(`no demo or file type for ${v.song}`);
  }
  for (const p of s.places ?? []) if (!Array.isArray(p) || typeof p[0] !== "string" || !(p[1] >= 1)) throw new Error("each place is [name, bar], with bars from 1");
}

/** The gain in dB for each version. Every version is turned down to the quietest one, so none can clip. */
export const matchGains = (levels: Loudness[]): number[] => {
  const target = Math.min(...levels.map((l) => l.lufs));
  return levels.map((l) => target - l.lufs);
};

export function pageHtml(s: Spec, bpm: number | undefined): string {
  const places = bpm ? s.places ?? [] : [];
  const versions = s.versions.map((v, i) => `<h2>${i + 1}. ${escape(v.name)}</h2>${v.text ? `<p>${escape(v.text)}</p>` : ""}`
    + (places.length ? `<p>${places.map(([n, bar]) => `<button data-v="v${i + 1}" data-t="${(((bar - 1) * 240) / bpm!).toFixed(3)}">${escape(n)}</button>`).join("")}</p>` : "")
    + `<audio id="v${i + 1}" controls preload="auto" src="v${i + 1}.flac"></audio>`).join("\n");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(s.title)}</title>
<style>body{background:#111416;color:#ddd;font:17px sans-serif;max-width:760px;margin:40px auto;padding:0 16px}button{font:inherit;margin:4px;padding:9px 13px;background:#1f2427;color:#ddd;border:1px solid #555;border-radius:6px}audio{width:100%;margin:8px 0 24px}</style>
<h1>${escape(s.title)}</h1><p>${escape(s.intro ?? "")} All versions are at the same loudness.</p>
${versions}
<script>const all=[...document.querySelectorAll("audio")];for(const a of all)a.onplay=()=>all.forEach(b=>b!==a&&b.pause());
for(const b of document.querySelectorAll("button"))b.onclick=()=>{const a=document.getElementById(b.dataset.v);a.currentTime=+b.dataset.t;a.play()}</script></html>
`;
}

const run = async (cmd: string, ...args: string[]) => {
  const { stdout, stderr } = await promisify(execFile)(cmd, args, { maxBuffer: 1 << 26 });
  return stdout + stderr;
};
const tool = (name: string) => join(import.meta.dirname, name);

async function render(v: Version, base: string): Promise<{ wav: string; bpm?: number }> {
  if (isAudio(v.song)) return { wav: v.song };
  const wav = `${base}.wav`;
  if (demoByKey(v.song)) { await run(process.execPath, tool("render.ts"), `--demo=${v.song}`, "-o", wav); return { wav, bpm: await demoBpm(v.song) }; }
  let song = v.song;
  if (song.endsWith(".ts")) { song = `${base}.dubtracker.json`; await run(process.execPath, tool("write-track.ts"), v.song, "-o", song); }
  await run(process.execPath, tool("render.ts"), song, ...(v.samples ? ["--samples", v.samples] : []), "-o", wav);
  return { wav, bpm: await fileBpm(song) };
}
const fileBpm = async (path: string) => (await openSongFile(new Uint8Array(readFileSync(path)))).song.bpm;
const demoBpm = async (key: string) => fileBpm((await import("./render.ts")).demoPath(key));

async function loudness(wav: string): Promise<Loudness> {
  const text = await run("ffmpeg", "-hide_banner", "-nostats", "-i", wav, "-af", "ebur128=peak=true", "-f", "null", "-");
  const last = (re: RegExp) => Number([...text.matchAll(re)].at(-1)?.[1] ?? NaN);
  return { lufs: last(/I:\s+(-?[\d.]+|-inf) LUFS/g), peak: last(/Peak:\s+(-?[\d.]+|-inf) dBFS/g) };
}

/** Run `job` on every item, at most `n` at once, and keep the order. */
async function pool<T, R>(items: T[], n: number, job: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await job(items[i], i); } }));
  return out;
}

async function main(args: string[]) {
  const value = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const file = args[0];
  if (!file || file.startsWith("-")) { console.error("usage: node tools/compare.ts SPEC.json [-o DIR] [--jobs N]"); process.exit(2); }
  const s = JSON.parse(readFileSync(file, "utf8")) as Spec;
  checkSpec(s);
  const jobs = Math.max(1, Number(value("--jobs") ?? 3) || 3), out = value("-o") ?? `tracks/out/compare-${s.key}`, tmp = mkdtempSync(join(tmpdir(), "compare-"));
  try {
    const made = await pool(s.versions, jobs, (v, i) => render(v, join(tmp, `v${i + 1}`)));
    const hashes = made.map((m) => createHash("sha256").update(readFileSync(m.wav)).digest("hex"));
    hashes.forEach((h, i) => { const j = hashes.indexOf(h); if (j < i) throw new Error(`versions ${j + 1} and ${i + 1} are identical`); });
    const tempos = [...new Set(made.flatMap((m) => m.bpm ?? []))], bpm = s.bpm ?? tempos[0];
    if (s.places?.length && tempos.length > 1) throw new Error(`the versions have different tempos (${tempos.join(", ")} BPM), so the places would not match`);
    if (s.places?.length && !bpm) throw new Error("give bpm, because the versions are audio and there are places");
    const levels = await pool(made, jobs, (m) => loudness(m.wav));
    levels.forEach((l, i) => { if (!(l.lufs > -60)) throw new Error(`version ${i + 1} is silent or could not be measured`); });
    const gains = matchGains(levels);
    mkdirSync(out, { recursive: true });
    await pool(made, jobs, (m, i) => run("ffmpeg", "-v", "error", "-y", "-i", m.wav, "-af", `volume=${gains[i].toFixed(2)}dB`, "-sample_fmt", "s16", join(out, `v${i + 1}.flac`)));
    writeFileSync(join(out, "index.html"), pageHtml(s, bpm));
    s.versions.forEach((v, i) => console.log(`${i + 1}. ${v.name}: ${levels[i].lufs.toFixed(1)} LUFS, peak ${levels[i].peak.toFixed(1)} dBFS, turned down ${(-gains[i]).toFixed(1)} dB`));
    if (Math.max(...gains.map(Math.abs)) > 3) console.log("The versions differ by more than 3 dB. Check that this is intended before you publish one.");
    console.log(`wrote ${resolve(out, "index.html")}`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) await main(process.argv.slice(2)).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
