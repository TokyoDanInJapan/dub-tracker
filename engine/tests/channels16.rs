mod common;
use common::{advance, Blob};
use dubtracker_engine::{
    contract::{self as c, err, status as st},
    engine::Engine,
    song::{Cell, Song},
};

fn fixture(version: usize) -> Blob {
    let bytes = std::fs::read(format!(
        "{}/tests/fixtures/m9/v{version}.dubt",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap();
    Blob {
        cells: 5448,
        patterns: 3,
        bytes,
    }
}

#[test]
fn genuine_v1_to_v6_frozen_renders_and_v7_padding_are_bit_identical() {
    for version in 1..=6 {
        let old = fixture(version);
        let expected = std::fs::read(format!(
            "{}/tests/fixtures/m9/v{version}.f32le",
            env!("CARGO_MANIFEST_DIR")
        ))
        .unwrap();
        let mut padded = fixture(version);
        // Install decoded legacy defaults before promotion, including DSP bypasses.
        let legacy = old.engine();
        let song = &legacy.songs[legacy.active];
        for s in c::global::SPECS {
            padded.global(s.index, song.global[s.index]);
        }
        for ch in 0..8 {
            for s in c::channel::SPECS {
                padded.channel(ch, s.index, song.channels[ch][s.index]);
            }
        }
        for slot in 1..=16 {
            for i in 0..63 {
                padded.inst_param(slot, i, song.instruments[slot - 1].p[i]);
            }
        }
        padded.promote_v7();
        for b in [&old, &padded] {
            let mut e = b.engine();
            e.play(0, 0);
            for (block, pcm) in expected.as_chunks::<1024>().0.iter().enumerate() {
                e.process(128);
                for i in 0..128 {
                    for (side, value) in [e.out_l[i], e.out_r[i]].iter().enumerate() {
                        let offset = (i * 2 + side) * 4;
                        assert_eq!(
                            value.to_le_bytes(),
                            pcm[offset..offset + 4],
                            "v{version}, format {}, frame {}",
                            b.bytes[4],
                            block * 128 + i
                        );
                    }
                }
            }
        }
    }
}

#[test]
fn legacy_reuse_clears_all_upper_channels_and_absent_patterns() {
    let mut new = Blob::v7(2, &[0, 1]);
    for ch in 8..16 {
        new.channel(ch, 0, 0.25);
        new.note(1, 63, ch, 60, 5);
    }
    let mut song = Song::default();
    for version in 1..=6 {
        song.decode(&new.bytes).unwrap();
        let old = fixture(version);
        song.decode(&old.bytes).unwrap();
        for ch in 8..16 {
            for s in c::channel::SPECS {
                assert_eq!(song.channels[ch][s.index], s.default);
            }
            for p in 0..64 {
                for r in 0..64 {
                    assert_eq!(song.cell(p, r, ch).0, Cell::default().0);
                }
            }
        }
        song.decode(&new.bytes).unwrap();
        assert_eq!(song.cell(1, 63, 15).0[0], 60);
    }
    let old = Blob::new(1, &[0]);
    let mut e = Engine::new(48000.);
    for (i, b) in [&new, &new, &old, &old, &new].iter().enumerate() {
        assert_eq!(b.load(&mut e, 1, i as u32), 0);
        assert_eq!(
            e.songs[e.active].cell(1, 63, 15).0[0],
            if b.bytes[4] == 7 { 60 } else { 0 }
        );
    }
}

#[test]
fn version_channel_mismatch_and_lane_boundaries_are_transactional() {
    let good = Blob::v7(1, &[0]);
    let mut e = good.engine();
    for version in 1..=7 {
        let mut b = if version == 7 {
            Blob::v7(1, &[0])
        } else {
            fixture(version)
        };
        b.bytes[12] = if version == 7 { 8 } else { 16 };
        for mode in [0, 1] {
            assert_eq!(b.load(&mut e, mode, 99), err::BAD_HEADER);
            assert_eq!(e.status[st::APPLIED_REVISION], 1);
        }
    }
    for version in 2..=7 {
        for target in [512, 736, 767, 768, 1024] {
            let mut b = if version == 7 {
                Blob::v7(1, &[0])
            } else {
                fixture(version)
            };
            b.lane(0, 0, target, 0, &[(0, 0)]);
            let expected = if version == 7 && [512, 736].contains(&target) {
                0
            } else {
                err::BAD_LANE
            };
            assert_eq!(
                b.load(&mut e, 1, 1),
                expected,
                "version {version}, target {target}"
            );
        }
    }
}

#[test]
fn legacy_duck_source_values_and_all_lane_points_migrate() {
    for version in 1..=6 {
        let mut b = fixture(version);
        let mut song = Song::default();
        for value in 0..=8 {
            b.global(15, value as f32);
            song.decode(&b.bytes).unwrap();
            assert_eq!(song.global[15], if value == 8 { 64. } else { value as f32 });
        }
        for value in [-1., 0.5, 9., 16., f32::NAN] {
            b.global(15, value);
            assert_eq!(
                song.decode(&b.bytes),
                Err(if value.is_nan() {
                    err::NON_FINITE_PARAM
                } else {
                    err::BAD_ENUM
                })
            );
        }
    }
    let mut b = Blob::v6(1, &[0]);
    let mut song = Song::default();
    // Exhaust the u16 domain, including every rounding boundary and empty.
    for base in (0..65536u32).step_by(64) {
        let points: Vec<_> = (0..64).map(|r| (r, (base + r as u32) as u16)).collect();
        b.lane(0, 0, 15, 0, &points);
        song.decode(&b.bytes).unwrap();
        for (r, old) in points {
            let point = song.lanes[0][0].points[r];
            if old == 65535 {
                assert_eq!(point, old);
                continue;
            }
            let value = (old as f32 / 65534. * 8. + 0.5).floor();
            let expected = if value == 8. { 64. } else { value };
            assert_eq!(
                dubtracker_engine::params::lane_value(&c::global::SPECS[15], point as f32 / 65534.),
                expected
            );
        }
    }
    let mut b = Blob::v7(1, &[0]);
    b.global(15, 8.);
    b.lane(0, 0, 15, 0, &[(0, 32767)]);
    song.decode(&b.bytes).unwrap();
    assert_eq!(song.global[15], 8.);
    assert_eq!(song.lanes[0][0].points[0], 8192);
}

#[test]
fn maximum_v7_and_capacity_plus_one() {
    let b = Blob::v7(64, &[63; 128]);
    assert_eq!(b.bytes.len(), 860736);
    let mut e = b.engine();
    assert_eq!(e.upload.len(), c::UPLOAD_CAPACITY);
    assert_eq!(e.load(c::UPLOAD_CAPACITY + 1, 1, 99), err::BAD_LENGTH);
    assert_eq!(e.status[st::APPLIED_REVISION], 1);
}

fn upper_song() -> Blob {
    let mut b = Blob::v7(2, &[0, 1]);
    for ch in 0..16 {
        for row in [0, 2, 4, 6] {
            for p in 0..2 {
                b.note(p, row, ch, 36 + ch as u8, 1);
            }
        }
    }
    for ch in 8..16 {
        b.lane(
            0,
            ch - 8,
            (258 + ch * 32) as u16,
            1,
            &[(0, 12000), (3, 65534)],
        );
    }
    b
}

#[test]
fn upper_notes_lanes_live_ids_preview_bounds_status_and_ack() {
    let b = upper_song();
    let mut e = b.engine();
    e.play(0, 0);
    advance(&mut e, 128);
    assert_eq!(e.status.len(), 98);
    assert_eq!(e.status[0], 7);
    assert_eq!(e.status[st::TRIG_BITS_LO], 65535);
    assert!(e.status[12..28]
        .iter()
        .chain(&e.status[76..78])
        .all(|&v| f32::from_bits(v) > 0.));
    for ch in 8..16 {
        assert!(e.params.channel[ch][2].seq.is_finite());
        e.set_live((258 + ch * 32) as u32, 1234.);
        assert_eq!(e.params.channel[ch][2].target, 1234.);
        e.set_live((258 + ch * 32) as u32, f32::NAN);
        assert_eq!(e.params.channel[ch][2].target, e.params.channel[ch][2].seq);
    }
    for id in [767, 768, 1024, u32::MAX] {
        e.set_live(id, 1.);
    }
    let before = e.status;
    e.ack();
    assert_eq!(e.status[10], 0);
    assert!(e.status[12..78].iter().all(|&x| x == 0));
    assert_eq!(e.status[78..96], before[78..96]);
    e.panic();
    e.preview_on(16, 60, 1, 0, 64);
    assert_eq!(e.voices.count(), 0);
    e.preview_on(15, 60, 1, 0, 64);
    advance(&mut e, 128);
    assert_eq!(e.status[10], 1 << 15);
    e.preview_off(15);
}

#[test]
fn channel_order_fx_order_and_channel15_lane_cancellation() {
    let mut b = Blob::v7(1, &[0]);
    for ch in 0..16 {
        b.cell(
            0,
            0,
            ch,
            [
                0,
                0,
                255,
                0,
                255,
                0,
                0,
                0,
                b'F',
                ch as u8,
                b'F',
                ch as u8 + 1,
            ],
        );
    }
    b.lane(0, 0, 738, 1, &[(0, 65534), (2, 0)]);
    b.cell(0, 0, 15, [0, 0, 255, 0, 255, 0, 0, 0, b'F', 200, b'C', 0]);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(1);
    assert_eq!(
        e.params.global[2].target,
        dubtracker_engine::params::command_value(&c::global::SPECS[2], 200)
    );
    assert_eq!(e.params.channel[15][2].target, 30.);
    advance(&mut e, 6001);
    assert_eq!(e.params.channel[15][2].target, 30.);
}

fn render(sr: f32, blocks: &[usize]) -> Vec<u32> {
    let mut b = upper_song();
    b.global(54, 1.);
    b.global(46, 1.);
    let mut e = Engine::new(sr);
    assert_eq!(b.load(&mut e, 1, 1), 0);
    e.play(0, 0);
    let mut out = Vec::new();
    let mut block = 0;
    for event in 0..6 {
        for ch in 8..16 {
            e.set_live(
                (256 + ch * 32 + 13) as u32,
                if event % 2 == 0 { 0.8 } else { 0. },
            );
            e.preview_on(ch as u32, 60, 6, 0, 64);
        }
        let end = (event + 1) * 4001;
        while e.frame < end {
            let n = blocks[block % blocks.len()].min((end - e.frame) as usize);
            e.process(n);
            for i in 0..n {
                out.push(e.out_l[i].to_bits());
                out.push(e.out_r[i].to_bits());
            }
            block += 1;
        }
        if event == 2 {
            assert_eq!(b.load(&mut e, 0, 2), 0);
        }
        if event == 4 {
            e.panic();
            e.play(0, 0);
        }
    }
    out
}
#[test]
fn sixteen_channel_partitions_at_three_rates() {
    for sr in [22050., 48000., 192000.] {
        assert_eq!(render(sr, &[128]), render(sr, &[1, 17, 93, 128, 3]));
    }
}

#[test]
fn sixteen_channel_ratchets_gates_overlap_and_drop_newest_deterministically() {
    let mut b = Blob::v7(1, &[0]);
    for row in 0..4 {
        for ch in 0..16 {
            b.cell(
                0,
                row,
                ch,
                [48, 5, 64, 4, 255, 0, 0, 0, b'X', 0xff, b'G', 255],
            );
        }
    }
    let mut a = b.engine();
    let mut z = b.engine();
    a.play(0, 0);
    z.play(0, 0);
    assert_ne!(a.status[st::ERROR_FLAGS] & st::FLAG_EVENT_OVERFLOW, 0);
    for _ in 0..200 {
        a.process(128);
        for _ in 0..128 {
            z.process(1);
        }
        assert_eq!(a.out_l[127].to_bits(), z.out_l[0].to_bits());
        assert_eq!(a.status, z.status);
    }
    // Isolate the queue policy: even an earlier-timed newcomer is discarded.
    use dubtracker_engine::scheduler::{Event, Queue};
    let mut q = Queue::default();
    for i in 0..256 {
        assert!(q.push(Event {
            at: 1000 + i,
            ..Event::default()
        }));
    }
    assert!(!q.push(Event {
        at: 0,
        ..Event::default()
    }));
    assert!(q.pop_due(999).is_none());
    for i in 0..256 {
        assert_eq!(q.pop_due(2000).unwrap().at, 1000 + i);
    }
    assert!(q.pop_due(2000).is_none());
}

#[test]
fn v7_decode_reencode_roundtrip_preserves_upper_channels() {
    let mut b = upper_song();
    b.global(15, 15.);
    for ch in 8..16 {
        b.channel(ch, 0, 0.1 * ch as f32);
        b.channel(ch, 8, 6.);
        b.note(1, 63, ch, 60, 0);
    }
    let mut e = b.engine();
    for ch in 8..16 {
        e.set_live((256 + ch * 32) as u32, 0.25);
    }
    let song = &e.songs[e.active];
    let mut encoded = Blob::v7(song.patterns, &song.orders[..song.order_len]);
    for s in c::global::SPECS {
        encoded.global(s.index, song.global[s.index]);
    }
    for ch in 0..16 {
        for s in c::channel::SPECS {
            encoded.channel(ch, s.index, song.channels[ch][s.index]);
        }
    }
    for slot in 1..=16 {
        encoded.instrument(slot, song.instruments[slot - 1].kind);
        for i in 0..63 {
            encoded.inst_param(slot, i, song.instruments[slot - 1].p[i]);
        }
    }
    for p in 0..song.patterns {
        for row in 0..64 {
            for ch in 0..16 {
                encoded.cell(p, row, ch, song.cell(p, row, ch).0);
            }
        }
        for (i, lane) in song.lanes[p][..8].iter().enumerate() {
            let points: Vec<_> = lane.points.iter().copied().enumerate().collect();
            encoded.lane(p, i, lane.target, lane.interp, &points);
        }
    }
    assert_eq!(encoded.bytes, b.bytes);
    assert_eq!(encoded.load(&mut e, 1, 2), 0);
    e.play(1, 63);
    e.process(1);
    assert_eq!(e.status[st::TRIG_BITS_LO] & 0xff00, 0xff00);
    assert!(e
        .voices
        .voices
        .iter()
        .filter(|v| v.active && v.hit.ch >= 8)
        .all(|v| v.hit.instrument == 6));
}
