#![allow(dead_code)]
use dubtracker_engine::{contract as c, engine::Engine};
pub type SongLaneInput<'a> = (u16, u8, &'a [(u16, u16)]);
pub struct Blob {
    pub bytes: Vec<u8>,
    pub cells: usize,
    pub patterns: usize,
}
impl Blob {
    fn instruments_offset(&self) -> usize {
        if self.bytes[12] == 8 {
            1344
        } else {
            c::blob::INSTRUMENTS_OFFSET
        }
    }
    pub fn v8(patterns: usize, orders: &[u16]) -> Self {
        let mut b = Self::v7(patterns, orders);
        b.song_lanes(&[]);
        b
    }
    pub fn song_lanes(&mut self, lanes: &[SongLaneInput<'_>]) {
        assert_eq!(self.bytes[12], 16);
        self.bytes.truncate(self.lane_offset(self.patterns, 0));
        self.bytes
            .extend_from_slice(&(lanes.len() as u16).to_le_bytes());
        self.bytes.extend_from_slice(&0u16.to_le_bytes());
        for &(target, interp, points) in lanes {
            self.bytes.extend_from_slice(&target.to_le_bytes());
            self.bytes.extend_from_slice(&[interp, 0]);
            self.bytes
                .extend_from_slice(&(points.len() as u16).to_le_bytes());
            self.bytes.extend_from_slice(&0u16.to_le_bytes());
            for &(position, value) in points {
                self.bytes.extend_from_slice(&position.to_le_bytes());
                self.bytes.extend_from_slice(&value.to_le_bytes());
            }
        }
        self.u16(4, 8);
        self.u32(8, self.bytes.len() as u32);
    }
    pub fn maximum_v8() -> Self {
        let mut b = Self::v8(64, &[63; 128]);
        let points: Vec<_> = (0..4096)
            .map(|i| (i * 2, if i % 2 == 0 { 0 } else { 65534 }))
            .collect();
        let lanes: Vec<_> = (0..8)
            .map(|ch| (258 + ch * 32, 1, points.as_slice()))
            .collect();
        b.song_lanes(&lanes);
        b
    }
    pub fn v7(patterns: usize, orders: &[u16]) -> Self {
        let mut b = Self::v6(patterns, orders);
        b.promote_v7();
        b
    }
    pub fn promote_v7(&mut self) {
        assert_eq!(self.bytes[12], 8);
        let no = u16::from_le_bytes([self.bytes[18], self.bytes[19]]) as usize;
        let cells = (c::blob::ORDERS_OFFSET + no * 2 + 3) & !3;
        let lanes = cells + self.patterns * 64 * 16 * 12;
        let mut bytes = vec![0; lanes + self.patterns * 8 * 132];
        bytes[..1344].copy_from_slice(&self.bytes[..1344]);
        bytes[2368..6464].copy_from_slice(&self.bytes[1344..5440]);
        bytes[6464..6464 + no * 2].copy_from_slice(&self.bytes[5440..5440 + no * 2]);
        for row in 0..self.patterns * 64 {
            bytes[cells + row * 192..cells + row * 192 + 96]
                .copy_from_slice(&self.bytes[self.cells + row * 96..self.cells + row * 96 + 96]);
            for ch in 8..16 {
                bytes[cells + row * 192 + ch * 12 + 2] = 255;
                bytes[cells + row * 192 + ch * 12 + 4] = 255;
            }
        }
        bytes[lanes..].fill(255);
        for p in 0..self.patterns {
            for lane in 0..8 {
                let dest = lanes + (p * 8 + lane) * 132;
                if self.bytes[4] >= 2 {
                    let old = self.lane_offset(p, lane);
                    bytes[dest..dest + 132].copy_from_slice(&self.bytes[old..old + 132]);
                } else {
                    bytes[dest + 2] = 0;
                    bytes[dest + 3] = 0;
                }
                if u16::from_le_bytes([bytes[dest], bytes[dest + 1]]) == 15 {
                    for r in 0..64 {
                        let o = dest + 4 + r * 2;
                        let point = u16::from_le_bytes([bytes[o], bytes[o + 1]]);
                        if point != 65535 {
                            let old = (point as f32 / 65534. * 8. + 0.5).floor();
                            let v = if old == 8. { 16. } else { old };
                            bytes[o..o + 2].copy_from_slice(
                                &((v / 16. * 65534.).round() as u16).to_le_bytes(),
                            );
                        }
                    }
                }
            }
        }
        self.bytes = bytes;
        self.cells = cells;
        self.u16(4, 7);
        self.bytes[12] = 16;
        self.u32(8, self.bytes.len() as u32);
        for ch in 8..16 {
            for s in c::channel::SPECS {
                self.channel(ch, s.index, s.default);
            }
        }
        if f32::from_le_bytes(self.bytes[124..128].try_into().unwrap()) == 8. {
            self.global(15, 16.);
        }
    }

    pub fn v2(patterns: usize, orders: &[u16]) -> Self {
        let mut b = Self::new(patterns, orders);
        let len = b.bytes.len() + patterns * 8 * 132;
        b.bytes.resize(len, 255);
        b.u16(4, 2);
        b.u32(8, len as u32);
        for p in 0..patterns {
            for lane in 0..8 {
                let offset = b.lane_offset(p, lane);
                b.bytes[offset + 2] = 0;
                b.bytes[offset + 3] = 0;
            }
        }
        b
    }
    pub fn v3(patterns: usize, orders: &[u16]) -> Self {
        let mut b = Self::v2(patterns, orders);
        b.promote_v3();
        b
    }
    pub fn v4(patterns: usize, orders: &[u16]) -> Self {
        let mut b = Self::v3(patterns, orders);
        b.u16(4, 4);
        b
    }
    pub fn v5(patterns: usize, orders: &[u16]) -> Self {
        let mut b = Self::v4(patterns, orders);
        b.u16(4, 5);
        b
    }
    pub fn v6(patterns: usize, orders: &[u16]) -> Self {
        let mut b = Self::v5(patterns, orders);
        b.u16(4, 6);
        b
    }
    pub fn promote_v3(&mut self) {
        assert_eq!(self.bytes[4], 2);
        self.u16(4, 3);
        for s in c::global::SPECS.iter().filter(|s| s.since > 2) {
            self.global(s.index, if s.since > 10 { s.legacy } else { s.default });
        }
        for ch in 0..8 {
            for s in c::channel::SPECS.iter().filter(|s| s.since > 2) {
                self.channel(ch, s.index, s.default);
            }
        }
    }
    pub fn lane_offset(&self, pattern: usize, lane: usize) -> usize {
        self.cells + self.patterns * 64 * self.bytes[12] as usize * 12 + (pattern * 8 + lane) * 132
    }
    pub fn lane(
        &mut self,
        pattern: usize,
        lane: usize,
        target: u16,
        interp: u8,
        points: &[(usize, u16)],
    ) {
        let offset = self.lane_offset(pattern, lane);
        self.bytes[offset..offset + 132].fill(255);
        self.u16(offset, target);
        self.bytes[offset + 2] = interp;
        self.bytes[offset + 3] = 0;
        for &(row, value) in points {
            self.u16(offset + 4 + row * 2, value);
        }
    }
    pub fn new(patterns: usize, orders: &[u16]) -> Self {
        let cells = (5440 + orders.len() * 2 + 3) & !3;
        let len = cells + patterns * 64 * 8 * 12;
        let mut b = Self {
            bytes: vec![0; len],
            cells,
            patterns,
        };
        b.bytes[..4].copy_from_slice(b"DUBT");
        b.u16(4, 1);
        b.u16(6, 64);
        b.u32(8, len as u32);
        b.bytes[12] = 8;
        b.bytes[13] = 64;
        b.bytes[14] = 6;
        b.u16(16, patterns as u16);
        b.u16(18, orders.len() as u16);
        b.f32(20, 120.);
        b.f32(24, 0.);
        b.u32(28, 12345);
        for s in c::global::SPECS {
            b.global(s.index, if s.since <= 1 { s.default } else { 0. });
        }
        for ch in 0..8 {
            for s in c::channel::SPECS {
                b.channel(ch, s.index, if s.since <= 1 { s.default } else { 0. });
            }
            b.channel(ch, 8, (ch.min(5) + 1) as f32);
        }
        for slot in 1..=6 {
            b.instrument(slot, slot as u32);
        }
        for (i, p) in orders.iter().enumerate() {
            b.u16(5440 + i * 2, *p);
        }
        for i in 0..patterns * 64 * 8 {
            b.bytes[cells + i * 12 + 2] = 255;
            b.bytes[cells + i * 12 + 4] = 255;
        }
        b
    }
    pub fn u16(&mut self, o: usize, x: u16) {
        self.bytes[o..o + 2].copy_from_slice(&x.to_le_bytes());
    }
    pub fn u32(&mut self, o: usize, x: u32) {
        self.bytes[o..o + 4].copy_from_slice(&x.to_le_bytes());
    }
    pub fn f32(&mut self, o: usize, x: f32) {
        self.u32(o, x.to_bits());
    }
    pub fn global(&mut self, i: usize, x: f32) {
        self.f32(
            64 + i * 4,
            if i == 15 && x == 64. {
                if self.bytes[4] <= 6 {
                    8.
                } else {
                    16.
                }
            } else {
                x
            },
        );
    }
    pub fn channel(&mut self, ch: usize, i: usize, x: f32) {
        self.f32(320 + ch * 128 + i * 4, x);
    }
    pub fn instrument(&mut self, slot: usize, kind: u32) {
        let o = self.instruments_offset() + (slot - 1) * 256;
        self.bytes[o..o + 256].fill(0);
        self.u32(o, kind);
        if let Some(specs) = c::instrument_specs(kind) {
            for s in specs {
                self.f32(o + 4 + s.index * 4, s.default);
            }
        }
    }
    pub fn inst_param(&mut self, slot: usize, i: usize, x: f32) {
        self.f32(self.instruments_offset() + (slot - 1) * 256 + 4 + i * 4, x);
    }
    pub fn cell(&mut self, p: usize, r: usize, ch: usize, x: [u8; 12]) {
        let o = self.cells + ((p * 64 + r) * self.bytes[12] as usize + ch) * 12;
        self.bytes[o..o + 12].copy_from_slice(&x);
    }
    pub fn note(&mut self, p: usize, r: usize, ch: usize, n: u8, ins: u8) {
        self.cell(p, r, ch, [n, ins, 48, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
    }
    pub fn load(&self, e: &mut Engine, mode: u32, revision: u32) -> i32 {
        e.upload[..self.bytes.len()].copy_from_slice(&self.bytes);
        e.load(self.bytes.len(), mode, revision)
    }
    pub fn engine(&self) -> Engine {
        let mut e = Engine::new(48000.);
        assert_eq!(self.load(&mut e, 1, 1), 0);
        e
    }
}
pub fn advance(e: &mut Engine, mut n: usize) {
    while n > 0 {
        let k = n.min(128);
        assert_eq!(e.process(k), 0);
        n -= k;
    }
}
pub fn dense() -> Blob {
    let mut b = Blob::new(3, &[0, 1, 2]);
    b.f32(20, 138.);
    b.f32(24, 0.18);
    for ch in 0..8 {
        b.channel(ch, 4, 0.35);
        b.channel(ch, 5, 0.3);
        b.channel(ch, 6, if ch == 0 { 0. } else { 0.8 });
        b.channel(ch, 10, 0.2);
        b.channel(ch, 9, 0.12 + ch as f32 * 0.03);
        b.channel(ch, 12, (ch % 3) as f32);
    }
    for p in 0..3 {
        for row in 0..64 {
            for ch in 0..8 {
                let ins = [1, 2, 3, 4, 5, 6, 5, 5][ch];
                let note = [36, 60, 60, 32, 48, 60, 55, 60][ch];
                if (ch == 0 && row % 4 == 0)
                    || (ch == 1 && row % 2 == 0)
                    || (ch == 2 && row % 8 == 6)
                    || (ch == 3 && row % 4 == 2)
                    || (ch >= 4 && row % 4 == 0)
                {
                    b.cell(
                        p,
                        row,
                        ch,
                        [
                            note,
                            ins,
                            48,
                            if ins == 5 { 0x42 } else { 0 },
                            if ch == 2 { 70 } else { 255 },
                            0,
                            if ch >= 4 { (-6i8) as u8 } else { 0 },
                            0,
                            if ch == 4 { b'T' } else { 0 },
                            100,
                            if ch == 1 { b'X' } else { 0 },
                            0x12,
                        ],
                    );
                }
            }
        }
    }
    b
}

pub fn dense_lanes() -> Blob {
    let old = dense();
    let mut b = Blob::v2(3, &[0, 1, 2]);
    b.bytes[12..old.bytes.len()].copy_from_slice(&old.bytes[12..]);
    for p in 0..3 {
        for ch in 0..8 {
            b.lane(
                p,
                ch,
                (258 + ch * 32) as u16,
                1,
                &[(0, 0), (31, 65534), (63, 0)],
            );
        }
    }
    b
}

// Keep every M8 stage active in the M7 sampler/allocator stress fixtures.
pub fn enable_mix(b: &mut Blob) {
    b.promote_v3();
    for (i, v) in [
        (24, 0.4),
        (25, 0.8),
        (26, 1700.),
        (27, 6.),
        (28, 3200.),
        (29, -4.),
        (30, 2300.),
        (31, 0.4),
        (32, 1.7),
        (33, 0.6),
        (34, 1.5),
    ] {
        b.global(i, v);
    }
    for ch in 0..8 {
        for (i, v) in [
            (14, 0.3),
            (15, 0.7),
            (16, 0.5),
            (17, 90.),
            (18, 2700.),
            (19, 5.),
        ] {
            b.channel(ch, i, v);
        }
    }
}

// Re-encode canonical decoded duck selectors into historical test formats.
pub fn wire_point(target: u16, point: u16) -> u16 {
    if target != 15 || point == 65535 {
        return point;
    }
    let selected = (point as f32 / 65534. * 64. + 0.5).floor();
    let value = if selected == 64. { 16. } else { selected };
    (value / 16. * 65534.).round() as u16
}
