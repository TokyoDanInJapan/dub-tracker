import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import type { SampleData } from "../audio/wasm.ts";
import { emptySong, serialiseSong } from "../model/song.ts";
import { hashBytes } from "./hash.ts";
import { openSongFile, packSet } from "./set.ts";
import { decodeWav, encodeSampleWav } from "./wav.ts";
import { crc32, readZip, writeZip } from "./zip.ts";

const sample = (f: (i: number) => number, channels: 1 | 2 = 2): SampleData => ({ data: Float32Array.from({ length: 600 }, (_, i) => f(i)), channels, rate: 44100 });
const A = sample((i) => Math.round(Math.sin(i / 9) * 20000) / 32768), B = sample((i) => Math.sin(i / 7) / 3, 1);

test("samples are written without loss, at the smallest depth that holds them", () => {
  for (const [s, bits] of [[A, 16], [sample((i) => (i * 8191 - 2 ** 22) / 8388608), 24], [B, 32], [sample((i) => (i ? 0 : 1)), 32]] as const) {
    const w = encodeSampleWav(s), d = decodeWav(w);
    assert.equal(new DataView(w).getUint16(34, true), bits); assert.deepEqual(d.data, s.data); assert.equal(d.channels, s.channels); assert.equal(d.rate, s.rate);
    assert.deepEqual(new Uint8Array(encodeSampleWav(d)), new Uint8Array(w)); // so the hash does not change again
  }
});

async function example() {
  const song = emptySong(); song.name = "Set test";
  const hash = await hashBytes(encodeSampleWav(A)), store = new Map([[hash, A], ["b".repeat(16), B]]);
  song.samples = [{ slot: 0, name: "kit/kick.wav", hash }, { slot: 3, name: "other/kick.mp3", hash: "b".repeat(16) }, { slot: 5, name: "again.wav", hash }, { slot: 7, name: "lost.wav", hash: "c".repeat(16) }];
  return { song, hash, packed: await packSet(song, async (h) => store.get(h)) };
}
test("a set holds the song and each different sample once, and opens again", async () => {
  const { song, hash, packed } = await example(), before = serialiseSong(song), { song: got, samples } = await openSongFile(packed.bytes);
  assert.deepEqual(packed.missing, ["lost.wav"]); assert.equal(serialiseSong(song), before); assert.equal(got.name, "Set test"); assert.equal(samples.length, 2);
  assert.equal(got.samples[0].hash, hash); assert.equal(got.samples[2].hash, hash); assert.equal(got.samples[3].hash, "c".repeat(16));
  assert.deepEqual(samples.map((x) => x.hash), [hash, got.samples[1].hash]); assert.deepEqual(samples[0].sample, A); assert.deepEqual(samples[1].sample, B);
  assert.deepEqual((await readZip(packed.bytes)).map((e) => e.name), ["set.json", "song.dubtracker.json", "samples/kick.wav", "samples/kick (2).wav"]);
  const store = new Map(samples.map((x) => [x.hash, x.sample])), again = await packSet(got, async (h) => store.get(h));
  // Saving again changes nothing: the hashes are settled.
  assert.deepEqual((await packSet((await openSongFile(again.bytes)).song, async (h) => store.get(h))).bytes, again.bytes);
  assert.deepEqual((await openSongFile(again.bytes)).song, got);
});
test("a plain song file still opens", async () => {
  const song = emptySong(); song.name = "Plain";
  const { song: got, samples } = await openSongFile(new TextEncoder().encode(serialiseSong(song)));
  assert.equal(got.name, "Plain"); assert.equal(samples.length, 0);
});
test("damaged, foreign and newer sets are refused", async () => {
  const { packed } = await example(), files = await readZip(packed.bytes), swap = (name: string, f: (b: Uint8Array) => Uint8Array) => openSongFile(writeZip(files.map((e) => (e.name === name ? { ...e, bytes: f(e.bytes) } : e))));
  const manifest = (edit: (m: { format: string; version: number }) => void) => swap("set.json", (b) => { const m = JSON.parse(new TextDecoder().decode(b)); edit(m); return new TextEncoder().encode(JSON.stringify(m)); });
  await assert.rejects(manifest((m) => { m.version = 2; }), /version 2/); await assert.rejects(manifest((m) => { m.format = "x"; }), /not a Dubtracker set/);
  await assert.rejects(swap("samples/kick.wav", (b) => { const c = b.slice(); c[60] ^= 1; return c; }), /not the sample/);
  await assert.rejects(openSongFile(writeZip(files.filter((e) => e.name !== "samples/kick.wav"))), /has no samples\/kick/);
  const bad = packed.bytes.slice(); bad[bad.length >> 1] ^= 255; await assert.rejects(openSongFile(bad), /damaged/); await assert.rejects(openSongFile(packed.bytes.slice(0, 900)), /damaged/);
});
test("a ZIP with deflated entries opens, and a false size does not", async () => {
  const text = new TextEncoder().encode("dub ".repeat(500)), packed = new Uint8Array(deflateRawSync(text)), z = writeZip([{ name: "a.txt", bytes: packed }]), v = new DataView(z.buffer), central = 30 + 5 + packed.length;
  v.setUint16(central + 10, 8, true); v.setUint32(central + 16, crc32(text), true); v.setUint32(central + 24, text.length, true);
  assert.deepEqual((await readZip(z))[0].bytes, text);
  await assert.rejects(readZip(z, undefined, 100), /too big/);
  v.setUint32(central + 24, 50, true); await assert.rejects(readZip(z), /longer/);
});
