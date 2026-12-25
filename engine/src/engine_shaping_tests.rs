use super::*;
use crate::song::Cell;
fn synced_fixture(sr: f32) -> Engine {
    let mut e = Engine::new(sr);
    let s = &mut e.songs[0];
    s.bpm = 237.13;
    s.swing = 0.371;
    s.order_len = 2;
    s.orders[1] = 0;
    for ch in 0..16 {
        s.channels[ch][20] = (ch % 8 + 1) as f32;
        s.channels[ch][12] = (ch % 3) as f32;
        s.channels[ch][11] = 4.;
        s.channels[ch][10] = 0.7;
        s.channels[ch][21] = (ch % 5) as f32 * 0.25;
    }
    e.params.load(s, true);
    e
}
fn raw(e: &mut Engine) -> [f32; 16] {
    std::array::from_fn(|ch| {
        e.synced_lfos[ch].wave_shifted(
            e.synced_beats,
            e.params.channel[ch][20].target as usize,
            e.params.channel[ch][12].target as u32,
            e.songs[e.active].seed,
            ch,
            e.params.channel[ch][21].target,
        )
    })
}
#[test]
fn synced_raw_matches_played_chased_and_private_preroll_at_fractional_swung_boundaries() {
    for sr in [22050., 48000.] {
        for destination in [1, 63, 64, 70] {
            for preroll in [0, 16] {
                let mut a = synced_fixture(sr);
                a.play(0, 0);
                // Chase promises raw waveform/hash equality, not smoothing/voice history.
                loop {
                    a.clock();
                    if a.current.as_ref().unwrap().song_position == destination {
                        break;
                    }
                    a.frame += 1;
                }
                let mut b = synced_fixture(sr);
                b.frame = 9_000_000_037;
                assert_eq!(
                    b.play_chased_preroll(destination / 64, destination % 64, 123, preroll),
                    0
                );
                let mut calls = 0;
                while !b.chase.ready {
                    b.process([1, 37, 128][calls % 3]);
                    calls += 1;
                    assert!(calls < 10000);
                }
                for _ in 0..257 {
                    a.process(1);
                    b.process(1);
                    assert_eq!(
                        a.synced_beats, b.synced_beats,
                        "{sr}, destination {destination}, P{preroll}"
                    );
                    assert_eq!(raw(&mut a), raw(&mut b));
                }
            }
        }
    }
}
#[test]
fn synced_position_swung_fraction_wraps_and_stopped_hold() {
    for pattern_loop in [false, true] {
        let mut e = synced_fixture(22050.);
        e.set_loop(pattern_loop);
        e.play(1, 63);
        let mut saw_wrap = false;
        for _ in 0..3000 {
            e.process(1);
            let r = e.current.as_ref().unwrap();
            let frame = e.audio_frame() - 1;
            let expected = (r.order as f64 * 64.
                + r.row as f64
                + (frame.wrapping_sub(r.frame_at(0.)) as f64 / r.length).clamp(0., 1.))
                / 4.;
            assert_eq!(e.synced_beats, expected);
            if r.row == 0 {
                saw_wrap = true;
                assert_eq!(r.order, usize::from(pattern_loop));
            }
        }
        assert!(saw_wrap);
        let position = e.synced_beats;
        let wave = raw(&mut e);
        e.stop();
        for _ in 0..20 {
            e.process(128);
            assert_eq!(e.synced_beats, position);
            assert_eq!(raw(&mut e), wave);
        }
    }
    let mut e = synced_fixture(48000.);
    e.process(128);
    assert_eq!(e.synced_beats, 0.);
}
#[test]
fn syncing_and_rim_body_leave_both_shared_rng_streams_unchanged() {
    let mut a = Engine::new(22050.);
    let mut b = Engine::new(22050.);
    for e in [&mut a, &mut b] {
        for ch in 0..16 {
            let p = &mut e.songs[0].channels[ch];
            p[9] = 13.7;
            p[12] = 2.;
            p[10] = 0.;
        }
        e.params.load(&e.songs[0], true);
        e.play(0, 0);
        for ch in 0..16 {
            e.preview_on(ch, 60, if ch % 2 == 0 { 3 } else { 6 }, 0, 64);
        }
    }
    b.songs[0].instruments[2].p[12] = 1.;
    for ch in 0..16 {
        b.set_live(256 + ch * 32 + 20, (ch % 8 + 1) as f32);
        b.set_live(256 + ch * 32 + 21, (ch % 5) as f32 * 0.25);
    }
    for _ in 0..600 {
        a.process(128);
        b.process(128);
        assert_eq!(a.rng.0, b.rng.0);
        assert_eq!(a.upper_rng.0, b.upper_rng.0);
        for ch in 0..16 {
            assert_eq!(a.lfos[ch].phase, b.lfos[ch].phase);
            assert_eq!(a.lfos[ch].from, b.lfos[ch].from);
            assert_eq!(a.lfos[ch].to, b.lfos[ch].to);
        }
    }
}
#[test]
fn volume_lfo_matches_synced_envelope_uses_smoothed_depth_and_leaves_detector() {
    let mut a = Engine::new(48000.);
    let mut b = Engine::new(48000.);
    for e in [&mut a, &mut b] {
        let s = &mut e.songs[0];
        s.instruments[3].p[3] = 1.;
        s.channels[0][8] = 4.;
        s.global[c::global::MASTER_DRIVE] = 0.;
        s.global[c::global::DELAY_RETURN] = 0.;
        s.global[c::global::REVERB_RETURN] = 0.;
        s.global[c::global::DUCK_SOURCE] = 0.;
        s.channels[0][6] = 0.7;
        s.channels[0][20] = 1.;
        s.channels[0][12] = 0.;
        e.params.load(s, true);
        e.play(0, 0);
        e.preview_on(0, 60, 4, 0, 64);
    }
    b.set_live(267, 4.);
    b.set_live(266, 1.);
    let mut peak_depth = 0f32;
    for _ in 0..12000 {
        a.process(1);
        b.process(1);
        let wave = b.synced_lfos[0].wave(b.synced_beats, 1, 0, b.songs[0].seed, 0);
        let depth = b.params.channel[0][10].value;
        peak_depth = peak_depth.max(depth);
        let gain = 1. - depth * (1. - wave) / 2.;
        assert!((b.out_l[0] - a.out_l[0] * gain).abs() < 1e-6);
        assert_eq!(a.duck, b.duck);
    }
    assert!(peak_depth > 0.99);
}
#[test]
fn pitch_lfo_depth_is_twelve_semitones_and_ignores_unpitched_voices() {
    let mut e = Engine::new(48000.);
    e.set_live(267, 5.);
    e.params.channel[0][10].value = 1.;
    e.set_live(266, 1.);
    e.set_live(276, 1.);
    for (beats, expected) in [(0., 1.), (0.0625, 2.), (0.1875, 0.5)] {
        e.synced_beats = beats;
        e.sample();
        assert!((e.voices.pitch_ratios[0] - expected).abs() < 1e-6);
    }
}
#[test]
fn n_schedule_probability_condition_micro_delay_ratchets_duplicate_empty_and_off() {
    let mut e = Engine::new(48000.);
    e.songs[0].swing = 0.4;
    for (note, prob, cond, micro, fx, expected_count, ticks, delay) in [
        (60, 255, 0, -12, [b'N', 0, b'D', 2], 1, 1, 2),
        (60, 255, 0, 7, [b'N', 3, b'X', 0x32], 4, 3, 0),
        (60, 255, 0, 0, [b'N', 2, b'N', 7], 1, 7, 0),
        (60, 0, 0, 0, [b'N', 2, 0, 0], 0, 2, 0),
        (60, 255, 0x22, 0, [b'N', 2, 0, 0], 0, 2, 0),
        (0, 255, 0, 0, [b'N', 2, 0, 0], 0, 2, 0),
        (254, 255, 0, 0, [b'N', 2, 0, 0], 1, 2, 0),
    ] {
        e.queue.clear();
        e.songs[0].cells[0] = Cell([
            note,
            4,
            255,
            0,
            prob,
            cond,
            micro as u8,
            0,
            fx[0],
            fx[1],
            fx[2],
            fx[3],
        ]);
        let r = Row::new(&e.songs[0], 48000., 0, 0, 0, 1000.);
        e.schedule(&r);
        // Changing the launch tempo/swing later must not change queued N durations.
        let duration = ticks as f64 * r.tick;
        let mut events = Vec::new();
        while let Some(event) = e.queue.pop_due(u64::MAX) {
            events.push(event);
        }
        assert_eq!(events.len(), expected_count);
        for (i, event) in events.iter().enumerate() {
            assert_eq!(event.hit.slide_frames, duration);
            assert_eq!(event.hit.note, note);
            assert_eq!(
                event.at,
                (r.start
                    + micro as f64 * r.straight / 96.
                    + delay as f64 * r.tick
                    + i as f64 * 2. * r.tick)
                    .ceil() as u64
            );
        }
    }
}

#[test]
fn volume_target_scales_dry_sends_and_throws_before_independent_duck_gains() {
    for routing in [0., 1.] {
        for route in 0..4 {
            let mut reference = Engine::new(22050.);
            let mut modulated = Engine::new(22050.);
            for (index, e) in [&mut reference, &mut modulated].into_iter().enumerate() {
                let s = &mut e.songs[0];
                s.instruments[3].p[0] = if index == 0 { 0.5 } else { 1. };
                s.channels[0][11] = 4.;
                s.channels[0][10] = if index == 0 { 0. } else { 0.5 };
                s.channels[0][12] = 1.;
                s.channels[0][20] = 1.; // Stopped triangle at -1: exact 0.5 gain.
                s.global[c::global::DUCK_ROUTING] = routing;
                s.global[c::global::DUCK_SOURCE] = 1.;
                s.global[c::global::MASTER_DRIVE] = 0.;
                s.channels[0][13] = 0.;
                s.channels[0][6] = 0.5;
                s.channels[0][14] = 0.4;
                s.channels[0][15] = 0.6;
                s.channels[0][16] = 0.8;
                s.channels[0][4] = if route == 1 { 0.7 } else { 0. };
                s.channels[0][5] = if route == 2 { 0.7 } else { 0. };
                s.global[c::global::DELAY_RETURN] = if route == 1 || route == 3 { 1. } else { 0. };
                s.global[c::global::REVERB_RETURN] = if route == 2 { 1. } else { 0. };
                e.params.load(s, true);
                e.trigger(Hit {
                    ch: 0,
                    note: 48,
                    instrument: 4,
                    volume: 64,
                    scale: 1.,
                    throw: if route == 3 { 0.8 } else { 0. },
                    ..Hit::default()
                });
                e.preview_on(1, 36, 1, 0, 64);
            }
            for _ in 0..180 {
                reference.process(128);
                modulated.process(128);
                assert_eq!(reference.duck, modulated.duck);
                for i in 0..128 {
                    assert!(
                        (reference.out_l[i] - modulated.out_l[i]).abs() < 2e-6,
                        "route {route}, duck {routing}"
                    );
                }
            }
        }
    }
}

#[test]
fn wrapped_row_zero_has_same_raw_phase_as_chased_row_zero() {
    for pattern_loop in [false, true] {
        let mut a = synced_fixture(48000.);
        a.set_loop(pattern_loop);
        a.play(1, 63);
        loop {
            a.clock();
            if a.current.as_ref().unwrap().row == 0 {
                break;
            }
            a.frame += 1;
        }
        let order = a.current.as_ref().unwrap().order;
        let mut b = synced_fixture(48000.);
        b.frame = 1234567;
        b.play_chased(order, 0, 77);
        while !b.chase.ready {
            b.process(37);
        }
        for _ in 0..257 {
            a.process(1);
            b.process(1);
            assert_eq!(a.synced_beats, b.synced_beats);
            assert_eq!(raw(&mut a), raw(&mut b));
        }
    }
}

#[test]
fn phase_live_target_applies_on_first_sample_and_free_shadow_is_unchanged() {
    let mut a = synced_fixture(48000.);
    let mut b = synced_fixture(48000.);
    for e in [&mut a, &mut b] {
        for ch in 0..16 {
            e.set_live(256 + ch * 32 + 20, 0.);
            e.set_live(256 + ch * 32 + 10, 1.);
        }
    }
    for offset in [0., 0.25, 1., 0.73] {
        for ch in 0..16 {
            b.set_live(256 + ch * 32 + 21, offset);
        }
        for _ in 0..100 {
            a.process(128);
            b.process(128);
            assert_eq!(a.out_l, b.out_l);
            assert_eq!((a.rng.0, a.upper_rng.0), (b.rng.0, b.upper_rng.0));
        }
    }
    for ch in 0..16 {
        b.set_live(256 + ch * 32 + 20, 1.);
        b.set_live(256 + ch * 32 + 11, 5.);
        b.set_live(256 + ch * 32 + 12, 0.);
        b.params.channel[ch as usize][10].value = 1.;
    }
    for (offset, ratio) in [(0.25, 2.), (0.75, 0.5), (0., 1.), (1., 1.)] {
        for ch in 0..16 {
            b.set_live(256 + ch * 32 + 21, offset);
        }
        b.process(1);
        for ch in 0..16 {
            assert!((b.voices.pitch_ratios[ch] - ratio).abs() < 1e-6);
        }
    }
}

#[test]
fn phase_automation_is_chased_from_pattern_and_song_lanes() {
    let make = || {
        let mut e = synced_fixture(22050.);
        e.songs[0].lanes[0][0] = crate::song::Lane {
            target: 277,
            interp: 0,
            ..crate::song::Lane::default()
        };
        e.songs[0].lanes[0][0].points[0] = 16384;
        e.songs[0].lanes[0][0].points[7] = 65534;
        e.songs[0].song_lanes[0] = crate::song::SongLane {
            target: 757,
            interp: 0,
            count: 2,
            offset: 0,
        };
        e.songs[0].song_points[0] = crate::song::SongPoint {
            position: 0,
            value: 32767,
        };
        e.songs[0].song_points[1] = crate::song::SongPoint {
            position: 7,
            value: 50000,
        };
        e
    };
    for preroll in [0, 16] {
        let mut a = make();
        a.play(0, 0);
        loop {
            a.clock();
            if a.current.as_ref().unwrap().row == 9 {
                break;
            }
            a.frame += 1;
        }
        let mut b = make();
        b.frame = 100000001;
        b.play_chased_preroll(0, 9, 7, preroll);
        while !b.chase.ready {
            b.process(37);
        }
        for _ in 0..257 {
            a.process(1);
            b.process(1);
            for ch in [0, 15] {
                assert_eq!(
                    a.params.channel[ch][21].target,
                    b.params.channel[ch][21].target
                );
            }
            assert_eq!(raw(&mut a), raw(&mut b));
        }
    }
}
