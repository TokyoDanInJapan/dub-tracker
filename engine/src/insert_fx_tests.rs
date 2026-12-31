use super::*;
use crate::contract as c;
const SR: f32 = 48000.;
const RATES: [f32; 4] = [22050., 44100., 48000., 192000.];
fn defaults(kind: u32, set: &[(usize, f32)]) -> [f32; 15] {
    let mut p = [0.; 15];
    for s in c::insert_specs(kind).unwrap() {
        p[s.index] = s.default;
    }
    for &(i, v) in set {
        p[i] = v;
    }
    p
}
fn tone(hz: f32, i: usize, sr: f32) -> f32 {
    (std::f64::consts::TAU * hz as f64 * i as f64 / sr as f64).sin() as f32
}
fn noise(seed: &mut crate::dsp::Rng) -> [f32; 2] {
    [seed.bipolar(), seed.bipolar()]
}
fn rms(x: &[f32]) -> f64 {
    (x.iter().map(|&v| (v as f64).powi(2)).sum::<f64>() / x.len() as f64).sqrt()
}
fn db(x: f64) -> f64 {
    20. * x.log10()
}

#[test]
fn fast_logarithm_and_power_are_accurate() {
    for i in -12000..12000 {
        let x = i as f32 * 0.001 * 6.;
        let exact = 2f64.powf(x as f64);
        assert!((exp2(x) as f64 / exact - 1.).abs() < 1e-6, "exp2({x})");
        let v = exact as f32;
        assert!(
            (log2(v) as f64 - (v as f64).log2()).abs() < 1e-5,
            "log2({v})"
        );
    }
    assert_eq!([log2(1.), exp2(0.)], [0., 1.]);
}

/// Output level of a settled tone, in dB against its input.
fn compressed(level: f32, set: &[(usize, f32)]) -> f64 {
    use c::insert_compressor as i;
    let mut all = vec![(i::RELEASE, 2.), (i::ATTACK, 0.0001)];
    all.extend_from_slice(set);
    let p = defaults(i::TYPE_ID, &all);
    let mut fx = Compressor::default();
    fx.configure(&p, SR);
    let peak = 10f32.powf(level / 20.);
    let mut y = Vec::new();
    for n in 0..96000 {
        let x = peak * tone(1000., n, SR);
        let out = fx.process([x, x], &[]);
        if n >= 48000 {
            y.push(out[0]);
        }
    }
    db(rms(&y) * 2f64.sqrt()) - level as f64
}

#[test]
fn compressor_follows_its_curve() {
    use c::insert_compressor as i;
    // Above the knee: (1 - 1/ratio) of the excess. At the threshold: an eighth of slope x knee.
    for (level, ratio, knee, expected) in [
        (-6., 4., 0., -9.),
        (-6., 4., 6., -9.),
        (0., 20., 6., -17.1),
        (-18., 4., 12., -1.125),
        (-30., 4., 6., 0.),
        (-6., 1., 6., 0.),
    ] {
        let got = compressed(level, &[(i::RATIO, ratio), (i::KNEE, knee)]);
        assert!(
            (got - expected).abs() < 0.1,
            "{level} {ratio} {knee}: {got}"
        );
    }
    let lifted = compressed(-30., &[(i::MAKEUP, 6.)]);
    assert!((lifted - 6.).abs() < 0.001);
}

#[test]
fn compressor_is_exact_below_its_threshold_and_links_its_sides() {
    let p = defaults(c::insert_compressor::TYPE_ID, &[]);
    let mut fx = Compressor::default();
    fx.configure(&p, SR);
    let mut rng = crate::dsp::Rng::new(3);
    for _ in 0..10000 {
        let x = noise(&mut rng).map(|v| v * 0.08);
        assert_eq!(fx.process(x, &[]).map(f32::to_bits), x.map(f32::to_bits));
    }
    for _ in 0..10000 {
        let y = fx.process([0.9, 0.01], &[]);
        assert!((y[0] / y[1] - 90.).abs() < 0.01);
    }
    assert!(fx.reduction > 10. && !fx.is_idle());
}

#[test]
fn compressor_times_and_release_to_idle() {
    use c::insert_compressor as i;
    for sr in RATES {
        let p = defaults(
            i::TYPE_ID,
            &[(i::ATTACK, 0.01), (i::RELEASE, 0.1), (i::KNEE, 0.)],
        );
        let mut fx = Compressor::default();
        fx.configure(&p, sr);
        let whole = 0.75 * 18.;
        for _ in 0..(0.01 * sr) as usize {
            fx.process([1., 1.], &[]);
        }
        assert!(
            (fx.reduction / whole - 0.632).abs() < 0.01,
            "attack at {sr}"
        );
        for _ in 0..(0.2 * sr) as usize {
            fx.process([1., 1.], &[]);
        }
        for _ in 0..(0.1 * sr) as usize {
            fx.process([0.; 2], &[]);
        }
        assert!(
            (fx.reduction / whole - 0.368).abs() < 0.01,
            "release at {sr}"
        );
        for _ in 0..(1.5 * sr) as usize {
            fx.process([0.; 2], &[]);
        }
        assert!(fx.is_idle());
    }
}

#[test]
fn compressor_ducks_under_another_channel_and_can_ignore_its_bass() {
    use c::insert_compressor as i;
    let run = |set: &[(usize, f32)], hz: f32| {
        let mut all = vec![(i::SOURCE, 2.), (i::ATTACK, 0.001)];
        all.extend_from_slice(set);
        let p = defaults(i::TYPE_ID, &all);
        let mut fx = Compressor::default();
        fx.configure(&p, SR);
        assert!(!fx.is_idle(), "another channel can wake it");
        let mut buses = [[0f32; 2]; 64];
        // Silence on the source leaves this channel alone, however loud it is.
        assert_eq!(fx.process([1., 1.], &buses), [1., 1.]);
        for n in 0..24000 {
            buses[2] = [tone(hz, n, SR); 2];
            fx.process([0.1, 0.1], &buses);
        }
        fx.reduction
    };
    assert!(run(&[], 50.) > 10.);
    assert!(run(&[(i::DETECTOR_HZ, 1000.)], 50.) < 0.5);
    assert!(run(&[(i::DETECTOR_HZ, 200.)], 3000.) > 10.);
}

fn chorus(set: &[(usize, f32)], sr: f32) -> (Chorus, Vec<f32>) {
    let p = defaults(c::insert_chorus::TYPE_ID, set);
    (Chorus::new(&p, sr), vec![0.; 2 * line_frames(sr)])
}

#[test]
fn chorus_delays_by_the_set_time_and_its_line_is_long_enough() {
    use c::insert_chorus as i;
    for sr in RATES {
        for (delay, depth, spread) in [(1., 0., 0.), (10., 0., 1.), (20., 0., 0.), (20., 8., 1.)] {
            let (mut fx, mut line) = chorus(
                &[
                    (i::MODE, 1.),
                    (i::DELAY, delay),
                    (i::DEPTH, depth),
                    (i::SPREAD, spread),
                    (i::RATE, 0.02),
                ],
                sr,
            );
            let mut centre = [0f64; 2];
            let mut sum = [0f64; 2];
            for n in 0..line_frames(sr) + 8 {
                let x = if n == 0 { [1., 1.] } else { [0.; 2] };
                let y = fx.process(x, &mut line);
                for side in 0..2 {
                    centre[side] += n as f64 * y[side] as f64;
                    sum[side] += y[side] as f64;
                }
            }
            for side in 0..2 {
                let ms = centre[side] / sum[side] / sr as f64 * 1000.;
                let expected = delay + depth * 0.5;
                assert!((sum[side] - 1.).abs() < 0.01, "{sum:?}");
                assert!(
                    (ms - expected as f64).abs() < 0.12,
                    "{sr} {delay} {depth}: {ms}"
                );
            }
        }
    }
}

#[test]
fn vibrato_bends_the_pitch_by_the_analytic_amount_and_spread_separates_the_sides() {
    use c::insert_chorus as i;
    // The delay moves by pi x rate x depth at most: 1 Hz and 4 ms is 1.26 %.
    let (mut fx, mut line) = chorus(
        &[
            (i::MODE, 1.),
            (i::RATE, 1.),
            (i::DEPTH, 4.),
            (i::SPREAD, 1.),
        ],
        SR,
    );
    let mut last = [0f32; 2];
    let mut crossing = [0f64; 2];
    let mut hz = [Vec::new(), Vec::new()];
    for n in 0..96000 {
        let x = tone(1000., n, SR);
        let y = fx.process([x, x], &mut line);
        for side in 0..2 {
            if n > 4000 && last[side] < 0. && y[side] >= 0. {
                let at = n as f64 - (y[side] / (y[side] - last[side])) as f64;
                if crossing[side] > 0. {
                    hz[side].push((n, SR as f64 / (at - crossing[side])));
                }
                crossing[side] = at;
            }
            last[side] = y[side];
        }
    }
    for side in &hz {
        let top = side.iter().map(|v| v.1).fold(0., f64::max);
        let bottom = side.iter().map(|v| v.1).fold(1e9, f64::min);
        assert!(
            (top - 1012.6).abs() < 1.5 && (bottom - 987.4).abs() < 1.5,
            "{bottom} {top}"
        );
    }
    // Opposite movement: one side is sharp while the other is flat.
    let (a, b) = (hz[0][100].1 - 1000., hz[1][100].1 - 1000.);
    assert!(a * b < 0., "{a} {b}");
}

#[test]
fn chorus_low_cut_keeps_the_bass_steady_and_the_level_is_even() {
    use c::insert_chorus as i;
    let level = |set: &[(usize, f32)], hz: Option<f32>| {
        let (mut fx, mut line) = chorus(set, SR);
        let mut rng = crate::dsp::Rng::new(9);
        let (mut x_all, mut y_all) = (Vec::new(), Vec::new());
        for n in 0..240000 {
            let x = hz.map_or_else(|| noise(&mut rng), |hz| [tone(hz, n, SR); 2]);
            let y = fx.process(x, &mut line);
            if n > 4800 {
                x_all.push(x[0]);
                y_all.push(y[0]);
            }
        }
        db(rms(&y_all) / rms(&x_all))
    };
    // White noise loses a little to the interpolator at the top of the band.
    let even = level(&[], None);
    println!("chorus on white noise: {even:.3} dB");
    assert!((-0.8..0.1).contains(&even), "{even}");
    // With the cut, 50 Hz is the dry sound alone, 3 dB down.
    let bass = level(&[(i::LOW_CUT, 1000.)], Some(50.));
    assert!((bass + 3.).abs() < 0.6, "{bass}");
}

#[test]
fn chorus_feedback_stays_finite_and_ends_in_silence() {
    use c::insert_chorus as i;
    for sr in RATES {
        for feedback in [-0.9, 0.9] {
            let (mut fx, mut line) = chorus(
                &[
                    (i::FEEDBACK, feedback),
                    (i::DEPTH, 8.),
                    (i::RATE, 8.),
                    (i::LOW_CUT, 100.),
                    (i::DELAY, 1.),
                ],
                sr,
            );
            let mut rng = crate::dsp::Rng::new(5);
            let mut peak = 0f32;
            for _ in 0..(0.5 * sr) as usize {
                let y = fx.process(noise(&mut rng), &mut line);
                assert!(y.iter().all(|v| v.is_finite()));
                peak = peak.max(y[0].abs());
            }
            assert!(peak < 20.);
            let mut n = 0;
            while !fx.is_idle() {
                fx.process([0.; 2], &mut line);
                n += 1;
                assert!((n as f32) < 20. * sr);
            }
            let phase = fx.phase;
            assert_eq!(fx.process([0.; 2], &mut line), [0.; 2]);
            assert_eq!(fx.phase, phase, "an idle state does not move");
        }
    }
}

#[test]
fn crusher_holds_at_its_rate_quantises_and_can_be_exact() {
    use c::insert_crusher as i;
    let mut rng = crate::dsp::Rng::new(7);
    let p = defaults(i::TYPE_ID, &[(i::BITS, 16.), (i::RATE, 48000.)]);
    for sr in RATES {
        let mut fx = Crusher::new(&p, sr);
        for _ in 0..5000 {
            let x = noise(&mut rng);
            assert_eq!(fx.process(x).map(f32::to_bits), x.map(f32::to_bits));
        }
        let mut fx = Crusher::new(
            &defaults(i::TYPE_ID, &[(i::BITS, 4.), (i::RATE, 1000.)]),
            sr,
        );
        let mut changes = 0;
        let mut last = [9f32; 2];
        for _ in 0..sr as usize {
            let y = fx.process(noise(&mut rng));
            assert_eq!(y[0] * 8., (y[0] * 8.).round());
            changes += (y != last) as u32;
            last = y;
        }
        // Two equal 4-bit pairs in a row happen about once in 200.
        assert!((970..=1001).contains(&changes), "{sr}: {changes}");
    }
}

/// A strip may be skipped while a slot is idle, so an idle state must stay as it is.
#[test]
fn skipping_idle_frames_matches_processing_them() {
    use c::{insert_chorus as ch, insert_compressor as co, insert_crusher as cr};
    for (kind, set) in [
        (
            co::TYPE_ID,
            vec![(co::DETECTOR_HZ, 300.), (co::RELEASE, 0.02)],
        ),
        (ch::TYPE_ID, vec![(ch::FEEDBACK, 0.4), (ch::LOW_CUT, 400.)]),
        (cr::TYPE_ID, vec![(cr::RATE, 3000.)]),
    ] {
        let p = defaults(kind, &set);
        let mut skipped = Fx::new(kind, &p, SR);
        let mut forced = skipped;
        let mut lines = [vec![0.; 2 * line_frames(SR)], vec![0.; 2 * line_frames(SR)]];
        let mut rng = crate::dsp::Rng::new(11);
        let mut idle = 0;
        for n in 0..400000 {
            let x = if n % 130000 < 700 {
                noise(&mut rng)
            } else {
                [0.; 2]
            };
            let expected = forced.process(x, &[], &mut lines[1]);
            let actual = if x == [0.; 2] && skipped.is_idle() {
                idle += 1;
                [0.; 2]
            } else {
                skipped.process(x, &[], &mut lines[0])
            };
            assert_eq!(actual, expected, "type {kind} frame {n}");
        }
        assert!(idle > 100000, "type {kind} was idle for {idle}");
    }
}
