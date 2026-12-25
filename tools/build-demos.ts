// Build the demo sets in web/public/demos from the modules in tracks/. Run it after a change to a demo's module.
// Usage: node tools/build-demos.ts [KEY...]
//   It makes the samples of each kit first (tools/instruments/build.ts), which takes a few minutes for each song.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DEMOS } from "../web/src/model/demos.ts";
import { demoPath } from "./render.ts";

const keys = process.argv.slice(2), unknown = keys.filter((k) => !DEMOS.some((d) => d.key === k));
if (unknown.length) { console.error(`no demo called ${unknown.join(", ")}. The demos are ${DEMOS.map((d) => d.key).join(", ")}.`); process.exit(2); }
const run = (...args: string[]) => execFileSync(process.execPath, args, { cwd: dirname(import.meta.dirname), stdio: "inherit" });
for (const { key } of DEMOS.filter((d) => !keys.length || keys.includes(d.key))) {
  const out = demoPath(key);
  mkdirSync(dirname(out), { recursive: true });
  run("tools/instruments/build.ts", `tracks/${key}.ts`);
  run("tools/write-track.ts", `tracks/${key}.ts`);
  run("tools/pack-song.ts", `tracks/out/${key}.dubtracker.json`, "--samples", `tracks/out/samples/${key}`, "-o", out);
}
