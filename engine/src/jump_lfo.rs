//! Finite correction of discontinuities, without filtering the continuing ramp.
#[derive(Clone, Copy, Default)]
pub(crate) struct JumpLfo {
    previous: f32,
    correction: f32,
    age: u32,
    shape: u32,
    sync: usize,
    offset: u32,
    position: f64,
    segment: i64,
}
impl JumpLfo {
    pub fn clear(&mut self) {
        // wave() initializes the correction and age whenever inactive. The
        // remaining history is overwritten before it can affect an output.
        self.shape = 0;
    }
    pub fn legacy(&mut self, wave: f32, active: bool) {
        self.previous = wave;
        // 0 is inactive, 1 is a legacy wave, 3..=5 are corrected shapes.
        self.shape = u32::from(active);
    }
    #[inline(never)]
    pub fn wave(
        &mut self,
        position: f64,
        shape: u32,
        sync: usize,
        offset: f32,
        sr: f32,
        relocated: bool,
    ) -> f32 {
        let p = position.fract();
        let raw = match shape {
            3 => (1. - 2. * p) as f32,
            4 => (2. * p - 1.) as f32,
            _ => {
                if p < 0.5 {
                    1.
                } else {
                    -1.
                }
            }
        };
        let segment = (position * if shape == 5 { 2. } else { 1. }).floor() as i64;
        let frames = (0.001 * sr as f64).ceil().max(1.) as u32;
        let event = self.shape != shape
            || self.sync != sync
            || self.offset != offset.to_bits()
            || relocated
            || segment != self.segment
            || position < self.position;
        if self.shape == 0 {
            self.previous = raw;
            self.correction = 0.;
            self.age = frames;
        } else if event {
            self.correction = self.previous - raw;
            self.age = 0;
        }
        let y = if self.age < frames {
            let y = (raw + self.correction * (1. - self.age as f32 / frames as f32)).clamp(-1., 1.);
            self.age += 1;
            y
        } else {
            self.correction = 0.;
            raw
        };
        self.previous = y;
        self.shape = shape;
        self.sync = sync;
        self.offset = offset.to_bits();
        self.position = position;
        self.segment = segment;
        y
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn saw_gain_acceptance_and_edges_every_callback_offset() {
        for shape in [3, 4, 5] {
            for offset in 0..128 {
                let mut l = JumpLfo::default();
                for _ in 0..offset + 100 {
                    l.wave(0.49, shape, 1, 0., 48000., false);
                }
                let previous = l.previous;
                for age in 0..=48 {
                    let p = if shape == 5 { 0.5 } else { 1. };
                    let y = l.wave(p, shape, 1, 0., 48000., false);
                    if age == 0 {
                        assert!((y - previous).abs() < 1e-7);
                    }
                    if age == 48 {
                        assert_eq!(y, if shape == 4 || shape == 5 { -1. } else { 1. });
                    }
                }
            }
        }
        for p in [0.125, 0.375, 0.625, 0.875] {
            let mut l = JumpLfo::default();
            let w = l.wave(p, 3, 1, 0., 48000., false);
            let gain = 1. - 0.6 * (1. - w) / 2.;
            let db = 20. * gain.log10();
            println!("M18 saw phase {p}: {db:.6} dB");
            assert!((db as f64 - 20. * (1. - 0.6 * p).log10()).abs() < 0.2);
        }
    }
    #[test]
    fn rates_phases_divisions_and_every_sample_retarget() {
        for sr in [8000., 22050., 44100., 48000., 96000., 192000.] {
            for bpm in [40., 120., 240.] {
                for sync in 0..9 {
                    for shape in [3, 4, 5] {
                        for offset in [0., 0.25, 0.5, 1.] {
                            for rate in [0.005, 8.] {
                                let mut l = JumpLfo::default();
                                let step = if sync == 0 {
                                    rate / sr as f64
                                } else {
                                    bpm / (60. * sr as f64 * crate::shaping::DIVISIONS[sync])
                                };
                                for frame in 0..1024 {
                                    let p =
                                        frame as f64 * step + if sync == 0 { 0. } else { offset };
                                    let y = l.wave(p, shape, sync, offset as f32, sr, false);
                                    assert!(y.is_finite() && (-1. ..=1.).contains(&y));
                                    if l.correction == 0. && shape == 3 {
                                        assert!((y - (1. - 2. * p.fract()) as f32).abs() < 1e-6);
                                    }
                                }
                                for frame in 0..128 {
                                    let previous = l.previous;
                                    let y = l.wave(
                                        (frame % 2) as f64 * 0.75,
                                        shape,
                                        sync,
                                        0.,
                                        sr,
                                        true,
                                    );
                                    assert!((y - previous).abs() < 2e-7);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
