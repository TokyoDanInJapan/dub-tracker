# Demo: Salmon

§39. Modelled by measurement on the user's own recording, "salmon". No audio from it is in the song.

## 39. Salmon (25 December 2026)

The user asked for their track in the tracker, reproduced as closely as possible, and then as a demo.
Salmon (`web/src/model/demoSalmon.ts`) is 171.004 BPM in D minor, 188 bars on 24 channels with 22
instruments. The module's header lists what the reference measures: the drums, the bass's 8-bar
cycle, the gliding pad, the stabs, the breakdown and the held bed.

### 39.1 Passes

- **First version:** the notes and arrangement. The user's note: "the tones in the track sound very
  cheasy and while thematically the tracks are similar a lot of improvement is required".
- **Second version:** the same notes with the sounds rebuilt against the recording's stems. This is
  the demo.

| Section, against the recording's mix (`sectionscore.py`) | First: error / correlation | Second: error / correlation |
| --- | --- | --- |
| Groove, bars 17-32 | 4.7 dB / 0.70 | 5.1 dB / 0.73 |
| Held bed, bars 114-144 | 5.0 dB / 0.61 | 5.2 dB / 0.64 |

### 39.2 Checks

- `checksong.ts`: at most 15 voices, no overflow, plays to the end. The final peak is −1.2 dBFS.
- `lowend.py`: no bar's low end drops out after the downbeat.
- The demo tests, the instrument-slot test, the Japanese description, and "Salmon renders with sound in
  every section, under the limiter's ceiling" in `tools/integration.test.ts` pass. It loads from the demo
  picker and plays in the browser with no errors.

### 39.3 Gaps

In `plan/pending/open-items.md` (§25.4.7).
