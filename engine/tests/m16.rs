mod m16_common;
use dubtracker_engine::{
    contract::{self as c, err, status as st},
    params::lane_value,
    song::{key_id, lane_spec, target_key, Song},
};
use m16_common::{id, Blob};
#[test]
fn public_codec_boundaries_dense_keys_and_reserved_ids() {
    for ch in 0..64 {
        for i in 0..32 {
            let public = id(ch, i);
            assert_eq!(
                c::param_id::decode_channel_param_id(public as u32),
                Some((ch as u32, i as u32, if ch < 16 { 1 } else { 15 }))
            );
            let key = target_key(public).unwrap();
            assert_eq!(key, 64 + ch * 32 + i);
            assert_eq!(key_id(key), public);
            assert_eq!(lane_spec(public).is_some(), i < 27);
        }
    }
    for (ch, i, expected) in [
        (15, 31, 767),
        (16, 0, 2048),
        (31, 31, 2559),
        (32, 0, 2560),
        (63, 31, 3583),
    ] {
        assert_eq!(id(ch, i), expected);
    }
    for public in (64..256).chain(768..2048).chain(3584..4104) {
        assert!(c::param_id::decode_channel_param_id(public).is_none());
        assert!(lane_spec(public as u16).is_none());
    }
    assert_eq!(c::param_id::channel_param_id(64, 0), None);
    assert_eq!(c::param_id::channel_param_id(0, 32), None);
}
#[test]
fn counts_layout_bank_reuse_and_transactional_replace() {
    let mut e = Blob::new(16, 1, &[0]).engine();
    for n in [1, 15, 16, 17, 31, 32, 33, 63, 64, 16, 1] {
        let mut b = Blob::new(n, 2, &[1, 0]);
        b.cell(1, 63, n - 1, [60, 4, 32, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
        let before = e.status[st::CHANNEL_COUNT];
        let revision = e.status[st::APPLIED_REVISION];
        assert_eq!(
            b.load(&mut e, 0, 99),
            if before == n as u32 {
                0
            } else {
                err::BAD_HEADER
            }
        );
        if before != n as u32 {
            assert_eq!(e.status[st::APPLIED_REVISION], revision);
            assert_eq!(e.status[st::CHANNEL_COUNT], before);
        }
        assert_eq!(b.load(&mut e, 1, 2), 0);
        assert_eq!(e.status[st::CHANNEL_COUNT], n as u32);
        let s = &e.songs[e.active];
        assert_eq!(s.channel_count, n);
        assert_eq!(s.cell(1, 63, n - 1).0[0], 60);
        assert_eq!(s.cell(2, 0, 0).0[0], 0);
        assert_eq!(s.cell(0, 0, n).0[0], 0);
        let tiny = Blob::new(n, 1, &[0]);
        assert_eq!(tiny.load(&mut e, 0, 3), 0);
        assert_eq!(e.songs[e.active].cell(1, 63, n - 1).0[0], 0);
        for count in [0, 65, 255] {
            let mut bad = Blob::new(n, 1, &[0]);
            bad.bytes[12] = count;
            assert_eq!(bad.load(&mut e, 1, 88), err::BAD_HEADER);
            assert_eq!(e.status[st::CHANNEL_COUNT], n as u32);
        }
    }
}
#[test]
fn high_channel_live_lanes_commands_chase_and_status_ack() {
    let mut b = Blob::new(64, 2, &[0, 1]);
    let channels = [15, 16, 31, 32, 63];
    let lanes: Vec<_> = channels
        .iter()
        .map(|&ch| (id(ch, 2), 1, vec![(0, 1000), (63, 60000)]))
        .collect();
    b.lanes(&[lanes.clone(), lanes], &[]);
    for &ch in &channels {
        b.cell(0, 0, ch, [33, 4, 32, 0, 255, 0, 0, 0, b'C', 100, 0, 0]);
    }
    let mut e = b.engine();
    assert_eq!(e.status.len(), 98);
    assert_eq!(st::TRIG_BITS_LO, 10);
    assert_eq!(st::CHANNEL_PEAK0, 12);
    assert_eq!(st::MASTER_PEAK_L, 76);
    assert_eq!(st::TRIG_BITS_HI, 96);
    assert_eq!(st::CHANNEL_COUNT, 97);
    e.play(0, 0);
    e.process(128);
    assert_eq!(e.status[10], (1 << 15) | (1 << 16) | (1 << 31));
    assert_eq!(e.status[96], 1 | (1 << 31));
    for &ch in &channels {
        e.set_live(id(ch, 2) as u32, 1234.);
        assert_eq!(e.params.channel[ch][2].target, 1234.);
        e.set_live(id(ch, 2) as u32, f32::NAN);
        assert_ne!(e.params.channel[ch][2].target, 1234.);
    }
    let old = e.status;
    e.ack();
    for (i, previous) in old.iter().enumerate() {
        assert_eq!(
            e.status[i],
            if [9, 10, 96].contains(&i) || (12..=77).contains(&i) {
                0
            } else {
                *previous
            },
            "word {i}"
        );
    }
    assert_eq!(e.play_chased(1, 32, 44), 0);
    while e.status[st::CHASE_STATE] == 1 {
        e.process(128);
    }
    for &ch in &channels {
        assert!(e.params.channel[ch][2].target > 30.);
    }
    let small = Blob::new(17, 1, &[0]);
    assert_eq!(small.load(&mut e, 1, 9), 0);
    e.preview_on(17, 33, 4, 0, 32);
    e.set_live(id(17, 2) as u32, 100.);
    assert!(e.params.channel[17][2].live.is_nan());
    assert_eq!(e.status[96], 0);
    assert!(e.status[29..76].iter().all(|v| *v == 0));
}
#[test]
fn lane_and_duck_validation() {
    for n in [1, 16, 17, 32, 64] {
        for source in [0, n - 1, 64] {
            let mut b = Blob::new(n, 1, &[0]);
            b.global(15, source as f32);
            let q = (source as f32 * 65534. / 64.).round() as u16;
            b.lanes(&[vec![(15, 0, vec![(0, q)])]], &[]);
            assert_eq!(Song::default().decode(&b.bytes), Ok(()));
        }
        if n < 64 {
            let mut b = Blob::new(n, 1, &[0]);
            b.global(15, n as f32);
            assert_eq!(Song::default().decode(&b.bytes), Err(err::BAD_ENUM));
            b.global(15, 64.);
            b.lanes(
                &[vec![(
                    15,
                    0,
                    vec![(0, (n as f32 * 65534. / 64.).round() as u16)],
                )]],
                &[],
            );
            assert_eq!(Song::default().decode(&b.bytes), Err(err::BAD_LANE));
        }
        for bad in [768, 1024, 2047, 3584, id(n - 1, 31)] {
            let mut b = Blob::new(n, 1, &[0]);
            b.lanes(&[vec![(bad, 1, vec![(0, 12)])]], &[]);
            assert_eq!(Song::default().decode(&b.bytes), Err(err::BAD_LANE));
        }
        if n < 64 {
            let mut b = Blob::new(n, 1, &[0]);
            b.lanes(&[vec![]], &[(id(n, 2), 1, vec![(0, 12)])]);
            assert_eq!(Song::default().decode(&b.bytes), Err(err::BAD_LANE));
        }
    }
}
#[test]
fn exhaustive_historical_duck_quantization() {
    let spec = &c::global::SPECS[c::global::DUCK_SOURCE];
    for max in [8f32, 16.] {
        for q in 0..=65534u16 {
            let selected = (q as f32 / 65534. * max + 0.5).floor();
            let migrated = if selected == max { 64. } else { selected };
            let code = (migrated * 65534. / 64.).round() as u16;
            assert_eq!(
                lane_value(spec, code as f32 / 65534.),
                migrated,
                "{max}/{q}"
            );
        }
    }
}
#[test]
fn maximum_blob_and_final_record_rejection() {
    let mut b = Blob::new(64, 64, &[63; 128]);
    let p: Vec<_> = (0..64)
        .map(|ch| (id(ch, 2), 1, vec![(0, 1000), (63, 60000)]))
        .collect();
    let s: Vec<_> = (0..64)
        .map(|ch| (id(ch, 23), 1, (0..512).map(|i| (i * 16, 1000)).collect()))
        .collect();
    b.lanes(&vec![p; 64], &s);
    assert_eq!(b.bytes.len(), 3_830_980);
    let mut e = b.engine();
    let revision = e.status[8];
    let last = b.bytes.len() - 2;
    b.u16(last, 65535);
    assert_eq!(b.load(&mut e, 0, 999), err::BAD_LANE);
    assert_eq!(e.status[8], revision);
}

#[test]
fn ordinary_64_note_rows_and_deterministic_ratchet_gate_overflow() {
    for overlap in [false, true] {
        let mut b = Blob::new(64, 1, &[0]);
        b.bytes[14] = 16;
        b.f32(20, 240.);
        b.f32(24, 0.45);
        for ch in 0..64 {
            b.cell(
                0,
                0,
                ch,
                [
                    33,
                    4,
                    32,
                    0,
                    255,
                    0,
                    (-48i8) as u8,
                    0,
                    if overlap { b'X' } else { 0 },
                    if overlap { 0xf1 } else { 0 },
                    if overlap { b'G' } else { 0 },
                    if overlap { 255 } else { 0 },
                ],
            );
        }
        let mut a = b.engine();
        let mut z = b.engine();
        a.play(0, 0);
        z.play(0, 0);
        a.process(128);
        z.process(128);
        assert_eq!(a.status, z.status);
        assert_eq!(a.out_l.map(f32::to_bits), z.out_l.map(f32::to_bits));
        assert_eq!(a.status[9] & st::FLAG_EVENT_OVERFLOW != 0, overlap);
        assert_eq!(a.status[10], u32::MAX);
        assert_eq!(a.status[96], if overlap { 0 } else { u32::MAX });
        assert_eq!(a.status[11], 32);
    }
}
#[test]
fn old_extension_live_policy_duck_sentinel_and_small_count_previews() {
    let bytes = std::fs::read("tests/fixtures/m13/v7.dubt").unwrap();
    let mut e = dubtracker_engine::engine::Engine::new(48000.);
    e.upload[..bytes.len()].copy_from_slice(&bytes);
    assert_eq!(e.load(bytes.len(), 1, 7), 0);
    e.set_live(15, 16.);
    assert_eq!(e.params.global[15].target, 64.);
    e.set_live(id(16, 2) as u32, 1234.);
    assert!(e.params.channel[16][2].live.is_nan());
    e.preview_on(16, 33, 4, 0, 32);
    assert_eq!(e.voices.count(), 0);
    let b = Blob::new(1, 1, &[0]);
    assert_eq!(b.load(&mut e, 1, 8), 0);
    e.set_live(15, 64.);
    assert_eq!(e.params.global[15].target, 64.);
    e.set_live(15, 1.);
    assert_eq!(e.params.global[15].target, 64.);
    e.set_live(15, f32::NAN);
    assert_eq!(e.params.global[15].target, 0.);
    e.preview_on(1, 33, 4, 0, 32);
    assert_eq!(e.voices.count(), 0);
}

#[test]
fn high_duck_source_drives_detector_and_none_is_stable() {
    let mut source = Blob::new(64, 1, &[0]);
    source.global(15, 63.);
    source.global(16, 1.);
    source.channel(0, 6, 1.);
    let mut a = source.engine();
    source.global(15, 64.);
    let mut b = source.engine();
    for e in [&mut a, &mut b] {
        e.preview_on(0, 33, 4, 0, 32);
        e.preview_on(63, 33, 4, 0, 32);
    }
    let mut different = false;
    for _ in 0..100 {
        a.process(128);
        b.process(128);
        different |= a.out_l.map(f32::to_bits) != b.out_l.map(f32::to_bits);
    }
    assert!(different);
    a.set_live(15, 64.);
    assert_eq!(a.params.global[15].target, 64.);
}

#[test]
fn legacy_max_legacy_bank_reuse_clears_every_unaddressable_cell_and_target() {
    let old = std::fs::read("tests/fixtures/m13/v7.dubt").unwrap();
    let mut big = Blob::new(64, 64, &[63; 128]);
    big.cell(63, 63, 63, [33, 4, 32, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
    let mut lanes = vec![vec![]; 64];
    lanes[63].push((id(63, 2), 1, vec![(0, 65534)]));
    big.lanes(&lanes, &[]);
    let mut e = big.engine();
    for _ in 0..3 {
        e.upload[..old.len()].copy_from_slice(&old);
        assert_eq!(e.load(old.len(), 1, 8), 0);
        assert_eq!(e.status[97], 16);
        assert_eq!(e.songs[e.active].version, 7);
        assert_eq!(e.songs[e.active].cell(63, 63, 63).0[0], 0);
        assert!(e.params.channel[63][2].live.is_nan());
        assert_eq!(big.load(&mut e, 1, 9), 0);
        assert_eq!(e.songs[e.active].cell(63, 63, 63).0[0], 33);
    }
}

#[test]
fn repeated_rows_validate_changed_bytes_and_failed_loads_transactionally() {
    let valid = Blob::new(64, 2, &[0, 1]);
    let mut e = valid.engine();
    // Each field that can invalidate an otherwise repeated final row must be
    // examined, including a byte following thousands of already valid cells.
    for (byte, value) in [
        (0, 253),
        (1, 17),
        (2, 65),
        (3, 15),
        (4, 101),
        (5, 0x21),
        (6, 49),
        (7, 2),
        (8, 255),
        (10, 255),
    ] {
        let mut bad = Blob::new(64, 2, &[0, 1]);
        bad.bytes[bad.cells + (128 * 64 - 1) * 12 + byte] = value;
        let revision = e.status[st::APPLIED_REVISION];
        assert_eq!(bad.load(&mut e, 0, 99), err::BAD_CELL);
        assert_eq!(e.status[st::APPLIED_REVISION], revision);
        assert_eq!(valid.load(&mut e, 0, 100), 0);
    }
}
