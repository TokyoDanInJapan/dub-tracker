#![allow(dead_code)]
use crate::common::Blob;
use dubtracker_engine::{contract as c, song::Song};
/// Independent test writer: callers supply only active records. Historical
/// writers in common remain fixed at eight dense records per pattern.
pub type PatternLane = (u16, u8, Vec<(usize, u16)>);
pub type SongLane = (u16, u8, Vec<(u16, u16)>);
pub fn encode(mut base: Blob, patterns: &[Vec<PatternLane>], songs: &[SongLane]) -> Blob {
    let start = base.cells + base.patterns * 64 * 16 * 12;
    base.bytes.truncate(start);
    for lanes in patterns {
        base.bytes
            .extend_from_slice(&(lanes.len() as u16).to_le_bytes());
    }
    while !base.bytes.len().is_multiple_of(4) {
        base.bytes.push(0);
    }
    for lanes in patterns {
        for (target, interp, points) in lanes {
            base.bytes.extend_from_slice(&target.to_le_bytes());
            base.bytes.extend_from_slice(&[*interp, 0]);
            let mut values = [65535u16; 64];
            for &(row, value) in points {
                values[row] = value;
            }
            for v in values {
                base.bytes.extend_from_slice(&v.to_le_bytes());
            }
        }
    }
    base.bytes
        .extend_from_slice(&(songs.len() as u16).to_le_bytes());
    base.bytes.extend_from_slice(&[0, 0]);
    for (target, interp, points) in songs {
        base.bytes.extend_from_slice(&target.to_le_bytes());
        base.bytes.extend_from_slice(&[*interp, 0]);
        base.bytes
            .extend_from_slice(&(points.len() as u16).to_le_bytes());
        base.bytes.extend_from_slice(&[0, 0]);
        for (pos, value) in points {
            base.bytes.extend_from_slice(&pos.to_le_bytes());
            base.bytes.extend_from_slice(&value.to_le_bytes());
        }
    }
    base.u16(4, 13);
    base.u32(8, base.bytes.len() as u32);
    base
}
pub fn sparse(mut b: Blob) -> Blob {
    let start = b.cells + b.patterns * 64 * 16 * 12;
    let old = b.bytes.clone();
    b.bytes.truncate(start);
    for p in 0..b.patterns {
        let n = (0..8)
            .filter(|i| old[start + (p * 8 + i) * 132..start + (p * 8 + i) * 132 + 2] != [255, 255])
            .count();
        b.bytes.extend_from_slice(&(n as u16).to_le_bytes());
    }
    while !b.bytes.len().is_multiple_of(4) {
        b.bytes.push(0);
    }
    for p in 0..b.patterns {
        for i in 0..8 {
            let o = start + (p * 8 + i) * 132;
            if old[o..o + 2] != [255, 255] {
                b.bytes.extend_from_slice(&old[o..o + 132]);
            }
        }
    }
    b.bytes
        .extend_from_slice(&old[start + b.patterns * 8 * 132..]);
    b.u16(4, 13);
    b.u32(8, b.bytes.len() as u32);
    b
}
pub fn neutral(old: &Blob) -> Blob {
    let mut s = Song::default();
    s.decode(&old.bytes).unwrap();
    let mut b = Blob::v8(old.patterns, &s.orders[..s.order_len]);
    b.bytes[20..32].copy_from_slice(&old.bytes[20..32]);
    for p in c::global::SPECS {
        b.global(p.index, s.global[p.index]);
    }
    for ch in 0..16 {
        for p in c::channel::SPECS {
            b.channel(ch, p.index, s.channels[ch][p.index]);
        }
    }
    for slot in 1..=16 {
        let inst = s.instruments[slot - 1];
        b.bytes[2368 + (slot - 1) * 256..2368 + slot * 256].fill(0);
        b.u32(2368 + (slot - 1) * 256, inst.kind);
        for p in c::instrument_specs(inst.kind).unwrap_or(&[]) {
            b.inst_param(slot, p.index, inst.p[p.index]);
        }
    }
    for pat in 0..old.patterns {
        for row in 0..64 {
            for ch in 0..16 {
                let off = b.cells + ((pat * 64 + row) * 16 + ch) * 12;
                b.bytes[off..off + 12].copy_from_slice(&s.cell(pat, row, ch).0);
            }
        }
        for lane in 0..8 {
            let l = s.lanes[pat][lane];
            let off = b.lane_offset(pat, lane);
            b.u16(off, l.target);
            b.bytes[off + 2] = l.interp;
            for row in 0..64 {
                b.u16(
                    off + 4 + row * 2,
                    crate::common::wire_point(l.target, l.points[row]),
                );
            }
        }
    }
    let points: Vec<Vec<_>> = s
        .song_lanes
        .iter()
        .enumerate()
        .filter(|(_, l)| l.target != 65535)
        .map(|(i, _)| {
            s.song_points(i)
                .iter()
                .map(|p| {
                    (
                        p.position,
                        crate::common::wire_point(s.song_lanes[i].target, p.value),
                    )
                })
                .collect()
        })
        .collect();
    let lanes: Vec<_> = points
        .iter()
        .enumerate()
        .map(|(i, p)| (s.song_lanes[i].target, s.song_lanes[i].interp, p.as_slice()))
        .collect();
    b.song_lanes(&lanes);
    b.u16(4, 12);
    sparse(b)
}
