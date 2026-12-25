mod m18_common;
use dubtracker_engine::{
    contract as c,
    params::Params,
    song::{Instrument, Song, TARGET_KEYS},
};
use m18_common::Blob;
fn same_pcm(a: &[f32], b: &[f32]) {
    assert_eq!(a.len(), b.len());
    for (i, (a, b)) in a.iter().zip(b).enumerate() {
        assert_eq!(a.to_bits(), b.to_bits(), "first differing PCM sample {i}");
    }
}
fn resize(mut b: Blob, m: usize) -> Blob {
    b.bytes.splice(
        b.instruments + 256 * m.min(16)..b.instruments + 4096,
        vec![0; 256 * m.saturating_sub(16)],
    );
    b.cells = b.cells - 4096 + 256 * m;
    b.u16(4, 18);
    b.bytes[15] = m as u8;
    b.u32(8, b.bytes.len() as u32);
    b
}
fn instrument(b: &mut Blob, slot: usize, kind: u32) {
    let inst = Instrument::new(kind);
    let off = b.instruments + (slot - 1) * 256;
    b.u32(off, kind);
    for (i, v) in inst.p.iter().enumerate() {
        b.f32(off + 4 + 4 * i, *v);
    }
}
#[test]
fn counts_layout_selectors_and_historical_bounds() {
    assert_eq!(TARGET_KEYS, 6208);
    for n in [1, 16, 64] {
        for m in [1, 15, 16, 17, 31, 32, 33, 63, 64] {
            let mut b = resize(Blob::new(n, 1, &[0]), m);
            b.channel(0, 8, m as f32);
            b.bytes[b.cells + 1] = m as u8;
            let mut s = Song::default();
            assert_eq!(s.decode(&b.bytes), Ok(()), "N={n} M={m}");
            assert_eq!(s.instrument_count, m);
            assert_eq!(s.channel_count, n);
            assert_eq!(b.cells, (448 + 384 * n + 256 * m + 2 + 3) & !3);
            for length in [
                15,
                b.instruments + 256 * m - 1,
                b.cells - 1,
                b.bytes.len() - 1,
            ] {
                let mut truncated = b.bytes[..length].to_vec();
                truncated[8..12].copy_from_slice(&(length as u32).to_le_bytes());
                assert_eq!(s.decode(&truncated), Err(c::err::BAD_LENGTH));
                assert_eq!(s.decode(&b.bytes), Ok(()));
            }
            if n == 1 && m == 1 {
                assert_eq!(b.bytes.len(), 1868);
            }
            for value in [0., m as f32 + 1., 1.5, f32::NAN, f32::INFINITY] {
                b.channel(0, 8, value);
                assert_eq!(
                    s.decode(&b.bytes),
                    Err(if value.is_finite() {
                        c::err::BAD_ENUM
                    } else {
                        c::err::NON_FINITE_PARAM
                    })
                );
            }
            b.channel(0, 8, 1.);
            for note in [0, 60, 254] {
                b.bytes[b.cells] = note;
                b.bytes[b.cells + 1] = m as u8 + 1;
                assert_eq!(s.decode(&b.bytes), Err(c::err::BAD_CELL));
            }
        }
    }
    let mut b = resize(Blob::new(1, 1, &[0]), 16);
    for count in [0, 65, 255] {
        b.bytes[15] = count;
        assert_eq!(Song::default().decode(&b.bytes), Err(c::err::BAD_HEADER));
    }
    b.bytes[15] = 16;
    b.u16(4, 17);
    assert_eq!(Song::default().decode(&b.bytes), Err(c::err::BAD_HEADER));
    b.bytes[15] = 0;
    b.channel(0, 8, 17.);
    assert_eq!(Song::default().decode(&b.bytes), Err(c::err::BAD_ENUM));
}
#[test]
fn bound_cache_failures_both_banks_and_replace_transaction() {
    let mut max = resize(Blob::new(16, 2, &[0]), 64);
    max.bytes[max.cells + 1] = 64;
    let mut small = resize(Blob::new(16, 2, &[0]), 16);
    small.bytes[small.cells + 1] = 64;
    let mut e = max.engine();
    for rev in 2..6 {
        assert_eq!(max.load(&mut e, 0, rev), 0);
    }
    for _ in 0..3 {
        assert_eq!(small.load(&mut e, 0, 9), c::err::BAD_CELL);
        assert_eq!(small.load(&mut e, 1, 9), c::err::BAD_CELL);
    }
    assert_eq!(e.status[c::status::APPLIED_REVISION], 5);
    small.bytes[small.cells + 1] = 16;
    assert_eq!(small.load(&mut e, 0, 10), c::err::BAD_HEADER);
    assert_eq!(e.songs[e.active].instrument_count, 64);
    assert_eq!(small.load(&mut e, 1, 11), 0);
    assert_eq!(max.load(&mut e, 1, 12), 0);
    let last = max.cells + 2 * 64 * 16 * 12 - 12;
    max.bytes[last + 8] = 255;
    assert_eq!(max.load(&mut e, 0, 13), c::err::BAD_CELL);
    max.bytes[last + 8] = 0;
    assert_eq!(max.load(&mut e, 0, 14), 0);
    assert_eq!(max.load(&mut e, 2, 15), c::err::BAD_ENUM);
}
#[test]
fn codecs_exhaustive_and_no_instrument_control_or_lane_permission() {
    let mut b = resize(Blob::new(1, 1, &[0]), 64);
    let mut s = Song::default();
    s.decode(&b.bytes).unwrap();
    let mut p = Params::new(&s, 48000.);
    for slot in 1..=64 {
        for index in 0..64 {
            let id = if slot <= 16 {
                1024 + 64 * (slot - 1) + index
            } else {
                12288 + 64 * (slot - 17) + index
            };
            let since = if slot <= 16 { 1 } else { 18 };
            if index == 63 {
                assert_eq!(c::param_id::instrument_param_id(slot, index), None);
                assert_eq!(c::param_id::decode_instrument_param_id(id), None);
            } else {
                assert_eq!(c::param_id::instrument_param_id(slot, index), Some(id));
                assert_eq!(
                    c::param_id::decode_instrument_param_id(id),
                    Some((slot, index, since))
                );
            }
            assert!(!p.set_live(id, 1.));
        }
    }
    for (slot, index) in [(0, 0), (65, 0), (1, 64), (u32::MAX, 0), (1, u32::MAX)] {
        assert_eq!(c::param_id::instrument_param_id(slot, index), None);
    }
    for target in [1024, 2047, 12288, 12351, 15296, 15359] {
        for song in [false, true] {
            let lane = (target, 0, vec![]);
            b.lanes(
                &[if song { vec![] } else { vec![lane.clone()] }],
                &if song { vec![lane] } else { vec![] },
            );
            assert_eq!(s.decode(&b.bytes), Err(c::err::BAD_LANE));
        }
    }
}
#[test]
fn live_defaults_and_preview_bounds() {
    for m in [1, 16, 17, 64] {
        let mut b = resize(Blob::new(1, 1, &[0]), m);
        instrument(&mut b, m, 4);
        b.channel(0, 8, m as f32);
        let mut e = b.engine();
        let id = 264;
        e.set_live(id, 65.);
        assert_eq!(e.params.channel[0][8].target, m as f32);
        e.set_live(id, 0.);
        assert_eq!(e.params.channel[0][8].target, 1.);
        e.set_live(id, f32::NAN);
        assert_eq!(e.params.channel[0][8].target, m as f32);
        e.set_live(id, f32::INFINITY);
        assert_eq!(e.params.channel[0][8].target, m as f32);
        for slot in [m as u32 + 1, 256 + m as u32, u32::MAX] {
            e.preview_on(0, 60, slot, 0, 64);
            assert_eq!(e.process(128), 0);
            assert!(e.out_l.iter().all(|v| *v == 0.));
        }
        e.preview_on(0, 60, 0, 0, 64);
        let mut audible = false;
        for _ in 0..20 {
            e.process(128);
            audible |= e.out_l.iter().any(|v| *v != 0.);
        }
        assert!(audible);
    }
    let b = Blob::new(1, 1, &[0]);
    let mut e = b.engine();
    e.set_live(264, 64.);
    assert_eq!(e.params.channel[0][8].target, 16.);
}
#[test]
fn maximum_full_layout_and_last_fields() {
    let mut b = resize(Blob::new(64, 64, &[0; 128]), 64);
    for slot in 1..=64 {
        instrument(&mut b, slot, 1 + (slot as u32 - 1) % 8);
    }
    for ch in 0..64 {
        for slot in 0..4 {
            b.insert(ch, slot, &[]);
        }
    }
    for chord in 0..16 {
        let o = b.instruments + 64 * 256 + chord * 8;
        b.bytes[o..o + 8].copy_from_slice(&[6, 0, 4, 7, 12, 16, 19, 0]);
    }
    let lanes = (0..64)
        .map(|ch| {
            (
                c::param_id::insert_param_id(ch, 0, 3).unwrap() as u16,
                1,
                vec![(0, 123)],
            )
        })
        .collect::<Vec<_>>();
    let songs = (0..64)
        .map(|ch| {
            (
                c::param_id::insert_param_id(ch, 0, 5).unwrap() as u16,
                1,
                (0..512).map(|p| (p, 123)).collect(),
            )
        })
        .collect::<Vec<_>>();
    b.lanes(&vec![lanes; 64], &songs);
    assert_eq!(b.bytes.len(), 3859780);
    let mut s = Song::default();
    s.decode(&b.bytes).unwrap();
    for (offset, code) in [
        (b.instruments + 63 * 256, c::err::BAD_ENUM),
        (b.instruments + 64 * 256 + 127, c::err::BAD_HEADER),
        (b.cells + 768 * 64 * 64 - 11, c::err::BAD_CELL),
        (b.bytes.len() - 3, c::err::BAD_LANE),
    ] {
        let old = b.bytes[offset];
        b.bytes[offset] = 255;
        assert_eq!(s.decode(&b.bytes), Err(code));
        b.bytes[offset] = old;
        s.decode(&b.bytes).unwrap();
    }
    let last_parameter = b.instruments + 64 * 256 - 4;
    let original: [u8; 4] = b.bytes[last_parameter..last_parameter + 4]
        .try_into()
        .unwrap();
    b.f32(last_parameter, f32::NAN);
    assert_eq!(s.decode(&b.bytes), Err(c::err::NON_FINITE_PARAM));
    b.bytes[last_parameter..last_parameter + 4].copy_from_slice(&original);
    s.decode(&b.bytes).unwrap();
    let size = b.bytes.len();
    b.bytes.push(0);
    b.u32(8, (size + 1) as u32);
    assert_eq!(s.decode(&b.bytes), Err(c::err::BAD_LENGTH));
}
#[test]
fn neutral_v17_v18_and_instrument_padding_pcm() {
    for inserts in [false, true] {
        let mut old = Blob::new(16, 1, &[0]);
        old.cell(0, 0, 0, [60, 5, 48, 0, 255, 0, 0, 2, 0, 0, 0, 0]);
        old.chord(0, &[0, 4, 7, 12, 16, 19]);
        if inserts {
            old.insert(0, 0, &[(4, -9.)]);
            old.channel(0, 12, 5.);
            old.channel(0, 10, 0.6);
            old.channel(0, 26, 150.);
        }
        let mut a = old.engine();
        let mut b = resize(Blob::new(16, 1, &[0]), 64);
        b.bytes = old.bytes.clone();
        b.cells = old.cells;
        b = resize(b, 64);
        let mut next = b.engine();
        for e in [&mut a, &mut next] {
            e.play(0, 0);
        }
        for _ in 0..300 {
            a.process(128);
            next.process(128);
            same_pcm(&a.out_l, &next.out_l);
            same_pcm(&a.out_r, &next.out_r);
        }
        old.u16(4, 18);
        old.bytes[15] = 16;
        assert_eq!(old.load(&mut a, 0, 2), 0);
    }
}

#[test]
fn high_slot_birth_kind_refresh_fades_and_failed_load_preserve_pcm() {
    for other in [0, 3] {
        let mut b = resize(Blob::new(1, 1, &[0]), 64);
        instrument(&mut b, 64, 4);
        b.f32(b.instruments + 63 * 256 + 4 + 3 * 4, 1.);
        let mut actual = b.engine();
        let mut reference = b.engine();
        for e in [&mut actual, &mut reference] {
            for _ in 0..40 {
                e.preview_on(0, 48, 64, 0, 32);
                e.process(1);
            }
        }
        instrument(&mut b, 64, other);
        assert_eq!(b.load(&mut actual, 0, 2), 0);
        for _ in 0..30 {
            actual.process(128);
            reference.process(128);
            same_pcm(&actual.out_l, &reference.out_l);
            same_pcm(&actual.out_r, &reference.out_r);
        }
        assert!(actual
            .voices
            .voices
            .iter()
            .filter(|v| v.active)
            .all(|v| v.kind == 4));
        instrument(&mut b, 64, 4);
        b.f32(b.instruments + 63 * 256 + 4 + 3 * 4, 1.);
        b.f32(b.instruments + 63 * 256 + 4, 0.25);
        for e in [&mut actual, &mut reference] {
            assert_eq!(b.load(e, 0, 3), 0);
        }
        let small = resize(Blob::new(1, 1, &[0]), 1);
        assert_eq!(small.load(&mut actual, 0, 4), c::err::BAD_HEADER);
        for _ in 0..30 {
            actual.process(128);
            reference.process(128);
            same_pcm(&actual.out_l, &reference.out_l);
            same_pcm(&actual.out_r, &reference.out_r);
        }
        assert_eq!(small.load(&mut actual, 1, 5), 0);
        assert!(actual.voices.voices.iter().all(|v| !v.active));
    }
}
#[test]
fn queued_high_slot_reads_new_kind_and_freezes_song_chord() {
    let mut b = resize(Blob::new(1, 1, &[0]), 64);
    instrument(&mut b, 64, 5);
    let h = b.instruments + 64 * 256;
    b.bytes[h..h + 8].copy_from_slice(&[3, 0, 4, 7, 0, 0, 0, 0]);
    b.cell(0, 0, 0, [60, 64, 48, 0, 255, 0, 0, 2, b'D', 6, 0, 0]);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(1);
    instrument(&mut b, 64, 8);
    b.bytes[h + 2] = 5;
    assert_eq!(b.load(&mut e, 0, 2), 0);
    for _ in 0..60 {
        e.process(128);
    }
    assert!(e
        .voices
        .voices
        .iter()
        .any(|v| v.active && v.kind == 8 && v.hit.instrument == 64));
    for v in e.voices.voices.iter().filter(|v| v.active) {
        assert_eq!(v.hit.song_chord.unwrap().intervals[..3], [0, 4, 7]);
    }
}
#[test]
fn preparing_edit_restarts_replacement_cancels_and_launched_edit_stays_launched() {
    let mut b = resize(Blob::new(16, 4, &[0; 128]), 64);
    instrument(&mut b, 64, 5);
    b.global(56, 1.);
    for p in 0..4 {
        b.cell(p, 0, 0, [60, 64, 48, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
    }
    let mut e = b.engine();
    assert_eq!(e.play_chased_preroll(127, 63, 77, 16), 0);
    e.process(128);
    assert_eq!(e.status[c::status::CHASE_STATE], 1);
    assert_eq!(b.load(&mut e, 0, 2), 0);
    assert_eq!(e.status[c::status::CHASE_STATE], 1);
    let small = resize(Blob::new(16, 4, &[0; 128]), 16);
    assert_eq!(small.load(&mut e, 0, 3), c::err::BAD_HEADER);
    assert_eq!(e.status[c::status::CHASE_STATE], 1);
    for _ in 0..20000 {
        if e.status[c::status::CHASE_STATE] != 1 {
            break;
        }
        e.process(128);
    }
    assert_eq!(e.status[c::status::CHASE_STATE], 2);
    assert_eq!(b.load(&mut e, 0, 4), 0);
    assert_eq!(e.status[c::status::CHASE_STATE], 2);
    assert_eq!(small.load(&mut e, 1, 5), 0);
    assert_eq!(e.status[c::status::CHASE_STATE], 0);
}
#[test]
fn high_instrument_keeps_sample_slots_independent() {
    for sample in [0, 63] {
        let mut b = resize(Blob::new(1, 1, &[0]), 64);
        instrument(&mut b, 64, 7);
        b.f32(
            b.instruments + 63 * 256 + 4 + 4 * c::inst_sampler::SAMPLE,
            sample as f32,
        );
        let mut e = dubtracker_engine::engine::Engine::try_new(48000., 4096).unwrap();
        assert_eq!(b.load(&mut e, 1, 1), 0);
        assert_eq!(e.sample_alloc(sample, 1024, 1, 48000.), 0);
        for i in 0..1024 {
            e.upload[4 * i..4 * i + 4].copy_from_slice(&0.25f32.to_le_bytes());
        }
        assert_eq!(e.sample_write(sample, 0, 1024), 0);
        assert_eq!(e.sample_commit(sample), 0);
        e.preview_on(0, 60, 64, 0, 64);
        let mut audible = false;
        for _ in 0..16 {
            e.process(128);
            audible |= e.out_l.iter().any(|v| *v != 0.);
        }
        assert!(audible);
        let small = resize(Blob::new(1, 1, &[0]), 1);
        assert_eq!(small.load(&mut e, 1, 2), 0);
        assert_eq!(
            e.status[if sample == 0 {
                c::status::SAMPLES_READY_LO
            } else {
                c::status::SAMPLES_READY_HI
            }],
            if sample == 0 { 1 } else { 1 << 31 }
        );
    }
}
