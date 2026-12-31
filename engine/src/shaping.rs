//! M10 state independent of the legacy oscillator and random-stream arithmetic.
use crate::{dsp, scheduler::probability_hash};

#[derive(Clone, Copy, Default)]
pub(crate) struct PitchEnvelope {
    start: f64,
    end: f64,
    hold: f64,
    time: f64,
    age: u64,
    held_ratio: f32,
}
impl PitchEnvelope {
    pub fn new(&[start, end, hold, time]: &[f32; 4], sr: f32) -> Self {
        Self {
            start: start as f64,
            end: end as f64,
            hold: hold as f64 * sr as f64,
            time: time as f64 * sr as f64,
            age: 0,
            held_ratio: 2f64.powf(start as f64 / 12.) as f32,
        }
    }
    pub fn enabled(&self) -> bool {
        self.start != 0. || self.end != 0.
    }
    pub fn next(&mut self) -> f32 {
        let elapsed = self.age as f64 - self.hold;
        self.age += 1;
        if elapsed <= 0. || self.start == self.end {
            return self.held_ratio;
        }
        let offset = self.end + (self.start - self.end) * (-elapsed / self.time).exp();
        2f64.powf(offset / 12.) as f32
    }
}

#[derive(Clone, Copy)]
pub(crate) struct Slide {
    pub current: f32,
    from: f64,
    to: f64,
    duration: f64,
    age: u64,
}
impl Slide {
    pub fn new(from: f32, to: f32, duration: f64) -> Self {
        Self {
            current: from,
            from: from as f64,
            to: to as f64,
            duration: duration.max(1.),
            age: 0,
        }
    }
    pub fn next(&mut self) -> f32 {
        self.current = if self.age as f64 >= self.duration {
            self.to as f32
        } else {
            (self.from + (self.to - self.from) * (self.age as f64 / self.duration)) as f32
        };
        self.age = self.age.saturating_add(1);
        self.current
    }
}

pub(crate) const DIVISIONS: [f64; 9] = [0., 0.25, 0.5, 0.75, 1., 2., 4., 8., 16.];
#[derive(Clone, Copy, Default)]
pub(crate) struct SyncedLfo {
    key: Option<(u32, u64)>,
    from: f32,
    to: f32,
}
impl SyncedLfo {
    #[cfg(test)]
    pub fn wave(&mut self, beats: f64, sync: usize, shape: u32, seed: u32, channel: usize) -> f32 {
        self.wave_shifted(beats, sync, shape, seed, channel, 0.)
    }
    #[inline(always)]
    pub fn wave_shifted(
        &mut self,
        beats: f64,
        sync: usize,
        shape: u32,
        seed: u32,
        channel: usize,
        offset: f32,
    ) -> f32 {
        let position = beats / DIVISIONS[sync];
        let position = if offset == 0. {
            position
        } else {
            position + offset as f64
        };
        let cycle = position.floor() as u64;
        let phase = position.fract();
        match shape {
            0 => dsp::sine(phase as f32),
            1 => (1. - 4. * (phase - 0.5).abs()) as f32,
            _ => {
                if self.key != Some((seed, cycle)) {
                    let hash = |k: u64| {
                        let h = probability_hash(
                            seed ^ 0x9e3779b9,
                            k as u32,
                            (k >> 32) as u32,
                            channel as u32,
                            0,
                        );
                        (h >> 8) as f32 * (2. / 16777216.) - 1.
                    };
                    self.from = hash(cycle);
                    self.to = hash(cycle.wrapping_add(1));
                    self.key = Some((seed, cycle));
                }
                let t = (phase * phase * (3. - 2. * phase)) as f32;
                self.from + (self.to - self.from) * t
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pitch_contour_formula_within_five_cents_at_all_rates() {
        for sr in [22050., 44100., 48000., 96000., 192000.] {
            for p in [
                [0., -5., 0.09, 0.012],
                [24., -24., 0., 0.001],
                [-12., 7., 0.02, 0.2],
            ] {
                let mut e = PitchEnvelope::new(&p, sr);
                for n in 0..(sr as usize / 3) {
                    let t = n as f64 / sr as f64;
                    let expected = if t <= p[2] as f64 {
                        p[0] as f64
                    } else {
                        p[1] as f64
                            + (p[0] - p[1]) as f64 * (-(t - p[2] as f64) / p[3] as f64).exp()
                    };
                    let measured = 12. * (e.next() as f64).log2();
                    assert!((measured - expected).abs() * 100. < 5.);
                }
            }
        }
    }
    #[test]
    fn synced_random_uses_frozen_hash_and_smoothstep_including_high_cycle_bits() {
        let mut lfo = SyncedLfo::default();
        for channel in [0, 7, 8, 15] {
            for cycle in [0u64, 1, 63, (1 << 32) + 17] {
                for fraction in [0., 0.25, 0.5, 0.75] {
                    let value = |k| {
                        let h = probability_hash(
                            1 ^ 0x9e3779b9,
                            k as u32,
                            (k >> 32) as u32,
                            channel as u32,
                            0,
                        );
                        (h >> 8) as f32 * (2. / 16777216.) - 1.
                    };
                    let t = (fraction * fraction * (3. - 2. * fraction)) as f32;
                    let expected = value(cycle) + (value(cycle + 1) - value(cycle)) * t;
                    // A cache belongs to one channel, as in Engine.
                    lfo.key = None;
                    assert_eq!(
                        lfo.wave((cycle as f64 + fraction) * 0.25, 1, 2, 1, channel),
                        expected
                    );
                }
            }
        }
    }
    #[test]
    fn slide_linear_semitones_exact_endpoint_and_retarget() {
        let mut s = Slide::new(60., 72., 1234.5);
        for i in 0..=1235 {
            let expected = 60. + 12. * (i as f64 / 1234.5).min(1.);
            assert!((s.next() as f64 - expected).abs() < 0.00001);
        }
        assert_eq!(s.current, 72.);
        let mut s = Slide::new(s.current, 48., 77.);
        for _ in 0..=77 {
            s.next();
        }
        assert_eq!(s.current, 48.);
    }
}

#[cfg(test)]
mod phase_tests {
    use super::*;
    #[test]
    fn phase_one_selects_next_random_cycle_and_fractional_offsets_shift_hashes() {
        for ch in [0, 7, 8, 15] {
            for (sync, &division) in DIVISIONS.iter().enumerate().skip(1) {
                for shape in 0..=2 {
                    for phase in [0., 0.25, 0.75, 1.] {
                        let mut a = SyncedLfo::default();
                        let mut b = SyncedLfo::default();
                        let expected =
                            b.wave((17.25 + phase as f64) * division, sync, shape, 1, ch);
                        assert_eq!(
                            a.wave_shifted(17.25 * division, sync, shape, 1, ch, phase),
                            expected
                        );
                    }
                }
            }
        }
        let mut a = SyncedLfo::default();
        let zero = a.wave_shifted(0., 1, 2, 1, 0, 0.);
        let one = a.wave_shifted(0., 1, 2, 1, 0, 1.);
        assert_ne!(zero, one);
    }
}
