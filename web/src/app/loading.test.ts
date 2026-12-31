import assert from "node:assert/strict";
import { test } from "node:test";
import { Loading, readWithProgress } from "./loading.ts";

test("the newest job shows, and an older one comes back when it ends", () => {
  let changes = 0;
  const l = new Loading(() => changes++), a = l.begin("a"), b = l.begin("b");
  assert.equal(l.current?.title, "b");
  a.end(); a.end();
  assert.equal(l.current?.title, "b", "ending one job leaves the other");
  b.end();
  assert.equal(l.current, null);
  assert.ok(changes >= 4);
});

test("a job's bar never goes back, and stays between 0 and 1", () => {
  const l = new Loading(() => {}), j = l.begin("a");
  assert.equal(l.current?.fraction, null, "not known at first");
  j.update("x", 0.5); j.update("y", 0.2);
  assert.deepEqual(l.current, { title: "a", detail: "y", fraction: 0.5 });
  j.update("z", 7);
  assert.equal(l.current?.fraction, 1);
});

test("a download keeps its bytes and reports its size only when it is known", async () => {
  const bytes = Uint8Array.from({ length: 5000 }, (_, i) => i % 251);
  const get = async (headers: Record<string, string>) => {
    const seen: [number, number | null][] = [];
    const body = new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 3000)); c.enqueue(bytes.slice(3000)); c.close(); } });
    assert.deepEqual(await readWithProgress(new Response(body, { headers }), (n, total) => seen.push([n, total])), bytes);
    return seen;
  };
  assert.deepEqual(await get({ "content-length": "5000" }), [[3000, 5000], [5000, 5000]]);
  assert.deepEqual(await get({}), [[3000, null], [5000, null]]);
  assert.deepEqual(await get({ "content-length": "900", "content-encoding": "gzip" }), [[3000, null], [5000, null]]);
});
