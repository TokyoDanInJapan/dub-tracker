// Test helper: re-pack a current (version 18, 16-channel, 16-instrument) blob into the genuine v1 to v6 layout
// (8 channels, any v8 song-lane suffix is dropped), so the engine's legacy decoding can be checked end to end.
// Old layouts hold exactly legacyMaxAutomationLanes lane records per pattern, whatever the current limit.
// The source must have 16 channels, and no inserts, song chords or lfoShape lanes, which old versions
// cannot hold. Its duckSource "none" is 64, and becomes the legacy 8. Old versions
// have exactly 16 instruments and hold 0 in header byte 15, so a source with
// another instrument count is refused rather than cut.
import { BLOB, G, INST_TYPE, INSTRUMENT_TYPES, LIMITS } from "../web/src/contract.gen.ts";
import { DUCK_NONE, duckSelector } from "../web/src/model/duck.ts";
import { blobLayout } from "../web/src/model/encode.ts";

export function encodeLegacy(v15: ArrayBuffer, version: number): ArrayBuffer {
  const src = new Uint8Array(v15);
  const sv = new DataView(v15);
  const lg = BLOB.legacyLayout;
  if (version < 1 || version > lg.maxVersion) throw new Error(`not a legacy version: ${version}`);
  const width = LIMITS.fixedLayoutChannels;
  if (src[12] !== width) throw new Error(`the source blob has ${src[12]} channels, not ${width}`);
  const slots = LIMITS.fixedLayoutInstrumentSlots;
  if (sv.getUint16(4, true) < BLOB.variableInstrumentsSince || src[15] !== slots) throw new Error(`the source blob is not a version ${BLOB.variableInstrumentsSince} blob of ${slots} instruments`);
  const patterns = sv.getUint16(16, true), orders = sv.getUint16(18, true);
  const rowBytes = (n: number) => n * BLOB.cellSize;
  const align4 = (x: number) => (x + 3) & ~3;
  const at = blobLayout(width, orders, slots, patterns);
  if (src.subarray(at.lengths, at.lengths + patterns).some((n) => n !== LIMITS.rows)) throw new Error("old versions have no short patterns");
  const srcCells = at.cells;
  const dstCells = align4(lg.ordersOffset + orders * 2);
  const perPattern = LIMITS.legacyMaxAutomationLanes;
  const laneBytes = patterns * perPattern * BLOB.laneRecordSize;
  const total = dstCells + patterns * 64 * rowBytes(lg.channels) + (version >= 2 ? laneBytes : 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  out.set(src.subarray(0, BLOB.channelParamsOffset)); // header and globals
  v.setUint16(4, version, true);
  v.setUint32(8, total, true);
  out[12] = lg.channels;
  out[15] = 0; // reserved before version 18
  // duckSource: 64 (none) was 8.
  const duck = BLOB.globalParamsOffset + G.duckSource * 4;
  if (v.getFloat32(duck, true) === DUCK_NONE) v.setFloat32(duck, lg.channels, true);
  else if (v.getFloat32(duck, true) >= lg.channels) throw new Error(`duck source channel ${v.getFloat32(duck, true) + 1} does not exist in version ${version}`);
  const chBytes = BLOB.channelParamsCount * 4;
  out.set(src.subarray(BLOB.channelParamsOffset, BLOB.channelParamsOffset + lg.channels * chBytes), BLOB.channelParamsOffset);
  out.set(src.subarray(at.instruments, at.instruments + slots * BLOB.instrumentRecordSize), lg.instrumentsOffset);
  out.set(src.subarray(at.orders, at.orders + orders * 2), lg.ordersOffset);
  for (let p = 0; p < patterns; p++) {
    for (let row = 0; row < 64; row++) {
      const s0 = srcCells + (p * 64 + row) * rowBytes(width);
      const d0 = dstCells + (p * 64 + row) * rowBytes(lg.channels);
      out.set(src.subarray(s0, s0 + rowBytes(lg.channels)), d0);
    }
  }
  if (version >= 2) {
    const srcLanes = srcCells + patterns * 64 * rowBytes(width);
    const dstLanes = dstCells + patterns * 64 * rowBytes(lg.channels);
    // v13 is sparse: a u16 count per pattern, padded to 4 bytes, then the active records.
    // Copy them into 8 dense slots per pattern, and mark the rest unused.
    let from = srcLanes + align4(patterns * 2);
    for (let p = 0; p < patterns; p++) {
      const count = sv.getUint16(srcLanes + p * 2, true);
      if (count > perPattern) throw new Error(`pattern ${p} has ${count} lanes, more than version ${version} holds (${perPattern})`);
      for (let i = 0; i < perPattern; i++) {
        const at = dstLanes + (p * perPattern + i) * BLOB.laneRecordSize;
        if (i < count) {
          out.set(src.subarray(from, from + BLOB.laneRecordSize), at);
          from += BLOB.laneRecordSize;
        } else {
          v.setUint16(at, BLOB.laneUnused, true);
          for (let row = 0; row < 64; row++) v.setUint16(at + 4 + row * 2, BLOB.pointEmpty, true);
        }
      }
    }
    // duckSource lane points: decode against 0..64 as the engine does, map 64 (none) to 8, re-encode against 0..8.
    for (let rec = 0; rec < patterns * perPattern; rec++) {
      const at = dstLanes + rec * BLOB.laneRecordSize;
      if (v.getUint16(at, true) !== G.duckSource) continue;
      for (let row = 0; row < 64; row++) {
        const o = at + 4 + row * 2, q = v.getUint16(o, true);
        if (q === BLOB.pointEmpty) continue;
        let ch = duckSelector(q);
        if (ch === DUCK_NONE) ch = lg.channels;
        else if (ch >= lg.channels) throw new Error(`duck source channel ${ch + 1} does not exist in version ${version}`);
        v.setUint16(o, Math.round((ch / lg.channels) * BLOB.pointMax), true);
      }
    }
  }
  return out.buffer;
}

/** Zero the stab params of version 19 in a blob, checking that they hold their defaults. */
export function clearStabV19(view: DataView, instrumentsOffset: number, count: number): void {
  const stab = INSTRUMENT_TYPES.find((t) => t.id === INST_TYPE.stab)!;
  for (let slot = 0; slot < count; slot++) {
    const at = instrumentsOffset + slot * BLOB.instrumentRecordSize;
    if (view.getUint32(at, true) !== INST_TYPE.stab) continue;
    for (const p of stab.params.filter((x) => (x.since ?? 1) >= 19)) {
      const off = at + 4 + p.index * 4;
      if (view.getFloat32(off, true) !== Math.fround(p.default)) throw new Error(`${p.key} is not at its default`);
      view.setFloat32(off, 0, true);
    }
  }
}
