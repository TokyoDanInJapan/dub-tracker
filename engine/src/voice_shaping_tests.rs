use super::*;
use crate::scheduler::chord_notes;
pub(super) fn hit(kind: u8) -> Hit {
    Hit {
        ch: 0,
        note: 60,
        instrument: kind,
        volume: 64,
        scale: 1.,
        group: 1,
        ..Hit::default()
    }
}
pub(super) fn advance(v: &mut Voices, song: &Song, n: usize) {
    let mut rng = Rng::new(1);
    for i in 0..n {
        v.render(song, i as u64, &mut rng, i % 16 == 0);
    }
}
#[test]
fn measured_oscillator_pitch_envelope_and_latching_ignore_e() {
    for kind in [4, 5] {
        for sr in [22050., 48000., 96000.] {
            let mut inst = Instrument::new(kind);
            let offset = if kind == 4 { 11 } else { 22 };
            inst.p[offset..offset + 4].copy_from_slice(&[0., -5., 0.09, 0.012]);
            if kind == 5 {
                inst.p[9] = 0.;
                inst.p[20] = 0.;
            }
            let mut a = Voice::new(hit(kind as u8), 60, inst, 0, sr, 0.);
            let mut b = Voice::new(
                Hit {
                    scale: 8.,
                    ..hit(kind as u8)
                },
                60,
                inst,
                0,
                sr,
                0.,
            );
            let mut rng = Rng::new(1);
            for n in 0..(sr as usize / 4) {
                let before = a.phase[0];
                let mut edited = inst;
                edited.p[offset..offset + 4].copy_from_slice(&[24., 24., 0., 2.]);
                a.sample(sr, &mut rng, n % 16 == 0, edited);
                b.sample(sr, &mut rng, n % 16 == 0, edited);
                let increment = (a.phase[0] - before).rem_euclid(1.);
                let hz = increment * sr;
                let t = n as f64 / sr as f64;
                let semis = if t <= 0.09 {
                    0.
                } else {
                    -5. + 5. * (-(t - 0.09) / 0.012).exp()
                };
                let cents = 1200. * (hz as f64 / (261.625565 * 2f64.powf(semis / 12.))).log2();
                assert!(cents.abs() < 5., "kind {kind}, {sr}, {n}: {cents} cents");
                assert_eq!(a.phase, b.phase, "E must not alter pitch envelope");
            }
        }
    }
}
#[test]
fn sub_legato_keeps_pitch_envelope_ratchet_relatches_and_n_never_restarts() {
    let mut song = Song::default();
    song.instruments[3].p[8] = 0.2;
    song.instruments[3].p[11..15].copy_from_slice(&[12., 0., 0., 0.05]);
    let mut v = Voices::new(48000.);
    v.trigger(hit(4), &song, 0);
    advance(&mut v, &song, 4800);
    let expected = {
        let mut e = v.voices[0].pitch_envelope;
        e.next()
    };
    v.trigger(Hit { note: 72, ..hit(4) }, &song, 4800);
    assert!((v.voices[0].pitch_envelope.next() - expected).abs() < 0.00001);
    v.trigger(
        Hit {
            note: 48,
            ratchet: true,
            ..hit(4)
        },
        &song,
        4801,
    );
    assert_eq!(v.voices[0].pitch_envelope.next(), 2.);
    advance(&mut v, &song, 4800);
    let before = {
        let mut e = v.voices[0].pitch_envelope;
        e.next()
    };
    v.trigger(
        Hit {
            note: 84,
            ratchet: true,
            slide_frames: 999.,
            ..hit(4)
        },
        &song,
        9601,
    );
    assert!((v.voices[0].pitch_envelope.next() - before).abs() < 0.00001);
}
#[test]
fn n_preserves_state_maps_sorted_pitch_and_allocation_and_retargets() {
    let mut song = Song::default();
    song.instruments[4].p[3] = 1.;
    let mut v = Voices::new(48000.);
    v.trigger(Hit { chord: 3, ..hit(5) }, &song, 0);
    advance(&mut v, &song, 100);
    let count = v.voices.iter().filter(|v| v.active).count();
    assert!(count >= 3);
    // Crossing current base pitches (plus ties) must override original allocation index.
    v.voices[0].note = 80.;
    v.voices[1].note = 40.;
    v.voices[2].note = 40.;
    let mut order: Vec<_> = (0..count).collect();
    order.sort_by(|&a, &b| {
        v.voices[a]
            .base_note()
            .total_cmp(&v.voices[b].base_note())
            .then(a.cmp(&b))
    });
    let old = v.voices;
    let (notes, n) = chord_notes(65, 3);
    v.trigger(
        Hit {
            note: 65,
            chord: 3,
            slide_frames: 100.5,
            volume: 32,
            scale: 8.,
            throw: 0.8,
            group: 22,
            ..hit(5)
        },
        &song,
        100,
    );
    for (i, &slot) in order.iter().enumerate() {
        let a = &v.voices[slot];
        let b = &old[slot];
        assert_eq!(a.note, notes[i] as f32);
        assert_eq!(a.phase, b.phase);
        assert_eq!(a.env, b.env);
        assert_eq!(a.filter_env, b.filter_env);
        assert_eq!(a.lp, b.lp);
        assert_eq!(a.pan, b.pan);
        assert_eq!(a.born, b.born);
        assert_eq!(a.hit.scale, b.hit.scale);
        assert_eq!(a.hit.throw, 0.8);
        assert_eq!(a.hit.group, 22);
    }
    v.gate(1);
    assert_eq!(v.voices.iter().filter(|v| v.held).count(), n);
    advance(&mut v, &song, 51);
    let from = v.voices[order[0]].base_note();
    v.trigger(
        Hit {
            note: 52,
            chord: 3,
            slide_frames: 12.,
            volume: 255,
            group: 23,
            ..hit(5)
        },
        &song,
        151,
    );
    assert_eq!(v.voices[order[0]].slide.unwrap().current, from);
    assert_eq!(v.voices[order[0]].hit.volume, 32);
    advance(&mut v, &song, 13);
    let (notes, _) = chord_notes(52, 3);
    for (i, &slot) in order.iter().enumerate() {
        assert_eq!(v.voices[slot].base_note(), notes[i] as f32);
    }
    v.gate(22);
    assert_eq!(v.voices.iter().filter(|v| v.held).count(), n);
    v.gate(23);
    assert!(v.voices.iter().all(|v| !v.held));
}
#[test]
fn n_extra_notes_start_fresh_extra_voices_release_and_volume_uses_one_pole() {
    let mut song = Song::default();
    song.instruments[4].p[3] = 1.;
    let mut v = Voices::new(48000.);
    v.trigger(hit(5), &song, 0);
    advance(&mut v, &song, 100);
    v.trigger(
        Hit {
            note: 65,
            chord: 3,
            slide_frames: 480.,
            volume: 32,
            ..hit(5)
        },
        &song,
        100,
    );
    let (_, count) = chord_notes(65, 3);
    assert_eq!(v.voices.iter().filter(|v| v.held).count(), count);
    assert_eq!(v.voices[0].born, 0);
    assert_eq!(v.voices[1].born, 100);
    advance(&mut v, &song, 960);
    let expected = 0.25 + 0.75 * (-1f32).exp();
    assert!((v.voices[0].volume_gain - expected).abs() < 0.00003);
    v.trigger(
        Hit {
            note: 48,
            slide_frames: 80.,
            volume: 255,
            ..hit(5)
        },
        &song,
        1060,
    );
    assert_eq!(v.voices.iter().filter(|v| v.held).count(), 1);
}
#[test]
fn n_eligibility_slot_preview_held_and_other_instruments() {
    for kind in [1, 2, 3, 4, 5, 6] {
        for mismatch in 0..4 {
            let mut song = Song::default();
            song.instruments[8] = Instrument::new(kind);
            let mut v = Voices::new(48000.);
            v.trigger(hit(kind as u8), &song, 0);
            advance(&mut v, &song, 100);
            let new = Hit {
                note: 72,
                slide_frames: 500.,
                instrument: if mismatch == 1 { 9 } else { kind as u8 },
                preview: mismatch == 2,
                ..hit(kind as u8)
            };
            if mismatch == 3 {
                v.release_all();
            }
            v.trigger(new, &song, 100);
            let reused = matches!(kind, 4 | 5) && mismatch == 0;
            let sounding = v.voices.iter().find(|v| v.active && v.held).unwrap();
            if reused {
                assert_eq!(sounding.born, 0);
                assert!(sounding.slide.is_some());
            } else if kind != 6 {
                assert_eq!(sounding.born, 100);
                assert!(sounding.slide.is_none());
            }
        }
    }
}
#[test]
fn n_overrides_sub_glide_reaches_exact_endpoint_and_note_off_releases() {
    let mut song = Song::default();
    song.instruments[3].p[8] = 2.;
    song.instruments[3].p[3] = 1.;
    let mut v = Voices::new(48000.);
    v.trigger(hit(4), &song, 0);
    v.trigger(
        Hit {
            note: 72,
            slide_frames: 100.,
            ..hit(4)
        },
        &song,
        0,
    );
    advance(&mut v, &song, 101);
    assert_eq!(v.voices[0].base_note(), 72.);
    assert!((v.voices[0].freq - 523.2511).abs() < 0.001);
    v.trigger(
        Hit {
            note: 254,
            slide_frames: 100.,
            ..hit(4)
        },
        &song,
        102,
    );
    assert!(!v.voices[0].held);
}
#[test]
fn rim_body_exponential_decay_reuses_draw_and_hp_ignores_note_tune() {
    for decay in [0.005, 0.12, 1.] {
        let mut inst = Instrument::new(3);
        inst.p[12] = 1.;
        inst.p[13] = decay;
        inst.p[3] = 1.;
        inst.p[1] = 0.0005;
        let mut a = Voice::new(hit(3), 60, inst, 0, 48000., 0.);
        let mut b = a;
        b.p[12] = 0.;
        let mut c = a;
        c.note = 84.;
        c.p[5] = 12.;
        c.prepare(&Instrument { p: c.p, ..inst }, 48000.);
        let mut ra = Rng::new(1);
        let mut rb = ra;
        let mut rc = ra;
        let mut reference = dsp::BodyHighPass::default();
        reference.configure(inst.p[14], 48000.);
        let mut rn = ra;
        for n in 0..6000 {
            let noise = rn.bipolar();
            let hp = reference.process(noise);
            let raw = a.sample(48000., &mut ra, false, inst)[0]
                - b.sample(48000., &mut rb, false, inst)[0];
            c.sample(48000., &mut rc, false, inst);
            let expected =
                hp * (-(n as f32) / (48000. * decay)).exp() * 0.149 * a.env * inst.p[0] * 3.05;
            assert!((raw - expected).abs() < 0.000001);
            assert_eq!(ra.0, rb.0);
            assert_eq!(ra.0, rc.0);
            assert_eq!(
                a.body_hp.process(0.).to_bits(),
                c.body_hp.process(0.).to_bits()
            );
            // Keep the independent HP in step with the diagnostic zero sample.
            reference.process(0.);
        }
    }
}
#[test]
fn pitch_lfo_scales_release_and_steal_tail_oscillators_and_caps_final_increment() {
    for kind in [1, 4, 5] {
        let mut inst = Instrument::new(kind);
        inst.p[3] = 1.;
        if kind == 1 {
            inst.p[8] = 0.;
        }
        if kind == 5 {
            inst.p[9] = 0.;
        }
        let mut a = Voice::new(hit(kind as u8), 60, inst, 0, 48000., 0.);
        let mut b = a;
        let mut ra = Rng::new(1);
        let mut rb = ra;
        a.sample(48000., &mut ra, false, inst);
        b.sample(48000., &mut rb, false, inst);
        a.release();
        b.release();
        b.pitch_ratio = 2.;
        let phase = a.phase[0];
        a.sample(48000., &mut ra, false, inst);
        b.sample(48000., &mut rb, false, inst);
        assert!((b.phase[0] - phase - 2. * (a.phase[0] - phase)).abs() < 1e-7);
        b.pitch_ratio = 10000.;
        let phase = b.phase[0];
        b.sample(48000., &mut rb, false, inst);
        assert!(((b.phase[0] - phase).rem_euclid(1.) - 0.45).abs() < 1e-6);
    }
    let mut song = Song::default();
    song.instruments[4].p[3] = 1.;
    let mut a = Voices::new(48000.);
    for i in 0..33 {
        a.trigger(
            Hit {
                ch: i % 16,
                note: 60,
                ..hit(5)
            },
            &song,
            i as u64,
        );
    }
    assert!(a.fades.iter().any(|f| f.left > 0));
    a.pitch_ratios.fill(2.);
    advance(&mut a, &song, 1);
    for f in a.fades.iter().filter(|f| f.left > 0) {
        assert_eq!(f.voice.pitch_ratio, 2.);
    }
}

#[test]
fn pitch_envelope_precedes_frequency_cap_and_glide_is_unmodulated() {
    for kind in [4, 5] {
        let mut inst = Instrument::new(kind);
        inst.p[5] = 24.;
        inst.p[3] = 1.;
        let offset = if kind == 4 { 11 } else { 22 };
        inst.p[offset] = -24.;
        inst.p[offset + 1] = -24.;
        if kind == 5 {
            inst.p[9] = 0.;
        }
        let mut v = Voice::new(hit(kind as u8), 127, inst, 0, 48000., 0.);
        let mut rng = Rng::new(1);
        v.sample(48000., &mut rng, false, inst);
        let expected = (440. * 2f32.powf((127. - 69.) / 12.) / 48000.).min(0.45);
        assert!((v.phase[0] - expected).abs() < 1e-6);
    }
}

#[test]
fn n_starts_stab_slide_from_current_tuned_pitch_after_instrument_edit() {
    let mut song = Song::default();
    song.instruments[4].p[3] = 1.;
    song.instruments[4].p[9] = 0.;
    let mut voices = Voices::new(48000.);
    voices.trigger(hit(5), &song, 0);
    advance(&mut voices, &song, 32);
    song.instruments[4].p[5] = 12.;
    advance(&mut voices, &song, 32);
    let before = voices.voices[0].phase[0];
    voices.trigger(
        Hit {
            note: 72,
            slide_frames: 100.,
            ..hit(5)
        },
        &song,
        64,
    );
    advance(&mut voices, &song, 1);
    let increment = (voices.voices[0].phase[0] - before).rem_euclid(1.);
    let expected = 440. * 2f32.powf((60. + 12. - 69.) / 12.) / 48000.;
    assert!((increment - expected).abs() < 1e-7);
}
