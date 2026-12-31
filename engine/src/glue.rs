//! Stereo-linked glue compressor. Fixed-size state; detector stays warm in bypass.
use crate::contract::global as g;

fn zap(x: f64) -> f64 {
    if x.abs() < 1e-30 {
        0.
    } else {
        x
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Glue {
    sr: f64,
    hp: [[f64; 2]; 2],
    a1: f64,
    a2: f64,
    a3: f64,
    power: f64,
    average: f64,
    threshold: f64,
    slope: f64,
    attack: f64,
    release: f64,
    reduction: f64,
    wet: f64,
    target: f64,
    step: f64,
    remaining: usize,
    ramp_frames: usize,
}

impl Glue {
    pub fn new(sr: f32, globals: &[f32; 64]) -> Self {
        let sr = f64::from(sr);
        let mut glue = Self {
            sr,
            hp: [[0.; 2]; 2],
            a1: 0.,
            a2: 0.,
            a3: 0.,
            power: 0.,
            average: -(-1. / (sr * 0.010)).exp_m1(),
            threshold: 0.,
            slope: 0.,
            attack: 0.,
            release: 0.,
            reduction: 0.,
            wet: 0.,
            target: 0.,
            step: 0.,
            remaining: 0,
            ramp_frames: (sr * 0.010).ceil() as usize,
        };
        glue.configure(globals);
        glue.clear(globals[g::GLUE_ENABLED] == 1.);
        glue
    }

    pub fn clear(&mut self, enabled: bool) {
        self.hp = [[0.; 2]; 2];
        self.power = 0.;
        self.reduction = 0.;
        self.wet = if enabled { 1. } else { 0. };
        self.target = self.wet;
        self.step = 0.;
        self.remaining = 0;
    }

    // Called only on the absolute 16-frame grid (apart from construction).
    pub fn configure(&mut self, globals: &[f32; 64]) {
        let hp =
            (std::f64::consts::PI * f64::from(globals[g::GLUE_DETECTOR_HP_HZ]) / self.sr).tan();
        self.a1 = 1. / (1. + hp * (hp + std::f64::consts::SQRT_2));
        self.a2 = hp * self.a1;
        self.a3 = hp * self.a2;
        self.threshold = f64::from(globals[g::GLUE_THRESHOLD_DB]);
        self.slope = 1. - 1. / f64::from(globals[g::GLUE_RATIO]);
        self.attack = -(-1000. / (self.sr * f64::from(globals[g::GLUE_ATTACK_MS]))).exp_m1();
        self.release = -(-1000. / (self.sr * f64::from(globals[g::GLUE_RELEASE_MS]))).exp_m1();
    }

    fn curve(&self, level: f64) -> f64 {
        let d = level - self.threshold;
        if d < -3. {
            0.
        } else if d <= 3. {
            self.slope * (d + 3.).powi(2) / 12.
        } else {
            self.slope * d
        }
    }

    fn envelope(&mut self, target: f64) {
        let coefficient = if target > self.reduction {
            self.attack
        } else {
            self.release
        };
        self.reduction = zap(self.reduction + coefficient * (target - self.reduction));
    }

    fn ramp(&mut self, enabled: bool) {
        let target = if enabled { 1. } else { 0. };
        if target != self.target {
            self.target = target;
            self.remaining = self.ramp_frames;
            self.step = (target - self.wet) / self.ramp_frames as f64;
        }
        if self.remaining > 0 {
            self.remaining -= 1;
            self.wet = if self.remaining == 0 {
                self.target
            } else {
                self.target - self.remaining as f64 * self.step
            };
        }
    }

    /// None requests the engine's existing non-finite recovery. Validate before
    /// committing detector history. f64 also keeps finite f32 extremes safe.
    // Keep the shared master path inline in each strip-control specialization.
    #[inline(always)]
    pub fn process(&mut self, input: [f32; 2], enabled: bool) -> Option<[f32; 2]> {
        if !input.iter().all(|x| x.is_finite()) {
            return None;
        }
        let mut next = [[0.; 2]; 2];
        let mut power = 0.;
        for side in 0..2 {
            let x = f64::from(input[side]);
            let [s1, s2] = self.hp[side];
            let v3 = x - s2;
            let band = self.a1 * s1 + self.a2 * v3;
            let low = s2 + self.a2 * s1 + self.a3 * v3;
            next[side] = [zap(2. * band - s1), zap(2. * low - s2)];
            let high = x - std::f64::consts::SQRT_2 * band - low;
            power += high * high * 0.5;
        }
        let power = zap(self.power + self.average * (power - self.power));
        if !power.is_finite() || !next.iter().flatten().all(|x| x.is_finite()) {
            return None;
        }
        self.hp = next;
        self.power = power;
        self.envelope(self.curve(10. * power.max(1e-12).log10()));
        self.ramp(enabled);
        if self.wet == 0. {
            return Some(input);
        }
        let gain = 10f64.powf(-self.reduction / 20.);
        Some(input.map(|x| {
            let x = f64::from(x);
            (x + self.wet * (x * gain - x)) as f32
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn globals() -> [f32; 64] {
        let mut values = [0.; 64];
        for s in g::SPECS {
            values[s.index] = s.default;
        }
        values[g::GLUE_ENABLED] = 1.;
        values
    }
    // Digital Butterworth reference: bilinear s = j tan(pi*f/fs)/tan(pi*fc/fs).
    fn hp_power(sr: f64, hz: f64, corner: f64) -> f64 {
        let w = (std::f64::consts::PI * hz / sr).tan() / (std::f64::consts::PI * corner / sr).tan();
        w.powi(4) / (1. + w.powi(4))
    }
    fn sine(i: usize, hz: f64, sr: f64) -> f32 {
        (std::f64::consts::TAU * hz * i as f64 / sr).sin() as f32
    }
    #[test]
    fn detector_matches_digital_reference_stereo_levels_and_ten_ms_average() {
        for sr in [8000., 48000., 192000.] {
            for corner in [20., 90., 300.] {
                for hz in [corner * 0.5, corner, corner * 2., 1500.] {
                    for right in [0., 1., -1., 0.25] {
                        let mut p = globals();
                        p[g::GLUE_DETECTOR_HP_HZ] = corner as f32;
                        let mut glue = Glue::new(sr as f32, &p);
                        let n = sr as usize;
                        let mut mean = 0.;
                        for i in 0..n * 2 {
                            let x = sine(i, hz, sr);
                            glue.process([x, x * right], true).unwrap();
                            if i >= n {
                                mean += glue.power;
                            }
                        }
                        let expected =
                            0.5 * (1. + f64::from(right).powi(2)) * 0.5 * hp_power(sr, hz, corner);
                        let error_db = 10. * (mean / n as f64 / expected).log10();
                        assert!(
                            error_db.abs() < 0.1,
                            "{sr} {corner} {hz} {right}: {error_db}"
                        );
                    }
                }
            }
        }
    }
    #[test]
    fn detector_transient_matches_independent_biquad_and_ten_ms_power_reference() {
        for sr in [8000., 48000., 192000.] {
            let mut glue = Glue::new(sr as f32, &globals());
            let w = std::f64::consts::TAU * 90. / sr;
            let alpha = w.sin() / std::f64::consts::SQRT_2;
            let a0 = 1. + alpha;
            let b0 = (1. + w.cos()) / (2. * a0);
            let a1 = -2. * w.cos() / a0;
            let a2 = (1. - alpha) / a0;
            let mut history = [[0.; 4]; 2];
            let average = (-1. / (sr * 0.010)).exp();
            let mut expected = 0.;
            for i in 0..sr as usize {
                let x = if i < sr as usize / 2 {
                    sine(i, 1700., sr)
                } else {
                    0.
                };
                let input = [x, x * -0.25];
                let mut power = 0.;
                for side in 0..2 {
                    let [x1, x2, y1, y2] = history[side];
                    let x = f64::from(input[side]);
                    let y = b0 * (x - 2. * x1 + x2) - a1 * y1 - a2 * y2;
                    history[side] = [x, x1, y, y1];
                    power += y * y / 2.;
                }
                expected = average * expected + (1. - average) * power;
                glue.process(input, false).unwrap();
                assert!((glue.power - expected).abs() < 1e-9, "{sr} frame {i}");
            }
        }
    }

    #[test]
    fn steady_sines_follow_quadratic_knee_including_boundaries_and_ratio_extremes() {
        for ratio in [1., 2., 4.] {
            for d in [-12., -3.1, -3., -2.9, 0., 2.9, 3., 3.1, 12.] {
                let mut p = globals();
                p[g::GLUE_THRESHOLD_DB] = -18.;
                p[g::GLUE_RATIO] = ratio;
                p[g::GLUE_RELEASE_MS] = 50.;
                p[g::GLUE_ATTACK_MS] = 5.;
                let mut glue = Glue::new(48000., &p);
                let level = -18. + d;
                let amplitude =
                    (2. * 10f64.powf(level / 10.) / hp_power(48000., 2000., 90.)).sqrt() as f32;
                let mut input_power = 0.;
                let mut output_power = 0.;
                for i in 0..48000 {
                    let x = amplitude * sine(i, 2000., 48000.);
                    let out = glue.process([x, -x], true).unwrap();
                    assert_eq!(out[0], -out[1]);
                    if i >= 24000 {
                        input_power += f64::from(x).powi(2);
                        output_power += f64::from(out[0]).powi(2);
                    }
                }
                let k = 1. - 1. / f64::from(ratio);
                let expected = if d < -3. {
                    0.
                } else if d <= 3. {
                    k * (d + 3.).powi(2) / 12.
                } else {
                    k * d
                };
                let actual = 10. * (input_power / output_power).log10();
                assert!(
                    (actual - expected).abs() < 0.25,
                    "ratio={ratio}, d={d}: {actual} vs {expected}"
                );
            }
        }
    }
    #[test]
    fn injected_reduction_steps_measure_attack_and_release_time_constants() {
        for sr in [8000., 48000., 192000.] {
            for (attack, release) in [(5., 50.), (30., 200.), (100., 1000.)] {
                let mut p = globals();
                p[g::GLUE_ATTACK_MS] = attack;
                p[g::GLUE_RELEASE_MS] = release;
                let mut glue = Glue::new(sr, &p);
                for (target, ms, start) in [(12., attack, 0.), (0., release, 12.)] {
                    glue.reduction = start;
                    let threshold = target + (start - target) / std::f64::consts::E;
                    let mut frames = 0;
                    loop {
                        glue.envelope(target);
                        frames += 1;
                        if (target > start && glue.reduction >= threshold)
                            || (target < start && glue.reduction <= threshold)
                        {
                            break;
                        }
                        assert!(frames < (sr * ms * 0.002) as usize);
                    }
                    let expected = f64::from(sr) * f64::from(ms) / 1000.;
                    assert!((frames as f64 / expected - 1.).abs() < 0.1);
                }
            }
        }
    }
    #[test]
    fn ramp_has_exact_length_bounded_steps_and_continuous_rapid_reversals() {
        for sr in [8000., 22050., 48000., 192000.] {
            let mut glue = Glue::new(sr, &globals());
            glue.clear(false);
            let n = (f64::from(sr) * 0.010).ceil() as usize;
            for (on, frames) in [
                (true, n),
                (false, n / 3),
                (true, 7),
                (false, 1),
                (true, n),
                (false, n),
            ] {
                let start = glue.wet;
                let target = if on { 1. } else { 0. };
                for i in 1..=frames {
                    let previous = glue.wet;
                    glue.process([0.5, -0.25], on).unwrap();
                    assert!((glue.wet - previous).abs() <= 1. / n as f64 + 1e-14);
                    assert!(
                        (glue.wet - (start + (target - start) * i as f64 / n as f64)).abs() < 1e-12
                    );
                    if i < n {
                        assert_ne!(glue.wet, target);
                    }
                }
                if frames == n {
                    assert_eq!(glue.wet, target);
                    assert_eq!(glue.remaining, 0);
                }
            }
        }
    }
    #[test]
    fn bypass_is_bit_exact_with_warm_detector_and_linked_asymmetric_gain() {
        let mut bypass = Glue::new(48000., &globals());
        bypass.clear(false);
        let mut active = Glue::new(48000., &globals());
        for i in 0..48000 {
            let x = sine(i, 1000., 48000.);
            let input = [x, x * -0.25];
            assert_eq!(
                bypass.process(input, false).unwrap().map(f32::to_bits),
                input.map(f32::to_bits)
            );
            let out = active.process(input, true).unwrap();
            assert!((out[0] * -0.25 - out[1]).abs() < 1e-7);
            assert_eq!(bypass.power, active.power);
            assert_eq!(bypass.reduction, active.reduction);
        }
        assert!(bypass.reduction > 3.);
        for x in [
            0.,
            -0.,
            f32::from_bits(1),
            -f32::from_bits(1),
            f32::MAX,
            -f32::MAX,
        ] {
            assert_eq!(
                bypass.process([x; 2], false).unwrap()[0].to_bits(),
                x.to_bits()
            );
        }
    }
    #[test]
    fn nonfinite_detector_input_rejected_before_history_commit_and_reset_recovers() {
        let mut glue = Glue::new(48000., &globals());
        glue.process([1., -0.25], true).unwrap();
        for x in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
            let hp = glue.hp;
            let power = glue.power;
            assert!(glue.process([x, 1.], true).is_none());
            assert!(glue.process([1., x], true).is_none());
            assert_eq!(glue.hp, hp);
            assert_eq!(glue.power, power);
        }
        // Inject detector arithmetic overflow, never allow it into the histories.
        glue.hp[0] = [f64::MAX; 2];
        let hp = glue.hp;
        assert!(glue.process([1.; 2], true).is_none());
        assert_eq!(glue.hp, hp);
        glue.clear(true);
        for _ in 0..100 {
            assert!(glue
                .process([f32::MAX, -f32::MAX], true)
                .unwrap()
                .iter()
                .all(|x| x.is_finite()));
        }
        glue.clear(false);
        for _ in 0..100 {
            assert_eq!(glue.process([0.; 2], false), Some([0.; 2]));
        }
        glue.hp = [[1e-100; 2]; 2];
        glue.power = 1e-100;
        glue.reduction = 1e-100;
        glue.process([0.; 2], false).unwrap();
        assert_eq!(glue.hp, [[0.; 2]; 2]);
        assert_eq!(glue.power, 0.);
        assert_eq!(glue.reduction, 0.);
    }
}
