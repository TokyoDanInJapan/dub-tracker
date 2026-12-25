use super::*;
#[test]
fn m15_normalization_grid_against_independent_quadrature() {
    let mut worst = 0f64;
    // Every 2D interpolation-cell centre, plus the four domain corners.
    let points = (0..256)
        .flat_map(|d| (0..40).map(move |b| ((d as f64 + 0.5) / 256., (b as f64 + 0.5) / 100.)))
        .chain([(0., 0.), (0., 0.4), (1., 0.), (1., 0.4)]);
    let sines: Vec<_> = (0..2048)
        .map(|i| (std::f64::consts::TAU * i as f64 / 2048.).sin())
        .collect();
    for (d, b) in points {
        let exact = 2.
            * sines
                .iter()
                .map(|s| ((1. + 8. * d) * (s + b)).tanh() * s)
                .sum::<f64>()
            / sines.len() as f64;
        let got = lookup_bias(&bias_table::NORM, d as f32, b as f32) as f64;
        worst = worst.max((20. * (got / exact).log10()).abs());
        let subtract = lookup_offset((1. + 8. * d as f32) * b as f32) as f64;
        assert!((subtract - ((1. + 8. * d) * b).tanh()).abs() < 0.000002);
    }
    println!("M15 2D normalization worst cell-centre error: {worst:.9} dB");
    assert!(worst < 0.01);
}
#[test]
fn m15_default_bias_matches_frozen_m13_arithmetic() {
    for sr in [22050., 48000., 96000., 192000.] {
        for initial in [0., 0.000001, 0.4, 1.] {
            let mut a = Drive::new(initial, 0.2, sr);
            let mut b = reference::Drive::new(initial, sr);
            for i in 0..32768 {
                if i % 2048 == 0 {
                    let target = [0., 0.01, 0.3, 0.5, 1., 0.][i / 2048 % 6];
                    a.retarget(target, 0.2);
                    b.retarget(target);
                }
                let x = (i as f32 * 0.123).sin();
                let frequency = [38.890873, 550., 1000., 4000.][i / 8192];
                assert_eq!(
                    a.process(x, frequency).to_bits(),
                    b.process(x, frequency).to_bits(),
                    "sr={sr}, initial={initial}, sample={i}"
                );
            }
        }
    }
}
#[test]
fn m15_bias_ramp_keeps_blocker_and_retargets_from_current_value() {
    for sr in [22050., 48000., 96000., 192000.] {
        let mut d = Drive::new(0.4, 0.2, sr);
        for i in 0..4096 {
            d.process((i as f32 * 0.03).sin(), 38.890873);
        }
        let history = (d.previous.to_bits(), d.high.to_bits());
        d.retarget(0.4, 0.);
        assert_eq!((d.previous.to_bits(), d.high.to_bits()), history);
        let n = d.ramp_frames;
        for i in 1..=n / 2 {
            d.process(0.3, 38.890873);
            assert!((d.offset - (0.2 - 0.2 * i as f32 / n as f32)).abs() < 0.000001);
        }
        let start = d.offset;
        d.retarget(0.8, 0.4);
        for i in 1..=n {
            let previous = d.previous;
            let high = d.high;
            d.process(0.3, 38.890873);
            let u = ((d.gain * (0.3 + d.offset)).tanh() - d.bias) / d.norm;
            let expected = dsp::zap(d.r * high + (1. + d.r) * 0.5 * (u - previous));
            assert_eq!(
                d.high.to_bits(),
                expected.to_bits(),
                "blocker recurrence sample {i}"
            );
            assert!((d.offset - (start + (0.4 - start) * i as f32 / n as f32)).abs() < 0.000001);
            if i % 16 == 0 {
                d.retarget(0.8, 0.4);
            }
        }
        assert_eq!(d.offset, 0.4);
        assert_eq!(d.value, 0.8);
        assert_eq!(d.left, 0);
        d.retarget(0., 0.2);
        for _ in 0..n {
            d.process(0.3, 38.890873);
        }
        assert_eq!(d.previous, 0.);
        assert_eq!(d.high, 0.);
    }
}
