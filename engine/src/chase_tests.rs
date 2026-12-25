//! The control oracle runs the real clock at every sample, independently of
//! the row-skipping implementation. Audio has a separate full-render oracle.
use super::*;
use crate::song::{Cell, Lane, SongLane, SongPoint};

pub(super) fn fixture(sr: f32, ticks: u8) -> Engine {
    let mut e = Engine::new(sr);
    let s = &mut e.songs[0];
    s.global[c::global::NOTE_CHASE] = 0.; // Legacy control-only oracle.
    s.bpm = 287.31;
    s.swing = 0.371;
    s.ticks = ticks;
    s.patterns = 2;
    s.order_len = 3;
    s.orders[..3].copy_from_slice(&[0, 1, 0]);
    for ch in 0..16 {
        s.channels[ch][8] = (ch % 6 + 1) as f32;
        for p in 0..2 {
            for r in [0, 1, 7, 21, 39, 63] {
                // Failed notes still change inheritance and both commands.
                s.cells[(p * 64 + r) * 16 + ch] = Cell([
                    if r == 1 { 0 } else { 60 },
                    ((r + ch + p) % 6 + 1) as u8,
                    48,
                    0,
                    0,
                    0,
                    0,
                    0,
                    b'C',
                    (80 + ch) as u8,
                    b'L',
                    0x12,
                ]);
            }
        }
    }
    for (slot, target) in [0, 258, 738, 739].into_iter().enumerate() {
        s.lanes[0][slot] = Lane {
            target,
            interp: 1,
            ..Lane::default()
        };
        for (r, v) in [(0, 12000), (17, 52000), (45, 2000), (61, 41000)] {
            s.lanes[0][slot].points[r] = v;
        }
    }
    // Song scope resumes at B, is masked again by the repeated A, and is
    // cancelled by channel commands until its next explicit point.
    for (slot, target) in [0, 258, 738, 739, 2, 740].into_iter().enumerate() {
        let points = [
            (0, 3000),
            (5, 22000),
            (33, 53000),
            (64, 10000),
            (141, 61000),
            (191, 7000),
        ];
        s.song_lanes[slot] = SongLane {
            target,
            interp: 1,
            count: points.len(),
            offset: slot * 6,
        };
        for (i, (position, value)) in points.into_iter().enumerate() {
            s.song_points[slot * 6 + i] = SongPoint { position, value };
        }
    }
    // Global precedence: ascending channel, fx1 before fx2, even failed notes.
    s.cells[3 * 16] = Cell([60, 2, 48, 0, 0, 0, 0, 0, b'F', 7, b'F', 31]);
    s.cells[3 * 16 + 15] = Cell([60, 6, 48, 0, 0, 0, 0, 0, b'F', 53, b'F', 87]);
    e.params.load(&e.songs[0], true);
    e
}

fn reference_at(e: &mut Engine, order: usize, row: usize) {
    e.play(0, 0);
    loop {
        e.clock();
        if e.status[st::ORDER_INDEX] == order as u32 && e.status[st::ROW] == row as u32 {
            break;
        }
        e.frame += 1;
    }
}

fn prepared(e: &mut Engine, order: usize, row: usize) {
    assert_eq!(e.play_chased(order, row, 17), 0);
    while !e.chase.ready {
        let before = e.chase.position;
        assert_eq!(e.process(128), 0);
        assert!(e.chase.position - before <= 256);
        assert!(e.out_l.iter().chain(&e.out_r).all(|&x| x.to_bits() == 0));
        assert_eq!(e.status[st::PLAYING], 0);
        assert_eq!(e.status[st::CHASE_STATE], 1);
    }
}

fn compare(a: &Engine, b: &Engine) {
    a.params.assert_control_eq(&b.params);
    assert_eq!(a.inherit, b.inherit);
    assert_eq!(a.passes, b.passes);
    assert_eq!(a.seen, b.seen);
    assert_eq!(a.tick, b.tick);
    for (a, b) in [
        (a.current.unwrap(), b.current.unwrap()),
        (a.next.unwrap(), b.next.unwrap()),
    ] {
        assert_eq!(
            (a.order, a.row, a.pattern, a.pass, a.cancel_song),
            (b.order, b.row, b.pattern, b.pass, b.cancel_song)
        );
        for (a, b) in a
            .lanes
            .iter()
            .chain(&a.song_lanes)
            .zip(b.lanes.iter().chain(&b.song_lanes))
        {
            assert_eq!(
                (
                    a.target,
                    a.interp,
                    a.explicit,
                    a.has_value,
                    a.start_row,
                    a.end_row
                ),
                (
                    b.target,
                    b.interp,
                    b.explicit,
                    b.has_value,
                    b.start_row,
                    b.end_row
                )
            );
            assert_eq!(
                [a.from.to_bits(), a.to.to_bits()],
                [b.from.to_bits(), b.to.to_bits()]
            );
        }
    }
}

#[test]
fn control_reference_points_are_bit_exact() {
    control_reference_points(0.);
}

#[test]
fn note_metadata_replay_keeps_control_reference_points_bit_exact() {
    control_reference_points(1.);
}

fn control_reference_points(note_chase: f32) {
    for sr in [22050., 48000., 192000.] {
        for ticks in [1, 16] {
            for (order, row) in [
                (0, 0),
                (0, 1),
                (0, 12),
                (0, 63),
                (1, 0),
                (1, 23),
                (2, 0),
                (2, 63),
            ] {
                let mut reference = fixture(sr, ticks);
                let mut chased = fixture(sr, ticks);
                for e in [&mut reference, &mut chased] {
                    e.set_live(c::global::NOTE_CHASE as u32, note_chase);
                    e.set_live(738, 2345.);
                    e.set_live(0, 0.73);
                }
                reference_at(&mut reference, order, row);
                prepared(&mut chased, order, row);
                chased.launch_chase();
                chased.clock(); // Reference point: controls, before any audio.
                chased.settle_chase();
                compare(&reference, &chased);
                for p in chased
                    .params
                    .global
                    .iter()
                    .chain(chased.params.channel.iter().flatten())
                {
                    assert_eq!(p.value.to_bits(), p.target.to_bits());
                }
                for e in [&mut reference, &mut chased] {
                    e.set_live(738, f32::NAN);
                    e.set_live(0, f32::NAN);
                }
                compare(&reference, &chased);
            }
        }
    }
}

#[test]
fn loop_is_ignored_in_prefix_and_only_changes_launch_lookahead() {
    for row in [0, 23, 63] {
        let mut reference = fixture(48000., 16);
        let mut chased = fixture(48000., 16);
        reference_at(&mut reference, 1, row);
        chased.set_loop(row != 63);
        prepared(&mut chased, 1, row);
        chased.set_loop(true); // A ready request uses the latest toggle.
        chased.launch_chase();
        chased.clock();
        reference.params.assert_control_eq(&chased.params);
        if row == 63 {
            assert_eq!(chased.next.unwrap().order, 1);
            assert_eq!(chased.next.unwrap().row, 0);
            assert!(chased.next.unwrap().cancel_song);
            assert_eq!(chased.passes[1], 1);
        } else {
            compare(&reference, &chased);
        }
    }
}

#[test]
fn preparation_freezes_random_lfos_voices_smoothers_and_keeps_live_writes() {
    let mut e = fixture(48000., 16);
    e.songs[0].order_len = 128;
    e.preview_on(15, 48, 5, 0, 64);
    e.process(128);
    let rng = (e.rng.0, e.upper_rng.0);
    let lfos = e.lfos;
    let voices = e.voices.count();
    let value = e.params.channel[15][2].value.to_bits();
    assert_eq!(e.play_chased(127, 63, 1), 0);
    for i in 0..32 {
        e.process(128);
        assert_eq!(e.chase.position, ((i + 1) * 256).min(8191));
        assert_eq!(e.chase.ready, i == 31);
        e.set_live(738, 3000. + i as f32);
        assert_eq!((e.rng.0, e.upper_rng.0), rng);
        assert_eq!(e.voices.count(), voices);
        assert_eq!(e.params.channel[15][2].value.to_bits(), value);
        for (a, b) in e.lfos.iter().zip(lfos) {
            assert_eq!(
                [
                    a.phase.to_bits(),
                    a.from.to_bits() as u64,
                    a.to.to_bits() as u64
                ],
                [
                    b.phase.to_bits(),
                    b.from.to_bits() as u64,
                    b.to.to_bits() as u64
                ]
            );
        }
    }
    assert!(e.chase.ready);
    e.launch_chase();
    e.clock();
    e.settle_chase();
    assert_eq!(e.params.channel[15][2].target, 3031.);
    assert_eq!(e.params.channel[15][2].value, 3031.);
    assert_eq!(e.voices.count(), 0); // All fixture notes fail probability.
    let fresh = fixture(48000., 16);
    assert_eq!((e.rng.0, e.upper_rng.0), (fresh.rng.0, fresh.upper_rng.0));
}

#[test]
fn deterministic_retrigger_audio_matches_reset_full_render_reference() {
    for sr in [22050., 48000., 192000.] {
        let make = || {
            let mut e = fixture(sr, 16);
            let s = &mut e.songs[0];
            s.bpm = 300.;
            s.swing = 0.; // Exact launch/frame translation for seed equality.
            s.global[21] = 1.; // Reset a warmed delay glide, too.
            s.global[8] = 0.7;
            for ch in 0..16 {
                s.channels[ch][9] = 0.;
                s.channels[ch][10] = 0.;
                for r in [0, 4] {
                    // Every voice retriggers, including private seeded noise.
                    s.cells[r * 16 + ch] =
                        Cell([48, (ch % 6 + 1) as u8, 48, 0, 255, 0, 0, 0, b'S', 80, 0, 0]);
                }
            }
            s.cells[15].0[10] = b'J';
            s.cells[15].0[11] = 0;
            e.params.load(&e.songs[0], true);
            e
        };
        let mut a = make();
        let mut b = make();
        a.play(0, 0);
        let destination = (sr as f64 * 0.2).ceil() as u64;
        while a.frame < destination {
            a.process((destination - a.frame).min(128) as usize);
        }
        // Reset the deliberately excluded histories without touching control
        // state or the original scheduler's destination/lookahead reservations.
        a.clear_audio();
        a.reset_random();
        a.clock();
        a.settle_chase();
        prepared(&mut b, 0, 4);
        b.frame = destination; // Seeds are explicitly absolute-frame dependent.
        b.launch_chase();
        b.clock();
        b.settle_chase();
        compare(&a, &b);
        for _ in 0..(sr * 0.3) as usize {
            let x = a.sample();
            let y = b.sample();
            assert_eq!(
                [x.0.to_bits(), x.1.to_bits()],
                [y.0.to_bits(), y.1.to_bits()]
            );
            a.frame += 1;
            b.frame += 1;
            a.clock();
            b.clock();
        }
    }
}

#[test]
fn negative_micro_notes_clamp_at_launch_and_prefix_events_are_discarded() {
    let mut e = fixture(48000., 16);
    e.songs[0].cells[15] = Cell([60, 6, 48, 0, 255, 0, 0, 0, b'X', 0xf1, b'G', 255]);
    e.songs[0].cells[16 + 15] = Cell([48, 5, 48, 0, 255, 0, (-48i8) as u8, 0, 0, 0, 0, 0]);
    prepared(&mut e, 0, 1);
    assert_eq!(e.voices.count(), 0);
    assert!(e.queue.pop_due(u64::MAX).is_none());
    e.process(1);
    assert_eq!(e.status[st::TRIG_BITS_LO], 1 << 15);
    assert_eq!(e.voices.count(), 1);
    assert_eq!(e.inherit[15], 5);
}

#[test]
fn failed_conditions_and_probabilities_keep_controls_and_match_reserved_passes() {
    for order in [0, 2] {
        let make = || {
            let mut e = fixture(48000., 16);
            e.songs[0].cells[5 * 16 + 15] =
                Cell([60, 2, 48, 0, 255, 0x22, 0, 0, b'C', 99, b'L', 0x21]);
            e.songs[0].cells[5 * 16 + 8] = Cell([60, 3, 48, 0, 50, 0, 0, 0, b'F', 17, b'F', 91]);
            e
        };
        let mut a = make();
        let mut b = make();
        reference_at(&mut a, order, 5);
        prepared(&mut b, order, 5);
        b.launch_chase();
        b.clock();
        compare(&a, &b);
        let pass = u32::from(order == 2);
        let expected = (u32::from(pass == 1) << 15)
            | (u32::from(scheduler::decision(1, 0, 5, 8, pass, 50, 0)) << 8);
        assert_eq!(b.status[st::TRIG_BITS_LO], expected);
        assert_eq!(b.inherit[15], 2);
    }
}

#[test]
fn request_captures_inheritance_defaults_and_restart_does_not_recapture() {
    let mut e = fixture(48000., 16);
    e.songs[0].cells.fill(Cell::default());
    e.set_live(744, 5.);
    e.play_chased(2, 63, 1);
    e.process(128);
    e.set_live(744, 6.);
    e.params.channel[15][8].base = 3.;
    e.restart_chase(); // Same restart invoked after a successful edit load.
    while !e.chase.ready {
        e.process(128);
    }
    e.launch_chase();
    assert_eq!(e.inherit[15], 5);
    assert_eq!(e.params.channel[15][8].target, 6.);
}

#[test]
fn monotone_prefix_snapshots_match_normal_row_searches_bit_for_bit() {
    let e = fixture(48000., 16);
    let mut cursors = scheduler::ReplayLanes::default();
    let mut start = 0.;
    for position in 0..192 {
        let a = Row::new(&e.songs[0], 48000., position / 64, position % 64, 0, start);
        let b = Row::chase(&e.songs[0], 48000., position, 0, start, &mut cursors);
        for (a, b) in a
            .lanes
            .iter()
            .chain(&a.song_lanes)
            .zip(b.lanes.iter().chain(&b.song_lanes))
        {
            assert_eq!(
                (
                    a.target,
                    a.interp,
                    a.explicit,
                    a.has_value,
                    a.start_row,
                    a.end_row
                ),
                (
                    b.target,
                    b.interp,
                    b.explicit,
                    b.has_value,
                    b.start_row,
                    b.end_row
                )
            );
            assert_eq!(
                [a.from.to_bits(), a.to.to_bits()],
                [b.from.to_bits(), b.to.to_bits()]
            );
        }
        start += a.length;
    }
}

#[test]
fn long_prefix_preserves_cumulative_rounding_after_host_frame_translation() {
    for sr in [22050., 48000., 192000.] {
        let mut e = fixture(sr, 16);
        e.songs[0].order_len = 128;
        prepared(&mut e, 127, 63);
        let mut start = 0.;
        for pos in 0..8191 {
            let r = Row::new(&e.songs[0], sr, pos / 64, pos % 64, 0, start);
            start += r.length;
        }
        let expected = Row::new(&e.songs[0], sr, 127, 63, 0, start);
        // Exercise a host clock whose f64 precision differs markedly from
        // that of the cumulative song clock. Translate only rounded frames.
        e.frame = (1u64 << 48) + 123;
        let launch = e.frame;
        e.launch_chase();
        let actual = e.current.unwrap();
        assert_eq!(actual.start.to_bits(), expected.start.to_bits());
        for tick in 0..=16 {
            let offset = tick as f64 * expected.tick;
            assert_eq!(
                actual.frame_at(offset) - launch,
                expected.frame_at(offset) - expected.frame_at(0.)
            );
        }
        assert_eq!(
            e.next_row_frame - launch,
            (expected.start + expected.length).ceil() as u64 - expected.start.ceil() as u64
        );
    }
}
