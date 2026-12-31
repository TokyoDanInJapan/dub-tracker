mod common;
use common::{advance, Blob};
use dubtracker_engine::{contract as c, song::Song};

fn dry(kind: u32) -> Blob {
    let mut b = Blob::v8(1, &[0]);
    b.u16(4, 11);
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
fn bed_calibration() {
    let mut figures = Vec::new();
    for gain in [0., 8., 14.1, 36.] {
        let mut b = dry(6);
        for (id, x) in [
            (8, 0.),
            (9, 0.),
            (10, 1.),
            (16, 3000.),
            (12, 1.),
            (13, 1.),
            (14, 0.),
            (15, 300.),
            (18, 0.),
            (21, gain),
        ] {
            b.inst_param(1, id, x);
        }
        let mut e = b.engine();
        e.preview_on(0, 60, 1, 0, 64);
        advance(&mut e, 96000);
        let mut sum = 0f64;
        let mut peak = 0f32;
        for _ in 0..3750 {
            e.process(128);
            for i in 0..128 {
                for x in [e.out_l[i], e.out_r[i]] {
                    assert!(x.is_finite());
                    sum += (x as f64).powi(2);
                    peak = peak.max(x.abs());
                }
            }
        }
        let rms = (sum / 960000.).sqrt();
        let db = 20. * rms.log10();
        println!(
            "bed {gain:.1} dB: RMS {rms:.9} ({db:.5} dBFS), peak {peak:.9} ({:.5} dBFS)",
            20. * peak.log10()
        );
        figures.push(db);
    }
    assert!((figures[0] + 26.10).abs() < 0.5);
    for (i, gain) in [0., 8., 14.1, 36.].into_iter().enumerate() {
        assert!((figures[i] - figures[0] - gain).abs() < 0.01);
    }
}
#[test]
fn sub_harmonic2_spectral_ratio() {
    let mut b = dry(4);
    b.inst_param(1, 9, 0.);
    b.inst_param(1, 10, 400.);
    b.inst_param(1, 18, 0.68);
    let mut e = b.engine();
    e.preview_on(0, 27, 1, 0, 64);
    advance(&mut e, 96000);
    let f = 440f64 * 2f64.powf((27. - 69.) / 12.);
    let n = 480000;
    let mut bins = [(0., 0.); 2];
    for block in 0..3750 {
        e.process(128);
        for i in 0..128 {
            let t = block * 128 + i;
            let w = 0.5 - 0.5 * (std::f64::consts::TAU * t as f64 / (n - 1) as f64).cos();
            for (h, (re, im)) in bins.iter_mut().enumerate() {
                let phase = std::f64::consts::TAU * f * (h + 1) as f64 * t as f64 / 48000.;
                *re += e.out_l[i] as f64 * w * phase.cos();
                *im += e.out_l[i] as f64 * w * phase.sin();
            }
        }
    }
    let amp = bins.map(|(r, i): (f64, f64)| r.hypot(i));
    let db = 20. * (amp[1] / amp[0]).log10();
    println!("harmonic2 0.68, MIDI 27: {db:.5} dB relative to fundamental");
    assert!((db + 13.).abs() <= 1.);
}
#[test]
fn chords_version_gate_and_legacy_parameter_slots() {
    for version in 1..=11 {
        let mut b = if version <= 10 {
            let bytes = std::fs::read(format!("tests/fixtures/m12/v{version}.dubt")).unwrap();
            let patterns = u16::from_le_bytes(bytes[16..18].try_into().unwrap()) as usize;
            let orders = u16::from_le_bytes(bytes[18..20].try_into().unwrap()) as usize;
            let cells = ((if bytes[12] == 8 { 5440 } else { 6464 }) + orders * 2 + 3) & !3;
            Blob {
                bytes,
                patterns,
                cells,
            }
        } else {
            dry(5)
        };
        for chord in 13..=15 {
            b.bytes[b.cells + 3] = chord;
            assert_eq!(
                Song::default().decode(&b.bytes),
                if version < 11 || chord == 15 {
                    Err(c::err::BAD_CELL)
                } else {
                    Ok(())
                }
            );
        }
        b.bytes[b.cells + 3] = 0;
        b.global(56, 1.);
        let off = if b.bytes[12] == 8 { 1344 } else { 2368 };
        for (slot, kind, id, value) in [(0, 6, 21, 36.), (1, 4, 18, 1.), (2, 5, 35, 1.)] {
            b.u32(off + slot * 256, kind);
            let inst = dubtracker_engine::song::Instrument::new(kind);
            for i in 0..63 {
                b.f32(off + slot * 256 + 4 + i * 4, inst.p[i]);
            }
            b.f32(off + slot * 256 + 4 + id * 4, value);
        }
        let mut s = Song::default();
        s.decode(&b.bytes).unwrap();
        for (slot, id, value) in [(0, 21, 36.), (1, 18, 1.), (2, 35, 1.)] {
            assert_eq!(
                s.instruments[slot].p[id],
                if version < 11 { 0. } else { value }
            );
        }
        assert_eq!(s.global[56], if version < 11 { 0. } else { 1. });
    }
}

#[test]
fn new_chords_all_voicings_and_preview_validation() {
    use dubtracker_engine::scheduler::chord_members;
    for kind in [13u8, 14] {
        for inversion in 0..4 {
            for spread in [0, 64] {
                for drop in [0, 128] {
                    let chord = kind | (inversion << 4) | spread | drop;
                    let mut expected: Vec<_> = if kind == 13 {
                        vec![(60, 0), (64, 1), (67, 2)]
                    } else {
                        vec![(60, 0), (64, 1), (67, 2), (74, 3)]
                    };
                    let n = expected.len();
                    for note in expected.iter_mut().take((inversion as usize).min(n - 1)) {
                        note.0 += 12;
                    }
                    expected.sort();
                    if spread != 0 {
                        for i in (1..n).step_by(2) {
                            expected[i].0 += 12;
                        }
                    }
                    expected.sort();
                    if drop != 0 {
                        expected[n - 1].0 -= 12;
                    }
                    expected.sort();
                    let (actual, count) = chord_members(60, chord);
                    assert_eq!(actual[..count], expected);
                    for inst in [4, 5, 8] {
                        let b = dry(inst);
                        let mut e = b.engine();
                        e.preview_on(0, 60, 1, chord as u32, 64);
                        assert_eq!(e.voices.count(), if inst == 4 { 1 } else { count as u32 });
                    }
                }
            }
        }
    }
    let mut e = dry(5).engine();
    // M17 fills the last chord kind; only values outside the byte are invalid.
    e.preview_on(0, 60, 1, 256, 64);
    assert_eq!(e.voices.count(), 0);
}
