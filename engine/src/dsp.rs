//! Allocation-free DSP primitives. Delay memory is allocated only by constructors.
use crate::contract::global;
use std::f32::consts::{PI, TAU};
pub fn zap(x: f32) -> f32 {
    if x.abs() < 1e-20 {
        0.
    } else {
        x
    }
}
pub fn sine(p: f32) -> f32 {
    (TAU * p).sin()
}
pub fn coeff(hz: f32, sr: f32) -> f32 {
    1. - (-TAU * hz.min(sr * 0.45) / sr).exp()
}
#[derive(Clone, Copy)]
pub struct Rng(pub u32);
impl Rng {
    pub fn new(seed: u32) -> Self {
        Self(if seed == 0 { 0x6d2b79f5 } else { seed })
    }
    pub fn next_u32(&mut self) -> u32 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.0 = x;
        x
    }
    pub fn bipolar(&mut self) -> f32 {
        (self.next_u32() >> 8) as f32 * (2. / 16777216.) - 1.
    }
}
#[derive(Clone, Copy)]
pub struct Svf {
    frequency: Option<(u32, u32)>,
    a: f32,
    b: f32,
    g: f32,
    k: f32,
    denominator: f32,
}
impl Default for Svf {
    fn default() -> Self {
        Self {
            frequency: None,
            a: 0.,
            b: 0.,
            g: 0.,
            k: 0.,
            denominator: 1.,
        }
    }
}
impl Svf {
    pub(crate) fn is_idle(&self) -> bool {
        self.a == 0. && self.b == 0.
    }
    pub fn configure(&mut self, hz: f32, res: f32, sr: f32) {
        let key = (hz.to_bits(), sr.to_bits());
        if self.frequency != Some(key) {
            self.frequency = Some(key);
            self.g = (PI * hz.clamp(5., sr * 0.45) / sr).tan();
        }
        self.k = 2. - 1.95 * res.clamp(0., 0.99);
        self.denominator = 1. + self.g * (self.g + self.k);
    }
    /// Both strip sides receive identical controls on the same refresh grid.
    /// Share only the coefficient calculation, never either side's history.
    pub fn configure_pair(pair: &mut [Self; 2], hz: f32, res: f32, sr: f32) {
        pair[0].configure(hz, res, sr);
        pair[1].frequency = pair[0].frequency;
        pair[1].g = pair[0].g;
        pair[1].k = pair[0].k;
        pair[1].denominator = pair[0].denominator;
    }
    pub fn q(&mut self, hz: f32, q: f32, sr: f32) {
        self.configure(hz, 0., sr);
        self.k = 1. / q.max(0.5);
        self.denominator = 1. + self.g * (self.g + self.k);
    }
    pub fn process(&mut self, x: f32) -> (f32, f32) {
        // Component-level exact zero path; the containing strip still obeys
        // its original eligibility rule and advances every required control.
        if x == 0.
            && self.a.to_bits() == 0
            && self.b.to_bits() == 0
            && self.denominator > 0.
            && self.denominator.is_finite()
        {
            return (0., 0.);
        }
        let v1 = (self.a + self.g * (x - self.b)) / self.denominator;
        let v2 = self.b + self.g * v1;
        self.a = zap(2. * v1 - self.a);
        self.b = zap(2. * v2 - self.b);
        (v2, v1)
    }
    /// Radially rescale the existing conjugate poles to exp(-1/(tau*sr)).
    /// Their angle and the Q-normalized excitation stay unchanged. Q therefore
    /// still shapes the strike, but no longer determines its free decay.
    pub(crate) fn ring_scale(&self, tau: f32, sr: f32) -> f32 {
        let g = self.g as f64;
        let k = self.k as f64;
        let radius = ((1. + g * g - g * k) / (1. + g * g + g * k)).sqrt();
        ((-1. / (tau as f64 * sr as f64)).exp() / radius) as f32
    }
    pub(crate) fn bandpass_ring(&mut self, x: f32, scale: f32) -> f32 {
        let band = self.bandpass_normalized(x);
        self.a = zap(self.a * scale);
        self.b = zap(self.b * scale);
        band
    }
    /// Unity peak gain at the centre frequency, independent of Q (= 1/k).
    pub fn bandpass_normalized(&mut self, x: f32) -> f32 {
        self.process(x).1 * self.k
    }
}
// TPT state-variable filter with coefficients shared by the stereo pair.
// Cached divisions keep the additional channel/return stages inexpensive.
#[derive(Clone, Copy, Default)]
pub(crate) struct StereoSvf {
    state: [[f32; 2]; 2],
    a1: f32,
    a2: f32,
    a3: f32,
    k: f32,
}
impl StereoSvf {
    pub(crate) fn is_idle(&self) -> bool {
        self.state == [[0.; 2]; 2]
    }
    pub(crate) fn configure(&mut self, hz: f32, k: f32, sr: f32) {
        let g = (PI * hz.clamp(0.001, sr * 0.45) / sr).tan();
        self.configure_g(g, k);
    }
    pub(crate) fn configure_g(&mut self, g: f32, k: f32) {
        self.k = k;
        self.a1 = 1. / (1. + g * (g + k));
        self.a2 = g * self.a1;
        self.a3 = g * self.a2;
    }
    pub(crate) fn process(&mut self, side: usize, x: f32) -> (f32, f32) {
        let [s1, s2] = self.state[side];
        let v3 = x - s2;
        let band = self.a1 * s1 + self.a2 * v3;
        let low = s2 + self.a2 * s1 + self.a3 * v3;
        self.state[side] = [zap(2. * band - s1), zap(2. * low - s2)];
        (low, band)
    }
}

/// Unsmoothed mono Butterworth HP used by the rim body. Frequency is in Hz.
#[derive(Clone, Copy, Default)]
pub(crate) struct BodyHighPass {
    filter: StereoSvf,
    configuration: Option<(u32, u32)>,
}
impl BodyHighPass {
    pub(crate) fn is_idle(&self) -> bool {
        self.filter.state == [[0.; 2]; 2]
    }
    pub fn configure(&mut self, hz: f32, sr: f32) {
        let key = (hz.to_bits(), sr.to_bits());
        if self.configuration != Some(key) {
            self.configuration = Some(key);
            self.filter
                .configure(hz.min(0.45 * sr), std::f32::consts::SQRT_2, sr);
        }
    }
    pub fn process(&mut self, x: f32) -> f32 {
        let (low, band) = self.filter.process(0, x);
        x - std::f32::consts::SQRT_2 * band - low
    }
}

/// Constant-Q peaking bell in the bilinear domain; legacy Q is 0.707.
#[derive(Clone, Copy, Default)]
pub struct Bell {
    filter: StereoSvf,
    gain: f32,
    configuration: Option<[u32; 4]>,
}
impl Bell {
    pub(crate) fn is_idle(&self) -> bool {
        self.filter.state == [[0.; 2]; 2]
    }
    pub fn configure(&mut self, hz: f32, db: f32, sr: f32) {
        self.configure_q(hz, db, 0.707, sr);
    }
    pub fn configure_q(&mut self, hz: f32, db: f32, q: f32, sr: f32) {
        let configuration = [hz.to_bits(), db.to_bits(), sr.to_bits(), q.to_bits()];
        if self.configuration == Some(configuration) {
            return;
        }
        self.configuration = Some(configuration);
        let a = 10f32.powf(db / 40.);
        let k = 1. / (q * a);
        self.filter.configure(hz, k, sr);
        self.gain = (a * a - 1.) * k;
    }
    pub fn process(&mut self, side: usize, x: f32) -> f32 {
        let (_, band) = self.filter.process(side, x);
        // Avoid even a round-trip through M/S or an addition of zero at bypass.
        if self.gain == 0. {
            x
        } else {
            x + self.gain * band
        }
    }
}

/// 12 dB/oct Butterworth HP, with a finite 5 ms bypass crossfade.
#[derive(Clone, Copy, Default)]
pub struct HighPass {
    configuration: Option<(u32, u32)>,
    filter: StereoSvf,
    wet: f32,
    target: f32,
    step: f32,
}
impl HighPass {
    pub(crate) fn controls_settled(&self) -> bool {
        self.wet == self.target
    }
    pub(crate) fn is_idle(&self) -> bool {
        self.filter.state == [[0.; 2]; 2]
    }
    pub fn configure(&mut self, hz: f32, enabled: bool, sr: f32) {
        // Retain the last cutoff while fading out. Do not sweep towards DC
        // just because the sentinel zero requested bypass.
        if enabled && self.configuration != Some((hz.to_bits(), sr.to_bits())) {
            self.configuration = Some((hz.to_bits(), sr.to_bits()));
            self.filter.configure(hz, std::f32::consts::SQRT_2, sr);
        }
        self.target = if enabled { 1. } else { 0. };
        self.step = 1. / (0.005 * sr);
    }
    pub fn tick(&mut self) {
        self.wet += (self.target - self.wet).clamp(-self.step, self.step);
    }
    pub fn process(&mut self, side: usize, x: f32) -> f32 {
        if self.wet == 0. && self.target == 0. {
            self.filter.state[side] = [0.; 2];
            return x;
        }
        let (low, band) = self.filter.process(side, x);
        x - self.wet * (self.filter.k * band + low)
    }
}

/// Complementary one-pole side split; mid is never filtered or scaled.
#[derive(Clone, Copy, Default)]
pub struct ReturnTone {
    bell: Bell,
    split: f32,
    state: f32,
}
impl ReturnTone {
    pub fn configure(&mut self, hz: f32, db: f32, split_hz: f32, sr: f32) {
        self.bell.configure(hz, db, sr);
        let g = (PI * split_hz.min(sr * 0.45) / sr).tan();
        self.split = g / (1. + g);
    }
    pub fn process(&mut self, input: [f32; 2], low_width: f32, high_width: f32) -> [f32; 2] {
        let x = [
            self.bell.process(0, input[0]),
            self.bell.process(1, input[1]),
        ];
        let side = (x[0] - x[1]) * 0.5;
        let v = (side - self.state) * self.split;
        let low = v + self.state;
        self.state = zap(low + v);
        if low_width == 1. && high_width == 1. {
            return x;
        }
        // Applying only the side delta preserves the original samples exactly
        // at unity and avoids lossy mid/side reconstruction in the bypass path.
        let delta = (low_width - 1.) * low + (high_width - 1.) * (side - low);
        [x[0] + delta, x[1] - delta]
    }
}

pub fn blep(t: f32, dt: f32) -> f32 {
    if t < dt {
        let t = t / dt;
        t + t - t * t - 1.
    } else if t > 1. - dt {
        let t = (t - 1.) / dt;
        t * t + t + t + 1.
    } else {
        0.
    }
}
pub fn oscillator(p: f32, dt: f32, pw: f32, mix: f32) -> f32 {
    let saw = 2. * p - 1. - blep(p, dt);
    // Match the saw's fundamental polarity. Its projection onto the pulse
    // fundamental is nonnegative for every pulse width, not just 50% duty.
    let pulse = (if p < pw { -1. } else { 1. }) - blep(p, dt) + blep((p - pw).rem_euclid(1.), dt);
    saw + (pulse - saw) * mix
}
/// Bounded saturation with unit slope at zero, independent of drive gain.
pub fn saturate(x: f32, gain: f32) -> f32 {
    (x * gain).tanh() / gain
}
#[cfg_attr(test, derive(Clone, PartialEq))]
pub struct Line {
    data: Box<[f32]>,
    pos: usize,
}
impl Line {
    pub fn try_new(n: usize) -> Result<Self, i32> {
        Ok(Self {
            data: crate::memory::filled(n.max(8), 0.)?,
            pos: 0,
        })
    }
    pub fn clear(&mut self) {
        self.data.fill(0.);
        self.pos = 0;
    }
    fn copy_state_from(&mut self, source: &Self) {
        self.data.copy_from_slice(&source.data);
        self.pos = source.pos;
    }
    pub fn write(&mut self, x: f32) {
        self.data[self.pos] = zap(x);
        self.pos += 1;
        if self.pos == self.data.len() {
            self.pos = 0;
        }
    }
    pub fn read(&self, delay: f32) -> f32 {
        let n = self.data.len();
        let d = delay.clamp(2., (n - 3) as f32);
        let mut p = self.pos as f32 - d;
        if p < 0. {
            p += n as f32;
        }
        let whole = p as usize;
        let t = p - whole as f32;
        // p is within one ring; adding n can round up to n at large sizes.
        // Conditional wrapping avoids four integer divisions per cubic read.
        let i = if whole >= n { whole - n } else { whole };
        let a = self.data[if i == 0 { n - 1 } else { i - 1 }];
        let b = self.data[i];
        let c = self.data[if i + 1 >= n { i + 1 - n } else { i + 1 }];
        let d = self.data[if i + 2 >= n { i + 2 - n } else { i + 2 }];
        b + 0.5 * t * (c - a + t * (2. * a - 5. * b + 4. * c - d + t * (3. * (b - c) + d - a)))
    }
    fn decay_allpass(&mut self, x: f32, delay: f32, g: f32, loss: f32) -> f32 {
        let d = self.read(delay) * loss;
        let y = d - g * x;
        self.write(x + g * y);
        y
    }
    pub fn allpass(&mut self, x: f32, delay: f32, g: f32) -> f32 {
        let d = self.read(delay);
        let y = d - g * x;
        self.write(x + g * y);
        y
    }
}
// A tap transition owns its mode. Mid-fade requests replace only the queued
// destination, never either audible head; mode-only edits affect future requests.
#[derive(Clone, Copy)]
struct TapeTap {
    time: f32,
    old: f32,
    target: f32,
    requested: f32,
    mode: bool,
    requested_mode: bool,
    elapsed: u32,
    fading: bool,
    reset: bool,
    hp: [f32; 2],
    lp: [f32; 2],
}
impl TapeTap {
    fn new() -> Self {
        Self {
            time: 0.,
            old: 0.,
            target: 0.,
            requested: 0.,
            mode: false,
            requested_mode: false,
            elapsed: 0,
            fading: false,
            reset: true,
            hp: [0.; 2],
            lp: [0.; 2],
        }
    }
    fn clear(&mut self) {
        self.time = self.requested;
        self.old = self.requested;
        self.target = self.requested;
        self.hp = [0.; 2];
        self.lp = [0.; 2];
        self.fading = false;
        self.reset = true;
    }
    fn start(&mut self) {
        self.old = self.time;
        self.target = self.requested;
        self.mode = self.requested_mode;
        self.elapsed = 0;
        self.fading = !self.mode && self.time != self.target;
        if self.fading {
            self.time = self.target;
        }
    }
    fn configure(&mut self, target: f32, glide: bool) {
        if self.reset {
            self.requested = target;
            self.clear();
            self.reset = false;
            self.mode = glide;
            self.requested_mode = glide;
        } else if target != self.requested {
            self.requested = target;
            self.requested_mode = glide;
            if !self.fading {
                self.start();
            }
        }
    }
    fn tick(&mut self, frames: u32, alpha: f32) -> f32 {
        if !self.fading && self.target != self.requested {
            self.start();
        }
        if self.fading {
            self.elapsed += 1;
            if self.elapsed == frames {
                self.fading = false;
            }
            self.elapsed as f32 / frames as f32
        } else {
            if self.mode {
                self.time += (self.target - self.time) * alpha;
            }
            1.
        }
    }
}
pub struct Tape {
    taps: [TapeTap; 2],
    tap_fade_frames: u32,
    tap_glide_alpha: f32,
    lines: [Line; 2],
    sr: f32,
    time: f32,
    old: f32,
    target: f32,
    fade: f32,
    phase: [f32; 2],
    hp: [f32; 2],
    lp: [f32; 2],
    noise: f32,
    hpc: f32,
    lpc: f32,
}
impl Tape {
    #[cfg(test)]
    fn new(sr: f32) -> Self {
        Self::try_new(sr).unwrap()
    }
    pub fn try_new(sr: f32) -> Result<Self, i32> {
        Ok(Self {
            taps: [TapeTap::new(); 2],
            tap_fade_frames: (sr * 0.06).ceil() as u32,
            tap_glide_alpha: 1. - (-1. / (sr * 0.4)).exp(),
            lines: crate::memory::array(|_| Line::try_new((sr * 4.5) as usize + 8))?,
            sr,
            time: sr * 0.375,
            old: sr * 0.375,
            target: sr * 0.375,
            fade: 1.,
            phase: [0., 0.],
            hp: [0.; 2],
            lp: [0.; 2],
            noise: 0.,
            hpc: 0.,
            lpc: 0.,
        })
    }
    pub fn clear(&mut self) {
        for l in &mut self.lines {
            l.clear();
        }
        for tap in &mut self.taps {
            tap.clear();
        }
        self.hp = [0.; 2];
        self.lp = [0.; 2];
        self.noise = 0.;
        self.phase = [0.; 2];
        self.fade = 1.;
        self.time = self.target;
    }
    pub fn configure(&mut self, p: &[f32; 64], bpm: f32) {
        let t = self.sr * 60. / bpm
            * crate::contract::DELAY_DIVISION_BEATS[p[global::DELAY_DIVISION] as usize];
        if t != self.target {
            self.old = self.old + (self.time - self.old) * self.fade;
            self.target = t;
            self.fade = 0.;
        }
        for (tap, division) in self.taps.iter_mut().zip([
            p[global::DELAY_TAP2_DIVISION],
            p[global::DELAY_TAP3_DIVISION],
        ]) {
            tap.configure(
                self.sr * 60. / bpm * crate::contract::DELAY_DIVISION_BEATS[division as usize],
                p[global::DELAY_TIME_MODE] >= 0.5,
            );
        }
        self.hpc = coeff(p[global::DELAY_HP], self.sr);
        self.lpc = coeff(p[global::DELAY_LP], self.sr);
    }
    /// A chased launch has no prior delay-head glide or crossfade history.
    /// Tap heads already settle on their first configure after clear().
    pub fn settle_time(&mut self, division: f32, bpm: f32) {
        self.target =
            self.sr * 60. / bpm * crate::contract::DELAY_DIVISION_BEATS[division as usize];
        self.time = self.target;
        self.old = self.target;
        self.fade = 1.;
    }
    // Keep the shared master path inline in each strip-control specialization.
    #[inline(always)]
    pub fn process(&mut self, input: [f32; 2], p: &[f32; 64], rng: &mut Rng) -> [f32; 2] {
        if p[global::DELAY_TIME_MODE] < 0.5 {
            self.time = self.target;
            self.fade = (self.fade + 1. / (self.sr * 0.06)).min(1.);
        } else {
            self.time += (self.target - self.time) * (1. - (-1. / (self.sr * 0.4)).exp());
            self.fade = 1.;
        }
        self.phase[0] = (self.phase[0] + 0.5 / self.sr).fract();
        self.phase[1] = (self.phase[1] + 6.07 / self.sr).fract();
        self.noise += 0.002 * (rng.bipolar() - self.noise);
        let wobble = self.sr
            * (0.0015 * p[global::DELAY_WOW] * sine(self.phase[0])
                + 0.00016 * p[global::DELAY_FLUTTER] * (sine(self.phase[1]) + self.noise));
        let mut out = [0.; 2];
        for (ch, output) in out.iter_mut().enumerate() {
            let d = self.lines[ch].read(self.time + wobble);
            let raw = if self.fade < 1. {
                let a = self.lines[ch].read(self.old + wobble);
                a + (d - a) * self.fade
            } else {
                d
            };
            self.hp[ch] = zap(self.hp[ch] + self.hpc * (raw - self.hp[ch]));
            self.lp[ch] = zap(self.lp[ch] + self.lpc * (raw - self.hp[ch] - self.lp[ch]));
            // Retain tanh even at zero drive: the feedback loop remains bounded
            // at feedback > 1, while its small-signal gain stays calibrated.
            *output = saturate(self.lp[ch], 1. + p[global::DELAY_DRIVE] * 3.);
        }
        let mut taps = [[0.; 2]; 2];
        for (tap, output) in self.taps.iter_mut().zip(&mut taps) {
            let fade = tap.tick(self.tap_fade_frames, self.tap_glide_alpha);
            for (ch, value) in output.iter_mut().enumerate() {
                let d = self.lines[ch].read(tap.time + wobble);
                let raw = if fade < 1. {
                    let a = self.lines[ch].read(tap.old + wobble);
                    a + (d - a) * fade
                } else {
                    d
                };
                tap.hp[ch] = zap(tap.hp[ch] + self.hpc * (raw - tap.hp[ch]));
                tap.lp[ch] = zap(tap.lp[ch] + self.lpc * (raw - tap.hp[ch] - tap.lp[ch]));
                *value = saturate(tap.lp[ch], 1. + p[global::DELAY_DRIVE] * 3.);
            }
        }
        // All six heads have read. Only the processed main pair enters the loop.
        // Keep the legacy multiply/add order (including at c = 0.15).
        for ch in 0..2 {
            self.lines[ch].write(
                input[ch]
                    + (out[ch] * (1. - p[global::DELAY_CROSSFEED])
                        + out[1 - ch] * p[global::DELAY_CROSSFEED])
                        * p[global::DELAY_FEEDBACK],
            );
        }
        for (tap, gain) in taps
            .iter()
            .zip([p[global::DELAY_TAP2_GAIN], p[global::DELAY_TAP3_GAIN]])
        {
            if gain != 0. {
                for ch in 0..2 {
                    out[ch] += gain * tap[ch];
                }
            }
        }
        out
    }
}
// Dattorro (JAES 1997), fig. 1. Reference delays at 29,761 Hz, scaled to host rate.
// Four input diffusers, two cross-coupled decay branches, modulated first APs,
// damped long delays and seven signed output taps on each side.
// The two continuously fed tanks keep tails warm across model changes. Mixing
// is sample-counted and reversible; the exact endpoints bypass mix arithmetic.
pub struct Plate {
    legacy: PlateTank,
    modern: PlateTank,
    coefficients: PlateCoefficients,
    mix: u32,
    initialized: bool,
    fade_frames: u32,
}
struct PlateCoefficients {
    damping: f32,
    seconds: f32,
    diff: [f32; 4],
    ap1: [f32; 2],
    delay1: [f32; 2],
    ap2: [f32; 2],
    delay2: [f32; 2],
    taps: [[f32; 7]; 2],
}
// Exact digital -3 dB corner for y += a * (x-y). Unlike the matched-pole
// approximation this remains calibrated as the corner approaches Nyquist.
fn damping_coefficient(hz: f32, sr: f32) -> f32 {
    let y = 1. - (TAU * hz.min(sr * 0.45) / sr).cos();
    (y * (y + 2.)).sqrt() - y
}
impl Plate {
    pub fn try_new(sr: f32) -> Result<Self, i32> {
        Ok(Self {
            legacy: PlateTank::try_new(sr)?,
            modern: PlateTank::try_new(sr)?,
            coefficients: PlateCoefficients {
                damping: 1.,
                seconds: -1.,
                diff: [0.; 4],
                ap1: [0.; 2],
                delay1: [0.; 2],
                ap2: [0.; 2],
                delay2: [0.; 2],
                taps: [[0.; 7]; 2],
            },
            mix: 0,
            initialized: false,
            fade_frames: (0.02 * sr).ceil() as u32,
        })
    }
    pub fn clear(&mut self) {
        self.legacy.clear();
        self.modern.clear();
        self.initialized = false;
    }
    pub fn configure(&mut self, p: &[f32; 64]) {
        self.legacy.configure(p[global::REVERB_HP]);
        self.modern.configure(p[global::REVERB_HP]);
        self.coefficients.damping =
            damping_coefficient(p[global::REVERB_DAMPING_HZ], self.modern.sr);
        if self.coefficients.seconds == p[global::REVERB_DECAY_SECONDS] {
            return;
        }
        self.coefficients.seconds = p[global::REVERB_DECAY_SECONDS];
        // Distribute exp(-ln(1000) * traversalSeconds / RT60) across
        // every delay, including diffuser recirculation and output taps.
        // A lumped tank gain leaves the allpasses ringing past short RT60s.
        // Broadband Schroeder T30 calibration at 48 kHz / 6 kHz damping:
        // compensate interpolation/damping loss (1.08) and onset (20 ms).
        let loss = |length: f32| {
            (-std::f32::consts::LN_10 * 3. * length
                / (29761. * (p[global::REVERB_DECAY_SECONDS] * 1.08 - 0.02)))
                .exp()
        };
        self.coefficients.diff = [142., 107., 379., 277.].map(loss);
        self.coefficients.ap1 = [672., 908.].map(loss);
        self.coefficients.delay1 = [4453., 4217.].map(loss);
        self.coefficients.ap2 = [1800., 2656.].map(loss);
        self.coefficients.delay2 = [3720., 3163.].map(loss);
        self.coefficients.taps = [
            [266., 2974., 1913., 1996., 1990., 187., 1066.].map(loss),
            [353., 3627., 1228., 2673., 2111., 335., 121.].map(loss),
        ];
    }
    pub fn process(&mut self, input: [f32; 2], p: &[f32; 64]) -> [f32; 2] {
        let target = if p[global::REVERB_MODEL] == 0. {
            0
        } else {
            self.fade_frames
        };
        if !self.initialized {
            self.mix = target;
            self.initialized = true;
        }
        // The settled model alone advances. Warm the destination in its
        // preallocated storage before the first fade sample. Mid-fade
        // reversals keep both histories and only reverse the mix slope.
        if self.mix == 0 {
            if target == 0 {
                return self.legacy.legacy(input, p, true);
            }
            self.modern.copy_state_from(&self.legacy);
        } else if self.mix == self.fade_frames {
            if target == self.fade_frames {
                return self.modern.calibrated(input, p, &self.coefficients, true);
            }
            self.legacy.copy_state_from(&self.modern);
        }
        let a = self.legacy.legacy(input, p, self.mix < self.fade_frames);
        let b = self
            .modern
            .calibrated(input, p, &self.coefficients, self.mix > 0);
        let out = if self.mix == 0 {
            a
        } else if self.mix == self.fade_frames {
            b
        } else {
            let mix = self.mix as f32 / self.fade_frames as f32;
            std::array::from_fn(|i| a[i] + (b[i] - a[i]) * mix)
        };
        if self.mix < target {
            self.mix += 1;
        } else if self.mix > target {
            self.mix -= 1;
        }
        out
    }
}
#[cfg_attr(test, derive(Clone, PartialEq))]
struct PlateTank {
    pre: Line,
    diff: [Line; 4],
    ap1: [Line; 2],
    delay1: [Line; 2],
    ap2: [Line; 2],
    delay2: [Line; 2],
    sr: f32,
    scale: f32,
    tail: [f32; 2],
    damp: [f32; 2],
    hp: f32,
    band: f32,
    phase: f32,
    hpc: f32,
}
impl PlateTank {
    fn copy_state_from(&mut self, source: &Self) {
        self.pre.copy_state_from(&source.pre);
        for (destination, source) in self
            .diff
            .iter_mut()
            .chain(self.ap1.iter_mut())
            .chain(self.delay1.iter_mut())
            .chain(self.ap2.iter_mut())
            .chain(self.delay2.iter_mut())
            .zip(
                source
                    .diff
                    .iter()
                    .chain(source.ap1.iter())
                    .chain(source.delay1.iter())
                    .chain(source.ap2.iter())
                    .chain(source.delay2.iter()),
            )
        {
            destination.copy_state_from(source);
        }
        self.tail = source.tail;
        self.damp = source.damp;
        self.hp = source.hp;
        self.band = source.band;
        self.phase = source.phase;
    }
    pub fn try_new(sr: f32) -> Result<Self, i32> {
        let k = sr / 29761.;
        Ok(Self {
            pre: Line::try_new((sr * 0.2) as usize + 8)?,
            diff: crate::memory::array(|i| {
                Line::try_new(([142., 107., 379., 277.][i] * k) as usize + 8)
            })?,
            ap1: crate::memory::array(|i| {
                Line::try_new(([672., 908.][i] * k + sr * 0.002) as usize + 8)
            })?,
            delay1: crate::memory::array(|i| Line::try_new(([4453., 4217.][i] * k) as usize + 8))?,
            ap2: crate::memory::array(|i| Line::try_new(([1800., 2656.][i] * k) as usize + 8))?,
            delay2: crate::memory::array(|i| Line::try_new(([3720., 3163.][i] * k) as usize + 8))?,
            sr,
            scale: k,
            tail: [0.; 2],
            damp: [0.; 2],
            hp: 0.,
            band: 0.,
            phase: 0.,
            hpc: 0.,
        })
    }
    pub fn clear(&mut self) {
        self.pre.clear();
        for l in self
            .diff
            .iter_mut()
            .chain(self.ap1.iter_mut())
            .chain(self.delay1.iter_mut())
            .chain(self.ap2.iter_mut())
            .chain(self.delay2.iter_mut())
        {
            l.clear();
        }
        self.tail = [0.; 2];
        self.damp = [0.; 2];
        self.hp = 0.;
        self.band = 0.;
        self.phase = 0.;
    }
    pub fn configure(&mut self, hz: f32) {
        self.hpc = coeff(hz, self.sr);
    }
    fn legacy(&mut self, input: [f32; 2], p: &[f32; 64], output: bool) -> [f32; 2] {
        let mono = (input[0] + input[1]) * 0.5;
        let mut x = if p[global::REVERB_PREDELAY] * self.sr >= 2. {
            self.pre.read(p[global::REVERB_PREDELAY] * self.sr)
        } else {
            mono
        };
        self.pre.write(mono);
        self.hp = zap(self.hp + self.hpc * (x - self.hp));
        x -= self.hp;
        self.band = zap(self.band + 0.65 * (x - self.band));
        x = self.band;
        for i in 0..4 {
            x = self.diff[i].allpass(
                x,
                [142., 107., 379., 277.][i] * self.scale,
                if i < 2 { 0.75 } else { 0.625 },
            );
        }
        let old = self.tail;
        self.phase = (self.phase + 0.19 / self.sr).fract();
        for ch in 0..2 {
            let modulation = sine((self.phase + ch as f32 * 0.25).fract()) * self.sr * 0.0005;
            let a = self.ap1[ch].allpass(
                x + old[1 - ch] * p[global::REVERB_DECAY],
                [672., 908.][ch] * self.scale + modulation,
                -0.7,
            );
            let d = self.delay1[ch].read([4453., 4217.][ch] * self.scale);
            self.delay1[ch].write(a);
            self.damp[ch] =
                zap(self.damp[ch] + (1. - 0.96 * p[global::REVERB_DAMPING]) * (d - self.damp[ch]));
            let a = self.ap2[ch].allpass(
                self.damp[ch] * p[global::REVERB_DECAY],
                [1800., 2656.][ch] * self.scale,
                (p[global::REVERB_DECAY] + 0.15).clamp(0.25, 0.5),
            );
            self.tail[ch] = self.delay2[ch].read([3720., 3163.][ch] * self.scale);
            self.delay2[ch].write(a);
        }
        if !output {
            return [0.; 2];
        }
        let k = self.scale;
        [
            0.3 * (self.delay1[1].read(266. * k) + self.delay1[1].read(2974. * k)
                - self.ap2[1].read(1913. * k)
                + self.delay2[1].read(1996. * k)
                - self.delay1[0].read(1990. * k)
                - self.ap2[0].read(187. * k)
                - self.delay2[0].read(1066. * k)),
            0.3 * (self.delay1[0].read(353. * k) + self.delay1[0].read(3627. * k)
                - self.ap2[0].read(1228. * k)
                + self.delay2[0].read(2673. * k)
                - self.delay1[1].read(2111. * k)
                - self.ap2[1].read(335. * k)
                - self.delay2[1].read(121. * k)),
        ]
    }
    fn calibrated(
        &mut self,
        input: [f32; 2],
        p: &[f32; 64],
        c: &PlateCoefficients,
        output: bool,
    ) -> [f32; 2] {
        let mono = (input[0] + input[1]) * 0.5;
        let mut x = if p[global::REVERB_PREDELAY] * self.sr >= 2. {
            self.pre.read(p[global::REVERB_PREDELAY] * self.sr)
        } else {
            mono
        };
        self.pre.write(mono);
        self.hp = zap(self.hp + self.hpc * (x - self.hp));
        x -= self.hp;
        self.band = zap(self.band + c.damping * (x - self.band));
        x = self.band;
        for i in 0..4 {
            x = self.diff[i].decay_allpass(
                x,
                [142., 107., 379., 277.][i] * self.scale,
                (if i < 2 { 0.75 } else { 0.625 }) * p[global::REVERB_DIFFUSION],
                c.diff[i],
            );
        }
        let old = self.tail;
        self.phase = (self.phase + p[global::REVERB_MOD_RATE_HZ] / self.sr).fract();
        for ch in 0..2 {
            let modulation = sine((self.phase + ch as f32 * 0.25).fract())
                * self.sr
                * (p[global::REVERB_MOD_DEPTH_MS] * 0.001);
            let a = self.ap1[ch].decay_allpass(
                x + old[1 - ch],
                [672., 908.][ch] * self.scale + modulation,
                -0.7 * p[global::REVERB_DIFFUSION],
                c.ap1[ch],
            );
            let d = self.delay1[ch].read([4453., 4217.][ch] * self.scale) * c.delay1[ch];
            self.delay1[ch].write(a);
            self.damp[ch] = zap(self.damp[ch] + c.damping * (d - self.damp[ch]));
            let a = self.ap2[ch].decay_allpass(
                self.damp[ch],
                [1800., 2656.][ch] * self.scale,
                0.5 * p[global::REVERB_DIFFUSION],
                c.ap2[ch],
            );
            self.tail[ch] = self.delay2[ch].read([3720., 3163.][ch] * self.scale) * c.delay2[ch];
            self.delay2[ch].write(a);
        }
        if !output {
            return [0.; 2];
        }
        let k = self.scale;
        [
            0.3 * (self.delay1[1].read(266. * k) * c.taps[0][0]
                + self.delay1[1].read(2974. * k) * c.taps[0][1]
                - self.ap2[1].read(1913. * k) * c.taps[0][2]
                + self.delay2[1].read(1996. * k) * c.taps[0][3]
                - self.delay1[0].read(1990. * k) * c.taps[0][4]
                - self.ap2[0].read(187. * k) * c.taps[0][5]
                - self.delay2[0].read(1066. * k) * c.taps[0][6]),
            0.3 * (self.delay1[0].read(353. * k) * c.taps[1][0]
                + self.delay1[0].read(3627. * k) * c.taps[1][1]
                - self.ap2[0].read(1228. * k) * c.taps[1][2]
                + self.delay2[0].read(2673. * k) * c.taps[1][3]
                - self.delay1[1].read(2111. * k) * c.taps[1][4]
                - self.ap2[1].read(335. * k) * c.taps[1][5]
                - self.delay2[1].read(121. * k) * c.taps[1][6]),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plate_params() -> [f32; 64] {
        let mut p = [0.; 64];
        for spec in crate::contract::global::SPECS {
            p[spec.index] = spec.default;
        }
        p[12] = 0.;
        p[14] = 0.;
        p
    }
    fn rt60(sr: f32, p: &[f32; 64]) -> f64 {
        let mut plate = Plate::try_new(sr).unwrap();
        plate.configure(p);
        let frames = (sr * (p[37] * 2. + 2.)) as usize;
        let mut energy = Vec::with_capacity(frames);
        for i in 0..frames {
            let out = plate.process([if i == 0 { 1. } else { 0. }; 2], p);
            assert!(out.iter().all(|v| v.is_finite() && v.abs() < 4.));
            energy.push(out.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>());
        }
        let mut sum = 0.;
        for v in energy.iter_mut().rev() {
            sum += *v;
            *v = sum;
        }
        let max = energy[0];
        let (mut n, mut sx, mut sy, mut sxx, mut sxy) = (0., 0., 0., 0., 0.);
        for (i, v) in energy.iter().enumerate() {
            let db = 10. * (v / max).log10();
            if (-35. ..=-5.).contains(&db) {
                let t = i as f64 / sr as f64;
                n += 1.;
                sx += t;
                sy += db;
                sxx += t * t;
                sxy += t * db;
            }
        }
        assert!(n > 100.);
        -60. / ((n * sxy - sx * sy) / (n * sxx - sx * sx))
    }
    #[test]
    fn calibrated_plate_rt60() {
        let mut p = plate_params();
        p[39] = 0.;
        for seconds in [0.2, 0.5, 1., 3., 6., 12.] {
            p[37] = seconds;
            let measured = rt60(48000., &p);
            println!("RT60 {seconds}s: {measured:.4}s");
            assert!((measured / seconds as f64 - 1.).abs() < 0.10);
        }
        for (sr, hz, seconds, diffusion, depth) in [
            (22050., 6000., 3., 1., 0.5),
            (96000., 6000., 3., 1., 0.5),
            (192000., 6000., 1., 1., 1.5),
            (48000., 500., 3., 1., 0.5),
            (48000., 18000., 3., 1., 0.5),
            (48000., 6000., 3., 0., 1.5),
        ] {
            p[36] = hz;
            p[37] = seconds;
            p[38] = diffusion;
            p[39] = depth;
            let measured = rt60(sr, &p);
            println!("RT60 sr={sr} damping={hz} diffusion={diffusion}: {measured:.4}s");
            assert!((measured / seconds as f64 - 1.).abs() < 0.10);
        }
    }
    #[test]
    fn calibrated_plate_legacy_equivalent() {
        let mut p = plate_params();
        p[12] = crate::contract::global::SPECS[12].default;
        p[14] = crate::contract::global::SPECS[14].default;
        p[35] = 0.;
        p[37] = 6.;
        let legacy = rt60(48000., &p);
        let a = 1. - 0.96 * p[11];
        let hz = (1. - a * a / (2. * (1. - a))).acos() * 48000. / TAU;
        p[35] = 1.;
        p[36] = hz;
        p[37] = 5.5;
        let modern = rt60(48000., &p);
        println!("Legacy defaults: RT60={legacy:.4}s, damping corner={hz:.2}Hz; model 1 at 5.5s/{hz:.2}Hz: RT60={modern:.4}s");
        assert!((modern / legacy - 1.).abs() < 0.1);
    }

    #[test]
    fn calibrated_plate_diffusion_extremes_are_stable() {
        for sr in [22050., 192000.] {
            for diffusion in [0., 1.] {
                let mut p = plate_params();
                p[37] = 12.;
                p[38] = diffusion;
                p[39] = 1.5;
                p[40] = 2.;
                let mut plate = Plate::try_new(sr).unwrap();
                plate.configure(&p);
                let mut energy = 0.;
                for frame in 0..(sr * 3.) as usize {
                    let input = if frame < (sr * 0.1) as usize {
                        sine(frame as f32 * 0.073)
                    } else {
                        0.
                    };
                    let out = plate.process([input; 2], &p);
                    assert!(out.iter().all(|v| v.is_finite() && v.abs() < 4.));
                    energy += out.iter().map(|v| v * v).sum::<f32>();
                }
                assert!(energy > 0.01);
                plate.clear();
                assert_eq!(plate.process([0.; 2], &p), [0.; 2]);
            }
        }
    }
    #[test]
    fn calibrated_damping_corner_from_impulse() {
        for sr in [22050., 48000., 96000., 192000.] {
            for hz in [500f32, 2000., 6000., 18000.] {
                let corner = hz.min(sr * 0.45);
                let a = damping_coefficient(hz, sr);
                let (mut y, mut re, mut im, mut dc) = (0f32, 0f64, 0f64, 0f64);
                for i in 0..32768 {
                    y = zap(y + a * (if i == 0 { 1. } else { 0. } - y));
                    let angle = std::f64::consts::TAU * corner as f64 * i as f64 / sr as f64;
                    re += y as f64 * angle.cos();
                    im -= y as f64 * angle.sin();
                    dc += y as f64;
                }
                let db = 20. * (re.hypot(im) / dc).log10();
                assert!((db + 3.0103).abs() < 0.02, "{sr} {hz}: {db}");
            }
        }
    }
    #[test]
    fn settled_plate_is_bit_identical_and_inactive_tank_is_frozen() {
        for sr in [22050., 48000., 192000.] {
            for model in [0., 1.] {
                let mut p = plate_params();
                p[35] = model;
                p[12] = 0.013;
                p[14] = 180.;
                let mut plate = Plate::try_new(sr).unwrap();
                let mut reference = PlateTank::try_new(sr).unwrap();
                plate.configure(&p);
                reference.configure(p[14]);
                let idle = reference.clone();
                for frame in 0..(sr * 0.3) as usize {
                    if frame % 16 == 0 {
                        p[10] = 0.5 + 0.4 * sine(frame as f32 / sr).abs();
                        p[11] = 0.2 + 0.6 * sine(frame as f32 / sr).abs();
                        plate.configure(&p);
                    }
                    let input = [sine(frame as f32 * 0.017) * 0.1; 2];
                    let expected = if model == 0. {
                        reference.legacy(input, &p, true)
                    } else {
                        reference.calibrated(input, &p, &plate.coefficients, true)
                    };
                    assert_eq!(
                        plate.process(input, &p).map(f32::to_bits),
                        expected.map(f32::to_bits)
                    );
                }
                assert!(
                    if model == 0. {
                        &plate.modern
                    } else {
                        &plate.legacy
                    } == &idle
                );
            }
        }
    }

    #[test]
    fn plate_model_changes_crossfade_warm_tails() {
        for sr in [22050., 48000., 192000.] {
            for initial in [0usize, 1] {
                let mut p = plate_params();
                p[35] = initial as f32;
                p[12] = 0.007;
                p[14] = 180.;
                let mut switching = Plate::try_new(sr).unwrap();
                let mut legacy = PlateTank::try_new(sr).unwrap();
                let mut modern = PlateTank::try_new(sr).unwrap();
                switching.configure(&p);
                legacy.configure(p[14]);
                modern.configure(p[14]);
                let steps = (sr * 0.02).ceil() as usize;
                let mut position = initial * steps;
                let mut previous_position = position;
                let mut switch_energy = 0.;
                for i in 0..steps * 12 {
                    if [steps * 3, steps * 5, steps * 9].contains(&i) {
                        p[35] = (1 - initial) as f32;
                    }
                    if [steps * 3 + steps / 2, steps * 8, steps * 10 - 1].contains(&i) {
                        p[35] = initial as f32;
                    }
                    let target = p[35] as usize * steps;
                    // Independent full clones verify every copied delay/filter
                    // field; production must copy into existing allocations.
                    if position == 0 && target != 0 {
                        modern = legacy.clone();
                    } else if position == steps && target != steps {
                        legacy = modern.clone();
                    }
                    let input = [sine(i as f32 * 0.017) * 0.1; 2];
                    let a = if position < steps || target < steps {
                        legacy.legacy(input, &p, true)
                    } else {
                        [0.; 2]
                    };
                    let b = if position > 0 || target > 0 {
                        modern.calibrated(input, &p, &switching.coefficients, true)
                    } else {
                        [0.; 2]
                    };
                    let out = switching.process(input, &p);
                    let mix = position as f32 / steps as f32;
                    for ch in 0..2 {
                        let blend = |mix: f32| {
                            if mix == 0. {
                                a[ch]
                            } else if mix == 1. {
                                b[ch]
                            } else {
                                a[ch] + (b[ch] - a[ch]) * mix
                            }
                        };
                        assert_eq!(out[ch].to_bits(), blend(mix).to_bits());
                        // Remove normal signal motion: the mix alone can add
                        // at most one fade step, even on a reversal/end sample.
                        let before = blend(previous_position as f32 / steps as f32);
                        assert!(
                            (out[ch] - before).abs() <= (b[ch] - a[ch]).abs() / steps as f32 + 1e-7
                        );
                        if position != target {
                            switch_energy += out[ch] * out[ch];
                        }
                    }
                    previous_position = position;
                    if position < target {
                        position += 1;
                    } else if position > target {
                        position -= 1;
                    }
                }
                assert!(switch_energy > 0.001);
                assert!(switching.legacy == legacy);
                assert!(switching.modern == modern);
            }
        }
    }

    fn fundamental(pw: f32, mix: f32) -> [f64; 2] {
        let mut result = [0.; 2];
        for i in 0..512 {
            let phase = i as f32 / 512.;
            let x = f64::from(oscillator(phase, 1. / 512., pw, mix));
            let angle = std::f64::consts::TAU * f64::from(phase);
            result[0] += x * angle.cos() / 256.;
            result[1] += x * angle.sin() / 256.;
        }
        result
    }

    #[test]
    fn oscillator_fundamentals_add_across_mix_and_pulse_width() {
        let magnitude = |v: [f64; 2]| v[0].hypot(v[1]);
        let saw = fundamental(0.5, 0.);
        for width in 1..20 {
            let pw = width as f32 / 20.;
            let pulse = fundamental(pw, 1.);
            assert!(saw[0] * pulse[0] + saw[1] * pulse[1] >= 0.);
            let mut previous = magnitude(saw);
            for step in 0..=100 {
                let mix = step as f32 / 100.;
                let level = magnitude(fundamental(pw, mix));
                // Neither weighted fundamental is cancelled by the other.
                let floor =
                    (magnitude(saw) * f64::from(1. - mix)).max(magnitude(pulse) * f64::from(mix));
                assert!(level >= floor - 1e-6, "pw={pw}, mix={mix}");
                if width == 10 {
                    assert!(level >= previous - 1e-6, "mix={mix}");
                    assert!(20. * (level / magnitude(saw)).log10() >= -1.);
                    previous = level;
                }
            }
        }
    }

    #[test]
    fn delay_small_signal_loop_gain_is_independent_of_drive() {
        for drive in [0., 0.25, 0.5, 0.75, 1.] {
            let mut tape = Tape::new(48000.);
            // Integer taps and transparent filters isolate the loop gain.
            tape.time = 32.;
            tape.target = 32.;
            tape.lpc = 1.;
            let mut p = [0.; 64];
            p[2] = 0.8;
            p[7] = drive;
            let mut rng = Rng::new(1);
            let mut previous = 1e-5;
            for frame in 0..=32 * 8 {
                let input = if frame == 0 { [1e-5; 2] } else { [0.; 2] };
                let out = tape.process(input, &p, &mut rng);
                if frame > 0 && frame % 32 == 0 {
                    let expected = if frame == 32 { 1. } else { p[2] };
                    for x in out {
                        assert!((x / previous - expected).abs() < 1e-5, "drive={drive}");
                    }
                    previous = out[0];
                }
            }
        }
    }

    #[test]
    fn delay_max_feedback_is_bounded_without_master_saturation() {
        for drive in [0., 0.5, 1.] {
            let mut tape = Tape::new(22050.);
            tape.time = 64.;
            tape.target = 64.;
            tape.hpc = coeff(20., tape.sr);
            tape.lpc = coeff(18000., tape.sr);
            let mut p = [0.; 64];
            p[2] = 1.1;
            p[5] = 1.;
            p[6] = 1.;
            p[7] = drive;
            let bound = 1. / (1. + 3. * drive);
            let mut rng = Rng::new(1);
            let mut peak = 0f32;
            for frame in 0..22050 * 5 {
                let input = if frame < 22050 {
                    [0.5 * sine(frame as f32 * 1000. / tape.sr); 2]
                } else {
                    [0.; 2]
                };
                for x in tape.process(input, &p, &mut rng) {
                    assert!(x.is_finite() && x.abs() <= bound);
                    peak = peak.max(x.abs());
                }
            }
            assert!(peak > 0.01);
            // The internal delay storage is bounded too, independently of the
            // master stage or its nonfinite recovery.
            for line in &tape.lines {
                assert!(line
                    .data
                    .iter()
                    .all(|x| x.is_finite() && x.abs() <= 0.5 + 1.1 * bound));
            }
        }
    }

    #[test]
    fn normalized_bandpass_has_unity_resonant_gain_across_q() {
        for sr in [22050., 48000., 192000.] {
            for q in [1., 12., 40.] {
                let mut filter = Svf::default();
                filter.q(1700., q, sr);
                let settle = (sr * 0.1) as usize;
                let mut input_energy = 0.;
                let mut output_energy = 0.;
                for frame in 0..2 * settle {
                    let x = sine((frame as f32 * 1700. / sr).fract());
                    let y = filter.bandpass_normalized(x);
                    if frame >= settle {
                        input_energy += x * x;
                        output_energy += y * y;
                    }
                }
                let gain = (output_energy / input_energy).sqrt();
                assert!((gain - 1.).abs() < 0.001, "Q={q}, sr={sr}, gain={gain}");
            }
        }
    }
}

#[cfg(test)]
mod mix_tests {
    use super::*;

    #[test]
    fn cached_bell_matches_unconditional_coefficients_bit_for_bit() {
        let mut cached = Bell::default();
        let mut reference = Bell::default();
        let mut rng = Rng::new(91);
        for sr in [22050., 48000., 192000.] {
            for hz in [40., 1200., 8000.] {
                for db in [0., -0., -12., 6., 0.] {
                    for _ in 0..128 {
                        cached.configure(hz, db, sr);
                        reference.configuration = None;
                        reference.configure(hz, db, sr);
                        for side in 0..2 {
                            let input = rng.bipolar();
                            assert_eq!(
                                cached.process(side, input).to_bits(),
                                reference.process(side, input).to_bits()
                            );
                        }
                    }
                }
            }
        }
    }

    fn response(mut process: impl FnMut(f32) -> f32, hz: f64, sr: f64) -> [f64; 2] {
        let mut h = [0.; 2];
        for i in 0..32768 {
            let y = f64::from(process(if i == 0 { 1. } else { 0. }));
            let w = std::f64::consts::TAU * hz * i as f64 / sr;
            h[0] += y * w.cos();
            h[1] -= y * w.sin();
        }
        h
    }
    fn divide(n: [f64; 2], d: [f64; 2]) -> [f64; 2] {
        let norm = d[0] * d[0] + d[1] * d[1];
        [
            (n[0] * d[0] + n[1] * d[1]) / norm,
            (n[1] * d[0] - n[0] * d[1]) / norm,
        ]
    }
    fn close(actual: [f64; 2], expected: [f64; 2]) {
        let error = (actual[0] - expected[0]).hypot(actual[1] - expected[1]);
        assert!(
            error < 0.0002 * expected[0].hypot(expected[1]).max(0.01),
            "actual={actual:?}, expected={expected:?}, error={error}"
        );
    }

    #[test]
    fn bell_and_butterworth_hp_match_analytic_complex_responses() {
        for sr in [22050., 48000., 192000.] {
            // Includes a cutoff above the effective clamp at the low rate.
            for centre in [80., 2400., 18000.] {
                let centre = f64::min(centre, sr * 0.45);
                for frequency in [35., 100., 1000., 7000., sr * 0.44] {
                    let t = (std::f64::consts::PI * frequency / sr).tan()
                        / (std::f64::consts::PI * centre / sr).tan();
                    for db in [-12., -3., 0., 6., 12.] {
                        let a = 10f64.powf(db / 40.);
                        let k = 1. / (0.707 * a);
                        let expected = divide([1. - t * t, k * a * a * t], [1. - t * t, k * t]);
                        let mut bell = Bell::default();
                        bell.configure(centre as f32, db as f32, sr as f32);
                        close(response(|x| bell.process(0, x), frequency, sr), expected);
                    }
                    let expected = divide([-t * t, 0.], [1. - t * t, std::f64::consts::SQRT_2 * t]);
                    let mut hp = HighPass::default();
                    hp.configure(centre as f32, true, sr as f32);
                    for _ in 0..(sr * 0.006) as usize {
                        hp.tick();
                    }
                    close(response(|x| hp.process(0, x), frequency, sr), expected);
                }
            }
        }
    }

    #[test]
    fn neutral_eq_width_and_hp_are_bit_exact_even_with_filter_history() {
        let mut tone = ReturnTone::default();
        tone.configure(1700., 9., 3000., 48000.);
        for i in 0..1000 {
            tone.process([sine(i as f32 * 0.017), 0.1], 0.3, 1.7);
        }
        tone.configure(1700., 0., 3000., 48000.);
        let mut hp = HighPass::default();
        hp.configure(100., true, 48000.);
        for _ in 0..1000 {
            hp.tick();
            hp.process(0, 1.);
        }
        hp.configure(0., false, 48000.);
        for _ in 0..1000 {
            hp.tick();
            hp.process(0, 1.);
        }
        for x in [-0., 0., -1., 1e-19, -0.31, 0.1234567, 2.] {
            let input = [x, -0.5 * x];
            assert_eq!(
                tone.process(input, 1., 1.).map(f32::to_bits),
                input.map(f32::to_bits)
            );
            assert_eq!(hp.process(0, x).to_bits(), x.to_bits());
        }
    }

    #[test]
    fn split_width_matches_complementary_bands_and_preserves_mid() {
        for sr in [22050., 48000., 192000.] {
            for split in [150., 3000., 6000.] {
                for hz in [30., 1000., 9000.] {
                    let t = (std::f64::consts::PI * hz / sr).tan()
                        / (std::f64::consts::PI * split / sr).tan();
                    let low = divide([1., 0.], [1., t]);
                    for (wl, wh) in [(0., 1.), (1., 0.), (0.3, 1.7), (2., 2.), (0., 0.)] {
                        let expected = [wl * low[0] + wh * (1. - low[0]), (wl - wh) * low[1]];
                        let mut tone = ReturnTone::default();
                        tone.configure(2400., 0., split as f32, sr as f32);
                        let actual = response(
                            |side| {
                                let mid = 0.125;
                                let out =
                                    tone.process([mid + side, mid - side], wl as f32, wh as f32);
                                assert!(((out[0] + out[1]) * 0.5 - mid).abs() < 2e-7);
                                (out[0] - out[1]) * 0.5
                            },
                            hz,
                            sr,
                        );
                        close(actual, expected);
                    }
                }
            }
        }
    }

    #[test]
    fn hp_bypass_crossfade_is_finite_and_retargets_without_jumping() {
        for sr in [22050., 48000., 192000.] {
            let mut hp = HighPass::default();
            hp.configure(2000., true, sr);
            for on in [true, false, true, false] {
                hp.configure(2000., on, sr);
                for _ in 0..(sr * 0.003) as usize {
                    let before = hp.wet;
                    hp.tick();
                    assert!((hp.wet - before).abs() <= 1. / (0.005 * sr) + 1e-7);
                    assert!(hp.process(0, 0.5).is_finite());
                }
            }
            for _ in 0..(sr * 0.006) as usize {
                hp.tick();
            }
            assert_eq!(hp.wet, 0.);
            assert_eq!(hp.process(0, 0.5), 0.5);
        }
    }
}

#[cfg(test)]
mod delay_tap_tests {
    use super::*;
    fn params() -> [f32; 64] {
        let mut p = [0.; 64];
        for s in crate::contract::global::SPECS {
            p[s.index] = s.default;
        }
        p[2] = 0.;
        p[5] = 0.;
        p[6] = 0.;
        p[7] = 0.;
        p
    }
    fn transparent(t: &mut Tape, p: &[f32; 64], bpm: f32) {
        t.configure(p, bpm);
        t.clear();
        t.configure(p, bpm);
        t.hpc = 0.;
        t.lpc = 1.;
    }
    #[test]
    fn tap_integer_impulses_exact_at_multiple_tempos_and_rates() {
        for sr in [22050., 44100., 48000., 192000.] {
            for bpm in [90., 120., 150.] {
                let mut p = params();
                p[1] = 6.;
                p[41] = 0.;
                p[43] = 1.;
                p[42] = 0.3;
                p[44] = 0.7;
                let mut t = Tape::new(sr);
                transparent(&mut t, &p, bpm);
                let times = [t.time, t.taps[0].time, t.taps[1].time];
                if times.iter().any(|x| x.fract() != 0.) {
                    continue;
                }
                let mut rng = Rng::new(1);
                for frame in 0..=times[0] as usize + 2 {
                    let y = t.process(if frame == 0 { [0.2, -0.1] } else { [0.; 2] }, &p, &mut rng);
                    for (ch, actual) in y.iter().enumerate() {
                        let x: f32 = if ch == 0 { 0.2 } else { -0.1 };
                        let mut expected = 0.;
                        for (delay, gain) in times.into_iter().zip([1., 0.3, 0.7]) {
                            if frame == delay as usize {
                                expected += gain * x.tanh();
                            }
                        }
                        assert_eq!(*actual, expected, "sr={sr}, bpm={bpm}, frame={frame}");
                    }
                }
            }
        }
    }
    #[test]
    fn fractional_taps_match_independent_cubic_history_before_writes() {
        let mut p = params();
        p[42] = 0.4;
        p[44] = 0.8;
        let mut t = Tape::new(22050.);
        transparent(&mut t, &p, 137.);
        // Exercise minimum read delay, interpolation at ring wrap, and the maximum.
        for delays in [[2.25, 3.75, 8.5], [117.125, 631.75, 997.5]] {
            t.time = delays[0];
            t.target = delays[0];
            t.fade = 1.;
            for (tap, d) in t.taps.iter_mut().zip(&delays[1..]) {
                tap.configure(*d, false);
                tap.clear();
                tap.reset = false;
            }
            let n = t.lines[0].data.len();
            let mut histories = [vec![0f32; n], vec![0f32; n]];
            t.lines.iter_mut().for_each(Line::clear);
            let mut rng = Rng::new(99);
            for frame in 0..n + 1000 {
                let pos = frame % n;
                let mut expected = [0.; 2];
                for ch in 0..2 {
                    for (delay, gain) in delays.into_iter().zip([1., p[42], p[44]]) {
                        let q = (pos as f32 - delay).rem_euclid(n as f32);
                        let i = q.floor() as usize;
                        let f = q - i as f32;
                        let [a, b, c, d] = [n - 1, 0, 1, 2].map(|k| histories[ch][(i + k) % n]);
                        // Catmull-Rom polynomial, independently expanded in f64.
                        let [a, b, c, d, f] = [a, b, c, d, f].map(f64::from);
                        let raw = b
                            + (c - a) * f / 2.
                            + (a - 2.5 * b + 2. * c - d / 2.) * f * f
                            + (-a / 2. + 1.5 * b - 1.5 * c + d / 2.) * f * f * f;
                        expected[ch] += gain * (raw as f32).tanh();
                    }
                }
                let input = [
                    sine(frame as f32 * 0.017) * 0.1,
                    sine(frame as f32 * 0.031) * 0.2,
                ];
                let y = t.process(input, &p, &mut rng);
                for ch in 0..2 {
                    assert!((y[ch] - expected[ch]).abs() < 2e-7);
                    histories[ch][pos] = input[ch];
                }
            }
        }
    }
    #[test]
    fn taps_never_enter_feedback_and_zero_gain_keeps_all_state_warm() {
        let mut p = params();
        p[2] = 0.93;
        p[5] = 0.8;
        p[6] = 0.6;
        let mut q = p;
        q[42] = 0.8;
        q[44] = 0.5;
        let mut a = Tape::new(22050.);
        let mut b = Tape::new(22050.);
        a.configure(&p, 137.);
        b.configure(&q, 137.);
        let mut ra = Rng::new(5);
        let mut rb = ra;
        for frame in 0..30000 {
            if frame % 997 == 0 {
                p[41] = (frame / 997 % 8) as f32;
                p[43] = ((frame / 997 + 3) % 8) as f32;
                p[21] = (frame / 997 % 2) as f32;
                q[41] = p[41];
                q[43] = p[43];
                q[21] = p[21];
                a.configure(&p, 137.);
                b.configure(&q, 137.);
            }
            let input = [
                sine(frame as f32 * 0.003) * 0.1,
                sine(frame as f32 * 0.007) * 0.2,
            ];
            a.process(input, &p, &mut ra);
            b.process(input, &q, &mut rb);
            assert_eq!(a.hp, b.hp);
            assert_eq!(a.lp, b.lp);
            assert_eq!(ra.0, rb.0);
            assert_eq!(a.phase, b.phase);
            assert_eq!(a.noise, b.noise);
            for i in 0..2 {
                assert_eq!(a.taps[i].hp, b.taps[i].hp);
                assert_eq!(a.taps[i].lp, b.taps[i].lp);
            }
        }
        for ch in 0..2 {
            assert!(a.lines[ch] == b.lines[ch]);
        }
        assert_eq!(
            a.process([0.; 2], &q, &mut ra),
            b.process([0.; 2], &q, &mut rb)
        );
        // Exactly one shared RNG draw per frame, despite the extra heads.
        let mut expected = Rng::new(5);
        for _ in 0..30001 {
            expected.bipolar();
        }
        assert_eq!(ra.0, expected.0);
    }
    #[test]
    fn crossfeed_identity_swap_mid_side_and_legacy_arithmetic() {
        assert_eq!((1f32 - 0.15).to_bits(), 0.85f32.to_bits());
        for c in [0., 0.15, 0.25, 0.5, 0.75, 1.] {
            for input in [[0.1, 0.1], [0.1, -0.1], [0.1, 0.]] {
                let mut p = params();
                p[2] = 1.;
                p[45] = c;
                let mut t = Tape::new(22050.);
                transparent(&mut t, &p, 120.);
                t.time = 8.;
                t.target = 8.;
                let mut r = Rng::new(1);
                for frame in 0..=8 {
                    let y = t.process(if frame == 0 { input } else { [0.; 2] }, &p, &mut r);
                    if frame == 8 {
                        let written = t.lines[0].pos - 1;
                        let v = [t.lines[0].data[written], t.lines[1].data[written]];
                        for ch in 0..2 {
                            assert_eq!(v[ch], y[ch] * (1. - c) + y[1 - ch] * c);
                            if c == 0.15 {
                                assert_eq!(v[ch], y[ch] * 0.85 + y[1 - ch] * 0.15);
                            }
                            if c == 0. {
                                assert_eq!(v[ch], y[ch]);
                            }
                            if c == 1. {
                                assert_eq!(v[ch], y[1 - ch]);
                            }
                        }
                        assert!(((v[0] + v[1]) - (y[0] + y[1])).abs() < 2e-8);
                        assert!(((v[0] - v[1]) - (y[0] - y[1]) * (1. - 2. * c)).abs() < 2e-8);
                        if c == 0.5 && input[0] == -input[1] {
                            assert_eq!(v, [0.; 2]);
                        }
                    }
                }
            }
        }
    }
    #[test]
    fn queued_tap_fades_latest_target_mode_latch_and_clear() {
        let mut t = TapeTap::new();
        t.configure(100., false);
        t.configure(200., false);
        for _ in 0..10 {
            t.tick(60, 0.01);
        }
        t.configure(300., false);
        t.configure(400., true);
        // Mode-only changes do not mutate the queued request or active fade.
        t.configure(400., false);
        assert!(!t.mode);
        assert!(t.requested_mode);
        assert_eq!(t.target, 200.);
        for _ in 10..60 {
            t.tick(60, 0.01);
        }
        assert_eq!(t.time, 200.);
        assert!(!t.fading);
        t.tick(60, 0.01);
        assert_eq!(t.time, 202.);
        assert!(t.mode);
        t.configure(500., false);
        assert!(t.fading);
        assert_eq!(t.old, 202.);
        t.configure(600., false);
        t.clear();
        assert_eq!(t.time, 600.);
        assert_eq!(t.target, 600.);
        assert!(!t.fading);
        t.configure(700., false);
        assert_eq!(t.time, 700.); // reset settles new song target
    }
    #[test]
    fn tap_glide_uses_400ms_time_constant_at_all_rates() {
        for sr in [22050., 44100., 48000., 192000.] {
            let t = Tape::new(sr);
            let mut h = TapeTap::new();
            h.configure(100., true);
            h.configure(200., true);
            for _ in 0..(sr * 0.4) as usize {
                h.tick(t.tap_fade_frames, t.tap_glide_alpha);
            }
            assert!(
                (h.time - (200. - 100. / std::f32::consts::E)).abs() < 0.15,
                "{sr}: {}",
                h.time
            );
        }
    }
    #[test]
    fn repeated_sine_retargets_have_no_clicks_in_both_modes() {
        for sr in [22050., 48000., 192000.] {
            for mode in [0., 1.] {
                let mut p = params();
                p[21] = mode;
                p[42] = 1.;
                p[44] = 1.;
                let mut t = Tape::new(sr);
                transparent(&mut t, &p, 120.);
                // Read each tap's isolated filtered output; main return is irrelevant.
                let mut r = Rng::new(1);
                let mut previous = [0.; 2];
                let mut steady = 0f32;
                let mut changing = 0f32;
                for frame in 0..(sr * 2.) as usize {
                    if frame >= sr as usize && frame % (sr as usize / 20) == 0 {
                        p[41] = ((frame / (sr as usize / 20)) % 4) as f32;
                        p[43] = ((frame / (sr as usize / 20) + 1) % 4) as f32;
                        t.configure(&p, 120.);
                        t.hpc = 0.;
                        t.lpc = 1.;
                    }
                    t.process([0.01 * sine(frame as f32 * 440. / sr); 2], &p, &mut r);
                    for (tap, prev) in t.taps.iter().zip(&mut previous) {
                        let y = tap.lp[0].tanh();
                        let step = (y - *prev).abs();
                        *prev = y;
                        if frame > (sr * 0.8) as usize && frame < sr as usize {
                            steady = steady.max(step);
                        }
                        if frame >= sr as usize {
                            changing = changing.max(step);
                        }
                    }
                }
                assert!(
                    changing < 2. * steady,
                    "sr={sr}, mode={mode}: {changing} vs {steady}"
                );
            }
        }
    }
}

#[cfg(test)]
mod svf_exact_cache_tests {
    use super::*;
    #[test]
    fn cached_divisor_and_zero_path_match_original_filter_bits() {
        for sr in [22050., 48000., 96000., 192000.] {
            let mut cached = Svf::default();
            let mut reference = Svf::default();
            for i in 0..20000 {
                if i % 17 == 0 {
                    let hz = 5. + (i % 18000) as f32;
                    let res = (i % 100) as f32 / 100.;
                    cached.configure(hz, res, sr);
                    reference.configure(hz, res, sr);
                }
                let x = match i % 5000 {
                    0..=3000 => {
                        if i % 2 == 0 {
                            0.
                        } else {
                            -0.
                        }
                    }
                    _ => (i as f32 * 0.31).sin() * 0.1,
                };
                let v1 = (reference.a + reference.g * (x - reference.b))
                    / (1. + reference.g * (reference.g + reference.k));
                let v2 = reference.b + reference.g * v1;
                reference.a = zap(2. * v1 - reference.a);
                reference.b = zap(2. * v2 - reference.b);
                let actual = cached.process(x);
                assert_eq!(
                    [
                        actual.0.to_bits(),
                        actual.1.to_bits(),
                        cached.a.to_bits(),
                        cached.b.to_bits()
                    ],
                    [
                        v2.to_bits(),
                        v1.to_bits(),
                        reference.a.to_bits(),
                        reference.b.to_bits()
                    ]
                );
            }
        }
    }
}
