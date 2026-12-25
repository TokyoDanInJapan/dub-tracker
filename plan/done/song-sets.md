# Song sets

## 40. One file for a song and its samples (built 26 December 2026)

A song file stores only a reference to each sample (§18.2), so a song with samples could not be moved without its sample folder. A set is one file that holds both.

### 40.1 Format

A set is a ZIP file named `*.dubtracker.zip`:

- `set.json`: `{ "format": "dubtracker-set", "version": 1, "song": "song.dubtracker.json", "samples": [{ "hash", "name", "file" }] }`
- `song.dubtracker.json`: the song, as Save JSON writes it. The song format and its version do not change.
- `samples/*.wav`: each different sample once, also if several slots play it.

Rules:

- **Hashes:** each WAV's hash is the one in the song's references. The reader checks it, and refuses a set that has a sample missing or changed. It also refuses a set version that it does not know.
- **Saving:** the browser library holds decoded audio and not the source files. A sample is written at the smallest depth that holds it without loss (16-bit, 24-bit or 32-bit float). A plain
  16 or 24-bit WAV comes back byte for byte. Any other source, such as MP3 or a WAV with extra chunks, gets a new hash, and the song in the set refers to that one.
- **Missing samples:** a sample that is not in the library stays a reference, and the app names it when it saves.
- **ZIP:** the writer stores without compression. The reader also takes deflated entries, so a set that was unpacked and zipped again still opens. It reads at most 1 GiB, and checks sizes and CRCs.

### 40.2 Where

- `web/src/samples/zip.ts` and `set.ts`, with tests in `set.test.ts`.
- **App:** Song tab, **Save with samples** and **Load song**, which takes a set or a JSON file.
- **Command line:** `tools/pack-song.ts` packs a song file, and `tools/render.ts` renders a set without a samples folder.
