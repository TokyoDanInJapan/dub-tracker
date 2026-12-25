mod common;
use common::*;
use dubtracker_engine::{
    contract::{self as c, err, status as st},
    engine::Engine,
    params::{command_value, lane_value},
    scheduler::Row,
};

fn at(e: &mut Engine, frame: u64) {
    assert!(e.frame <= frame);
    advance(e, (frame + 1 - e.frame) as usize);
}
fn close(actual: f32, expected: f32) {
    assert!(
        (actual - expected).abs() < 0.00002 * expected.abs().max(1.),
        "{actual} != {expected}"
    );
}
fn ramp() -> Blob {
    let mut b = Blob::v2(1, &[0]);
    b.lane(0, 0, 0, 1, &[(0, 0), (4, 65534)]);
    b
}
fn command(b: &mut Blob, row: usize, ch: usize, fx: [u8; 4]) {
    b.cell(
        0,
        row,
        ch,
        [0, 0, 255, 0, 0, 0x22, 0, 0, fx[0], fx[1], fx[2], fx[3]],
    );
}

#[test]
fn v1_v2_exact_lengths_maximum_and_reused_banks() {
    let mut e = ramp().engine();
    let max = Blob::v2(64, &[63; 128]);
    assert_eq!(max.bytes.len(), 466496);
    assert_eq!(max.load(&mut e, 0, 2), 0);
    let v1 = Blob::new(1, &[0]);
    // Both banks previously held v2. Both must be entirely cleared on v1 reuse.
    for revision in 3..5 {
        assert_eq!(v1.load(&mut e, 0, revision), 0);
        assert!(e.songs[e.active]
            .lanes
            .iter()
            .flatten()
            .all(|l| l.target == 65535 && l.interp == 0 && l.points == [65535; 64]));
    }
    for mut b in [Blob::v2(1, &[0]), Blob::new(1, &[0])] {
        let original = b.bytes.clone();
        b.bytes.push(0);
        b.u32(8, b.bytes.len() as u32);
        assert_eq!(b.load(&mut e, 0, 99), err::BAD_LENGTH);
        b.bytes = original.clone();
        b.bytes.pop();
        b.u32(8, b.bytes.len() as u32);
        assert_eq!(b.load(&mut e, 0, 99), err::BAD_LENGTH);
        b.bytes = original.clone();
        b.u32(8, b.bytes.len() as u32 - 1);
        assert_eq!(b.load(&mut e, 0, 99), err::BAD_LENGTH);
        b.bytes = original;
        b.u16(4, if b.bytes[4] == 1 { 2 } else { 1 });
        assert_eq!(b.load(&mut e, 0, 99), err::BAD_LENGTH);
    }
}

#[test]
fn lane_validation_all_targets_interpolations_and_unused_fields() {
    let mut e = Blob::v2(1, &[0]).engine();
    // Every defined global/channel param, including toggles/default instrument,
    // plus all reserved IDs and instrument IDs in the wire target space.
    for target in 0..=1100u16 {
        let spec = if target < 64 {
            c::global::SPECS.iter().find(|s| s.index == target as usize)
        } else if (256..512).contains(&target) {
            c::channel::SPECS
                .iter()
                .find(|s| s.index == (target as usize - 256) % 32)
        } else {
            None
        };
        for interp in 0..=2 {
            let allowed = spec.is_some_and(|s| {
                s.since <= 2
                    && match s.automation {
                        c::Automation::None => false,
                        c::Automation::Step => interp == 0,
                        c::Automation::Linear => interp <= 1,
                    }
            });
            let mut b = Blob::v2(1, &[0]);
            b.lane(0, 0, target, interp, &[(0, 0), (1, 32767), (63, 65534)]);
            assert_eq!(
                b.load(&mut e, 0, 2),
                if allowed { 0 } else { err::BAD_LANE },
                "target {target}, interp {interp}"
            );
        }
    }
    for (target, interp, reserved, point) in [
        (65535, 1, 0, 65535),
        (65535, 255, 0, 65535),
        (65535, 0, 1, 65535),
        (65535, 0, 0, 0),
        (65535, 0, 0, 65534),
        (0, 0, 1, 65535),
        (65534, 0, 0, 65535),
    ] {
        let mut b = Blob::v2(1, &[0]);
        b.lane(0, 7, target, interp, &[(63, point)]);
        let offset = b.lane_offset(0, 7);
        b.bytes[offset + 3] = reserved;
        assert_eq!(b.load(&mut e, 0, 3), err::BAD_LANE);
    }
    let mut b = Blob::v2(2, &[0, 1]);
    b.lane(0, 0, 0, 1, &[]); // An active empty lane is valid.
    b.lane(1, 0, 0, 1, &[]); // Same target in a different pattern is valid.
    assert_eq!(b.load(&mut e, 0, 3), 0);
    b.lane(0, 7, 0, 0, &[]); // Duplicate empty lanes still fail.
    assert_eq!(b.load(&mut e, 0, 4), err::BAD_LANE);
    b.lane(0, 7, 0, 0, &[(63, 0)]);
    assert_eq!(b.load(&mut e, 0, 4), err::BAD_LANE);
}

#[test]
fn failed_lane_load_preserves_audio_transport_and_ramps() {
    let mut good = ramp();
    good.note(0, 0, 4, 48, 5);
    let mut a = good.engine();
    let mut b = good.engine();
    a.play(0, 0);
    b.play(0, 0);
    advance(&mut a, 2000);
    advance(&mut b, 2000);
    let mut bad = ramp();
    bad.global(0, 1.8);
    bad.lane(0, 7, 1024, 0, &[]);
    for mode in [0, 1] {
        assert_eq!(bad.load(&mut a, mode, 99), err::BAD_LANE);
        assert_eq!(a.status[st::APPLIED_REVISION], 1);
        assert_eq!(a.status[st::PLAYING], 1);
        for _ in 0..100 {
            a.process(128);
            b.process(128);
            assert_eq!(a.out_l, b.out_l);
            assert_eq!(a.out_r, b.out_r);
            assert_eq!(a.params.global[0].seq, b.params.global[0].seq);
        }
    }
}

#[test]
fn point_conversion_and_step_holds_are_distinct_from_commands() {
    for s in c::global::SPECS.iter().chain(c::channel::SPECS) {
        if s.automation == c::Automation::None {
            continue;
        }
        close(lane_value(s, 0.), s.min);
        close(lane_value(s, 1.), s.max);
        let midpoint = match s.curve {
            c::Curve::Exp => (s.min * s.max).sqrt(),
            c::Curve::Enum => ((s.min + s.max) * 0.5 + 0.5).floor(),
            _ => (s.min + s.max) * 0.5,
        };
        close(lane_value(s, 0.5), midpoint);
    }
    let mut b = Blob::v2(1, &[0]);
    b.lane(0, 0, 257, 0, &[(0, 32767), (2, 65534)]);
    b.lane(0, 1, 1, 0, &[(0, 32767), (2, 65534)]);
    let mut e = b.engine();
    e.play(0, 0);
    at(&mut e, 0);
    assert_eq!(e.params.channel[0][1].seq, 0.);
    assert_eq!(e.params.global[1].seq, 4.);
    assert_eq!(e.params.global[1].value, 4.); // enums bypass smoothing
    at(&mut e, 11999);
    assert_eq!(e.params.channel[0][1].seq, 0.);
    assert_eq!(e.params.global[1].seq, 4.);
    at(&mut e, 12000);
    assert_eq!(e.params.channel[0][1].seq, 1.);
    assert_eq!(e.params.global[1].value, 7.);
    at(&mut e, 24000);
    assert_eq!(e.params.channel[0][1].seq, 1.);
    assert_eq!(command_value(&c::global::SPECS[1], 128), 7.);
}

#[test]
fn lane_targets_retain_normal_smoothing() {
    let mut b = Blob::v2(1, &[0]);
    b.lane(0, 0, 0, 0, &[(0, 0)]);
    let mut e = b.engine();
    let base = e.params.global[0].value;
    e.play(0, 0);
    at(&mut e, 0);
    assert_eq!(e.params.global[0].target, 0.);
    // A zero point is a sequenced target, not an instant audible mute.
    let alpha = 1. - (-1000f32 / (20. * 48000.)).exp();
    assert_eq!(e.params.global[0].value, base * (1. - alpha));
    assert!(e.params.global[0].value > 0.);
    at(&mut e, 10000);
    assert!(e.params.global[0].value < 0.0001);
}

#[test]
fn ramps_use_absolute_ceil_frames_fractional_rows_and_normalized_curves() {
    let mut b = Blob::v2(1, &[0]);
    b.f32(20, 137.);
    b.f32(24, 0.31);
    b.lane(0, 0, 258, 1, &[(0, 0), (4, 65534)]);
    b.lane(0, 1, 257, 1, &[(0, 0), (4, 65534)]);
    let mut e = b.engine();
    advance(&mut e, 137); // Restart at a nonzero absolute frame.
    e.play(0, 0);
    let mut start = 137.;
    for row in 0..=5 {
        let r = Row::new(&e.songs[e.active], 48000., 0, row, 0, start);
        let s = r.start.ceil() as u64;
        let end = (r.start + r.length).ceil() as u64;
        for frame in [s, (s + end) / 2, end - 1] {
            at(&mut e, frame);
            let fraction = (frame - s) as f64 / (end - s) as f64;
            let n = ((row as f64 + fraction) / 4.).min(1.);
            close(e.params.channel[0][2].seq, (30. * 600f64.powf(n)) as f32);
            close(e.params.channel[0][1].seq, (-1. + 2. * n) as f32);
        }
        start += r.length;
    }
}

#[test]
fn mid_pattern_play_does_not_chase_and_later_points_arm() {
    let b = ramp();
    let mut e = b.engine();
    e.play(0, 2);
    at(&mut e, 11999);
    assert!(e.params.global[0].seq.is_nan());
    at(&mut e, 12000); // row 4 is the first reached explicit point.
    assert_eq!(e.params.global[0].seq, 2.);
    at(&mut e, 20000);
    assert_eq!(e.params.global[0].seq, 2.);
}

#[test]
fn live_masks_ramp_stop_panic_play_and_replace_lifetimes() {
    let b = ramp();
    let mut e = b.engine();
    e.play(0, 0);
    e.set_live(0, 1.7);
    at(&mut e, 6000);
    close(e.params.global[0].seq, 0.5);
    assert_eq!(e.params.global[0].target, 1.7);
    e.set_live(0, f32::NAN);
    close(e.params.global[0].target, 0.5);
    for panic in [false, true] {
        if panic {
            e.play(0, 0);
            advance(&mut e, 1000);
        }
        if panic {
            e.panic();
        } else {
            e.stop();
        }
        let held = e.params.global[0].seq;
        advance(&mut e, 3000);
        assert_eq!(e.params.global[0].seq.to_bits(), held.to_bits());
        e.set_live(0, 1.7);
        e.play(0, 2);
        assert!(e.params.global[0].seq.is_nan());
        advance(&mut e, 1000);
        assert!(e.params.global[0].seq.is_nan());
        assert_eq!(e.params.global[0].target, 1.7);
    }
    assert_eq!(b.load(&mut e, 1, 2), 0);
    assert_eq!(e.status[st::PLAYING], 0);
    assert!(e.params.global[0].seq.is_nan());
    assert!(e.params.global[0].live.is_nan());
}

#[test]
fn repeated_endpoint_edits_preserve_frozen_rows_across_bank_swaps() {
    let mut b = ramp();
    let mut e = b.engine();
    e.play(0, 0);
    at(&mut e, 1000);
    for revision in 2..12 {
        b.lane(
            0,
            0,
            0,
            1,
            &[(0, if revision % 2 == 0 { 0 } else { 65534 }), (4, 32767)],
        );
        assert_eq!(b.load(&mut e, 0, revision), 0);
        assert_eq!(e.frame, 1001);
        assert_eq!(e.status[st::PLAYING], 1);
    }
    at(&mut e, 6000);
    close(e.params.global[0].seq, 0.5); // Frozen next row still uses both old endpoints.
    at(&mut e, 11999);
    close(e.params.global[0].seq, 2. * 11999. / 24000.);
    at(&mut e, 12000);
    close(e.params.global[0].seq, 1.5); // First unscheduled row uses both edited endpoints.
}

#[test]
fn base_edit_cancels_until_explicit_point_even_in_frozen_continuations() {
    let mut b = ramp();
    let mut e = b.engine();
    e.play(0, 0);
    at(&mut e, 1000);
    b.global(0, 1.3);
    assert_eq!(b.load(&mut e, 0, 2), 0);
    assert!(e.params.global[0].seq.is_nan());
    at(&mut e, 23999);
    assert!(e.params.global[0].seq.is_nan());
    assert_eq!(e.params.global[0].target, 1.3);
    at(&mut e, 24000);
    assert_eq!(e.params.global[0].seq, 2.);
}

#[test]
fn removing_retargeting_or_emptying_lane_holds_at_first_unscheduled_row() {
    for target in [65535, 2, 0] {
        let mut b = ramp();
        let mut e = b.engine();
        e.play(0, 0);
        at(&mut e, 1000);
        b.lane(
            0,
            0,
            target,
            0,
            if target == 2 { &[(4, 32767)] } else { &[] },
        );
        assert_eq!(b.load(&mut e, 0, 2), 0);
        at(&mut e, 11999);
        let held = e.params.global[0].seq;
        close(held, 2. * 11999. / 24000.);
        at(&mut e, 23999);
        assert_eq!(e.params.global[0].seq, held);
        assert!(e.params.global[2].seq.is_nan());
        at(&mut e, 24000);
        assert_eq!(e.params.global[0].seq, held);
        if target == 2 {
            close(e.params.global[2].seq, 0.55);
        }
    }
}

#[test]
fn removing_first_lane_preserves_compacted_ramp_across_block_partitions() {
    let mut renders = Vec::new();
    for blocks in [&[128][..], &[1, 37, 128, 64, 3, 100][..]] {
        let mut b = ramp();
        b.lane(0, 1, 257, 1, &[(0, 0), (4, 65534)]);
        b.note(0, 0, 0, 36, 1);
        let mut e = b.engine();
        e.play(0, 0);
        let mut audio = Vec::new();
        let mut block = 0;
        for frame in [1000, 11999, 12000, 15000, 23999, 24000] {
            while e.frame <= frame {
                let n = blocks[block % blocks.len()].min((frame + 1 - e.frame) as usize);
                assert_eq!(e.process(n), 0);
                audio.extend(
                    e.out_l[..n]
                        .iter()
                        .copied()
                        .zip(e.out_r[..n].iter().copied()),
                );
                block += 1;
            }
            close(e.params.channel[0][1].seq, -1. + 2. * frame as f32 / 24000.);
            close(
                e.params.global[0].seq,
                2. * frame.min(11999) as f32 / 24000.,
            );
            if frame == 1000 {
                // The web encoder compacts the surviving second lane into slot zero.
                b.lane(0, 0, 257, 1, &[(0, 0), (4, 65534)]);
                b.lane(0, 1, 65535, 0, &[]);
                assert_eq!(b.load(&mut e, 0, 2), 0);
            }
        }
        assert!(audio.iter().any(|(l, r)| l.abs().max(r.abs()) > 0.01));
        renders.push(audio);
    }
    assert_eq!(renders[0], renders[1]);
}

#[test]
fn swapping_lane_slots_preserves_target_cancellation_until_explicit_point() {
    let mut b = ramp();
    b.lane(0, 1, 257, 1, &[(0, 0), (4, 65534)]);
    command(&mut b, 1, 0, [b'P', 128, 0, 0]);
    let mut e = b.engine();
    e.play(0, 0);
    at(&mut e, 6000);
    assert_eq!(e.params.channel[0][1].seq, 0.);
    b.lane(0, 0, 257, 1, &[(0, 0), (4, 65534)]);
    b.lane(0, 1, 0, 1, &[(0, 0), (4, 65534)]);
    assert_eq!(b.load(&mut e, 0, 2), 0);
    at(&mut e, 23999);
    close(e.params.global[0].seq, 2. * 23999. / 24000.);
    assert_eq!(e.params.channel[0][1].seq, 0.);
    at(&mut e, 24000);
    assert_eq!(e.params.global[0].seq, 2.);
    assert_eq!(e.params.channel[0][1].seq, 1.);
}

#[test]
fn commands_win_in_channel_fx_order_and_cancel_until_explicit_point() {
    let mut b = Blob::v2(1, &[0]);
    b.lane(0, 0, 2, 1, &[(0, 0), (3, 65534)]);
    command(&mut b, 0, 0, [b'F', 10, b'F', 20]);
    command(&mut b, 0, 7, [b'F', 30, b'F', 40]);
    let mut e = b.engine();
    e.play(0, 0);
    at(&mut e, 17999);
    close(e.params.global[2].seq, 1.1 * 40. / 255.);
    at(&mut e, 18000);
    close(e.params.global[2].seq, 1.1);
}

#[test]
fn cutoff_points_stop_slides_and_later_slide_wins_at_tick_zero() {
    let mut b = Blob::v2(1, &[0]);
    b.lane(0, 0, 258, 1, &[(1, 32767), (3, 65534)]);
    command(&mut b, 0, 0, [b'L', 0x10, 0, 0]);
    command(&mut b, 1, 0, [b'L', 0x01, 0, 0]);
    let mut e = b.engine();
    e.play(0, 0);
    at(&mut e, 6000);
    let midpoint = (30f32 * 18000.).sqrt();
    close(e.params.channel[0][2].seq, midpoint * 2f32.powf(-1. / 48.));
    at(&mut e, 12000); // Snapshotted continuation must not restart the cancelled ramp.
    close(e.params.channel[0][2].seq, midpoint * 2f32.powf(-7. / 48.));
    at(&mut e, 18000);
    close(e.params.channel[0][2].seq, 18000.);
    assert_eq!(e.params.slides[0], 1.);
    at(&mut e, 24000);
    close(e.params.channel[0][2].seq, 18000.);

    // A C set also cancels a ramp, and C after L cancels the slide before tick zero.
    command(&mut b, 1, 0, [b'L', 0x10, b'C', 0]);
    let mut e = b.engine();
    e.play(0, 0);
    at(&mut e, 12000);
    assert_eq!(e.params.channel[0][2].seq, 30.);
    assert_eq!(e.params.slides[0], 1.);
}

#[test]
fn loops_and_pattern_boundaries_cancel_continuations_but_keep_values() {
    for looping in [false, true] {
        let mut b = Blob::v2(2, &[0, 1]);
        b.lane(0, 0, 0, 1, &[(62, 32767)]);
        b.lane(1, 0, 0, 1, &[(2, 65534)]);
        let mut e = b.engine();
        e.set_loop(looping);
        e.play(0, 62);
        at(&mut e, 12000);
        assert_eq!(e.params.global[0].seq, 1.);
        assert_eq!(e.status[st::ROW], 0);
        assert_eq!(e.status[st::PATTERN], if looping { 0 } else { 1 });
        at(&mut e, 24000);
        assert_eq!(e.params.global[0].seq, if looping { 1. } else { 2. });
    }
}

fn render_partition(blocks: &[usize]) -> (Vec<f32>, Vec<f32>) {
    let mut b = dense_lanes();
    let mut e = b.engine();
    e.play(0, 0);
    let mut left = Vec::new();
    let mut right = Vec::new();
    let mut block = 0;
    for (edit, until) in [4001, 6003, 13001, 31007, 97001, 192000]
        .into_iter()
        .enumerate()
    {
        while e.frame < until {
            let n = blocks[block % blocks.len()].min((until - e.frame) as usize);
            e.process(n);
            left.extend_from_slice(&e.out_l[..n]);
            right.extend_from_slice(&e.out_r[..n]);
            block += 1;
        }
        b.lane(
            0,
            0,
            258,
            1,
            &[(0, 5000 * edit as u16), (31, 65534), (63, 0)],
        );
        b.f32(20, 123. + edit as f32);
        assert_eq!(b.load(&mut e, 0, edit as u32 + 2), 0);
        e.set_live(258, if edit % 2 == 0 { 2000. } else { f32::NAN });
    }
    (left, right)
}
#[test]
fn eight_ramps_and_edits_are_bit_identical_across_block_partitions() {
    let a = render_partition(&[128]);
    let b = render_partition(&[1, 37, 128, 64, 3, 100]);
    assert_eq!(a, b);
    assert!(a.0.iter().any(|v| v.abs() > 0.01));
    assert!(a.0.iter().chain(&a.1).all(|v| v.is_finite()));
}

#[test]
fn eight_exponential_ramps_cpu() {
    let b = dense_lanes();
    let mut e = b.engine();
    e.play(0, 0);
    advance(&mut e, 48000);
    let start = std::time::Instant::now();
    for _ in 0..3000 {
        assert_eq!(e.process(128), 0);
    }
    let us = start.elapsed().as_secs_f64() * 1e6 / 3000.;
    println!(
        "eight exponential ramps + dense song: {us:.2} us / 128 frames ({})",
        if cfg!(debug_assertions) {
            "debug"
        } else {
            "release"
        }
    );
    assert_eq!(e.status[st::ERROR_FLAGS] & st::FLAG_NON_FINITE_OUTPUT, 0);
}
