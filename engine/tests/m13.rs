mod common;
use common::{advance, Blob};
use dubtracker_engine::{contract as c, song::Song};
fn dry(kind: u32) -> Blob {
    let mut b = Blob::v8(1, &[0]);
    b.u16(4, 12);
    b.u32(28, 1);
    b.instrument(1, kind);
    b.global(c::global::MASTER_GAIN, 1.);
    b.global(c::global::OUTPUT_TRIM, 1.);
    for id in [
        c::global::DUCK_DEPTH,
        c::global::LIMITER_ENABLED,
        c::global::GLUE_ENABLED,
        c::global::DRIVE_OVERSAMPLING,
        c::global::MASTER_DRIVE,
        c::global::DELAY_RETURN,
        c::global::REVERB_RETURN,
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
    b.channel(0, 0, 1.);
    b.channel(0, 1, 0.);
    b.channel(0, 2, 18000.);
    b.channel(0, 3, 0.);
    for (id, x) in [(0, 1.), (1, 0.001), (2, 0.3), (3, 1.), (4, 0.1), (5, 0.)] {
        b.inst_param(1, id, x);
    }
    b
}
#[test]
fn built_sub_harmonic_table_55_hz_lp_2000() {
    let mut spectra = Vec::new();
    for drive in [0., 0.25, 0.5, 1.] {
        let mut b = dry(4);
        for (id, value) in [
            (8, 0.),
            (9, 0.),
            (10, 2000.),
            (11, 0.),
            (12, 0.),
            (13, 0.),
            (15, 0.),
            (18, 0.),
            (19, drive),
        ] {
            b.inst_param(1, id, value);
        }
        let mut e = b.engine();
        e.preview_on(0, 33, 1, 0, 64);
        advance(&mut e, 96000);
        let n = 192000;
        let mut re = [0f64; 16];
        let mut im = [0f64; 16];
        for block in 0..n / 128 {
            assert_eq!(e.process(128), 0);
            for i in 0..128 {
                let at = block * 128 + i;
                let window = 0.5 - 0.5 * (std::f64::consts::TAU * at as f64 / n as f64).cos();
                let x = (e.out_l[i] as f64 + e.out_r[i] as f64) * 0.5 * window;
                assert!(x.is_finite());
                for h in 1..=16 {
                    let phase = std::f64::consts::TAU * 55. * h as f64 * at as f64 / 48000.;
                    re[h - 1] += x * phase.cos();
                    im[h - 1] += x * phase.sin();
                }
            }
        }
        let amps: [f64; 16] = std::array::from_fn(|i| re[i].hypot(im[i]) * 4. / n as f64);
        spectra.push(amps);
    }
    println!("Harmonic | drive 0.25 | drive 0.5 | drive 1 (dB / H1)");
    for h in 1..16 {
        let db: Vec<_> = spectra[1..]
            .iter()
            .map(|a| 20. * (a[h] / a[0]).log10())
            .collect();
        println!("{} | {:.3} | {:.3} | {:.3}", h + 1, db[0], db[1], db[2]);
    }
    for (i, drive) in [0.25, 0.5, 1.].iter().enumerate() {
        let delta = 20. * (spectra[i + 1][0] / spectra[0][0]).log10();
        println!("H1 delta drive {drive}: {delta:.6} dB");
        assert!(delta.abs() < 1.);
    }
    assert!((20. * (spectra[2][1] / spectra[2][0]).log10() + 13.).abs() < 6.);
    let target = [
        -14.1, -11.4, -15.4, -20.4, -17.6, -35., -20.8, -35., -25.1, -30.4, -31.1, -30.6, -40.6,
        -32.6, -58.1,
    ];
    for (i, t) in target.iter().enumerate() {
        let db = 20. * (spectra[3][i + 1] / spectra[3][0]).log10();
        assert!((db - t).abs() < 1., "H{}: {db} vs {t}", i + 2);
    }
}
#[test]
fn older_slots_ignore_junk_and_nan_preserve_note_chase() {
    for version in 1..=11 {
        let bytes = std::fs::read(format!("tests/fixtures/m13/v{version}.dubt")).unwrap();
        let mut original = Song::default();
        original.decode(&bytes).unwrap();
        for junk in [f32::NAN, f32::INFINITY, -9999., 0.63] {
            let mut corrupt = bytes.clone();
            let offset = if bytes[12] == 8 { 1344 } else { 2368 };
            for i in 0..16 {
                let o = offset + i * 256;
                match u32::from_le_bytes(bytes[o..o + 4].try_into().unwrap()) {
                    1 => {
                        for id in [16, 17] {
                            corrupt[o + 4 + id * 4..o + 8 + id * 4]
                                .copy_from_slice(&junk.to_le_bytes());
                        }
                    }
                    4 => {
                        corrupt[o + 4 + 19 * 4..o + 8 + 19 * 4].copy_from_slice(&junk.to_le_bytes())
                    }
                    _ => {}
                }
            }
            let mut song = Song::default();
            song.decode(&corrupt).unwrap();
            assert_eq!(
                song.global[c::global::NOTE_CHASE],
                original.global[c::global::NOTE_CHASE]
            );
            for inst in song.instruments {
                if inst.kind == 1 {
                    assert_eq!(inst.p[16], 0.);
                    assert_eq!(inst.p[17], 0.4);
                }
                if inst.kind == 4 {
                    assert_eq!(inst.p[19], 0.);
                }
            }
            let mut a = dubtracker_engine::engine::Engine::new(48000.);
            let mut b = dubtracker_engine::engine::Engine::new(48000.);
            a.upload[..bytes.len()].copy_from_slice(&bytes);
            assert_eq!(a.load(bytes.len(), 1, 1), 0);
            b.upload[..corrupt.len()].copy_from_slice(&corrupt);
            assert_eq!(b.load(corrupt.len(), 1, 1), 0);
            a.play(0, 0);
            b.play(0, 0);
            for _ in 0..32 {
                a.process(128);
                b.process(128);
                assert_eq!(a.out_l.map(f32::to_bits), b.out_l.map(f32::to_bits));
                assert_eq!(a.out_r.map(f32::to_bits), b.out_r.map(f32::to_bits));
            }
        }
    }
    for (kind, id) in [(1, 16), (1, 17), (4, 19)] {
        let mut b = dry(kind);
        b.inst_param(1, id, f32::NAN);
        assert_eq!(
            Song::default().decode(&b.bytes),
            Err(c::err::NON_FINITE_PARAM)
        );
    }
}
#[test]
fn enabled_live_edits_gates_ratchets_steals_and_partitions() {
    let mut b = dry(1);
    b.instrument(2, 4);
    b.inst_param(1, 16, 0.6);
    b.inst_param(2, 19, 0.7);
    b.inst_param(2, 3, 1.);
    for row in 0..64 {
        for ch in 0..16 {
            b.cell(
                0,
                row,
                ch,
                [
                    33 + (row % 12) as u8,
                    if ch % 2 == 0 { 1 } else { 2 },
                    48,
                    0,
                    255,
                    0,
                    0,
                    0,
                    b'X',
                    0x32,
                    b'G',
                    12,
                ],
            );
        }
    }
    let mut a = b.engine();
    let mut second = b.engine();
    a.play(0, 0);
    second.play(0, 0);
    for block in 0..500 {
        if block % 20 == 0 {
            b.inst_param(1, 16, if block % 40 == 0 { 0. } else { 1. });
            b.inst_param(1, 17, if block % 40 == 0 { 0.02 } else { 4. });
            b.inst_param(2, 19, if block % 40 == 0 { 0. } else { 1. });
            assert_eq!(b.load(&mut a, 0, block), 0);
            assert_eq!(b.load(&mut second, 0, block), 0);
            for i in 0..64 {
                a.preview_on(i % 16, 33 + i % 24, 1 + i % 2, 0, 64);
                second.preview_on(i % 16, 33 + i % 24, 1 + i % 2, 0, 64);
            }
        }
        a.process(128);
        let mut at = 0;
        for n in [1, 37, 79, 11] {
            second.process(n);
            for i in 0..n {
                assert_eq!(a.out_l[at + i].to_bits(), second.out_l[i].to_bits());
                assert_eq!(a.out_r[at + i].to_bits(), second.out_r[i].to_bits());
            }
            at += n;
        }
    }
}

#[test]
fn v12_metadata_and_version_boundary() {
    assert_eq!(c::ABI_VERSION, 6);
    assert_eq!(c::STATUS_VERSION, 7);
    for (kind, id, default, legacy, smooth) in [
        (1, 16, 0., 0., 0.),
        (1, 17, 0.4, 0.4, 0.),
        (4, 19, 0., 0., 20.),
    ] {
        let p = c::instrument_specs(kind)
            .unwrap()
            .iter()
            .find(|p| p.index == id)
            .unwrap();
        assert_eq!(p.since, 12);
        assert_eq!(p.default, default);
        assert_eq!(p.legacy, legacy);
        assert_eq!(p.smooth_ms, smooth);
        assert!(matches!(p.automation, c::Automation::None));
    }
    let mut b = dry(1);
    assert_eq!(Song::default().decode(&b.bytes), Ok(()));
    for version in [0, c::BLOB_VERSION + 1, u16::MAX] {
        b.u16(4, version);
        assert_eq!(
            Song::default().decode(&b.bytes),
            Err(c::err::UNSUPPORTED_VERSION)
        );
    }
}

#[test]
fn enabled_preroll_edit_restart_discards_old_tail_and_drive_state() {
    let mut b = dry(1);
    b.instrument(2, 4);
    b.inst_param(1, 16, 0.6);
    b.inst_param(1, 3, 1.);
    b.inst_param(2, 19, 1.);
    b.inst_param(2, 3, 1.);
    b.global(c::global::NOTE_CHASE, 1.);
    b.cell(0, 0, 0, [33, 1, 64, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
    b.cell(0, 0, 1, [33, 2, 64, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
    let mut actual = b.engine();
    actual.play_chased_preroll(0, 32, 1, 16);
    for _ in 0..40 {
        actual.process(128);
    }
    assert_eq!(actual.status[88], 1);
    assert_eq!(actual.voices.count(), 2);
    b.inst_param(1, 16, 1.);
    b.inst_param(2, 19, 0.25);
    assert_eq!(b.load(&mut actual, 0, 2), 0);
    let mut reference = b.engine();
    reference.play_chased_preroll(0, 32, 1, 16);
    for e in [&mut actual, &mut reference] {
        let mut calls = 0;
        while e.status[88] == 1 {
            e.process(128);
            calls += 1;
            assert!(calls < 4000);
        }
        assert_eq!(e.voices.count(), 1); // The edited level-one kick cannot chase.
    }
    for _ in 0..32 {
        actual.process(128);
        reference.process(128);
        assert_eq!(
            actual.out_l.map(f32::to_bits),
            reference.out_l.map(f32::to_bits)
        );
        assert_eq!(
            actual.out_r.map(f32::to_bits),
            reference.out_r.map(f32::to_bits)
        );
    }
    actual.play_chased_preroll(0, 32, 2, 16);
    actual.process(128);
    actual.process(128);
    actual.panic();
    actual.process(128);
    assert_eq!(actual.voices.count(), 0);
    assert_eq!(actual.voices.tail_count(), 0);
    assert!(actual.out_l.iter().chain(&actual.out_r).all(|x| *x == 0.));
}
