use super::*;
fn hit() -> Hit {
    Hit {
        ch: 0,
        note: 33,
        instrument: 1,
        volume: 64,
        scale: 1.,
        group: 1,
        ..Hit::default()
    }
}
fn tick(v: &mut Voice, inst: Instrument, rng: &mut Rng) -> [f32; 2] {
    v.sample(48000., rng, true, inst)
}
#[test]
fn kick_parallel_attack_decay_scale_and_corrected_target() {
    for scale in [0., 0.0625, 1., 4.] {
        for decay in [0.02, 0.4, 4.] {
            let mut inst = Instrument::new(1);
            inst.p[2] = 0.234;
            inst.p[3] = 0.;
            inst.p[16] = 0.144;
            inst.p[17] = decay;
            let mut v = Voice::new(Hit { scale, ..hit() }, 33, inst, 0, 48000., 0.);
            let mut rng = Rng::new(1);
            let mut body = 0f32;
            let mut tail = 0f32;
            let mut attack = true;
            let s = scale.max(0.0625);
            let coefficient = (-1. / (decay * s * 48000.)).exp();
            for i in 0..18240 {
                if !v.active {
                    break;
                }
                if attack {
                    body = (body + 1. / (inst.p[1] * 48000.)).min(1.);
                    tail = body;
                    if body == 1. {
                        attack = false;
                    }
                } else {
                    body += (1. - (-5. / (0.234 * s * 48000.)).exp()) * (0. - body);
                    tail = dsp::zap(tail * coefficient);
                }
                tick(&mut v, inst, &mut rng);
                assert_eq!(v.env.to_bits(), body.to_bits());
                assert_eq!(v.tail_env.to_bits(), tail.to_bits());
                if scale == 1. && decay == 0.4 && (i == 9599 || i == 18239) {
                    let db = 20. * ((1. - inst.p[16]) * v.env + inst.p[16] * v.tail_env).log10();
                    let target = if i == 9599 { -20. } else { -25. };
                    println!("kick corrected preset at {} samples: {db:.6} dB", i + 1);
                    assert!((db - target).abs() < 0.04);
                }
            }
        }
    }
}
#[test]
fn kick_tail_zero_keeps_legacy_output_lifetime_and_random_stream() {
    for sustain in [0., 0.4] {
        let mut inst = Instrument::new(1);
        inst.p[3] = sustain;
        inst.p[2] = 0.03;
        let mut v = Voice::new(hit(), 33, inst, 0, 48000., 0.);
        let mut rng = Rng::new(99);
        let mut reference_rng = rng;
        let mut env = 0f32;
        let mut stage = 0;
        let mut phase = 0f32;
        let mut pitch = 1f32;
        let mut lp = 0f32;
        for age in 1..=10000 {
            if age == 3000 {
                v.release();
                stage = 2;
            }
            if !v.active {
                break;
            }
            if stage == 0 {
                env = (env + v.attack).min(1.);
                if env == 1. {
                    stage = 1;
                }
            } else if stage == 1 {
                env += v.decay * (sustain - env);
            } else {
                env *= v.release;
            }
            let active = !(env < 1e-5 && (stage == 2 || (stage == 1 && sustain == 0.)));
            let noise = reference_rng.bipolar();
            pitch = dsp::zap(pitch * v.pitch_decay);
            let hz = v.target * 2f32.powf(inst.p[8] * pitch / 12.);
            phase = (phase + (hz / 48000.).min(0.45)).fract();
            let click = noise * inst.p[10] * (-(age as f32) / (48000. * 0.002)).exp();
            let x = (dsp::sine(phase) + click) * (1. + inst.p[11] * 2.);
            lp = dsp::zap(lp + v.tone * (x.tanh() - lp));
            tick(&mut v, inst, &mut rng);
            assert_eq!(v.env.to_bits(), env.to_bits());
            assert_eq!(v.lp[0].to_bits(), lp.to_bits());
            assert_eq!(v.active, active);
            assert_eq!(v.stage, stage);
            // Final gain is the original expression; neutral pan has its old coefficient.
            assert_eq!(
                v.last[0].to_bits(),
                (lp * 0.9 * (env * inst.p[0] * 1. * 1. * 1.)).to_bits()
            );
            assert_eq!(rng.bipolar().to_bits(), reference_rng.bipolar().to_bits());
        }
    }
}
#[test]
fn kick_weighted_lifetime_effective_sustain_and_releases() {
    for (level, sustain, tail_decay) in [
        (1., 1., 0.02),
        (0.5, 0., 0.1),
        (0., 0., 4.),
        (0.999999, 1., 0.02),
        (0.5, 1., 0.02),
    ] {
        let mut inst = Instrument::new(1);
        inst.p[2] = 0.005;
        inst.p[3] = sustain;
        inst.p[16] = level;
        inst.p[17] = tail_decay;
        let mut v = Voice::new(hit(), 33, inst, 0, 48000., 0.);
        let mut rng = Rng::new(1);
        for i in 0..100000 {
            if !v.active {
                break;
            }
            tick(&mut v, inst, &mut rng);
            if i == 99999 {
                assert!((1. - level) * sustain > 0.);
            }
        }
        if (1. - level) * sustain == 0. {
            assert!(!v.active);
            assert!(!v.held);
        } else {
            assert!(v.active);
            v.release();
            while v.active {
                tick(&mut v, inst, &mut rng);
            }
            assert!(!v.held);
        }
        assert!((1. - level) * v.env < 1e-5);
        assert!(level * v.tail_env < 1e-5);
    }
    // Release during attack and after decay must begin at each current value.
    for age in [12, 4000] {
        let mut inst = Instrument::new(1);
        inst.p[16] = 0.5;
        inst.p[17] = 0.02;
        let mut v = Voice::new(hit(), 33, inst, 0, 48000., 0.);
        let mut rng = Rng::new(1);
        for _ in 0..age {
            tick(&mut v, inst, &mut rng);
        }
        let (body, tail) = (v.env, v.tail_env);
        v.release();
        tick(&mut v, inst, &mut rng);
        assert_eq!(v.env.to_bits(), (body * v.release).to_bits());
        assert_eq!(v.tail_env.to_bits(), dsp::zap(tail * v.release).to_bits());
    }
}
#[test]
fn kick_live_enable_decay_edit_and_single_post_filter_amplitude() {
    let mut inst = Instrument::new(1);
    inst.p[3] = 1.;
    inst.p[16] = 0.;
    let mut v = Voice::new(hit(), 33, inst, 0, 48000., 0.);
    let mut rng = Rng::new(1);
    for _ in 0..4000 {
        tick(&mut v, inst, &mut rng);
    }
    assert!(v.tail_env < 0.9 && v.tail_env > 0.);
    let old = v.tail_env;
    inst.p[16] = 0.6;
    inst.p[17] = 0.02;
    let mut dry = v;
    let mut dry_inst = inst;
    dry_inst.p[16] = 0.;
    let mut rng2 = rng;
    let wet_out = tick(&mut v, inst, &mut rng);
    tick(&mut dry, dry_inst, &mut rng2);
    assert_eq!(
        v.tail_env.to_bits(),
        dsp::zap(old * (-1f32 / (0.02 * 48000.)).exp()).to_bits()
    );
    assert_eq!(v.lp, dry.lp);
    assert_eq!(v.phase, dry.phase);
    let amp = 0.4 * v.env + 0.6 * v.tail_env;
    assert_eq!(
        wet_out[0].to_bits(),
        (v.lp[0] * 0.9 * (amp * inst.p[0] * 1. * 1. * 1.)).to_bits()
    );
    assert_eq!(rng.bipolar().to_bits(), rng2.bipolar().to_bits());
    let fresh = Voice::new(hit(), 33, inst, 0, 48000., 0.);
    assert_eq!(fresh.tail_env, 0.);
}
#[test]
fn sub_full_sum_drive_before_lp_and_instantaneous_frequency() {
    for sr in [22050., 48000., 96000.] {
        for d in [0., 0.25, 0.5, 1.] {
            for modulated in [false, true] {
                let mut inst = Instrument::new(4);
                inst.p[3] = 1.;
                inst.p[9] = 0.7;
                inst.p[18] = 0.6;
                inst.p[19] = d;
                inst.p[8] = 0.1;
                let mut v = Voice::new(hit(), 80, inst, 0, sr, 0.);
                let mut rng = Rng::new(2);
                v.pitch_modulated = modulated;
                v.pitch_ratio = if modulated { 1.2 } else { 1. };
                v.base_freq = 1100.;
                v.freq = 1100.;
                v.note = 60.;
                v.prepare(&inst, sr);
                let mut drive = v.drive;
                let mut lp = 0.;
                for _ in 0..8192 {
                    let freq = v.freq + v.glide * (v.target - v.freq);
                    let base = v.base_freq + v.glide * (v.base_target - v.base_freq);
                    let f = if modulated {
                        base * v.pitch_ratio
                    } else {
                        freq
                    };
                    let increment = if modulated {
                        (f / sr).min(0.45)
                    } else {
                        freq / sr
                    };
                    let phase = (v.phase[0] + increment).fract();
                    let x = dsp::sine(phase)
                        + 0.33
                            * inst.p[9]
                            * (1. - f * 6. / sr).clamp(0., 1.)
                            * dsp::sine((3. * phase).fract());
                    let x = x + 0.33
                        * inst.p[18]
                        * (1. - 4. * f / sr).clamp(0., 1.)
                        * dsp::sine((2. * phase).fract());
                    let x = drive.process(x, f);
                    lp = dsp::zap(lp + v.tone * (x - lp));
                    v.sample(sr, &mut rng, false, inst);
                    assert_eq!(v.lp[0].to_bits(), lp.to_bits());
                }
            }
        }
    }
}
#[test]
fn steals_copy_tail_and_blocker_reuse_keeps_state_clear_resets() {
    for kind in [1, 4] {
        let mut song = Song::default();
        let mut inst = Instrument::new(kind);
        inst.p[3] = 1.;
        if kind == 1 {
            inst.p[16] = 0.5;
        } else {
            inst.p[19] = 1.;
            inst.p[8] = 0.1;
        }
        song.instruments[0] = inst;
        let mut voices = Voices::new(48000.);
        let mut rng = Rng::new(1);
        let h = Hit {
            preview: true,
            ..hit()
        };
        voices.trigger(h, &song, 0);
        for _ in 0..200 {
            voices.render(&song, 0, &mut rng, true);
        }
        if kind == 4 {
            let before = voices.voices[0];
            voices.trigger(
                Hit {
                    note: 45,
                    slide_frames: 100.,
                    ..h
                },
                &song,
                1,
            );
            assert_eq!(voices.voices[0].drive, before.drive);
            assert_eq!(voices.voices[0].phase, before.phase);
        }
        if kind == 4 {
            // A live ramp and its blocker must survive both ordinary glide and N.
            song.instruments[0].p[19] = 0.25;
            for _ in 0..32 {
                voices.render(&song, 0, &mut rng, true);
            }
            let before = voices.voices[0].drive;
            voices.trigger(Hit { note: 40, ..h }, &song, 2);
            assert_eq!(voices.voices[0].drive, before);
            voices.trigger(
                Hit {
                    note: 43,
                    slide_frames: 80.,
                    ..h
                },
                &song,
                3,
            );
            assert_eq!(voices.voices[0].drive, before);
        }
        // Release via a gate/replacement uses the common stage for both envelopes.
        voices.gate(1);
        assert_eq!(voices.voices[0].stage, 2);
        let before = voices.voices[0];
        song.instruments[0].p[8] = 0.; // Disable automatic glide reuse for allocation stress.
        for i in 1..=32 {
            voices.trigger(Hit { ch: i % 16, ..h }, &song, i as u64);
        }
        let f = voices
            .fades
            .iter()
            .find(|f| f.left > 0 && f.voice.born == 0)
            .unwrap();
        assert_eq!(f.left, 96);
        assert_eq!(f.voice.tail_env, before.tail_env);
        assert_eq!(f.voice.drive, before.drive);
        for _ in 0..96 {
            voices.render(&song, 0, &mut rng, true);
        }
        assert_eq!(voices.tail_count(), 0);
        voices.clear();
        assert_eq!(voices.count(), 0);
        assert_eq!(voices.tail_count(), 0);
        voices.trigger(h, &song, 100);
        let fresh = Voice::new(h, 33, song.instruments[0], 100, 48000., 0.);
        assert_eq!(voices.voices[0].tail_env, 0.);
        assert_eq!(voices.voices[0].drive, fresh.drive);
    }
}

#[test]
fn sub_drive_live_ramp_and_n_tune_pitch_stages_use_unlimited_frequency() {
    for sr in [22050., 48000., 96000.] {
        let mut inst = Instrument::new(4);
        inst.p[3] = 1.;
        inst.p[19] = 0.;
        inst.p[11] = 24.;
        inst.p[12] = -12.;
        inst.p[13] = 0.001;
        inst.p[14] = 0.01;
        inst.p[15] = 7.;
        inst.p[16] = 0.002;
        inst.p[17] = 0.02;
        let mut v = Voice::new(hit(), 69, inst, 0, sr, 0.);
        v.slide = Some(crate::shaping::Slide::new(69., 45., 1200.));
        v.pitch_ratio = 1.17;
        v.pitch_modulated = true;
        let mut reference = v.drive;
        let mut lp = 0.;
        let mut rng = Rng::new(88);
        let mut dry_count = 0;
        for i in 0..4096 {
            if i == 16 {
                inst.p[19] = 1.;
            }
            if i == 500 {
                inst.p[19] = 0.25;
                inst.p[5] = -7.;
            }
            if i == 1504 {
                inst.p[19] = 0.;
            }
            let refresh = i % 16 == 0;
            // Tune and drive edits only take effect on the ordinary refresh grid.
            let p = if refresh { inst.p } else { v.p };
            if refresh {
                reference.retarget(p[19], p[20]);
            }
            let mut pitch = v.pitch_envelope;
            let mut bounce = v.bounce;
            let mut slide = v.slide.unwrap();
            let ratio = pitch.next() * v.pitch_ratio * bounce.next();
            let before = slide.current;
            let note = slide.next();
            let base = if note != before || v.slide_tune != p[5] {
                440. * 2f32.powf((note + p[5] - 69.) / 12.)
            } else {
                v.base_freq
            };
            let frequency = base * ratio;
            let phase = (v.phase[0] + (frequency / sr).min(0.45)).fract();
            let x = dsp::sine(phase)
                + 0.33
                    * p[9]
                    * (1. - frequency * 6. / sr).clamp(0., 1.)
                    * dsp::sine((3. * phase).fract());
            let x = if p[18] != 0. {
                x + 0.33
                    * p[18]
                    * (1. - 4. * frequency / sr).clamp(0., 1.)
                    * dsp::sine((2. * phase).fract())
            } else {
                x
            };
            let driven = reference.process(x, frequency);
            if frequency >= 1000f32.min(sr / 32.) {
                assert_eq!(driven.to_bits(), x.to_bits());
                dry_count += 1;
            }
            lp = dsp::zap(lp + dsp::coeff(p[10], sr) * (driven - lp));
            v.sample(sr, &mut rng, refresh, inst);
            assert_eq!(v.lp[0].to_bits(), lp.to_bits(), "sr {sr}, sample {i}");
            assert_eq!(v.drive, reference);
        }
        assert!(dry_count > 0);
    }
}

#[test]
fn sub_high_note_fade_is_exact_dry_and_low_frequency_mix_is_continuous() {
    for sr in [22050., 48000., 96000.] {
        for multiplier in [0.5, 0.75, 1., 1.5] {
            let off = 1000f32.min(sr / 32.);
            let frequency = off * multiplier;
            let mut inst = Instrument::new(4);
            inst.p[3] = 1.;
            inst.p[9] = 0.;
            inst.p[18] = 0.;
            inst.p[19] = 1.;
            let mut wet = Voice::new(hit(), 33, inst, 0, sr, 0.);
            wet.freq = frequency;
            wet.target = frequency;
            wet.base_freq = frequency;
            wet.base_target = frequency;
            let mut dry = wet;
            dry.drive = crate::sub_drive::Drive::new(0., 0.2, sr);
            let mut a = Rng::new(1);
            let mut b = a;
            let mut difference = 0f64;
            for _ in 0..8192 {
                let x = wet.sample(sr, &mut a, false, inst);
                let y = dry.sample(sr, &mut b, false, inst);
                if multiplier >= 1. {
                    assert_eq!(x.map(f32::to_bits), y.map(f32::to_bits));
                }
                difference += (x[0] as f64 - y[0] as f64).powi(2);
            }
            println!(
                "fade sr {sr}, frequency {frequency:.3}: wet-dry RMS {:.9}",
                (difference / 8192.).sqrt()
            );
            if multiplier < 1. {
                assert!(difference > 0.);
            }
            assert_eq!(a.bipolar().to_bits(), b.bipolar().to_bits());
        }
    }
    let mut neutral = crate::sub_drive::Drive::new(0., 0.2, 48000.);
    let mut tiny = crate::sub_drive::Drive::new(1e-7, 0.2, 48000.);
    for i in 0..4096 {
        let x = dsp::sine((i as f32 * 55. / 48000.).fract());
        assert!((tiny.process(x, 55.) - neutral.process(x, 55.)).abs() < 1e-6);
    }
}
