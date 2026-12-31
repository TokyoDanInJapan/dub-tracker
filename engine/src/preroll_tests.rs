//! Independent sample-clock control replay, then a one-sample full-DSP oracle.
//! This never calls prepare_chase, init_chase, launch_chase or process.
use super::*;
use crate::song::Cell;

fn fixture(sr: f32, latency: bool) -> Engine {
    let mut e = super::chase_tests::fixture(sr, 16);
    let s = &mut e.songs[0];
    s.bpm = 223.31;
    s.global[c::global::LIMITER_ENABLED] = f32::from(latency);
    s.global[c::global::DRIVE_OVERSAMPLING] = f32::from(latency);
    s.global[c::global::GLUE_ENABLED] = 1.;
    s.global[8] = 0.8;
    s.global[13] = 0.6;
    s.global[5] = 0.3;
    s.global[6] = 0.2;
    s.instruments[4].p[c::inst_stab::PHASE_VARIATION] = 1.;
    s.instruments[4].p[c::inst_stab::DRIFT_CENTS] = 10.;
    s.instruments[4].p[c::inst_stab::DRIFT_RATE_HZ] = 2.;
    s.instruments[5].p[13] = 1.; // Shaped noise has its own frame-seeded stream.
    for ch in 0..16 {
        s.channels[ch][4] = 0.6;
        s.channels[ch][5] = 0.4;
        s.channels[ch][9] = 1.37;
        s.channels[ch][10] = 0.1;
        s.channels[ch][12] = 2.;
        for p in 0..2 {
            for r in 0..64 {
                let a = &mut s.cells[(p * 64 + r) * 16 + ch].0;
                a[0] = if (r + ch) % 4 == 0 { 48 + ch as u8 } else { 0 };
                a[1] = (ch % 6 + 1) as u8;
                a[2] = 32;
                a[4] = 255;
                a[6] = if r % 2 == 0 { (-48i8) as u8 } else { 0 };
            }
        }
    }
    e.params.load(s, true);
    e.limiter.set_enabled(latency);
    e.drive_oversampling = latency;
    e.status[st::OUTPUT_LATENCY_FRAMES] = e.limiter.latency()
        + if latency {
            c::DRIVE_OVERSAMPLING_LATENCY_FRAMES as u32
        } else {
            0
        };
    e
}

fn row_start(e: &Engine, position: usize) -> f64 {
    let mut start = 0.;
    for p in 0..position {
        let row = Row::new(&e.songs[e.active], e.sr, p / 64, p % 64, 0, start);
        start += row.length;
    }
    start
}

fn reference(mut e: Engine, start: usize) -> Engine {
    let time = row_start(&e, start);
    e.reset_inherit();
    let initial = e.inherit;
    e.play(0, 0);
    // Real controls at every sample of [0,S), including tick rounding,
    // masking and commands. No row-skipping or replay-lane cache is used.
    while e.frame < time.ceil() as u64 {
        e.clock();
        e.frame += 1;
    }
    e.clear_audio();
    e.reset_random();
    e.queue.clear();
    e.passes.fill(0);
    e.seen.fill(false);
    e.inherit = initial;
    // Rebuild only prefix reservations/inheritance; normal playback had
    // already reserved lookahead. These are independent linear scans.
    for p in 0..start {
        let pattern = e.songs[0].orders[p / 64] as usize;
        e.reserve(pattern, p % 64);
        for ch in 0..16 {
            let instrument = e.songs[0].cell(pattern, p % 64, ch).0[1];
            if instrument != 0 {
                e.inherit[ch] = instrument;
            }
        }
    }
    if start.is_multiple_of(64) {
        e.params.cancel_pattern_lanes();
    }
    e.render_frame = Some(time.ceil() as u64);
    e.status[st::CHASE_STATE] = 1;
    let pattern = e.songs[0].orders[start / 64] as usize;
    let pass = e.reserve(pattern, start % 64);
    let row = Row::new(&e.songs[0], e.sr, start / 64, start % 64, pass, time);
    e.schedule(&row);
    let next = e.successor(&row);
    e.schedule(&next);
    e.next_row_frame = next.frame_at(0.);
    e.next_tick_frame = row.frame_at(0.);
    e.current = Some(row);
    e.next = Some(next);
    e.row_started = false;
    e.tick = 0;
    e.clock();
    e.params.settle();
    e.tape
        .settle_time(e.params.global[1].target, e.songs[0].bpm);
    e
}

#[test]
fn preroll_matches_independent_sample_oracle_across_clocks_boundaries_and_latency() {
    for (case, (sr, destination, rows, block, latency)) in [
        (48000., 0usize, 16, 128, true),
        (48000., 1, 32, 1, false),
        (48000., 63, 16, 37, true),
        (96000., 64, 16, 128, true),
        (48000., 65, 32, 128, false),
        (96000., 128, 16, 37, false),
        (48000., 130, 32, 1, true),
        (96000., 191, 16, 128, true),
    ]
    .into_iter()
    .enumerate()
    {
        let start = destination.saturating_sub(rows);
        let mut a = reference(fixture(sr, latency), start);
        let mut b = fixture(sr, latency);
        b.frame = (1u64 << 40) + 37; // Unrelated host origin and coefficient grid.
        b.set_loop(true);
        assert_eq!(
            b.play_chased_preroll(destination / 64, destination % 64, 77, rows as u32),
            0
        );
        let end = row_start(&a, destination).ceil() as u64;
        let origin = a.audio_frame();
        let mut energy = 0.;
        while a.audio_frame() < end {
            a.clock();
            let (l, r) = a.sample();
            energy += l.abs() + r.abs();
            *a.render_frame.as_mut().unwrap() += 1;
        }
        if destination > 1 {
            assert!(energy > 0.1);
        }
        let mut audio_callbacks = 0;
        while !b.chase.ready && destination != 0 {
            let host = b.frame;
            let before = b.render_frame.unwrap_or(origin);
            assert_eq!(b.process(block), 0);
            assert_eq!(b.frame, host + block as u64);
            if let Some(now) = b.render_frame {
                audio_callbacks += 1;
                let budget = if audio_callbacks > 32 && sr <= 48000. {
                    256
                } else {
                    128
                };
                assert_eq!(now - before, budget.min(end - before));
                assert!(now <= end);
            }
            assert_eq!(b.status[st::PLAYING], 0);
            assert_eq!(b.status[st::CHASE_STATE], 1);
            assert_eq!(b.status[st::ACTIVE_VOICES], 0);
            assert_eq!(b.status[st::TRIG_BITS_LO], 0);
            assert!(b.status[st::CHANNEL_PEAK0..=st::MASTER_PEAK_R]
                .iter()
                .all(|&v| v == 0));
            assert!(b.out_l[..block]
                .iter()
                .chain(&b.out_r[..block])
                .all(|x| x.to_bits() == 0));
        }
        assert!(destination == 0 || b.audio_frame() == end);
        let host_launch = b.frame;
        a.status[st::CHASE_STATE] = 2;
        a.set_loop(true); // Loop applies at D, including its first lookahead.
        a.render_to_host = host_launch.wrapping_sub(end);
        if destination == start {
            Engine::position(&mut a.status, a.current.as_ref().unwrap());
            a.status[st::ROW_START_FRAME_LO] = host_launch as u32;
            a.status[st::ROW_START_FRAME_HI] = (host_launch >> 32) as u32;
        }
        let mut samples = 0;
        while samples < 4096 {
            let n = block.min(4096 - samples);
            b.process(n);
            assert_eq!(b.status[st::CHASE_STATE], 2);
            assert_eq!(b.status[st::CHASE_PREROLL_REMAINING], 0);
            assert_eq!(b.status[st::CHASE_LAUNCH_FRAME_LO], host_launch as u32);
            assert_eq!(
                b.status[st::CHASE_LAUNCH_FRAME_HI],
                (host_launch >> 32) as u32
            );
            for i in 0..n {
                a.clock();
                let (l, r) = a.sample();
                assert_eq!(
                    [l.to_bits(), r.to_bits()],
                    [b.out_l[i].to_bits(), b.out_r[i].to_bits()],
                    "case {case}, source offset {}",
                    samples + i
                );
                *a.render_frame.as_mut().unwrap() += 1;
            }
            samples += n;
        }
        a.params.assert_control_eq(&b.params);
        assert_eq!(a.inherit, b.inherit);
        assert_eq!(a.passes, b.passes);
        assert_eq!(a.seen, b.seen);
        assert_eq!(
            a.status[st::ROW_START_FRAME_LO],
            b.status[st::ROW_START_FRAME_LO]
        );
        assert_eq!(
            a.status[st::ROW_START_FRAME_HI],
            b.status[st::ROW_START_FRAME_HI]
        );
    }
}

#[test]
fn preroll_warmup_budget_restarts_and_respects_sample_rate_boundary() {
    for sr in [22050., 48000., 48001., 96000.] {
        let mut e = fixture(sr, true);
        assert_eq!(e.play_chased_preroll(1, 0, 1, 16), 0);
        // The same restart path is used by edits and sample replacements.
        for _ in 0..2 {
            let origin = row_start(&e, 48).ceil() as u64;
            assert_eq!(e.process(128), 0); // Control prefix cannot warm audio.
            assert_eq!(e.render_frame, None);
            for callback in 1..=34 {
                let before = e.render_frame.unwrap_or(origin);
                let frames = [1, 37, 128][callback % 3];
                assert_eq!(e.process(frames), 0);
                let expected = if callback <= 32 || sr > 48000. {
                    128
                } else {
                    256
                };
                assert_eq!(e.audio_frame() - before, expected);
            }
            e.restart_chase();
        }
    }
}

#[test]
fn negative_destination_note_is_already_sounding_before_launch_without_retrigger() {
    let mut e = fixture(48000., true);
    e.songs[0].cells.fill(Cell::default());
    e.songs[0].cells[16] = Cell([48, 6, 64, 0, 255, 0, (-48i8) as u8, 0, 0, 0, 0, 0]);
    e.play_chased_preroll(0, 1, 1, 16);
    while !e.chase.ready {
        e.process(128);
    }
    assert!(e.voices.count() > 0);
    assert_eq!(e.status[st::TRIG_BITS_LO], 0);
    let frame = e.audio_frame();
    e.process(1);
    assert_eq!(e.audio_frame(), frame + 1);
    assert_eq!(e.status[st::TRIG_BITS_LO], 0);
    assert_ne!(e.out_l[0].to_bits(), 0); // Warmed latency outputs pre-D audio.
}

#[test]
fn mid_block_destination_is_not_rendered_and_remaining_rows_are_exact() {
    let mut e = fixture(48000., false);
    e.play_chased_preroll(0, 3, 1, 2);
    let end = row_start(&e, 3).ceil() as u64;
    assert_ne!((end - row_start(&e, 1).ceil() as u64) % 256, 0);
    while !e.chase.ready {
        e.process(128);
        if e.chase.initialized {
            let pos =
                e.current.unwrap().song_position + usize::from(e.audio_frame() >= e.next_row_frame);
            assert_eq!(e.status[st::CHASE_PREROLL_REMAINING], (3 - pos) as u32);
        } else {
            assert_eq!(e.status[st::CHASE_PREROLL_REMAINING], 0);
        }
    }
    assert_eq!(e.audio_frame(), end);
    assert_eq!(e.current.unwrap().song_position, 2);
    assert!(e.out_l.iter().chain(&e.out_r).all(|x| x.to_bits() == 0));
    e.process(1);
    assert_eq!(e.current.unwrap().song_position, 3);
    assert_eq!(e.audio_frame(), end + 1);
}

#[test]
fn single_sample_impulse_echo_has_analytic_frame_and_level_and_is_absent_without_preroll() {
    let make = || {
        let mut e = Engine::try_new(48000., 1).unwrap();
        let s = &mut e.songs[0];
        s.bpm = 240.;
        s.swing = 0.;
        for (id, value) in [
            (0, 1.),
            (1, 1.),
            (2, 0.),
            (3, 20.),
            (4, 12000.),
            (5, 0.),
            (6, 0.),
            (7, 0.),
            (8, 1.),
            (9, 0.),
            (13, 0.),
            (16, 0.),
            (20, 0.),
            (22, 1.),
        ] {
            s.global[id] = value;
        }
        s.channels[0][0] = 0.; // The throw is pre-fader; no dry impulse escapes.
        s.instruments[0] = crate::song::Instrument::new(7);
        s.instruments[0].p[1] = 0.0005;
        s.instruments[0].p[20] = 12000.;
        s.instruments[0].p[21] = 0.;
        s.cells[0] = Cell([60, 1, 64, 0, 255, 0, 0, 0, b'T', 255, 0, 0]);
        e.params.load(s, true);
        assert_eq!(e.sample_alloc(0, 1, 1, 48000.), 0);
        e.upload[..4].copy_from_slice(&0.5f32.to_le_bytes());
        assert_eq!(e.sample_write(0, 0, 1), 0);
        assert_eq!(e.sample_commit(0), 0);
        e
    };
    let mut warm = make();
    let mut cold = make();
    warm.play_chased_preroll(0, 1, 1, 16);
    cold.play_chased(0, 1, 1);
    while !warm.chase.ready {
        warm.process(128);
    }
    while !cold.chase.ready {
        cold.process(128);
    }
    // First sampler SVF output, first attack sample, then delay HP/LP/tanh.
    // No full-engine expected PCM is used to derive either frame or level.
    let g = (std::f32::consts::PI * 12000. / 48000.).tan();
    let impulse = (g * (g * 0.5 / (1. + g * (g + 2.)))) / (0.0005 * 48000.);
    let expected =
        (dsp::coeff(12000., 48000.) * (impulse - dsp::coeff(20., 48000.) * impulse)).tanh();
    for offset in 0..3200 {
        warm.process(1);
        cold.process(1);
        assert_eq!([cold.out_l[0].to_bits(), cold.out_r[0].to_bits()], [0, 0]);
        if offset < 3000 {
            assert_eq!([warm.out_l[0].to_bits(), warm.out_r[0].to_bits()], [0, 0]);
        }
        if offset == 3000 {
            assert!(
                (warm.out_l[0] - expected).abs() < 1e-7,
                "{} != {expected}",
                warm.out_l[0]
            );
            assert_eq!(warm.out_l[0].to_bits(), warm.out_r[0].to_bits());
            assert!(expected > 0.001);
        }
    }
}

#[test]
fn live_writes_and_release_during_preroll_follow_the_normal_sample_clock() {
    let mut a = reference(fixture(48000., true), 48);
    let mut b = fixture(48000., true);
    b.play_chased_preroll(1, 0, 1, 16);
    let mut calls = 0;
    while !b.chase.ready {
        b.process(128);
        if let Some(frame) = b.render_frame {
            while a.audio_frame() < frame {
                a.clock();
                a.sample();
                *a.render_frame.as_mut().unwrap() += 1;
            }
            calls += 1;
            if calls == 3 || calls == 40 {
                let value = if calls == 3 { 3456. } else { f32::NAN };
                a.set_live(738, value);
                b.set_live(738, value);
            }
            if calls == 7 {
                a.set_live(0, 0.37);
                b.set_live(0, 0.37);
            }
        }
    }
    assert!(calls > 40);
    a.status[st::CHASE_STATE] = 2;
    a.render_to_host = b.frame.wrapping_sub(a.audio_frame());
    for _ in 0..1024 {
        a.clock();
        let (l, r) = a.sample();
        *a.render_frame.as_mut().unwrap() += 1;
        b.process(1);
        assert_eq!(
            [l.to_bits(), r.to_bits()],
            [b.out_l[0].to_bits(), b.out_r[0].to_bits()]
        );
    }
    a.params.assert_control_eq(&b.params);
    assert_eq!(b.params.global[0].target, 0.37);
    assert!(b.params.channel[15][2].live.is_nan());
}

#[test]
fn expanded_hidden_preroll_matches_always_advance_through_restart_and_late_wake() {
    for sr in [48000., 96000.] {
        for notes in [false, true] {
            let mut a = fixture(sr, true);
            let mut b = fixture(sr, true);
            b.disable_idle_skip = true;
            for e in [&mut a, &mut b] {
                // Preserve the first sixteen cells while padding each wire row.
                for row in (0..128).rev() {
                    for ch in (0..64).rev() {
                        e.songs[0].cells[row * 64 + ch] = if ch < 16 {
                            e.songs[0].cells[row * 16 + ch]
                        } else {
                            Cell::default()
                        };
                    }
                }
                e.songs[0].channel_count = 64;
                e.songs[0].wire_channels = 64;
                e.songs[0].version = 15;
                e.songs[0].global[c::global::NOTE_CHASE] = f32::from(notes);
                e.params.load(&e.songs[0], true);
                e.play_chased_preroll(0, 5, 77, 2);
            }
            let mut calls = 0;
            while a.status[st::CHASE_STATE] == 1 {
                for e in [&mut a, &mut b] {
                    if calls == 4 {
                        e.restart_chase();
                    }
                    if calls == 8 {
                        e.set_live(c::param_id::channel_param_id(63, 23).unwrap(), 713.);
                    }
                    e.process(128);
                }
                assert_eq!(a.out_l.map(f32::to_bits), b.out_l.map(f32::to_bits));
                assert_eq!(a.out_r.map(f32::to_bits), b.out_r.map(f32::to_bits));
                assert_eq!(a.status, b.status);
                calls += 1;
                assert!(calls < 1000);
            }
            for e in [&mut a, &mut b] {
                e.preview_on(63, 45, 4, 0, 40);
                e.preview_on(32, 48, 5, 4, 40);
            }
            for _ in 0..64 {
                a.process(128);
                b.process(128);
                assert_eq!(a.out_l.map(f32::to_bits), b.out_l.map(f32::to_bits));
                assert_eq!(a.out_r.map(f32::to_bits), b.out_r.map(f32::to_bits));
                assert_eq!(a.rng.0, b.rng.0);
                assert_eq!(a.upper_rng.0, b.upper_rng.0);
                assert_eq!(a.extension_rng.map(|r| r.0), b.extension_rng.map(|r| r.0));
            }
        }
    }
}
