use super::*;
#[test]
fn knock_phase_decay_live_edits_zero_rng_and_pitch_independence() {
    for sr in [22050., 48000., 192000.] {
        for scale in [0.0625, 1., 15.9375] {
            let mut inst = Instrument::new(1);
            inst.p[3] = 1.;
            inst.p[16] = 0.6;
            inst.p[18] = 0.305;
            let mut a = Voice::new(
                Hit {
                    note: 36,
                    volume: 64,
                    scale,
                    ..Hit::default()
                },
                36,
                inst,
                0,
                sr,
                0.,
            );
            let mut b = a;
            let mut arng = Rng::new(1);
            let mut brng = arng;
            let mut phase = 0.;
            let mut q = 1.;
            for frame in 0..4000 {
                if frame == 800 {
                    inst.p[18] = 0.;
                }
                if frame == 1600 {
                    inst.p[18] = 1.;
                    inst.p[19] = 3500.;
                    inst.p[20] = 0.1;
                }
                if frame == 2400 {
                    inst.p[18] = 0.;
                }
                let mut neutral = inst;
                neutral.p[18] = 0.;
                let x = a.sample(sr, &mut arng, true, inst);
                let old = b.sample(sr, &mut brng, true, neutral);
                let bound = 0.9 * inst.p[18] * q;
                let raw = b.lp[0] * 0.9;
                let amplitude = (1. - inst.p[16]) * b.env + inst.p[16] * b.tail_env;
                let expected = if bound >= 1e-5 {
                    raw + bound * dsp::sine(phase)
                } else {
                    raw
                };
                assert_eq!(x[0].to_bits(), (expected * amplitude * inst.p[0]).to_bits());
                if inst.p[18] == 0. {
                    assert_eq!(x.map(f32::to_bits), old.map(f32::to_bits));
                }
                assert_eq!(arng.0, brng.0);
                assert_eq!(a.active, b.active);
                phase = (phase + inst.p[19].min(0.45 * sr) / sr).fract();
                q = dsp::zap(q * (-1. / (inst.p[20] * scale * sr)).exp());
                assert_eq!(a.knock_phase, phase);
                assert_eq!(a.knock_q, q);
            }
            // Pitch controls change only the body, never the knock clock.
            let mut pitched = a;
            pitched.note = 100.;
            pitched.p[5] = 24.;
            pitched.pitch_ratio = 2.;
            pitched.prepare(&inst, sr);
            assert_eq!(pitched.knock_step, a.knock_step);
            a.release();
            b.release();
            for _ in 0..4000 {
                a.sample(sr, &mut arng, true, inst);
                b.sample(sr, &mut brng, true, inst);
                assert_eq!(a.active, b.active);
            }
        }
    }
}
#[test]
fn steals_keep_knock_state() {
    let mut song = Song::default();
    song.instruments[0].p[18] = 1.;
    song.instruments[0].p[20] = 0.1;
    song.instruments[0].p[3] = 1.;
    let mut voices = Voices::try_new(48000.).unwrap();
    let mut rng = Rng::new(1);
    for frame in 0..100 {
        voices.trigger_samples(
            Hit {
                ch: frame % 16,
                note: 36,
                instrument: 1,
                volume: 64,
                scale: 1.,
                group: frame as u64,
                ..Hit::default()
            },
            &song,
            frame as u64,
            &Samples::new(0).unwrap(),
        );
        voices.render(&song, frame as u64, &mut rng, true);
    }
    assert_eq!(voices.count(), 32);
    assert_eq!(voices.tail_count(), 32);
    for f in &voices.fades {
        assert_eq!(f.voice.kind, 1);
        assert!(f.voice.knock_q < 1.);
        assert!(f.voice.knock_phase > 0.);
    }
}

#[test]
fn pristine_start_and_refresh_caches_match_uncached_edits_and_steals() {
    let sr = 48000.;
    let mut song = Song::default();
    let mut cached = Voices::new(sr);
    let mut reference = Voices::new(sr);
    let samples = Samples::new(0).unwrap();
    let (mut a, mut b) = (Rng::new(17), Rng::new(17));
    let (mut au, mut bu) = (Rng::new(37), Rng::new(37));
    for frame in 0..1800u64 {
        let kind = if frame / 300 % 2 == 0 { 1 } else { 5 };
        if frame % 300 == 0 {
            song.instruments[0] = Instrument::new(kind);
            song.instruments[0].p[3] = 1.;
        }
        if frame % 71 == 0 {
            song.instruments[0].p[5] = (frame % 13) as f32;
            song.instruments[0].p[2] = 0.01 + (frame % 19) as f32 * 0.01;
            if kind == 1 {
                song.instruments[0].p[18] = if frame % 2 == 0 { 0. } else { 1. };
            }
        }
        let hit = Hit {
            ch: frame as usize % c::CHANNELS,
            note: 33 + (frame / 47 % 5) as u8,
            instrument: 1,
            chord: if kind == 5 { 4 } else { 0 },
            volume: if frame % 113 == 0 { 255 } else { 32 },
            scale: if frame % 127 == 0 { 0.0625 } else { 1. },
            group: frame,
            preview: frame % 5 != 0,
            slide_frames: if frame % 137 == 0 { 100. } else { 0. },
            ..Hit::default()
        };
        reference.starts.fill([None; 6]);
        assert_eq!(
            cached.trigger_samples(hit, &song, frame, &samples),
            reference.trigger_samples(hit, &song, frame, &samples)
        );
        for v in reference
            .voices
            .iter_mut()
            .chain(reference.fades.iter_mut().map(|f| &mut f.voice))
        {
            v.refresh_configuration = None;
        }
        let x = cached.render_samples_split(
            &song,
            &mut a,
            &mut au,
            &mut [Rng::new(1); 48],
            frame % 16 == 0,
            &samples,
        );
        let y = reference.render_samples_split(
            &song,
            &mut b,
            &mut bu,
            &mut [Rng::new(1); 48],
            frame % 16 == 0,
            &samples,
        );
        assert_eq!(
            x.0.map(|v| v.map(f32::to_bits)),
            y.0.map(|v| v.map(f32::to_bits))
        );
        assert_eq!(
            x.1.map(|v| v.map(f32::to_bits)),
            y.1.map(|v| v.map(f32::to_bits))
        );
        assert_eq!((a.0, au.0), (b.0, bu.0));
    }
}

#[test]
fn m19_high_slot_pristine_cache_matches_uncached_edits_and_steals() {
    let sr = 48000.;
    let mut song = Song::default();
    song.version = 18;
    song.instrument_count = 64;
    let mut cached = Voices::new(sr);
    let mut reference = Voices::new(sr);
    let samples = Samples::new(0).unwrap();
    let (mut a, mut b) = (Rng::new(17), Rng::new(17));
    let (mut au, mut bu) = (Rng::new(37), Rng::new(37));
    for frame in 0..1800u64 {
        let kind = if frame / 300 % 2 == 0 { 1 } else { 5 };
        if frame % 300 == 0 {
            song.instruments[63] = Instrument::new(kind);
            song.instruments[63].p[3] = 1.;
        }
        if frame % 71 == 0 {
            song.instruments[63].p[5] = (frame % 13) as f32;
            song.instruments[63].p[2] = 0.01 + (frame % 19) as f32 * 0.01;
            if kind == 1 {
                song.instruments[63].p[18] = if frame % 2 == 0 { 0. } else { 1. };
            }
        }
        let hit = Hit {
            ch: frame as usize % c::CHANNELS,
            note: 33 + (frame / 47 % 5) as u8,
            instrument: 64,
            chord: if kind == 5 { 4 } else { 0 },
            volume: if frame % 113 == 0 { 255 } else { 32 },
            scale: if frame % 127 == 0 { 0.0625 } else { 1. },
            group: frame,
            preview: frame % 5 != 0,
            slide_frames: if frame % 137 == 0 { 100. } else { 0. },
            ..Hit::default()
        };
        reference.starts.fill([None; 6]);
        assert_eq!(
            cached.trigger_samples(hit, &song, frame, &samples),
            reference.trigger_samples(hit, &song, frame, &samples)
        );
        for v in reference
            .voices
            .iter_mut()
            .chain(reference.fades.iter_mut().map(|f| &mut f.voice))
        {
            v.refresh_configuration = None;
        }
        let x = cached.render_samples_split(
            &song,
            &mut a,
            &mut au,
            &mut [Rng::new(1); 48],
            frame % 16 == 0,
            &samples,
        );
        let y = reference.render_samples_split(
            &song,
            &mut b,
            &mut bu,
            &mut [Rng::new(1); 48],
            frame % 16 == 0,
            &samples,
        );
        assert_eq!(
            x.0.map(|v| v.map(f32::to_bits)),
            y.0.map(|v| v.map(f32::to_bits))
        );
        assert_eq!(
            x.1.map(|v| v.map(f32::to_bits)),
            y.1.map(|v| v.map(f32::to_bits))
        );
        assert_eq!((a.0, au.0), (b.0, bu.0));
    }
}
