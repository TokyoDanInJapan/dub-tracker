use super::*;
fn sub(bias: f32) -> Instrument {
    let mut inst = Instrument::new(4);
    inst.p[3] = 1.;
    inst.p[10] = 900.;
    inst.p[9] = 0.3;
    inst.p[18] = 1.;
    inst.p[19] = 0.4;
    inst.p[20] = bias;
    inst
}
fn hit() -> Hit {
    Hit {
        ch: 0,
        note: 27,
        instrument: 1,
        volume: 64,
        scale: 1.,
        group: 1,
        ..Hit::default()
    }
}
#[test]
fn m15_held_ds1_harmonic_acceptance() {
    let mut spectra = Vec::new();
    for bias in [0., 0.1, 0.2, 0.3, 0.4] {
        let inst = sub(bias);
        let mut v = Voice::new(hit(), 27, inst, 0, 48000., 0.);
        let frequency = v.freq as f64;
        let mut rng = Rng::new(1);
        for _ in 0..48000 {
            v.sample(48000., &mut rng, true, inst);
        }
        let n = 192000;
        let mut re = [0.; 16];
        let mut im = [0.; 16];
        for i in 0..n {
            let x = v.sample(48000., &mut rng, i % 16 == 0, inst)[0] as f64;
            let window = 0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / n as f64).cos();
            for k in 1..=16 {
                let phase = std::f64::consts::TAU * frequency * k as f64 * i as f64 / 48000.;
                re[k - 1] += x * window * phase.cos();
                im[k - 1] += x * window * phase.sin();
            }
        }
        let amp: [f64; 16] = std::array::from_fn(|i| 4. * re[i].hypot(im[i]) / n as f64);
        let db: [f64; 16] = std::array::from_fn(|i| 20. * (amp[i] / amp[0]).log10());
        println!(
            "M15 bias {bias:.1}, f={frequency:.9}, fundamental={:.9}, harmonics={db:.6?}",
            amp[0]
        );
        spectra.push((amp, db));
    }
    assert!((-21. ..=-18.).contains(&spectra[0].1[1]));
    assert!(spectra[0].1[3] <= -25.);
    for (amp, db) in &spectra {
        for (k, value) in db.iter().enumerate().skip(9) {
            assert!((value - spectra[2].1[k]).abs() <= 2., "harmonic {}", k + 1);
        }
        assert!((20. * (amp[0] / spectra[2].0[0]).log10()).abs() <= 0.5);
    }
}
#[test]
fn m15_live_bias_voice_ramp_no_click_and_state_transfer() {
    let mut inst = sub(0.2);
    let mut v = Voice::new(hit(), 27, inst, 0, 48000., 0.);
    let mut rng = Rng::new(123);
    let mut steady_peak = 0f32;
    for bias in [0., 0.2, 0.4] {
        let steady_inst = sub(bias);
        let mut steady = Voice::new(hit(), 27, steady_inst, 0, 48000., 0.);
        let mut previous = 0.;
        for i in 0..48000 {
            let x = steady.sample(48000., &mut rng, i % 16 == 0, steady_inst)[0];
            if i > 4800 {
                steady_peak = steady_peak.max((x - previous).abs());
            }
            previous = x;
        }
    }
    let mut previous = 0f32;
    let mut peak = 0f32;
    let mut onset_delta = 0f32;
    for i in 0..48000 {
        let mut unchanged = v;
        let mut unchanged_rng = rng;
        let natural = unchanged.sample(48000., &mut unchanged_rng, i % 16 == 0, inst)[0];
        if i == 16000 {
            inst.p[20] = 0.;
        }
        if i == 24000 {
            inst.p[20] = 0.4;
        }
        if i == 32000 {
            inst.p[20] = 0.2;
        }
        let x = v.sample(48000., &mut rng, i % 16 == 0, inst)[0];
        if [16000, 24000, 32000].contains(&i) {
            onset_delta = onset_delta.max((x - natural).abs());
        }
        if i >= 16000 {
            peak = peak.max((x - previous).abs());
        }
        previous = x;
    }
    println!("M15 live bias maximum adjacent-sample step: {peak:.9}");
    println!("M15 steady maximum step: {steady_peak:.9}; ramp-onset deviation: {onset_delta:.9}");
    assert!(peak <= steady_peak + 0.002);
    assert!(onset_delta < 0.002);
    let mut song = Song::default();
    song.instruments[0] = inst;
    let mut voices = Voices::new(48000.);
    voices.trigger(hit(), &song, 0);
    for _ in 0..1024 {
        voices.render(&song, 0, &mut rng, true);
    }
    song.instruments[0].p[20] = 0.4;
    for _ in 0..32 {
        voices.render(&song, 0, &mut rng, true);
    }
    let before = voices.voices[0].drive;
    voices.trigger(
        Hit {
            note: 39,
            slide_frames: 100.,
            ..hit()
        },
        &song,
        1,
    );
    assert_eq!(voices.voices[0].drive, before);
    song.instruments[0].p[8] = 0.;
    for i in 1..=32 {
        voices.trigger(
            Hit {
                ch: i % 16,
                ..hit()
            },
            &song,
            i as u64 + 1,
        );
    }
    assert!(voices
        .fades
        .iter()
        .any(|f| f.left > 0 && f.voice.drive == before));
}
