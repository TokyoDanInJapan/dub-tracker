// Open a song file or a set in the app: from a file that the user chose, or a demo. The loading indicator shows each stage.
import type { App } from "../app/app.ts";
import { readWithProgress, type LoadingJob } from "../app/loading.ts";
import { demoByKey, demoFile, type Demo } from "../model/demos.ts";
import type { Song } from "../model/song.ts";
import { addBytes } from "../samples/library.ts";
import { openSongFile } from "../samples/set.ts";
import { t } from "./i18n.ts";
import { refreshLibrary } from "./samplesPanel.ts";

/** Lets the browser draw. The timer is for a tab in the background, which gets no frames. */
const painted = () => new Promise<void>((resolve) => { requestAnimationFrame(() => setTimeout(resolve)); setTimeout(resolve, 100); });

/** Replaces the song (through `show`), which undo brings back. The job's bar goes from `from` to the end. */
async function openSongBytes(app: App, bytes: Uint8Array<ArrayBuffer>, job: LoadingJob, from: number, show?: (song: Song) => void): Promise<string> {
  const middle = (from + 1) / 2;
  job.update(t("Unpacking…"), from);
  await painted();
  const { song, samples } = await openSongFile(bytes, (n, total) => job.update(t("Unpacking {n} of {total} samples", { n, total }), from + (middle - from) * (n / total)));
  // The samples go into the library first, so the song finds them.
  for (const [i, x] of samples.entries()) {
    job.update(t("Importing {n} of {total}: {name}", { n: i + 1, total: samples.length, name: x.name }), middle + (1 - middle) * (i / samples.length));
    await addBytes(x.name, x.bytes);
  }
  if (samples.length) await refreshLibrary(app);
  if (show) show(song);
  else {
    app.snapshot();
    app.replaceSong(song);
  }
  return song.name;
}

export async function openFile(app: App, file: File): Promise<void> {
  const job = app.loading.begin(t("Loading {name}", { name: file.name }), t("Reading the file…"));
  try {
    const name = await openSongBytes(app, new Uint8Array(await file.arrayBuffer()), job, 0);
    app.say(t("Loaded {name}.", { name }));
  } catch (e) {
    app.say(t("Could not load: {error}", { error: String(e) }));
  } finally {
    job.end();
  }
}

const mb = (bytes: number) => (bytes / 1e6).toFixed(1);

export async function openDemo(app: App, demo: Demo, show?: (song: Song) => void): Promise<void> {
  const DOWNLOADED = 0.6; // the share of the bar for the download
  const job = app.loading.begin(t("Loading {name}", { name: demo.name }), t("Downloading…"));
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}${demoFile(demo.key)}`);
    if (!r.ok) throw new Error(`${demoFile(demo.key)}: ${r.status}`);
    const bytes = await readWithProgress(r, (got, total) => job.update(
      total ? t("Downloading {got} of {total} MB", { got: mb(got), total: mb(total) }) : t("Downloading, {got} MB so far", { got: mb(got) }),
      total && DOWNLOADED * (got / total)));
    const name = await openSongBytes(app, bytes, job, DOWNLOADED, show);
    app.say(t("Loaded the demo {name}.", { name }));
  } catch (e) {
    app.say(t("Could not load: {error}", { error: String(e) }));
  } finally {
    job.end();
  }
}

/**
 * Open the demo that the page's address names, as in ?demo=slack-water. The song kept in this browser stays there until the demo is
 * edited. The address then loses its demo, so that a reload opens the edited song.
 */
export async function openLinkedDemo(app: App): Promise<void> {
  const key = new URLSearchParams(location.search).get("demo")?.trim().toLowerCase();
  if (!key) return;
  const demo = demoByKey(key);
  if (!demo) return app.say(t("There is no demo called {name}.", { name: key }));
  await openDemo(app, demo, (song) => app.visitSong(song, () => {
    const url = new URL(location.href);
    url.searchParams.delete("demo");
    history.replaceState(history.state, "", url);
  }));
}
