mod common;
use common::Blob;
use dubtracker_engine::{contract as c, engine::Engine, song::Song};

fn frozen_v8() -> Blob {
    Blob {
        bytes: include_bytes!("fixtures/m10/v8-lfo-lanes.dubt").to_vec(),
        cells: 6472,
        patterns: 3,
    }
}
#[test]
fn version_eight_lfo_lanes_frozen_pcm() {
    let b = frozen_v8();
    let expected = include_bytes!("fixtures/m10/v8-lfo-lanes.f32le");
    let mut e = b.engine();
    e.play(0, 0);
    let mut offset = 0;
    for _ in 0..1125 {
        assert_eq!(e.process(128), 0);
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

fn modern(mut b: Blob) -> Blob {
    let mut song = Song::default();
    song.decode(&b.bytes).unwrap();
    b.u16(4, 9);
    for ch in 0..16 {
        for p in c::channel::SPECS {
            b.channel(ch, p.index, song.channels[ch][p.index]);
        }
    }
    for slot in 1..=16 {
        for p in c::instrument_specs(song.instruments[slot - 1].kind).unwrap_or(&[]) {
            b.inst_param(slot, p.index, song.instruments[slot - 1].p[p.index]);
        }
    }
    for p in 0..b.patterns {
        for i in 0..8 {
            for r in 0..64 {
                b.u16(b.lane_offset(p, i) + 4 + r * 2, song.lanes[p][i].points[r]);
            }
        }
    }
    let suffix = b.lane_offset(b.patterns, 0);
    let mut off = suffix + 4;
    for i in 0..song.song_lanes.iter().filter(|l| l.target != 65535).count() {
        off += 8;
        for p in song.song_points(i) {
            b.u16(off + 2, p.value);
            off += 4;
        }
    }
    b
}
#[test]
fn neutral_v9_and_legacy_v8_are_bit_identical_with_both_lane_scopes_and_partitions() {
    let old = frozen_v8();
    let new = modern(frozen_v8());
    let mut a = old.engine();
    let mut b = new.engine();
    a.play(0, 0);
    b.play(0, 0);
    for _ in 0..1200 {
        a.process(128);
        let expected = (a.out_l, a.out_r);
        let mut offset = 0;
        for n in [1, 37, 79, 11] {
            b.process(n);
            for i in 0..n {
                assert_eq!(expected.0[offset + i].to_bits(), b.out_l[i].to_bits());
                assert_eq!(expected.1[offset + i].to_bits(), b.out_r[i].to_bits());
            }
            offset += n;
        }
    }
}
#[test]
fn lfo_target_migration_rounding_empty_points_and_since_checks() {
    for version in 2..=9 {
        let mut b = if version == 2 {
            Blob::v2(1, &[0])
        } else if version < 7 {
            Blob::v6(1, &[0])
        } else if version == 9 {
            modern(Blob::v8(1, &[0]))
        } else {
            Blob::v8(1, &[0])
        };
        if version == 7 {
            b.bytes.truncate(b.lane_offset(1, 0));
            b.u32(8, b.bytes.len() as u32);
        }
        b.u16(4, version);
        for (row, q) in [0, 10922, 10923, 32766, 32767, 54611, 54612, 65534]
            .into_iter()
            .enumerate()
        {
            b.lane(0, 0, 267, 0, &[(row, q)]);
            let mut s = Song::default();
            s.decode(&b.bytes).unwrap();
            let expected = if version <= 8 {
                ((3. * q as f64 / 65534. + 0.5).floor() * 65534. / 5.).round() as u16
            } else {
                q
            };
            assert_eq!(s.lanes[0][0].points[row], expected);
            assert_eq!(s.lanes[0][0].points[(row + 1) % 64], 65535);
        }
    }
    for version in [8, 9] {
        for song_scope in [false, true] {
            let mut b = Blob::v8(1, &[0]);
            if song_scope {
                b.song_lanes(&[(276, 0, &[(0, 65534)])]);
            } else {
                b.lane(0, 0, 276, 0, &[(0, 65534)]);
            }
            b.u16(4, version);
            assert_eq!(
                Song::default().decode(&b.bytes),
                if version == 8 {
                    Err(c::err::BAD_LANE)
                } else {
                    Ok(())
                }
            );
        }
    }
}
#[test]
fn isolated_rim_body_calibration_at_unity() {
    let mut b = modern(Blob::v8(1, &[0]));
    b.u32(28, 1);
    b.global(c::global::MASTER_GAIN, 1.);
    b.global(c::global::MASTER_DRIVE, 0.);
    b.global(c::global::DELAY_RETURN, 0.);
    b.global(c::global::REVERB_RETURN, 0.);
    b.channel(0, 0, 1.);
    b.channel(0, 1, 0.);
    let mut old = b.engine();
    b.inst_param(3, 12, 1.);
    let mut body = b.engine();
    old.preview_on(0, 60, 3, 0, 64);
    body.preview_on(0, 60, 3, 0, 64);
    let mut peak = 0f32;
    for _ in 0..375 {
        old.process(128);
        body.process(128);
        for i in 0..128 {
            peak = peak.max((body.out_l[i] - old.out_l[i]).abs());
        }
    }
    let db = 20. * peak.log10();
    println!("isolated rim body: {db:.3} dBFS");
    assert!((db + 10.).abs() <= 1.);
}
#[test]
fn modulation_render_partition_invariance_with_swing_wraps_and_notes() {
    let mut b = modern(frozen_v8());
    b.f32(20, 240.);
    b.f32(24, 0.41);
    for ch in 0..16 {
        b.channel(ch, 20, (ch % 8 + 1) as f32);
        b.channel(ch, 11, if ch % 2 == 0 { 4. } else { 5. });
        b.channel(ch, 10, 0.8);
    }
    // Explicit target lanes would override the selected test targets.
    for p in 0..3 {
        for l in 0..8 {
            b.lane(p, l, 65535, 0, &[]);
        }
    }
    b.song_lanes(&[]);
    b.u16(4, 9);
    b.inst_param(4, 12, -5.);
    b.inst_param(4, 13, 0.09);
    b.inst_param(4, 14, 0.012);
    b.inst_param(5, 22, 7.);
    b.inst_param(5, 23, -12.);
    b.inst_param(3, 12, 0.6);
    let render = |parts: &[usize]| {
        let mut e = Engine::new(22050.);
        assert_eq!(b.load(&mut e, 1, 1), 0);
        e.play(0, 0);
        let mut pcm = Vec::new();
        let mut left = 300000;
        let mut block = 0;
        while left > 0 {
            let n = parts[block % parts.len()].min(left);
            e.process(n);
            for i in 0..n {
                pcm.push((e.out_l[i].to_bits(), e.out_r[i].to_bits()));
            }
            left -= n;
            block += 1;
        }
        pcm
    };
    assert_eq!(render(&[128]), render(&[1, 37, 79, 11]));
}
