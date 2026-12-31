// Browser smoke test: serves the production build, presses play and checks the engine runs.
// Usage: node tools/smoke.ts [--screenshot path.png]
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { integratedLoudness } from "../web/src/audio/loudness.ts";
import { serialiseSong } from "../web/src/model/song.ts";
import { testSong } from "../web/src/model/testSong.ts";

const shot = process.argv.includes("--screenshot") ? process.argv[process.argv.indexOf("--screenshot") + 1] : null;
const port = 5318;
const server = spawn("npx", ["vite", "preview", "web", "--port", String(port), "--strictPort"], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise<void>((resolve) => server.stdout!.on("data", (d) => String(d).includes(String(port)) && resolve()));

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
let failed = false;
/** Side panels sit in rail groups: open the group, then the panel's tab. */
const GROUP_OF: Record<string, string> = {
  Cell: "Edit", Generate: "Edit", Instruments: "Sound", Samples: "Sound", Mixer: "Mix", "Dub bus": "Mix",
  Automation: "Move", Perform: "Move", Song: "Song", Reference: "Song", Keys: "Help",
};
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
  const openPanel = async (name: string) => {
    await page.locator(".rail-btn", { hasText: GROUP_OF[name] }).click();
    await page.locator("nav.tabs button", { hasText: new RegExp(`^${name}$`) }).click();
  };
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`http://localhost:${port}/`);
  // The app starts with an empty song, so the checks below play the test song, as if it had been autosaved.
  await page.evaluate((song) => { localStorage.clear(); localStorage.setItem("dubtracker.autosave", song); }, serialiseSong(testSong()));
  await page.reload();
  await page.locator("canvas.grid").click();
  await page.keyboard.press("Space");
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => {
    const s = (window as any).app.status;
    return s && { playing: s.playing, row: s.row, orderIndex: s.orderIndex, peak: Math.max(...s.masterPeak), voices: s.activeVoices, flags: s.errorFlags };
  });
  console.log("status", st);
  if (shot) {
    await page.evaluate(() => { const a = (window as any).app; a.selectOrder(1); a.follow = false; a.cursor = { row: 12, ch: 4, field: 5 }; a.changed(); });
    await page.waitForTimeout(200);
    await page.screenshot({ path: shot });
  }
  await page.keyboard.press("Space");

  // Editing: type a note on channel 6 row 0, undo it.
  const cell = (row: number, ch: number) => page.evaluate(([r, c]) => (window as any).app.pattern.cells[r * (window as any).app.channels + c].note, [row, ch]);
  await page.evaluate(() => { const a = (window as any).app; a.follow = false; a.cursor = { row: 0, ch: 5, field: 0 }; a.changed(); });
  await page.keyboard.press("KeyZ");
  const typed = await cell(0, 5);
  await page.keyboard.press("Control+KeyZ");
  const undone = await cell(0, 5);
  console.log("typed note", typed, "after undo", undone);
  if (typed !== 48 || undone !== 0) { console.error("FAIL: note entry or undo"); failed = true; }

  // Generators: Euclid on channel 3, accept with Enter; then chord walk and reject with Backspace.
  await page.evaluate(() => { const a = (window as any).app; a.cursor = { row: 0, ch: 2, field: 0 }; a.changed(); });
  await page.getByRole("button", { name: "Generate", exact: true }).first().click(); // tab
  await page.locator(".panel button.primary").first().click(); // Euclid Generate
  const ghosts = await page.evaluate(() => (window as any).app.pattern.ghosts.filter(Boolean).length);
  await page.keyboard.press("Enter");
  const after = await page.evaluate(() => ({ g: (window as any).app.pattern.ghosts.filter(Boolean).length, notes: (window as any).app.pattern.cells.filter((c: any, i: number) => i % 16 === 2 && c.note).length }));
  console.log("euclid ghosts", ghosts, "after accept", after);
  // The click must not keep the panel on the old channel when the cursor moves.
  const target = await page.evaluate(async () => {
    const app = (window as any).app, from = app.cursor.ch;
    app.cursor.ch = from + 2;
    app.changed();
    await new Promise((r) => setTimeout(r, 100));
    const hint = document.querySelector(".panel .hint")!.textContent!;
    document.querySelector<HTMLElement>(".panel button.primary")!.click();
    await new Promise((r) => setTimeout(r, 100));
    const said = document.body.innerText.includes(`ghosts on channel ${from + 3} (`);
    app.undo();
    app.cursor.ch = from;
    app.changed();
    return { ok: said && hint.includes(`channel ${from + 3} `), hint, said };
  });
  if (!target.ok) { console.error("FAIL: the Generate panel follows the cursor's channel", target); failed = true; }
  if (ghosts === 0 || after.g !== 0 || after.notes < 3) { console.error("FAIL: generate/accept"); failed = true; }
  await page.locator("summary", { hasText: "Chord walker" }).click();
  await page.locator("details", { hasText: "Chord walker" }).locator("button.primary").click();
  await page.keyboard.press("Backspace");
  const rejected = await page.evaluate(() => (window as any).app.pattern.ghosts.filter(Boolean).length);
  if (rejected !== 0) { console.error("FAIL: reject"); failed = true; }

  // Automation: add a lane, draw on it.
  const lanesNow = () => page.evaluate(() => (window as any).app.pattern.lanes.map((l: any) => l.points.filter((p: any) => p !== null).length) as number[]);
  const before = await lanesNow();
  await openPanel("Automation");
  await page.locator(".panel select.pselect").first().selectOption({ index: 1 });
  const lanes = page.locator("canvas.lanes");
  const box = (await lanes.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 10, box.y + 200, { steps: 12 });
  await page.mouse.up();
  const drawn = await lanesNow();
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  console.log("lane points before", before, "after drawing", drawn);
  if (drawn.length !== before.length + 1 || sum(drawn) < sum(before) + 5) { console.error("FAIL: draw automation"); failed = true; }

  // Recording: play with Rec on and drag the feedback control in the Perform panel.
  await openPanel("Perform");
  await page.locator("canvas.grid").click();
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "● Rec" }).click();
  await page.waitForTimeout(400);
  // A knob turns with a vertical drag: 150 px up is three quarters of its range.
  await page.locator('[data-param-id="2"] .knob-dial').scrollIntoViewIfNeeded();
  const fb = (await page.locator('[data-param-id="2"] .knob-dial').boundingBox())!;
  await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await page.mouse.down();
  await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2 - 150, { steps: 30 });
  await page.waitForTimeout(600);
  const held = await page.evaluate(() => (window as any).app.liveCount);
  const badge = await page.locator('[data-param-id="2"]').getAttribute("data-state");
  console.log("badge while held", badge);
  if (badge !== "rec") { console.error("FAIL: a recorded live move shows REC on its control"); failed = true; }
  await page.mouse.up();
  const rec = await page.evaluate(() => {
    const a = (window as any).app;
    const pts = a.song.patterns.flatMap((p: any) => p.lanes.filter((l: any) => l.target === 2).map((l: any) => l.points.filter((x: any) => x !== null).length));
    return { pts, live: a.liveCount, flags: a.status.errorFlags, playing: a.status.playing };
  });
  await page.getByRole("button", { name: "● Rec" }).click();
  await page.keyboard.press("Space");
  console.log("held while still", held, "recorded", rec);
  if (held !== 1) { console.error("FAIL: control released while the pointer was down"); failed = true; }
  if (!rec.pts.length || rec.pts[0] < 1 || rec.live !== 0 || !rec.playing) { console.error("FAIL: record live move"); failed = true; }

  // Macros: drag "Dub out" with Rec on. All four targets hold while the pointer is down, release
  // together when it lifts, and record into lanes.
  // Each target's points as "pattern:row=value", so overwriting an earlier recording also counts.
  const pointsPerTarget = () => page.evaluate(() => {
    const a = (window as any).app;
    return a.song.macros[0].targets.map((t: any) => a.song.patterns.flatMap((p: any, pi: number) =>
      p.lanes.filter((l: any) => l.target === t.id).flatMap((l: any) => l.points.map((x: any, r: number) => (x === null ? null : `${pi}:${r}=${x}`)).filter(Boolean)))) as string[][];
  });
  const macroBefore = await pointsPerTarget();
  await page.locator("canvas.grid").click();
  await page.keyboard.press("Space");
  await openPanel("Perform");
  await page.getByRole("button", { name: "● Rec" }).click();
  await page.waitForTimeout(400);
  await page.locator('[data-param-id="4096"] .knob-dial').scrollIntoViewIfNeeded();
  const mac = (await page.locator('[data-param-id="4096"] .knob-dial').boundingBox())!;
  await page.mouse.move(mac.x + mac.width / 2, mac.y + mac.height / 2);
  await page.mouse.down();
  await page.mouse.move(mac.x + mac.width / 2, mac.y + mac.height / 2 - 220, { steps: 30 });
  await page.waitForTimeout(600);
  const macroHeld = await page.evaluate(() => (window as any).app.liveCount);
  await page.mouse.up();
  const macroAfter = await pointsPerTarget();
  const macroRec = await page.evaluate(() => {
    const a = (window as any).app;
    return { live: a.liveCount, pos: a.macros.pos[0], message: a.message, playing: a.status.playing };
  });
  const grew = macroAfter.map((pts, i) => pts.filter((x) => !macroBefore[i].includes(x)).length);
  await page.getByRole("button", { name: "● Rec" }).click();
  await page.keyboard.press("Space");
  console.log("macro held", macroHeld, "after release", macroRec, "new or changed points per target", grew);
  if (macroHeld !== 4 || macroRec.live !== 0 || grew.some((n) => n < 1) || macroRec.pos < 0.9) { console.error("FAIL: macro move, release or recording"); failed = true; }
  if (process.argv.includes("--perform-shot")) await page.screenshot({ path: process.argv[process.argv.indexOf("--perform-shot") + 1] });

  // Override ownership through the real app and engine wiring.
  const own = await page.evaluate(async () => {
    const a = (window as any).app;
    const r: Record<string, unknown> = {};
    // A live write after a queued replace load keeps its owner: the replace goes first.
    a.engine.load(a.song, 1);
    a.liveMove(2, 0.9);
    r.afterQueuedReplace = a.liveCount;
    a.liveReleaseAll();
    // A screen release leaves a MIDI move on the same macro alone.
    a.macros.move(0, 0.5, "ui");
    a.macros.move(0, 0.8, "midi");
    a.macros.release(0);
    r.midiKept = a.liveCount;
    // A mixer edit drops the override on its param, whoever holds it.
    a.baseEdited(2);
    r.afterMixer = a.overrides.value(2) === undefined;
    a.liveReleaseAll();
    // A crashed engine takes no moves until Restart audio.
    a.engine.onCrash("simulated");
    a.liveMove(2, 0.9);
    a.macros.move(0, 1, "midi");
    r.whileDown = a.liveCount;
    await a.restartEngine();
    a.liveMove(2, 0.9);
    r.afterRestart = a.liveCount;
    a.liveReleaseAll();
    return r;
  });
  console.log("ownership", own);
  if (own.afterQueuedReplace !== 1 || own.midiKept !== 4 || !own.afterMixer || own.whileDown !== 0 || own.afterRestart !== 1) {
    console.error("FAIL: override ownership"); failed = true;
  }

  // Channel 16: Tab reaches it and wraps, a note there plays, and its meter moves.
  await page.evaluate(() => { const a = (window as any).app; a.follow = false; a.cursor = { row: 0, ch: 0, field: 0 }; a.changed(); });
  await page.locator("canvas.grid").click();
  await page.evaluate(() => { const a = (window as any).app; a.cursor = { row: 0, ch: 0, field: 0 }; a.changed(); });
  for (let i = 0; i < 15; i++) await page.keyboard.press("Tab");
  const at16 = await page.evaluate(() => (window as any).app.cursor.ch);
  await page.keyboard.press("Tab");
  const wrapped = await page.evaluate(() => (window as any).app.cursor.ch);
  await page.evaluate(() => {
    const a = (window as any).app;
    for (let r = 0; r < 64; r += 4) a.setCell(r, 15, { note: 36, inst: 1, vol: 60 }, r === 0);
  });
  await page.keyboard.press("Space");
  const peak16 = await page.evaluate(async () => {
    const a = (window as any).app; let pk = 0;
    for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 100)); pk = Math.max(pk, a.status?.channelPeaks?.[15] ?? 0); }
    return pk;
  });
  await page.keyboard.press("Space");
  await page.evaluate(() => (window as any).app.undo());
  console.log("channel 16: Tab reaches", at16, "wraps to", wrapped, "peak", peak16);
  if (at16 !== 15 || wrapped !== 0 || !(peak16 > 0.01)) { console.error("FAIL: channel 16"); failed = true; }

  // Chord and preset browser: auditions while playing never reach the live engine.
  await page.evaluate(() => { const a = (window as any).app; a.follow = false; a.editPattern = 6; a.cursor = { row: 10, ch: 4, field: 0 }; a.changed(); });
  await page.locator("canvas.grid").click();
  await page.evaluate(() => { const a = (window as any).app; a.cursor = { row: 10, ch: 4, field: 0 }; a.changed(); });
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const e = (window as any).app.engine;
    (window as any).sent = [];
    const orig = e.send.bind(e);
    e.send = (m: any, t?: any) => { (window as any).sent.push(m.type); return orig(m, t); };
  });
  await openPanel("Cell");
  await page.locator("summary", { hasText: "Chords" }).click();
  const chordBtn = page.locator("button.chord").nth(9);
  await chordBtn.click();
  await page.waitForFunction(() => (window as any).app.previews.lastLatencyMs > 0, null, { timeout: 10000 });
  const cold = await page.evaluate(() => (window as any).app.previews.lastLatencyMs);
  await page.evaluate(() => { (window as any).app.previews.lastLatencyMs = 0; });
  await chordBtn.click();
  await page.waitForFunction(() => (window as any).app.previews.lastLatencyMs > 0, null, { timeout: 10000 });
  const warm = await page.evaluate(() => ({ ms: (window as any).app.previews.lastLatencyMs, cached: (window as any).app.previews.lastCached }));
  await page.evaluate(() => { (window as any).app.previews.lastLatencyMs = 0; });
  await page.locator("button.chord").nth(14).click();
  await page.waitForFunction(() => (window as any).app.previews.lastLatencyMs > 0, null, { timeout: 10000 });
  const cold2 = await page.evaluate(() => (window as any).app.previews.lastLatencyMs);
  await openPanel("Instruments");
  await page.evaluate(() => { const a = (window as any).app; a.currentInst = 5; a.changed(); });
  await page.locator("summary", { hasText: "Presets" }).click();
  await page.evaluate(() => { (window as any).app.previews.lastLatencyMs = 0; });
  await page.locator(".row.preset button", { hasText: "▶" }).first().click();
  await page.waitForFunction(() => (window as any).app.previews.lastLatencyMs > 0, null, { timeout: 10000 });
  const liveMessages = await page.evaluate(() => (window as any).sent);
  await page.keyboard.press("Space");
  // Apply: one undo step, locked cells and stale targets refused, slot names kept.
  const applied = await page.evaluate(() => {
    const a = (window as any).app;
    const t = a.chords.target();
    const pin = a.chords.pin(t, 0x12);
    const before = JSON.stringify(a.pattern.cells[t.row * a.channels + t.ch]);
    const ok = a.chords.apply(pin);
    const after = a.pattern.cells[t.row * a.channels + t.ch].chord;
    a.undo();
    const undone = JSON.stringify(a.song.patterns[t.pattern].cells[t.row * a.channels + t.ch]) === before;
    const stale = a.chords.apply(pin); // the undo replaced the song
    const t2 = a.chords.target();
    a.setCell(t2.row, t2.ch, { flags: 1 });
    const locked = a.chords.apply(a.chords.pin(a.chords.target(), 0x12));
    a.undo();
    return { ok, after, undone, stale, locked };
  });
  // Preset apply through the button: the slot's sound changes, its name stays, undo reverts it.
  await openPanel("Instruments");
  const presetBefore = await page.evaluate(() => { const a = (window as any).app; const i = a.song.instruments[a.currentInst - 1]; return { name: i.name, params: JSON.stringify(i.params), target: a.presets.target() }; });
  await page.locator(".row.preset button", { hasText: "apply" }).nth(1).click();
  const presetAfter = await page.evaluate((target) => {
    const a = (window as any).app;
    const i = a.song.instruments[a.currentInst - 1];
    const r = { name: i.name, params: JSON.stringify(i.params) };
    a.undo();
    const fake = { id: "x", name: "x", type: target.type, params: i.params, songVersion: 7 };
    const stale = a.presets.apply(fake, target); // the undo replaced the song
    return { ...r, stale };
  }, presetBefore.target);
  console.log("previews: first", cold.toFixed(0), "ms, another chord", cold2.toFixed(0), "ms, again", warm.ms.toFixed(0), "ms cached", warm.cached, "live engine messages", liveMessages, "apply", applied);
  console.log("preset apply: name kept", presetAfter.name === presetBefore.name, "sound changed", presetAfter.params !== presetBefore.params, "stale refused", !presetAfter.stale);
  if (liveMessages.length || !warm.cached || !applied.ok || applied.after !== 0x12 || !applied.undone || applied.stale || applied.locked ||
      presetAfter.name !== presetBefore.name || presetAfter.params === presetBefore.params || presetAfter.stale) {
    console.error("FAIL: chord and preset browser"); failed = true;
  }

  // Pattern length: a new pattern of 6 rows loops at 6, waits for stop to change, and goes back with undo.
  await page.locator("canvas.grid").click();
  await page.getByRole("button", { name: "+ New", exact: true }).click();
  const rowsIn = page.locator("input.pattern-rows");
  await rowsIn.fill("6");
  await rowsIn.press("Enter");
  await page.evaluate(() => { const a = (window as any).app; a.cursor = { ...a.cursor, row: 0 }; a.moveCursor(-1, 0); });
  const lastRow = await page.evaluate(() => (window as any).app.cursor.row);
  await page.evaluate(() => { const a = (window as any).app; a.follow = true; a.setLoop(true); });
  await page.keyboard.press("Space");
  const rowsHeard = await page.evaluate(async () => {
    const a = (window as any).app, seen = new Set<number>();
    for (let i = 0; i < 60; i++) { if (a.status?.playing) seen.add(a.status.row); await new Promise((r) => setTimeout(r, 30)); }
    return [...seen].sort((x, y) => x - y);
  });
  await rowsIn.fill("12");
  await rowsIn.press("Enter");
  const rowsPlaying = await page.evaluate(() => (window as any).app.rows);
  await page.keyboard.press("Space");
  await page.waitForTimeout(200);
  if (process.env.ROWS_SHOT) await page.screenshot({ path: process.env.ROWS_SHOT });
  const rowsAfter = await page.evaluate(() => { const a = (window as any).app; a.setLoop(false); a.undo(); const n = a.rows; a.undo(); return n; });
  console.log("pattern length: last row", lastRow, "rows heard", rowsHeard.join(" "), "while playing", rowsPlaying, "after undo", rowsAfter);
  if (lastRow !== 5 || rowsHeard.length < 2 || rowsHeard.some((r) => r > 5) || rowsPlaying !== 6 || rowsAfter !== 64) { console.error("FAIL: pattern length"); failed = true; }

  // Song lanes: structural order edits wait for stop, Rec to song records, the Song view draws.
  await page.locator("canvas.grid").click();
  await page.evaluate(() => { const a = (window as any).app; a.follow = false; a.selectOrder(0); a.cursor = { row: 0, ch: 0, field: 0 }; a.changed(); });
  // Repeat while stopped, then play: undoing that Repeat must wait for stop as well.
  await page.getByRole("button", { name: "Repeat", exact: true }).click();
  const repeated = await page.evaluate(() => (window as any).app.song.order.length);
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await page.evaluate(() => (window as any).app.undo());
  const afterUndoPlaying = await page.evaluate(() => (window as any).app.song.order.length);
  const orderBefore = await page.evaluate(() => (window as any).app.song.order.length);
  await page.getByRole("button", { name: "Repeat", exact: true }).click();
  const orderWhilePlaying = await page.evaluate(() => (window as any).app.song.order.length);
  await page.locator("select.rec-to").selectOption("song");
  await page.getByRole("button", { name: "● Rec" }).click();
  await page.evaluate(async () => {
    const a = (window as any).app;
    for (let i = 0; i <= 10; i++) { a.liveMove(2, 0.2 + i * 0.05); await new Promise((r) => setTimeout(r, 60)); }
    a.liveRelease(2);
  });
  await page.getByRole("button", { name: "● Rec" }).click();
  await page.keyboard.press("Space");
  const recorded = await page.evaluate(() => (window as any).app.song.songLanes.find((l: any) => l.target === 2)?.points.length ?? 0);
  await page.locator("select.rec-to").selectOption("pattern");
  await openPanel("Automation");
  await page.getByRole("button", { name: "Song lanes", exact: true }).click();
  const laneCanvas = page.locator("canvas.lanes");
  const lb = (await laneCanvas.boundingBox())!;
  const lanesBefore = await page.evaluate(() => (window as any).app.song.songLanes[0].points.length);
  await page.mouse.move(lb.x + lb.width * 0.5, lb.y + 10);
  await page.mouse.down();
  await page.mouse.move(lb.x + lb.width * 0.6, lb.y + 40, { steps: 10 });
  await page.mouse.up();
  const lanesAfter = await page.evaluate(() => (window as any).app.song.songLanes[0].points.length);
  await page.keyboard.down("Alt");
  await page.mouse.move(lb.x + lb.width * 0.5, lb.y + 20);
  await page.mouse.down();
  await page.mouse.move(lb.x + lb.width * 0.6, lb.y + 20, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  const lanesErased = await page.evaluate(() => (window as any).app.song.songLanes[0].points.length);
  console.log("song lanes: order", orderBefore, "->", orderWhilePlaying, "while playing; recorded", recorded, "points; drawn", lanesBefore, "->", lanesAfter, "-> erased", lanesErased);
  console.log("song lanes: undo of a Repeat while playing kept", afterUndoPlaying, "of", repeated, "entries");
  if (afterUndoPlaying !== repeated || orderWhilePlaying !== orderBefore || recorded < 3 || !(lanesAfter > lanesBefore) || !(lanesErased < lanesAfter)) {
    console.error("FAIL: song lanes"); failed = true;
  }

  // Grid: Shift+wheel scrolls the channels without moving the cursor, Ctrl+wheel zooms, fit resets.
  await page.evaluate(() => { const a = (window as any).app; a.cursor = { row: 10, ch: 0, field: 0 }; a.changed(); });
  const g = (await page.locator("canvas.grid").boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  const headX = () => page.evaluate(() => (document.querySelector(".ch-header") as HTMLElement).getBoundingClientRect().left);
  const x0 = await headX();
  await page.keyboard.down("Shift"); await page.mouse.wheel(0, 600); await page.keyboard.up("Shift");
  await page.waitForTimeout(100);
  const x1 = await headX();
  const cursorAfter = await page.evaluate(() => (window as any).app.cursor);
  await page.keyboard.down("Control"); await page.mouse.wheel(0, -200); await page.keyboard.up("Control");
  await page.waitForTimeout(100);
  const zoomed = await page.evaluate(() => localStorage.getItem("dubtracker.gridZoom"));
  await page.getByRole("button", { name: "fit", exact: true }).click();
  const fitted = await page.evaluate(() => localStorage.getItem("dubtracker.gridZoom"));
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(100);
  const rowAfterWheel = await page.evaluate(() => (window as any).app.cursor.row);
  console.log("grid: headers moved", (x0 - x1).toFixed(0), "px, cursor", cursorAfter.ch, cursorAfter.row, "zoom", zoomed, "after fit", fitted, "row after wheel", rowAfterWheel);
  if (!(x0 - x1 > 100) || cursorAfter.ch !== 0 || cursorAfter.row !== 10 || !zoomed || fitted !== null || !(rowAfterWheel > 10)) { console.error("FAIL: grid scroll and zoom"); failed = true; }

  // The getting-started checklist: each "Show me" has a real effect on an empty song. A new page has empty storage.
  {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const tour = await ctx.newPage();
    await tour.goto(`http://localhost:${port}/`);
    const showMe = (i: number) => tour.locator(".checklist li").nth(i).locator("button").click();
    const ticked = (i: number) => tour.locator(".checklist li").nth(i).and(tour.locator(".done")).waitFor({ timeout: 15_000 });
    try {
      for (const i of [0, 1, 2]) { await showMe(i); await ticked(i); }
      const kept = await tour.evaluate(() => { const a = (window as any).app; return { notes: a.pattern.cells.filter((c: any) => c.note).length, playing: !!a.status?.playing }; });
      await showMe(3);
      const knob = (await tour.locator(".panel .g-handle").first().boundingBox())!;
      await tour.mouse.move(knob.x + 4, knob.y + 4);
      await tour.mouse.down();
      await tour.mouse.move(knob.x + 30, knob.y + 30, { steps: 4 });
      await tour.mouse.up();
      await ticked(3);
      await showMe(4);
      await tour.locator(".panel .demo-picker.pointed").waitFor({ timeout: 5_000 });
      console.log("checklist", kept);
      if (!kept.notes || !kept.playing) { console.error("FAIL: checklist"); failed = true; }
    } catch (e) { console.error("FAIL: checklist", String(e)); failed = true; }
    await ctx.close();
  }

  // A link to a demo opens it, and leaves the song kept in the browser alone until the demo is edited. A reload then opens the edit.
  {
    const ctx = await browser.newContext(), p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.goto(`http://localhost:${port}/`);
    await p.evaluate(() => { const a = (window as any).app; a.song.name = "Mine"; a.autosave(); });
    const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem("dubtracker.autosave")!).name);
    const state = () => p.evaluate(() => [(window as any).app.song.name, location.search]);
    const opened = () => p.waitForFunction(() => (window as any).app.song.name === "Iron Tide", null, { timeout: 60_000 });
    await p.goto(`http://localhost:${port}/?demo=iron-tide&x=1`);
    await opened();
    await p.locator(".loading").waitFor({ state: "hidden", timeout: 60_000 });
    await p.waitForTimeout(800);
    const link = { opened: await state(), kept: await saved(), undone: [] as string[], edited: [] as string[], reloaded: [] as string[], unknown: "" };
    await p.reload();
    await opened();
    await p.evaluate(() => (window as any).app.undo());
    link.undone = [(await state())[0], await p.evaluate(() => { (window as any).app.redo(); return (window as any).app.song.name; })];
    await p.evaluate(() => (window as any).app.edit((s: any) => { s.name = "My Tide"; }));
    await p.waitForTimeout(800);
    link.edited = [...(await state()), await saved()];
    await p.reload();
    await p.waitForTimeout(800);
    link.reloaded = await state();
    await p.goto(`http://localhost:${port}/?demo=nope`);
    link.unknown = await p.evaluate(() => (window as any).app.message);
    console.log("demo link", JSON.stringify(link));
    if (JSON.stringify([link.opened, link.kept, link.undone, link.edited, link.reloaded]) !==
        JSON.stringify([["Iron Tide", "?demo=iron-tide&x=1"], "Mine", ["Mine", "Iron Tide"], ["My Tide", "?x=1", "My Tide"], ["My Tide", "?x=1"]]) || !/no demo called nope/.test(link.unknown)) {
      console.error("FAIL: demo link"); failed = true;
    }
    await ctx.close();
  }

  // Demo picker: load Slack Water, with its samples, from the Song panel, then undo back to the song before it.
  const nameBefore = await page.evaluate(() => (window as any).app.song.name);
  await openPanel("Song");
  // The loading indicator shows while it loads, moves forward and goes away again.
  await page.evaluate(() => {
    const el = document.querySelector(".loading")!, seen: { title: string; now: number }[] = ((window as any).loadingSeen = []);
    new MutationObserver(() => { if (!el.classList.contains("hidden")) seen.push({ title: el.querySelector("strong")!.textContent!, now: Number(el.querySelector("[role=progressbar]")!.getAttribute("aria-valuenow") ?? 0) }); })
      .observe(el, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await page.locator(".panel select.pselect", { hasText: "load demo" }).selectOption("slack-water");
  await page.waitForFunction(() => (window as any).app.song.name === "Slack Water", null, { timeout: 60_000 });
  const loaded = await page.evaluate(() => { const a = (window as any).app; return { name: a.song.name, bpm: a.song.bpm, samples: a.song.samples.length }; });
  await page.locator(".loading").waitFor({ state: "hidden", timeout: 60_000 });
  const seen: { title: string; now: number }[] = await page.evaluate(() => (window as any).loadingSeen);
  const file = seen.filter((x) => x.title === "Loading Slack Water").map((x) => x.now), engine = seen.filter((x) => x.title === "Loading samples").length;
  console.log("loading indicator: song updates", file.length, "to", Math.max(...file), "%, engine updates", engine);
  if (file.length < 3 || Math.max(...file) < 80 || file.some((x, i) => i > 0 && x < file[i - 1]) || !engine) { console.error("FAIL: loading indicator"); failed = true; }
  // Play waits for the samples: with an empty engine, the song starts only once they are all in.
  const wait = await page.evaluate(async () => {
    const a = (window as any).app;
    await a.restartEngine();
    const sent: number[] = [], eng = a.engine, send = eng.send.bind(eng);
    eng.send = (m: any, t?: any) => { if (m.type === "playChased") sent.push([...a.samples.state.values()].filter((s) => s === "ready").length); return send(m, t); };
    const start = a.togglePlay(false), pending = a.pendingPlay !== null && a.samples.progress !== null;
    await start;
    for (let i = 0; i < 100 && !a.status?.playing; i++) await new Promise((r) => setTimeout(r, 50));
    const r = { pending, readyAtStart: sent, playing: !!a.status?.playing };
    await a.togglePlay(false);
    return r;
  });
  console.log("play waits for samples", wait);
  if (!wait.pending || wait.readyAtStart.length !== 1 || wait.readyAtStart[0] !== loaded.samples || !wait.playing) { console.error("FAIL: play waits for samples"); failed = true; }
  await page.evaluate(() => (window as any).app.undo());
  const restored = await page.evaluate(() => (window as any).app.song.name);
  console.log("demo picker", loaded, "after undo", restored);
  if (loaded.name !== "Slack Water" || loaded.bpm !== 174 || !loaded.samples || restored !== nameBefore) { console.error("FAIL: demo picker"); failed = true; }

  // Chase: a second Play while preparing cancels, and nothing is heard or recorded before launch.
  const chase = await page.evaluate(async () => {
    const a = (window as any).app;
    a.selectOrder(Math.min(20, a.song.order.length - 1));
    await a.togglePlay(false);
    const heardWhilePreparing = a.heardPosition();
    await a.togglePlay(false); // cancel at once
    await new Promise((r) => setTimeout(r, 400));
    const cancelled = { pending: a.pendingPlay, playing: !!a.status?.playing };
    // Cancel during start-up: the second press comes before the first has finished its awaits.
    const first = a.togglePlay(false);
    const second = a.togglePlay(false);
    await Promise.all([first, second]);
    await new Promise((r) => setTimeout(r, 600));
    const raced = { pending: a.pendingPlay, playing: !!a.status?.playing };
    // Cancel during a deferred audio resume: suspend the context and hold resume() open, press Play,
    // press again to cancel, then let the resume finish. No playChased request may be sent.
    const eng = a.engine, ctx = eng.ctx;
    await ctx.suspend();
    let release: () => void = () => {};
    const realResume = ctx.resume.bind(ctx);
    ctx.resume = () => new Promise<void>((r) => { release = () => realResume().then(() => r()); });
    const sent: string[] = [];
    const realSend = eng.send.bind(eng);
    eng.send = (m: any, t?: any) => { sent.push(m.type); return realSend(m, t); };
    const held = a.togglePlay(false);
    await new Promise((r) => setTimeout(r, 50));
    await a.togglePlay(false); // cancel while resume() is still pending
    release();
    await held;
    await new Promise((r) => setTimeout(r, 300));
    ctx.resume = realResume;
    eng.send = realSend;
    const deferred = { sentPlay: sent.includes("playChased"), pending: a.pendingPlay, playing: !!a.status?.playing };
    await a.togglePlay(false);
    // With the default 1-bar preroll the launch takes about a second: poll for it.
    let sawPreroll = false;
    for (let i = 0; i < 80 && a.status?.chaseState !== 2; i++) {
      sawPreroll ||= (a.status?.chasePrerollRemaining ?? 0) > 0;
      await new Promise((r) => setTimeout(r, 50));
    }
    await new Promise((r) => setTimeout(r, 300));
    const launched = { sawPreroll, state: a.status?.chaseState, gen: a.status?.chaseGeneration === a.playGeneration, order: a.status?.chaseOrderIndex, playing: !!a.status?.playing, heard: !!a.heardPosition() };
    await a.togglePlay(false);
    return { heardWhilePreparing, cancelled, raced, deferred, launched };
  });
  console.log("chase", JSON.stringify(chase));
  if (chase.heardWhilePreparing !== null || chase.cancelled.pending !== null || chase.cancelled.playing || chase.raced.pending !== null || chase.raced.playing || chase.deferred.sentPlay || chase.deferred.pending !== null || chase.deferred.playing ||
      chase.launched.state !== 2 || !chase.launched.gen || !chase.launched.playing || !chase.launched.heard || !chase.launched.sawPreroll) {
    console.error("FAIL: chased play"); failed = true;
  }

  // Samples: import a generated WAV through the file input, use it, and wait for the engine.
  const wav = (() => {
    const rate = 44100, frames = rate / 2, buf = Buffer.alloc(44 + frames * 2);
    buf.write("RIFF", 0); buf.writeUInt32LE(36 + frames * 2, 4); buf.write("WAVEfmt ", 8);
    buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
    buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(frames * 2, 40);
    for (let i = 0; i < frames; i++) buf.writeInt16LE(Math.round(12000 * Math.sin((2 * Math.PI * 220 * i) / rate)), 44 + i * 2);
    return buf;
  })();
  await openPanel("Samples");
  await page.locator('.panel input[type="file"][accept]').setInputFiles({ name: "SmokeTone_A_120bpm.wav", mimeType: "audio/wav", buffer: wav });
  await page.waitForFunction(() => document.querySelector(".panel")?.textContent?.includes("SmokeTone"), null, { timeout: 10000 });
  await page.locator(".sample-list .sample-row", { hasText: "SmokeTone" }).getByRole("button", { name: "Use" }).click();
  const sampleOk = await page.waitForFunction(() => {
    const a = (window as any).app;
    const ref = a.song.samples[0];
    return ref && a.samples.state.get(ref.slot) === "ready" && a.status && (a.status.samplesReady & (1n << BigInt(ref.slot))) !== 0n;
  }, null, { timeout: 15000 }).then(() => true, () => false);
  const smp = await page.evaluate(() => { const a = (window as any).app; return { refs: a.song.samples.length, inst: a.song.instruments[a.currentInst - 1]?.type, state: [...a.samples.state] }; });
  console.log("sample", smp, "ready", sampleOk);
  if (!sampleOk || smp.inst !== 7) { console.error("FAIL: sample import and upload"); failed = true; }

  // Reference A/B. A steady 7-minute mono reference at 22.05 kHz, loaded while
  // the demo plays: the engine's status must keep arriving through the decode and analysis.
  const refRate = 22050, refFrames = refRate * 420;
  const refSignal = new Float32Array(refFrames);
  for (let i = 0; i < refFrames; i++) {
    const t = i / refRate;
    refSignal[i] = 0.25 * Math.sin(2 * Math.PI * 220 * t) + 0.15 * Math.sin(2 * Math.PI * 660 * t) + 0.08 * Math.sin(2 * Math.PI * 1800 * t);
  }
  const refWav = Buffer.alloc(44 + refFrames * 2);
  refWav.write("RIFF", 0); refWav.writeUInt32LE(36 + refFrames * 2, 4); refWav.write("WAVEfmt ", 8);
  refWav.writeUInt32LE(16, 16); refWav.writeUInt16LE(1, 20); refWav.writeUInt16LE(1, 22); refWav.writeUInt32LE(refRate, 24);
  refWav.writeUInt32LE(refRate * 2, 28); refWav.writeUInt16LE(2, 32); refWav.writeUInt16LE(16, 34); refWav.write("data", 36); refWav.writeUInt32LE(refFrames * 2, 40);
  for (let i = 0; i < refFrames; i++) refWav.writeInt16LE(Math.round(refSignal[i] * 32767), 44 + i * 2);
  const refLufs = integratedLoudness([refSignal.subarray(0, refRate * 30)], refRate)!;
  await openPanel("Reference");
  // Start the demo, an independent recorder on the engine's output, and a 60 s watch on the
  // status stream and the output clock. The watch spans the load, the Match and both playing.
  await page.evaluate(async () => {
    const a = (window as any).app, w = window as any, ctx: AudioContext = a.engine.ctx;
    const src = `registerProcessor("smoke-recorder", class extends AudioWorkletProcessor {
      constructor() { super(); this.l = []; this.r = []; this.from = -1; this.n = 0; }
      process(inputs) {
        const i = inputs[0];
        if (this.from < 0) this.from = currentFrame;
        this.l.push((i[0] || new Float32Array(128)).slice()); this.r.push((i[1] || i[0] || new Float32Array(128)).slice());
        if (++this.n === 75) { this.port.postMessage({ from: this.from, l: this.l, r: this.r }); this.l = []; this.r = []; this.from = -1; this.n = 0; }
        return true;
      }
    });`;
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
    const rec = new AudioWorkletNode(ctx, "smoke-recorder", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: "explicit" });
    const mute = ctx.createGain(); mute.gain.value = 0;
    a.engine.output.connect(rec).connect(mute).connect(ctx.destination);
    w.__rec = { node: rec, blocks: [] as { from: number; l: Float32Array[]; r: Float32Array[] }[] };
    rec.port.onmessage = (ev: MessageEvent) => w.__rec.blocks.push(ev.data);
    await a.togglePlay(false);
    for (let i = 0; i < 100 && a.status?.chaseState !== 2; i++) await new Promise((r) => setTimeout(r, 50));
    w.__gaps = { last: performance.now(), max: 0, seen: a.status, t0: performance.now(), clock0: ctx.getOutputTimestamp() };
    w.__gapTimer = setInterval(() => {
      const now = performance.now();
      if (a.status !== w.__gaps.seen) { w.__gaps.max = Math.max(w.__gaps.max, now - w.__gaps.last); w.__gaps.last = now; w.__gaps.seen = a.status; }
    }, 10);
    // Playwright's own transfer of the file into the page blocks the main thread before the app
    // sees it, which no user would see: the gap measured so far restarts when loading begins.
    const load = a.monitor.load.bind(a.monitor);
    a.monitor.load = (f: File, keep?: boolean) => { w.__gaps.last = performance.now(); w.__gaps.max = 0; return load(f, keep); };
  });
  const t0 = Date.now();
  await page.locator('.panel input[type="file"][accept="audio/*"]').setInputFiles({ name: "SmokeReference.wav", mimeType: "audio/wav", buffer: refWav });
  const analysed = await page.waitForFunction(() => (window as any).app.monitor.refLoudness().ready, null, { timeout: 60000 }).then(() => true, () => false);
  const loadSeconds = (Date.now() - t0) / 1000;
  const load = await page.evaluate(() => {
    const w = window as any, a = w.app, m = a.monitor;
    return { maxGapMs: Math.round(Math.max(w.__gaps.max, performance.now() - w.__gaps.last)), playing: !!a.status?.playing, integrated: m.ref?.integrated, duration: m.duration, channels: m.ref?.buffer.numberOfChannels };
  });
  console.log("reference load", JSON.stringify({ ...load, refLufs, loadSeconds }));
  if (!analysed || !load.playing || load.maxGapMs > 300 || Math.abs((load.integrated ?? 99) - refLufs) > 0.2 || Math.abs(load.duration - 420) > 0.1) {
    console.error("FAIL: reference load while playing"); failed = true;
  }
  // Switch states by the buttons, then Match while the demo plays and wait for the 10 s capture.
  for (const name of ["Reference", "Both", "Mix"]) await page.locator(".panel button", { hasText: new RegExp(`^${name}$`) }).click();
  const matched = await page.evaluate(async () => {
    const w = window as any, m = w.app.monitor;
    const state = m.state;
    m.match();
    const capturing = m.matcher.capturing !== null;
    for (let i = 0; i < 300 && m.matcher.capturing !== null; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 600)); // the recorder's last block
    // The recorder's audio over exactly the captured frames, as base64 for Node.
    const cap = m.lastCapture, rate = w.app.engine.ctx.sampleRate;
    const n = Math.round(cap.seconds * rate), l = new Float32Array(n), r = new Float32Array(n);
    let got = 0;
    for (const b of w.__rec.blocks) {
      b.l.forEach((q: Float32Array, k: number) => {
        const f = b.from + k * 128 - cap.from;
        for (let j = 0; j < 128; j++) if (f + j >= 0 && f + j < n) { l[f + j] = q[j]; r[f + j] = b.r[k][j]; got++; }
      });
    }
    w.__rec.blocks = [];
    const b64 = (x: Float32Array) => { let s = ""; const u = new Uint8Array(x.buffer); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
    return { state, capturing, matchDb: m.matcher.matchDb, mixLufs: m.matcher.mixLufs, applied: m.matcher.applied, note: m.note, rate, got, n, l: b64(l), r: b64(r) };
  });
  const recL = new Float32Array(Buffer.from(matched.l, "base64").buffer.slice(0)), recR = new Float32Array(Buffer.from(matched.r, "base64").buffer.slice(0));
  const recordedLufs = integratedLoudness([recL, recR], matched.rate);
  const wantDb = recordedLufs === null ? NaN : Math.min(6, recordedLufs - refLufs);
  console.log("match", JSON.stringify({ state: matched.state, matchDb: matched.matchDb, mixLufs: matched.mixLufs, recordedLufs, applied: matched.applied, wantDb, coverage: matched.got / matched.n, note: matched.note }));
  if (matched.state !== "mix" || !matched.capturing || matched.matchDb === null || matched.got !== matched.n || !(Math.abs(matched.applied - wantDb) < 0.5)) {
    console.error("FAIL: match against an independent recording"); failed = true;
  }
  // Both playing for 60 s with the panel open: no stalls in status or output clock.
  const watch = await page.evaluate(async () => {
    const w = window as any, a = w.app, m = a.monitor, ctx: AudioContext = a.engine.ctx;
    w.__rec.node.disconnect();
    m.setState("both");
    m.play();
    // A fresh 60 s window with both sources playing throughout.
    await new Promise((r) => setTimeout(r, 200));
    Object.assign(w.__gaps, { last: performance.now(), max: 0, t0: performance.now(), clock0: ctx.getOutputTimestamp() });
    while (performance.now() - w.__gaps.t0 < 60000) await new Promise((r) => setTimeout(r, 250));
    clearInterval(w.__gapTimer);
    const c0 = w.__gaps.clock0, c1 = ctx.getOutputTimestamp();
    const wall = (c1.performanceTime! - c0.performanceTime!) / 1000, audio = c1.contextTime! - c0.contextTime!;
    const r = { seconds: Math.round(wall), driftMs: Math.round((wall - audio) * 1000), maxGapMs: Math.round(Math.max(w.__gaps.max, performance.now() - w.__gaps.last)), playing: !!a.status?.playing, refPlaying: m.refPlaying };
    m.stop();
    m.setState("mix");
    return r;
  });
  console.log("60 s watch", JSON.stringify(watch));
  if (watch.seconds < 59 || Math.abs(watch.driftMs) > 50 || watch.maxGapMs > 300 || !watch.playing || !watch.refPlaying) {
    console.error("FAIL: continuity over 60 s"); failed = true;
  }
  // Hear the reference alone with the song stopped: the bus must read the matched loudness.
  const heard = await page.evaluate(async () => {
    const a = (window as any).app, m = a.monitor;
    await a.togglePlay(false);
    m.setState("ref");
    m.seek(60);
    m.play();
    await new Promise((r) => setTimeout(r, 300));
    m.resetMeters();
    await new Promise((r) => setTimeout(r, 4500));
    const r = { bus: m.bus?.integrated, ref: m.refReading?.integrated, playing: m.refPlaying, pos: m.position() };
    m.stop();
    m.setState("mix");
    return r;
  });
  console.log("reference heard", JSON.stringify(heard), "want", (refLufs + matched.applied).toFixed(2));
  if (!heard.playing || heard.pos < 64 || Math.abs((heard.bus ?? 99) - (refLufs + matched.applied)) > 0.5 || Math.abs((heard.ref ?? 99) - refLufs) > 0.3) {
    console.error("FAIL: matched reference level"); failed = true;
  }
  // A loop over a silent region of a reference reads silent, not the audio around it.
  const silentLoop = await page.evaluate(async () => {
    const m = (window as any).app.monitor, ctx = (window as any).app.engine.ctx as AudioContext;
    const rate = ctx.sampleRate, buf = ctx.createBuffer(2, rate * 20, rate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = i / rate < 8 || i / rate > 12 ? 0.3 * Math.sin(i / 7) : 0; }
    // Encode as 16-bit WAV and load it as a file.
    const n = buf.length, out = new DataView(new ArrayBuffer(44 + n * 4));
    const str = (o: number, t: string) => [...t].forEach((ch, i) => out.setUint8(o + i, ch.charCodeAt(0)));
    str(0, "RIFF"); out.setUint32(4, 36 + n * 4, true); str(8, "WAVEfmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true);
    out.setUint32(24, rate, true); out.setUint32(28, rate * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); str(36, "data"); out.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) out.setInt16(44 + i * 4 + c * 2, Math.round(buf.getChannelData(c)[i] * 32767), true);
    await m.load(new File([out.buffer], "gap.wav"));
    for (let i = 0; i < 100 && !m.refLoudness().ready; i++) await new Promise((r) => setTimeout(r, 50));
    const whole = m.refLoudness();
    m.setLoop([8.5, 11.5]);
    for (let i = 0; i < 100 && !m.refLoudness().ready; i++) await new Promise((r) => setTimeout(r, 50));
    const loop = m.refLoudness();
    m.setLoop(null);
    return { whole, loop };
  });
  console.log("silent loop", JSON.stringify(silentLoop));
  if (!silentLoop.whole.ready || silentLoop.whole.lufs === null || !silentLoop.loop.ready || silentLoop.loop.lufs !== null || silentLoop.loop.scope !== "loop") {
    console.error("FAIL: loop-region loudness"); failed = true;
  }
  // Decodes run one at a time and the newest request wins. A restart keeps the decoded reference.
  const lifecycle = await page.evaluate(async () => {
    const a = (window as any).app, m = a.monitor;
    const ctx: AudioContext = a.engine.ctx, real = ctx.decodeAudioData.bind(ctx);
    let active = 0, maxActive = 0, calls = 0;
    (ctx as any).decodeAudioData = async (b: ArrayBuffer) => { calls++; active++; maxActive = Math.max(maxActive, active); try { return await real(b); } finally { active--; } };
    const wav = (seconds: number) => {
      const rate = 48000, n = rate * seconds, v = new DataView(new ArrayBuffer(44 + n * 2));
      const str = (o: number, t: string) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
      str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(8000 * Math.sin(i / 9)), true);
      return v.buffer;
    };
    const loads = [m.load(new File([wav(30)], "first.wav")), m.load(new File([wav(31)], "second.wav")), m.load(new File([wav(32)], "third.wav"))];
    await Promise.all(loads);
    for (let i = 0; i < 100 && !m.refLoudness().ready; i++) await new Promise((r) => setTimeout(r, 50));
    (ctx as any).decodeAudioData = real;
    const serial = { maxActive, calls, name: m.ref?.name, duration: Math.round(m.duration) };
    // Restart audio: the same decoded buffer serves the new context, and the reference plays.
    m.setLoop([2, 6]);
    const buffer = m.ref?.buffer;
    await a.restartEngine();
    for (let i = 0; i < 100 && !a.engine; i++) await new Promise((r) => setTimeout(r, 50));
    m.play();
    await new Promise((r) => setTimeout(r, 1500));
    const restarted = { sameBuffer: m.ref?.buffer === buffer, loop: m.loop, playing: m.refPlaying, ref: m.refReading?.momentary ?? null };
    m.stop();
    m.setLoop(null);
    return { serial, restarted };
  });
  console.log("reference lifecycle", JSON.stringify(lifecycle));
  if (lifecycle.serial.maxActive !== 1 || lifecycle.serial.calls > 2 || lifecycle.serial.name !== "third.wav" || lifecycle.serial.duration !== 32 ||
      !lifecycle.restarted.sameBuffer || !lifecycle.restarted.playing || lifecycle.restarted.ref === null || lifecycle.restarted.loop?.[0] !== 2) {
    console.error("FAIL: reference decode queue or restart"); failed = true;
  }
  // Crossfades, rendered offline: a constant input through the retargeted gain.
  const fades = await page.evaluate(async () => {
    const retarget = (window as any).app.monitor.constructor.retarget;
    const rate = 48000, q = 128 / rate;
    const ctx = new OfflineAudioContext(1, rate, rate);
    const src = new ConstantSourceNode(ctx, { offset: 1 });
    const g = new GainNode(ctx, { gain: 1 });
    src.connect(g).connect(ctx.destination);
    src.start();
    // A switch at quantum 100, then two rapid retargets in the middle of it.
    const at = (n: number, to: number) => ctx.suspend(n * q).then(() => { retarget(g.gain, to, ctx.currentTime, 0.02); void ctx.resume(); });
    void at(100, 0); void at(104, 1); void at(106, 0.5); void at(200, 0);
    const out = (await ctx.startRendering()).getChannelData(0);
    let maxStep = 0;
    for (let i = 1; i < out.length; i++) maxStep = Math.max(maxStep, Math.abs(out[i] - out[i - 1]));
    const start = Math.round((200 * q + 0.005) * rate), end = start + Math.round(0.02 * rate);
    return { maxStep, before: out[start - 1], atEnd: out[end], afterEnd: out[end + 1], held: out[Math.round(150 * q * rate)] };
  });
  console.log("crossfades", JSON.stringify(fades));
  // One 20 ms ramp moves at most 1/960 a sample; endpoints land within one sample.
  if (fades.maxStep > 1 / 960 + 1e-6 || Math.abs(fades.held - 0.5) > 1e-6 || Math.abs(fades.before - 0.5) > 1e-3 || Math.abs(fades.atEnd) > 1 / 960 + 1e-6 || fades.afterEnd !== 0) {
    console.error("FAIL: crossfade envelope"); failed = true;
  }
  // An export is byte-identical in the Mix and Reference states: the monitor never reaches it.
  await page.evaluate(() => (window as any).app.edit((s: any) => { s.order = s.order.slice(0, 1); }));
  await openPanel("Song");
  const exportHash = async () => {
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Export WAV" }).click()]);
    const chunks: Buffer[] = [];
    for await (const c of (await dl.createReadStream())!) chunks.push(c as Buffer);
    return createHash("sha256").update(Buffer.concat(chunks)).digest("hex");
  };
  const mixHash = await exportHash();
  await page.evaluate(() => (window as any).app.monitor.setState("ref"));
  const refHash = await exportHash();
  await page.evaluate(() => (window as any).app.monitor.setState("mix"));
  console.log("export in mix and reference states", mixHash.slice(0, 12), refHash.slice(0, 12));
  if (mixHash !== refHash) { console.error("FAIL: export differs by monitor state"); failed = true; }

  // Sound shaping: the slide command is typed in the effect column, and the
  // mixer's LFO sync control sets the channel's lfoSync and hides the rate. M11 adds the phase.
  await page.locator("canvas.grid").click();
  await page.evaluate(() => { const a = (window as any).app; a.follow = false; a.cursor = { row: 4, ch: 3, field: 8 }; a.changed(); });
  await page.keyboard.press("KeyN");
  const slide = await page.evaluate(() => (window as any).app.pattern.cells[4 * (window as any).app.channels + 3].fx1c);
  await openPanel("Mixer");
  const syncSel = page.locator(".panel label.param", { hasText: "lfo sync" }).locator("select");
  await syncSel.selectOption({ label: "1/16" });
  // The mixer rebuilds once the select loses focus.
  await page.waitForFunction(() => document.querySelector(".panel")?.textContent?.includes("Synced"), null, { timeout: 5000 }).catch(() => {});
  const synced = await page.evaluate(() => {
    const a = (window as any).app;
    return { sync: a.song.channels[3].params[20], rateShown: !!document.querySelector(".panel")?.textContent?.includes("lfo rate") };
  });
  // While synced, the mixer shows the LFO phase, which sets the channel's lfoPhase.
  // A typed value: click the knob's value, type, Enter.
  const phaseKnob = page.locator(".panel .knob", { hasText: "lfo phase" });
  const phaseShown = await phaseKnob.count() > 0;
  if (phaseShown) {
    await phaseKnob.locator(".knob-value").click();
    await phaseKnob.locator(".knob-input").fill("0.25");
    await phaseKnob.locator(".knob-input").press("Enter");
  }
  const phase = await page.evaluate(() => (window as any).app.song.channels[3].params[21]);
  console.log("lfo phase", JSON.stringify({ phaseShown, phase }));
  if (!phaseShown || Math.abs(phase - 0.25) > 0.01) { console.error("FAIL: LFO phase control"); failed = true; }
  // The pointer shows a hand over the grid's horizontal scrollbar thumb.
  const grid = page.locator("canvas.grid");
  const gridBox = (await grid.boundingBox())!;
  await page.evaluate(() => { const a = (window as any).app; a.cursor = { row: 0, ch: 0, field: 0 }; a.changed(); });
  await page.mouse.move(gridBox.x + 20, gridBox.y + gridBox.height - 3);
  const barCursor = await grid.evaluate((c) => (c as HTMLCanvasElement).style.cursor);
  await page.mouse.move(gridBox.x + gridBox.width / 2, gridBox.y + gridBox.height / 2);
  const gridCursor = await grid.evaluate((c) => (c as HTMLCanvasElement).style.cursor);
  console.log("scrollbar cursor", barCursor, "grid cursor", JSON.stringify(gridCursor));
  if (barCursor !== "grab" || gridCursor !== "") { console.error("FAIL: scrollbar cursor"); failed = true; }
  console.log("sound shaping", JSON.stringify({ slide, ...synced }));
  if (slide !== "N".charCodeAt(0) || synced.sync !== 1 || synced.rateShown) { console.error("FAIL: slide command or LFO sync control"); failed = true; }

  // Channels: add one from the Mixer, see its header and the engine's count, remove
  // it again after the confirmation, and undo the removal. Bindings follow their channels.
  page.on("dialog", (d) => void d.accept());
  await page.evaluate(() => { const a = (window as any).app; a.cursor = { row: 0, ch: 15, field: 0 }; a.changed(); });
  await page.locator("button", { hasText: "+ Channel" }).click();
  await page.waitForFunction(() => (window as any).app.status?.channelCount === 17, null, { timeout: 5000 }).catch(() => {});
  const added = await page.evaluate(() => {
    const a = (window as any).app;
    a.midi?.setBindings([["0:20", 2048 + 2], ["0:21", 256 + 15 * 32 + 2]]); // channel 17 and channel 16 cutoff
    return { channels: a.channels, headers: document.querySelectorAll(".ch-header").length, engine: a.status?.channelCount, cursor: a.cursor.ch };
  });
  await page.evaluate(() => { const a = (window as any).app; a.cursor = { row: 0, ch: 15, field: 0 }; a.changed(); });
  await page.waitForTimeout(100);
  await page.locator("button", { hasText: "Remove channel" }).click();
  await page.waitForFunction(() => (window as any).app.status?.channelCount === 16, null, { timeout: 5000 }).catch(() => {});
  const removed = await page.evaluate(() => {
    const a = (window as any).app;
    return { channels: a.channels, headers: document.querySelectorAll(".ch-header").length, engine: a.status?.channelCount, bindings: [...(a.midi?.bindings ?? [])] };
  });
  await page.evaluate(() => (window as any).app.undo());
  await page.waitForFunction(() => (window as any).app.status?.channelCount === 17, null, { timeout: 5000 }).catch(() => {});
  const undoneCh = await page.evaluate(() => {
    const a = (window as any).app;
    return { channels: a.channels, engine: a.status?.channelCount, bindings: [...(a.midi?.bindings ?? [])] };
  });
  console.log("channels", JSON.stringify({ added, removed, undone: undoneCh }));
  if (added.channels !== 17 || added.headers !== 17 || added.engine !== 17 || added.cursor !== 16) { console.error("FAIL: add a channel"); failed = true; }
  if (removed.channels !== 16 || removed.headers !== 16 || removed.engine !== 16 || JSON.stringify(removed.bindings) !== JSON.stringify([["0:20", 256 + 15 * 32 + 2]])) {
    console.error("FAIL: remove a channel"); failed = true;
  }
  if (undoneCh.channels !== 17 || undoneCh.engine !== 17 || undoneCh.bindings.length !== 2) { console.error("FAIL: undo a channel removal"); failed = true; }
  await page.evaluate(() => (window as any).app.midi?.setBindings([]));

  // UI fidelity. Knobs: a drag is one undo step, a click that changes nothing is
  // none, Tab moves focus without moving the cursor, and Delete resets to the default.
  await page.evaluate(() => { const a = (window as any).app; a.cursor = { row: 0, ch: 2, field: 0 }; a.changed(); });
  await openPanel("Mixer");
  const undoDepth = () => page.evaluate(() => (window as any).app.history.depth);
  const volDial = page.locator('.panel [data-param-id="320"] .knob-dial'); // channel 3 volume: 256 + 2 × 32 + 0
  const vb = (await volDial.boundingBox())!;
  const depth0 = await undoDepth();
  await page.mouse.click(vb.x + vb.width / 2, vb.y + vb.height / 2);
  const depth1 = await undoDepth();
  await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2);
  await page.mouse.down();
  await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2 + 40, { steps: 10 });
  await page.mouse.up();
  const depth2 = await undoDepth();
  const volAfter = await page.evaluate(() => (window as any).app.song.channels[2].params[0]);
  await page.keyboard.press("Tab");
  const afterTab = await page.evaluate(() => ({ ch: (window as any).app.cursor.ch, focus: document.activeElement?.closest("[data-param-id]")?.getAttribute("data-param-id") }));
  await volDial.focus();
  await page.keyboard.press("Delete");
  const volReset = await page.evaluate(() => (window as any).app.song.channels[2].params[0]);
  console.log("knob", JSON.stringify({ depth0, depth1, depth2, volAfter, afterTab, volReset }));
  if (depth1 !== depth0 || depth2 !== depth0 + 1 || !(volAfter < 0.8)) { console.error("FAIL: knob drag and undo grouping"); failed = true; }
  if (afterTab.ch !== 2 || afterTab.focus === "320") { console.error("FAIL: Tab on a knob moves focus, not the cursor"); failed = true; }
  if (Math.abs(volReset - 0.8) > 1e-6) { console.error("FAIL: Delete resets a knob"); failed = true; }

  // MIDI learn: clicking a switch arms it and does not flip it.
  const muteBefore = await page.evaluate(() => (window as any).app.song.channels[2].params[7]);
  await page.evaluate(() => { const a = (window as any).app; a.midi.learnMode = true; a.changed(); });
  await page.locator('.panel [data-param-id="327"] button.switch').click();
  const learn = await page.evaluate(() => { const a = (window as any).app; return { mute: a.song.channels[2].params[7], target: a.midi.learnTarget }; });
  await page.evaluate(() => { const a = (window as any).app; a.midi.learnMode = false; a.midi.learnTarget = null; a.changed(); });
  console.log("learn on a switch", JSON.stringify({ muteBefore, ...learn }));
  if (learn.mute !== muteBefore || learn.target !== 327) { console.error("FAIL: MIDI learn on a switch"); failed = true; }

  // The mixer console: letters do not edit the hidden grid, and solo mutes the other channels live.
  await page.locator(".view-bar .seg button", { hasText: "Mixer" }).click();
  await page.locator(".mixer-view").click({ position: { x: 5, y: 5 } });
  const cellBefore = await page.evaluate(() => JSON.stringify((window as any).app.cell()));
  await page.keyboard.press("KeyQ");
  const cellAfter = await page.evaluate(() => JSON.stringify((window as any).app.cell()));
  const sent: [number, number][][] = [];
  await page.exposeFunction("smokeLive", (pairs: [number, number][]) => { sent.push(pairs); });
  await page.evaluate(() => {
    const eng = (window as any).app.engine;
    const orig = eng.liveBatch.bind(eng);
    eng.liveBatch = (pairs: [number, number][]) => { (window as any).smokeLive(pairs.map(([i, v]) => [i, Number.isNaN(v) ? -1 : v])); orig(pairs); };
  });
  await page.locator(".mx-strip").nth(0).locator(".mx-s").click();
  await page.waitForTimeout(100);
  const soloSent = sent.flat();
  await page.locator(".mx-strip").nth(0).locator(".mx-s").click();
  await page.waitForTimeout(100);
  const unsoloSent = sent.flat().slice(soloSent.length);
  const strips = await page.locator(".mx-strip").count();
  await page.locator(".view-bar .seg button", { hasText: "Pattern" }).click();
  const muteId = (ch: number) => (ch < 16 ? 256 + ch * 32 + 7 : 2048 + (ch - 16) * 32 + 7);
  const soloOk = soloSent.some(([id, v]) => id === muteId(1) && v === 1) && !soloSent.some(([id, v]) => id === muteId(0) && v === 1);
  const unsoloOk = unsoloSent.some(([id, v]) => id === muteId(1) && v === -1);
  console.log("mixer view", JSON.stringify({ strips, typedIntoHiddenGrid: cellBefore !== cellAfter, soloOk, unsoloOk }));
  if (cellBefore !== cellAfter) { console.error("FAIL: a key edited the grid while the mixer showed"); failed = true; }
  if (strips !== (await page.evaluate(() => (window as any).app.channels)) + 1) { console.error("FAIL: a strip per channel and a master"); failed = true; }
  if (!soloOk || !unsoloOk) { console.error("FAIL: solo sends live mutes and releases them"); failed = true; }

  if (!st || !st.playing || st.peak <= 0) { console.error("FAIL: engine not playing or silent"); failed = true; }
  if (errors.length) { console.error("page errors:", errors); failed = true; }
} finally {
  await browser.close();
  server.kill();
}
if (failed) process.exit(1);
console.log("smoke OK");
