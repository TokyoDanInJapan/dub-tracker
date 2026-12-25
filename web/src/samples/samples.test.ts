import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeWav } from "./wav.ts";
import { loopBeats, parseSampleName } from "./names.ts";

/** Build a WAV file in memory. */
function wav(opts: { format: 1 | 3; bits: number; channels: number; rate: number; samples: number[]; extensible?: boolean; extraChunk?: boolean }) {
  const bytesPer = opts.bits / 8;
  const dataLen = opts.samples.length * bytesPer;
  const fmtLen = opts.extensible ? 40 : 16;
  const extra = opts.extraChunk ? 8 + 3 + 1 : 0; // odd-length chunk plus its pad byte
  const buf = new ArrayBuffer(12 + 8 + fmtLen + extra + 8 + dataLen);
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < 4; i++) u8[o + i] = s.charCodeAt(i); };
  str(0, "RIFF"); v.setUint32(4, buf.byteLength - 8, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, fmtLen, true);
  v.setUint16(20, opts.extensible ? 0xfffe : opts.format, true);
  v.setUint16(22, opts.channels, true); v.setUint32(24, opts.rate, true);
  v.setUint32(28, opts.rate * opts.channels * bytesPer, true); v.setUint16(32, opts.channels * bytesPer, true); v.setUint16(34, opts.bits, true);
  if (opts.extensible) v.setUint16(20 + 24, opts.format, true);
  let o = 20 + fmtLen;
  if (opts.extraChunk) { str(o, "LIST"); v.setUint32(o + 4, 3, true); o += 12; }
  str(o, "data"); v.setUint32(o + 4, dataLen, true); o += 8;
  for (const s of opts.samples) {
    if (opts.format === 3) v.setFloat32(o, s, true);
    else if (opts.bits === 16) v.setInt16(o, Math.round(s * 32767), true);
    else if (opts.bits === 24) { const x = Math.round(s * 8388607); u8[o] = x & 255; u8[o + 1] = (x >> 8) & 255; u8[o + 2] = (x >> 16) & 255; }
    o += bytesPer;
  }
  return buf;
}

test("WAV reader handles 16 and 24-bit PCM, float, extensible headers and odd chunks", () => {
  const samples = [0, 0.5, -0.5, 0.25, -1, 0.75];
  for (const [format, bits] of [[1, 16], [1, 24], [3, 32]] as const) {
    const d = decodeWav(wav({ format, bits, channels: 2, rate: 44100, samples, extensible: bits === 24, extraChunk: true }));
    assert.equal(d.channels, 2);
    assert.equal(d.rate, 44100);
    assert.equal(d.frames, 3);
    d.data.forEach((x, i) => assert.ok(Math.abs(x - samples[i]) < 1e-3, `${bits}-bit sample ${i}: ${x}`));
  }
  const mono = decodeWav(wav({ format: 1, bits: 16, channels: 1, rate: 22050, samples: [0.1, 0.2] }));
  assert.equal(mono.channels, 1);
  assert.equal(mono.frames, 2);
  assert.throws(() => decodeWav(new Uint8Array(20)), /not a WAV/);
});

test("sample names give a key and a tempo", () => {
  assert.deepEqual(parseSampleName("DT_StabLoop_01_Em_110bpm.wav"), { bpm: 110, rootNote: 52, key: "Em", minor: true });
  assert.deepEqual(parseSampleName("AADT_Sub Bass/DT_SubBass_01_F_110bpm.wav"), { bpm: 110, rootNote: 53, key: "F", minor: false });
  assert.equal(parseSampleName("DT_Pad_09_D#_110bpm.wav").rootNote, 51);
  assert.equal(parseSampleName("DT_Pad_09_Bb_110bpm.wav").rootNote, 58);
  assert.deepEqual(parseSampleName("DT_Bassdrum_01.wav"), {});
  assert.deepEqual(parseSampleName("DT_DrumLoop_01_110bpm.wav"), { bpm: 110 });
  // 17.4545 s at 110 BPM is exactly 8 bars.
  assert.equal(loopBeats(Math.round(17.4545 * 44100), 44100, 110), 32);
});

test("a float64 WAV value beyond float32 range becomes 0, not infinity", () => {
  const buf = new ArrayBuffer(44 + 16);
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  const str = (o: number, t: string) => { for (let i = 0; i < 4; i++) u8[o + i] = t.charCodeAt(i); };
  str(0, "RIFF"); v.setUint32(4, buf.byteLength - 8, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 3, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 64000, true); v.setUint16(32, 8, true); v.setUint16(34, 64, true);
  str(36, "data"); v.setUint32(40, 16, true); v.setFloat64(44, 1e300, true); v.setFloat64(52, 0.5, true);
  const d = decodeWav(buf);
  assert.deepEqual(Array.from(d.data), [0, 0.5]);
});
