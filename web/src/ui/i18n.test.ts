// Every t("...") call in the app's source must have a Japanese translation, with the same placeholders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { JA } from "./i18n/ja.ts";

const SRC = new URL("..", import.meta.url).pathname;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "i18n" ? [] : sources(p);
    return /\.ts$/.test(f) && !/\.test\.ts$/.test(f) && !/\.gen\.ts$/.test(f) ? [p] : [];
  });
}

// The first argument of t(), when it is a plain string literal.
const CALL = /\bt\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g;
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

function keys(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of sources(SRC)) {
    for (const m of readFileSync(file, "utf8").matchAll(CALL)) found.set(JSON.parse(m[1].replace(/^'|'$/g, '"')), file);
  }
  return found;
}

test("every t() string has a Japanese translation", () => {
  const missing = [...keys()].filter(([k]) => !(k in JA)).map(([k, f]) => `${f.slice(SRC.length)}: ${k}`);
  assert.deepEqual(missing, []);
});

test("translations keep their placeholders", () => {
  const wrong = Object.entries(JA).filter(([en, ja]) => placeholders(en) !== placeholders(ja)).map(([en]) => en);
  assert.deepEqual(wrong, []);
});

test("t() is never given a template literal, which the completeness check cannot read", () => {
  const bad = sources(SRC).filter((f) => /\bt\(\s*`/.test(readFileSync(f, "utf8"))).map((f) => f.slice(SRC.length));
  assert.deepEqual(bad, []);
});
