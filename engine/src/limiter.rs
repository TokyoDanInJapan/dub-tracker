//! Fixed-latency, stereo-linked sample-peak limiter. All storage is allocated at init.
const MAX_DELAY: usize = 960; // ceil(192000 * 0.005)
const LEAVES: usize = 1024;

pub(crate) struct Limiter {
    audio: Box<[[f32; 2]]>,
    peaks: Box<[f32]>,
    delay: usize,
    pos: usize,
    enabled: bool,
    ceiling_db: f32,
    ceiling: f32,
    release_ms: f32,
    release: f64,
    gain: f64,
    attack_step: f64,
}

impl Limiter {
    pub fn try_new(sr: f32) -> Result<Self, i32> {
        Ok(Self {
            audio: crate::memory::filled(MAX_DELAY, [0.; 2])?,
            peaks: crate::memory::filled(LEAVES * 2, 0.)?,
            delay: (f64::from(sr) * 0.005).ceil() as usize,
            pos: 0,
            enabled: false,
            ceiling_db: f32::NAN,
            ceiling: 1.,
            release_ms: f32::NAN,
            release: 0.,
            gain: 1.,
            attack_step: 0.,
        })
    }

    pub fn clear(&mut self) {
        self.audio.fill([0.; 2]);
        self.peaks.fill(0.);
        self.pos = 0;
        self.gain = 1.;
        self.attack_step = 0.;
    }

    // Only successful replace loads call this; live/edit changes cannot move latency.
    pub fn set_enabled(&mut self, enabled: bool) {
        self.enabled = enabled;
        self.clear();
    }

    pub fn latency(&self) -> u32 {
        if self.enabled {
            self.delay as u32
        } else {
            0
        }
    }

    pub fn configure(&mut self, ceiling_db: f32, release_ms: f32, sr: f32) {
        if ceiling_db != self.ceiling_db {
            self.ceiling_db = ceiling_db;
            let ceiling = 10f64.powf(f64::from(ceiling_db) / 20.);
            self.ceiling = ceiling as f32;
            // Round down so even float conversion cannot exceed the dB ceiling.
            if f64::from(self.ceiling) > ceiling {
                self.ceiling = f32::from_bits(self.ceiling.to_bits() - 1);
            }
        }
        if release_ms != self.release_ms {
            self.release_ms = release_ms;
            self.release = -(-1000. / (f64::from(release_ms) * f64::from(sr))).exp_m1();
        }
    }

    // Keep the shared master path inline in each strip-control specialization.
    #[inline(always)]
    pub fn process(&mut self, input: [f32; 2]) -> [f32; 2] {
        if !self.enabled {
            return input;
        }
        let input = input.map(|x| if x.is_finite() { x } else { 0. });
        let peak = input[0].abs().max(input[1].abs());
        // The tree still includes the sample leaving the delay. Together with
        // the new input this covers the complete inclusive lookahead window.
        let window = self.peaks[1].max(peak);
        let required = |p: f32| {
            if p > self.ceiling {
                f64::from(self.ceiling) / f64::from(p)
            } else {
                1.
            }
        };
        let target = required(window);
        if target < self.gain {
            // Never slow an attack already in progress: each incoming peak
            // must meet its deadline, even if a larger peak arrives later.
            self.attack_step = self
                .attack_step
                .max((self.gain - required(peak)) / self.delay as f64);
            self.gain = (self.gain - self.attack_step).max(target);
        } else {
            self.attack_step = 0.;
            self.gain += self.release * (target - self.gain);
        }
        let delayed = self.audio[self.pos];
        // A shared last-chance bound also handles a lowered ceiling while
        // audio is buffered and roundoff at attack deadlines. f64 keeps the
        // ratio usable even for f32::MAX; clipping below only guards rounding.
        self.gain = self
            .gain
            .min(required(delayed[0].abs().max(delayed[1].abs())));
        let output =
            delayed.map(|x| ((f64::from(x) * self.gain) as f32).clamp(-self.ceiling, self.ceiling));
        self.audio[self.pos] = input;
        let mut node = LEAVES + self.pos;
        self.peaks[node] = peak;
        // Exactly ten levels at every supported rate; no scans or amortized work.
        while node > 1 {
            node /= 2;
            self.peaks[node] = self.peaks[node * 2].max(self.peaks[node * 2 + 1]);
        }
        self.pos += 1;
        if self.pos == self.delay {
            self.pos = 0;
        }
        output
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn active(sr: f32, db: f32, release: f32) -> Limiter {
        let mut l = Limiter::try_new(sr).unwrap();
        l.set_enabled(true);
        l.configure(db, release, sr);
        l
    }

    #[test]
    fn bypass_preserves_every_bit_and_enabled_delay_is_exact() {
        for sr in [22050., 44100., 48000., 96000., 192000.] {
            let mut l = Limiter::try_new(sr).unwrap();
            assert_eq!(l.audio.len(), 960);
            assert_eq!(l.latency(), 0);
            for x in [
                0.,
                -0.,
                f32::from_bits(1),
                f32::MAX,
                f32::INFINITY,
                f32::NAN,
            ] {
                assert_eq!(
                    l.process([x, -x]).map(f32::to_bits),
                    [x, -x].map(f32::to_bits)
                );
            }
            l.set_enabled(true);
            l.configure(-1., 100., sr);
            let delay = (f64::from(sr) * 0.005).ceil() as usize;
            assert_eq!(l.latency() as usize, delay);
            for i in 0..delay * 3 {
                let input = if i == 0 { [0.25, -0.125] } else { [0.; 2] };
                assert_eq!(
                    l.process(input),
                    if i == delay { [0.25, -0.125] } else { [0.; 2] }
                );
            }
            l.process([0.25; 2]);
            l.clear();
            for _ in 0..delay * 2 {
                assert_eq!(l.process([0.; 2]), [0.; 2]);
            }
        }
    }

    #[test]
    fn ceiling_holds_for_squares_dc_steps_extremes_and_random_bits() {
        for sr in [22050., 44100., 48000., 192000.] {
            for db in [-6., -1., 0.] {
                let mut l = active(sr, db, 20.);
                let mut rng = 12345u32;
                for i in 0..24000 {
                    rng ^= rng << 13;
                    rng ^= rng >> 17;
                    rng ^= rng << 5;
                    let x = match i / 4000 {
                        0 => {
                            if i % 2 == 0 {
                                1.
                            } else {
                                -1.
                            }
                        }
                        1 => 4.,
                        2 => {
                            if i % 100 < 50 {
                                0.
                            } else {
                                -32.
                            }
                        }
                        3 => f32::MAX,
                        4 => f32::from_bits(rng),
                        _ => 0.25,
                    };
                    let out = l.process([x, -x * 0.5]);
                    assert!(
                        out.iter().all(|x| x.is_finite() && x.abs() <= l.ceiling),
                        "sr={sr}, db={db}, frame={i}, {out:?}"
                    );
                    // A common gain preserves the stereo ratio, including extreme inputs.
                    assert!((out[1] + out[0] * 0.5).abs() < 1e-7);
                }
            }
        }
    }

    #[test]
    fn attack_anticipates_peak_and_release_is_smooth_with_requested_time_constant() {
        for sr in [22050., 48000., 192000.] {
            for release in [20., 100., 500.] {
                let mut l = active(sr, 0., release);
                for _ in 0..l.delay * 2 {
                    l.process([0.25; 2]);
                }
                let before = l.process([4.; 2])[0];
                assert!(before < 0.25 && before > 0.24);
                let mut prev = before;
                for _ in 1..l.delay {
                    let x = l.process([0.25; 2])[0];
                    assert!(x <= prev && prev - x < 0.002);
                    prev = x;
                }
                assert_eq!(l.process([0.25; 2]), [1.; 2]);
                let frames = (sr * release / 1000.).round() as usize;
                let mut prev = 0.0625;
                for _ in 0..frames {
                    let x = l.process([0.25; 2])[0];
                    assert!(x >= prev && x - prev < 0.001);
                    prev = x;
                }
                let expected = 0.25
                    * (1.
                        - 0.75
                            * (-(frames as f64) * 1000. / (f64::from(sr) * f64::from(release)))
                                .exp());
                assert!((f64::from(prev) - expected).abs() < 1e-7);
            }
        }
    }

    #[test]
    fn lowering_ceiling_bounds_already_buffered_audio() {
        let mut l = active(48000., 0., 100.);
        for _ in 0..1000 {
            l.process([f32::MAX, -f32::MAX]);
        }
        l.configure(-6., 20., 48000.);
        for _ in 0..1000 {
            assert!(l
                .process([f32::MAX; 2])
                .iter()
                .all(|x| x.abs() <= l.ceiling));
        }
    }

    #[test]
    fn ceiling_rounding_never_exceeds_the_physical_db_limit() {
        let mut l = active(22050., 0., 20.);
        for i in 0..=600 {
            let db = -(i as f32) / 100.;
            l.configure(db, 20., 22050.);
            let ceiling = 10f64.powf(f64::from(db) / 20.);
            for _ in 0..112 {
                for x in l.process([4., -4.]) {
                    assert!(f64::from(x.abs()) <= ceiling);
                }
            }
        }
    }
}
