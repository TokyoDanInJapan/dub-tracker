mod common;
use common::Blob;
use dubtracker_engine::{contract as c, song::Song};
fn fixture(version: u16) -> Blob {
    let bytes = std::fs::read(format!("tests/fixtures/m11/v{version}.dubt")).unwrap();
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
    b.u16(4, 10);
    b
}
#[test]
fn every_frozen_legacy_version_matches_neutral_v10_and_block_partitions() {
    for version in 1..=9 {
        let old = fixture(version);
        let new = modern(&old);
        let mut a = old.engine();
        let mut b = new.engine();
        a.play(0, 0);
        b.play(0, 0);
        for _ in 0..3072 {
            a.process(128);
            let expected = (a.out_l, a.out_r);
            let mut offset = 0;
            for n in [1, 37, 79, 11] {
                b.process(n);
                for i in 0..n {
                    assert_eq!(
                        expected.0[offset + i].to_bits(),
                        b.out_l[i].to_bits(),
                        "v{version}"
                    );
                    assert_eq!(
                        expected.1[offset + i].to_bits(),
                        b.out_r[i].to_bits(),
                        "v{version}"
                    );
                }
                offset += n;
            }
        }
    }
}
#[test]
fn frozen_m10_native_pcm() {
    let b = fixture(9);
    let mut e = b.engine();
    e.play(0, 0);
    let expected = include_bytes!("fixtures/m11/v9.f32le");
    let mut offset = 0;
    for _ in 0..3072 {
        e.process(128);
        for i in 0..128 {
            for x in [e.out_l[i], e.out_r[i]] {
                assert_eq!(
                    x.to_le_bytes(),
                    expected[offset..offset + 4],
                    "PCM byte {offset}"
                );
                offset += 4;
            }
        }
    }
}
#[test]
fn type_and_phase_version_gates() {
    for version in 1..=10 {
        let mut b = if version == 10 {
            modern(&fixture(8))
        } else {
            fixture(version)
        };
        let off = if version < 7 { 1344 } else { 2368 };
        b.u32(off, 8);
        let inst = dubtracker_engine::song::Instrument::new(8);
        for i in 0..63 {
            b.f32(off + 4 + i * 4, inst.p[i]);
        }
        assert_eq!(
            Song::default().decode(&b.bytes),
            if version < 10 {
                Err(c::err::BAD_ENUM)
            } else {
                Ok(())
            }
        );
    }
    for version in [9, 10] {
        for song in [false, true] {
            let mut b = Blob::v8(1, &[0]);
            if song {
                b.song_lanes(&[(277, 0, &[(0, 65534)])]);
            } else {
                b.lane(0, 0, 277, 0, &[(0, 65534)]);
            }
            b.u16(4, version);
            assert_eq!(
                Song::default().decode(&b.bytes),
                if version < 10 {
                    Err(c::err::BAD_LANE)
                } else {
                    Ok(())
                }
            );
        }
    }
}
#[test]
fn membrane_calibration() {
    let mut b = modern(&Blob::v8(1, &[0]));
    b.u32(28, 1);
    b.global(c::global::MASTER_GAIN, 1.);
    b.global(c::global::OUTPUT_TRIM, 1.);
    for id in [
        c::global::DUCK_DEPTH,
        c::global::LIMITER_ENABLED,
        c::global::GLUE_ENABLED,
        c::global::DRIVE_OVERSAMPLING,
    ] {
        b.global(id, 0.);
    }
    for id in [
        c::channel::DELAY_SEND,
        c::channel::REVERB_SEND,
        c::channel::DUCK_AMOUNT,
        c::channel::DRIVE,
        c::channel::HP_HZ,
        c::channel::EQ_DB,
        c::channel::LFO_DEPTH,
    ] {
        b.channel(0, id, 0.);
    }
    b.global(c::global::MASTER_DRIVE, 0.);
    b.global(c::global::DELAY_RETURN, 0.);
    b.global(c::global::REVERB_RETURN, 0.);
    b.channel(0, 0, 1.);
    b.channel(0, 1, 0.);
    b.channel(0, 2, 18000.);
    b.channel(0, 3, 0.);
    b.u32(2368, 8);
    let inst = dubtracker_engine::song::Instrument::new(8);
    for i in 0..63 {
        b.inst_param(1, i, inst.p[i]);
    }
    let mut e = b.engine();
    e.preview_on(0, 48, 1, 0, 64);
    let mut peak = 0f32;
    for _ in 0..1500 {
        e.process(128);
        for i in 0..128 {
            peak = peak.max(e.out_l[i].abs()).max(e.out_r[i].abs());
        }
    }
    let db = 20. * peak.log10();
    println!("membrane calibration: {peak:.9}, {db:.4} dBFS");
    assert!((db + 10.).abs() <= 1.);
}

#[test]
fn enabled_m11_partition_invariance_with_wraps_n_ratchets_live_edits_and_both_domains() {
    let mut b = modern(&fixture(9));
    b.inst_param(1, 13, 7.);
    b.inst_param(4, 15, 3.);
    b.inst_param(5, 31, -2.);
    for member in 0..6 {
        b.inst_param(
            5,
            if member == 0 { 34 } else { 25 + member },
            -6. * member as f32,
        );
    }
    b.u32(2368 + 7 * 256, 8);
    let inst = dubtracker_engine::song::Instrument::new(8);
    for i in 0..63 {
        b.inst_param(8, i, inst.p[i]);
    }
    for (i, value) in [(22, 12.), (23, -5.), (24, 0.), (26, 3.), (27, 0.)] {
        b.inst_param(8, i, value);
    }
    for ch in 0..16 {
        b.channel(ch, 21, (ch % 5) as f32 * 0.25);
    }
    for row in 0..4096 {
        for ch in 0..16 {
            if ch % 3 == 2 {
                b.bytes[b.cells + (row * 16 + ch) * 12 + 1] = 8;
            }
        }
    }
    let render = |parts: &[usize]| {
        let mut e = b.engine();
        e.play(0, 63);
        let mut pcm = Vec::new();
        let mut frame = 0usize;
        let mut block = 0;
        while frame < 65536 {
            if frame.is_multiple_of(4096) {
                for ch in 0..16 {
                    e.set_live(
                        277 + ch * 32,
                        ((frame / 4096 + ch as usize) % 5) as f32 * 0.25,
                    );
                }
                if frame == 8192 {
                    for i in 0..64 {
                        e.preview_on(i % 16, 48, 8, 3, 48);
                    }
                }
                if frame == 12288 {
                    for ch in 0..16 {
                        e.preview_off(ch);
                    }
                }
                if frame == 16384 {
                    assert_eq!(b.load(&mut e, 0, 2), 0);
                }
            }
            let n = parts[block % parts.len()].min(4096 - frame % 4096);
            block += 1;
            e.process(n);
            for i in 0..n {
                pcm.push((e.out_l[i].to_bits(), e.out_r[i].to_bits()));
            }
            frame += n;
        }
        pcm
    };
    assert_eq!(render(&[128]), render(&[1, 37, 79, 11]));
}
