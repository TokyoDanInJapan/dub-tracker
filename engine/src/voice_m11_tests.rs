use super::shaping_tests::{advance, hit};
use super::*;

#[test]
fn member_identity_survives_all_voicings_and_levels_do_not_change_allocation_or_velocity() {
    for chord in 0..=255u8 {
        if chord & 15 > c::CHORDS.len() as u8 {
            continue;
        }
        let mut song = Song::default();
        for member in 0..6 {
            song.instruments[4].p[if member == 0 { 34 } else { 25 + member }] =
                -(member as f32 + 1.) * 6.;
        }
        let (members, count) = chord_members(60, chord);
        let mut voices = Voices::new(48000.);
        voices.trigger(Hit { chord, ..hit(5) }, &song, 0);
        for (i, &(pitch, member)) in members[..count].iter().enumerate() {
            let v = voices.voices[i];
            assert_eq!(v.note, pitch as f32);
            assert_eq!(v.member_gain, 10f32.powf(-(member as f32 + 1.) * 6. / 20.));
            assert_eq!(v.hit.volume, 64);
            assert_eq!(v.hit.scale, 1.);
            assert_eq!(v.velocity_filter, 0.);
            if chord & 15 != 0 {
                assert_eq!(
                    (pitch - 60).rem_euclid(12),
                    c::CHORDS[(chord & 15) as usize - 1].intervals[member].rem_euclid(12)
                );
            }
        }
    }
}
#[test]
fn member_n_ramp_is_independent_of_empty_tracker_volume_and_latches_current_patch() {
    let mut song = Song::default();
    let mut voices = Voices::new(48000.);
    voices.trigger(Hit { chord: 3, ..hit(5) }, &song, 0);
    advance(&mut voices, &song, 100);
    song.instruments[4].p[34] = -24.;
    song.instruments[4].p[26] = -12.;
    let old = voices.voices;
    voices.trigger(
        Hit {
            chord: 0x13,
            volume: 32,
            slide_frames: 1000.,
            ..hit(5)
        },
        &song,
        100,
    );
    let (members, count) = chord_members(60, 0x13);
    for (i, member) in members[..count].iter().enumerate() {
        assert_eq!(
            voices.voices[i].member_target,
            Voices::member_level(&song.instruments[4], member.1)
        );
        assert_eq!(voices.voices[i].phase, old[i].phase);
        assert_eq!(voices.voices[i].pan, old[i].pan);
    }
    advance(&mut voices, &song, 19);
    let volume = voices.voices[0].volume_gain;
    let member = voices.voices[0].member_gain;
    song.instruments[4].p[34] = -6.;
    voices.trigger(
        Hit {
            volume: 255,
            slide_frames: 1000.,
            ..hit(5)
        },
        &song,
        119,
    );
    assert_eq!(voices.voices[0].volume_gain, volume);
    assert!(voices.voices[0].slide_volume);
    assert_eq!(voices.voices[0].hit.volume, 32);
    advance(&mut voices, &song, 1);
    let alpha = 1. - (-1f32 / (0.020 * 48000.)).exp();
    assert_eq!(
        voices.voices[0].member_gain,
        member + alpha * (10f32.powf(-6. / 20.) - member)
    );
    assert_eq!(
        voices.voices[0].volume_gain,
        volume + alpha * (0.25 - volume)
    );
    // Live changes do not update a held voice's target without an N event.
    song.instruments[4].p[34] = -48.;
    advance(&mut voices, &song, 100);
    assert_eq!(voices.voices[0].member_target, 10f32.powf(-6. / 20.));
}
#[test]
fn bounce_measured_contours_latching_e_and_tail_continuity() {
    for kind in [1, 4, 5, 8] {
        for sr in [22050., 48000., 192000.] {
            let mut inst = Instrument::new(kind);
            let offset = match kind {
                1 => 13,
                4 => 15,
                5 => 31,
                _ => 26,
            };
            inst.p[offset..offset + 3].copy_from_slice(&[7., 0.073123, 0.027]);
            inst.p[3] = 1.;
            inst.p[4] = 2.;
            if kind != 1 {
                let pitch = if kind == 4 { 11 } else { 22 };
                inst.p[pitch..pitch + 4].copy_from_slice(&[12., -5., 0.019123, 0.007]);
            }
            if kind == 5 {
                inst.p[9] = 0.;
                inst.p[20] = 0.;
            }
            let mut a = Voice::new(hit(1), 48, inst, 0, sr, 0.);
            let mut b = Voice::new(
                Hit {
                    scale: 8.,
                    ..hit(1)
                },
                48,
                inst,
                0,
                sr,
                0.,
            );
            a.pitch_ratio = 1.2;
            b.pitch_ratio = 1.2;
            let mut rng = Rng::new(1);
            for n in 0..(sr as usize / 3) {
                let before = a.phase[0];
                let mut edited = inst;
                edited.p[offset] = -12.;
                a.sample(sr, &mut rng, n % 16 == 0, edited);
                b.sample(sr, &mut rng, n % 16 == 0, edited);
                let t = n as f64 / sr as f64;
                let bounce =
                    7. * (1. - (-(t - 0.073123f32 as f64).max(0.) / 0.027f32 as f64).exp());
                let sweep = if kind == 1 {
                    (inst.p[8] * a.pitch) as f64
                } else if t <= 0.019123f32 as f64 {
                    12.
                } else {
                    -5. + 17. * (-(t - 0.019123f32 as f64) / 0.007f32 as f64).exp()
                };
                let expected = 130.81278265 * 2f64.powf((sweep + bounce) / 12.) * 1.2f32 as f64;
                let measured = (a.phase[0] - before).rem_euclid(1.) as f64 * sr as f64;
                let cents = 1200. * (measured / expected).log2();
                assert!(cents.abs() < 5., "{kind}, {sr}, {n}: {cents}");
                assert_eq!(a.phase, b.phase);
                if n == sr as usize / 5 {
                    a.release();
                    b.release();
                }
            }
        }
    }
}
#[test]
fn sub_bounce_legato_ratchet_and_n_restart_rules() {
    let mut song = Song::default();
    song.instruments[3].p[8] = 0.2;
    song.instruments[3].p[15..18].copy_from_slice(&[12., 0., 0.1]);
    let mut v = Voices::new(48000.);
    v.trigger(hit(4), &song, 0);
    advance(&mut v, &song, 1234);
    let mut expected = v.voices[0].bounce;
    v.trigger(Hit { note: 62, ..hit(4) }, &song, 1234);
    assert_eq!(v.voices[0].bounce.next(), expected.next());
    let mut expected = v.voices[0].bounce;
    v.trigger(
        Hit {
            note: 64,
            slide_frames: 999.,
            ratchet: true,
            ..hit(4)
        },
        &song,
        1235,
    );
    assert_eq!(v.voices[0].bounce.next(), expected.next());
    v.trigger(
        Hit {
            note: 62,
            ratchet: true,
            ..hit(4)
        },
        &song,
        1236,
    );
    assert_eq!(v.voices[0].bounce.next(), 1.);
}
#[test]
fn membrane_n_keeps_latched_state_extra_notes_are_fresh_and_ordinary_hits_retrigger() {
    let mut song = Song::default();
    song.instruments[7] = Instrument::new(8);
    song.instruments[7].p[22] = 12.;
    song.instruments[7].p[26] = 7.;
    let mut v = Voices::new(48000.);
    v.trigger(hit(8), &song, 0);
    advance(&mut v, &song, 123);
    let old = v.voices[0];
    song.instruments[7].p[8] = 7.;
    song.instruments[7].p[22] = -12.;
    v.trigger(
        Hit {
            note: 65,
            chord: 3,
            slide_frames: 999.,
            ..hit(8)
        },
        &song,
        123,
    );
    let new = v.voices[0];
    assert_eq!(new.age, old.age);
    assert_eq!(new.phase, old.phase);
    assert_eq!(new.env, old.env);
    assert_eq!(new.p, old.p);
    let mut a = old.membrane;
    let mut b = new.membrane;
    let mut pa = old.phase;
    let mut pb = new.phase;
    assert_eq!(a.next(&mut pa, 0.01, 0.3), b.next(&mut pb, 0.01, 0.3));
    let mut a = old.bounce;
    let mut b = new.bounce;
    assert_eq!(a.next(), b.next());
    assert!(v.voices[1].active);
    assert_eq!(v.voices[1].age, 0);
    assert_eq!(v.voices[1].phase, [0.; 6]);
    assert_eq!(v.voices[1].p[8], 7.);
    advance(&mut v, &song, 10);
    v.trigger(Hit { note: 67, ..hit(8) }, &song, 133);
    assert!(!v.voices[0].held);
    assert_eq!(v.voices.iter().filter(|x| x.held && x.active).count(), 1);
}
#[test]
fn membrane_strike_uses_one_noise_draw_including_zero_strike_and_steal_tails() {
    for strike in [0., 1.] {
        let mut song = Song::default();
        song.instruments[7] = Instrument::new(8);
        song.instruments[7].p[20] = strike;
        let mut v = Voices::new(48000.);
        let mut rng = Rng::new(1);
        let mut upper = Rng::new(2);
        let samples = Samples::new(0).unwrap();
        for i in 0..64 {
            let before = (rng.0, upper.0);
            v.trigger(
                Hit {
                    ch: (i % 16) as usize,
                    ..hit(8)
                },
                &song,
                i,
            );
            assert_eq!(before, (rng.0, upper.0));
            v.render_samples_split(
                &song,
                &mut rng,
                &mut upper,
                &mut [Rng::new(1); 48],
                true,
                &samples,
            );
        }
        assert_eq!(v.count(), 32);
        assert_eq!(
            v.fades
                .iter()
                .filter(|x| x.left > 0 && x.voice.active)
                .count(),
            32
        );
        let mut expected = rng;
        let mut expected_upper = upper;
        for _ in 0..128 {
            for voice in v.voices.iter().filter(|v| v.active).chain(
                v.fades
                    .iter()
                    .filter(|f| f.left > 0 && f.voice.active)
                    .map(|f| &f.voice),
            ) {
                if voice.hit.ch < 8 {
                    expected.bipolar();
                } else {
                    expected_upper.bipolar();
                }
            }
            v.render_samples_split(
                &song,
                &mut rng,
                &mut upper,
                &mut [Rng::new(1); 48],
                true,
                &samples,
            );
            assert_eq!((rng.0, upper.0), (expected.0, expected_upper.0));
        }
    }
}
#[test]
fn membrane_no_legacy_base_clamp_and_suppressed_modes_recover_after_pitch_drop() {
    let mut inst = Instrument::new(8);
    inst.p[5] = 24.;
    inst.p[20] = 0.;
    let mut v = Voice::new(hit(8), 127, inst, 0, 22050., 0.);
    let mut rng = Rng::new(1);
    let base = 440. * 2f32.powf((127. + 24. - 69.) / 12.);
    assert!(base > 22050. * 0.45);
    assert_eq!(v.sample(22050., &mut rng, false, inst), [0.; 2]);
    assert_eq!(v.phase[0], (base / 22050.).fract());
    assert!(v.phase.iter().any(|p| *p != 0.));
    v.pitch_ratio = 0.01;
    assert!(v
        .sample(22050., &mut rng, false, inst)
        .iter()
        .any(|x| x.abs() > 0.00001));
}

#[test]
fn explicit_member_identity_and_release_steal_gain_state() {
    let (members, n) = chord_members(60, 0xd3); // First inversion, spread, drop.
    assert_eq!(
        &members[..n],
        &[(63, 1), (70, 3), (72, 0), (74, 4), (79, 2)]
    );
    let mut song = Song::default();
    song.instruments[4].p[34] = -12.;
    let mut v = Voices::new(48000.);
    v.trigger(
        Hit {
            throw: 0.7,
            ..hit(5)
        },
        &song,
        0,
    );
    advance(&mut v, &song, 100);
    song.instruments[4].p[34] = -24.;
    v.trigger(
        Hit {
            volume: 255,
            slide_frames: 1000.,
            throw: 0.8,
            ..hit(5)
        },
        &song,
        100,
    );
    let initial = v.voices[0].member_gain;
    v.release_channel(0, false);
    advance(&mut v, &song, 10);
    assert!(v.voices[0].member_gain < initial);
    let saved = v.voices[0];
    // Fill the free slots, then steal the oldest released voice.
    for i in 1..=32 {
        v.trigger(
            Hit {
                ch: i % 16,
                ..hit(5)
            },
            &song,
            100 + i as u64,
        );
    }
    let tail = v
        .fades
        .iter()
        .find(|f| f.left > 0 && f.voice.allocation == saved.allocation)
        .unwrap();
    assert_eq!(tail.voice.member_gain, saved.member_gain);
    assert_eq!(tail.voice.member_target, saved.member_target);
    assert_eq!(tail.voice.hit.throw, 0.8);
    let index = v
        .fades
        .iter()
        .position(|f| f.left > 0 && f.voice.allocation == saved.allocation)
        .unwrap();
    advance(&mut v, &song, 1);
    assert!(v.fades[index].voice.member_gain < saved.member_gain);
}

#[test]
fn membrane_trigger_cache_matches_uncached_state_after_each_parameter_edit() {
    let mut song = Song::default();
    song.instruments[7] = Instrument::new(8);
    let mut voices = Voices::new(48000.);
    for index in [0, 1, 2, 3, 4, 5].into_iter().chain(8..29) {
        let spec = c::inst_membrane::SPECS
            .iter()
            .find(|s| s.index == index)
            .unwrap();
        song.instruments[7].p[index] = spec.max;
        voices.trigger(hit(8), &song, index as u64);
        let mut actual = *voices.voices.iter().find(|v| v.active && v.held).unwrap();
        let mut expected = Voice::new(hit(8), 60, song.instruments[7], index as u64, 48000., 0.);
        let mut a = Rng::new(1);
        let mut b = a;
        for i in 0..128 {
            assert_eq!(
                actual.sample(48000., &mut a, i % 16 == 0, song.instruments[7]),
                expected.sample(48000., &mut b, i % 16 == 0, song.instruments[7]),
                "parameter {index}, sample {i}"
            );
            assert_eq!(actual.phase, expected.phase);
        }
    }
}

#[test]
fn m19_high_slot_membrane_cache_matches_uncached_parameter_edits() {
    let mut song = Song::default();
    song.version = 18;
    song.instrument_count = 64;
    song.instruments[63] = Instrument::new(8);
    let mut voices = Voices::new(48000.);
    for index in [0, 1, 2, 3, 4, 5].into_iter().chain(8..29) {
        let spec = c::inst_membrane::SPECS
            .iter()
            .find(|s| s.index == index)
            .unwrap();
        song.instruments[63].p[index] = spec.max;
        voices.trigger(hit(64), &song, index as u64);
        let mut actual = *voices.voices.iter().find(|v| v.active && v.held).unwrap();
        let mut expected = Voice::new(hit(64), 60, song.instruments[63], index as u64, 48000., 0.);
        let mut a = Rng::new(1);
        let mut b = a;
        for i in 0..128 {
            assert_eq!(
                actual.sample(48000., &mut a, i % 16 == 0, song.instruments[63]),
                expected.sample(48000., &mut b, i % 16 == 0, song.instruments[63]),
                "parameter {index}, sample {i}"
            );
            assert_eq!(actual.phase, expected.phase);
        }
    }
}
