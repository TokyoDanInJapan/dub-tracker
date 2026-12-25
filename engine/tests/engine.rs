mod common;
use common::*;
use dubtracker_engine::{
    contract::{self as c, err, status as s},
    engine::Engine,
    scheduler::{chord_notes, decision, probability_hash},
};

#[test]
fn initialization_sample_rate_lower_boundary() {
    for sr in [8000., 22049.] {
        assert_eq!(Engine::try_new(sr, 0).err(), Some(err::BAD_SAMPLE_RATE));
        assert_eq!(dubtracker_engine::dt_init(sr, 0), err::BAD_SAMPLE_RATE);
    }
    assert!(Engine::try_new(22050., 0).is_ok());
    assert_eq!(dubtracker_engine::dt_init(22050., 0), err::OK);
}

#[test]
fn blob_validation_and_transactionality() {
    let good = Blob::new(2, &[0, 1]);
    let mut e = good.engine();
    e.play(0, 0);
    advance(&mut e, 100);
    let cases: [(usize, u8, i32); 10] = [
        (0, b'X', err::BAD_MAGIC),
        (4, (c::BLOB_VERSION + 1) as u8, err::UNSUPPORTED_VERSION),
        (6, 0, err::BAD_HEADER),
        (12, 7, err::BAD_HEADER),
        (14, 0, err::LIMIT_EXCEEDED),
        (15, 1, err::BAD_HEADER),
        (16, 65, err::LIMIT_EXCEEDED),
        (18, 0, err::LIMIT_EXCEEDED),
        (32, 1, err::BAD_HEADER),
        (5440, 2, err::BAD_ORDER_REF),
    ];
    for (offset, value, expected) in cases {
        e.upload[..good.bytes.len()].copy_from_slice(&good.bytes);
        e.upload[offset] = value;
        assert_eq!(e.load(good.bytes.len(), 0, 99), expected, "offset {offset}");
        assert_eq!(e.status[s::APPLIED_REVISION], 1);
        assert_eq!(e.status[s::PLAYING], 1);
    }
    for len in [
        0,
        1,
        63,
        64,
        5440,
        good.bytes.len() - 1,
        c::UPLOAD_CAPACITY + 1,
    ] {
        assert_ne!(e.load(len, 0, 99), 0);
    }
    for (idx, val) in [
        (0, 128),
        (1, 17),
        (2, 65),
        (3, 13),
        (4, 101),
        (5, 0x21),
        (6, 49),
        (7, 2),
        (8, b'?'),
    ] {
        let mut b = Blob::new(1, &[0]);
        b.bytes[b.cells + idx] = val;
        assert_eq!(b.load(&mut e, 0, 2), err::BAD_CELL);
    }
    let mut b = Blob::new(1, &[0]);
    b.global(0, f32::NAN);
    assert_eq!(b.load(&mut e, 0, 2), err::NON_FINITE_PARAM);
    b.global(0, 3.);
    assert_eq!(b.load(&mut e, 0, 2), err::LIMIT_EXCEEDED);
    b.global(0, 0.8);
    b.global(1, 2.5);
    assert_eq!(b.load(&mut e, 0, 2), err::BAD_ENUM);
    b.global(1, 2.);
    b.global(63, 1.);
    assert_eq!(b.load(&mut e, 0, 2), err::BAD_HEADER);
    let max = Blob::new(64, &[63; 128]);
    assert_eq!(max.load(&mut e, 0, 3), 0);
    assert_eq!(e.status[s::APPLIED_REVISION], 3);
}
#[test]
fn malformed_blobs_never_panic() {
    let b = Blob::new(1, &[0]);
    let mut e = b.engine();
    let mut rng = 123u32;
    for i in 0..3000 {
        e.upload[..b.bytes.len()].copy_from_slice(&b.bytes);
        rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
        let offset = rng as usize % b.bytes.len();
        e.upload[offset] = (rng >> 24) as u8;
        let len = if i % 5 == 0 {
            rng as usize % b.bytes.len()
        } else {
            b.bytes.len()
        };
        e.load(len, 0, i);
    }
}
#[test]
fn swing_micro_and_fractional_timing() {
    let mut b = Blob::new(1, &[0]);
    b.f32(24, 0.25);
    b.cell(
        0,
        0,
        0,
        [36, 1, 64, 0, 255, 0, (-48i8) as u8, 0, 0, 0, 0, 0],
    );
    b.cell(
        0,
        1,
        1,
        [60, 2, 64, 0, 255, 0, (-48i8) as u8, 0, 0, 0, 0, 0],
    );
    b.cell(0, 2, 2, [60, 3, 64, 0, 255, 0, 1, 0, b'D', 1, 0, 0]);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(1);
    assert_eq!(e.status[s::TRIG_BITS_LO], 1);
    e.ack();
    advance(&mut e, 4499);
    assert_eq!(e.status[s::TRIG_BITS_LO], 0);
    e.process(1);
    assert_eq!(e.status[s::TRIG_BITS_LO], 2);
    assert_eq!(e.status[s::ROW], 0);
    e.ack();
    advance(&mut e, 3000);
    assert_eq!(e.status[s::ROW], 1);
    assert_eq!(e.status[s::ROW_START_FRAME_LO], 7500);
    advance(&mut e, 5812);
    assert_eq!(e.status[s::TRIG_BITS_LO], 0);
    e.process(1);
    assert_eq!(e.status[s::TRIG_BITS_LO], 4);
    assert_eq!(e.frame, 13314);
}
#[test]
fn event_trace() {
    let mut b = Blob::new(1, &[0]);
    b.cell(0, 0, 0, [36, 1, 64, 0, 255, 0, 0, 0, b'X', 0x22, b'G', 1]);
    b.note(0, 1, 1, 60, 2);
    let mut e = b.engine();
    e.play(0, 0);
    let mut trace = Vec::new();
    for f in 0..6100 {
        e.process(1);
        if e.status[s::TRIG_BITS_LO] != 0 {
            trace.push((f, e.status[s::TRIG_BITS_LO]));
        }
        e.ack();
    }
    assert_eq!(trace, vec![(0, 1), (2000, 1), (4000, 1), (6000, 2)]);
    println!("event_trace={trace:?}");
}
#[test]
fn hash_vectors() {
    for p in 0..3 {
        for r in 0..4 {
            println!(
                "seed=12345 pattern={p} row={r} channel=0 pass=[0,1] hash=[{},{}]",
                probability_hash(12345, p, r, 0, 0),
                probability_hash(12345, p, r, 0, 1)
            );
        }
    }
    assert_eq!(probability_hash(12345, 0, 0, 0, 0), 2435775735);
}
#[test]
fn probability_conditions_and_reserved_pass() {
    for pass in 0..100 {
        assert_eq!(decision(3, 0, 0, 0, pass, 255, 0x23), pass % 3 == 1);
        assert!(!decision(3, 0, 0, 0, pass, 0, 0));
        assert_eq!(
            decision(3, 2, 7, 1, pass, 51, 0),
            probability_hash(3, 2, 7, 1, pass) % 100 < 51
        );
    }
    let mut b = Blob::new(1, &[0]);
    b.cell(
        0,
        0,
        0,
        [36, 1, 64, 0, 255, 0x22, (-48i8) as u8, 0, 0, 0, 0, 0],
    );
    let mut e = b.engine();
    e.play(0, 63);
    advance(&mut e, 3000);
    assert_eq!(e.status[s::TRIG_BITS_LO], 0);
    e.process(1);
    assert_eq!(e.status[s::TRIG_BITS_LO], 1);
    assert_eq!(e.status[s::PASS_COUNT], 0);
    advance(&mut e, 3000);
    assert_eq!(e.status[s::PASS_COUNT], 1);
}
#[test]
fn inheritance_is_musical_and_previews_do_not_change_it() {
    let mut b = Blob::new(1, &[0]);
    b.cell(0, 0, 0, [60, 5, 64, 0, 0, 0, 48, 0, 0, 0, 0, 0]);
    b.cell(
        0,
        1,
        0,
        [48, 0, 64, 1, 255, 0, (-48i8) as u8, 0, 0, 0, 0, 0],
    );
    let mut e = b.engine();
    e.play(0, 0);
    e.preview_on(0, 60, 2, 0, 32);
    advance(&mut e, 3001);
    let held: Vec<_> = e
        .voices
        .voices
        .iter()
        .filter(|v| v.active && v.held)
        .collect();
    assert_eq!(held.len(), 3);
    assert!(held.iter().all(|v| v.hit.instrument == 5));
}
#[test]
fn chord_voicings() {
    let (n, k) = chord_notes(48, 0);
    assert_eq!(&n[..k], &[48]);
    let (n, k) = chord_notes(48, 0x71);
    assert_eq!(&n[..k], &[55, 63, 72]);
    let (n, k) = chord_notes(48, 0xc2);
    assert_eq!(&n[..k], &[48, 55, 58, 63]);
}
#[test]
fn muted_channel_throws_do_not_reach_delay() {
    let mut b = Blob::new(1, &[0]);
    b.global(8, 1.); // Isolate the delay return.
    b.global(13, 0.);
    b.channel(4, 0, 0.); // Throws must remain pre-fader.
    b.channel(4, 4, 0.);
    b.channel(4, 5, 0.);
    for row in [0, 4, 8] {
        b.cell(0, row, 4, [48, 5, 64, 3, 255, 0, 0, 0, b'T', 0, 0, 0]);
    }
    let render = |b: &Blob, blocks: &[usize]| {
        let mut e = b.engine();
        e.play(0, 0);
        let mut out = Vec::new();
        let mut block = 0;
        while e.frame < 96000 {
            let n = blocks[block % blocks.len()].min((96000 - e.frame) as usize);
            assert_eq!(e.process(n), 0);
            for i in 0..n {
                out.extend_from_slice(&[e.out_l[i], e.out_r[i]]);
            }
            block += 1;
        }
        out
    };
    let unmuted = render(&b, &[128]);
    assert!(unmuted.iter().any(|x| x.abs() > 0.001));
    assert_eq!(unmuted, render(&b, &[1, 7, 83, 127]));
    b.channel(4, 7, 1.);
    let muted = render(&b, &[128]);
    assert!(muted.iter().all(|x| *x == 0.));
    assert_eq!(muted, render(&b, &[1, 7, 83, 127]));
}

#[test]
fn block_partition_invariance() {
    let b = dense();
    let render = |blocks: &[usize]| {
        let mut e = b.engine();
        e.play(0, 0);
        let mut out = Vec::with_capacity(48000 * 8);
        let mut i = 0;
        while e.frame < 192000 {
            let n = blocks[i % blocks.len()].min(192000 - e.frame as usize);
            e.process(n);
            for j in 0..n {
                out.push(e.out_l[j].to_bits());
                out.push(e.out_r[j].to_bits());
            }
            i += 1;
        }
        out
    };
    let a = render(&[128]);
    let b = render(&[1, 127, 3, 79, 64, 11, 128, 17]);
    assert_eq!(a, b);
    assert!(a.iter().any(|&x| f32::from_bits(x).abs() > 0.01));
}
#[test]
fn feedback_60_seconds_finite_and_bounded() {
    let mut b = dense();
    b.global(2, 1.1);
    b.global(10, 0.99);
    let mut e = b.engine();
    e.play(0, 0);
    let mut peak = 0f32;
    for block in 0..22500 {
        if block == 3750 {
            e.stop();
        }
        e.process(128);
        for x in e.out_l.iter().chain(e.out_r.iter()) {
            assert!(x.is_finite() && x.abs() <= 1.);
            peak = peak.max(x.abs());
        }
    }
    assert_eq!(e.status[s::ERROR_FLAGS] & s::FLAG_NON_FINITE_OUTPUT, 0);
    assert!(peak > 0.01);
    println!("60s feedback peak={peak}");
}
#[test]
fn edit_snapshots_replace_and_param_lifetimes() {
    let mut b = Blob::new(1, &[0]);
    b.note(0, 1, 0, 36, 1);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(1);
    e.params.command(0, b'S', 255);
    e.set_live(260, 0.4);
    b.note(0, 1, 0, 0, 0);
    b.note(0, 2, 1, 60, 2);
    b.channel(0, 4, 0.1);
    assert_eq!(b.load(&mut e, 0, 2), 0);
    assert!(e.params.channel[0][4].seq.is_nan());
    assert_eq!(e.params.channel[0][4].target, 0.4);
    advance(&mut e, 6000);
    assert_eq!(e.status[s::TRIG_BITS_LO] & 1, 1);
    e.set_live(260, f32::NAN);
    assert_eq!(e.params.channel[0][4].target, 0.1);
    advance(&mut e, 6000);
    assert_eq!(e.status[s::TRIG_BITS_LO] & 2, 2);
    let frame = e.frame;
    assert_eq!(b.load(&mut e, 1, 3), 0);
    assert_eq!(e.frame, frame);
    assert_eq!(e.status[s::PLAYING], 0);
    assert_eq!(e.voices.count(), 0);
    assert!(e.params.channel[0][4].live.is_nan());
}
#[test]
fn tick_slides_commands_and_independent_gates() {
    let mut b = Blob::new(1, &[0]);
    b.cell(0, 0, 0, [36, 1, 64, 0, 255, 0, 0, 0, b'X', 0x21, b'G', 2]);
    b.cell(0, 0, 1, [0, 0, 255, 0, 0, 0, 0, 0, b'L', 0x10, b'C', 0]);
    b.cell(0, 0, 2, [0, 0, 255, 0, 0, 0, 0, 0, b'C', 0, b'L', 0x10]);
    b.cell(0, 0, 3, [0, 0, 255, 0, 0, 0, 0, 0, b'F', 1, b'F', 2]);
    b.cell(0, 0, 7, [0, 0, 255, 0, 0, 0, 0, 0, b'F', 255, 0, 0]);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(1);
    assert_eq!(e.params.global[2].seq, 1.1);
    assert_eq!(e.params.channel[1][2].seq, 30.);
    assert!((e.params.channel[2][2].seq - 30. * 2f32.powf(1. / 48.)).abs() < 1e-4);
    advance(&mut e, 2000);
    let held: Vec<_> = e
        .voices
        .voices
        .iter()
        .filter(|v| v.active && v.held && v.hit.ch == 0)
        .collect();
    assert_eq!(held.len(), 1);
    assert_eq!(held[0].born, 2000);
    advance(&mut e, 1000);
    assert!(e
        .voices
        .voices
        .iter()
        .any(|v| v.active && v.held && v.born == 2000));
    advance(&mut e, 1000);
    assert!(!e
        .voices
        .voices
        .iter()
        .any(|v| v.active && v.held && v.hit.ch == 0));
}
#[test]
fn status_ack_preview_and_errors() {
    let mut e = Engine::new(48000.);
    assert_eq!(e.process(0), err::FRAMES_TOO_LARGE);
    assert_eq!(e.process(129), err::FRAMES_TOO_LARGE);
    e.preview_on(0, 36, 1, 0, 64);
    advance(&mut e, 128);
    assert!(e.status[s::TRIG_BITS_LO] > 0);
    assert!(f32::from_bits(e.status[s::MASTER_PEAK_L]) > 0.);
    e.status[s::ERROR_FLAGS] = 15;
    e.ack();
    assert_eq!(e.status[s::TRIG_BITS_LO], 0);
    assert_eq!(e.status[s::ERROR_FLAGS], 0);
    assert!(e.status[12..30].iter().all(|&x| x == 0));
    assert_eq!(e.frame, 128);
    e.preview_off(0);
    assert!(e.voices.voices.iter().all(|v| !v.held));
}
#[test]
fn default_instrument_peak_calibration() {
    let mut b = Blob::new(1, &[0]);
    b.u32(28, 1);
    b.global(c::global::MASTER_GAIN, 1.);
    b.global(c::global::MASTER_DRIVE, 0.);
    b.global(c::global::DELAY_RETURN, 0.);
    b.global(c::global::REVERB_RETURN, 0.);
    b.channel(0, c::channel::VOLUME, 1.);
    b.channel(0, c::channel::PAN, 0.);
    let mut calibrated = true;
    for (name, instrument, note, chord, target) in [
        ("kick", 1, 36, 0, -6.),
        ("sub", 4, 36, 0, -6.),
        ("stab m9", 5, 48, 3, -8.),
        ("rim", 3, 60, 0, -10.),
        ("hat", 2, 60, 0, -12.),
        ("atmos", 6, 60, 0, -18.),
    ] {
        // Fresh engine/seed per hit; measure both final output channels at 48 kHz.
        // Four seconds includes the slow atmos attack and sustained noise.
        let mut e = b.engine();
        e.preview_on(0, note, instrument, chord, 64);
        let mut peak = 0f32;
        for _ in 0..1500 {
            assert_eq!(e.process(128), 0);
            for &x in e.out_l.iter().chain(e.out_r.iter()) {
                assert!(x.is_finite());
                peak = peak.max(x.abs());
            }
        }
        let db = 20. * peak.log10();
        println!("{name}: {db:.2} dBFS (target {target:.0}, tolerance 2 dB)");
        calibrated &= (db - target).abs() <= 2.;
    }
    assert!(
        calibrated,
        "default instrument peak outside calibration tolerance"
    );
}

#[test]
fn live_zero_master_drive_reaches_exact_bypass() {
    let b = Blob::new(1, &[0]);
    for sr in [22050., 48000., 192000.] {
        let mut e = Engine::new(sr);
        assert_eq!(b.load(&mut e, 1, 1), 0);
        e.set_live(c::global::MASTER_DRIVE as u32, 1.);
        advance(&mut e, (sr * 0.03) as usize);
        assert_eq!(e.params.global[c::global::MASTER_DRIVE].value, 1.);
        e.set_live(c::global::MASTER_DRIVE as u32, 0.);
        advance(&mut e, (sr * 0.03) as usize);
        assert_eq!(
            e.params.global[c::global::MASTER_DRIVE].value.to_bits(),
            0f32.to_bits()
        );
    }
}

#[test]
fn output_trim_scales_rendered_audio_after_master_saturation() {
    let mut b = Blob::new(1, &[0]);
    b.global(c::global::DELAY_RETURN, 0.);
    b.global(c::global::REVERB_RETURN, 0.);
    for drive in [0., 0.5, 1.] {
        b.global(c::global::MASTER_DRIVE, drive);
        let render = |trim| {
            let mut blob = Blob::new(1, &[0]);
            blob.bytes.clone_from(&b.bytes);
            blob.global(c::global::OUTPUT_TRIM, trim);
            let mut e = blob.engine();
            e.preview_on(0, 36, 1, 0, 64);
            let mut out = Vec::new();
            for _ in 0..16 {
                assert_eq!(e.process(128), 0);
                out.extend(e.out_l);
                out.extend(e.out_r);
            }
            out
        };
        let reference = render(1.);
        assert!(reference.iter().any(|x| x.abs() > 0.01));
        for trim in [0., 0.5, 2.] {
            for (actual, expected) in render(trim).iter().zip(&reference) {
                assert_eq!(actual.to_bits(), (expected * trim).to_bits());
            }
        }
    }
}

#[test]
fn dense_timing_benchmark() {
    let mut b = dense();
    b.inst_param(5, 3, 0.8);
    b.inst_param(5, 4, 0.5);
    for pattern in 0..3 {
        for row in 0..64 {
            for ch in 0..8 {
                b.cell(
                    pattern,
                    row,
                    ch,
                    [45 + ch as u8, 5, 32, 4, 255, 0, 0, 0, b'X', 0x11, b'G', 3],
                );
            }
        }
    }
    let mut e = b.engine();
    e.play(0, 0);
    advance(&mut e, 48000);
    let start = std::time::Instant::now();
    let blocks = 3000;
    let mut min_voices = 32;
    for _ in 0..blocks {
        e.process(128);
        min_voices = min_voices.min(e.status[s::ACTIVE_VOICES]);
    }
    let us = start.elapsed().as_secs_f64() * 1e6 / blocks as f64;
    assert_eq!(min_voices, 32);
    println!(
        "dense song: {us:.2} us / 128 frames ({}, 48 kHz, 32 active voices throughout)",
        if cfg!(debug_assertions) {
            "debug"
        } else {
            "release"
        }
    );
}

#[test]
fn frozen_clock_edits_and_absolute_restart() {
    let mut b = Blob::new(1, &[0]);
    b.note(0, 1, 0, 36, 1);
    b.cell(
        0,
        2,
        1,
        [60, 2, 64, 0, 255, 0, (-48i8) as u8, 0, 0, 0, 0, 0],
    );
    let mut e = b.engine();
    advance(&mut e, 37);
    e.play(0, 0);
    advance(&mut e, 100);
    b.f32(20, 40.);
    b.f32(24, 0.45);
    b.bytes[14] = 16;
    b.load(&mut e, 0, 2);
    advance(&mut e, 5900);
    assert_eq!(e.status[s::ROW], 0);
    e.process(1);
    assert_eq!(e.status[s::ROW_START_FRAME_LO], 6037);
    assert_eq!(e.status[s::TRIG_BITS_LO], 3); // row 2's early event clamps to its scheduling instant
    advance(&mut e, 5999);
    assert_eq!(e.status[s::ROW], 1);
    e.process(1);
    assert_eq!(e.status[s::ROW_START_FRAME_LO], 12037);
    assert_eq!(e.status[s::ROW], 2);
    let origin = e.frame;
    e.stop();
    e.play(0, 12);
    e.process(1);
    assert_eq!(e.status[s::ROW_START_FRAME_LO], origin as u32);
    assert_eq!(e.status[s::PASS_COUNT], 0);
}
#[test]
fn overflow_is_bounded_and_voice_stealing_releases_oldest() {
    let mut b = Blob::new(1, &[0]);
    for row in 0..3 {
        for ch in 0..8 {
            b.cell(
                0,
                row,
                ch,
                [48, 5, 64, 4, 255, 0, 0, 0, b'X', 0xff, b'G', 255],
            );
        }
    }
    let mut e = b.engine();
    e.play(0, 0);
    assert_ne!(e.status[s::ERROR_FLAGS] & s::FLAG_EVENT_OVERFLOW, 0);
    e.process(1);
    assert_eq!(e.voices.count(), 32);
    assert_ne!(e.status[s::ERROR_FLAGS] & s::FLAG_VOICE_OVERFLOW, 0);
    for _ in 0..100 {
        e.preview_on(0, 48, 5, 4, 64);
    }
    advance(&mut e, 128);
    assert!(e
        .out_l
        .iter()
        .chain(e.out_r.iter())
        .all(|x| x.is_finite() && x.abs() <= 1.));
}
#[test]
fn looping_atmos_bed_has_no_level_dips_and_note_off_releases() {
    let mut b = Blob::new(1, &[0]);
    b.global(c::global::DELAY_RETURN, 0.);
    b.global(c::global::REVERB_RETURN, 0.);
    // Measure the stationary noise bed, excluding random crackle transients.
    b.inst_param(6, c::inst_atmos::CRACKLE, 0.);
    b.note(0, 0, 0, 60, 6);
    let mut e = b.engine();
    e.set_loop(true);
    e.play(0, 0);
    let mut levels = Vec::new();
    // 250 ms RMS windows over 18 seconds: retriggers at 8 and 16 seconds,
    // with the default 1.5 s attack and 3 s release.
    for window in 0..72 {
        let mut energy = 0.;
        let end = e.frame + 12000;
        while e.frame < end {
            let n = 128.min((end - e.frame) as usize);
            assert_eq!(e.process(n), 0);
            for i in 0..n {
                energy += f64::from(e.out_l[i]).powi(2) + f64::from(e.out_r[i]).powi(2);
            }
        }
        if window >= 6 {
            levels.push(energy / 24000.);
        }
    }
    let reference = levels.iter().sum::<f64>() / levels.len() as f64;
    assert!(reference > 1e-8);
    for (i, energy) in levels.iter().enumerate() {
        let db = 10. * (energy / reference).log10();
        assert!(db >= -1., "noise bed dipped {db:.2} dB in window {}", i + 6);
    }
    assert_eq!(e.voices.count(), 1);
    assert_eq!(e.voices.voices[0].born, 0);

    // Edit an unscheduled row to send a real tracker note-off at 18.5 s.
    b.note(0, 20, 0, 254, 0);
    assert_eq!(b.load(&mut e, 0, 2), 0);
    advance(&mut e, 24001);
    assert_eq!(e.voices.count(), 1);
    assert!(!e.voices.voices[0].held);
    advance(&mut e, 244800);
    assert_eq!(e.voices.count(), 0);
    assert!(e.out_l.iter().chain(e.out_r.iter()).all(|x| x.abs() < 1e-6));
}

#[test]
fn atmos_volume_changes_are_bit_identical_across_block_partitions() {
    let b = Blob::new(1, &[0]);
    let render = |blocks: &[usize]| {
        let mut e = b.engine();
        let mut out = Vec::new();
        let mut block = 0;
        for (volume, end) in [
            (64, 17003),
            (32, 17501),
            (0, 21111),
            (255, 26000),
            (64, 30000),
        ] {
            e.preview_on(0, 60, 6, 0, volume);
            assert_eq!(e.voices.count(), 1);
            while e.frame < end {
                let n = blocks[block % blocks.len()].min((end - e.frame) as usize);
                assert_eq!(e.process(n), 0);
                for i in 0..n {
                    out.extend([e.out_l[i].to_bits(), e.out_r[i].to_bits()]);
                }
                block += 1;
            }
        }
        out
    };
    assert_eq!(render(&[128]), render(&[1, 37, 127, 3, 64]));
}

#[test]
fn sub_glides_and_preview_volume_uses_tracker_scale() {
    let mut b = Blob::new(1, &[0]);
    b.inst_param(4, 8, 0.1);
    let mut e = b.engine();
    e.preview_on(0, 36, 4, 0, 64);
    advance(&mut e, 100);
    e.preview_on(0, 43, 4, 0, 64);
    assert_eq!(e.voices.count(), 1);
    assert!(e
        .voices
        .voices
        .iter()
        .any(|v| v.active && v.born == 0 && v.hit.note == 43));
    let render = |volume| {
        let mut e = b.engine();
        e.preview_on(0, 36, 1, 0, volume);
        advance(&mut e, 128);
        e.out_l
    };
    assert_eq!(render(255), render(64));
    assert!(render(0).iter().all(|x| *x == 0.));
    let full = render(64);
    let half = render(32);
    assert!(
        half.iter().map(|x| x * x).sum::<f32>() < full.iter().map(|x| x * x).sum::<f32>() * 0.15
    );
}
#[test]
fn instrument_edit_affects_sounding_voice_immediately() {
    let mut b = Blob::new(1, &[0]);
    let mut e = b.engine();
    e.preview_on(0, 36, 4, 0, 64);
    advance(&mut e, 99);
    assert!(e.out_l.iter().any(|x| x.abs() > 0.001));
    b.inst_param(4, 0, 0.);
    b.load(&mut e, 0, 2);
    advance(&mut e, 2048);
    assert!(e.out_l.iter().all(|x| x.abs() < 1e-6));
    assert_eq!(e.voices.count(), 1);
}

#[test]
fn default_instrument_live_override_survives_play() {
    let b = Blob::new(1, &[0]);
    let mut e = b.engine();
    e.set_live(264, 5.);
    e.play(0, 0);
    e.preview_on(0, 48, 0, 2, 64);
    assert_eq!(e.voices.count(), 4);
    assert!(e
        .voices
        .voices
        .iter()
        .filter(|v| v.active)
        .all(|v| v.kind == 5));
}
#[test]
fn dynamic_controls_remain_partition_invariant() {
    let b = dense();
    let mut edited = dense();
    edited.f32(20, 97.);
    edited.f32(24, 0.4);
    edited.bytes[14] = 13;
    edited.inst_param(5, 11, 2500.);
    let render = |blocks: &[usize]| {
        let mut e = b.engine();
        let mut out = Vec::new();
        let boundaries = [0, 97, 2411, 12347, 23456, 31001, 40000, 48000];
        let mut i = 0;
        for (event, window) in boundaries.windows(2).enumerate() {
            match event {
                0 => e.play(0, 0),
                1 => {
                    e.set_live(260, 1.);
                    e.set_live(263, 1.); // Mute fade starts off the refresh grid.
                    e.set_live(c::global::OUTPUT_TRIM as u32, 0.4);
                }
                2 => {
                    edited.load(&mut e, 0, 2);
                    e.set_live(263, 0.);
                    e.set_live(c::global::MASTER_DRIVE as u32, 0.);
                }
                3 => e.preview_on(4, 62, 5, 0x63, 47),
                4 => {
                    e.preview_off(4);
                    e.set_live(260, f32::NAN);
                    e.set_live(c::global::OUTPUT_TRIM as u32, 2.);
                }
                5 => {
                    e.stop();
                    e.set_live(21, 1.);
                    e.set_live(1, 6.);
                }
                6 => {
                    e.panic();
                    e.play(1, 63);
                }
                _ => {}
            }
            while e.frame < window[1] {
                let n = blocks[i % blocks.len()].min((window[1] - e.frame) as usize);
                e.process(n);
                for j in 0..n {
                    out.push(e.out_l[j].to_bits());
                    out.push(e.out_r[j].to_bits());
                }
                i += 1;
            }
        }
        out
    };
    assert_eq!(render(&[128]), render(&[7, 83, 1, 127, 16]));
}
#[test]
fn per_sample_nonfinite_recovery() {
    let b = dense();
    let render = |blocks: &[usize]| {
        let mut e = b.engine();
        e.play(0, 0);
        advance(&mut e, 12000);
        e.params.global[0].value = f32::NAN;
        let mut out = Vec::new();
        for &n in blocks {
            e.process(n);
            out.extend_from_slice(&e.out_l[..n]);
            assert_ne!(e.status[s::ERROR_FLAGS] & s::FLAG_NON_FINITE_OUTPUT, 0);
        }
        assert!(out.iter().all(|x| *x == 0.));
        e.params.global[0].value = 0.8;
        e.process(128);
        assert!(e.out_l.iter().all(|x| x.is_finite()));
        e.out_l
    };
    assert_eq!(render(&[32]), render(&[1, 7, 24]));
}
#[test]
fn extreme_valid_voice_parameters_at_supported_rates() {
    let mut b = Blob::new(1, &[0]);
    for slot in 1..=6 {
        for p in c::instrument_specs(slot as u32).unwrap() {
            b.inst_param(slot, p.index, if p.index == 1 { p.min } else { p.max });
        }
    }
    for sr in [22050., 192000.] {
        let mut e = Engine::new(sr);
        assert_eq!(b.load(&mut e, 1, 1), 0);
        for ch in 0..8 {
            e.preview_on(ch, 127, (ch % 6) + 1, 0xf4, 64);
        }
        for _ in 0..300 {
            e.process(128);
            assert!(e
                .out_l
                .iter()
                .chain(e.out_r.iter())
                .all(|x| x.is_finite() && x.abs() <= 1.));
        }
        assert_eq!(e.status[s::ERROR_FLAGS] & s::FLAG_NON_FINITE_OUTPUT, 0);
    }
}
