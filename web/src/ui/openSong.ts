// Open a song file or a set in the app: from a file that the user chose, or a demo.
import type { App } from "../app/app.ts";
import { demoFile, type Demo } from "../model/demos.ts";
import { addBytes } from "../samples/library.ts";
import { openSongFile } from "../samples/set.ts";
import { t } from "./i18n.ts";
import { refreshLibrary } from "./samplesPanel.ts";

/** Replaces the song, which undo brings back. `progress` gets a line of text for the user. */
export async function openSongBytes(app: App, bytes: Uint8Array<ArrayBuffer>, progress: (text: string) => void): Promise<string> {
  const { song, samples } = await openSongFile(bytes);
  // The samples go into the library first, so the song finds them.
  for (const [i, x] of samples.entries()) {
    progress(t("Importing {n} of {total}: {name}", { n: i + 1, total: samples.length, name: x.name }));
    await addBytes(x.name, x.bytes);
  }
  if (samples.length) await refreshLibrary(app);
  app.snapshot();
  app.replaceSong(song);
  return song.name;
}

export async function openDemo(app: App, demo: Demo, progress: (text: string) => void): Promise<void> {
  progress(t("Fetching {name}…", { name: demo.name }));
  const r = await fetch(`${import.meta.env.BASE_URL}${demoFile(demo.key)}`);
  if (!r.ok) throw new Error(`${demoFile(demo.key)}: ${r.status}`);
  const name = await openSongBytes(app, new Uint8Array(await r.arrayBuffer()), progress);
  app.say(t("Loaded the demo {name}.", { name }));
}
