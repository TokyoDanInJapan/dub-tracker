// Frozen M13 arithmetic oracle, copied before the M15 DSP edit. Test-only.
//! M13: a wet-only DC blocker, finite live ramp, and frequency-dependent mix.
use super::table;
use crate::dsp;

#[derive(Clone, Copy, Default)]
#[cfg_attr(test, derive(Debug, PartialEq))]
pub(crate) struct Drive {
    value: f32,
    target: f32,
    step: f32,
    left: u32,
    ramp_frames: u32,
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
impl Drive {
    pub fn new(value: f32, sr: f32) -> Self {
        let mut drive = Self {
            value,
            target: value,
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
        self.bias = if self.left == 0 {
            (self.gain * 0.2).tanh()
        } else {
            lookup(&table::BIAS, self.value)
        };
        self.norm = lookup(&table::NORM, self.value);
    }
    pub fn retarget(&mut self, value: f32) {
        if self.target != value {
            self.target = value;
            self.left = self.ramp_frames;
            self.step = (value - self.value) / self.left as f32;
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
            self.constants();
        }
        if self.value == 0. {
            self.previous = 0.;
            self.high = 0.;
            return x;
        }
        let u = ((self.gain * (x + 0.2)).tanh() - self.bias) / self.norm;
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
