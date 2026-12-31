//! Fixed, sample-rate designed colour bank and private atmos motion state.
use crate::contract::inst_atmos;
use crate::dsp::{zap, Rng};
const SECTIONS: usize = 8;
pub const BED_TRIM: f32 = 0.365; // Calibrated by the held-note stereo RMS fixture.

pub struct ColourDesign {
    pole: [f32; SECTIONS],
    feed: [f32; SECTIONS],
    brown_feed: f32,
    gain: [f32; 3],
    covariance: [f32; 2],
}
impl ColourDesign {
    pub fn new(sr: f32) -> Self {
        // Log quadrature of the fractional integrator: parallel first-order
        // lowpasses weighted by 1/sqrt(corner). A short first-order FIR corrects
        // the matched-z high-frequency lift. No render-time level estimation.
        let ratio = (f64::from(sr) * 4. / 0.05).powf(1. / (SECTIONS - 1) as f64);
        let mut pole = [0.; SECTIONS];
        let mut weight = [0.; SECTIONS];
        for i in 0..SECTIONS {
            let hz = 0.05 * ratio.powi(i as i32);
            pole[i] = (-std::f64::consts::TAU * hz / f64::from(sr)).exp();
            weight[i] = 1. / hz.sqrt();
        }
        let brown = (-std::f64::consts::TAU * 10. / f64::from(sr)).exp();
        // Exact stationary covariance for white variance 1/3 and leaky
        // lowpasses: Cij = (1-pi)(1-pj)/(3(1-pi*pj)). Include FIR lag terms.
        let cov = |a: f64, b: f64| (1. - a) * (1. - b) / (3. * (1. - a * b));
        let mut pink_var = 0.;
        let mut bp = 0.;
        let mut pw = 0.;
        for i in 0..SECTIONS {
            bp += weight[i] * cov(brown, pole[i]) * (0.9 + 0.1 * brown);
            pw += weight[i] * (1. - pole[i]) * 0.9 / 3.;
            for j in 0..SECTIONS {
                pink_var += weight[i]
                    * weight[j]
                    * cov(pole[i], pole[j])
                    * (0.82 + 0.09 * (pole[i] + pole[j]));
            }
        }
        let gain = [
            1. / cov(brown, brown).sqrt(),
            1. / pink_var.sqrt(),
            3f64.sqrt(),
        ];
        Self {
            pole: pole.map(|x| x as f32),
            feed: std::array::from_fn(|i| (weight[i] * (1. - pole[i]) * gain[1]) as f32),
            brown_feed: (1. - brown) as f32,
            gain: gain.map(|x| x as f32),
            covariance: [
                (bp * gain[0] * gain[1]) as f32,
                (pw * gain[1] * gain[2]) as f32,
            ],
        }
    }
    fn weights(&self, colour: f32) -> [f32; 3] {
        let (i, t) = if colour < 0. {
            (0, colour + 1.)
        } else {
            (1, colour)
        };
        let norm = ((1. - t).powi(2) + t * t + 2. * t * (1. - t) * self.covariance[i])
            .sqrt()
            .recip();
        let mut w = [0.; 3];
        w[i] = (1. - t) * norm;
        w[i + 1] = t * norm;
        w
    }
}
#[derive(Clone, Copy, Default)]
struct Colour {
    brown: f32,
    pink: [f32; SECTIONS],
    previous: f32,
}
impl Colour {
    fn stereo_next(
        pair: &mut [Self; 2],
        white: [f32; 2],
        d: &ColourDesign,
        w: [f32; 3],
    ) -> [f32; 2] {
        let mut pink = [0.; 2];
        for (c, x) in pair.iter_mut().zip(white) {
            c.brown = zap(c.brown + d.brown_feed * (x - c.brown));
        }
        // Interleave independent channels, retaining each channel's original
        // accumulation order while loading the shared design only once.
        for i in 0..SECTIONS {
            for side in 0..2 {
                pair[side].pink[i] = zap(d.pole[i] * pair[side].pink[i] + d.feed[i] * white[side]);
                pink[side] += pair[side].pink[i];
            }
        }
        std::array::from_fn(|side| {
            let c = &mut pair[side];
            let filtered = 0.9 * pink[side] + 0.1 * c.previous;
            c.previous = pink[side];
            w[0] * c.brown * d.gain[0] + w[1] * filtered + w[2] * white[side] * d.gain[2]
        })
    }
    #[cfg(test)]
    fn next(&mut self, white: f32, d: &ColourDesign, w: [f32; 3]) -> f32 {
        self.brown = zap(self.brown + d.brown_feed * (white - self.brown));
        let mut pink = 0.;
        for i in 0..SECTIONS {
            self.pink[i] = zap(d.pole[i] * self.pink[i] + d.feed[i] * white);
            pink += self.pink[i];
        }
        let filtered = 0.9 * pink + 0.1 * self.previous;
        self.previous = pink;
        w[0] * self.brown * d.gain[0] + w[1] * filtered + w[2] * white * d.gain[2]
    }
}
#[derive(Clone, Copy, Default)]
struct Butterworth {
    coeff: [f32; 3],
    state: [[f32; 2]; 2],
    high: bool,
}
impl Butterworth {
    fn configure(&mut self, hz: f32, sr: f32, high: bool) {
        let g = (std::f32::consts::PI * hz.clamp(5., sr * 0.45) / sr).tan();
        let a = 1. / (1. + std::f32::consts::SQRT_2 * g + g * g);
        self.coeff = [a, g * a, g * g * a];
        self.high = high;
    }
    fn next(&mut self, side: usize, x: f32) -> f32 {
        // TPT state-variable form avoids low-corner biquad cancellation.
        let [a1, a2, a3] = self.coeff;
        let s = &mut self.state[side];
        let v = x - s[1];
        let band = a1 * s[0] + a2 * v;
        let low = s[1] + a2 * s[0] + a3 * v;
        s[0] = zap(2. * band - s[0]);
        s[1] = zap(2. * low - s[1]);
        zap(if self.high {
            x - std::f32::consts::SQRT_2 * band - low
        } else {
            low
        })
    }
}
#[derive(Clone, Copy)]
pub struct Bed {
    colour: [Colour; 2],
    weights: [f32; 3],
    hp: Butterworth,
    lp: Butterworth,
    rng: Rng,
    phase: f64,
    from: f32,
    to: f32,
    step: f64,
    pub crackle_decay: f32,
    pub probability: f64,
}
impl Default for Bed {
    fn default() -> Self {
        Self {
            colour: [Colour::default(); 2],
            weights: [0.; 3],
            hp: Butterworth::default(),
            lp: Butterworth::default(),
            rng: Rng::new(1),
            phase: 0.,
            from: 0.,
            to: 0.,
            step: 0.,
            crackle_decay: 0.,
            probability: 0.,
        }
    }
}
impl Bed {
    pub fn seed(&mut self, seed: u32) {
        self.rng = Rng::new(seed ^ 0x19b8d4a7);
        self.from = self.rng.bipolar();
        self.to = self.rng.bipolar();
    }
    fn motion(&self) -> f32 {
        let t = (self.phase * self.phase * (3. - 2. * self.phase)) as f32;
        self.from + (self.to - self.from) * t
    }
    pub fn configure(&mut self, p: &[f32; 63], sr: f32, d: &ColourDesign) {
        self.weights = d.weights(p[inst_atmos::NOISE_COLOR]);
        self.hp.configure(p[inst_atmos::NOISE_HP_HZ], sr, true);
        self.lp.configure(
            p[inst_atmos::NOISE_LP_HZ]
                * 2f32.powf(self.motion() * p[inst_atmos::NOISE_MOTION_OCTAVES]),
            sr,
            false,
        );
        self.step = f64::from(p[inst_atmos::NOISE_MOTION_HZ]) / f64::from(sr);
        self.crackle_decay = (-1. / (sr * p[inst_atmos::CRACKLE_DECAY_MS] * 0.001)).exp();
        self.probability = f64::from(p[inst_atmos::CRACKLE_RATE_HZ]) / f64::from(sr);
    }
    pub fn next(&mut self, a: f32, b: f32, d: &ColourDesign) -> [f32; 2] {
        let coloured = Colour::stereo_next(&mut self.colour, [a, b], d, self.weights);
        let out = std::array::from_fn(|i| self.lp.next(i, self.hp.next(i, coloured[i])));
        self.phase += self.step;
        if self.phase >= 1. {
            self.phase -= 1.;
            self.from = self.to;
            self.to = self.rng.bipolar();
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stereo_colour_matches_independent_channels_bit_for_bit() {
        for sr in [22050., 44100., 48000., 192000.] {
            let design = ColourDesign::new(sr);
            let mut pair = [Colour::default(); 2];
            let mut reference = pair;
            let mut rng = Rng::new(12345);
            for frame in 0..20000 {
                let weights = design.weights((frame % 201) as f32 / 100. - 1.);
                let input = if frame % 7 == 0 {
                    [0., -0.]
                } else {
                    [rng.bipolar(), rng.bipolar()]
                };
                let actual = Colour::stereo_next(&mut pair, input, &design, weights);
                let expected = std::array::from_fn::<_, 2, _>(|side| {
                    reference[side].next(input[side], &design, weights)
                });
                assert_eq!(
                    actual.map(f32::to_bits),
                    expected.map(f32::to_bits),
                    "sr={sr}, frame={frame}"
                );
            }
        }
    }
    // Independent complex arithmetic for analytic frequency responses.
    fn mul(a: (f64, f64), b: (f64, f64)) -> (f64, f64) {
        (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
    }
    fn div(a: (f64, f64), b: (f64, f64)) -> (f64, f64) {
        let n = b.0 * b.0 + b.1 * b.1;
        ((a.0 * b.0 + a.1 * b.1) / n, (a.1 * b.0 - a.0 * b.1) / n)
    }
    fn db(a: (f64, f64)) -> f64 {
        10. * (a.0 * a.0 + a.1 * a.1).log10()
    }
    fn response(d: &ColourDesign, f: f64, sr: f64) -> [(f64, f64); 3] {
        let w = std::f64::consts::TAU * f / sr;
        let z = (w.cos(), -w.sin());
        let mut pink = (0., 0.);
        for i in 0..SECTIONS {
            let p = f64::from(d.pole[i]);
            let h = div((f64::from(d.feed[i]), 0.), (1. - p * z.0, -p * z.1));
            pink.0 += h.0;
            pink.1 += h.1;
        }
        pink = mul(pink, (0.9 + 0.1 * z.0, 0.1 * z.1));
        let b = f64::from(d.brown_feed);
        [
            div(
                (b * f64::from(d.gain[0]), 0.),
                (1. - (1. - b) * z.0, -(1. - b) * z.1),
            ),
            pink,
            (f64::from(d.gain[2]), 0.),
        ]
    }
    #[test]
    fn endpoint_spectra_at_all_rates() {
        for sr in [22050., 44100., 48000., 192000.] {
            let d = ColourDesign::new(sr);
            let mut min = f64::INFINITY;
            let mut max = f64::NEG_INFINITY;
            for i in 0..512 {
                let f = 20. * (0.4 * f64::from(sr) / 20.).powf(i as f64 / 511.);
                let h = response(&d, f, f64::from(sr));
                let level = db(h[1]) + 10. * f.log10();
                min = min.min(level);
                max = max.max(level);
                assert!((db(h[2]) - 10. * 3f64.log10()).abs() < 1e-6);
            }
            // ±1 dB relative to a fitted -3.0103 dB/oct line over the full band.
            assert!(max - min < 2., "{sr}: pink ripple {} dB", max - min);
            let a = db(response(&d, 40., f64::from(sr))[0]);
            let b = db(response(&d, 80., f64::from(sr))[0]);
            assert!((b - a + 6.0206).abs() < 0.25);
            let dc = response(&d, 0., f64::from(sr))[0];
            assert!((db(response(&d, 10., f64::from(sr))[0]) - db(dc) + 3.0103).abs() < 0.01);
        }
    }
    #[test]
    fn fixed_covariance_normalises_endpoints_and_intermediate_colours() {
        for sr in [22050., 44100., 48000., 192000.] {
            let d = ColourDesign::new(sr);
            let colours = [-1., -0.75, -0.5, -0.25, 0., 0.25, 0.5, 0.75, 1.];
            let weights = colours.map(|c| d.weights(c));
            let mut bank = Colour::default();
            let mut rng = Rng::new(42);
            let mut sums = [0f64; 9];
            for frame in 0..(sr as usize * 12) {
                let white = rng.bipolar();
                let pink = bank.next(white, &d, [0., 1., 0.]);
                let endpoints = [bank.brown * d.gain[0], pink, white * d.gain[2]];
                if frame >= sr as usize * 2 {
                    for (sum, w) in sums.iter_mut().zip(weights) {
                        let x = w[0] * endpoints[0] + w[1] * endpoints[1] + w[2] * endpoints[2];
                        *sum += f64::from(x).powi(2);
                    }
                }
            }
            for (c, sum) in colours.into_iter().zip(sums) {
                let db = 10. * (sum / (f64::from(sr) * 10.)).log10();
                assert!(db.abs() < 0.8, "sr={sr}, colour={c}: {db} dB");
            }
        }
    }
    #[test]
    fn isolated_butterworth_corners_clamps_and_crossed_filters() {
        for sr in [22050., 44100., 48000., 192000.] {
            for high in [false, true] {
                for hz in [1., 150., 8000., 1000000.] {
                    let mut filter = Butterworth::default();
                    filter.configure(hz, sr, high);
                    let corner = hz.clamp(5., sr * 0.45);
                    let w = std::f64::consts::TAU * f64::from(corner / sr);
                    let z = (w.cos(), -w.sin());
                    let z2 = mul(z, z);
                    let [u, v, _] = filter.coeff.map(f64::from);
                    let g = v / u;
                    let norm = 1. / (1. + 2f64.sqrt() * g + g * g);
                    let b0 = if high { norm } else { g * g * norm };
                    let b1 = if high { -2. * b0 } else { 2. * b0 };
                    let b2 = b0;
                    let a1 = 2. * (g * g - 1.) * norm;
                    let a2 = (1. - 2f64.sqrt() * g + g * g) * norm;
                    let h = div(
                        (b0 + b1 * z.0 + b2 * z2.0, b1 * z.1 + b2 * z2.1),
                        (1. + a1 * z.0 + a2 * z2.0, a1 * z.1 + a2 * z2.1),
                    );
                    assert!((db(h) + 3.0103).abs() < 0.001, "{sr} {corner} {}", db(h));
                    for i in 0..10000 {
                        assert!(filter.next(0, if i == 0 { 1. } else { 0. }).is_finite());
                    }
                }
                let mut filter = Butterworth::default();
                filter.configure(1000., sr, high);
                let mut energy = 0.;
                for i in 0..(sr as usize) {
                    let x = (std::f32::consts::TAU * 1000. * i as f32 / sr).sin();
                    let y = filter.next(0, x);
                    if i > sr as usize / 2 {
                        energy += f64::from(y * y);
                    }
                }
                assert!((energy / (f64::from(sr) / 2.) - 0.25).abs() < 0.003);
            }
            let d = ColourDesign::new(sr);
            let mut p = crate::song::Instrument::new(6).p;
            p[15] = 2000.;
            p[16] = 500.;
            p[18] = 0.;
            let mut bed = Bed::default();
            bed.configure(&p, sr, &d);
            let mut rng = Rng::new(13);
            let mut sum = 0.;
            for _ in 0..sr as usize {
                let y = bed.next(rng.bipolar(), rng.bipolar(), &d);
                sum += f64::from(y[0] * y[0]);
            }
            assert!(sum / f64::from(sr) < 0.01);
        }
    }
    #[test]
    fn private_motion_is_smooth_bounded_and_starts_at_first_target() {
        for sr in [22050., 44100., 48000., 192000.] {
            let d = ColourDesign::new(sr);
            let mut p = crate::song::Instrument::new(6).p;
            p[17] = 1.;
            p[18] = 2.;
            let mut bed = Bed::default();
            bed.seed(123);
            bed.configure(&p, sr, &d);
            assert_eq!(bed.motion(), bed.from);
            let mut prev = bed.motion();
            let mut lo = 1f32;
            let mut hi = -1f32;
            for frame in 0..sr as usize * 8 {
                if frame % 16 == 0 {
                    bed.configure(&p, sr, &d);
                }
                bed.next(0., 0., &d);
                let m = bed.motion();
                assert!(m.abs() <= 1.);
                assert!((m - prev).abs() < 3. / sr);
                let lp = (p[16] * 2f32.powf(m * p[18])).clamp(5., sr * 0.45);
                assert!((5. ..=sr * 0.45).contains(&lp));
                prev = m;
                lo = lo.min(m);
                hi = hi.max(m);
            }
            assert!(hi - lo > 0.5);
        }
    }
}
