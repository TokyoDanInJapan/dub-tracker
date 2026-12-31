// A small WAV reader for PCM 8, 16, 24 and 32-bit integers and 32 and 64-bit floats.
// It runs in Node and in the browser. Unlike decodeAudioData, it keeps the file's own sample rate.

export interface DecodedSample {
  /** Interleaved frames, one or two channels. */
  data: Float32Array;
  channels: 1 | 2;
  rate: number;
  frames: number;
}

export function decodeWav(bytes: ArrayBuffer | Uint8Array): DecodedSample {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const tag = (o: number) => String.fromCharCode(u8[o], u8[o + 1], u8[o + 2], u8[o + 3]);
  if (u8.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("not a WAV file");

  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  let dataOff = -1, dataLen = 0;
  for (let o = 12; o + 8 <= u8.length; ) {
    const id = tag(o), len = v.getUint32(o + 4, true), body = o + 8;
    if (id === "fmt ") {
      let format = v.getUint16(body, true);
      // WAVE_FORMAT_EXTENSIBLE: the real format is the first two bytes of the sub-format GUID.
      if (format === 0xfffe && len >= 26) format = v.getUint16(body + 24, true);
      fmt = { format, channels: v.getUint16(body + 2, true), rate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true) };
    } else if (id === "data") {
      dataOff = body;
      dataLen = Math.min(len, u8.length - body); // tolerate a truncated last chunk
    }
    o = body + len + (len & 1); // chunks are padded to even length
  }
  if (!fmt) throw new Error("WAV file has no fmt chunk");
  if (dataOff < 0) throw new Error("WAV file has no data chunk");
  const { format, channels: srcCh, rate, bits } = fmt;
  if (srcCh < 1) throw new Error("WAV file has no channels");
  if (!(rate > 0)) throw new Error("WAV file has no sample rate");
  const isFloat = format === 3;
  if (!(format === 1 || isFloat)) throw new Error(`unsupported WAV format ${format}`);
  const bytesPer = bits / 8;
  if (isFloat ? bits !== 32 && bits !== 64 : ![8, 16, 24, 32].includes(bits)) throw new Error(`unsupported ${bits}-bit WAV`);

  const frames = Math.floor(dataLen / (bytesPer * srcCh));
  const channels: 1 | 2 = srcCh >= 2 ? 2 : 1; // keep the first two channels
  const data = new Float32Array(frames * channels);
  const read = (o: number): number => {
    if (isFloat) return bits === 32 ? v.getFloat32(o, true) : v.getFloat64(o, true);
    switch (bits) {
      case 8: return (u8[o] - 128) / 128;
      case 16: return v.getInt16(o, true) / 32768;
      case 24: return ((u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16)) << 8 >> 8) / 8388608;
      default: return v.getInt32(o, true) / 2147483648;
    }
  };
  for (let f = 0; f < frames; f++) {
    const base = dataOff + f * srcCh * bytesPer;
    for (let c = 0; c < channels; c++) {
      const x = Math.fround(read(base + c * bytesPer)); // a float64 can overflow float32
      data[f * channels + c] = Number.isFinite(x) ? x : 0;
    }
  }
  return { data, channels, rate, frames };
}

/**
 * Write decoded audio as a WAV that decodes to exactly the same numbers: 16 or 24-bit when every value fits, else 32-bit float.
 * A plain 16 or 24-bit WAV comes back byte for byte, so it keeps its hash.
 */
export function encodeSampleWav({ data, channels, rate }: { data: Float32Array; channels: 1 | 2; rate: number }): ArrayBuffer {
  const fits = (scale: number) => data.every((x) => Number.isInteger(x * scale) && x >= -1 && x < 1);
  const bits = fits(32768) ? 16 : fits(8388608) ? 24 : 32, bytesPer = bits / 8, size = data.length * bytesPer;
  const buf = new ArrayBuffer(44 + size + (size & 1)), v = new DataView(buf), text = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  text(0, "RIFF"); v.setUint32(4, buf.byteLength - 8, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true);
  v.setUint16(20, bits === 32 ? 3 : 1, true); v.setUint16(22, channels, true); v.setUint32(24, rate, true); v.setUint32(28, rate * channels * bytesPer, true); v.setUint16(32, channels * bytesPer, true); v.setUint16(34, bits, true);
  text(36, "data"); v.setUint32(40, size, true);
  for (let i = 0, o = 44; i < data.length; i++, o += bytesPer) {
    if (bits === 32) v.setFloat32(o, data[i], true);
    else if (bits === 16) v.setInt16(o, data[i] * 32768, true);
    else { const x = data[i] * 8388608; v.setUint8(o, x & 255); v.setUint8(o + 1, (x >> 8) & 255); v.setUint8(o + 2, (x >> 16) & 255); }
  }
  return buf;
}
