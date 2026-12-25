mod common;
use common::Blob;
use dubtracker_engine::{contract as c, song::Song};
use sha2::{Digest, Sha256};
fn fixture(version: u16) -> Blob {
    let bytes = std::fs::read(format!("tests/fixtures/m12/v{version}.dubt")).unwrap();
    let patterns = u16::from_le_bytes(bytes[16..18].try_into().unwrap()) as usize;
    let orders = u16::from_le_bytes(bytes[18..20].try_into().unwrap()) as usize;
    let cells = ((if bytes[12] == 8 { 5440 } else { 6464 }) + orders * 2 + 3) & !3;
    Blob {
        bytes,
        patterns,
        cells,
    }
}
fn modern(old: &Blob) -> Blob {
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
    b.u16(4, 11);
    b
}
#[test]
fn frozen_native_all_versions_neutral_v11_and_partitions() {
    for version in 1..=10 {
        let old = fixture(version);
        let new = modern(&old);
        let mut a = old.engine();
        let mut b = new.engine();
        a.play(0, 0);
        b.play(0, 0);
        let frozen =
            std::fs::read_to_string(format!("tests/fixtures/m12/v{version}.sha256")).unwrap();
        let mut hash = Sha256::new();
        let mut offset = 0;
        for _ in 0..3072 {
            a.process(128);
            let mut at = 0;
            for n in [1, 37, 79, 11] {
                b.process(n);
                for i in 0..n {
                    for (x, y) in [(a.out_l[at + i], b.out_l[i]), (a.out_r[at + i], b.out_r[i])] {
                        hash.update(x.to_le_bytes());
                        assert_eq!(x.to_bits(), y.to_bits(), "v{version} neutral {offset}");
                        offset += 4;
                    }
                }
                at += n;
            }
        }
        let digest: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(digest, frozen.trim(), "v{version} native PCM");
    }
}
