//! M15: variable bias with an exact M13 default path; a wet-only DC blocker, finite live ramp, and frequency-dependent mix.
use crate::dsp;
#[path = "sub_drive_bias_table.rs"]
mod bias_table;
#[path = "sub_drive_table.rs"]
mod table;

#[derive(Clone, Copy, Default)]
#[cfg_attr(test, derive(Debug, PartialEq))]
pub(crate) struct Drive {
    value: f32,
    target: f32,
    step: f32,
    left: u32,
    ramp_frames: u32,
    offset: f32,
    offset_target: f32,
    offset_step: f32,
    gain: f32,
    bias: f32,
    norm: f32,
    r: f32,
    off: f32,
    previous: f32,
    high: f32,
}
fn lookup(table: &[f32; 257], d: f32) -> f32 {
    let position = d * 256.;
    let i = (position as usize).min(255);
    table[i] + (table[i + 1] - table[i]) * (position - i as f32)
}
// Bilinear interpolation of the wet unit-sine fundamental, not of its inverse.
fn lookup_bias(table: &[[f32; 257]; 41], d: f32, b: f32) -> f32 {
    let position = b * 100.;
    let i = (position as usize).min(39);
    let a = lookup(&table[i], d);
    a + (lookup(&table[i + 1], d) - a) * (position - i as f32)
}
fn lookup_offset(gb: f32) -> f32 {
    let position = gb * (1024. / 3.6);
    let i = (position as usize).min(1023);
    let table = &bias_table::OFFSET;
    table[i] + (table[i + 1] - table[i]) * (position - i as f32)
}
impl Drive {
    pub fn new(value: f32, offset: f32, sr: f32) -> Self {
        let mut drive = Self {
            value,
            target: value,
            offset,
            offset_target: offset,
            ramp_frames: (0.020 * sr).round().max(1.) as u32,
            r: (-std::f32::consts::TAU * 5. / sr).exp(),
            off: 1000f32.min(sr / 32.),
            ..Self::default()
        };
        drive.constants();
        drive
    }
    fn constants(&mut self) {
        self.gain = 1. + 8. * self.value;
        // Preserve both the settled tanh and the ramp lookup of the M13 path.
        if self.offset == 0.2 {
            self.bias = if self.left == 0 {
                (self.gain * 0.2).tanh()
            } else {
                lookup(&table::BIAS, self.value)
            };
            self.norm = lookup(&table::NORM, self.value);
        } else {
            self.bias = if self.left == 0 {
                (self.gain * self.offset).tanh()
            } else {
                lookup_offset(self.gain * self.offset)
            };
            self.norm = lookup_bias(&bias_table::NORM, self.value, self.offset);
        }
    }
    pub fn retarget(&mut self, value: f32, offset: f32) {
        if self.target != value || self.offset_target != offset {
            self.target = value;
            self.offset_target = offset;
            self.left = self.ramp_frames;
            self.step = (value - self.value) / self.left as f32;
            self.offset_step = (offset - self.offset) / self.left as f32;
        }
    }

    fn fade(&self, frequency: f32) -> f32 {
        let t = (2. * frequency / self.off - 1.).clamp(0., 1.);
        1. - t * t * (3. - 2. * t)
    }
    pub fn process(&mut self, x: f32, frequency: f32) -> f32 {
        if self.left > 0 {
            self.left -= 1;
            self.value = if self.left == 0 {
                self.target
            } else {
                self.target - self.step * self.left as f32
            };
            self.offset = if self.left == 0 || self.offset_step == 0. {
                self.offset_target
            } else {
                self.offset_target - self.offset_step * self.left as f32
            };
            self.constants();
        }
        if self.value == 0. {
            self.previous = 0.;
            self.high = 0.;
            return x;
        }
        let u = ((self.gain * (x + self.offset)).tanh() - self.bias) / self.norm;
        self.high = dsp::zap(self.r * self.high + (1. + self.r) * 0.5 * (u - self.previous));
        self.previous = u;
        let w = (2. * self.value).min(1.) * self.fade(frequency);
        // Keep blocker history even while the frequency fade is fully dry.
        if w == 0. {
            x
        } else {
            x + w * (self.high - x)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn normalization_table_against_independent_quadrature() {
        let mut worst = 0f64;
        for i in 0..=2048 {
            let d = i as f64 / 2048.;
            let n = 8192;
            let exact = (0..n)
                .map(|j| {
                    let s = (std::f64::consts::TAU * j as f64 / n as f64).sin();
                    ((1. + 8. * d) * (s + 0.2)).tanh() * s
                })
                .sum::<f64>()
                * 2.
                / n as f64;
            let got = lookup(&table::NORM, d as f32) as f64;
            worst = worst.max((20. * (got / exact).log10()).abs());
            assert!(
                (lookup(&table::BIAS, d as f32) as f64 - ((1. + 8. * d) * 0.2).tanh()).abs()
                    < 0.00001
            );
        }
        println!("g_norm worst interpolation error: {worst:.9} dB");
        assert!(worst < 0.001);
        for (d, expected) in [(0.25, 1.1766), (0.5, 1.2240), (1., 1.2405)] {
            assert!((lookup(&table::NORM, d) - expected).abs() < 0.00005);
        }
    }
    #[test]
    fn finite_ramp_retarget_exact_zero_and_creation() {
        for sr in [22050., 48000., 96000., 192000.] {
            let mut d = Drive::new(0.5, 0.2, sr);
            assert_eq!(d.value, 0.5);
            assert_eq!(d.left, 0);
            d.retarget(1., 0.2);
            let n = d.ramp_frames;
            for i in 1..=n / 2 {
                d.process(0.7, 55.);
                assert!((d.value - (0.5 + 0.5 * i as f32 / n as f32)).abs() < 0.00003);
            }
            let start = d.value;
            d.retarget(0., 0.2);
            for i in 1..=n {
                let got = d.process(0.7, 55.);
                assert!((d.value - start * (1. - i as f32 / n as f32)).abs() < 0.00005);
                if i == n {
                    assert_eq!(got.to_bits(), 0.7f32.to_bits());
                }
                if i % 16 == 0 {
                    d.retarget(0., 0.2);
                }
            }
            assert_eq!(d.value, 0.);
            assert_eq!(d.left, 0);
            assert_eq!(d.high, 0.);
            assert_eq!(d.previous, 0.);
            for x in [-0., 0., -0.7, 0.1, 1.] {
                assert_eq!(d.process(x, 55.).to_bits(), x.to_bits());
            }
        }
    }
    #[test]
    fn blocker_formula_dc_rejection_fade_and_history() {
        for sr in [8000., 22050., 48000., 96000., 192000.] {
            let mut d = Drive::new(0.5, 0.2, sr);
            let r = (-std::f32::consts::TAU * 5. / sr).exp();
            let mut previous = 0.;
            let mut high = 0.;
            for i in 0..sr as usize {
                let x = if i < 100 { 0.2 } else { 0.7 };
                let u = ((5f32 * (x + 0.2)).tanh() - d.bias) / d.norm;
                high = dsp::zap(r * high + (1. + r) * 0.5 * (u - previous));
                previous = u;
                let y = d.process(x, 55.);
                assert_eq!(y.to_bits(), (x + (high - x)).to_bits());
            }
            assert!(d.high.abs() < 1e-6);
            assert_eq!(d.fade(d.off / 2.), 1.);
            assert_eq!(d.fade(d.off), 0.);
            assert_eq!(d.fade(d.off * 0.75), 0.5);
            let before = d.high;
            assert_eq!(d.process(-0.3, d.off).to_bits(), (-0.3f32).to_bits());
            assert_ne!(before, d.high);
            for i in 0..=1000 {
                let f = d.off * i as f32 / 500.;
                let t = ((f - d.off / 2.) / (d.off / 2.)).clamp(0., 1.);
                assert!((d.fade(f) - (1. - t * t * (3. - 2. * t))).abs() < 1e-6);
            }
        }
    }
}

#[cfg(test)]
#[path = "sub_drive_m15_tests.rs"]
mod m15_tests;
#[cfg(test)]
#[path = "sub_drive_m13_reference.rs"]
mod reference;
