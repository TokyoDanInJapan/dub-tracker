//! Feed-forward post-pan side injection. All memory is allocated at start-up.
use crate::{dsp::BodyHighPass, memory};
pub(crate) struct Widener {
    ring: Box<[f32]>,
    write: usize,
    valid: usize,
    horizon: usize,
    hp: BodyHighPass,
    enabled: bool,
    tap: usize,
    next: usize,
    requested: usize,
    requested_ms: Option<u32>,
    fade: usize,
    fade_frames: usize,
    sr: f32,
    top: Top,
}
impl Widener {
    pub fn new(sr: f32) -> Result<Self, i32> {
        Ok(Self {
            ring: memory::filled((0.030 * sr).ceil() as usize, 0.)?,
            write: 0,
            valid: 0,
            horizon: 0,
            hp: BodyHighPass::default(),
            enabled: false,
            tap: 1,
            next: 1,
            requested: 1,
            requested_ms: None,
            fade: 0,
            fade_frames: (0.020 * sr).ceil() as usize,
            sr,
            top: Top::new(sr),
        })
    }
    pub fn clear(&mut self) {
        self.top.clear();
        self.valid = 0;
        self.horizon = 0;
        self.hp = BodyHighPass::default();
        self.enabled = false;
        self.fade = 0;
    }
    /// Controls run even on a silent strip. A bypass adopts its latest tap.
    pub fn prepare(&mut self, width: f32, hz: f32, ms: f32, refresh: bool) {
        self.prepare_inner::<false>(width, hz, ms, refresh);
    }
    pub fn prepare_legacy(&mut self, width: f32, hz: f32, ms: f32, refresh: bool) {
        self.prepare_inner::<true>(width, hz, ms, refresh);
    }
    fn prepare_inner<const LEGACY: bool>(&mut self, width: f32, hz: f32, ms: f32, refresh: bool) {
        if self.requested_ms != Some(ms.to_bits()) {
            self.requested_ms = Some(ms.to_bits());
            self.requested = ((ms * self.sr / 1000.).round() as usize).clamp(1, self.ring.len());
        }
        if width == 0. {
            if self.enabled {
                self.clear();
            }
            self.tap = self.requested;
            self.next = self.tap;
            return;
        }
        if !self.enabled {
            self.tap = self.requested;
            self.next = self.tap;
            self.enabled = true;
            self.hp.configure(hz, self.sr);
            if LEGACY {
                // Preserve sentinel adoption before a future host edit enables
                // the top filter; the continuing bypass has no clock work.
                self.top.prepare(20000., refresh);
            }
        } else if refresh {
            self.hp.configure(hz, self.sr);
        }
        if self.fade == 0 && self.tap != self.requested {
            self.next = self.requested;
            self.fade = self.fade_frames;
        }
    }
    pub fn prepare_top(&mut self, target: f32, refresh: bool) {
        if self.enabled {
            self.top.prepare(target, refresh);
        }
    }
    pub fn top_moving(&self) -> bool {
        // prepare_top leaves exact bypass only after the final clock tick.
        self.enabled
            && self.top.fade.value != 0.
            && (!self.top.fade.settled() || !self.top.hz.is_stationary())
    }
    pub fn is_idle(&self) -> bool {
        self.is_idle_legacy() && self.top.is_idle()
    }
    pub fn is_idle_legacy(&self) -> bool {
        self.horizon == 0 && self.hp.is_idle() && self.fade == 0
    }
    fn read(&self, tap: usize) -> f32 {
        if tap > self.valid {
            0.
        } else {
            let index = self.write + self.ring.len() - tap;
            self.ring[if index >= self.ring.len() {
                index - self.ring.len()
            } else {
                index
            }]
        }
    }
    pub fn process(&mut self, mid: f32, width: f32) -> f32 {
        self.process_inner::<true>(mid, width)
    }
    pub fn process_legacy(&mut self, mid: f32, width: f32) -> f32 {
        self.process_inner::<false>(mid, width)
    }
    fn process_inner<const TOP: bool>(&mut self, mid: f32, width: f32) -> f32 {
        debug_assert!(self.enabled);
        let mut delayed = self.read(self.tap);
        if self.fade != 0 {
            let fraction = (self.fade_frames - self.fade) as f32 / self.fade_frames as f32;
            delayed += (self.read(self.next) - delayed) * fraction;
            self.fade -= 1;
            if self.fade == 0 {
                self.tap = self.next;
            }
        }
        self.ring[self.write] = mid;
        self.write += 1;
        if self.write == self.ring.len() {
            self.write = 0;
        }
        self.valid = (self.valid + 1).min(self.ring.len());
        self.horizon = if mid != 0. {
            self.ring.len()
        } else {
            self.horizon.saturating_sub(1)
        };
        let h = self.hp.process(delayed);
        width * if TOP { self.top.process(h) } else { h }
    }
}

struct Top {
    filter: crate::dsp::StereoSvf,
    fade: crate::inserts::Fade,
    hz: crate::params::Param,
    initialized: bool,
    sr: f32,
    configured: u32,
}
impl Top {
    fn new(sr: f32) -> Self {
        let mut hz = crate::params::Param::default();
        use crate::contract::channel;
        hz.setup(&channel::SPECS[channel::WIDTH_TOP_HZ], 20000., sr);
        Self {
            filter: Default::default(),
            fade: crate::inserts::Fade::new(0., (0.020 * sr).ceil() as u32),
            hz,
            initialized: false,
            sr,
            configured: 0,
        }
    }
    fn clear(&mut self) {
        *self = Self::new(self.sr);
    }
    fn prepare(&mut self, target: f32, refresh: bool) {
        // A settled sentinel has no filter or clock work. Preserve initial
        // adoption and the final fade-out tick before taking this fast path.
        if target == 20000. && self.initialized && self.fade.value == 0. {
            return;
        }
        self.prepare_active(target, refresh);
    }
    #[inline(never)]
    fn prepare_active(&mut self, target: f32, refresh: bool) {
        let enabled = target != 20000.;
        if !self.initialized {
            self.initialized = true;
            self.fade = crate::inserts::Fade::new(
                if enabled { 1. } else { 0. },
                (0.020 * self.sr).ceil() as u32,
            );
            self.hz.value = target;
            self.hz.target = target;
        }
        if enabled {
            if self.fade.value == 0. && self.fade.settled() {
                self.filter = Default::default();
                self.hz.value = target;
                self.configured = 0;
            }
            self.hz.target = target;
            self.hz.tick();
        }
        self.fade.retarget(if enabled { 1. } else { 0. });
        self.fade.tick();
        if self.fade.value == 0. {
            self.filter = Default::default();
            self.hz.target = self.hz.value;
            self.hz.tick();
            return;
        }
        if (refresh || self.configured == 0) && self.configured != self.hz.value.to_bits() {
            self.filter
                .configure(self.hz.value, std::f32::consts::SQRT_2, self.sr);
            self.configured = self.hz.value.to_bits();
        }
    }
    fn is_idle(&self) -> bool {
        self.fade.value == 0. || self.filter.is_idle()
    }
    fn process(&mut self, h: f32) -> f32 {
        if self.fade.value == 0. {
            h
        } else {
            self.process_active(h)
        }
    }
    // Keep the optional top filter's registers out of the sentinel path.
    #[inline(never)]
    fn process_active(&mut self, h: f32) -> f32 {
        crate::inserts::blend(h, self.filter.process(0, h).0, self.fade.value)
    }
}

/// Preserve the legacy multiplication order, including its exact-zero path.
pub(crate) fn route(
    x: [f32; 2],
    pan: [f32; 2],
    dry_gain: f32,
    send_gain: f32,
    injection: Option<f32>,
) -> ([f32; 2], [f32; 2]) {
    let mut dry = [x[0] * dry_gain * pan[0], x[1] * dry_gain * pan[1]];
    let mut send = [x[0] * send_gain * pan[0], x[1] * send_gain * pan[1]];
    if let Some(a) = injection {
        dry[0] += dry_gain * a;
        dry[1] -= dry_gain * a;
        send[0] += send_gain * a;
        send[1] -= send_gain * a;
    }
    (dry, send)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mono_sum_pan_duck_and_existing_side() {
        for sr in [8000., 48000., 192000.] {
            let mut w = Widener::new(sr).unwrap();
            for i in 0..20000 {
                let pan_value = (i % 1001) as f32 / 500. - 1.;
                let pan = [
                    ((1. - pan_value) * 0.5).sqrt(),
                    ((1. + pan_value) * 0.5).sqrt(),
                ];
                let x = [
                    (i as f32 * 0.117).sin(),
                    if i % 2 == 0 {
                        (i as f32 * 0.117).sin()
                    } else {
                        (i as f32 * 0.19).sin()
                    },
                ];
                let width = (i % 997) as f32 / 498.;
                w.prepare(
                    width,
                    100. + (i % 7901) as f32,
                    if i % 3000 < 1500 { 1. } else { 30. },
                    i % 16 == 0,
                );
                let a = if width == 0. {
                    None
                } else {
                    Some(w.process((x[0] * pan[0] + x[1] * pan[1]) * 0.5, width))
                };
                let dry_gain = 0.7 * (1. - (i % 101) as f32 / 100.);
                let (dry, send) = route(x, pan, dry_gain, 0.7, a);
                for (pair, gain) in [(dry, dry_gain), (send, 0.7)] {
                    let base = [x[0] * gain * pan[0], x[1] * gain * pan[1]];
                    let bound = 8.
                        * f32::EPSILON
                        * (base[0].abs() + base[1].abs() + 2. * (gain * a.unwrap_or(0.)).abs())
                            .max(1.);
                    assert!(((pair[0] + pair[1]) - (base[0] + base[1])).abs() <= bound);
                    if a.is_none() {
                        assert_eq!(pair.map(f32::to_bits), base.map(f32::to_bits));
                    }
                    // Subsequent legacy/independent send ducks are scalar.
                    for duck in [0., 0.3, 1.] {
                        assert!(
                            ((pair[0] * duck + pair[1] * duck) - (base[0] * duck + base[1] * duck))
                                .abs()
                                <= bound
                        );
                    }
                }
            }
        }
    }
    #[test]
    fn tap_rounding_crossfade_queue_clear_and_silent_tails() {
        for sr in [8000., 48000., 96000., 192000.] {
            let mut w = Widener::new(sr).unwrap();
            assert_eq!(w.ring.len(), (0.030 * sr).ceil() as usize);
            w.prepare(1., 1000., 30., true);
            let tap = w.tap;
            assert_eq!(tap, w.ring.len());
            for i in 0..tap {
                assert_eq!(w.process(if i == 0 { 1. } else { 0. }, 1.), 0.);
            }
            assert_ne!(w.process(0., 1.), 0.);
            w.prepare(1., 1000., 1., true);
            let old = w.tap;
            let next = w.next;
            for _ in 0..w.fade_frames {
                w.prepare(1., 1000., 12., false);
                assert_eq!(w.next, next);
                w.process(0., 1.);
            }
            assert_ne!(w.tap, old);
            w.prepare(1., 1000., 12., false);
            assert_eq!(w.next, (0.012 * sr).round() as usize);
            for _ in 0..(sr as usize * 2) {
                w.prepare(1., 1000., 12., false);
                w.process(0., 1.);
            }
            assert!(w.is_idle());
            w.process(1., 1.);
            w.prepare(0., 1000., 1., false);
            assert!(w.is_idle());
            assert_eq!(w.valid, 0);
            w.prepare(1., 1000., 1., true);
            for _ in 0..tap * 2 {
                assert_eq!(w.process(0., 1.), 0.);
            }
        }
    }
}
#[cfg(test)]
mod top_tests {
    use super::*;
    #[test]
    fn side_attenuation_and_exact_sentinel_at_every_rate() {
        for sr in [8000., 22050., 44100., 48000., 96000., 192000.] {
            let mut top = Top::new(sr);
            top.prepare(20000., true);
            for x in [-0., 0., 0.5, -1.] {
                assert_eq!(top.process(x).to_bits(), x.to_bits());
            }
            let n = (0.020 * sr).ceil() as usize;
            for _ in 0..n {
                top.prepare(150., true);
                top.process(1.);
            }
            assert_eq!(top.fade.value, 1.);
            let held = top.hz.value;
            for _ in 0..n {
                top.prepare(20000., true);
                assert_eq!(top.hz.value, held);
                top.process(0.);
            }
            assert_eq!(top.fade.value, 0.);
            assert!(top.is_idle());
            assert_eq!(top.process(-0.).to_bits(), (-0f32).to_bits());
        }
        for hz in [100., 600.] {
            let mut top = Top::new(48000.);
            top.prepare(150., true);
            let mut a = 0f64;
            let mut b = 0f64;
            for i in 0..144000 {
                let x = (std::f64::consts::TAU * hz * i as f64 / 48000.).sin() as f32;
                let y = top.process(x);
                if i >= 96000 {
                    a += (x as f64).powi(2);
                    b += (y as f64).powi(2);
                }
            }
            let db = 10. * (b / a).log10();
            println!("M18 width LP {hz}: {db:.6} dB");
            assert!(if hz == 100. { db.abs() < 3. } else { db < -12. });
        }
    }
}
