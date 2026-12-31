mod common;
use common::*;
use dubtracker_engine::engine::Engine;

#[test]
fn model_zero_pre_change_goldens() {
    for (sr, expected) in [
        (22050., 0xcf8dd769eaea0918u64),
        (44100., 0x5d4b56247a6907a2),
        (48000., 0xdedf3a46da31d983),
        (192000., 0xf7ea647d7dd83e92),
    ] {
        let mut b = dense_lanes();
        enable_mix(&mut b);
        b.inst_param(6, 13, 0.);
        let mut e = Engine::new(sr);
        assert_eq!(b.load(&mut e, 1, 1), 0);
        e.play(0, 0);
        let mut hash = 0xcbf29ce484222325u64;
        for block in 0..400 {
            if block % 7 == 0 {
                e.preview_on(7, 60, 6, 0, if block % 2 == 0 { 64 } else { 32 });
            }
            if block % 11 == 0 {
                e.preview_off(7);
            }
            if block % 13 == 0 {
                for i in 0..40 {
                    e.preview_on(i % 7, 48, 5, 3, 64);
                }
            }
            e.process(128);
            for i in 0..128 {
                for x in [e.out_l[i], e.out_r[i]] {
                    for byte in x.to_le_bytes() {
                        hash = (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3);
                    }
                }
            }
        }
        #[cfg(all(target_arch = "x86_64", target_os = "linux"))]
        assert_eq!(hash, expected, "rate {sr}");
    }
}

fn dry(model: f32) -> Blob {
    let mut b = Blob::v3(1, &[0]);
    b.u32(28, 1);
    for (i, v) in [(0, 1.), (20, 0.), (8, 0.), (13, 0.), (22, 1.)] {
        b.global(i, v);
    }
    b.channel(0, 0, 1.);
    b.channel(0, 1, 0.);
    b.inst_param(6, 13, model);
    b
}
#[test]
fn default_held_stereo_rms_calibration() {
    let mut rms = [0.; 2];
    for (model, measured) in rms.iter_mut().enumerate() {
        let mut e = dry(model as f32).engine();
        e.preview_on(0, 60, 6, 0, 64);
        advance(&mut e, 96000);
        let mut sum = 0.;
        for _ in 0..3750 {
            e.process(128);
            for i in 0..128 {
                sum += f64::from(e.out_l[i]).powi(2) + f64::from(e.out_r[i]).powi(2);
            }
        }
        *measured = (sum / 960000.).sqrt();
    }
    println!("default stereo RMS: model 0 {:.9} ({:.4} dBFS), model 1 {:.9} ({:.4} dBFS); delta {:.4} dB",rms[0],20.*rms[0].log10(),rms[1],20.*rms[1].log10(),20.*(rms[1]/rms[0]).log10());
    assert!((20. * (rms[1] / rms[0]).log10()).abs() < 1.5);
}

#[test]
fn atmos_reserved_migration_and_validation_are_transactional() {
    use dubtracker_engine::contract as c;
    for version in 1..=3 {
        let mut b = if version == 1 {
            Blob::new(1, &[0])
        } else {
            Blob::v2(1, &[0])
        };
        if version == 3 {
            b.promote_v3();
        }
        let mut e = Engine::new(48000.);
        for mode in [1, 0, 1, 0] {
            for i in 13..=20 {
                b.inst_param(6, i, if version < 3 { f32::NAN } else { 0. });
            }
            assert_eq!(b.load(&mut e, mode, 17), 0);
            for s in c::inst_atmos::SPECS.iter().filter(|s| s.since == 3) {
                assert_eq!(e.songs[e.active].instruments[5].p[s.index], s.legacy);
            }
            if version == 3 {
                b.inst_param(6, 13, 1.);
                assert_eq!(b.load(&mut e, mode, 18), c::err::LIMIT_EXCEEDED);
                assert_eq!(e.status[c::status::APPLIED_REVISION], 17);
                assert_eq!(e.songs[e.active].instruments[5].p[13], 0.);
            }
        }
    }
    let good = dry(1.);
    let mut e = good.engine();
    for (id, value, err) in [
        (13, 0.5, c::err::BAD_ENUM),
        (14, 2., c::err::LIMIT_EXCEEDED),
        (15, 0., c::err::LIMIT_EXCEEDED),
        (16, f32::NAN, c::err::NON_FINITE_PARAM),
        (17, 0., c::err::LIMIT_EXCEEDED),
        (18, 3., c::err::LIMIT_EXCEEDED),
        (19, -1., c::err::LIMIT_EXCEEDED),
        (20, 0., c::err::LIMIT_EXCEEDED),
    ] {
        let mut bad = dry(1.);
        bad.inst_param(6, id, value);
        for mode in [0, 1] {
            assert_eq!(bad.load(&mut e, mode, 2), err);
            assert_eq!(e.status[c::status::APPLIED_REVISION], 1);
        }
    }
}
fn render_shaped(sr: f32, blocks: &[usize]) -> Vec<u32> {
    let mut b = Blob::v3(1, &[0]);
    b.inst_param(6, 1, 0.001);
    let mut e = Engine::new(sr);
    assert_eq!(b.load(&mut e, 1, 1), 0);
    e.play(0, 0);
    e.preview_on(0, 60, 6, 0, 64);
    let mut out = Vec::new();
    let mut block = 0;
    for (index, end) in [997, 3001, 7019, 12000, 23003, 48000]
        .into_iter()
        .enumerate()
    {
        while e.frame < end {
            let n = blocks[block % blocks.len()].min((end - e.frame) as usize);
            block += 1;
            e.process(n);
            for i in 0..n {
                assert!(e.out_l[i].is_finite() && e.out_r[i].is_finite());
                out.extend([e.out_l[i].to_bits(), e.out_r[i].to_bits()]);
            }
        }
        for (id, value) in [
            (13, (index % 2) as f32),
            (14, (index % 3) as f32 - 1.),
            (15, if index.is_multiple_of(2) { 20. } else { 2000. }),
            (
                16,
                if index.is_multiple_of(2) {
                    500.
                } else {
                    18000.
                },
            ),
            (17, 1.),
            (18, 2.),
            (19, if index.is_multiple_of(2) { 0. } else { 100. }),
            (20, 20.),
        ] {
            b.inst_param(6, id, value);
        }
        assert_eq!(b.load(&mut e, 0, index as u32 + 2), 0);
        e.preview_on(0, 60, 6, 0, if index.is_multiple_of(2) { 32 } else { 64 });
        e.set_live(35, (index % 2) as f32);
        if index == 3 {
            e.preview_off(0);
        }
    }
    assert!(out.iter().any(|&x| f32::from_bits(x).abs() > 0.001));
    out
}
#[test]
fn shaped_noise_four_rate_partitions_edits_switches_and_determinism() {
    for sr in [22050., 44100., 48000., 192000.] {
        let reference = render_shaped(sr, &[128]);
        assert_eq!(reference, render_shaped(sr, &[128]));
        assert_eq!(reference, render_shaped(sr, &[1, 17, 93, 128, 3]));
    }
}

#[test]
fn legacy_ignores_all_shaped_controls() {
    let mut a = dry(0.).engine();
    let mut b = dry(0.);
    let mut e = b.engine();
    a.preview_on(0, 60, 6, 0, 64);
    e.preview_on(0, 60, 6, 0, 64);
    for (index, value) in [
        (14, -1.),
        (15, 2000.),
        (16, 500.),
        (17, 1.),
        (18, 2.),
        (19, 100.),
        (20, 20.),
    ] {
        b.inst_param(6, index, value);
        assert_eq!(b.load(&mut e, 0, index as u32), 0);
        for _ in 0..100 {
            a.process(128);
            e.process(128);
            assert_eq!(a.out_l, e.out_l);
            assert_eq!(a.out_r, e.out_r);
        }
    }
}
#[test]
fn shaped_atmos_stress_cpu() {
    let mut b = dense_lanes();
    enable_mix(&mut b);
    for p in 0..3 {
        for row in 0..64 {
            for ch in 0..8 {
                b.cell(p, row, ch, [0, 0, 255, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
            }
        }
    }
    b.global(46, 1.);
    for (id, value) in [
        (1, 0.001),
        (4, 8.),
        (13, 1.),
        (17, 1.),
        (18, 2.),
        (19, 100.),
        (20, 20.),
    ] {
        b.inst_param(6, id, value);
    }
    for (name, switch) in [
        ("legacy", 0),
        ("modern", usize::MAX),
        ("reversals", 1),
        ("warm copies", 32),
    ] {
        b.global(35, if switch == 0 { 0. } else { 1. });
        let mut e = b.engine();
        e.play(0, 0);
        let mut block = |index: usize| {
            if switch > 0 && switch != usize::MAX {
                e.set_live(35, ((index / switch) % 2) as f32);
            }
            e.set_live(47, if index.is_multiple_of(2) { -6. } else { 0. });
            e.set_live(48, if index.is_multiple_of(2) { 20. } else { 500. });
            for i in 0..128 {
                e.preview_off(i % 8);
                e.preview_on(i % 8, 60, 6, 0, 64);
                assert_eq!(e.process(1), 0);
            }
            assert_eq!(e.voices.count(), 32);
            assert_eq!(e.voices.tail_count(), 32);
        };
        for i in 0..100 {
            block(i);
        }
        let start = std::time::Instant::now();
        for i in 0..1000 {
            block(i);
        }
        let us = start.elapsed().as_secs_f64() * 1000.;
        println!("shaped atmos ({name}, limiter): {us:.2} us / 128 frames; 32 voices + 32 tails, 8 lanes, 128 retriggers");
        if !cfg!(debug_assertions) {
            assert!(us < 800., "{name}: {us:.2} us");
        }
    }
}
