//! Thirty-two musical voices plus independent 2 ms steal tails.
use crate::contract::{
    inst_atmos, inst_hat, inst_kick, inst_membrane, inst_rim, inst_sampler, inst_stab, inst_sub,
    instrument_common,
};
#[cfg(test)]
use crate::scheduler::chord_members;
use crate::{
    contract as c,
    dsp::{self, Rng, Svf},
    sample::{Playback, Samples},
    scheduler::Hit,
    song::{Instrument, Song},
};
mod synthesis;
mod trigger;

// Fixed, unequal adjacent gaps (including the centre); endpoints remain ±detune.
const UNISON_OFFSETS: [&[f32]; 6] = [
    &[-1., -0.17, 1.],
    &[-1., -0.57, 0.09, 1.],
    &[-1., -0.72, -0.30, 0.27, 1.],
    &[-1., -0.80, -0.50, -0.10, 0.40, 1.],
    &[-1., -0.82, -0.58, -0.28, 0.08, 0.50, 1.],
    &[-1., -0.875, -0.70, -0.475, -0.20, 0.125, 0.525, 1.],
];
// A muted stab sub oscillator still advances its phase, but need not evaluate
// sin. Preserve the signed zero of the original product, including -0 levels.
#[inline(always)]
fn stab_sub(phase: f32, level: f32) -> f32 {
    if level == 0. {
        (if phase < 0.5 { 0. } else { -0. }) * level
    } else {
        dsp::sine(phase) * level * 0.3
    }
}
#[derive(Clone, Copy)]
pub struct Voice {
    pub active: bool,
    pub held: bool,
    pub hit: Hit,
    pub born: u64,
    allocation: u64,
    pub kind: u32,
    noise_model: u8,
    bed_gain_db: f32,
    bed_gain: f32,
    filter_slope: u8,
    slope_cutoff: f32,
    slope_coefficient: f32,
    bed: crate::noise::Bed,
    phase: [f32; 6],
    unison: u8,
    stab_extended: bool,
    unison_phase: [f32; 8],
    unison_ratio: [f32; 8],
    unison_gain: f32,
    sweep_delay: f64,
    sweep_rate: f64,
    noise_gain: f32,
    drift_rng: Rng,
    drift_phase: f64,
    drift_from: f32,
    drift_to: f32,
    velocity_filter: f32,
    freq: f32,
    target: f32,
    base_target: f32,
    base_freq: f32,
    note: f32,
    env: f32,
    tail_env: f32,
    tail_coefficient: f32,
    tail_configuration: Option<[u32; 3]>,
    knock_phase: f32,
    knock_q: f32,
    knock_step: f32,
    knock_coefficient: f32,
    knock_configuration: Option<[u32; 3]>,
    drive: crate::sub_drive::Drive,
    volume_gain: f32,
    volume_ramp_left: u32,
    stage: u8,
    pitch: f32,
    pitch_envelope: crate::shaping::PitchEnvelope,
    bounce: crate::membrane::PitchStage,
    membrane: crate::membrane::Membrane,
    member_gain: f32,
    member_target: f32,
    member_coefficient: f32,
    pitch_ratio: f32,
    pitch_modulated: bool,
    slide: Option<crate::shaping::Slide>,
    slide_volume: bool,
    slide_tune: f32,
    volume_coefficient: f32,
    body_hp: dsp::BodyHighPass,
    body_decay: f32,
    rim_ring_scale: [f32; 2],
    rim_ring_configuration: Option<[u32; 5]>,
    body_configuration: Option<(u32, u32)>,
    filter_env: f32,
    lp: [f32; 2],
    svf: [Svf; 2],
    p: [f32; 63],
    attack: f32,
    decay: f32,
    release: f32,
    envelope_configuration: Option<[u32; 7]>,
    refresh_configuration: Option<(u32, u32, u32, u8)>,
    pitch_decay: f32,
    filter_decay: f32,
    glide: f32,
    tone: f32,
    hp: f32,
    detune: f32,
    pan: f32,
    crackle: f32,
    hiss_lp: f32,
    age: u64,
    playback: Option<Playback>,
    last: [f32; 2],
}
impl Default for Voice {
    fn default() -> Self {
        Self {
            active: false,
            held: false,
            hit: Hit::default(),
            born: 0,
            allocation: 0,
            kind: Instrument::EMPTY_KIND,
            noise_model: 0,
            bed_gain_db: 0.,
            bed_gain: 1.,
            filter_slope: 0,
            slope_cutoff: 0.,
            slope_coefficient: 0.,
            bed: crate::noise::Bed::default(),
            phase: [0.; 6],
            unison: 2,
            stab_extended: false,
            unison_phase: [0.; 8],
            unison_ratio: [1.; 8],
            unison_gain: 1.,
            sweep_delay: 0.,
            sweep_rate: 0.,
            noise_gain: 1.,
            drift_rng: Rng::new(1),
            drift_phase: 0.,
            drift_from: 0.,
            drift_to: 0.,
            velocity_filter: 0.,
            freq: 0.,
            target: 0.,
            base_target: 0.,
            base_freq: 0.,
            note: 60.,
            env: 0.,
            tail_env: 0.,
            tail_coefficient: 0.,
            tail_configuration: None,
            knock_phase: 0.,
            knock_q: 1.,
            knock_step: 0.,
            knock_coefficient: 0.,
            knock_configuration: None,
            drive: crate::sub_drive::Drive::default(),
            volume_gain: 0.,
            volume_ramp_left: 0,
            stage: 0,
            pitch: 1.,
            pitch_envelope: crate::shaping::PitchEnvelope::default(),
            bounce: crate::membrane::PitchStage::default(),
            membrane: crate::membrane::Membrane::default(),
            member_gain: 1.,
            member_target: 1.,
            member_coefficient: 0.,
            pitch_ratio: 1.,
            pitch_modulated: false,
            slide: None,
            slide_volume: false,
            slide_tune: 0.,
            volume_coefficient: 0.,
            body_hp: dsp::BodyHighPass::default(),
            body_decay: 1.,
            rim_ring_scale: [0.; 2],
            rim_ring_configuration: None,
            body_configuration: None,
            filter_env: 1.,
            lp: [0.; 2],
            svf: [Svf::default(); 2],
            p: [0.; 63],
            attack: 0.,
            decay: 0.,
            release: 0.,
            envelope_configuration: None,
            refresh_configuration: None,
            pitch_decay: 0.,
            filter_decay: 0.,
            glide: 1.,
            tone: 0.,
            hp: 0.,
            detune: 1.,
            pan: 0.,
            crackle: 0.,
            hiss_lp: 0.,
            age: 0,
            playback: None,
            last: [0.; 2],
        }
    }
}
impl Voice {
    #[cfg(test)]
    fn new(hit: Hit, note: i32, inst: Instrument, frame: u64, sr: f32, pan: f32) -> Self {
        Self::new_prepared(hit, note, &inst, frame, sr, pan, None)
    }
    fn new_prepared(
        hit: Hit,
        note: i32,
        inst: &Instrument,
        frame: u64,
        sr: f32,
        pan: f32,
        patch: Option<&crate::membrane::Patch>,
    ) -> Self {
        let mut v = Self {
            active: true,
            held: true,
            hit,
            born: frame,
            kind: inst.kind,
            noise_model: if inst.kind == inst_atmos::TYPE_ID {
                inst.p[inst_atmos::NOISE_MODEL] as u8
            } else {
                0
            },
            filter_slope: if inst.kind == inst_stab::TYPE_ID {
                inst.p[inst_stab::FILTER_SLOPE] as u8
            } else {
                0
            },
            unison: if inst.kind == inst_stab::TYPE_ID {
                inst.p[inst_stab::UNISON] as u8
            } else {
                2
            },
            note: note as f32,
            pan,
            volume_gain: Self::tracker_gain(hit.volume),
            p: inst.p,
            ..Self::default()
        };
        if let Some(patch) = patch {
            v.membrane = patch.membrane;
            v.bounce = patch.bounce;
        } else {
            v.latch_pitch(inst, sr);
            if inst.kind == inst_membrane::TYPE_ID {
                v.membrane = crate::membrane::Membrane::new(&inst.p, sr);
            }
        }
        if inst.kind == inst_sub::TYPE_ID {
            v.drive = crate::sub_drive::Drive::new(
                inst.p[inst_sub::DRIVE],
                inst.p[inst_sub::DRIVE_BIAS],
                sr,
            );
        }
        v.prepare(inst, sr);
        v.freq = v.target;
        v.base_freq = v.base_target;
        v
    }
    fn latch_pitch(&mut self, inst: &Instrument, sr: f32) {
        let [settle, delay, time] = match inst.kind {
            inst_kick::TYPE_ID => {
                use inst_kick as p;
                [
                    inst.p[p::PITCH_SETTLE],
                    inst.p[p::SETTLE_DELAY],
                    inst.p[p::SETTLE_TIME],
                ]
            }
            inst_sub::TYPE_ID => {
                use inst_sub as p;
                [
                    inst.p[p::PITCH_SETTLE],
                    inst.p[p::SETTLE_DELAY],
                    inst.p[p::SETTLE_TIME],
                ]
            }
            inst_stab::TYPE_ID => {
                use inst_stab as p;
                [
                    inst.p[p::PITCH_SETTLE],
                    inst.p[p::SETTLE_DELAY],
                    inst.p[p::SETTLE_TIME],
                ]
            }
            inst_membrane::TYPE_ID => {
                use inst_membrane as p;
                [
                    inst.p[p::PITCH_SETTLE],
                    inst.p[p::SETTLE_DELAY],
                    inst.p[p::SETTLE_TIME],
                ]
            }
            _ => return,
        };
        self.bounce = crate::membrane::PitchStage::new(0., settle, delay, time, sr);
        let pitch = match inst.kind {
            inst_sub::TYPE_ID => {
                use inst_sub as p;
                [
                    inst.p[p::PITCH_START],
                    inst.p[p::PITCH_END],
                    inst.p[p::PITCH_HOLD],
                    inst.p[p::PITCH_TIME],
                ]
            }
            inst_stab::TYPE_ID => {
                use inst_stab as p;
                [
                    inst.p[p::PITCH_START],
                    inst.p[p::PITCH_END],
                    inst.p[p::PITCH_HOLD],
                    inst.p[p::PITCH_TIME],
                ]
            }
            _ => return,
        };
        self.pitch_envelope = crate::shaping::PitchEnvelope::new(&pitch, sr);
    }
    fn base_note(&self) -> f32 {
        if let Some(slide) = self.slide {
            slide.current
        } else if self.kind == inst_sub::TYPE_ID {
            69. + 12. * (self.base_freq / 440.).log2() - self.p[instrument_common::TUNE]
        } else {
            self.note
        }
    }
    fn articulation(&mut self, seed: u32) {
        // A hit's identity excludes the shared voice allocator and shared noise
        // stream. Adding another channel cannot perturb phase or drift.
        let seed = crate::scheduler::probability_hash(
            seed ^ self.born as u32
                ^ (self.born >> 32) as u32
                ^ ((self.hit.ch as u32) << 24)
                ^ ((self.hit.instrument as u32) << 16)
                ^ ((self.note as u32) << 8)
                ^ u32::from(self.hit.preview),
            0,
            0,
            0,
            0,
        );
        let mut phase_rng = Rng::new(seed ^ 0xa511e9b3);
        self.drift_rng = Rng::new(seed ^ 0x63d83595);
        for phase in &mut self.phase[..2] {
            *phase = (phase_rng.bipolar() + 1.) * 0.5 * self.p[inst_stab::PHASE_VARIATION];
        }
        if self.unison > 2 {
            // Domain-separated from legacy phases, drift and shared audio noise.
            let mut unison_rng = Rng::new(seed ^ 0xd1b54a35);
            for phase in &mut self.unison_phase[..self.unison as usize] {
                *phase = (unison_rng.bipolar() + 1.) * 0.5;
            }
        }
        self.drift_from = self.drift_rng.bipolar();
        self.drift_to = self.drift_rng.bipolar();
    }
    fn drift_ratio(&mut self, sr: f32) -> f32 {
        if self.p[inst_stab::DRIFT_CENTS] == 0. {
            return 1.;
        }
        self.drift_phase += self.p[inst_stab::DRIFT_RATE_HZ] as f64 / sr as f64;
        if self.drift_phase >= 1. {
            self.drift_phase -= 1.;
            self.drift_from = self.drift_to;
            self.drift_to = self.drift_rng.bipolar();
        }
        let t = (self.drift_phase * self.drift_phase * (3. - 2. * self.drift_phase)) as f32;
        let cents = (self.drift_from + (self.drift_to - self.drift_from) * t)
            * self.p[inst_stab::DRIFT_CENTS];
        // exp(x) through x^3: |x| <= ln(2) * 10/1200, so truncation
        // error is below 5e-11. Keep the per-sample smoothstep without powf.
        let x = cents * (std::f32::consts::LN_2 / 1200.);
        1. + x * (1. + x * (0.5 + x * (1. / 6.)))
    }
    fn tracker_gain(volume: u8) -> f32 {
        let vol = if volume == 255 {
            1.
        } else {
            volume as f32 / 64.
        };
        vol * vol
    }
    pub fn release(&mut self) {
        self.held = false;
        self.stage = 2;
    }
    fn prepare(&mut self, inst: &Instrument, sr: f32) {
        let refresh_configuration = (
            self.note.to_bits(),
            self.hit.scale.to_bits(),
            sr.to_bits(),
            self.hit.volume,
        );
        if matches!(self.kind, inst_kick::TYPE_ID | inst_stab::TYPE_ID)
            && inst.kind == self.kind
            && self.envelope_configuration.is_some()
            && self.refresh_configuration == Some(refresh_configuration)
            && self
                .p
                .iter()
                .zip(&inst.p)
                .all(|(a, b)| a.to_bits() == b.to_bits())
        {
            return;
        }
        self.refresh_configuration = Some(refresh_configuration);
        if inst.kind == self.kind {
            if self.kind == inst_membrane::TYPE_ID {
                self.p[..inst_membrane::RATIO2].copy_from_slice(&inst.p[..inst_membrane::RATIO2]);
            } else {
                self.p = inst.p;
            }
        }
        let p = &self.p;
        let scale = self.hit.scale.max(0.0625);
        // Refresh still copies every instrument parameter on the original
        // grid. Recompute these pure coefficients only when an input changes;
        // oscillator/envelope state continues to advance on every sample.
        let configuration = [
            self.note,
            p[instrument_common::TUNE],
            p[instrument_common::ATTACK],
            p[instrument_common::DECAY],
            p[instrument_common::RELEASE],
            scale,
            sr,
        ]
        .map(f32::to_bits);
        if self.envelope_configuration != Some(configuration) {
            self.envelope_configuration = Some(configuration);
            self.base_target =
                440. * 2f32.powf((self.note + p[instrument_common::TUNE] - 69.) / 12.);
            self.target = self.base_target.min(sr * 0.4);
            (self.attack, self.decay) = envelope_rates(p, scale, sr);
            self.release = (-6.9 / (p[instrument_common::RELEASE].max(0.005) * scale * sr)).exp();
        }
        let tune = 2f32.powf((self.note + p[instrument_common::TUNE] - 60.) / 12.);
        match self.kind {
            inst_kick::TYPE_ID => {
                let key = [p[inst_kick::TAIL_DECAY], scale, sr].map(f32::to_bits);
                if self.tail_configuration != Some(key) {
                    self.tail_configuration = Some(key);
                    self.tail_coefficient = (-1. / (p[inst_kick::TAIL_DECAY] * scale * sr)).exp();
                }
                self.knock_step = p[inst_kick::KNOCK_HZ].min(0.45 * sr) / sr;
                let key = [p[inst_kick::KNOCK_DECAY], scale, sr].map(f32::to_bits);
                if self.knock_configuration != Some(key) {
                    self.knock_configuration = Some(key);
                    self.knock_coefficient = (-1. / (p[inst_kick::KNOCK_DECAY] * scale * sr)).exp();
                }
                self.pitch_decay = (-1. / (p[inst_kick::PITCH_DECAY] * sr)).exp();
                self.tone = dsp::coeff(p[inst_kick::TONE], sr);
            }
            inst_hat::TYPE_ID => {
                self.hp = dsp::coeff(p[inst_hat::HP] * tune, sr);
                self.svf[0].q(p[inst_hat::BP] * tune, p[inst_hat::BP_Q], sr);
            }
            inst_rim::TYPE_ID => {
                self.svf[0].q(p[inst_rim::TONE1] * tune, p[inst_rim::Q], sr);
                self.svf[1].q(p[inst_rim::TONE2] * tune, p[inst_rim::Q], sr);
                if p[inst_rim::TONE_DECAY] > 0. {
                    let key = [
                        p[inst_rim::TONE1] * tune,
                        p[inst_rim::TONE2] * tune,
                        p[inst_rim::Q],
                        p[inst_rim::TONE_DECAY],
                        sr,
                    ]
                    .map(f32::to_bits);
                    if self.rim_ring_configuration != Some(key) {
                        self.rim_ring_configuration = Some(key);
                        self.rim_ring_scale =
                            self.svf.map(|f| f.ring_scale(p[inst_rim::TONE_DECAY], sr));
                    }
                }
                if p[inst_rim::BODY] != 0. {
                    self.body_hp.configure(p[inst_rim::BODY_HP], sr);
                    let key = (p[inst_rim::BODY_DECAY].to_bits(), sr.to_bits());
                    if self.body_configuration != Some(key) {
                        self.body_configuration = Some(key);
                        self.body_decay = -1. / (p[inst_rim::BODY_DECAY] * sr);
                    }
                }
            }
            inst_sub::TYPE_ID => {
                self.drive
                    .retarget(p[inst_sub::DRIVE], p[inst_sub::DRIVE_BIAS]);
                self.glide = if p[inst_sub::GLIDE] > 0. {
                    1. - (-1. / (p[inst_sub::GLIDE] * sr)).exp()
                } else {
                    1.
                };
                self.tone = dsp::coeff(p[inst_sub::LP], sr);
            }
            inst_stab::TYPE_ID => {
                self.stab_extended = self.unison > 2
                    || p[inst_stab::FILTER_SWEEP] != 0.
                    || p[inst_stab::NOISE_GAIN] != 0.;
                self.detune = 2f32.powf(p[inst_stab::DETUNE] / 1200.);
                if self.unison > 2 {
                    for (ratio, offset) in self
                        .unison_ratio
                        .iter_mut()
                        .zip(UNISON_OFFSETS[self.unison as usize - 3])
                    {
                        *ratio = 2f32.powf(p[inst_stab::DETUNE] * offset / 1200.);
                    }
                    self.unison_gain = (2. / self.unison as f32).sqrt();
                }
                self.sweep_delay = p[inst_stab::FILTER_SWEEP_DELAY] as f64 * sr as f64;
                self.sweep_rate = -1. / (p[inst_stab::FILTER_SWEEP_TIME] as f64 * sr as f64);
                self.noise_gain = if p[inst_stab::NOISE_GAIN] == 0. {
                    1.
                } else {
                    10f32.powf(p[inst_stab::NOISE_GAIN] / 20.)
                };
                let velocity = if self.hit.volume == 255 {
                    1.
                } else {
                    self.hit.volume as f32 / 64.
                };
                self.velocity_filter = p[inst_stab::VELOCITY_TO_FILTER] * velocity;
                self.filter_decay = (-1. / (p[inst_stab::FILTER_DECAY] * scale * sr)).exp();
            }
            inst_atmos::TYPE_ID => {
                if self.noise_model == 1 && self.bed_gain_db != p[inst_atmos::BED_GAIN] {
                    self.bed_gain_db = p[inst_atmos::BED_GAIN];
                    self.bed_gain = if p[inst_atmos::BED_GAIN] == 0. {
                        1.
                    } else {
                        10f32.powf(p[inst_atmos::BED_GAIN] / 20.)
                    };
                }
                self.tone = dsp::coeff(p[inst_atmos::RAIN_TONE], sr);
                self.hp = dsp::coeff(2500., sr);
            }
            inst_sampler::TYPE_ID => {
                for f in &mut self.svf {
                    f.configure(
                        p[inst_sampler::FILTER_CUTOFF],
                        p[inst_sampler::FILTER_RES],
                        sr,
                    );
                }
            }
            _ => {}
        }
    }
    #[cfg(test)]
    fn sample(&mut self, sr: f32, rng: &mut Rng, refresh: bool, inst: Instrument) -> [f32; 2] {
        self.sample_with_pool(
            sr,
            rng,
            refresh,
            &inst,
            &Samples::new(0).unwrap(),
            &crate::noise::ColourDesign::new(sr),
        )
    }
}
/// The attack added to the envelope in each frame, and the part of the way to sustain that it decays.
fn envelope_rates(p: &[f32; 63], scale: f32, sr: f32) -> (f32, f32) {
    (
        1. / (p[instrument_common::ATTACK].max(0.0005) * sr),
        1. - (-5f32 / (p[instrument_common::DECAY].max(0.005) * scale * sr)).exp(),
    )
}
/// A held envelope after `frames`, and its stage. None when it has died away.
fn aged_envelope(inst: &Instrument, scale: f32, sr: f32, frames: u64) -> Option<(f32, u8)> {
    let (attack, decay) = envelope_rates(&inst.p, scale, sr);
    let rise = (1. / attack as f64).ceil();
    if (frames as f64) < rise {
        return Some((frames as f32 * attack, 0));
    }
    let sustain = inst.p[instrument_common::SUSTAIN];
    let left = (1. - decay as f64).powf(frames as f64 - rise) as f32;
    let env = sustain + (1. - sustain) * left;
    (env >= 1e-5).then_some((env, 1))
}
#[derive(Clone, Copy, Default)]
struct Fade {
    voice: Voice,
    left: u32,
    last: [f32; 2],
}
#[derive(Clone, Copy, Default)]
struct Residual {
    dry: [f32; 2],
    send: [f32; 2],
}
// At most ceil(192000 * .002) future frames. Accumulating the actual future
// samples preserves every fade's deadline, even with arbitrarily many detach
// calls between renders. Routing is stored separately for dry audio and throws.
struct Residuals {
    remaining: usize,
    dirty_banks: u8,
    // Four independent 16-channel banks keep a detached tail's frame stride
    // equal to the historical ring, including for high-numbered channels.
    frames: Box<[[Residual; c::FIXED_LAYOUT_CHANNELS]]>,
    gains: [f32; 384],
    pos: usize,
    len: usize,
}
impl Residuals {
    fn try_new(sr: f32) -> Result<Self, i32> {
        let len = (sr as f64 * 0.002).ceil() as usize;
        Ok(Self {
            remaining: 0,
            dirty_banks: 0,
            // Fixed maximum capacity, allocated once without a large stack temporary.
            frames: crate::memory::filled(
                384 * c::CHANNELS / c::FIXED_LAYOUT_CHANNELS,
                [Residual::default(); c::FIXED_LAYOUT_CHANNELS],
            )?,
            // Exact original divisions, evaluated once for this sample rate.
            // Every detached tail uses the same finite fade envelope.
            gains: std::array::from_fn(|i| {
                if i < len {
                    (len - i) as f32 / len as f32
                } else {
                    0.
                }
            }),
            pos: 0,
            len,
        })
    }
    fn clear(&mut self) {
        self.remaining = 0;
        let mut banks = std::mem::take(&mut self.dirty_banks);
        while banks != 0 {
            let bank = banks.trailing_zeros() as usize * self.len;
            banks &= banks - 1;
            self.frames[bank..bank + self.len]
                .fill([Residual::default(); c::FIXED_LAYOUT_CHANNELS]);
        }
        self.pos = 0;
    }
    fn add(&mut self, ch: usize, value: [f32; 2], throw: f32) {
        if value == [0.; 2] {
            return;
        }
        self.remaining = self.len;
        self.dirty_banks |= 1 << (ch / c::FIXED_LAYOUT_CHANNELS);
        let bank = ch / c::FIXED_LAYOUT_CHANNELS * self.len;
        let ch = ch % c::FIXED_LAYOUT_CHANNELS;
        let (head, tail) = self.frames[bank..bank + self.len].split_at_mut(self.pos);
        for (frame, &g) in tail.iter_mut().chain(head).zip(&self.gains) {
            for (side, x) in value.into_iter().enumerate() {
                frame[ch].dry[side] += x * g;
                frame[ch].send[side] += x * throw * g;
            }
        }
    }
    fn advance_empty(&mut self) {
        self.pos += 1;
        if self.pos == self.len {
            self.pos = 0;
        }
    }
    fn mix(&mut self, buses: &mut [[f32; 2]], throws: &mut [[f32; 2]]) {
        self.remaining = self.remaining.saturating_sub(1);
        for (bank, (buses, throws)) in buses
            .chunks_mut(c::FIXED_LAYOUT_CHANNELS)
            .zip(throws.chunks_mut(c::FIXED_LAYOUT_CHANNELS))
            .enumerate()
        {
            for ((residual, bus), send) in self.frames[bank * self.len + self.pos]
                .iter_mut()
                .zip(buses)
                .zip(throws)
            {
                let r = std::mem::take(residual);
                for side in 0..2 {
                    bus[side] += r.dry[side];
                    send[side] += r.send[side];
                }
            }
        }
        self.advance_empty();
    }
    #[cfg(test)]
    fn next(&mut self) -> [Residual; c::CHANNELS] {
        self.remaining = self.remaining.saturating_sub(1);
        let result = std::array::from_fn(|ch| {
            std::mem::take(
                &mut self.frames[ch / c::FIXED_LAYOUT_CHANNELS * self.len + self.pos]
                    [ch % c::FIXED_LAYOUT_CHANNELS],
            )
        });
        self.pos += 1;
        if self.pos == self.len {
            self.pos = 0;
        }
        result
    }
}
pub struct Voices {
    #[cfg(feature = "bench-internals")]
    pub bench_peak_occupancy: u32,
    pub voices: [Voice; 32],
    fades: [Fade; 32],
    membrane_patches: [Option<crate::membrane::Patch>; c::INSTRUMENT_SLOTS],
    // Pristine kick/stab starts, indexed by instrument and chord member.
    // No rendered state is ever written back to this cache.
    starts: Box<[[Option<Voice>; 6]]>,
    residuals: Residuals,
    sr: f32,
    serial: u64,
    colour: crate::noise::ColourDesign,
    slide_volume_coefficient: f32,
    buses: [[f32; 2]; c::CHANNELS],
    throws: [[f32; 2]; c::CHANNELS],
    pub(crate) rendered_mask: u64,
    pub pitch_ratios: [f32; c::CHANNELS],
    pub pitch_enabled: [bool; c::CHANNELS],
}
impl Voices {
    #[cfg(feature = "bench-internals")]
    pub(crate) fn bench_channel_mask(&self) -> u64 {
        self.voices
            .iter()
            .filter(|v| v.active)
            .fold(0, |m, v| m | (1u64 << v.hit.ch))
            | self
                .fades
                .iter()
                .filter(|f| f.left > 0)
                .fold(0, |m, f| m | (1u64 << f.voice.hit.ch))
    }
    #[cfg(feature = "bench-internals")]
    pub fn membrane_occupancy(&self) -> u32 {
        let active = self
            .voices
            .iter()
            .filter(|v| v.active && v.kind == inst_membrane::TYPE_ID)
            .count();
        let tails = self
            .fades
            .iter()
            .filter(|f| f.left > 0 && f.voice.active && f.voice.kind == inst_membrane::TYPE_ID)
            .count();
        active as u32 | ((tails as u32) << 8)
    }
    pub fn new(sr: f32) -> Self {
        Self::try_new(sr).expect("voice allocation")
    }
    pub fn try_new(sr: f32) -> Result<Self, i32> {
        Ok(Self {
            #[cfg(feature = "bench-internals")]
            bench_peak_occupancy: 0,
            voices: [Voice::default(); 32],
            fades: [Fade::default(); 32],
            membrane_patches: [None; c::INSTRUMENT_SLOTS],
            starts: crate::memory::filled(c::INSTRUMENT_SLOTS, [None; 6])?,
            residuals: Residuals::try_new(sr)?,
            sr,
            serial: 0,
            colour: crate::noise::ColourDesign::new(sr),
            slide_volume_coefficient: 1. - (-1. / (0.02 * sr)).exp(),
            buses: [[0.; 2]; c::CHANNELS],
            throws: [[0.; 2]; c::CHANNELS],
            rendered_mask: 0,
            pitch_ratios: [1.; c::CHANNELS],
            pitch_enabled: [false; c::CHANNELS],
        })
    }
    pub fn clear(&mut self) {
        #[cfg(feature = "bench-internals")]
        {
            self.bench_peak_occupancy = 0;
        }
        self.voices.fill(Voice::default());
        self.fades.fill(Fade::default());
        self.residuals.clear();
    }
    pub fn detach(&mut self, slot: usize) {
        for v in &mut self.voices {
            if v.active && v.playback.is_some_and(|p| p.slot == slot) {
                self.residuals.add(v.hit.ch, v.last, v.hit.throw);
                v.active = false;
                v.held = false;
                v.playback = None;
            }
        }
        for f in &mut self.fades {
            if f.left > 0 && f.voice.playback.is_some_and(|p| p.slot == slot) {
                self.residuals
                    .add(f.voice.hit.ch, f.last, f.voice.hit.throw);
                *f = Fade::default();
            }
        }
    }
    pub fn release_channel(&mut self, ch: usize, preview_only: bool) {
        for v in &mut self.voices {
            if v.active && v.hit.ch == ch && (!preview_only || v.hit.preview) {
                v.release();
            }
        }
    }
    pub fn release_all(&mut self) {
        for v in &mut self.voices {
            if v.active {
                v.release();
            }
        }
    }
    pub fn gate(&mut self, group: u64) {
        for v in &mut self.voices {
            if v.active && v.hit.group == group {
                v.release();
            }
        }
    }
    #[cfg(test)]
    fn trigger(&mut self, hit: Hit, song: &Song, frame: u64) -> bool {
        self.trigger_samples(hit, song, frame, &Samples::new(0).unwrap())
    }
    #[cfg(test)]
    fn render(
        &mut self,
        song: &Song,
        _frame: u64,
        rng: &mut Rng,
        refresh: bool,
    ) -> ([[f32; 2]; c::CHANNELS], [[f32; 2]; c::CHANNELS]) {
        self.render_samples(song, rng, refresh, &Samples::new(0).unwrap())
    }
    #[cfg(test)]
    pub fn render_samples(
        &mut self,
        song: &Song,
        rng: &mut Rng,
        refresh: bool,
        samples: &Samples,
    ) -> ([[f32; 2]; c::CHANNELS], [[f32; 2]; c::CHANNELS]) {
        self.render_samples_split(
            song,
            rng,
            &mut Rng::new(1),
            &mut [Rng::new(1); c::CHANNELS - c::FIXED_LAYOUT_CHANNELS],
            refresh,
            samples,
        )
    }
    pub fn render_samples_split(
        &mut self,
        song: &Song,
        rng: &mut Rng,
        upper_rng: &mut Rng,
        extension_rng: &mut [Rng; c::CHANNELS - c::FIXED_LAYOUT_CHANNELS],
        refresh: bool,
        samples: &Samples,
    ) -> ([[f32; 2]; c::CHANNELS], [[f32; 2]; c::CHANNELS]) {
        self.render_samples_cached(song, rng, upper_rng, extension_rng, refresh, samples);
        (self.buses, self.throws)
    }
    pub(crate) fn render_samples_cached(
        &mut self,
        song: &Song,
        rng: &mut Rng,
        upper_rng: &mut Rng,
        extension_rng: &mut [Rng; c::CHANNELS - c::FIXED_LAYOUT_CHANNELS],
        refresh: bool,
        samples: &Samples,
    ) {
        #[cfg(feature = "bench-internals")]
        if self.bench_peak_occupancy != 32 | (32 << 8) {
            let occupancy = self.count() | ((self.tail_count() as u32) << 8);
            self.bench_peak_occupancy = self.bench_peak_occupancy.max(occupancy);
        }
        // Clear only buses touched by the preceding sample. Untouched storage
        // stays positive zero; accumulation order within each bus is unchanged.
        let mut clear = self.rendered_mask;
        while clear != 0 {
            let ch = clear.trailing_zeros() as usize;
            clear &= clear - 1;
            self.buses[ch] = [0.; 2];
            self.throws[ch] = [0.; 2];
        }
        self.rendered_mask = 0;
        let buses = &mut self.buses;
        let throws = &mut self.throws;
        for v in &mut self.voices {
            if !v.active {
                continue;
            }
            self.rendered_mask |= 1u64 << v.hit.ch;
            v.pitch_ratio = self.pitch_ratios[v.hit.ch];
            v.pitch_modulated = self.pitch_enabled[v.hit.ch];
            let inst = &song.instruments[v.hit.instrument as usize - 1];
            let stream = if v.hit.ch < c::blob::LEGACY_CHANNELS {
                &mut *rng
            } else if v.hit.ch < c::FIXED_LAYOUT_CHANNELS {
                &mut *upper_rng
            } else {
                &mut extension_rng[v.hit.ch - c::FIXED_LAYOUT_CHANNELS]
            };
            let s = v.sample_with_pool(self.sr, stream, refresh, inst, samples, &self.colour);
            for ch in 0..2 {
                buses[v.hit.ch][ch] += s[ch];
                throws[v.hit.ch][ch] += s[ch] * v.hit.throw;
            }
        }
        let duration = self.residuals.len as f32;
        for f in &mut self.fades {
            if f.left == 0 {
                continue;
            }
            let v = &mut f.voice;
            self.rendered_mask |= 1u64 << v.hit.ch;
            v.pitch_ratio = self.pitch_ratios[v.hit.ch];
            v.pitch_modulated = self.pitch_enabled[v.hit.ch];
            let s = v.sample_with_pool(
                self.sr,
                if v.hit.ch < c::blob::LEGACY_CHANNELS {
                    &mut *rng
                } else if v.hit.ch < c::FIXED_LAYOUT_CHANNELS {
                    &mut *upper_rng
                } else {
                    &mut extension_rng[v.hit.ch - c::FIXED_LAYOUT_CHANNELS]
                },
                refresh,
                &song.instruments[v.hit.instrument as usize - 1],
                samples,
                &self.colour,
            );
            let g = f.left as f32 / duration;
            for ch in 0..2 {
                let s = s[ch] * g;
                f.last[ch] = s;
                buses[v.hit.ch][ch] += s;
                throws[v.hit.ch][ch] += s * v.hit.throw;
            }
            f.left -= 1;
        }
        if self.residuals.remaining == 0 {
            self.residuals.advance_empty();
        } else {
            let extent = song.channel_count.max(c::FIXED_LAYOUT_CHANNELS);
            self.residuals
                .mix(&mut buses[..extent], &mut throws[..extent]);
            self.rendered_mask |= u64::MAX >> (64 - extent);
        }
    }

    pub(crate) fn rendered_buses(&self) -> (&[[f32; 2]; c::CHANNELS], &[[f32; 2]; c::CHANNELS]) {
        (&self.buses, &self.throws)
    }
    #[cfg(feature = "bench-internals")]
    pub(crate) fn bench_kick_occupancy(&self) -> u32 {
        let audible =
            |v: &Voice| v.active && v.kind == inst_kick::TYPE_ID && v.p[inst_kick::KNOCK] > 0.;
        self.voices.iter().filter(|v| audible(v)).count() as u32
            | ((self
                .fades
                .iter()
                .filter(|f| f.left > 0 && audible(&f.voice))
                .count() as u32)
                << 8)
    }
    pub fn tail_count(&self) -> usize {
        self.fades.iter().filter(|f| f.left > 0).count()
    }
    pub fn count(&self) -> u32 {
        self.voices.iter().filter(|v| v.active).count() as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cached_envelopes_match_unconditional_preparation_bit_for_bit() {
        for sr in [22050., 48000., 192000.] {
            let samples = Samples::new(0).unwrap();
            let colour = crate::noise::ColourDesign::new(sr);
            for kind in 1..=7 {
                let mut inst = Instrument::new(kind);
                let mut cached = Voice::new(
                    Hit {
                        note: 60,
                        volume: 64,
                        scale: 1.,
                        ..Hit::default()
                    },
                    60,
                    inst,
                    0,
                    sr,
                    0.,
                );
                let mut reference = cached;
                let mut a = Rng::new(87);
                let mut b = a;
                for frame in 0..4096 {
                    if frame % 257 == 0 {
                        inst.p[1] = 0.001 + (frame % 7) as f32 * 0.01;
                        inst.p[2] = 0.03 + (frame % 11) as f32 * 0.05;
                        inst.p[4] = 0.01 + (frame % 13) as f32 * 0.1;
                        inst.p[5] = (frame % 12) as f32;
                        for voice in [&mut cached, &mut reference] {
                            voice.note = 48. + (frame % 24) as f32;
                            voice.hit.scale = 0.5 + (frame % 5) as f32;
                            voice.hit.volume = (frame % 65) as u8;
                        }
                    }
                    if frame == 2048 {
                        cached.release();
                        reference.release();
                    }
                    reference.envelope_configuration = None;
                    let actual = cached.sample_with_pool(
                        sr,
                        &mut a,
                        frame % 16 == 0,
                        &inst,
                        &samples,
                        &colour,
                    );
                    let expected = reference.sample_with_pool(
                        sr,
                        &mut b,
                        frame % 16 == 0,
                        &inst,
                        &samples,
                        &colour,
                    );
                    assert_eq!(
                        actual.map(f32::to_bits),
                        expected.map(f32::to_bits),
                        "sr={sr}, kind={kind}, frame={frame}"
                    );
                    assert_eq!(a.0, b.0);
                }
            }
        }
    }

    #[test]
    fn atmos_models_latch_reuse_state_and_consume_identical_shared_draws() {
        let sr = 48000.;
        let mut song = Song::default();
        song.instruments[5] = Instrument::new(6);
        let hit = atmos_hit();
        let samples = Samples::new(0).unwrap();
        let mut modern = Voices::new(sr);
        modern.trigger(hit, &song, 37);
        let mut legacy = Voices::new(sr);
        song.instruments[5].p[13] = 0.;
        legacy.trigger(hit, &song, 37);
        let mut a = Rng::new(87);
        let mut b = a;
        let mut expected = a;
        for frame in 37..10037 {
            // Edits never switch an existing voice's model.
            song.instruments[5].p[13] = ((frame / 100) % 2) as f32;
            modern.render_samples(&song, &mut a, frame % 16 == 0, &samples);
            legacy.render_samples(&song, &mut b, frame % 16 == 0, &samples);
            for _ in 0..3 {
                expected.next_u32();
            }
            assert_eq!(a.0, expected.0);
            assert_eq!(b.0, expected.0);
            assert_eq!(modern.voices[0].noise_model, 1);
            assert_eq!(legacy.voices[0].noise_model, 0);
        }
        song.instruments[5].p[13] = 1.;
        let reference = modern.voices[0];
        let mut reference_rng = a;
        modern.trigger(Hit { group: 99, ..hit }, &song, 10037);
        assert_eq!(modern.count(), 1);
        assert_eq!(modern.voices[0].born, 37);
        let mut reference = reference;
        reference.prepare(&song.instruments[5], sr);
        reference.bed.configure(&reference.p, sr, &modern.colour);
        for frame in 10037..12000 {
            let output = modern
                .render_samples(&song, &mut a, frame % 16 == 0, &samples)
                .0[0];
            assert_eq!(
                output,
                reference.sample_with_pool(
                    sr,
                    &mut reference_rng,
                    frame % 16 == 0,
                    &song.instruments[5],
                    &samples,
                    &modern.colour
                )
            );
        }
        song.instruments[5].p[13] = 0.;
        modern.trigger(hit, &song, 12000);
        assert_eq!(modern.count(), 2);
        assert!(!modern.voices[0].held);
        assert_eq!(modern.voices[0].noise_model, 1);
        assert_eq!(modern.voices[1].noise_model, 0);
        // Steals retain their model and each consume the same three draws.
        for frame in 12000..12160 {
            modern.release_all();
            modern.trigger(hit, &song, frame);
            let count = modern.count() + modern.tail_count() as u32;
            modern.render_samples(&song, &mut a, frame % 16 == 0, &samples);
            for _ in 0..count * 3 {
                reference_rng.next_u32();
            }
            assert_eq!(a.0, reference_rng.0);
        }
        assert_eq!(modern.tail_count(), 32);
    }
    #[test]
    fn crackle_bernoulli_counts_white_arrivals_and_isolated_exp_decay() {
        for sr in [22050., 44100., 48000., 192000.] {
            let mut song = Song::default();
            song.instruments[5] = Instrument::new(6);
            song.instruments[5].p[19] = 100.;
            song.instruments[5].p[20] = 20.;
            let mut voices = Voices::new(sr);
            voices.trigger(atmos_hit(), &song, 0);
            let samples = Samples::new(0).unwrap();
            let mut rng = Rng::new(765);
            let mut reference = rng;
            let mut expected = 0.;
            let mut arrivals = 0;
            let decay = (-1. / (sr * 0.020)).exp();
            for frame in 0..(sr as u64 * 2) {
                let white = reference.bipolar();
                reference.bipolar();
                if reference.next_u32() as f64 / (u32::MAX as f64) < 100. / sr as f64 {
                    arrivals += 1;
                    expected = white;
                }
                expected = dsp::zap(expected * decay);
                voices.render_samples(&song, &mut rng, frame % 16 == 0, &samples);
                assert_eq!(voices.voices[0].crackle, expected);
            }
            assert!((arrivals as f64 - 200.).abs() < 6. * 200f64.sqrt());
            song.instruments[5].p[19] = 0.;
            voices.voices[0].crackle = 1.;
            for frame in 0..(sr * 0.02).round() as usize {
                voices.render_samples(&song, &mut rng, frame % 16 == 0, &samples);
                let expected = (-((frame + 1) as f64) / (f64::from(sr) * 0.02)).exp();
                assert!((f64::from(voices.voices[0].crackle) - expected).abs() < 0.0001);
            }
            assert!((voices.voices[0].crackle - (-1f32).exp()).abs() < 0.001);
        }
    }

    #[test]
    fn drift_approximation_matches_exp2_across_full_range() {
        let mut voice = Voice::default();
        voice.p[20] = 10.;
        voice.p[21] = 2.;
        for step in -10000..=10000 {
            let endpoint = step as f32 / 10000.;
            voice.drift_from = endpoint;
            voice.drift_to = endpoint;
            voice.drift_phase = 0.;
            let ratio = voice.drift_ratio(48000.);
            let expected = 2f64.powf(f64::from(endpoint * 10.) / 1200.);
            assert!((f64::from(ratio) - expected).abs() < 1.2e-7);
        }
        voice.p[20] = 0.;
        assert_eq!(voice.drift_ratio(48000.).to_bits(), 1f32.to_bits());
    }

    #[test]
    fn stab_phase_latches_and_drift_stream_is_separate_and_bounded() {
        let sr = 48000.;
        let mut inst = Instrument::new(5);
        inst.p[18] = 1.;
        inst.p[20] = 10.;
        inst.p[21] = 2.;
        let hit = Hit {
            instrument: 5,
            note: 48,
            volume: 64,
            scale: 1.,
            ..Hit::default()
        };
        let mut a = Voice::new(hit, 48, inst, 1234, sr, 0.);
        a.articulation(99);
        let mut b = Voice::new(hit, 48, inst, 1234, sr, 0.);
        b.p[18] = 0.;
        b.articulation(99);
        assert!(a.phase[0] > 0. && a.phase[1] > 0. && a.phase[0] != a.phase[1]);
        assert_eq!(a.phase[2], 0.);
        assert_eq!(b.phase, [0.; 6]);
        let phases = a.phase;
        inst.p[18] = 0.;
        a.prepare(&inst, sr);
        assert_eq!(a.phase, phases);
        let mut previous = a.drift_ratio(sr);
        assert_eq!(previous, b.drift_ratio(sr));
        let mut min = 100.;
        let mut max = -100.;
        for _ in 0..480000 {
            let ratio = a.drift_ratio(sr);
            assert_eq!(ratio, b.drift_ratio(sr));
            let t = (a.drift_phase * a.drift_phase * (3. - 2. * a.drift_phase)) as f32;
            let expected = 2f64.powf(
                f64::from((a.drift_from + (a.drift_to - a.drift_from) * t) * a.p[20]) / 1200.,
            );
            assert!((f64::from(ratio) - expected).abs() < 1.2e-7);
            let cents = ratio.log2() * 1200.;
            assert!(cents.abs() <= 10.001);
            assert!((ratio - previous).abs() < 0.00001);
            min = cents.min(min);
            max = cents.max(max);
            previous = ratio;
        }
        assert!(max - min > 8.);
    }
    #[test]
    fn stab_articulation_is_independent_of_other_voices_and_noise_consumption() {
        let mut song = Song::default();
        song.instruments[4] = Instrument::new(5);
        song.instruments[5] = Instrument::new(6);
        song.instruments[5].p[13] = 0.;
        for (index, value) in [(17, 0.), (18, 1.), (19, 24.), (20, 10.), (21, 2.)] {
            song.instruments[4].p[index] = value;
        }
        let mut a = Voices::new(48000.);
        let mut b = Voices::new(48000.);
        let mut ar = Rng::new(1);
        let mut br = Rng::new(1);
        for frame in 0..48000 {
            if frame % 12000 == 0 {
                b.trigger(
                    Hit {
                        ch: 7,
                        instrument: 6,
                        note: 60,
                        volume: 64,
                        scale: 1.,
                        ..Hit::default()
                    },
                    &song,
                    frame,
                );
                let hit = Hit {
                    instrument: 5,
                    note: 48,
                    chord: 3,
                    volume: 48,
                    scale: 1.,
                    ..Hit::default()
                };
                a.trigger(hit, &song, frame);
                b.trigger(Hit { group: 999, ..hit }, &song, frame);
            }
            assert_eq!(
                a.render(&song, frame, &mut ar, frame % 16 == 0).0[0],
                b.render(&song, frame, &mut br, frame % 16 == 0).0[0]
            );
        }
    }
    #[test]
    fn stab_velocity_opens_filter_using_unsquared_volume() {
        for volume in [0, 16, 32, 64, 255] {
            let hit = Hit {
                instrument: 5,
                volume,
                scale: 1.,
                ..Hit::default()
            };
            let mut inst = Instrument::new(5);
            inst.p[11] = 300.;
            inst.p[13] = 0.;
            inst.p[19] = 48.;
            let mut a = Voice::new(hit, 48, inst, 0, 48000., 0.);
            let velocity = if volume == 255 {
                1.
            } else {
                volume as f32 / 64.
            };
            let cutoff = 300. * 2f32.powf(48. * velocity / 12.);
            if volume > 0 {
                assert!(cutoff > 300.);
            }
            let mut reference_inst = inst;
            reference_inst.p[19] = 0.;
            reference_inst.p[11] = cutoff;
            let mut b = Voice::new(hit, 48, reference_inst, 0, 48000., 0.);
            let mut ar = Rng::new(9);
            let mut br = ar;
            for frame in 0..2000 {
                assert_eq!(
                    a.sample(48000., &mut ar, frame % 16 == 0, inst),
                    b.sample(48000., &mut br, frame % 16 == 0, reference_inst)
                );
            }
            // Other articulation parameters refresh on already sounding voices.
            inst.p[19] = 12.;
            inst.p[20] = 3.;
            inst.p[21] = 0.5;
            a.prepare(&inst, 48000.);
            assert_eq!(a.velocity_filter, 12. * velocity);
            assert_eq!((a.p[20], a.p[21]), (3., 0.5));
        }
    }

    fn atmos_hit() -> Hit {
        Hit {
            instrument: 6,
            note: 60,
            volume: 64,
            scale: 1.,
            ..Hit::default()
        }
    }

    #[test]
    fn atmos_retrigger_preserves_envelope_and_noise_and_refreshes_parameters() {
        let mut song = Song::default();
        song.instruments[5] = Instrument::new(6);
        song.instruments[5].p[13] = 0.;
        song.instruments[6] = Instrument::new(6);
        song.instruments[6].p[13] = 0.;
        song.instruments[6].p[11] = 4200.;
        let mut voices = Voices::new(48000.);
        let mut hit = atmos_hit();
        assert!(!voices.trigger(hit, &song, 0));
        let mut reference = voices.voices[0];
        let mut rng = Rng::new(1);
        let mut reference_rng = rng;
        for frame in 0..100000 {
            // Exercise retriggers both during attack and after it finishes.
            if frame == 17000 || frame == 80003 {
                hit.instrument = 7;
                hit.group += 1;
                assert!(!voices.trigger(hit, &song, frame));
                // Independent uninterrupted voice, with the same parameter edit.
                reference.prepare(&song.instruments[6], 48000.);
                assert_eq!(voices.count(), 1);
                assert_eq!(voices.voices[0].born, 0);
                assert_eq!(voices.voices[0].hit.group, hit.group);
            }
            assert_eq!(
                voices.render(&song, frame, &mut rng, false).0[0],
                reference.sample(48000., &mut reference_rng, false, song.instruments[5]),
                "frame {frame}"
            );
        }
    }

    #[test]
    fn atmos_volume_ramps_from_current_gain_and_reaches_tracker_target() {
        let mut song = Song::default();
        song.instruments[5] = Instrument::new(6);
        song.instruments[5].p[13] = 0.;
        for sr in [22050., 48000., 192000.] {
            let mut voices = Voices::new(sr);
            let mut hit = atmos_hit();
            voices.trigger(hit, &song, 0);
            let mut rng = Rng::new(1);
            let duration = (sr * 0.05).ceil() as usize;
            // Retarget mid-ramp, then finish ramps down, to silence and up.
            for (volume, frames) in [
                (0, duration / 2),
                (32, duration),
                (0, duration),
                (255, duration),
                (64, duration),
            ] {
                let start = voices.voices[0].volume_gain;
                hit.volume = volume;
                voices.trigger(hit, &song, 1);
                assert_eq!(voices.voices[0].volume_gain, start);
                let target = Voice::tracker_gain(volume);
                for frame in 0..frames {
                    // Repeated identical hits must not prolong a running ramp.
                    voices.trigger(hit, &song, frame as u64);
                    voices.render(&song, frame as u64, &mut rng, frame % 16 == 0);
                    let expected = start + (target - start) * (frame + 1) as f32 / duration as f32;
                    assert!((voices.voices[0].volume_gain - expected).abs() < 0.0001);
                    assert_eq!(voices.count(), 1);
                }
                if frames == duration {
                    assert_eq!(voices.voices[0].volume_gain, target);
                    assert_eq!(voices.voices[0].volume_ramp_left, 0);
                }
            }
        }
    }

    #[test]
    fn atmos_reuse_requires_held_voice_matching_channel_kind_and_preview() {
        let mut song = Song::default();
        song.instruments[5] = Instrument::new(6);
        song.instruments[5].p[13] = 0.;
        song.instruments[3] = Instrument::new(4);
        let mut voices = Voices::new(48000.);
        let hit = atmos_hit();
        voices.trigger(hit, &song, 0);
        voices.trigger(Hit { ch: 1, ..hit }, &song, 1);
        assert_eq!(voices.count(), 2);
        assert!(voices.voices[0].held);
        let preview = Hit {
            preview: true,
            ..hit
        };
        voices.trigger(preview, &song, 2);
        assert_eq!(voices.count(), 3);
        assert!(!voices.voices[0].held);
        voices.trigger(preview, &song, 3);
        assert_eq!(voices.count(), 3);
        voices.trigger(
            Hit {
                note: 254,
                ..preview
            },
            &song,
            4,
        );
        assert!(!voices.voices[2].held);
        assert!(voices.voices[1].held);
        voices.trigger(preview, &song, 5);
        assert_eq!(voices.count(), 4);
        voices.trigger(
            Hit {
                instrument: 4,
                ..preview
            },
            &song,
            6,
        );
        assert_eq!(voices.count(), 5);
        assert!(!voices.voices[3].held);
        voices.trigger(preview, &song, 7);
        assert_eq!(voices.count(), 6);
        assert!(!voices.voices[4].held);
    }

    #[test]
    fn fast_stab_envelope_is_independent_of_parameter_refresh() {
        let mut inst = Instrument::new(5);
        inst.p[14] = 0.005;
        let hit = Hit {
            volume: 64,
            scale: 1.,
            ..Hit::default()
        };
        for sr in [22050., 48000., 192000.] {
            let mut reference = Voice::new(hit, 48, inst, 0, sr, 0.);
            let mut voice = reference;
            let mut reference_rng = Rng::new(1);
            let mut rng = reference_rng;
            // Reconfiguring all parameters every sample is an independent
            // reference for the normal 16-sample parameter refresh cadence.
            for frame in 0..(sr * 0.05) as usize {
                assert_eq!(
                    voice.sample(sr, &mut rng, frame % 16 == 0, inst),
                    reference.sample(sr, &mut reference_rng, true, inst),
                    "sample {frame} at {sr} Hz"
                );
            }
        }
    }
}

#[cfg(test)]
mod sampler_tests {
    use super::*;
    use crate::contract::inst_sampler as p;
    fn setup() -> (Samples, Song, Voices, Rng) {
        let mut samples = Samples::new(1024).unwrap();
        let slot = samples.plan(0, 1024, 1, 48000.).unwrap();
        samples.reserve(0, slot);
        let mut upload = [0u8; 4096];
        for b in upload.as_chunks_mut::<4>().0 {
            *b = 0.5f32.to_le_bytes();
        }
        assert_eq!(samples.write(0, 0, 1024, &upload), 0);
        assert_eq!(samples.commit(0), 0);
        let mut song = Song::default();
        song.instruments[0] = Instrument::new(7);
        song.instruments[0].p[p::LOOP] = 1.;
        song.instruments[0].p[p::RELEASE] = 8.;
        (samples, song, Voices::new(48000.), Rng::new(1))
    }
    fn hit(ch: usize) -> Hit {
        Hit {
            ch,
            note: 60,
            instrument: 1,
            volume: 64,
            throw: 0.3,
            scale: 1.,
            beat_frames: 24000.,
            ..Hit::default()
        }
    }
    #[test]
    fn free_detaches_voices_and_steal_tails_and_preserves_routes() {
        let (mut samples, song, mut voices, mut rng) = setup();
        for frame in 0..64 {
            voices.trigger_samples(hit(frame % 8), &song, frame as u64, &samples);
            voices.render_samples(&song, &mut rng, true, &samples);
        }
        assert_eq!(voices.count(), 32);
        assert_eq!(voices.tail_count(), 32);
        let mut expected = [[0.; 2]; c::CHANNELS];
        let mut throws = [[0.; 2]; c::CHANNELS];
        for v in &voices.voices {
            for side in 0..2 {
                expected[v.hit.ch][side] += v.last[side];
                throws[v.hit.ch][side] += v.last[side] * v.hit.throw;
            }
        }
        for f in &voices.fades {
            for side in 0..2 {
                expected[f.voice.hit.ch][side] += f.last[side];
                throws[f.voice.hit.ch][side] += f.last[side] * f.voice.hit.throw;
            }
        }
        voices.detach(0);
        samples.free(0);
        assert_eq!(voices.count(), 0);
        assert_eq!(voices.tail_count(), 0);
        // Reuse the same range immediately with opposite PCM; detached tails
        // must not read it, and each channel keeps its original throw routing.
        let slot = samples.plan(0, 1024, 1, 48000.).unwrap();
        samples.reserve(0, slot);
        let mut data = [0u8; 4096];
        for b in data.as_chunks_mut::<4>().0 {
            *b = (-0.75f32).to_le_bytes();
        }
        samples.write(0, 0, 1024, &data);
        samples.commit(0);
        for frame in 0..96 {
            let (dry, send) = voices.render_samples(&song, &mut rng, true, &samples);
            for ch in 0..c::CHANNELS {
                for side in 0..2 {
                    assert!(
                        (dry[ch][side] - expected[ch][side] * (96 - frame) as f32 / 96.).abs()
                            < 1e-5
                    );
                    assert!(
                        (send[ch][side] - throws[ch][side] * (96 - frame) as f32 / 96.).abs()
                            < 1e-5
                    );
                }
            }
        }
        assert_eq!(
            voices.render_samples(&song, &mut rng, true, &samples),
            ([[0.; 2]; c::CHANNELS], [[0.; 2]; c::CHANNELS])
        );
        voices.trigger_samples(hit(3), &song, 300, &samples);
        for _ in 0..50 {
            voices.render_samples(&song, &mut rng, true, &samples);
        }
        voices.detach(0);
        voices.clear();
        assert_eq!(
            voices.render_samples(&song, &mut rng, true, &samples),
            ([[0.; 2]; c::CHANNELS], [[0.; 2]; c::CHANNELS])
        );
    }
    #[test]
    fn stereo_filters_and_live_envelope_update_without_retargeting_playback() {
        let (samples, mut song, mut voices, mut rng) = setup();
        voices.trigger_samples(hit(0), &song, 0, &samples);
        for _ in 0..64 {
            voices.render_samples(&song, &mut rng, true, &samples);
        }
        let old = voices.voices[0].playback.unwrap().generation;
        song.instruments[0].p[p::FILTER_CUTOFF] = 100.;
        song.instruments[0].p[p::SUSTAIN] = 0.;
        song.instruments[0].p[p::DECAY] = 0.005;
        song.instruments[0].p[p::SAMPLE] = 63.;
        song.instruments[0].p[p::TUNE] = 24.;
        for _ in 0..2000 {
            voices.render_samples(&song, &mut rng, true, &samples);
        }
        assert_eq!(voices.voices[0].playback.unwrap().generation, old);
        assert_eq!(voices.count(), 0);
    }
    #[test]
    fn banked_residuals_match_full_frames_bit_for_bit() {
        for sr in [22050., 48000., 96000., 192000.] {
            let mut ring = Residuals::try_new(sr).unwrap();
            let n = ring.len;
            let mut reference = vec![[Residual::default(); c::CHANNELS]; n];
            let mut rng = Rng::new(17);
            for frame in 0..n * 4 {
                if frame < n * 2 {
                    for ch in [0, 15, 16, 31, 32, 47, 48, 63] {
                        let value = [rng.bipolar(), rng.bipolar()];
                        let throw = rng.bipolar();
                        ring.add(ch, value, throw);
                        for i in 0..n {
                            let r = &mut reference[(frame + i) % n][ch];
                            let g = (n - i) as f32 / n as f32;
                            for (side, x) in value.into_iter().enumerate() {
                                r.dry[side] += x * g;
                                r.send[side] += x * throw * g;
                            }
                        }
                    }
                }
                let mut buses = [[-0.; 2]; c::CHANNELS];
                let mut throws = buses;
                ring.mix(&mut buses, &mut throws);
                for ch in 0..c::CHANNELS {
                    let expected = std::mem::take(&mut reference[frame % n][ch]);
                    for side in 0..2 {
                        assert_eq!(
                            buses[ch][side].to_bits(),
                            (-0. + expected.dry[side]).to_bits()
                        );
                        assert_eq!(
                            throws[ch][side].to_bits(),
                            (-0. + expected.send[side]).to_bits()
                        );
                    }
                }
            }
        }
    }
    #[test]
    fn overlapping_residuals_end_at_their_own_deadlines() {
        for sr in [22050., 48000., 192000.] {
            let mut r = Residuals::try_new(sr).unwrap();
            let n = r.len;
            r.add(3, [1., 2.], 0.3);
            for frame in 0..n + 13 {
                if frame == 13 {
                    r.add(3, [2., 3.], 0.7);
                }
                let out = r.next();
                let a = n.saturating_sub(frame) as f32 / n as f32;
                let b = if frame >= 13 {
                    (n + 13 - frame) as f32 / n as f32
                } else {
                    0.
                };
                assert!((out[3].dry[0] - (a + 2. * b)).abs() < 1e-6);
                assert!((out[3].dry[1] - (2. * a + 3. * b)).abs() < 1e-6);
                assert!((out[3].send[0] - (0.3 * a + 1.4 * b)).abs() < 1e-6);
                assert_eq!(out[0].dry, [0.; 2]);
            }
            for _ in 0..n {
                for out in r.next() {
                    assert_eq!(out.dry, [0.; 2]);
                    assert_eq!(out.send, [0.; 2]);
                }
            }
        }
    }
    #[test]
    fn free_immediately_after_steal_keeps_last_rendered_output() {
        let (samples, song, mut voices, mut rng) = setup();
        for frame in 0..32 {
            voices.trigger_samples(hit(frame % 8), &song, frame as u64, &samples);
            voices.render_samples(&song, &mut rng, true, &samples);
        }
        voices.trigger_samples(hit(0), &song, 32, &samples);
        let f = voices.fades.iter().find(|f| f.left > 0).unwrap();
        assert_eq!(f.last, f.voice.last);
        assert!(f.last[0] > 0.);
        // Isolate that stolen voice, then detach it before its first tail sample.
        let expected = f.last;
        let ch = f.voice.hit.ch;
        voices.voices.fill(Voice::default());
        voices.detach(0);
        let out = voices.render_samples(&song, &mut rng, true, &samples);
        assert_eq!(out.0[ch], expected);
    }
}

#[cfg(test)]
#[path = "voice_shaping_tests.rs"]
mod shaping_tests;

#[cfg(test)]
#[path = "voice_m11_tests.rs"]
mod m11_tests;

#[cfg(test)]
#[path = "voice_m12_tests.rs"]
mod m12_tests;

#[cfg(test)]
#[path = "voice_m13_tests.rs"]
mod m13_tests;

#[cfg(test)]
#[path = "voice_m14_tests.rs"]
mod m14_tests;

#[cfg(test)]
#[path = "voice_m15_tests.rs"]
mod m15_tests;

#[cfg(test)]
#[path = "voice_m17_tests.rs"]
mod voice_m17_tests;

#[cfg(test)]
#[path = "voice_m20_tests.rs"]
mod m20_tests;
