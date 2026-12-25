mod common;
use common::Blob;
use dubtracker_engine::{
    contract::{err, status as st},
    engine::Engine,
};

fn blob(orders: usize) -> Blob {
    let mut b = Blob::v8(1, &vec![0; orders]);
    b.f32(20, 223.31);
    b.f32(24, 0.371);
    b.global(46, 1.);
    b.global(49, 1.);
    b.global(54, 1.);
    for ch in 0..16 {
        b.channel(ch, 4, 0.8);
        b.channel(ch, 5, 0.7);
        for r in [0, 1, 49, 50] {
            b.note(0, r, ch, 48, (ch % 6 + 1) as u8);
        }
    }
    b
}
fn ready(e: &mut Engine) {
    for _ in 0..5000 {
        e.process(128);
        if e.status[st::CHASE_PREROLL_REMAINING] == 0 && e.status[st::CHASE_STATE] == 1 {
            // Called only for S=0 fixtures; first call starts DSP immediately.
            return;
        }
    }
    panic!("preparation did not finish");
}
fn launch(e: &mut Engine) {
    for _ in 0..5000 {
        if e.status[st::CHASE_STATE] == 2 {
            return;
        }
        e.process(1); // Do not consume an unknown number of post-D samples.
    }
    panic!("preparation did not launch");
}

#[test]
fn every_cancellation_clears_warmed_audio_running_and_ready() {
    let b = blob(1);
    for finished in [false, true] {
        for action in 0..5 {
            let mut e = b.engine();
            e.play_chased_preroll(0, 16, 5, 16);
            if finished {
                ready(&mut e);
            } else {
                for _ in 0..8 {
                    e.process(128);
                }
            }
            assert_eq!(e.status[st::CHASE_STATE], 1);
            assert!(e.voices.count() > 0);
            match action {
                0 => e.stop(),
                1 => e.panic(),
                2 => {
                    assert_eq!(b.load(&mut e, 1, 9), 0);
                }
                3 => e.play(0, 40), // Empty destination, no inherited hidden tail.
                _ => {
                    assert_eq!(e.play_chased_preroll(0, 40, 6, 0), 0);
                }
            }
            assert_eq!(e.status[st::CHASE_PREROLL_REMAINING], 0);
            assert_eq!(e.voices.count(), 0);
            for _ in 0..64 {
                e.process(128);
                assert!(
                    e.out_l.iter().chain(&e.out_r).all(|x| x.to_bits() == 0),
                    "action {action}, ready {finished}"
                );
            }
        }
    }
}

#[test]
fn edits_clamp_recompute_window_keep_generation_and_live_and_discard_old_dsp() {
    let original = blob(128);
    let mut edit = blob(2);
    edit.f32(20, 239.97);
    edit.global(8, 0.9);
    let mut a = original.engine();
    a.play_chased_preroll(127, 63, 42, 32);
    for _ in 0..48 {
        a.process(128);
    }
    assert!(a.status[st::CHASE_PREROLL_REMAINING] > 0);
    a.set_live(738, 4321.);
    assert_eq!(edit.load(&mut a, 0, 99), 0);
    assert_eq!(a.status[st::CHASE_GENERATION], 42);
    assert_eq!(a.status[st::CHASE_ORDER_INDEX], 1);
    assert_eq!(a.status[st::CHASE_PREROLL_REMAINING], 0);
    assert_eq!(a.voices.count(), 0);
    let mut b = edit.engine();
    b.set_live(738, 4321.);
    b.play_chased_preroll(1, 63, 42, 32);
    for e in [&mut a, &mut b] {
        launch(e);
    }
    assert_eq!(a.params.channel[15][2].target, 4321.);
    for _ in 0..40 {
        a.process(37);
        b.process(37);
        assert_eq!(a.out_l[..37], b.out_l[..37]);
        assert_eq!(a.out_r[..37], b.out_r[..37]);
    }
}

#[test]
fn sample_replacement_restarts_and_failed_calls_do_not_touch_preparation() {
    let b = blob(2);
    let mut e = Engine::try_new(48000., 1024).unwrap();
    assert_eq!(b.load(&mut e, 1, 1), 0);
    e.play_chased_preroll(1, 0, 7, 16);
    for _ in 0..12 {
        e.process(128);
    }
    let before = e.status;
    assert_eq!(e.play_chased_preroll(2, 0, 8, 32), err::BAD_ORDER_REF);
    assert_eq!(e.play_chased_preroll(0, 64, 8, 32), err::BAD_CELL);
    assert_eq!(e.sample_alloc(0, 1025, 1, 48000.), err::SAMPLE_POOL_FULL);
    assert_eq!(e.sample_commit(64), err::BAD_SAMPLE);
    assert_ne!(e.load(1, 0, 2), 0);
    assert_eq!(&e.status[88..94], &before[88..94]);
    assert_eq!(e.status[95], before[95]);
    e.set_live(738, 3456.);
    assert_eq!(e.sample_alloc(0, 1024, 1, 48000.), 0);
    assert_eq!(e.voices.count(), 0);
    assert_eq!(e.status[95], 0);
    e.upload[..4096].fill(0);
    assert_eq!(e.sample_write(0, 0, 1024), 0);
    e.process(128);
    e.process(128);
    assert!(e.status[95] > 0);
    assert_eq!(e.sample_commit(0), 0);
    assert_eq!(e.status[95], 0);
    e.process(128);
    e.process(128);
    assert!(e.status[95] > 0);
    assert_eq!(e.sample_free(0), 0);
    assert_eq!(e.status[95], 0);
    assert_eq!(e.status[st::CHASE_GENERATION], 7);
    launch(&mut e);
    assert_eq!(e.params.channel[15][2].target, 3456.);
}

#[test]
fn zero_preroll_entry_points_are_byte_identical_and_top_is_immediate_with_preroll() {
    let b = blob(3);
    let mut a = b.engine();
    let mut z = b.engine();
    a.play_chased(2, 63, 1);
    z.play_chased_preroll(2, 63, 1, 0);
    for n in [1, 37, 128].into_iter().cycle().take(300) {
        a.process(n);
        z.process(n);
        assert_eq!(a.status, z.status);
        assert_eq!(a.out_l.map(f32::to_bits), z.out_l.map(f32::to_bits));
        assert_eq!(a.out_r.map(f32::to_bits), z.out_r.map(f32::to_bits));
    }
    a.play_chased_preroll(0, 0, 2, u32::MAX);
    let frame = a.frame;
    a.process(1);
    assert_eq!(a.status[st::CHASE_STATE], 2);
    assert_eq!(a.status[st::CHASE_LAUNCH_FRAME_LO], frame as u32);
    assert_eq!(a.status[st::ROW], 0);
    assert_ne!(a.status[st::TRIG_BITS_LO], 0);
}

#[test]
fn launch_is_source_time_and_listener_position_waits_for_latency() {
    let mut b = blob(1);
    b.cell(
        0,
        2,
        0,
        [48, 6, 64, 0, 255, 0, (-48i8) as u8, 0, 0, 0, 0, 0],
    );
    let mut e = b.engine();
    e.play_chased_preroll(0, 2, 123, 16);
    ready(&mut e);
    let launch = e.frame;
    let latency = e.status[st::OUTPUT_LATENCY_FRAMES] as u64;
    assert!(latency > 46);
    // The host derives heardPosition from this source-time contract. Warm
    // pre-D output is valid audio but cannot yet be recorded as destination D.
    let heard_source = |e: &Engine| {
        if e.status[st::CHASE_STATE] != 2 {
            return None;
        }
        e.frame.checked_sub(latency)?.checked_sub(launch)
    };
    assert_eq!(heard_source(&e), None);
    for elapsed in 1..=latency {
        e.process(1);
        assert_eq!(e.status[st::CHASE_LAUNCH_FRAME_LO], launch as u32);
        assert_eq!(e.status[st::ROW_START_FRAME_LO], launch as u32);
        assert_eq!(heard_source(&e), elapsed.checked_sub(latency));
        if elapsed == 1 {
            assert!(e.out_l[0] != 0. || e.out_r[0] != 0.);
        }
    }
    e.process(1);
    assert_eq!(heard_source(&e), Some(1));
}

#[test]
fn edit_after_ready_restarts_instead_of_launching_stale_tails() {
    let mut b = blob(1);
    let mut a = b.engine();
    a.play_chased_preroll(0, 16, 91, 16);
    ready(&mut a);
    b.f32(20, 179.17);
    assert_eq!(b.load(&mut a, 0, 99), 0);
    a.set_live(0, 0.37);
    a.process(128);
    assert_eq!(a.status[st::CHASE_STATE], 1);
    assert_eq!(a.status[st::CHASE_GENERATION], 91);
    assert_eq!(a.status[st::CHASE_PREROLL_REMAINING], 16);
    let mut reference = b.engine();
    reference.set_live(0, 0.37);
    reference.play_chased_preroll(0, 16, 91, 16);
    launch(&mut a);
    launch(&mut reference);
    for _ in 0..20 {
        a.process(128);
        reference.process(128);
        assert_eq!(a.out_l, reference.out_l);
        assert_eq!(a.out_r, reference.out_r);
    }
}
