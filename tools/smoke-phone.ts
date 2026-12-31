// Browser smoke test of the phone layout: serves the production build to a touch screen, and taps, drags, holds and pinches.
// Usage: node tools/smoke-phone.ts [--screenshots FOLDER]
import { chromium, type Page } from "playwright";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { serialiseSong } from "../web/src/model/song.ts";
import { testSong } from "../web/src/model/testSong.ts";

const shots = process.argv.includes("--screenshots") ? process.argv[process.argv.indexOf("--screenshots") + 1] : null;
const port = 5319;
const server = spawn("npx", ["vite", "preview", "web", "--port", String(port), "--strictPort"], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise<void>((resolve) => server.stdout!.on("data", (d) => String(d).includes(String(port)) && resolve()));

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
let failed = false;
const check = (ok: boolean, what: string, got?: unknown) => {
  console.log(ok ? "ok  " : "FAIL", what, got === undefined ? "" : JSON.stringify(got));
  if (!ok) failed = true;
};

interface Point { x: number; y: number }
/** Real touches, through the browser's input pipeline: mouse events would miss the touch code. */
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", points: Point[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
  return {
    down: (...p: Point[]) => send("touchStart", p),
    up: () => send("touchEnd", []),
    async move(from: Point[], to: Point[], steps = 8) {
      for (let i = 1; i <= steps; i++) await send("touchMove", from.map((p, k) => ({ x: p.x + ((to[k].x - p.x) * i) / steps, y: p.y + ((to[k].y - p.y) * i) / steps })));
    },
  };
}

const state = (page: Page) => page.evaluate(() => {
  const a = (window as any).app;
  return { row: a.cursor.row, ch: a.cursor.ch, region: a.region(), notes: a.pattern.cells.filter((c: any) => c.note).length, view: a.view, live: a.liveCount };
});
/** The app draws in the next animation frame after a change. */
const drawn = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const headX = (page: Page) => page.evaluate(() => document.querySelector(".ch-header")!.getBoundingClientRect().left);
/** Buttons and inputs that reach past the sides of the window, outside anything that scrolls sideways. */
const spills = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("button, select, input")].filter((el) => {
  const r = el.getBoundingClientRect();
  if (!r.width || el.closest(".tk-tools, .mixer-view, .song-scroll, .ch-headers, .lane-scroll")) return false;
  return r.left < -1 || r.right > innerWidth + 1;
}).map((el) => el.textContent || el.className));

try {
  for (const [name, width, height] of [["portrait", 390, 844], ["small", 360, 640], ["landscape", 844, 390]] as const) {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript((song) => { localStorage.setItem("dubtracker.autosave", song); localStorage.setItem("dubtracker.checklist", "dismissed"); }, serialiseSong(testSong()));
    await page.goto(`http://localhost:${port}/`);
    const touch = await fingers(page);
    const shot = async (what: string) => { if (shots) { await page.waitForTimeout(150); await page.screenshot({ path: join(shots, `${name}-${what}.png`) }); } };
    const label = (s: string) => `${name}: ${s}`;
    check(await page.evaluate(() => document.body.classList.contains("phone")), label("the phone layout shows"));
    const grid = (await page.locator("canvas.grid").boundingBox())!;
    check(grid.width > width * 0.85 && grid.height > (name === "landscape" ? 90 : 180), label("the grid has room"), grid);
    await shot("pattern");

    // A tap moves the cursor, and a key plays a note and writes it.
    const at = { x: grid.x + 60, y: grid.y + 70 };
    await page.evaluate(() => { const a = (window as any).app; a.follow = false; a.selectOrder(3); });
    await touch.down(at); await touch.up();
    const tapped = await state(page);
    check(tapped.row > 0 && tapped.ch === 0 && !tapped.region, label("a tap moves the cursor"), tapped);
    const cell = (row: number) => page.evaluate((r) => (window as any).app.pattern.cells[r * (window as any).app.channels].note, row);
    const key = (await page.locator('.tk-piano [data-semi="4"]').boundingBox())!;
    const k = { x: key.x + key.width / 2, y: key.y + key.height - 12 };
    await touch.down(k);
    await page.waitForFunction(() => !!(window as any).app.engine, null, { timeout: 15_000 });
    await page.waitForFunction(() => (window as any).app.status?.activeVoices > 0, null, { timeout: 5_000 }).then(() => check(true, label("a key sounds with the audio off before")), () => check(false, label("a key sounds with the audio off before")));
    await touch.up();
    const written = await cell(tapped.row);
    await page.locator(".tk-tools button", { hasText: "Undo" }).tap();
    check(written === 52 && (await cell(tapped.row)) !== 52, label("a key writes E-3, and Undo takes it back"), written);

    // Drags scroll the rows and the channels, and a long press selects.
    const mid = { x: grid.x + grid.width / 2, y: grid.y + grid.height / 2 };
    await page.evaluate(() => { const a = (window as any).app; a.cursor = { row: 0, ch: 0, field: 0 }; a.changed(); });
    await touch.down(mid); await touch.move([mid], [{ x: mid.x, y: mid.y - 60 }]); await touch.up();
    const scrolled = await state(page);
    check(scrolled.row > 2 && scrolled.ch === 0 && !scrolled.region, label("a drag up scrolls the rows"), scrolled.row);
    const x0 = await headX(page);
    await touch.down(mid); await touch.move([mid], [{ x: mid.x - 120, y: mid.y + 5 }]); await touch.up();
    await drawn(page);
    const moved = x0 - (await headX(page));
    check(Math.abs(moved - 120) < 3, label("a drag sideways scrolls the channels"), moved);
    await touch.down(at); await page.waitForTimeout(600);
    await touch.move([at], [{ x: at.x, y: at.y + 40 }]); await touch.up();
    const sel = await state(page);
    check(!!sel.region && sel.region.row1 > sel.region.row0, label("a long press selects"), sel.region);
    await drawn(page);
    check(await page.locator(".tk-tools button", { hasText: "Copy" }).isVisible(), label("Copy shows with a selection"));
    const font = () => page.evaluate(() => Number(localStorage.getItem("dubtracker.gridZoom")));
    const pinch = [{ x: mid.x - 30, y: mid.y }, { x: mid.x + 30, y: mid.y }];
    await touch.down(...pinch); await touch.move(pinch, [{ x: mid.x - 50, y: mid.y }, { x: mid.x + 50, y: mid.y }]); await touch.up();
    check((await font()) > 14, label("a pinch zooms"), await font());

    // Panels open and close from the bar, and nothing spills over the sides.
    const rail = page.locator(".rail-btn");
    for (let i = 0; i < (await rail.count()); i++) {
      await rail.nth(i).tap();
      await drawn(page);
      await shot(`panel-${i}`);
      const tabs = page.locator("nav.tabs button");
      const over: string[] = [];
      for (let k = 0; k < (await tabs.count()); k++) {
        await tabs.nth(k).tap();
        await drawn(page);
        await page.evaluate(() => document.querySelectorAll<HTMLDetailsElement>(".panel details").forEach((d) => { d.open = true; }));
        over.push(...(await spills(page)));
      }
      check((await page.locator(".right").isVisible()) && !over.length, label(`panel ${await rail.nth(i).innerText()} opens and fits`), over);
    }
    await rail.last().tap();
    await drawn(page);
    check(!(await page.locator(".right").isVisible()), label("a second tap closes the panel"));
    for (const view of ["Mixer", "Song"]) {
      await page.locator(".view-bar button", { hasText: view }).tap();
      await drawn(page);
      const over = await spills(page);
      check((await state(page)).view === view.toLowerCase() && !over.length, label(`the ${view} view fits`), over);
      await shot(view.toLowerCase());
    }
    check(await page.locator(".left").isVisible(), label("the order list shows under the song"));

    // Perform mode: a throw lasts as long as the finger.
    await page.locator(".top button", { hasText: "Perform" }).tap();
    await drawn(page);
    const pad = (await page.locator(".tk-throws button").nth(1).boundingBox())!;
    await touch.down({ x: pad.x + 20, y: pad.y + 20 });
    const held = (await state(page)).live;
    await touch.up();
    const after = (await state(page)).live;
    check(held === 1 && after === 0, label("a throw holds while pressed"), [held, after]);
    await page.locator(".top .more").tap();
    check(await page.locator(".top button", { hasText: "Rec" }).isVisible() && !(await spills(page)).length, label("More shows the other controls"), await spills(page));
    await shot("perform");

    // A wide window goes back to the desktop layout.
    if (name === "portrait") {
      await page.setViewportSize({ width: 1400, height: 900 });
      await page.waitForFunction(() => !document.body.classList.contains("phone"));
      const order = await page.evaluate(() => [...document.querySelector(".body")!.children].map((e) => e.className.split(" ")[0]));
      check(order.join() === "rail,left,centre,resizer,right" && (await page.locator(".left").isVisible()) && !(await page.locator(".touch-keys").isVisible()), "a wide window has the desktop layout", order);
    }
    check(!errors.length, label("no page errors"), errors);
    await ctx.close();
  }
} catch (e) {
  console.error("FAIL", String(e)); failed = true;
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
