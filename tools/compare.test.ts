import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSpec, matchGains, pageHtml, type Spec } from "./compare.ts";

const spec = (over: Partial<Spec> = {}): Spec => ({ key: "a-b", title: "T", versions: [{ name: "Now", song: "iron-tide" }, { name: "New", song: "x.wav" }], ...over });

test("a page spec with a missing or unknown part is refused", () => {
  checkSpec(spec());
  assert.throws(() => checkSpec(spec({ key: "../x" })), /key/);
  assert.throws(() => checkSpec(spec({ versions: [{ name: "Now", song: "iron-tide" }] })), /two/);
  assert.throws(() => checkSpec(spec({ versions: [{ name: "Now", song: "iron-tide" }, { name: "New", song: "no-such-demo" }] })), /no-such-demo/);
  assert.throws(() => checkSpec(spec({ places: [["Start", 0]] })), /bars from 1/);
});

test("versions are only ever turned down, to the quietest", () => {
  assert.deepEqual(matchGains([{ lufs: -12, peak: -1 }, { lufs: -15, peak: -3 }, { lufs: -13, peak: -1 }]), [-3, 0, -2]);
});

test("the page has a player for each version, buttons at the right time, and escaped text", () => {
  const html = pageHtml(spec({ title: "A <b>", places: [["Peak", 5]] }), 120);
  assert.equal(html.match(/<audio /g)?.length, 2);
  assert.match(html, /data-v="v2" data-t="8\.000">Peak</);
  assert.ok(!html.includes("<b>"));
  assert.ok(!pageHtml(spec({ places: [["Peak", 5]] }), undefined).includes("<button"));
});
