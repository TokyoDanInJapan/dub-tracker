use super::*;

fn demo(name: &str) -> Engine {
    let root = std::env::var("TMPDIR").unwrap();
    let bytes = std::fs::read(format!("{root}/m17/{name}.dubt")).unwrap();
    let mut e = Engine::new(48000.);
    e.upload[..bytes.len()].copy_from_slice(&bytes);
    assert_eq!(e.load(bytes.len(), 1, 1), 0);
    if e.active != 0 {
        assert_eq!(e.load(bytes.len(), 1, 2), 0);
    }
    e
}

#[test]
fn m17_reported_cuts_match_existing_fresh_voice_oracle() {
    for (name, order) in [("low-drift", 16), ("salt-lantern", 6)] {
        let mut actual = demo(name);
        actual.set_live(c::global::NOTE_CHASE as u32, 1.);
        actual.play_chased(order, 0, 1);
        while !actual.chase.ready {
            actual.process(128);
        }
        let mut reference = super::note_chase_tests::audio_reference(
            demo(name),
            order * c::ROWS,
            actual.frame,
            false,
        );
        for block in 0..128 {
            actual.process(128);
            for i in 0..128 {
                reference.clock();
                let (l, r) = reference.sample();
                assert_eq!(
                    [l.to_bits(), r.to_bits()],
                    [actual.out_l[i].to_bits(), actual.out_r[i].to_bits()],
                    "{name}, block {block}, sample {i}"
                );
                reference.frame += 1;
            }
        }
    }
}

use crate::dsp::{Bell, Rng};
// Periodic deterministic white noise: projecting a complete period measures
// H(f) without leakage or an FFT dependency. Two periods settle the filter.
#[test]
fn m17_eq_white_noise_response_and_exact_bypass() {
    let mut rng = Rng::new(91);
    let input: Vec<f32> = (0..48000).map(|_| rng.bipolar()).collect();
    for q in [4., 5.] {
        let mut bell = Bell::default();
        bell.configure_q(933., -9., q, 48000.);
        for _ in 0..2 {
            for &x in &input {
                bell.process(0, x);
            }
        }
        let output: Vec<_> = input.iter().map(|&x| bell.process(0, x)).collect();
        let mut dbs = Vec::new();
        for hz in [635., 933., 1270.] {
            let projection = |samples: &[f32]| {
                let (mut re, mut im) = (0., 0.);
                for (i, &x) in samples.iter().enumerate() {
                    let a = std::f64::consts::TAU * hz * i as f64 / 48000.;
                    re += x as f64 * a.cos();
                    im += x as f64 * a.sin();
                }
                re.hypot(im)
            };
            dbs.push(20. * (projection(&output) / projection(&input)).log10());
        }
        println!("Q={q}: 635/933/1270 Hz dB = {dbs:?}");
        assert!((dbs[1] + 9.).abs() < 0.2);
        if q == 5. {
            assert!(dbs[0] > -1. && dbs[2] > -1.);
        } else {
            assert!((dbs[2] + 1.36327).abs() < 0.01);
        }
        bell.configure_q(933., 0., q, 48000.);
        for &x in &input {
            assert_eq!(bell.process(0, x).to_bits(), x.to_bits());
        }
    }
}

#[test]
fn m17_smoothed_q_configures_the_audio_bell() {
    let mut e = Engine::new(48000.);
    e.set_live(256 + c::channel::EQ_HZ as u32, 933.);
    e.set_live(256 + c::channel::EQ_DB as u32, -9.);
    e.set_live(256 + c::channel::EQ_Q as u32, 4.);
    for _ in 0..256 {
        e.process(128);
    }
    let mut actual = e.channel_eq[0];
    let mut expected = Bell::default();
    let p = &e.params.channel[0];
    expected.configure_q(
        p[c::channel::EQ_HZ].value,
        p[c::channel::EQ_DB].value,
        p[c::channel::EQ_Q].value,
        48000.,
    );
    for i in 0..8192 {
        let x = if i == 0 { 1. } else { 0. };
        assert!((actual.process(0, x) - expected.process(0, x)).abs() < 0.000001);
    }
}
