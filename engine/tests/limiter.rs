mod common;
use common::*;
use dubtracker_engine::{
    contract::{self as c, global as g, status as s},
    engine::Engine,
};

fn blob(on: bool) -> Blob {
    let mut b = dense_lanes();
    enable_mix(&mut b);
    b.global(g::LIMITER_ENABLED, f32::from(on));
    b.global(g::MASTER_DRIVE, 0.);
    b.global(g::MASTER_GAIN, 2.);
    b.global(g::OUTPUT_TRIM, 2.);
    b
}

#[test]
fn enabled_latches_only_on_successful_replace_and_ack_preserves_latency() {
    for sr in [22050., 44100., 48000., 192000.] {
        let mut e = Engine::new(sr);
        assert_eq!(e.status[s::STATUS_VERSION], 7);
        let delay = (f64::from(sr) * 0.005).ceil() as u32;
        for on in [true, false, true] {
            let b = blob(on);
            assert_eq!(b.load(&mut e, 1, 1), 0);
            let latency = if on { delay } else { 0 };
            assert_eq!(e.status[s::OUTPUT_LATENCY_FRAMES], latency);
            e.play(0, 0);
            let changed = blob(!on);
            assert_eq!(changed.load(&mut e, 0, 2), 0);
            e.set_live(g::LIMITER_ENABLED as u32, f32::from(!on));
            advance(&mut e, 1001);
            e.ack();
            assert_eq!(e.status[s::OUTPUT_LATENCY_FRAMES], latency);
            let mut bad = blob(!on);
            bad.global(g::LIMITER_RELEASE_MS, 0.);
            assert_eq!(bad.load(&mut e, 1, 3), c::err::LIMIT_EXCEEDED);
            assert_eq!(e.status[s::OUTPUT_LATENCY_FRAMES], latency);
            e.panic();
            assert_eq!(e.status[s::OUTPUT_LATENCY_FRAMES], latency);
            advance(&mut e, delay as usize * 2);
            assert!(e.out_l.iter().chain(&e.out_r).all(|x| *x == 0.));
        }
    }
}

#[test]
fn reported_delay_matches_engine_audio_and_replace_discards_buffer() {
    for sr in [22050., 44100., 48000., 192000.] {
        let mut b = Blob::v3(1, &[0]);
        b.global(g::MASTER_DRIVE, 0.);
        b.global(g::MASTER_GAIN, 0.1);
        let mut dry = Engine::new(sr);
        let mut wet = Engine::new(sr);
        assert_eq!(b.load(&mut dry, 1, 1), 0);
        b.global(g::LIMITER_ENABLED, 1.);
        assert_eq!(b.load(&mut wet, 1, 1), 0);
        let delay = wet.status[s::OUTPUT_LATENCY_FRAMES] as usize;
        dry.preview_on(0, 36, 1, 0, 64);
        wet.preview_on(0, 36, 1, 0, 64);
        let mut reference = vec![[0f32; 2]; delay];
        for i in 0..delay * 3 {
            dry.process(1);
            wet.process(1);
            reference.push([dry.out_l[0], dry.out_r[0]]);
            assert_eq!(
                [wet.out_l[0], wet.out_r[0]].map(f32::to_bits),
                reference[i].map(f32::to_bits)
            );
        }
        assert!(reference.iter().any(|x| x[0] != 0.));
        assert_eq!(b.load(&mut wet, 1, 2), 0);
        for _ in 0..delay * 2 {
            wet.process(1);
            assert_eq!([wet.out_l[0], wet.out_r[0]], [0.; 2]);
        }
    }
}

#[test]
fn reserved_limiter_group_migrates_and_partial_groups_validate() {
    for version in 1..=3 {
        let mut b = Blob::v3(1, &[0]);
        if version == 1 {
            b = Blob::new(1, &[0]);
        }
        if version == 2 {
            b = Blob::v2(1, &[0]);
        }
        for id in 46..=48 {
            b.global(id, 0.);
        }
        let mut e = b.engine();
        for mode in [0, 1, 0] {
            assert_eq!(b.load(&mut e, mode, 1), 0);
            assert_eq!(e.songs[e.active].global[46..49], [0., -1., 100.]);
        }
        b.global(46, 1.);
        if version == 3 {
            assert_eq!(b.load(&mut e, 1, 2), c::err::LIMIT_EXCEEDED);
            assert_eq!(e.status[s::OUTPUT_LATENCY_FRAMES], 0);
        } else {
            for id in 46..=48 {
                b.global(id, f32::NAN);
            }
            assert_eq!(b.load(&mut e, 1, 2), 0);
        }
    }
    for (id, value, error) in [
        (46, 0.5, c::err::BAD_ENUM),
        (47, -6.1, c::err::LIMIT_EXCEEDED),
        (48, f32::NAN, c::err::NON_FINITE_PARAM),
    ] {
        let mut b = blob(true);
        let mut e = b.engine();
        b.global(id, value);
        for mode in [0, 1] {
            assert_eq!(b.load(&mut e, mode, 9), error);
            assert_eq!(e.status[s::APPLIED_REVISION], 1);
            assert_eq!(e.status[s::OUTPUT_LATENCY_FRAMES], 240);
        }
    }
    let mut b = blob(true);
    b.lane(0, 0, 46, 0, &[(0, 0)]);
    let mut e = Engine::new(48000.);
    assert_eq!(b.load(&mut e, 1, 1), c::err::BAD_LANE);
}

fn render(blocks: &[usize], edit_enable: bool) -> Vec<u32> {
    let mut b = blob(true);
    b.lane(0, 0, 47, 1, &[(0, 0), (2, 65534), (3, 0)]);
    b.lane(0, 1, 48, 1, &[(0, 0), (3, 65534)]);
    let mut e = b.engine();
    e.play(0, 0);
    let mut output = Vec::new();
    let mut block = 0;
    for (i, end) in [997, 3001, 7019, 12000, 23003, 48000]
        .into_iter()
        .enumerate()
    {
        while e.frame < end {
            let n = blocks[block % blocks.len()].min((end - e.frame) as usize);
            block += 1;
            e.process(n);
            for j in 0..n {
                output.extend([e.out_l[j].to_bits(), e.out_r[j].to_bits()]);
            }
        }
        if edit_enable {
            b.global(46, (i % 2) as f32);
        }
        assert_eq!(b.load(&mut e, 0, i as u32 + 2), 0);
        e.set_live(46, (i % 2) as f32);
        e.set_live(47, if i % 2 == 0 { -6. } else { f32::NAN });
        e.set_live(48, if i % 2 == 0 { 20. } else { f32::NAN });
        e.set_live(35, (i % 2) as f32);
        e.ack();
        assert_eq!(e.status[s::OUTPUT_LATENCY_FRAMES], 240);
    }
    output
}

#[test]
fn deterministic_across_all_block_sizes_and_edits_keep_audio_state() {
    let reference = render(&[128], false);
    assert!(reference.iter().any(|x| f32::from_bits(*x).abs() > 0.1));
    assert_eq!(reference, render(&[128], true));
    assert_eq!(reference, render(&(1..=128).collect::<Vec<_>>(), true));
    assert_eq!(reference, render(&[1], false));
}

#[test]
fn feedback_runaway_is_bounded_after_output_trim_and_metered_after_limiter() {
    let mut b = blob(true);
    b.global(g::LIMITER_CEILING_DB, -6.);
    b.global(g::DELAY_FEEDBACK, 1.1);
    b.global(g::DELAY_DRIVE, 0.);
    b.global(g::DELAY_RETURN, 1.5);
    b.global(g::REVERB_RETURN, 1.5);
    let mut e = b.engine();
    e.play(0, 0);
    let ceiling = 10f32.powf(-6. / 20.);
    let mut peak = 0f32;
    for _ in 0..22500 {
        // 60 seconds at 48 kHz, including sustained feedback > 1.
        assert_eq!(e.process(128), 0);
        for x in e.out_l.iter().chain(&e.out_r) {
            assert!(x.is_finite() && x.abs() <= ceiling);
            peak = peak.max(x.abs());
        }
    }
    assert!(peak > ceiling * 0.99);
    assert_eq!(e.status[s::ERROR_FLAGS] & s::FLAG_NON_FINITE_OUTPUT, 0);
    assert!(f32::from_bits(e.status[s::MASTER_PEAK_L]) <= ceiling);
    assert!(f32::from_bits(e.status[s::MASTER_PEAK_R]) <= ceiling);
}
