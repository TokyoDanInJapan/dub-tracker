//! Frozen §19.13 half-band, interpolating and decimating at 2× the host rate.
use crate::dsp;

// h[0], h[2], ... h[22]; reflected about h[23] = 0.5. All other
// even offsets from the centre are exactly zero. Kaiser beta 6, odd sum 0.5.
const ODD: [f32; 12] = [
    -2.0585758e-4,
    7.124693e-4,
    -1.6644865e-3,
    3.262334e-3,
    -5.758369e-3,
    9.484942e-3,
    -1.4926124e-2,
    2.2903055e-2,
    -3.509862e-2,
    5.5863798e-2,
    -1.0126598e-1,
    3.1669283e-1,
];

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Drive2x {
    // Mirrored rings give contiguous, symmetric pairs without modulo per tap.
    input: [f32; 48],
    even: [f32; 48],
    odd: [f32; 48],
    pos: usize,
    zero_writes: u8,
}
impl Default for Drive2x {
    fn default() -> Self {
        Self {
            input: [0.; 48],
            even: [0.; 48],
            odd: [0.; 48],
            pos: 0,
            zero_writes: 24,
        }
    }
}
impl Drive2x {
    pub(crate) fn is_idle(&self) -> bool {
        self.zero_writes == 24
    }
    // All-zero rings are rotationally identical. Materialize the clock before
    // the next write, preserving the exact phase without touching idle strips.
    pub(crate) fn set_idle_phase(&mut self, phase: usize) {
        debug_assert!(self.is_idle());
        self.pos = phase;
    }
    #[inline]
    fn write(history: &mut [f32; 48], pos: usize, x: f32) {
        let x = dsp::zap(x);
        history[pos] = x;
        history[pos + 24] = x;
    }
    #[inline]
    fn pairs(history: &[f32; 48], pos: usize) -> f32 {
        let mut sum = 0.;
        for (i, h) in ODD.iter().enumerate() {
            sum += h * (history[pos + 1 + i] + history[pos + 24 - i]);
        }
        sum
    }
    // Both interpolated samples use this host frame's smoothed drive. The
    // const generic specializes the existing formulas without a runtime branch.
    #[inline]
    pub(crate) fn process<const CHANNEL: bool>(&mut self, x: f32, drive: f32) -> f32 {
        self.process_inner::<CHANNEL, true>(x, drive)
    }
    #[inline]
    fn process_inner<const CHANNEL: bool, const ZERO: bool>(&mut self, x: f32, drive: f32) -> f32 {
        let p = self.pos;
        // An all-zero FIR with zero input evaluates to positive zero at both
        // rates. Its three rings already contain precisely the writes below.
        // Advance the actual clock even when a moving width control requires
        // the containing strip to execute; strip eligibility is unchanged.
        if ZERO && self.is_idle() && x == 0. && drive.is_finite() {
            self.pos = if p == 23 { 0 } else { p + 1 };
            return 0.;
        }
        Self::write(&mut self.input, p, x);
        let mut a = 2. * Self::pairs(&self.input, p);
        let mut b = self.input[p + 13]; // h[23] × 2: exact x[t - 11]
        if drive > 0. {
            if CHANNEL {
                a = (a * (1. + 4. * drive)).tanh() / (1. + 2. * drive);
                b = (b * (1. + 4. * drive)).tanh() / (1. + 2. * drive);
            } else {
                a = dsp::saturate(a, 1. + 2. * drive);
                b = dsp::saturate(b, 1. + 2. * drive);
            }
        }
        // A full ring of zero writes proves all three FIR histories are zero.
        // Conservative during decay: never infer silence from output alone.
        self.zero_writes = if x == 0. && a == 0. && b == 0. {
            (self.zero_writes + 1).min(24)
        } else {
            0
        };
        Self::write(&mut self.even, p, a);
        Self::write(&mut self.odd, p, b);
        // Keep output at 2t: odd[ t - 12 ] is the centre tap. Combined
        // up/down delay is 46 high-rate samples, exactly 23 host frames.
        let out = Self::pairs(&self.even, p) + 0.5 * self.odd[p + 12];
        self.pos = if p == 23 { 0 } else { p + 1 };
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::PI;

    #[test]
    fn zero_fir_matches_full_recurrence_through_wake_and_moving_drive() {
        fn compare<const CHANNEL: bool>() {
            let mut fast = Drive2x::default();
            let mut reference = fast;
            for i in 0..12000 {
                let x = match i % 257 {
                    0..=95 => {
                        if i & 1 == 0 {
                            0.
                        } else {
                            -0.
                        }
                    }
                    96..=112 => (i as f32 * 0.37).sin(),
                    _ => 0.,
                };
                let drive = (i % 101) as f32 / 100.;
                assert_eq!(
                    fast.process::<CHANNEL>(x, drive).to_bits(),
                    reference
                        .process_inner::<CHANNEL, false>(x, drive)
                        .to_bits()
                );
                assert_eq!(fast, reference);
            }
        }
        compare::<true>();
        compare::<false>();
    }

    fn taps() -> [f64; 47] {
        let mut h = [0.; 47];
        h[23] = 0.5;
        for (i, x) in ODD.iter().enumerate() {
            h[2 * i] = f64::from(*x);
            h[46 - 2 * i] = f64::from(*x);
        }
        h
    }
    fn i0(x: f64) -> f64 {
        let (mut sum, mut term) = (1., 1.);
        for k in 1..40 {
            term *= (x / (2. * k as f64)).powi(2);
            sum += term;
        }
        sum
    }
    fn response(h: &[f64], f: f64) -> (f64, f64) {
        h.iter().enumerate().fold((0., 0.), |(re, im), (i, x)| {
            let angle = -2. * PI * f * i as f64;
            (re + x * angle.cos(), im + x * angle.sin())
        })
    }
    #[test]
    fn frozen_coefficients_generation_symmetry_zeros_and_frequency_limits() {
        let h = taps();
        let mut generated = [0.; 47];
        for (k, x) in generated.iter_mut().enumerate() {
            let n = k as f64 - 23.;
            if (k as i32 - 23) % 2 != 0 {
                *x = (PI * n / 2.).sin() / (PI * n) * i0(6. * (1. - (n / 23.).powi(2)).sqrt())
                    / i0(6.);
            }
        }
        let scale = 0.5 / generated.iter().sum::<f64>();
        for x in &mut generated {
            *x *= scale;
        }
        generated[23] = 0.5;
        for k in 0..47 {
            assert_eq!(h[k] as f32, generated[k] as f32);
            assert_eq!(h[k], h[46 - k]);
            if k % 2 == 1 && k != 23 {
                assert_eq!(h[k], 0.);
            }
        }
        assert_eq!(h[23], 0.5);
        let (mut low, mut high, mut stop) = (0f64, 0f64, -200f64);
        for i in 0..=20000 {
            let f = i as f64 / 20000.; // base fs units, evaluated at 2fs
            let (re, im) = response(&h, f / 2.);
            let db = 20. * re.hypot(im).log10();
            if f <= 0.4167 {
                low = low.min(db);
                high = high.max(db);
            }
            if f >= 0.5833 {
                stop = stop.max(db);
            }
        }
        println!("FIR ripple {low:.6}..{high:.6} dB, stop {stop:.3} dB");
        assert!(low >= -0.01 && high <= 0.01 && stop <= -60.);
    }
    fn saturate<const CHANNEL: bool>(x: f32, d: f32) -> f32 {
        if d == 0. {
            x
        } else if CHANNEL {
            (x * (1. + 4. * d)).tanh() / (1. + 2. * d)
        } else {
            dsp::saturate(x, 1. + 2. * d)
        }
    }
    fn direct_reference<const CHANNEL: bool>() {
        let h = taps();
        let mut up = vec![0f64; 2400];
        let mut driven = up.clone();
        let mut stage = Drive2x::default();
        for t in 0..1200 {
            let x = ((t as f64 * 0.172).sin() * 0.7) as f32;
            let d = if t % 7 == 0 {
                0.
            } else {
                (t % 101) as f32 / 100.
            };
            up[2 * t] = 2. * f64::from(x);
            for phase in 0..2 {
                let n = 2 * t + phase;
                let v = (0..47.min(n + 1)).map(|k| h[k] * up[n - k]).sum::<f64>();
                driven[n] = f64::from(saturate::<CHANNEL>(v as f32, d));
            }
            let n = 2 * t;
            let expected = (0..47.min(n + 1))
                .map(|k| h[k] * driven[n - k])
                .sum::<f64>();
            assert!((f64::from(stage.process::<CHANNEL>(x, d)) - expected).abs() < 2e-7);
        }
    }
    #[test]
    fn polyphase_matches_zero_stuff_filter_saturate_filter_keep_even_with_moving_drive() {
        direct_reference::<true>();
        direct_reference::<false>();
    }
    #[test]
    fn zero_drive_impulses_linear_phase_delay_and_two_stage_magnitude() {
        for stages in 1..=2 {
            let mut a = Drive2x::default();
            let mut b = a;
            let h: Vec<f64> = (0..128)
                .map(|i| {
                    let y = a.process::<true>(if i == 0 { 1. } else { 0. }, 0.);
                    f64::from(if stages == 2 {
                        b.process::<false>(y, 0.)
                    } else {
                        y
                    })
                })
                .collect();
            let delay = stages * 23;
            for i in 0..=delay * 2 {
                assert!((h[i] - h[2 * delay - i]).abs() < 1e-7);
            }
            let centre = h.iter().enumerate().map(|(i, x)| i as f64 * x).sum::<f64>()
                / h.iter().sum::<f64>();
            assert!((centre - delay as f64).abs() < 1e-5);
            for i in 0..=4167 {
                let f = i as f64 / 10000.;
                let (re, im) = response(&h, f);
                let phase = 2. * PI * f * delay as f64;
                assert!((re * phase.sin() + im * phase.cos()).abs() < 1e-7);
                assert!((20. * re.hypot(im).log10()).abs() < 0.03);
            }
        }
    }
    fn residual(f: f64, stages: usize) -> f64 {
        let mut a = Drive2x::default();
        let mut b = a;
        let mut energy = 0.;
        let mut error = 0.;
        for i in 0..36864 {
            let x = (0.5 * (2. * PI * f / 48000. * i as f64).sin()) as f32;
            let y = a.process::<true>(x, 0.);
            let y = if stages == 2 {
                b.process::<false>(y, 0.)
            } else {
                y
            };
            if i >= 4096 {
                let expected =
                    (0.5 * (2. * PI * f / 48000. * (i as f64 - 23. * stages as f64)).sin()) as f32;
                energy += f64::from(expected).powi(2);
                error += (f64::from(y) - f64::from(expected)).powi(2);
            }
        }
        10. * (error / energy).log10()
    }
    #[test]
    fn zero_drive_reference_sines_and_residual_sweep() {
        for stages in 1..=2 {
            for f in [1000., 12000.] {
                let db = residual(f, stages);
                println!("residual {f} Hz, {stages} stage(s): {db:.3} dB");
                assert!(db < -70.);
            }
            let worst = (1000..=12000)
                .step_by(100)
                .map(|f| (f, residual(f as f64, stages)))
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .unwrap();
            println!(
                "residual sweep {stages} stage(s): {} Hz, {:.3} dB",
                worst.0, worst.1
            );
            // §19.13 bounds the ripple-limited residual across 1 kHz to 0.25 × fs
            // at -70 dB for one stage and -65 dB for two stages.
            assert!(worst.1 < if stages == 1 { -70. } else { -65. });
        }
    }
    // In-place radix-2 FFT, f64 analysis of the actual f32 DSP output.
    fn fft(x: &mut [(f64, f64)]) {
        let n = x.len();
        let mut j = 0;
        for i in 1..n {
            let mut bit = n >> 1;
            while j & bit != 0 {
                j ^= bit;
                bit >>= 1;
            }
            j ^= bit;
            if i < j {
                x.swap(i, j);
            }
        }
        let mut len = 2;
        while len <= n {
            for start in (0..n).step_by(len) {
                for j in 0..len / 2 {
                    let angle = -2. * PI * j as f64 / len as f64;
                    let (s, c) = angle.sin_cos();
                    let a = x[start + j];
                    let b = x[start + j + len / 2];
                    let v = (b.0 * c - b.1 * s, b.0 * s + b.1 * c);
                    x[start + j] = (a.0 + v.0, a.1 + v.1);
                    x[start + j + len / 2] = (a.0 - v.0, a.1 - v.1);
                }
            }
            len *= 2;
        }
    }
    fn alias<const CHANNEL: bool>(sr: f64, k: usize, os: bool) -> f64 {
        const N: usize = 32768;
        let mut stage = Drive2x::default();
        let mut bins = vec![(0., 0.); N];
        for t in 0..N + 4096 {
            let x =
                (10f64.powf(-6. / 20.) * (2. * PI * k as f64 / N as f64 * t as f64).sin()) as f32;
            let y = if os {
                stage.process::<CHANNEL>(x, 1.)
            } else {
                saturate::<CHANNEL>(x, 1.)
            };
            if t >= 4096 {
                let i = t - 4096;
                bins[i].0 =
                    f64::from(y) * (0.5 - 0.5 * (2. * PI * i as f64 / (N - 1) as f64).cos());
            }
        }
        fft(&mut bins);
        let mut harmonic = 0.;
        let mut masked = 0.;
        for (i, (re, im)) in bins.iter().enumerate().take(N / 2 + 1) {
            let hz = i as f64 * sr / N as f64;
            if !(20. ..=16000.).contains(&hz) {
                continue;
            }
            let energy = re * re + im * im;
            if (1..=N / 2 / k).any(|m| i.abs_diff(m * k) <= 4) {
                harmonic += energy;
            } else {
                masked += energy;
            }
        }
        10. * (masked / harmonic).log10()
    }
    #[test]
    fn isolated_aliasing_hann_fft_at_both_rates() {
        for (sr, k) in [(48000., 4099usize), (44100., 4459)] {
            // Folded high harmonics must not hide inside the analysis masks.
            for m in 2..=60 {
                if m * k < 16384 {
                    continue;
                }
                let fold = (m * k) % 32768;
                let fold = fold.min(32768 - fold);
                assert!((1..=16384 / k).all(|h| fold.abs_diff(h * k) >= 10));
            }
            let a = alias::<true>(sr, k, false);
            let b = alias::<true>(sr, k, true);
            println!(
                "channel drive 1 {sr} Hz: {a:.3} -> {b:.3} dB (improvement {:.3})",
                a - b
            );
            assert!(a - b >= 35. && b < -60.);
            let a = alias::<false>(sr, k, false);
            let b = alias::<false>(sr, k, true);
            println!(
                "master drive 1 {sr} Hz: {a:.3} -> {b:.3} dB (improvement {:.3})",
                a - b
            );
            assert!(a - b >= 50. && b < -90.);
        }
    }
    fn gain<const CHANNEL: bool>(drive: f32) -> f64 {
        let mut stage = Drive2x::default();
        let (mut off, mut on) = (0., 0.);
        for t in 0..52096 {
            let x = (1e-4 * (2. * PI * 1000. / 48000. * t as f64).sin()) as f32;
            let y = stage.process::<CHANNEL>(x, drive);
            if t >= 4096 {
                off += f64::from(saturate::<CHANNEL>(x, drive)).powi(2);
                on += f64::from(y).powi(2);
            }
        }
        10. * (on / off).log10()
    }
    #[test]
    fn small_signal_gain_preserved_within_point_zero_one_db() {
        for d in [0., 0.01, 0.5, 1.] {
            for db in [gain::<true>(d), gain::<false>(d)] {
                println!("small-signal drive {d}: {db:.6} dB");
                assert!(db.abs() < 0.01);
            }
        }
    }
    #[test]
    fn long_silence_and_tiny_inputs_never_store_denormals() {
        let mut stage = Drive2x::default();
        for t in 0..480000 {
            let x = match t {
                0..=1000 => 0.2,
                1001..=10000 => 1e-35,
                10001..=20000 => f32::from_bits(1),
                _ => 0.,
            };
            stage.process::<true>(x, if t % 2 == 0 { 0. } else { 1. });
            assert!(stage
                .input
                .iter()
                .chain(&stage.even)
                .chain(&stage.odd)
                .all(|x| !x.is_subnormal()));
        }
        assert!(stage
            .input
            .iter()
            .chain(&stage.even)
            .chain(&stage.odd)
            .all(|x| *x == 0.));
    }
}
