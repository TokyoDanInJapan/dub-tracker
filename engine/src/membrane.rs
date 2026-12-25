//! Latched M11 modal synthesis and recurrence-based pitch stages.
//! f64 recurrences avoid cumulative amplitude error at long ring times.
use crate::contract::inst_membrane;
#[derive(Clone, Copy, Default)]
pub(crate) struct PitchStage {
    remaining: u64,
    first: bool,
    first_decay: f64,
    decay: f64,
    difference: f64,
    end: f64,
    enabled: bool,
}
impl PitchStage {
    pub fn new(start: f32, end: f32, delay: f32, time: f32, sr: f32) -> Self {
        if start == 0. && end == 0. {
            return Self::default();
        }
        let hold = delay as f64 * sr as f64;
        let time = time as f64 * sr as f64;
        Self {
            remaining: hold.floor() as u64 + 1,
            first: true,
            first_decay: (-(1. - hold.fract()) / time).exp(),
            decay: (-1. / time).exp(),
            difference: (start as f64 - end as f64),
            end: end as f64,
            enabled: start != 0. || end != 0.,
        }
    }
    pub fn enabled(&self) -> bool {
        self.enabled
    }
    pub fn next(&mut self) -> f32 {
        semitone_ratio(self.next_offset())
    }
    pub fn next_offset(&mut self) -> f64 {
        if self.remaining > 0 {
            self.remaining -= 1;
        } else if self.first {
            self.difference = decay(self.difference, self.first_decay);
            self.first = false;
        } else {
            self.difference = decay(self.difference, self.decay);
        }
        self.end + self.difference
    }
}
// Flush f64 underflow after multiplication. These values already round to
// zero in the f32 signal, and all recurrences only decrease their magnitude.
// This avoids a subnormal value getting stuck indefinitely in a held voice.
fn decay(value: f64, factor: f64) -> f64 {
    let next = value * factor;
    if next.abs() < f64::MIN_POSITIVE {
        0.
    } else {
        next
    }
}
// Range reduction to +/- ln(2)/2 followed by a sixth-order exponential.
// Used only for M11 stages. Legacy pitch arithmetic remains untouched.
pub(crate) fn semitone_ratio(semitones: f64) -> f32 {
    let octaves = semitones / 12.;
    let integral = octaves.round() as i32;
    let x = (octaves - integral as f64) * std::f64::consts::LN_2;
    let p = 1. + x * (1. + x * (0.5 + x * (1. / 6. + x * (1. / 24. + x * (1. / 120. + x / 720.)))));
    (p * f64::from_bits(((1023 + integral) as u64) << 52)) as f32
}
// Odd degree-11 sine on [-pi/2, pi/2], after quadrant folding.
// Only the new instrument uses this approximation; error is measured below.
fn modal_sine(phase: f32) -> f32 {
    let p = if phase < 0.25 {
        phase
    } else if phase < 0.75 {
        0.5 - phase
    } else {
        phase - 1.
    };
    let x = std::f32::consts::TAU * p;
    let x2 = x * x;
    x * (1.
        + x2 * (-1. / 6.
            + x2 * (1. / 120. + x2 * (-1. / 5040. + x2 * (1. / 362880. - x2 / 39916800.)))))
}
#[derive(Clone, Copy, Default)]
pub(crate) struct Membrane {
    ratios: [f32; 6],
    amplitudes: [f64; 6],
    decays: [f64; 6],
    strike: f64,
    strike_decay: f64,
    strike_coefficient: f32,
    strike_filter: f32,
    pub pitch: PitchStage,
}
impl Membrane {
    pub fn new(p: &[f32; 63], sr: f32) -> Self {
        let ratios = std::array::from_fn(|i| {
            if i == 0 {
                1.
            } else {
                p[inst_membrane::RATIO2 + (i - 1)]
            }
        });
        Self {
            ratios,
            amplitudes: std::array::from_fn(|i| {
                if i == 0 {
                    1.
                } else {
                    p[inst_membrane::LEVEL2 + (i - 1)] as f64
                }
            }),
            decays: ratios.map(|r| {
                (-(r as f64).powf(p[inst_membrane::DAMPING] as f64)
                    / (p[inst_membrane::RING] as f64 * sr as f64))
                    .exp()
            }),
            strike: p[inst_membrane::STRIKE] as f64,
            strike_decay: (-1. / (0.003 * sr as f64)).exp(),
            strike_coefficient: crate::dsp::coeff(p[inst_membrane::STRIKE_TONE], sr),
            strike_filter: 0.,
            pitch: PitchStage::new(
                p[inst_membrane::PITCH_START],
                p[inst_membrane::PITCH_END],
                p[inst_membrane::PITCH_HOLD],
                p[inst_membrane::PITCH_TIME],
                sr,
            ),
        }
    }
    pub fn next(&mut self, phase: &mut [f32; 6], increment: f32, noise: f32) -> f32 {
        let mut out = 0.;
        for (i, phase) in phase.iter_mut().enumerate() {
            let step = increment * self.ratios[i];
            if step < 0.45 {
                out += self.amplitudes[i] as f32 * modal_sine(*phase);
            }
            *phase = (*phase + step).fract();
            self.amplitudes[i] = decay(self.amplitudes[i], self.decays[i]);
        }
        self.strike_filter += self.strike_coefficient * (noise - self.strike_filter);
        out += self.strike as f32 * self.strike_filter;
        self.strike = decay(self.strike, self.strike_decay);
        out
    }
}
/// Initial state shared only at triggers. Each voice receives its own copy;
/// live edits invalidate the key but never refresh a running modal envelope.
#[derive(Clone, Copy)]
pub(crate) struct Patch {
    pub key: [u32; 21],
    pub membrane: Membrane,
    pub bounce: PitchStage,
}
impl Patch {
    pub fn new(p: &[f32; 63], sr: f32, key: [u32; 21]) -> Self {
        Self {
            key,
            membrane: Membrane::new(p, sr),
            bounce: PitchStage::new(
                0.,
                p[inst_membrane::PITCH_SETTLE],
                p[inst_membrane::SETTLE_DELAY],
                p[inst_membrane::SETTLE_TIME],
                sr,
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn isolated_modal_partials_with_unity_common_plateau() {
        let mut inst = crate::song::Instrument::new(8);
        inst.p[18] = 4.;
        inst.p[19] = 0.;
        inst.p[20] = 0.;
        for sr in [22050., 48000., 192000.] {
            for mode in 0..6 {
                let mut m = Membrane::new(&inst.p, sr);
                m.amplitudes.fill(0.);
                m.amplitudes[mode] = 1.;
                let mut phase = [0.; 6];
                let mut previous = 0.;
                let mut crossings = Vec::new();
                for n in 0..sr as usize {
                    let value = m.next(&mut phase, 130.81278 / sr, 0.);
                    if previous < 0. && value >= 0. {
                        crossings.push(n as f64 - 1. + (-previous / (value - previous)) as f64);
                    }
                    previous = value;
                }
                let measured = (crossings.len() - 1) as f64 * sr as f64
                    / (crossings.last().unwrap() - crossings[0]);
                let expected = 130.81278 * m.ratios[mode] as f64;
                assert!((1200. * (measured / expected).log2()).abs() < 0.1);
            }
        }
    }
    #[test]
    fn modal_sine_error_bound() {
        let mut worst = 0f64;
        for i in 0..=1000000 {
            let p = i as f32 / 1000000.;
            worst =
                worst.max((modal_sine(p) as f64 - (std::f64::consts::TAU * p as f64).sin()).abs());
        }
        println!("M11 modal sine maximum absolute error: {worst:.10}");
        assert!(worst < 0.0000003);
    }
    #[test]
    fn pitch_recurrence_and_ratio_error_bounds() {
        let mut worst = 0f64;
        for sr in [22050., 48000., 96000., 192000.] {
            for p in [
                [0., 12., 0., 0.001],
                [0., -12., 0.073123, 2.],
                [24., -24., 0.09, 0.012],
                [-24., 24., 2., 2.],
            ] {
                let mut stage = PitchStage::new(p[0], p[1], p[2], p[3], sr);
                for n in 0..(sr as usize * 4) {
                    let t = n as f64 / sr as f64;
                    let semis = if t <= p[2] as f64 {
                        p[0] as f64
                    } else {
                        p[1] as f64
                            + (p[0] as f64 - p[1] as f64) * (-(t - p[2] as f64) / p[3] as f64).exp()
                    };
                    let error = (12. * (stage.next() as f64).log2() - semis).abs() * 100.;
                    worst = worst.max(error);
                }
            }
        }
        for i in -360000..=360000 {
            let x = i as f64 / 10000.;
            worst = worst.max((12. * (semitone_ratio(x) as f64).log2() - x).abs() * 100.);
        }
        println!("M11 pitch recurrence/ratio maximum error: {worst:.8} cents");
        assert!(worst < 0.001);
    }
    #[test]
    fn modal_decay_is_within_point_one_db_above_minus_sixty() {
        let mut worst = 0f64;
        for sr in [22050., 48000., 192000.] {
            for damping in [0., 1., 2.] {
                for ring in [0.01, 0.4, 4.] {
                    let mut inst = crate::song::Instrument::new(8);
                    inst.p[18] = ring;
                    inst.p[19] = damping;
                    let mut m = Membrane::new(&inst.p, sr);
                    let mut phases = [0.; 6];
                    for n in 0..(sr as usize * 4) {
                        for i in 0..6 {
                            let gain = if i == 0 { 1. } else { inst.p[12 + i] as f64 };
                            let expected = gain
                                * (-(n as f64 / sr as f64)
                                    * (m.ratios[i] as f64).powf(damping as f64)
                                    / ring as f64)
                                    .exp();
                            if expected > 0.001 {
                                worst =
                                    worst.max((20. * (m.amplitudes[i] / expected).log10()).abs());
                            }
                        }
                        m.next(&mut phases, 100. / sr, 0.);
                    }
                }
            }
        }
        println!("M11 modal decay maximum error: {worst:.10} dB");
        assert!(worst < 0.1);
    }
    #[test]
    fn modal_current_phase_strike_and_suppressed_modes_keep_advancing() {
        let mut inst = crate::song::Instrument::new(8);
        inst.p[20] = 0.;
        let mut a = Membrane::new(&inst.p, 48000.);
        let mut b = a;
        let mut pa = [0.; 6];
        let mut pb = pa;
        assert_eq!(a.next(&mut pa, 0.5, 1.), 0.);
        b.next(&mut pb, 0.1, 1.);
        assert_eq!(pa[0], 0.5);
        assert_eq!(a.amplitudes, b.amplitudes);
        assert_eq!(a.strike_filter, b.strike_filter);
        inst.p[20] = 1.;
        let mut m = Membrane::new(&inst.p, 48000.);
        assert_eq!(m.next(&mut [0.; 6], 0., 1.), m.strike_coefficient);
    }
}
