#![allow(dead_code)]
use dubtracker_engine::{contract as c, engine::Engine};
pub fn id(ch: usize, i: usize) -> u16 {
    c::param_id::channel_param_id(ch as u32, i as u32).unwrap() as u16
}
pub type Lane = (u16, u8, Vec<(u16, u16)>);
pub struct Blob {
    pub bytes: Vec<u8>,
    pub cells: usize,
    pub n: usize,
    pub p: usize,
    pub instruments: usize,
}
impl Blob {
    pub fn new(n: usize, p: usize, orders: &[u16]) -> Self {
        let instruments = 320 + 384 * n;
        let d = instruments + 4096 + 128;
        let cells = (d + 2 * orders.len() + 3) & !3;
        let mut b = Self {
            bytes: vec![0; cells + p * 64 * n * 12],
            cells,
            n,
            p,
            instruments,
        };
        b.bytes[..4].copy_from_slice(b"DUBT");
        b.u16(4, 17);
        b.u16(6, 64);
        b.bytes[12] = n as u8;
        b.bytes[13] = 64;
        b.bytes[14] = 6;
        b.u16(16, p as u16);
        b.u16(18, orders.len() as u16);
        b.f32(20, 120.);
        b.u32(28, 123);
        for s in c::global::SPECS {
            b.global(s.index, s.default);
        }
        for ch in 0..n {
            for s in c::channel::SPECS {
                b.channel(ch, s.index, s.default);
            }
        }
        for slot in 0..8 {
            let inst = dubtracker_engine::song::Instrument::new(slot as u32 + 1);
            b.u32(instruments + slot * 256, inst.kind);
            for (i, v) in inst.p.iter().enumerate() {
                b.f32(instruments + slot * 256 + 4 + i * 4, *v);
            }
        }
        for (i, &o) in orders.iter().enumerate() {
            b.u16(d + 2 * i, o);
        }
        for row in 0..p * 64 {
            for ch in 0..n {
                let off = cells + (row * n + ch) * 12;
                b.bytes[off + 2] = 255;
                b.bytes[off + 4] = 255;
            }
        }
        b.lanes(&vec![vec![]; p], &[]);
        b
    }
    pub fn insert(&mut self, ch: usize, slot: usize, settings: &[(usize, f32)]) {
        let o = 320 + 128 * self.n + ch * 256 + slot * 64;
        self.u32(o, 1);
        for spec in c::insert_eq::SPECS {
            self.f32(o + 4 + spec.index * 4, spec.default);
        }
        for &(i, v) in settings {
            self.f32(o + 4 + i * 4, v);
        }
    }
    pub fn chord(&mut self, slot: usize, intervals: &[i8]) {
        let o = self.instruments + 4096 + slot * 8;
        self.bytes[o..o + 8].fill(0);
        self.bytes[o] = intervals.len() as u8;
        for (i, &v) in intervals.iter().enumerate() {
            self.bytes[o + 1 + i] = v as u8;
        }
    }
    pub fn u16(&mut self, o: usize, v: u16) {
        self.bytes[o..o + 2].copy_from_slice(&v.to_le_bytes());
    }
    pub fn u32(&mut self, o: usize, v: u32) {
        self.bytes[o..o + 4].copy_from_slice(&v.to_le_bytes());
    }
    pub fn f32(&mut self, o: usize, v: f32) {
        self.bytes[o..o + 4].copy_from_slice(&v.to_le_bytes());
    }
    pub fn global(&mut self, i: usize, v: f32) {
        self.f32(64 + 4 * i, v);
    }
    pub fn channel(&mut self, ch: usize, i: usize, v: f32) {
        self.f32(320 + ch * 128 + 4 * i, v);
    }
    pub fn cell(&mut self, p: usize, row: usize, ch: usize, v: [u8; 12]) {
        let o = self.cells + ((p * 64 + row) * self.n + ch) * 12;
        self.bytes[o..o + 12].copy_from_slice(&v);
    }
    pub fn lanes(&mut self, patterns: &[Vec<Lane>], songs: &[Lane]) {
        self.bytes.truncate(self.cells + self.p * 64 * self.n * 12);
        for p in patterns {
            self.bytes
                .extend_from_slice(&(p.len() as u16).to_le_bytes());
        }
        while !self.bytes.len().is_multiple_of(4) {
            self.bytes.push(0);
        }
        for p in patterns {
            for (target, interp, points) in p {
                self.bytes.extend_from_slice(&target.to_le_bytes());
                self.bytes.extend_from_slice(&[*interp, 0]);
                let mut values = [65535u16; 64];
                for &(pos, v) in points {
                    values[pos as usize] = v;
                }
                for v in values {
                    self.bytes.extend_from_slice(&v.to_le_bytes());
                }
            }
        }
        self.bytes
            .extend_from_slice(&(songs.len() as u16).to_le_bytes());
        self.bytes.extend_from_slice(&[0, 0]);
        for (target, interp, points) in songs {
            self.bytes.extend_from_slice(&target.to_le_bytes());
            self.bytes.extend_from_slice(&[*interp, 0]);
            self.bytes
                .extend_from_slice(&(points.len() as u16).to_le_bytes());
            self.bytes.extend_from_slice(&[0, 0]);
            for (pos, v) in points {
                self.bytes.extend_from_slice(&pos.to_le_bytes());
                self.bytes.extend_from_slice(&v.to_le_bytes());
            }
        }
        self.u32(8, self.bytes.len() as u32);
    }
    pub fn load(&self, e: &mut Engine, mode: u32, rev: u32) -> i32 {
        e.upload[..self.bytes.len()].copy_from_slice(&self.bytes);
        e.load(self.bytes.len(), mode, rev)
    }
    pub fn engine(&self) -> Engine {
        let mut e = Engine::new(48000.);
        assert_eq!(self.load(&mut e, 1, 1), 0);
        e
    }
}
