mod m16_common;
mod m18_common;
use dubtracker_engine::{
    contract as c,
    params::Params,
    scheduler,
    song::{Song, TARGET_KEYS},
};
use m18_common::Blob;
fn iid(ch: u32, slot: u32, i: u32) -> u16 {
    c::param_id::insert_param_id(ch, slot, i).unwrap() as u16
}
#[test]
fn layout_validation_bank_reuse_and_transaction() {
    assert_eq!(TARGET_KEYS, 6208);
    let mut b = Blob::new(64, 64, &[0; 128]);
    for ch in 0..64 {
        for slot in 0..4 {
            b.insert(ch, slot, &[]);
        }
    }
    let lanes = (0..64)
        .map(|i| (iid(i, 0, 3), 1, vec![(0, 123); 0]))
        .collect::<Vec<_>>();
    let points = (0..512).map(|i| (i as u16, 123)).collect::<Vec<_>>();
    let songs = (0..64)
        .map(|i| (iid(i, 0, 3), 1, points.clone()))
        .collect::<Vec<_>>();
    b.lanes(&vec![lanes; 64], &songs);
    assert_eq!(b.bytes.len(), 3847492);
    let mut e = b.engine();
    assert_eq!(e.songs[e.active].inserts[63][3].kind, 1);
    b.bytes[29119] = 1; // Last chord reserved byte.
    assert_eq!(b.load(&mut e, 0, 2), c::err::BAD_HEADER);
    assert_eq!(e.status[c::status::APPLIED_REVISION], 1);
    b.bytes[29119] = 0;
    assert_eq!(b.load(&mut e, 0, 3), 0);
    let small = Blob::new(1, 1, &[0]);
    assert_eq!(small.load(&mut e, 1, 4), 0);
    assert!(e.songs[e.active]
        .inserts
        .iter()
        .flatten()
        .all(|i| i.kind == 0));
    assert_eq!(b.load(&mut e, 1, 5), 0);
    for len in [63, 8512, 24895, 28991, 29119, b.bytes.len() - 1] {
        assert!(Song::default().decode(&b.bytes[..len]).is_err());
    }
}
#[test]
fn canonical_records_and_dynamic_lanes_both_scopes() {
    let mut b = Blob::new(1, 1, &[0]);
    for target in [8192, 8199, 8200, 8207, 8208, 8256] {
        for song_scope in [false, true] {
            let lane = (target, 0, vec![]);
            b.lanes(
                &[if song_scope {
                    vec![]
                } else {
                    vec![lane.clone()]
                }],
                &if song_scope { vec![lane] } else { vec![] },
            );
            assert_eq!(Song::default().decode(&b.bytes), Err(c::err::BAD_LANE));
        }
    }
    b.insert(0, 0, &[]);
    for i in 0..8 {
        for scope in [false, true] {
            let lane = (iid(0, 0, i), 0, vec![(0, 65534)]);
            b.lanes(
                &[if scope { vec![] } else { vec![lane.clone()] }],
                &if scope { vec![lane] } else { vec![] },
            );
            assert!(Song::default().decode(&b.bytes).is_ok());
        }
    }
    b.lanes(&[vec![]], &[]);
    let o = 448;
    for (off, bits, error) in [
        (o, 5, c::err::BAD_ENUM),
        (o + 4, 0.5f32.to_bits(), c::err::BAD_ENUM),
        (o + 16, f32::NAN.to_bits(), c::err::NON_FINITE_PARAM),
        (o + 16, 1f32.to_bits(), c::err::LIMIT_EXCEEDED),
        (o + 36, (-0f32).to_bits(), c::err::BAD_HEADER),
    ] {
        let mut bytes = b.bytes.clone();
        bytes[off..off + 4].copy_from_slice(&bits.to_le_bytes());
        assert_eq!(Song::default().decode(&bytes), Err(error));
    }
}
#[test]
fn old_lfo_lane_exhaustive_mapping_and_legacy_reserved_width() {
    let mut b = m16_common::Blob::new(1, 1, &[0]);
    b.u16(4, 16);
    b.channel(0, 26, f32::NAN);
    let target = m16_common::id(0, c::channel::LFO_SHAPE);
    let mut s = Song::default();
    // Batch all 65535 nonempty words through both actual decoder scopes.
    for start in (0..65535).step_by(64) {
        let pts = (start..(start + 64).min(65535))
            .enumerate()
            .map(|(i, q)| (i as u16, q as u16))
            .collect::<Vec<_>>();
        b.lanes(
            &[vec![(target, 0, pts.clone())]],
            &[(target, 0, pts.clone())],
        );
        s.decode(&b.bytes).unwrap();
        assert_eq!(s.channels[0][26], 20000.);
        for &(pos, q) in &pts {
            let old = (q as f32 / 65534. * 2. + 0.5).floor();
            for got in [
                s.lanes[0][0].points[pos as usize],
                s.song_points(0)[pos as usize].value,
            ] {
                assert_eq!((got as f32 / 65534. * 5. + 0.5).floor(), old);
            }
        }
    }
    b.channel(0, 12, 3.);
    assert_eq!(s.decode(&b.bytes), Err(c::err::BAD_ENUM));
    let mut p = Params::new(&Song::default(), 48000.);
    p.set_live(target as u32, 5.);
    assert_eq!(p.channel[0][12].target, 2.);
}
#[test]
fn chord_intervals_preview_and_edit_freeze() {
    let mut b = Blob::new(1, 1, &[0]);
    b.chord(0, &[0, 5, 8, 12, 17]);
    b.cell(0, 0, 0, [59, 5, 64, 0, 255, 0, 0, 2, 0, 0, 0, 0]);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(1);
    assert_eq!(e.voices.count(), 5);
    let hit = scheduler::Hit {
        note: 59,
        chord: 0,
        song_chord: Some(e.songs[e.active].chords[0]),
        ..Default::default()
    };
    let (notes, n) = scheduler::hit_members(&hit, true);
    assert_eq!(n, 5);
    assert_eq!(
        notes[..n].iter().map(|x| x.0).collect::<Vec<_>>(),
        [59, 64, 67, 71, 76]
    );
    let (notes, n) = scheduler::hit_members(&scheduler::Hit { chord: 128, ..hit }, true);
    assert_eq!(
        notes[..n].iter().map(|x| x.0).collect::<Vec<_>>(),
        [59, 64, 64, 67, 71]
    );
    e.panic();
    e.preview_on(0, 59, 5, 256, 64);
    assert_eq!(e.voices.count(), 5);
    e.panic();
    e.preview_on(0, 59, 5, 512, 64);
    assert_eq!(e.voices.count(), 0);
    b.chord(0, &[-24, 48]);
    b.load(&mut e, 0, 2);
    assert_eq!(scheduler::hit_members(&hit, true).1, 5);
    for slot in 0..16 {
        b.chord(slot, &[-24, -12, 0, 12, 24, 48]);
    }
    for root in [1, 127] {
        for voicing in (0..256).step_by(16) {
            let h = scheduler::Hit {
                note: root,
                chord: voicing as u8,
                song_chord: Some(dubtracker_engine::song::SongChord {
                    count: 6,
                    intervals: [-24, -12, 0, 12, 24, 48],
                }),
                ..Default::default()
            };
            assert_eq!(scheduler::hit_members(&h, true).1, 6);
        }
    }
}
#[test]
fn insert_live_lanes_precedence_and_live_type_edits() {
    let mut b = Blob::new(64, 1, &[0]);
    b.insert(63, 3, &[(4, -9.)]);
    let hz = iid(63, 3, 3);
    b.lanes(
        &[vec![(hz, 1, vec![(0, 0), (2, 65534)])]],
        &[(hz, 0, vec![(0, 32767)])],
    );
    let mut e = b.engine();
    e.play(0, 0);
    e.process(128);
    assert!(e.params.inserts[63][3][3].target < 100.);
    e.set_live(hz as u32, 777.);
    e.process(128);
    assert_eq!(e.params.inserts[63][3][3].target, 777.);
    e.set_live(hz as u32, f32::NAN);
    e.process(128);
    assert!(e.params.inserts[63][3][3].target < 777.);
    e.set_live(hz as u32 + 65536, 20000.);
    assert!(e.params.inserts[63][3][3].target < 777.);
    e.set_live(hz as u32, 777.);
    b.insert(63, 3, &[(4, 12.)]);
    assert_eq!(b.load(&mut e, 0, 2), 0);
    assert_eq!(e.params.inserts[63][3][3].live, 777.);
    b.lanes(&[vec![]], &[]);
    let o = 320 + 128 * 64 + 63 * 256 + 3 * 64;
    b.bytes[o..o + 64].fill(0);
    assert_eq!(b.load(&mut e, 0, 3), 0);
    assert!(e.params.inserts[63][3][3].live.is_nan());
    // Old queued row still holds its lane address, but cannot write global 0.
    let master = e.params.global[0].target;
    for _ in 0..110 {
        e.process(128);
    }
    assert_eq!(e.params.global[0].target, master);
    b.insert(63, 3, &[(4, -12.)]);
    assert_eq!(b.load(&mut e, 0, 4), 0);
    assert_eq!(e.params.inserts[63][3][3].target, 1000.);
    // Toggle automation rounds; forbidden interpolation remains a bad lane.
    b.lanes(&[vec![(iid(63, 3, 0), 0, vec![(0, 32768)])]], &[]);
    assert_eq!(b.load(&mut e, 0, 5), 0);
    e.play(0, 0);
    e.process(1);
    assert_eq!(e.params.inserts[63][3][0].target, 1.);
    b.lanes(&[vec![(iid(63, 3, 0), 1, vec![(0, 0)])]], &[]);
    assert_eq!(b.load(&mut e, 0, 6), c::err::BAD_LANE);
}
#[test]
fn neutral_v17_matches_v16_and_preview_gates() {
    let mut old = m16_common::Blob::new(16, 1, &[0]);
    old.u16(4, 16);
    let mut new = Blob::new(16, 1, &[0]);
    old.cell(0, 0, 0, [33, 4, 32, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
    new.cell(0, 0, 0, [33, 4, 32, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
    let mut a = old.engine();
    let mut b = new.engine();
    a.play(0, 0);
    b.play(0, 0);
    for _ in 0..512 {
        a.process(128);
        b.process(128);
        assert_eq!(a.out_l.map(f32::to_bits), b.out_l.map(f32::to_bits));
        assert_eq!(a.out_r.map(f32::to_bits), b.out_r.map(f32::to_bits));
    }
    a.panic();
    a.preview_on(0, 59, 5, 256, 64);
    assert_eq!(a.voices.count(), 0);
    old.bytes[old.cells + 7] = 2;
    assert_eq!(Song::default().decode(&old.bytes), Err(c::err::BAD_CELL));
}
#[test]
fn chord_record_errors_indices_unused_and_one_member_voicing() {
    let mut b = Blob::new(1, 1, &[0]);
    let off = b.instruments + 4096;
    for data in [
        [7, 0, 0, 0, 0, 0, 0, 0],
        [2, 0, 0, 0, 0, 0, 0, 0],
        [2, 1, 0, 0, 0, 0, 0, 0],
        [1, (-25i8) as u8, 0, 0, 0, 0, 0, 0],
        [1, 49, 0, 0, 0, 0, 0, 0],
        [1, 0, 1, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 1],
    ] {
        b.bytes[off..off + 8].copy_from_slice(&data);
        assert_eq!(Song::default().decode(&b.bytes), Err(c::err::BAD_HEADER));
    }
    b.chord(0, &[]);
    for slot in 0..16 {
        b.chord(slot, &[5]);
    }
    let mut e = b.engine();
    for slot in 0..16 {
        e.panic();
        e.preview_on(0, 59, 5, 256 + 128 + slot, 64);
        e.process(1);
        assert_eq!(e.voices.count(), 1);
    }
    let used = scheduler::Hit {
        note: 59,
        chord: 128,
        song_chord: Some(dubtracker_engine::song::SongChord {
            count: 1,
            intervals: [5, 0, 0, 0, 0, 0],
        }),
        ..Default::default()
    };
    assert_eq!(scheduler::hit_members(&used, true).0[0].0, 52);
    let unused = scheduler::Hit {
        song_chord: Some(Default::default()),
        ..used
    };
    assert_eq!(scheduler::hit_members(&unused, true).0[0].0, 59);
    for instrument in [1, 2, 3, 4, 6, 7] {
        e.panic();
        e.preview_on(0, 59, instrument, 256, 64);
        assert!(e.voices.count() <= 1);
    }
    b.bytes.push(0);
    let len = b.bytes.len();
    b.u32(8, len as u32);
    assert_eq!(Song::default().decode(&b.bytes), Err(c::err::BAD_LENGTH));
}
#[test]
fn removed_and_readded_slot_never_rearms_obsolete_lookahead_lanes() {
    let mut b = Blob::new(1, 1, &[0]);
    b.insert(0, 0, &[]);
    b.lanes(&[vec![(iid(0, 0, 3), 0, vec![(0, 0), (1, 65534)])]], &[]);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(1);
    b.lanes(&[vec![]], &[]);
    b.bytes[448..512].fill(0);
    assert_eq!(b.load(&mut e, 0, 2), 0);
    b.insert(0, 0, &[(3, 777.)]);
    assert_eq!(b.load(&mut e, 0, 3), 0);
    for _ in 0..100 {
        e.process(128);
        assert_eq!(e.params.inserts[0][0][3].target, 777.);
    }
}
#[test]
fn rejected_final_records_leave_active_audio_and_overrides_unchanged() {
    let mut b = Blob::new(64, 1, &[0]);
    b.insert(63, 3, &[(4, -9.), (5, 12.)]);
    b.channel(63, 26, 150.);
    b.cell(0, 0, 63, [33, 4, 32, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
    let mut a = b.engine();
    let mut reference = b.engine();
    for e in [&mut a, &mut reference] {
        e.play(0, 0);
        e.set_live(iid(63, 3, 3) as u32, 1500.);
        for _ in 0..10 {
            e.process(128);
        }
    }
    let mut bad = b.bytes.clone();
    let end = b.instruments + 4096 + 128;
    bad[end - 1] = 1;
    a.upload[..bad.len()].copy_from_slice(&bad);
    assert_eq!(a.load(bad.len(), 0, 99), c::err::BAD_HEADER);
    assert_eq!(a.status[c::status::APPLIED_REVISION], 1);
    assert_eq!(a.params.inserts[63][3][3].live, 1500.);
    for _ in 0..128 {
        a.process(128);
        reference.process(128);
        assert_eq!(a.out_l.map(f32::to_bits), reference.out_l.map(f32::to_bits));
        assert_eq!(a.out_r.map(f32::to_bits), reference.out_r.map(f32::to_bits));
    }
}
#[test]
fn newer_effect_types_decode_and_only_the_compressor_source_refuses_lanes() {
    for (kind, count) in [(2, 10), (3, 9), (4, 4)] {
        let mut b = Blob::new(1, 1, &[0]);
        b.insert(0, 0, &[]);
        let o = 448;
        let specs = c::insert_specs(kind).unwrap();
        assert_eq!(specs.len(), count);
        b.bytes[o..o + 4].copy_from_slice(&kind.to_le_bytes());
        for i in 0..15 {
            let v = specs.get(i).map_or(0., |s| s.default);
            b.bytes[o + 4 + i * 4..o + 8 + i * 4].copy_from_slice(&v.to_le_bytes());
        }
        assert!(Song::default().decode(&b.bytes).is_ok());
        for i in 0..15 {
            b.lanes(&[vec![(iid(0, 0, i), 0, vec![(0, 0)])]], &[]);
            let source = kind == 2 && i as usize == c::insert_compressor::SOURCE;
            assert_eq!(
                Song::default().decode(&b.bytes).is_ok(),
                (i as usize) < count && !source,
                "type {kind}, param {i}"
            );
        }
    }
}
