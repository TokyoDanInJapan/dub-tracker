use super::shaping_tests::hit;
use super::*;

fn stab(n: u8) -> Instrument {
    let mut i = Instrument::new(5);
    i.p[3] = 1.;
    i.p[9] = 25.;
    i.p[11] = 18000.;
    i.p[13] = 0.;
    i.p[18] = 0.;
    i.p[20] = 0.;
    i.p[36] = n as f32;
    i
}
fn render(inst: Instrument, note: i32, seed: u32, frames: usize) -> Vec<f32> {
    let mut v = Voice::new(hit(5), note, inst, 0, 48000., 0.);
    v.articulation(seed);
    let mut rng = Rng::new(seed);
    let samples = Samples::new(0).unwrap();
    let colour = crate::noise::ColourDesign::new(48000.);
    (0..frames)
        .map(|n| v.sample_with_pool(48000., &mut rng, n % 16 == 0, &inst, &samples, &colour)[0])
        .collect()
}

#[test]
fn unison_offsets_phases_rng_independence_and_trigger_identity() {
    for n in 3..=8 {
        let inst = stab(n);
        let mut a = Voice::new(hit(5), 45, inst, 100, 48000., 0.);
        a.articulation(123);
        let mut b = a;
        b.p[18] = 1.;
        b.articulation(123);
        assert_eq!(a.unison_phase, b.unison_phase);
        let mut old = Voice::new(hit(5), 45, stab(2), 100, 48000., 0.);
        old.articulation(123);
        assert_eq!(a.drift_rng.next_u32(), old.drift_rng.next_u32());
        b.born += 1;
        b.articulation(123);
        assert_ne!(a.unison_phase, b.unison_phase);
        b.born -= 1;
        b.articulation(123);
        assert_eq!(a.unison_phase, b.unison_phase);
        let cents: Vec<_> = a.unison_ratio[..n as usize]
            .iter()
            .map(|r| 1200. * r.log2())
            .collect();
        assert!((cents[0] + 25.).abs() < 0.001 && (cents[n as usize - 1] - 25.).abs() < 0.001);
        let gaps: Vec<_> = cents.windows(2).map(|p| p[1] - p[0]).collect();
        for i in 0..gaps.len() {
            for j in i + 1..gaps.len() {
                assert!((gaps[i] - gaps[j]).abs() / gaps[i].max(gaps[j]) > 0.05);
            }
        }
    }
}

#[test]
fn unison_latches_across_edits_slides_and_steals() {
    let mut song = Song::default();
    song.instruments[4] = stab(7);
    song.instruments[4].p[37..40].copy_from_slice(&[24., 0., 0.3]);
    let mut v = Voices::new(48000.);
    let h = hit(5);
    v.trigger(h, &song, 0);
    let mut rng = Rng::new(42);
    for i in 0..100 {
        v.render(&song, i, &mut rng, i % 16 == 0);
    }
    let phases = v.voices[0].unison_phase;
    let age = v.voices[0].age;
    song.instruments[4].p[36] = 2.;
    v.trigger(
        Hit {
            slide_frames: 100.,
            note: 65,
            ..h
        },
        &song,
        100,
    );
    assert_eq!(v.voices[0].unison, 7);
    assert_eq!(v.voices[0].age, age);
    assert_eq!(v.voices[0].unison_phase, phases);
    v.render(&song, 100, &mut rng, true);
    assert_eq!(v.voices[0].unison, 7);
    assert_eq!(v.voices[0].age, age + 1);
    v.trigger(Hit { ratchet: true, ..h }, &song, 101);
    assert_eq!(v.voices[1].unison, 2);
    for ch in 1..40 {
        v.trigger(Hit { ch: ch % 16, ..h }, &song, 102 + ch as u64);
    }
    assert!(v.fades.iter().any(|f| f.left > 0 && f.voice.unison == 7));
}

#[test]
fn sweep_sample_clock_both_slopes_delay_time_sign_and_scale() {
    for slope in [0., 1.] {
        for sweep in [-24., 24.] {
            for sr in [22050., 48000., 192000.] {
                let mut inst = stab(7);
                inst.p[11] = 700.;
                inst.p[13] = 12.;
                inst.p[19] = 6.;
                inst.p[35] = slope;
                inst.p[37..40].copy_from_slice(&[sweep, 0.02, 0.005]);
                let mut v = Voice::new(
                    Hit {
                        scale: 8.,
                        ..hit(5)
                    },
                    45,
                    inst,
                    0,
                    sr,
                    0.,
                );
                let mut oracle = v;
                oracle.p[37] = 0.;
                let mut rng = Rng::new(42);
                let mut rng2 = rng;
                let samples = Samples::new(0).unwrap();
                let colour = crate::noise::ColourDesign::new(sr);
                for n in 0..(sr * 0.05) as usize {
                    let elapsed = (n as f64 / sr as f64 - inst.p[38] as f64).max(0.);
                    let semis = (1. - (-elapsed / inst.p[39] as f64).exp()) as f32 * sweep;
                    // Independent cutoff oracle, preserving the existing envelope and velocity.
                    let env = dsp::zap(oracle.filter_env * oracle.filter_decay);
                    let cutoff = inst.p[11]
                        * 2f32.powf((inst.p[13] * env + oracle.velocity_filter + semis) / 12.);
                    oracle.p[11] = cutoff;
                    oracle.p[13] = 0.;
                    oracle.velocity_filter = 0.;
                    let x = v.sample_with_pool(sr, &mut rng, false, &inst, &samples, &colour)[0];
                    let y =
                        oracle.sample_with_pool(sr, &mut rng2, false, &inst, &samples, &colour)[0];
                    // The oracle's envelope is kept independent from its zero envelope depth.
                    oracle.p[13] = inst.p[13];
                    oracle.velocity_filter = v.velocity_filter;
                    assert!(
                        (x - y).abs() < 2e-6,
                        "slope {slope}, sr {sr}, sample {n}: {x} / {y}"
                    );
                }
            }
        }
    }
}

#[test]
fn noise_gain_twenty_db_measured_by_subtracting_identical_oscillators() {
    for slope in [0., 1.] {
        let mut inst = stab(7);
        inst.p[35] = slope;
        inst.p[11] = 1000.;
        let dry = render(inst, 45, 123, 48000);
        inst.p[17] = 1.;
        let zero = render(inst, 45, 123, 48000);
        inst.p[40] = 20.;
        let loud = render(inst, 45, 123, 48000);
        let power = |pcm: &[f32]| {
            pcm.iter()
                .zip(&dry)
                .skip(1000)
                .map(|(a, b)| (*a as f64 - *b as f64).powi(2))
                .sum::<f64>()
        };
        let db = 10. * (power(&loud) / power(&zero)).log10();
        println!("noise gain slope={slope}: {db:.6} dB");
        assert!((db - 20.).abs() < 0.1);
    }
}

#[test]
fn spectral_measurement_inputs() {
    // Optional raw voice exports for the independent NumPy spectral analysis.
    let Ok(root) = std::env::var("M20_MEASURE_DIR") else {
        return;
    };
    let save = |name: &str, pcm: Vec<f32>| {
        let bytes: Vec<_> = pcm.into_iter().flat_map(f32::to_le_bytes).collect();
        std::fs::write(format!("{root}/{name}.f32"), bytes).unwrap();
    };
    for n in [2, 7] {
        let mut saw = stab(n);
        saw.p[8] = 0.;
        save(&format!("unison{n}"), render(saw, 45, 123, 192000));
    }
    for slope in [0., 1.] {
        for sweep in [-24., 24.] {
            let mut i = stab(2);
            i.p[8] = 0.;
            i.p[5] = 12. * (30f32 / 110.).log2();
            i.p[11] = 700.;
            i.p[12] = (2. - std::f32::consts::SQRT_2) / 1.95;
            i.p[17] = 1.;
            i.p[35] = slope;
            i.p[37..41].copy_from_slice(&[sweep, 0.2, 0.6, 48.]);
            let mut all = Vec::new();
            let mut inputs = Vec::new();
            for seed in 1..=32 {
                let pcm = render(i, 45, seed, 48000);
                all.extend_from_slice(&pcm[34304..42496]);
                let mut rng = Rng::new(seed);
                for frame in 0..42496 {
                    let x = rng.bipolar() * 0.15 * 10f32.powf(48. / 20.) * 0.45 * i.p[0] * 0.757;
                    if frame >= 34304 {
                        inputs.push(x);
                    }
                }
            }
            save(&format!("sweep{slope}_{sweep}"), all);
            save(&format!("input{slope}_{sweep}"), inputs);
        }
    }
}

#[test]
fn all_unison_oscillators_follow_pitch_drift_lfo_slides_and_caps() {
    for sr in [22050., 48000., 192000.] {
        for n in 3..=8 {
            let mut inst = stab(n);
            inst.p[20] = 7.;
            inst.p[22] = 12.;
            inst.p[23] = -5.;
            let mut v = Voice::new(hit(5), 120, inst, 0, sr, 0.);
            v.articulation(9);
            v.pitch_ratio = 1.2;
            v.pitch_modulated = true;
            let mut rng = Rng::new(1);
            let samples = Samples::new(0).unwrap();
            let colour = crate::noise::ColourDesign::new(sr);
            for frame in 0..300 {
                let mut oracle = v;
                let pitch = oracle.pitch_envelope.next();
                let drift = oracle.drift_ratio(sr);
                let frequency = v.base_target * drift * (pitch * v.pitch_ratio);
                let phases = v.unison_phase;
                v.sample_with_pool(sr, &mut rng, false, &inst, &samples, &colour);
                for (j, phase) in phases.iter().enumerate().take(n as usize) {
                    let expected = (frequency * v.unison_ratio[j] / sr).min(0.45);
                    let measured = (v.unison_phase[j] - phase).rem_euclid(1.);
                    assert!(
                        (expected - measured).abs() < 1e-6,
                        "n{n}, sr{sr}, frame{frame}, osc{j}"
                    );
                }
            }
        }
    }
    let mut song = Song::default();
    song.instruments[4] = stab(7);
    let mut v = Voices::new(48000.);
    v.trigger(hit(5), &song, 0);
    v.trigger(
        Hit {
            note: 72,
            slide_frames: 100.,
            ..hit(5)
        },
        &song,
        1,
    );
    let mut rng = Rng::new(1);
    for frame in 0..110 {
        let phases = v.voices[0].unison_phase;
        v.render(&song, frame, &mut rng, frame % 16 == 0);
        let voice = &v.voices[0];
        for (j, phase) in phases.iter().enumerate().take(7) {
            let measured = (voice.unison_phase[j] - phase).rem_euclid(1.);
            assert!((measured - voice.freq * voice.unison_ratio[j] / 48000.).abs() < 1e-6);
        }
    }
}

#[test]
fn restored_unison_voice_restarts_sweep_and_seeded_phases_at_chase_start() {
    use crate::note_chase::{Group, Member};
    let mut song = Song::default();
    song.instruments[4] = stab(7);
    song.instruments[4].p[37..40].copy_from_slice(&[24., 0.02, 0.3]);
    let mut group = Group {
        len: 1,
        kind: 5,
        ..Group::default()
    };
    group.members[0] = Member {
        pitch: 60,
        identity: 0,
        pan: 0.,
        hit: hit(5),
    };
    let mut restored = Voices::new(48000.);
    let mut fresh = Voices::new(48000.);
    let samples = Samples::new(0).unwrap();
    assert!(!restored.restore(&group, &song, 999, &samples, 0));
    fresh.trigger(hit(5), &song, 999);
    assert_eq!(restored.voices[0].age, 0);
    assert_eq!(
        restored.voices[0].unison_phase,
        fresh.voices[0].unison_phase
    );
    let mut a = Rng::new(7);
    let mut b = a;
    for frame in 999..3000 {
        let x = restored.render(&song, frame, &mut a, frame % 16 == 0).0[0];
        let y = fresh.render(&song, frame, &mut b, frame % 16 == 0).0[0];
        for side in 0..2 {
            assert_eq!(
                x[side].to_bits(),
                y[side].to_bits(),
                "first differing sample {frame}, side {side}"
            );
        }
    }
}

#[test]
fn muted_sub_term_preserves_signed_zero_and_phase_boundaries() {
    let mut rng = Rng::new(123);
    let phases = [
        0.,
        f32::from_bits(1),
        f32::from_bits(0.5f32.to_bits() - 1),
        0.5,
        f32::from_bits(0.5f32.to_bits() + 1),
        f32::from_bits(1f32.to_bits() - 1),
    ];
    for phase in phases
        .into_iter()
        .chain((0..65536).map(|_| (rng.bipolar() + 1.) * 0.5))
    {
        for level in [0., -0., 0.25, 1.] {
            assert_eq!(
                stab_sub(phase, level).to_bits(),
                (dsp::sine(phase) * level * 0.3).to_bits(),
                "phase {phase}, level bits {}",
                level.to_bits()
            );
        }
    }
}
