//! Insert types after `eq`: compressor, chorus and bit crusher.
//! Each is zero-latency, and allocates nothing. A state that reports idle
//! returns silence for silence without changing, so a skipped strip and a
//! processed one stay bit for bit the same.
use crate::contract::{insert_chorus, insert_compressor, insert_crusher};
use crate::dsp::{sine, zap};
use crate::inserts::Fade;
use std::f32::consts::{FRAC_1_SQRT_2, TAU};

/// The longest chorus delay is `delay` plus `depth` at their maxima, 28 ms.
const LINE_SECONDS: f32 = 0.028;
/// Frames of one side of a chorus line, with room for the interpolator.
pub(crate) fn line_frames(sr: f32) -> usize {
    (LINE_SECONDS * sr).ceil() as usize + 4
}

/// log2 of a positive normal number, within 1e-6. The same on every target,
/// unlike the platform's `ln`.
#[inline]
fn log2(x: f32) -> f32 {
    let bits = x.to_bits();
    let shift = bits.wrapping_sub(0x3f35_04f3) & 0xff80_0000;
    let m = f32::from_bits(bits.wrapping_sub(shift));
    let e = (shift as i32 >> 23) as f32;
    let t = (m - 1.) / (m + 1.);
    let s = t * t;
    e + t * (2.885_39 + s * (0.961_796_7 + s * (0.577_078_04 + s * 0.412_198_6)))
}
/// 2^x for x in -126 to 126, within 1e-6 of its value.
#[inline]
fn exp2(x: f32) -> f32 {
    let whole = (x + 0.5).floor();
    let y = (x - whole) * std::f32::consts::LN_2;
    let p = 1. + y * (1. + y * (0.5 + y * (1. / 6. + y * (1. / 24. + y * (1. / 120. + y / 720.)))));
    p * f32::from_bits(((whole as i32 + 127) as u32) << 23)
}
const DB_PER_LOG2: f32 = 6.020_6;
fn from_db(db: f32) -> f32 {
    exp2(db / DB_PER_LOG2)
}

#[derive(Clone, Copy, Default)]
pub(crate) struct Compressor {
    key: Option<[u32; 8]>,
    threshold: f32,
    slope: f32,
    knee: f32,
    attack: f32,
    release: f32,
    makeup: f32,
    /// Linear level under which the gain computer always gives 0 dB.
    floor: f32,
    /// None: the detector hears its input as it is.
    high_pass: Option<f32>,
    low: [f32; 2],
    /// The channel the detector hears, or `SOURCE_SELF`.
    source: usize,
    /// Gain reduction in dB, from 0 up.
    reduction: f32,
}
impl Compressor {
    fn configure(&mut self, p: &[f32; 15], sr: f32) {
        use insert_compressor as i;
        let key = [
            i::THRESHOLD,
            i::RATIO,
            i::ATTACK,
            i::RELEASE,
            i::KNEE,
            i::MAKEUP,
            i::SOURCE,
            i::DETECTOR_HZ,
        ]
        .map(|x| p[x].to_bits());
        if self.key == Some(key) {
            return;
        }
        self.key = Some(key);
        self.threshold = p[i::THRESHOLD];
        self.slope = 1. - 1. / p[i::RATIO];
        self.knee = p[i::KNEE];
        self.attack = 1. - (-1. / (p[i::ATTACK] * sr)).exp();
        self.release = 1. - (-1. / (p[i::RELEASE] * sr)).exp();
        self.makeup = if p[i::MAKEUP] == 0. {
            1.
        } else {
            from_db(p[i::MAKEUP])
        };
        self.floor = from_db(self.threshold - self.knee * 0.5);
        self.source = p[i::SOURCE] as usize;
        let hz = p[i::DETECTOR_HZ];
        self.high_pass = if hz <= i::SPECS[i::DETECTOR_HZ].min {
            self.low = [0.; 2];
            None
        } else {
            Some(1. - (-TAU * hz / sr).exp())
        };
    }
    /// Gain reduction in dB for a level in dB: a quadratic knee about the threshold.
    fn target(&self, level: f32) -> f32 {
        let over = level - self.threshold;
        if 2. * over >= self.knee {
            self.slope * over
        } else {
            let x = over + self.knee * 0.5;
            if x <= 0. {
                0.
            } else {
                self.slope * x * x / (2. * self.knee)
            }
        }
    }
    fn is_idle(&self) -> bool {
        // Another channel can move this gain while the strip itself is silent.
        self.source == insert_compressor::SOURCE_SELF as usize
            && self.reduction == 0.
            && self.low == [0.; 2]
    }
    #[inline]
    fn process(&mut self, x: [f32; 2], buses: &[[f32; 2]]) -> [f32; 2] {
        // SOURCE_SELF is past the last channel.
        let mut heard = buses.get(self.source).copied().unwrap_or(x);
        if let Some(g) = self.high_pass {
            for (low, v) in self.low.iter_mut().zip(&mut heard) {
                *low = zap(*low + g * (*v - *low));
                *v -= *low;
            }
        }
        let level = heard[0].abs().max(heard[1].abs());
        let target = if level > self.floor {
            self.target(DB_PER_LOG2 * log2(level))
        } else {
            0.
        };
        if target != 0. || self.reduction != 0. {
            let g = if target > self.reduction {
                self.attack
            } else {
                self.release
            };
            self.reduction += g * (target - self.reduction);
            // A step of a thousandth of a dB ends the release.
            if target == 0. && self.reduction < 0.001 {
                self.reduction = 0.;
            }
        }
        let gain = if self.reduction == 0. {
            self.makeup
        } else {
            self.makeup * exp2(-self.reduction / DB_PER_LOG2)
        };
        [x[0] * gain, x[1] * gain]
    }
}

#[derive(Clone, Copy, Default)]
pub(crate) struct Chorus {
    frames: usize,
    write: usize,
    /// Frames written since the state was cleared. Older memory is never read.
    filled: usize,
    /// Frames since the last value written that was not zero.
    quiet: usize,
    sr: f32,
    step: f32,
    spread: f32,
    delay: f32,
    depth: f32,
    feedback: f32,
    /// None: the wet signal keeps its low end.
    low_cut: Option<f32>,
    low_cut_hz: f32,
    low: [f32; 2],
    phase: f32,
    /// 1 is the chorus, 0 the vibrato.
    dry: Fade,
}
impl Chorus {
    fn new(p: &[f32; 15], sr: f32) -> Self {
        let frames = line_frames(sr);
        let mut state = Self {
            frames,
            quiet: frames,
            sr,
            dry: Fade::new(Self::wanted(p), (0.010 * sr).ceil() as u32),
            ..Self::default()
        };
        state.configure(p);
        state
    }
    fn wanted(p: &[f32; 15]) -> f32 {
        (p[insert_chorus::MODE] as u32 == insert_chorus::MODE_CHORUS) as u32 as f32
    }
    fn configure(&mut self, p: &[f32; 15]) {
        use insert_chorus as i;
        self.step = p[i::RATE] / self.sr;
        self.spread = 0.5 * p[i::SPREAD];
        self.delay = p[i::DELAY] * 0.001 * self.sr;
        self.depth = p[i::DEPTH] * 0.0005 * self.sr;
        self.feedback = p[i::FEEDBACK];
        let hz = p[i::LOW_CUT];
        if hz == self.low_cut_hz {
            return;
        }
        self.low_cut_hz = hz;
        self.low_cut = if hz <= i::SPECS[i::LOW_CUT].min {
            self.low = [0.; 2];
            None
        } else {
            Some(1. - (-TAU * hz / self.sr).exp())
        };
    }
    fn is_idle(&self) -> bool {
        self.quiet >= self.frames && self.low == [0.; 2]
    }
    #[inline]
    fn read(&self, line: &[f32], back: usize) -> f32 {
        if back > self.filled {
            return 0.;
        }
        let at = if self.write >= back {
            self.write - back
        } else {
            self.write + self.frames - back
        };
        line[at]
    }
    /// A cubic through the four frames about a point `delay` frames back.
    #[inline]
    fn tap(&self, line: &[f32], delay: f32) -> f32 {
        // The write index holds the frame to come, so 1 is the newest frame.
        let delay = delay.clamp(1., (self.frames - 3) as f32);
        let whole = delay as usize;
        let t = delay - whole as f32;
        let [a, b, c, d] = [0, 1, 2, 3].map(|k| self.read(line, whole + k));
        let c1 = 0.5 * (c - a);
        let c2 = a - 2.5 * b + 2. * c - 0.5 * d;
        let c3 = 0.5 * (d - a) + 1.5 * (b - c);
        b + t * (c1 + t * (c2 + t * c3))
    }
    #[inline]
    fn process(&mut self, x: [f32; 2], line: &mut [f32]) -> [f32; 2] {
        if x == [0.; 2] && self.is_idle() {
            return x;
        }
        let (left, right) = line.split_at_mut(self.frames);
        let lines = [left, &mut right[..self.frames]];
        let mut out = [0.; 2];
        let mut heard = false;
        for side in 0..2 {
            let mut phase = self.phase + self.spread * side as f32;
            if phase >= 1. {
                phase -= 1.;
            }
            let delay = self.delay + self.depth * (1. + sine(phase));
            let wet = self.tap(lines[side], delay);
            let next = zap(x[side] + self.feedback * wet);
            lines[side][self.write] = next;
            heard |= next != 0.;
            let mut cut = wet;
            if let Some(g) = self.low_cut {
                self.low[side] = zap(self.low[side] + g * (wet - self.low[side]));
                cut -= self.low[side];
            }
            let chorus = FRAC_1_SQRT_2 * (x[side] + cut);
            out[side] = crate::inserts::blend(wet, chorus, self.dry.value);
        }
        self.quiet = if heard {
            0
        } else {
            (self.quiet + 1).min(self.frames)
        };
        self.filled = (self.filled + 1).min(self.frames);
        self.write += 1;
        if self.write == self.frames {
            self.write = 0;
        }
        self.phase += self.step;
        if self.phase >= 1. {
            self.phase -= 1.;
        }
        out
    }
}

#[derive(Clone, Copy)]
pub(crate) struct Crusher {
    bits: f32,
    /// Quantiser steps in 1, or 0 to leave the level alone.
    steps: f32,
    advance: f32,
    phase: f32,
    held: [f32; 2],
}
impl Crusher {
    fn new(p: &[f32; 15], sr: f32) -> Self {
        let mut state = Self {
            bits: -1.,
            steps: 0.,
            advance: 1.,
            phase: 1.,
            held: [0.; 2],
        };
        state.configure(p, sr);
        state
    }
    fn configure(&mut self, p: &[f32; 15], sr: f32) {
        use insert_crusher as i;
        if self.bits != p[i::BITS] {
            self.bits = p[i::BITS];
            self.steps = if self.bits >= i::SPECS[i::BITS].max {
                0.
            } else {
                exp2(self.bits - 1.)
            };
        }
        self.advance = if p[i::RATE] >= i::SPECS[i::RATE].max {
            1.
        } else {
            (p[i::RATE] / sr).min(1.)
        };
    }
    fn is_idle(&self) -> bool {
        self.held == [0.; 2] && self.phase == 1.
    }
    #[inline]
    fn process(&mut self, x: [f32; 2]) -> [f32; 2] {
        if x == [0.; 2] && self.held == [0.; 2] {
            // The next sound is taken at once, as after a clear.
            self.phase = 1.;
            return x;
        }
        if self.phase >= 1. {
            self.phase -= 1.;
            self.held = if self.steps == 0. {
                x
            } else {
                x.map(|v| (v * self.steps).round() / self.steps)
            };
        }
        self.phase += self.advance;
        self.held
    }
}

/// The state of a slot whose type is not `eq`.
#[derive(Clone, Copy, Default)]
pub(crate) enum Fx {
    #[default]
    None,
    Compressor(Compressor),
    Chorus(Chorus),
    Crusher(Crusher),
}
impl Fx {
    pub fn new(kind: u32, p: &[f32; 15], sr: f32) -> Self {
        match kind {
            insert_compressor::TYPE_ID => {
                let mut state = Compressor::default();
                state.configure(p, sr);
                Self::Compressor(state)
            }
            insert_chorus::TYPE_ID => Self::Chorus(Chorus::new(p, sr)),
            insert_crusher::TYPE_ID => Self::Crusher(Crusher::new(p, sr)),
            _ => Self::None,
        }
    }
    /// Take the current settings, and move the state's own fades by a frame.
    /// Returns whether a fade still runs, so that the slot is called again.
    pub fn prepare(&mut self, p: &[f32; 15], sr: f32, refresh: bool) -> bool {
        match self {
            Self::None => {}
            Self::Compressor(state) => {
                if refresh {
                    state.configure(p, sr);
                }
            }
            Self::Chorus(state) => {
                state.configure(p);
                state.dry.retarget(Chorus::wanted(p));
                state.dry.tick();
                return !state.dry.settled();
            }
            Self::Crusher(state) => state.configure(p, sr),
        }
        false
    }
    pub fn is_idle(&self) -> bool {
        match self {
            Self::None => true,
            Self::Compressor(state) => state.is_idle(),
            Self::Chorus(state) => state.is_idle(),
            Self::Crusher(state) => state.is_idle(),
        }
    }
    /// `buses` are what a compressor can listen to, `line` a chorus's memory.
    #[inline]
    pub fn process(&mut self, x: [f32; 2], buses: &[[f32; 2]], line: &mut [f32]) -> [f32; 2] {
        match self {
            Self::None => x,
            Self::Compressor(state) => state.process(x, buses),
            Self::Chorus(state) => state.process(x, line),
            Self::Crusher(state) => state.process(x),
        }
    }
}
#[cfg(test)]
#[path = "insert_fx_tests.rs"]
mod tests;
