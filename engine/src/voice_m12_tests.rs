use super::*;
fn hit() -> Hit {
    Hit {
        ch: 0,
        note: 60,
        instrument: 1,
        volume: 64,
        scale: 1.,
        ..Hit::default()
    }
}
#[test]
fn one_pole_formula_every_sample_and_resonance_independence() {
    let mut inst = Instrument::new(5);
    inst.p[35] = 1.;
    inst.p[3] = 1.;
    inst.p[13] = 24.;
    inst.p[14] = 0.005;
    let mut a = Voice::new(hit(), 60, inst, 0, 48000., 0.);
    let mut b = a;
    let mut resonant = inst;
    resonant.p[12] = 0.95;
    let mut rng = Rng::new(1);
    let mut rng2 = rng;
    let mut z = 0.;
    for i in 0..4096 {
        let before = a.phase;
        let env = dsp::zap(a.filter_env * a.filter_decay);
        let fc = (inst.p[11] * 2f32.powf((inst.p[13] * env + a.velocity_filter) / 12.))
            .clamp(5., 21600.);
        let coefficient = 1. - (-std::f32::consts::TAU * fc / 48000.).exp();
        let da = (a.target / a.detune / 48000.).min(0.45);
        let db = (a.target * a.detune / 48000.).min(0.45);
        let x = (dsp::oscillator((before[0] + da).fract(), da, inst.p[10], inst.p[8])
            + dsp::oscillator((before[1] + db).fract(), db, inst.p[10], inst.p[8]))
            * 0.35
            + dsp::sine((before[2] + a.target * 0.5 / 48000.).fract()) * inst.p[15] * 0.3;
        z = dsp::zap(z + coefficient * (x - z));
        let x = a.sample(48000., &mut rng, i % 16 == 0, inst);
        let y = b.sample(48000., &mut rng2, i % 16 == 0, resonant);
        assert_eq!(a.lp[0].to_bits(), z.to_bits(), "sample {i}");
        assert_eq!(x.map(f32::to_bits), y.map(f32::to_bits));
    }
}
#[test]
fn slope_latches_through_refresh_n_and_steals_but_fresh_ratchets_relatch() {
    let mut song = Song::default();
    song.instruments[0] = Instrument::new(5);
    song.instruments[0].p[35] = 1.;
    song.instruments[0].p[3] = 1.;
    let mut v = Voices::new(48000.);
    let h = hit();
    v.trigger(h, &song, 0);
    song.instruments[0].p[35] = 0.;
    v.trigger(
        Hit {
            slide_frames: 100.,
            note: 65,
            ..h
        },
        &song,
        1,
    );
    let mut rng = Rng::new(1);
    v.render(&song, 0, &mut rng, true);
    assert_eq!(v.voices[0].filter_slope, 1);
    v.trigger(
        Hit {
            ratchet: true,
            note: 65,
            ..h
        },
        &song,
        2,
    );
    assert_eq!(v.voices[1].filter_slope, 0);
    assert_eq!(v.voices[0].filter_slope, 1);
    for ch in 1..40 {
        v.trigger(Hit { ch: ch % 16, ..h }, &song, ch as u64);
    }
    assert!(v
        .fades
        .iter()
        .any(|f| f.left > 0 && f.voice.filter_slope == 1));
}
#[test]
fn bed_gain_refresh_keeps_state_and_does_not_scale_hiss_crackle_or_model_zero() {
    for model in [0., 1.] {
        for rain in [0., 1.] {
            let mut inst = Instrument::new(6);
            inst.p[13] = model;
            inst.p[10] = rain;
            let mut a = Voice::new(hit(), 60, inst, 0, 48000., 0.);
            let mut b = a;
            let mut rng = Rng::new(1);
            let mut rng2 = rng;
            for i in 0..256 {
                assert_eq!(
                    a.sample(48000., &mut rng, i % 16 == 0, inst),
                    b.sample(48000., &mut rng2, i % 16 == 0, inst)
                );
            }
            let state = (b.env, b.age, b.crackle, b.hiss_lp);
            let mut boosted = inst;
            boosted.p[21] = 36.;
            b.prepare(&boosted, 48000.);
            assert_eq!(state, (b.env, b.age, b.crackle, b.hiss_lp));
            for i in 0..256 {
                let x = a.sample(48000., &mut rng, i % 16 == 0, inst);
                let y = b.sample(48000., &mut rng2, i % 16 == 0, boosted);
                if model == 0. || rain == 0. {
                    assert_eq!(x, y);
                }
                assert_eq!(rng.next_u32(), rng2.next_u32());
            }
        }
    }
}
#[test]
fn second_harmonic_formula_uses_instantaneous_unlimited_frequency() {
    for (modulated, harmonic2) in [(false, 0.), (false, 0.68), (true, 0.), (true, 0.68)] {
        for note in [27, 60, 127] {
            for ratio in [0.5, 1., 3.] {
                let mut inst = Instrument::new(4);
                inst.p[18] = harmonic2;
                inst.p[3] = 1.;
                inst.p[10] = 400.;
                // The highest note starts above the legacy frequency cap, then
                // glides down through the fade region after a tune refresh.
                inst.p[5] = 24.;
                inst.p[8] = 0.001;
                let mut v = Voice::new(hit(), note, inst, 0, 48000., 0.);
                inst.p[5] = -12.;
                v.prepare(&inst, 48000.);
                v.pitch_ratio = if modulated { ratio } else { 1. };
                v.pitch_modulated = modulated;
                let mut rng = Rng::new(1);
                let mut expected_rng = rng;
                let mut neutral_inst = inst;
                neutral_inst.p[18] = 0.;
                let mut neutral = v;
                neutral.prepare(&neutral_inst, 48000.);
                for _ in 0..256 {
                    let prev = v.lp[0];
                    v.sample(48000., &mut rng, false, inst);
                    neutral.sample(48000., &mut expected_rng, false, neutral_inst);
                    let f = if modulated {
                        v.base_freq * ratio
                    } else {
                        v.freq
                    };
                    let phase = v.phase[0];
                    let mut x = dsp::sine(phase)
                        + 0.33
                            * inst.p[9]
                            * (1. - f * 6. / 48000.).clamp(0., 1.)
                            * dsp::sine((3. * phase).fract());
                    if harmonic2 != 0. {
                        x += 0.33
                            * inst.p[18]
                            * (1. - 4. * f / 48000.).clamp(0., 1.)
                            * dsp::sine((2. * phase).fract());
                    }
                    assert_eq!(
                        v.lp[0].to_bits(),
                        dsp::zap(prev + v.tone * (x - prev)).to_bits()
                    );
                    assert_eq!(rng.next_u32(), expected_rng.next_u32());
                }
            }
        }
    }
}

#[test]
fn restoration_starts_each_member_at_recorded_pitch_gain_and_envelope_scale() {
    use crate::note_chase::{Group, Member};
    let mut song = Song::default();
    let mut inst = Instrument::new(5);
    inst.p[3] = 1.;
    inst.p[18] = 1.;
    inst.p[35] = 1.;
    inst.p[c::inst_stab::CHORD_LEVEL2] = -12.;
    song.instruments[0] = inst;
    // Inverted membership, different inherited E/volume, and carried pans.
    // The root/chord on Hit deliberately cannot reconstruct these records.
    let mut group = Group {
        len: 3,
        kind: 5,
        ..Group::default()
    };
    for (i, (pitch, identity, volume, scale, pan)) in [
        (64, 1, 24, 2., -0.7),
        (67, 2, 255, 0.5, 0.),
        (72, 0, 48, 1., 0.7),
    ]
    .into_iter()
    .enumerate()
    {
        group.members[i] = Member {
            pitch,
            identity,
            pan,
            hit: Hit {
                volume,
                scale,
                throw: 0.4,
                group: 17,
                ..hit()
            },
        };
    }
    let mut voices = Voices::new(48000.);
    assert!(!voices.restore(&group, &song, 10037, &Samples::new(0).unwrap(), 0));
    assert_eq!(voices.count(), 3);
    for (i, member) in group.members[..3].iter().enumerate() {
        let actual = &mut voices.voices[i];
        assert_eq!(actual.note, member.pitch as f32);
        assert_eq!(actual.base_freq, actual.base_target);
        assert_eq!(actual.volume_gain, Voice::tracker_gain(member.hit.volume));
        assert_eq!(actual.member_gain, actual.member_target);
        assert_eq!(actual.hit.scale, member.hit.scale);
        assert_eq!(actual.hit.throw, 0.4);
        assert_eq!(actual.age, 0);
        assert_eq!(actual.env, 0.);
        assert!(actual.slide.is_none() && !actual.slide_volume);
        // Build a fresh standalone voice without the restoration adapter.
        let mut expected = Voice::new(member.hit, member.pitch, inst, 10037, 48000., member.pan);
        expected.member_gain = if member.identity == 1 {
            10f32.powf(-12. / 20.)
        } else {
            1.
        };
        expected.member_target = expected.member_gain;
        expected.articulation(song.seed);
        let mut a = Rng::new(1);
        let mut b = Rng::new(1);
        for sample in 0..128 {
            assert_eq!(
                actual.sample(48000., &mut a, sample % 16 == 0, inst),
                expected.sample(48000., &mut b, sample % 16 == 0, inst),
            );
        }
    }
}
