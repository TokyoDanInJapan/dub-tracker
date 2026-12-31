mod common;
use common::Blob;
use dubtracker_engine::{
    contract::{err, status as st},
    engine::Engine,
};

fn until_launch(e: &mut Engine) -> usize {
    let mut calls = 0;
    while e.status[st::CHASE_STATE] == 1 {
        e.process(128);
        calls += 1;
        assert!(calls <= 33);
    }
    calls
}

#[test]
fn edit_restarts_latest_revision_clamps_and_keeps_request_defaults_and_live() {
    let mut original = Blob::v8(1, &[0; 128]);
    original.channel(15, 8, 5.);
    let mut e = original.engine();
    e.play_chased(127, 63, 42);
    for _ in 0..31 {
        e.process(128);
    }
    let mut edited = Blob::v8(1, &[0; 10]);
    edited.channel(15, 8, 6.);
    edited.global(0, 0.91);
    edited.cell(0, 62, 15, [0, 0, 255, 0, 0, 0, 0, 0, b'C', 80, b'L', 0x10]);
    e.set_live(738, 4321.);
    assert_eq!(edited.load(&mut e, 0, 99), 0);
    assert_eq!(e.status[st::CHASE_ORDER_INDEX], 9);
    assert_eq!(e.status[st::CHASE_ROW], 63);
    assert_eq!(e.status[st::CHASE_GENERATION], 42);
    assert_eq!(e.status[st::APPLIED_REVISION], 99);
    assert_eq!(until_launch(&mut e), 4); // Restarted 639 rows, then launch.
    assert_eq!(e.params.global[0].base, 0.91);
    assert_eq!(e.params.channel[15][2].target, 4321.);
    // The real process launch path must settle, rather than spending its
    // first block smoothing from the pre-request value.
    assert_eq!(e.params.channel[15][2].value, 4321.);
    e.set_live(738, f32::NAN);
    assert_eq!(
        e.params.channel[15][2].target.to_bits(),
        e.params.channel[15][2].seq.to_bits()
    );
}

#[test]
fn replace_stop_panic_and_unchased_play_cancel_even_when_ready() {
    let b = Blob::v8(1, &[0; 128]);
    for ready in [false, true] {
        for action in 0..4 {
            let mut e = b.engine();
            e.play_chased(if ready { 0 } else { 127 }, 1, 6);
            e.process(128);
            match action {
                0 => e.stop(),
                1 => e.panic(),
                2 => {
                    e.set_live(0, 1.2);
                    assert_eq!(b.load(&mut e, 1, 2), 0);
                    assert!(e.params.global[0].live.is_nan());
                }
                _ => e.play(0, 9),
            }
            for _ in 0..34 {
                e.process(128);
            }
            assert_eq!(e.status[st::CHASE_STATE], 0);
            assert_eq!(e.status[st::PLAYING], u32::from(action == 3));
            assert_eq!(e.status[st::CHASE_GENERATION], 6);
        }
    }
}

#[test]
fn rejected_loads_and_invalid_calls_leave_preparation_untouched() {
    let b = Blob::v8(1, &[0; 128]);
    let mut e = b.engine();
    e.play_chased(127, 63, 7);
    e.process(128);
    let chase = e.status[40..48].to_vec();
    for (length, mode) in [(1, 0), (b.bytes.len(), 2), (e.upload.len() + 1, 0)] {
        assert_ne!(e.load(length, mode, 88), 0);
        assert_eq!(&e.status[40..48], &chase);
    }
    assert_eq!(e.process(0), err::FRAMES_TOO_LARGE);
    assert_eq!(e.process(129), err::FRAMES_TOO_LARGE);
    assert_eq!(e.play_chased(128, 0, 8), err::BAD_ORDER_REF);
    assert_eq!(e.status[st::CHASE_GENERATION], 7);
    assert_eq!(e.play_chased(0, 64, 8), err::BAD_CELL);
    assert_eq!(until_launch(&mut e), 32); // No extra prep work or restart.
    assert_eq!(e.status[st::CHASE_ERROR] as i32, err::BAD_CELL);
    e.ack();
    assert_eq!(e.status[st::CHASE_ERROR] as i32, err::BAD_CELL);
}

#[test]
fn newer_requests_restart_ready_or_running_and_status_survives_ack() {
    let b = Blob::v8(1, &[0; 128]);
    let mut e = b.engine();
    e.play_chased(0, 1, u32::MAX);
    e.process(128); // Ready, but not launched.
    e.play_chased(127, 63, 0); // Generations are opaque, including wrap.
    e.process(128);
    e.play_chased(0, 0, 1);
    assert_eq!(e.status[st::CHASE_STATE], 1);
    assert_eq!(e.status[st::PLAYING], 0);
    assert_eq!(until_launch(&mut e), 2);
    assert_eq!(e.status[st::CHASE_LAUNCH_FRAME_LO], 384);
    let persistent = e.status[40..48].to_vec();
    e.ack();
    assert_eq!(&e.status[40..48], &persistent);
    assert_eq!(e.status[st::CHASE_PREROLL_REMAINING], 0);
    assert_eq!(e.play_chased(0, 1, 2), 0); // Launched -> preparing.
    assert_eq!(until_launch(&mut e), 2);
    assert_eq!(e.status[st::CHASE_GENERATION], 2);
}

#[test]
fn empty_prefix_launches_next_call_and_full_frame_halves_survive_ack() {
    let mut e = Blob::v8(1, &[0]).engine();
    e.frame = u32::MAX as u64 - 64;
    e.play_chased(0, 0, 23);
    e.process(128);
    assert_eq!(e.status[st::CHASE_STATE], 1);
    e.process(1);
    assert_eq!(e.status[st::CHASE_STATE], 2);
    assert_eq!(e.status[st::CHASE_LAUNCH_FRAME_LO], 63);
    assert_eq!(e.status[st::CHASE_LAUNCH_FRAME_HI], 1);
    assert_eq!(e.status[st::ROW_START_FRAME_LO], 63);
    assert_eq!(e.status[st::ROW_START_FRAME_HI], 1);
    let before = e.status;
    e.ack();
    assert_eq!(&before[40..], &e.status[40..]);
}
