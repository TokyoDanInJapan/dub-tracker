//! Layered parameters, normalised modulation and sample-rate-independent smoothing.
use crate::contract::{self as c, Curve, ParamSpec};
use crate::{
    scheduler::{LaneSegment, Row},
    song::{key_id, lane_spec, target_key, INSERT_KEY, TARGET_KEYS},
};
const CUTOFF_INDEX: u32 = c::channel::CUTOFF as u32;
const SLOT_MASKS: [u128; 128] = {
    let mut masks = [0; 128];
    let mut i = 0;
    while i < masks.len() {
        masks[i] = 1 << i;
        i += 1;
    }
    masks
};

#[derive(Clone, Copy)]
pub struct Param {
    stationary: Option<(u32, u32)>,
    pub base: f32,
    pub seq: f32,
    pub live: f32,
    pub value: f32,
    pub target: f32,
    alpha: f32,
    slew: f32,
    settle: bool,
    log_scale: f32,
}

impl Default for Param {
    fn default() -> Self {
        Self {
            stationary: None,
            base: 0.,
            seq: f32::NAN,
            live: f32::NAN,
            value: 0.,
            target: 0.,
            alpha: 1.,
            slew: f32::INFINITY,
            settle: false,
            log_scale: 0.,
        }
    }
}
impl Param {
    pub fn setup(&mut self, s: &ParamSpec, base: f32, sr: f32) {
        self.log_scale = if s.curve == Curve::Exp {
            (s.max / s.min).ln()
        } else {
            0.
        };
        self.settle = s.since >= 3;
        self.base = base;
        self.value = base;
        // Mute is the only ramped toggle. Master drive also uses a finite ramp
        // so setting it to zero actually reaches the exact saturation bypass.
        // Retargeting mid-fade preserves the maximum per-sample slope.
        let ramp = matches!(s.key, "mute" | "masterDrive");
        self.slew = if ramp && s.smooth_ms > 0. {
            1000. / (s.smooth_ms * sr)
        } else {
            f32::INFINITY
        };
        self.alpha = if s.smooth_ms > 0. && !ramp && !matches!(s.curve, Curve::Enum | Curve::Toggle)
        {
            1. - (-1000. / (s.smooth_ms * sr)).exp()
        } else {
            1.
        };
        self.resolve();
    }
    pub fn resolve(&mut self) {
        self.target = if self.live.is_finite() {
            self.live
        } else if self.seq.is_finite() {
            self.seq
        } else {
            self.base
        };
    }
    pub fn tick(&mut self) {
        self.advance(self.target);
    }
    #[cfg(test)]
    pub(crate) fn forget_fixed_point(&mut self) {
        self.stationary = None;
    }
    pub(crate) fn is_stationary(&self) -> bool {
        self.stationary == Some((self.target.to_bits(), self.value.to_bits()))
    }
    fn advance(&mut self, target: f32) {
        if self.stationary == Some((target.to_bits(), self.value.to_bits())) {
            return;
        }
        let old_bits = self.value.to_bits();
        if self.value == target {
            // The original recurrence adds a zero step. Legacy smoothing
            // produces +0 even from -0; settling controls retain target bits.
            self.value = if self.settle { target } else { target + 0. };
            self.stationary = Some((target.to_bits(), self.value.to_bits()));
            return;
        }
        let step = self.alpha * (target - self.value);
        // Infinite bounds leave every step unchanged, including signed zero.
        let next = self.value
            + if self.slew == f32::INFINITY {
                step
            } else {
                step.clamp(-self.slew, self.slew)
            };
        // New neutral controls must eventually reach exact bypass, including
        // when f32 rounding stalls a one-pole just short of unity. Leave the
        // legacy parameters' smoothing arithmetic unchanged.
        self.value = if self.settle
            && (next == self.value || (target - next).abs() < 1e-7 * target.abs().max(1.))
        {
            target
        } else {
            next
        };
        self.stationary =
            (old_bits == self.value.to_bits()).then_some((target.to_bits(), old_bits));
    }
    pub fn modulate(&mut self, s: &ParamSpec, offset: f32) {
        // Only the spec's fixed logarithm is cached; preserve both divisions,
        // the per-sample logarithm and the original denormalization arithmetic.
        let normalized = if s.curve == Curve::Exp {
            (self.target / s.min).ln() / self.log_scale
        } else {
            normalize(s, self.target)
        };
        let t = denormalize(s, (normalized + offset).clamp(0., 1.));
        self.advance(t);
    }
}
pub fn normalize(s: &ParamSpec, v: f32) -> f32 {
    if s.curve == Curve::Exp {
        (v / s.min).ln() / (s.max / s.min).ln()
    } else {
        (v - s.min) / (s.max - s.min)
    }
}
pub fn denormalize(s: &ParamSpec, n: f32) -> f32 {
    if s.curve == Curve::Exp {
        s.min * (s.max / s.min).powf(n)
    } else {
        s.min + (s.max - s.min) * n
    }
}
pub fn command_value(s: &ParamSpec, x: u8) -> f32 {
    match s.curve {
        Curve::Enum => (x as f32).clamp(s.min, s.max),
        Curve::Toggle => {
            if x == 0 {
                0.
            } else {
                1.
            }
        }
        Curve::Bipolar => denormalize(s, (((x as f32 - 128.) / 127.).clamp(-1., 1.) + 1.) * 0.5),
        _ => denormalize(s, x as f32 / 255.),
    }
}
/// Lane points/interpolation use the normalized domain, not command-byte curves.
pub fn lane_value(s: &ParamSpec, n: f32) -> f32 {
    let value = denormalize(s, n.clamp(0., 1.));
    if matches!(s.curve, Curve::Enum | Curve::Toggle) {
        (value + 0.5).floor()
    } else {
        value
    }
}

// Row-invariant work belongs at the row boundary. Keep the same f32 endpoint
// subtraction and f64 interpolation/division order as LaneSegment::value.
#[derive(Clone, Copy)]
struct PlayingLane {
    target: usize,
    #[cfg(target_arch = "wasm32")]
    power: crate::lane_power::Power,
    curve: Curve,
    min: f32,
    scale: f32,
    from: f64,
    delta: f64,
    offset: f64,
    span: f64,
}
impl PlayingLane {
    const EMPTY: Self = Self {
        target: 0,
        #[cfg(target_arch = "wasm32")]
        power: crate::lane_power::Power::EMPTY,
        curve: Curve::Lin,
        min: 0.,
        scale: 0.,
        from: 0.,
        delta: 0.,
        offset: 0.,
        span: 0.,
    };
    #[cfg(test)]
    fn new(lane: &LaneSegment, position: usize) -> Self {
        Self::with_spec(lane, position, lane_spec(lane.target))
    }
    fn with_spec(lane: &LaneSegment, position: usize, spec: Option<&ParamSpec>) -> Self {
        let Some(spec) = spec else {
            return Self::EMPTY;
        };
        let linear = lane.has_value
            && lane.interp == c::blob::INTERP_LINEAR
            && lane.end_row > lane.start_row;
        Self {
            target: target_key(lane.target).unwrap(),
            #[cfg(target_arch = "wasm32")]
            power: if lane.target >= 8192 && spec.curve == Curve::Exp {
                crate::lane_power::Power::new(spec.max / spec.min)
            } else {
                crate::lane_power::for_target(lane.target as usize)
            },
            curve: spec.curve,
            min: spec.min,
            scale: if spec.curve == Curve::Exp {
                spec.max / spec.min
            } else {
                spec.max - spec.min
            },
            from: lane.from as f64,
            delta: (lane.to - lane.from) as f64,
            offset: if linear {
                (position - lane.start_row) as f64
            } else {
                0.
            },
            span: if linear {
                (lane.end_row - lane.start_row) as f64
            } else {
                0.
            },
        }
    }
    fn normalized(&self, fraction: f64) -> f32 {
        let n = if self.span > 0. {
            (self.from + self.delta * ((self.offset + fraction) / self.span)) as f32
        } else {
            self.from as f32
        };
        n.clamp(0., 1.)
    }
    #[inline(always)]
    fn value(&self, fraction: f64) -> f32 {
        let n = self.normalized(fraction);
        let value = if self.curve == Curve::Exp {
            #[cfg(target_arch = "wasm32")]
            let power = self.power.value(n);
            #[cfg(not(target_arch = "wasm32"))]
            let power = self.scale.powf(n);
            self.min * power
        } else {
            self.min + self.scale * n
        };
        if matches!(self.curve, Curve::Enum | Curve::Toggle) {
            (value + 0.5).floor()
        } else {
            value
        }
    }
    fn key(&self) -> (u8, u32, u32, u64, u64, u64, u64) {
        (
            self.curve as u8,
            self.min.to_bits(),
            self.scale.to_bits(),
            self.from.to_bits(),
            self.delta.to_bits(),
            self.offset.to_bits(),
            self.span.to_bits(),
        )
    }
    fn same_value(&self, other: &Self) -> bool {
        self.curve == other.curve
            && self.min.to_bits() == other.min.to_bits()
            && self.scale.to_bits() == other.scale.to_bits()
            && self.from.to_bits() == other.from.to_bits()
            && self.delta.to_bits() == other.delta.to_bits()
            && self.offset.to_bits() == other.offset.to_bits()
            && self.span.to_bits() == other.span.to_bits()
    }
}

#[derive(Clone, Copy)]
struct PowerEntry {
    key: u64,
    value: f32,
}
/// Pure memoization for the control-only replay. Keys contain both complete
/// f32 inputs; misses use the ordinary powf, with no approximation. This is
/// not sequenced or DSP history and is safe across edits and requests.
pub(crate) struct ChaseValues {
    powers: Box<[PowerEntry]>,
    pending: Box<[f32]>,
    pending_bits: [u64; TARGET_KEYS / 64],
}
impl ChaseValues {
    pub fn try_new() -> Result<Self, i32> {
        Ok(Self {
            powers: crate::memory::filled(4096, PowerEntry { key: 0, value: 0. })?,
            pending: crate::memory::filled(TARGET_KEYS, f32::NAN)?,
            pending_bits: [0; TARGET_KEYS / 64],
        })
    }
    fn pow(&mut self, base: f32, exponent: f32) -> f32 {
        let a = base.to_bits();
        let b = exponent.to_bits();
        let key = ((a as u64) << 32) | b as u64;
        let index = ((a.rotate_left(13) ^ b).wrapping_mul(0x9e3779b9) >> 20) as usize;
        let entry = &mut self.powers[index];
        if entry.key != key {
            *entry = PowerEntry {
                key,
                value: base.powf(exponent),
            };
        }
        entry.value
    }
}

#[derive(Clone, Copy)]
struct LaneEvaluation {
    lane: PlayingLane,
    first: usize,
    end: usize,
}
impl LaneEvaluation {
    const EMPTY: Self = Self {
        lane: PlayingLane::EMPTY,
        first: 0,
        end: 0,
    };
}

#[derive(Clone, Copy)]
struct LaneWrites {
    inserts: [u64; c::CHANNELS],
    globals: u64,
    channels: u64,
    rates: u64,
    parameters: [u32; c::CHANNELS],
}
impl LaneWrites {
    const EMPTY: Self = Self {
        inserts: [0; c::CHANNELS],
        globals: 0,
        channels: 0,
        rates: 0,
        parameters: [0; c::CHANNELS],
    };
    fn insert(&mut self, id: usize) {
        if id >= INSERT_KEY {
            self.inserts[(id - INSERT_KEY) / 64] |= 1 << ((id - INSERT_KEY) % 64);
        } else if id < 64 {
            self.globals |= 1 << id;
        } else {
            let ch = (id - 64) / 32;
            let index = (id - 64) % 32;
            self.channels |= 1u64 << ch;
            self.parameters[ch] |= 1 << index;
            if index == c::channel::LFO_RATE {
                self.rates |= 1u64 << ch;
            }
        }
    }
}

pub struct Params {
    sr: f32,
    pub insert_kinds: [[u32; 4]; c::CHANNELS],
    pub inserts: Box<[[[Param; 15]; 4]]>,
    pub insert_values: Box<[[[f32; 15]; 4]]>,
    pub insert_channels: u64,
    pub(crate) insert_slots: [u8; c::CHANNELS],
    pub(crate) insert_awake: u64,
    pub(crate) insert_refresh: u64,
    insert_dirty: [u64; c::CHANNELS],
    insert_moving: [u64; c::CHANNELS],
    version: u16,
    validate_insert_lanes: bool,
    pub(crate) modern_controls: bool,
    channel_count: usize,
    instrument_count: usize,
    pub(crate) control_dirty: u64,
    pub(crate) global_dirty: u64,
    pub(crate) touched_channels: u64,
    pub(crate) rate_dirty: u64,
    pub(crate) control_params: [u32; c::CHANNELS],
    pub global: [Param; 64],
    pub channel: [[Param; 32]; c::CHANNELS],
    pub slides: [f32; c::CHANNELS],
    slide_factors: [f32; 31],
    command_targets: [u16; 26],
    command_values: [[f32; 256]; 26],
    target_masks: Box<[u128]>,
    song_targets: [u16; c::MAX_SONG_LANES],
    song_armed: [bool; c::MAX_SONG_LANES],
    lane_targets: [u16; c::MAX_AUTOMATION_LANES],
    lane_armed: [bool; c::MAX_AUTOMATION_LANES],
    playing: [PlayingLane; c::MAX_SONG_LANES + c::MAX_AUTOMATION_LANES],
    same_value_masks: [u128; c::MAX_SONG_LANES + c::MAX_AUTOMATION_LANES],
    playing_mask: u128,
    evaluations: [LaneEvaluation; 128],
    evaluation_targets: [usize; 128],
    moving_writes: LaneWrites,
    evaluation_writes: LaneWrites,
    moving_count: usize,
    evaluation_count: usize,
    plan_dirty: bool,
    present_mask: u128,
    row_start: u64,
    row_frames: f64,
}
impl Params {
    #[cfg(test)]
    pub(crate) fn assert_control_eq(&self, other: &Self) {
        for (a, b) in self
            .global
            .iter()
            .chain(self.channel.iter().flatten())
            .zip(other.global.iter().chain(other.channel.iter().flatten()))
        {
            assert_eq!(
                [
                    a.base.to_bits(),
                    a.seq.to_bits(),
                    a.live.to_bits(),
                    a.target.to_bits()
                ],
                [
                    b.base.to_bits(),
                    b.seq.to_bits(),
                    b.live.to_bits(),
                    b.target.to_bits()
                ]
            );
        }
        assert_eq!(
            self.slides.map(f32::to_bits),
            other.slides.map(f32::to_bits)
        );
        assert_eq!(self.song_targets, other.song_targets);
        assert_eq!(self.song_armed, other.song_armed);
        assert_eq!(self.lane_targets, other.lane_targets);
        assert_eq!(self.lane_armed, other.lane_armed);
        assert_eq!(self.playing_mask, other.playing_mask);
        assert_eq!(self.same_value_masks, other.same_value_masks);
        assert_eq!(self.row_frames.to_bits(), other.row_frames.to_bits());
        for (a, b) in self.playing.iter().zip(&other.playing) {
            assert_eq!(a.target, b.target);
            assert!(a.curve == b.curve);
            assert_eq!(
                [a.min.to_bits(), a.scale.to_bits()],
                [b.min.to_bits(), b.scale.to_bits()]
            );
            assert_eq!(
                [
                    a.from.to_bits(),
                    a.delta.to_bits(),
                    a.offset.to_bits(),
                    a.span.to_bits()
                ],
                [
                    b.from.to_bits(),
                    b.delta.to_bits(),
                    b.offset.to_bits(),
                    b.span.to_bits()
                ]
            );
        }
    }
    pub fn new(song: &crate::song::Song, sr: f32) -> Self {
        Self::try_new(song, sr).expect("parameter allocation")
    }
    pub fn try_new(song: &crate::song::Song, sr: f32) -> Result<Self, i32> {
        let mut p = Self {
            sr,
            insert_kinds: [[0; 4]; c::CHANNELS],
            inserts: crate::memory::filled(c::CHANNELS, [[Param::default(); 15]; 4])?,
            insert_values: crate::memory::filled(c::CHANNELS, [[0.; 15]; 4])?,
            insert_channels: 0,
            insert_slots: [0; c::CHANNELS],
            insert_awake: 0,
            insert_refresh: 0,
            insert_dirty: [0; c::CHANNELS],
            insert_moving: [0; c::CHANNELS],
            version: song.version,
            validate_insert_lanes: false,
            modern_controls: Self::song_uses_modern_controls(song),
            channel_count: song.channel_count,
            instrument_count: song.instrument_count,
            control_dirty: u64::MAX,
            global_dirty: u64::MAX,
            touched_channels: (1 << c::FIXED_LAYOUT_CHANNELS) - 1,
            rate_dirty: u64::MAX,
            control_params: [u32::MAX; c::CHANNELS],
            global: [Param::default(); 64],
            channel: [[Param::default(); 32]; c::CHANNELS],
            slides: [1.; c::CHANNELS],
            slide_factors: std::array::from_fn(|i| 2f32.powf((i as f32 - 15.) / 48.)),
            command_targets: [c::blob::LANE_UNUSED; 26],
            command_values: [[0.; 256]; 26],
            target_masks: crate::memory::filled(TARGET_KEYS, 0)?,
            song_targets: [c::blob::LANE_UNUSED; c::MAX_SONG_LANES],
            song_armed: [false; c::MAX_SONG_LANES],
            lane_targets: [c::blob::LANE_UNUSED; c::MAX_AUTOMATION_LANES],
            lane_armed: [false; c::MAX_AUTOMATION_LANES],
            playing: [PlayingLane::EMPTY; c::MAX_SONG_LANES + c::MAX_AUTOMATION_LANES],
            same_value_masks: SLOT_MASKS,
            playing_mask: 0,
            evaluations: [LaneEvaluation::EMPTY; 128],
            evaluation_targets: [0; 128],
            moving_writes: LaneWrites::EMPTY,
            evaluation_writes: LaneWrites::EMPTY,
            moving_count: 0,
            evaluation_count: 0,
            plan_dirty: true,
            present_mask: 0,
            row_start: 0,
            row_frames: 1.,
        };
        for s in c::global::SPECS {
            p.global[s.index].setup(s, song.global[s.index], sr);
        }
        for ch in 0..c::CHANNELS {
            for s in c::channel::SPECS {
                p.channel[ch][s.index].setup(s, song.channels[ch][s.index], sr);
            }
        }
        for ch in c::FIXED_LAYOUT_CHANNELS..c::CHANNELS {
            if c::channel::SPECS
                .iter()
                .any(|spec| song.channels[ch][spec.index].to_bits() != spec.default.to_bits())
            {
                p.touched_channels |= 1 << ch;
            }
        }
        // The command-byte domain and curves are immutable. Evaluate exactly
        // the same f32 expressions once at init, including cutoff powers.
        for command in c::COMMANDS {
            if command.kind == c::CommandKind::Set {
                if let Some((scope, index)) = command.target {
                    let slot = (command.letter - b'A') as usize;
                    let (target, spec) = match scope {
                        c::Scope::Global => (index, &c::global::SPECS[index]),
                        c::Scope::Channel => (64 + index, &c::channel::SPECS[index]),
                    };
                    p.command_targets[slot] = target as u16;
                    p.command_values[slot] = std::array::from_fn(|x| command_value(spec, x as u8));
                }
            }
        }
        p.load_inserts(song, true);
        Ok(p)
    }
    // Conservative feature use: a possible step-lane target keeps the full
    // path available for the whole song. Live edits latch it until replace.
    fn song_uses_modern_controls(song: &crate::song::Song) -> bool {
        song.channels[..song.channel_count]
            .iter()
            .any(|p| p[c::channel::LFO_SHAPE] >= 3. || p[c::channel::WIDTH_TOP_HZ] != 20000.)
            || (song.version >= 17
                && song.lanes[..song.patterns]
                    .iter()
                    .flatten()
                    .map(|l| l.target)
                    .chain(song.song_lanes.iter().map(|l| l.target))
                    .any(|id| {
                        c::param_id::decode_channel_param_id(id as u32).is_some_and(|(_, i, _)| {
                            i == c::channel::LFO_SHAPE as u32
                                || i == c::channel::WIDTH_TOP_HZ as u32
                        })
                    }))
    }
    pub fn load(&mut self, song: &crate::song::Song, replace: bool) {
        self.modern_controls =
            (!replace && self.modern_controls) || Self::song_uses_modern_controls(song);
        // Same-count edits only touch addressable controls. A replacement also
        // resets every removed strip; all other capacity slots are unreachable
        // and already default-initialized (or will be overwritten on expansion).
        let extent = song
            .channel_count
            .max(c::FIXED_LAYOUT_CHANNELS)
            .max(if replace { self.channel_count } else { 0 });
        self.load_inserts(song, replace);
        self.version = song.version;
        self.channel_count = song.channel_count;
        self.instrument_count = song.instrument_count;
        self.invalidate_touched();
        for s in c::global::SPECS {
            if replace || self.global[s.index].base != song.global[s.index] {
                self.cancel_target(s.index as u16);
            }
            Self::base(&mut self.global[s.index], song.global[s.index], replace);
        }
        for ch in 0..extent {
            if self.touched_channels & (1 << ch) == 0 {
                if c::channel::SPECS
                    .iter()
                    .all(|s| song.channels[ch][s.index].to_bits() == s.default.to_bits())
                {
                    continue;
                }
                self.touched_channels |= 1 << ch;
                self.control_dirty |= 1 << ch;
                self.rate_dirty |= 1 << ch;
                self.control_params[ch] = u32::MAX;
            }
            for s in c::channel::SPECS {
                if replace || self.channel[ch][s.index].base != song.channels[ch][s.index] {
                    self.cancel_target((64 + ch * 32 + s.index) as u16);
                }
                Self::base(
                    &mut self.channel[ch][s.index],
                    song.channels[ch][s.index],
                    replace,
                );
            }
        }
        if replace {
            self.reset_slides();
        }
    }
    fn spec(&self, id: u16) -> Option<&'static ParamSpec> {
        if let Some((ch, slot, i)) = c::param_id::decode_insert_param_id(id as u32) {
            crate::song::insert_spec(self.insert_kinds[ch as usize][slot as usize], i as usize)
        } else {
            lane_spec(id)
        }
    }
    fn load_inserts(&mut self, song: &crate::song::Song, replace: bool) {
        if replace {
            self.validate_insert_lanes = false;
        }
        self.insert_channels = 0;
        self.insert_slots.fill(0);
        for ch in 0..c::CHANNELS {
            for slot in 0..4 {
                let record = song.inserts[ch][slot];
                let type_changed = record.kind != self.insert_kinds[ch][slot];
                self.validate_insert_lanes |= !replace && type_changed;
                let reset = replace || type_changed;
                if reset {
                    for i in 0..15 {
                        self.cancel_target((INSERT_KEY + ch * 64 + slot * 16 + i) as u16);
                    }
                    self.inserts[ch][slot].fill(Param::default());
                    self.insert_values[ch][slot].fill(0.);
                    self.insert_dirty[ch] &= !(0xffff << (slot * 16));
                    self.insert_moving[ch] &= !(0xffff << (slot * 16));
                }
                self.insert_kinds[ch][slot] = record.kind;
                if let Some(specs) = c::insert_specs(record.kind) {
                    self.insert_channels |= 1 << ch;
                    self.insert_slots[ch] |= 1 << slot;
                    for spec in specs {
                        let i = spec.index;
                        if reset {
                            self.inserts[ch][slot][i].setup(spec, record.p[i], self.sr);
                        } else {
                            if self.inserts[ch][slot][i].base != record.p[i] {
                                self.cancel_target((INSERT_KEY + ch * 64 + slot * 16 + i) as u16);
                            }
                            Self::base(&mut self.inserts[ch][slot][i], record.p[i], false);
                        }
                        self.insert_values[ch][slot][i] = self.inserts[ch][slot][i].value;
                        self.insert_dirty[ch] |= 1 << (slot * 16 + i);
                    }
                }
            }
        }
        self.touched_channels |= self.insert_channels;
        self.insert_awake = self.insert_channels;
        self.insert_refresh &= self.insert_channels;
    }
    /// Return the parameters visited this sample, including the final settling
    /// tick. Slot clocks can sleep only when neither parameters nor fades move.
    pub(crate) fn tick_insert_channel(&mut self, ch: usize) -> u64 {
        let changed = std::mem::take(&mut self.insert_dirty[ch])
            | std::mem::take(&mut self.insert_moving[ch]);
        let mut mask = changed;
        while mask != 0 {
            let bit = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            let p = &mut self.inserts[ch][bit / 16][bit % 16];
            p.tick();
            self.insert_values[ch][bit / 16][bit % 16] = p.value;
            if !p.is_stationary() {
                self.insert_moving[ch] |= 1 << bit;
            }
        }
        if self.insert_moving[ch] == 0 {
            self.insert_awake &= !(1 << ch);
        }
        if changed != 0 {
            self.insert_refresh |= 1 << ch;
        }
        changed
    }
    fn reset_insert_controls(&mut self, settle: bool) {
        self.insert_awake |= self.insert_channels;
        let mut channels = self.insert_channels;
        while channels != 0 {
            let ch = channels.trailing_zeros() as usize;
            channels &= channels - 1;
            for slot in 0..4 {
                if let Some(specs) = c::insert_specs(self.insert_kinds[ch][slot]) {
                    for spec in specs {
                        let p = &mut self.inserts[ch][slot][spec.index];
                        if !settle {
                            p.seq = f32::NAN;
                        }
                        p.resolve();
                        if settle {
                            p.value = p.target;
                        }
                        self.insert_values[ch][slot][spec.index] = p.value;
                        self.insert_dirty[ch] |= 1 << (slot * 16 + spec.index);
                    }
                }
            }
        }
    }
    fn base(p: &mut Param, v: f32, replace: bool) {
        if replace || p.base != v {
            p.seq = f32::NAN;
        }
        if replace {
            p.live = f32::NAN;
            p.value = v;
        }
        p.base = v;
        p.resolve();
    }
    fn invalidate_touched(&mut self) {
        self.global_dirty = u64::MAX;
        self.control_dirty |= self.touched_channels;
        self.rate_dirty |= self.touched_channels;
        let mut channels = self.touched_channels;
        while channels != 0 {
            let ch = channels.trailing_zeros() as usize;
            channels &= channels - 1;
            self.control_params[ch] = u32::MAX;
        }
    }
    pub fn reset_sequence(&mut self) {
        self.reset_insert_controls(false);
        self.invalidate_touched();
        self.cancel_lanes();
        for p in &mut self.global {
            p.seq = f32::NAN;
            p.resolve();
        }
        let mut channels = self.touched_channels;
        while channels != 0 {
            let ch = channels.trailing_zeros() as usize;
            channels &= channels - 1;
            for p in &mut self.channel[ch] {
                p.seq = f32::NAN;
                p.resolve();
            }
        }
        self.reset_slides();
    }
    pub fn settle(&mut self) {
        self.reset_insert_controls(true);
        self.invalidate_touched();
        for p in &mut self.global {
            p.resolve();
            p.value = p.target;
        }
        let mut channels = self.touched_channels;
        while channels != 0 {
            let ch = channels.trailing_zeros() as usize;
            channels &= channels - 1;
            for p in &mut self.channel[ch] {
                p.resolve();
                p.value = p.target;
            }
        }
    }
    pub fn cancel_lanes(&mut self) {
        self.cancel_pattern_lanes();
        self.cancel_song_lanes();
    }
    pub fn cancel_pattern_lanes(&mut self) {
        self.lane_armed.fill(false);
        self.update_playing_mask();
    }
    pub fn cancel_song_lanes(&mut self) {
        self.song_armed.fill(false);
        self.update_playing_mask();
    }
    fn cancel_target(&mut self, target: u16) {
        // Both scopes are disarmed together, so cancelling this target cannot
        // unmask a song lane. Only these bits can change; avoid rebuilding all
        // scope/target intersections for every effect command.
        let mask = self.target_masks[target as usize];
        let mut pending = mask;
        while pending != 0 {
            let i = pending.trailing_zeros() as usize;
            pending &= pending - 1;
            if i < c::MAX_SONG_LANES {
                self.song_armed[i] = false;
            } else {
                self.lane_armed[i - c::MAX_SONG_LANES] = false;
            }
        }
        if self.playing_mask & mask != 0 {
            self.playing_mask &= !mask;
            self.plan_dirty = true;
        }
    }
    pub fn begin_lanes(&mut self, row: &Row) {
        self.begin_row_lanes(row, true);
    }
    pub(crate) fn begin_chase_lanes(&mut self, row: &Row) {
        self.begin_row_lanes(row, false);
    }
    fn begin_row_lanes(&mut self, row: &Row, group_values: bool) {
        let next_present =
            row.song_lane_mask as u128 | ((row.lane_mask as u128) << c::MAX_SONG_LANES);
        let same_layout = next_present == self.present_mask
            && row
                .song_lanes
                .iter()
                .zip(&self.song_targets)
                .all(|(lane, &target)| lane.target == target)
            && row
                .lanes
                .iter()
                .zip(&self.lane_targets)
                .all(|(lane, &target)| lane.target == target);
        if !same_layout {
            let mut previous = self.present_mask;
            while previous != 0 {
                let i = previous.trailing_zeros() as usize;
                previous &= previous - 1;
                self.target_masks[self.playing[i].target] = 0;
                if next_present & SLOT_MASKS[i] == 0 {
                    self.playing[i] = PlayingLane::EMPTY;
                    self.same_value_masks[i] = SLOT_MASKS[i];
                }
            }
        }
        Self::begin_scope(
            &row.song_lanes,
            row.song_lane_mask,
            self.present_mask as u64,
            &mut self.song_targets,
            &mut self.song_armed,
            &mut self.slides,
            same_layout,
        );
        Self::begin_scope(
            &row.lanes,
            row.lane_mask,
            (self.present_mask >> c::MAX_SONG_LANES) as u64,
            &mut self.lane_targets,
            &mut self.lane_armed,
            &mut self.slides,
            same_layout,
        );
        self.present_mask =
            row.song_lane_mask as u128 | ((row.lane_mask as u128) << c::MAX_SONG_LANES);
        let mut present = self.present_mask;
        while present != 0 {
            let i = present.trailing_zeros() as usize;
            present &= present - 1;
            let (lane, position) = if i < c::MAX_SONG_LANES {
                (&row.song_lanes[i], row.song_position)
            } else {
                (&row.lanes[i - c::MAX_SONG_LANES], row.row)
            };
            if !same_layout {
                self.target_masks[target_key(lane.target).unwrap()] |= SLOT_MASKS[i];
            }
            if group_values {
                self.playing[i] = PlayingLane::with_spec(lane, position, self.spec(lane.target));
            } else {
                // Replay reads only normalised values. DSP conversion fields
                // are rebuilt by begin_lanes before audio can observe them.
                let playing = &mut self.playing[i];
                let linear = lane.has_value
                    && lane.interp == c::blob::INTERP_LINEAR
                    && lane.end_row > lane.start_row;
                if !same_layout {
                    playing.target = target_key(lane.target).unwrap();
                }
                playing.from = lane.from as f64;
                playing.delta = (lane.to - lane.from) as f64;
                playing.offset = if linear {
                    (position - lane.start_row) as f64
                } else {
                    0.
                };
                playing.span = if linear {
                    (lane.end_row - lane.start_row) as f64
                } else {
                    0.
                };
            }
        }
        // Linked channel ramps often have identical arithmetic. Evaluate each
        // distinct value once per sample, then apply it to its active targets.
        // Bit comparisons preserve signed zeros and never approximate ramps.
        if group_values {
            let mut indices = [0usize; c::MAX_SONG_LANES + c::MAX_AUTOMATION_LANES];
            let mut count = 0;
            let mut present = self.present_mask;
            while present != 0 {
                let i = present.trailing_zeros() as usize;
                present &= present - 1;
                self.same_value_masks[i] = SLOT_MASKS[i];
                indices[count] = i;
                count += 1;
            }
            // Exact bit keys, sorted only for present records. Grouping has no
            // influence on the ascending-slot evaluation order below.
            indices[..count].sort_unstable_by_key(|&i| self.playing[i].key());
            let mut first = 0;
            while first < count {
                let mut end = first + 1;
                let mut mask = SLOT_MASKS[indices[first]];
                while end < count
                    && self.playing[indices[first]].same_value(&self.playing[indices[end]])
                {
                    mask |= SLOT_MASKS[indices[end]];
                    end += 1;
                }
                for &i in &indices[first..end] {
                    self.same_value_masks[i] = mask;
                }
                first = end;
            }
        }
        self.row_start = row.frame_at(0.);
        self.row_frames = ((row.start + row.length).ceil() as u64 - row.start.ceil() as u64) as f64;
        // A queued row may predate a live slot edit. Its obsolete lane cannot
        // address a new type (or accidentally become global parameter zero).
        // Freshly decoded rows already have valid targets. Only a live type
        // edit can make a queued row obsolete; retain validation until replace.
        let mut present = if self.validate_insert_lanes {
            self.present_mask
        } else {
            0
        };
        while present != 0 {
            let i = present.trailing_zeros() as usize;
            present &= present - 1;
            let target = if i < 64 {
                self.song_targets[i]
            } else {
                self.lane_targets[i - 64]
            };
            if target >= 8192 && target != c::blob::LANE_UNUSED && self.spec(target).is_none() {
                if i < 64 {
                    self.song_armed[i] = false;
                } else {
                    self.lane_armed[i - 64] = false;
                }
            }
        }
        self.update_playing_mask();
    }
    fn update_playing_mask(&mut self) {
        self.plan_dirty = true;
        let mut patterns = 0u128;
        let mut mask = (self.present_mask >> c::MAX_SONG_LANES) as u64;
        while mask != 0 {
            let i = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            if self.lane_armed[i] {
                patterns |= SLOT_MASKS[c::MAX_SONG_LANES + i];
            }
        }
        self.playing_mask = patterns;
        let mut mask = self.present_mask as u64;
        while mask != 0 {
            let i = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            if self.song_armed[i] && self.target_masks[self.playing[i].target] & patterns == 0 {
                self.playing_mask |= SLOT_MASKS[i];
            }
        }
    }
    fn begin_scope<const N: usize>(
        lanes: &[LaneSegment; N],
        mut present: u64,
        mut old: u64,
        targets: &mut [u16; N],
        armed: &mut [bool; N],
        slides: &mut [f32; c::CHANNELS],
        same_layout: bool,
    ) {
        if same_layout {
            while present != 0 {
                let i = present.trailing_zeros() as usize;
                present &= present - 1;
                let lane = &lanes[i];
                armed[i] = lane.explicit || (lane.has_value && armed[i]);
                if lane.explicit {
                    if let Some((ch, CUTOFF_INDEX, _)) =
                        c::param_id::decode_channel_param_id(lane.target as u32)
                    {
                        slides[ch as usize] = 1.;
                    }
                }
            }
            return;
        }
        // Continuation belongs to (scope, target), including slot compaction.
        let mut previous = [0u64; TARGET_KEYS / 64];
        while old != 0 {
            let i = old.trailing_zeros() as usize;
            old &= old - 1;
            let key = target_key(targets[i]).unwrap();
            if armed[i] {
                previous[key / 64] |= 1 << (key % 64);
            }
            targets[i] = c::blob::LANE_UNUSED;
            armed[i] = false;
        }
        while present != 0 {
            let i = present.trailing_zeros() as usize;
            present &= present - 1;
            let lane = &lanes[i];
            let key = target_key(lane.target).unwrap();
            armed[i] = lane.has_value && previous[key / 64] & (1 << (key % 64)) != 0;
            targets[i] = lane.target;
            if lane.explicit {
                armed[i] = true;
                if let Some((ch, CUTOFF_INDEX, _)) =
                    c::param_id::decode_channel_param_id(lane.target as u32)
                {
                    slides[ch as usize] = 1.;
                }
            }
        }
    }
    pub fn sample_lanes(&mut self, _row: &Row, frame: u64) {
        self.sample_values(frame);
    }
    /// Prefix replay has no DSP reader. Retain the final normalised value per
    /// target, and convert only before a slide reads it or the callback returns.
    /// Disappearing/disarmed lanes keep their last write; later writes replace
    /// pending values just as they replace seq in ordinary playback.
    pub(crate) fn defer_chase_lanes(&mut self, frame: u64, cache: &mut ChaseValues) {
        let fraction = (frame - self.row_start) as f64 / self.row_frames;
        let mut mask = self.playing_mask;
        while mask != 0 {
            let lane = &self.playing[mask.trailing_zeros() as usize];
            mask &= mask - 1;
            cache.pending[lane.target] = lane.normalized(fraction);
            cache.pending_bits[lane.target / 64] |= 1u64 << (lane.target % 64);
        }
    }
    fn flush_chase_target(&mut self, target: usize, cache: &mut ChaseValues) {
        let n = cache.pending[target];
        if n.is_nan() {
            return;
        }
        cache.pending[target] = f32::NAN;
        let Some(spec) = self.spec(key_id(target)) else {
            return;
        };
        let value = if spec.curve == Curve::Exp {
            spec.min * cache.pow(spec.max / spec.min, n)
        } else {
            lane_value(spec, n)
        };
        if target >= INSERT_KEY {
            self.insert_dirty[(target - INSERT_KEY) / 64] |= 1 << ((target - INSERT_KEY) % 64);
            self.insert_awake |= 1 << ((target - INSERT_KEY) / 64);
        } else if target >= 64 {
            self.touched_channels |= 1u64 << ((target - 64) / 32);
            self.control_dirty |= 1u64 << ((target - 64) / 32);
            self.control_params[(target - 64) / 32] |= 1 << ((target - 64) % 32);
            if (target - 64) % 32 == c::channel::LFO_RATE {
                self.rate_dirty |= 1 << ((target - 64) / 32);
            }
        }
        let p = if target < 64 {
            self.global_dirty |= 1 << target;
            &mut self.global[target]
        } else {
            if target >= INSERT_KEY {
                let k = target - INSERT_KEY;
                &mut self.inserts[k / 64][(k % 64) / 16][k % 16]
            } else {
                &mut self.channel[(target - 64) / 32][(target - 64) % 32]
            }
        };
        p.seq = value;
        p.resolve();
    }
    pub(crate) fn flush_chase_lanes(&mut self, cache: &mut ChaseValues) {
        for word in 0..cache.pending_bits.len() {
            let mut mask = std::mem::take(&mut cache.pending_bits[word]);
            while mask != 0 {
                let bit = mask.trailing_zeros() as usize;
                mask &= mask - 1;
                self.flush_chase_target(word * 64 + bit, cache);
            }
        }
    }
    pub(crate) fn chase_command(&mut self, ch: usize, cmd: u8, x: u8, cache: &mut ChaseValues) {
        if cmd == b'L' {
            let target = 64 + ch * 32 + c::channel::CUTOFF;
            let active = self.target_masks[target] & self.playing_mask;
            if active != 0 {
                // L reads the row-start cutoff before cancelling its lanes.
                let lane = &self.playing[active.trailing_zeros() as usize];
                cache.pending[target] = lane.normalized(0.);
                cache.pending_bits[target / 64] |= 1u64 << (target % 64);
            }
            self.flush_chase_target(target, cache);
        } else if cmd.is_ascii_uppercase() {
            let target = self.command_targets[(cmd - b'A') as usize];
            if target != c::blob::LANE_UNUSED {
                let target = target as usize + if target >= 64 { ch * 32 } else { 0 };
                cache.pending[target] = f32::NAN;
            }
        }
        self.command(ch, cmd, x);
    }
    // Compile the u128 scope/group masks only when arming changes. In wasm,
    // variable u128 shifts otherwise call compiler helpers for every sample.
    // Static groups are applied once; live release still sees their stored seq.
    fn prepare_evaluations(&mut self) {
        let mut count = 0;
        let mut target_count = 0;
        let mut writes = LaneWrites::EMPTY;
        for moving in [true, false] {
            let mut mask = self.playing_mask;
            while mask != 0 {
                let index = mask.trailing_zeros() as usize;
                let lane = self.playing[index];
                let mut targets = mask & self.same_value_masks[index];
                mask &= !targets;
                if (lane.span > 0. && lane.delta != 0.) != moving {
                    continue;
                }
                let first = target_count;
                while targets != 0 {
                    let index = targets.trailing_zeros() as usize;
                    targets &= targets - 1;
                    self.evaluation_targets[target_count] = self.playing[index].target;
                    writes.insert(self.playing[index].target);
                    target_count += 1;
                }
                self.evaluations[count] = LaneEvaluation {
                    lane,
                    first,
                    end: target_count,
                };
                count += 1;
            }
            if moving {
                self.moving_count = count;
                self.moving_writes = writes;
            }
        }
        self.evaluation_count = count;
        self.evaluation_writes = writes;
    }
    #[inline(always)]
    fn sample_values(&mut self, frame: u64) {
        if self.insert_channels == 0 {
            self.sample_values_inner::<false>(frame);
        } else {
            self.sample_values_inner::<true>(frame);
        }
    }
    #[inline(always)]
    fn sample_values_inner<const INSERTS: bool>(&mut self, frame: u64) {
        let (count, writes) = if self.plan_dirty {
            self.prepare_evaluations();
            self.plan_dirty = false;
            (self.evaluation_count, &self.evaluation_writes)
        } else {
            (self.moving_count, &self.moving_writes)
        };
        if count == 0 {
            return;
        }
        // Arming determines these sets. Apply their union once per channel,
        // preserving the same dirty bits without repeated variable shifts for
        // every lane target in every sample.
        if INSERTS {
            let mut channels = self.insert_channels;
            while channels != 0 {
                let ch = channels.trailing_zeros() as usize;
                channels &= channels - 1;
                self.insert_dirty[ch] |= writes.inserts[ch];
                if writes.inserts[ch] != 0 {
                    self.insert_awake |= 1 << ch;
                }
            }
        }
        self.global_dirty |= writes.globals;
        self.touched_channels |= writes.channels;
        self.control_dirty |= writes.channels;
        self.rate_dirty |= writes.rates;
        let mut channels = writes.channels;
        while channels != 0 {
            let ch = channels.trailing_zeros() as usize;
            channels &= channels - 1;
            self.control_params[ch] |= writes.parameters[ch];
        }
        let fraction = (frame - self.row_start) as f64 / self.row_frames;
        for group in &self.evaluations[..count] {
            let value = group.lane.value(fraction);
            for &id in &self.evaluation_targets[group.first..group.end] {
                let p = if id < 64 {
                    &mut self.global[id]
                } else {
                    if INSERTS && id >= INSERT_KEY {
                        let k = id - INSERT_KEY;
                        &mut self.inserts[k / 64][(k % 64) / 16][k % 16]
                    } else {
                        &mut self.channel[(id - 64) / 32][(id - 64) % 32]
                    }
                };
                p.seq = value;
                p.target = if p.live.is_finite() { p.live } else { value };
            }
        }
    }
    #[cfg(feature = "bench-internals")]
    pub(crate) fn bench_lane_counts(&self) -> u32 {
        let mut mask = self.playing_mask;
        let mut exp = 0;
        while mask != 0 {
            let i = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            if self.playing[i].curve == Curve::Exp {
                exp += 1;
            }
        }
        self.playing_mask.count_ones() | (exp << 8)
    }
    pub fn set_live(&mut self, id: u32, mut v: f32) -> bool {
        if v.is_infinite() {
            return false;
        }
        if id == c::global::DUCK_SOURCE as u32 && v.is_finite() {
            if self.version < 15 {
                v = v.round().clamp(0., 16.);
                if v == 16. {
                    v = 64.;
                }
            } else {
                v = v.round().clamp(0., 64.);
                if v != 64. && v >= self.channel_count as f32 {
                    return false;
                }
            }
        }
        if let Some((ch, slot, i)) = c::param_id::decode_insert_param_id(id) {
            let (ch, slot, i) = (ch as usize, slot as usize, i as usize);
            if self.version < 17 || ch >= self.channel_count {
                return false;
            }
            let Some(spec) = crate::song::insert_spec(self.insert_kinds[ch][slot], i) else {
                return false;
            };
            let p = &mut self.inserts[ch][slot][i];
            p.live = if v.is_nan() {
                f32::NAN
            } else if matches!(spec.curve, Curve::Enum | Curve::Toggle) {
                v.round().clamp(spec.min, spec.max)
            } else {
                v.clamp(spec.min, spec.max)
            };
            p.resolve();
            self.insert_dirty[ch] |= 1 << (slot * 16 + i);
            self.insert_awake |= 1 << ch;
            return true;
        }
        if self.version <= 16
            && c::param_id::decode_channel_param_id(id)
                .is_some_and(|(_, i, _)| i == c::channel::LFO_SHAPE as u32)
            && v.is_finite()
        {
            v = v.clamp(0., 2.);
        }
        let mut dirty = 0;
        let pair = if id < 64 {
            lane_spec(id as u16).map(|s| (&mut self.global[id as usize], s))
        } else if let Some((ch, i, since)) = c::param_id::decode_channel_param_id(id) {
            if since > self.version || ch as usize >= self.channel_count {
                return false;
            }
            let (ch, i) = (ch as usize, i as usize);
            if i == c::channel::DEFAULT_INSTRUMENT && v.is_finite() {
                let maximum = if self.version < c::blob::VARIABLE_INSTRUMENTS_SINCE {
                    c::FIXED_LAYOUT_INSTRUMENT_SLOTS
                } else {
                    c::INSTRUMENT_SLOTS
                };
                v = v.round().clamp(1., maximum as f32);
                if v > self.instrument_count as f32 {
                    return false;
                }
            }
            dirty = 1u64 << ch;
            lane_spec(id as u16)
                .filter(|s| s.since <= self.version)
                .map(|s| (&mut self.channel[ch][i], s))
        } else {
            None
        };
        if let Some((p, s)) = pair {
            if v.is_nan() {
                p.live = f32::NAN;
            } else if v.is_finite() {
                p.live = if matches!(s.curve, Curve::Enum | Curve::Toggle) {
                    v.round().clamp(s.min, s.max)
                } else {
                    v.clamp(s.min, s.max)
                };
            }
            p.resolve();
            if id >= 64
                && ((s.index == c::channel::LFO_SHAPE && p.target >= 3.)
                    || (s.index == c::channel::WIDTH_TOP_HZ && p.target != 20000.))
            {
                self.modern_controls = true;
            }
            if id < 64 {
                self.global_dirty |= 1 << id;
            }
            self.touched_channels |= dirty;
            self.control_dirty |= dirty;
            if s.index == c::channel::LFO_RATE {
                self.rate_dirty |= dirty;
            }
            if dirty != 0 {
                self.control_params[dirty.trailing_zeros() as usize] |= 1 << s.index;
            }
            return true;
        }
        false
    }
    pub fn command(&mut self, ch: usize, cmd: u8, x: u8) {
        // Scheduling-only effects and empty cells do not write a control.
        // Moving controls already retain their own per-sample dirty masks.
        if cmd != b'L'
            && (!cmd.is_ascii_uppercase()
                || self.command_targets[(cmd - b'A') as usize] == c::blob::LANE_UNUSED)
        {
            return;
        }
        self.touched_channels |= 1u64 << ch;
        self.control_dirty |= 1u64 << ch;
        self.control_params[ch] = u32::MAX;
        if cmd == b'L' {
            self.cancel_target((64 + ch * 32 + c::channel::CUTOFF) as u16);
            self.slides[ch] = self.slide_factors[(15 + (x >> 4) - (x & 15)) as usize];
            return;
        }
        if cmd == b'C' {
            self.slides[ch] = 1.;
        }
        if !cmd.is_ascii_uppercase() {
            return;
        }
        let slot = (cmd - b'A') as usize;
        let target = self.command_targets[slot];
        if target == c::blob::LANE_UNUSED {
            return;
        }
        let target = target as usize + if target >= 64 { ch * 32 } else { 0 };
        self.cancel_target(target as u16);
        if target >= INSERT_KEY {
            self.insert_dirty[(target - INSERT_KEY) / 64] |= 1 << ((target - INSERT_KEY) % 64);
            self.insert_awake |= 1 << ((target - INSERT_KEY) / 64);
        } else if target >= 64 {
            self.touched_channels |= 1u64 << ((target - 64) / 32);
            self.control_dirty |= 1u64 << ((target - 64) / 32);
            self.control_params[(target - 64) / 32] |= 1 << ((target - 64) % 32);
            if (target - 64) % 32 == c::channel::LFO_RATE {
                self.rate_dirty |= 1 << ((target - 64) / 32);
            }
        }
        let p = if target < 64 {
            self.global_dirty |= 1 << target;
            &mut self.global[target]
        } else {
            &mut self.channel[ch][(target - 64) % 32]
        };
        p.seq = self.command_values[slot][x as usize];
        p.resolve();
    }
    fn reset_slides(&mut self) {
        let mut channels = self.touched_channels;
        while channels != 0 {
            let ch = channels.trailing_zeros() as usize;
            channels &= channels - 1;
            self.slides[ch] = 1.;
        }
    }
    pub(crate) fn has_slides(&self) -> bool {
        let mut channels = self.touched_channels
            & (u64::MAX >> (64 - self.channel_count.max(c::FIXED_LAYOUT_CHANNELS)));
        while channels != 0 {
            let ch = channels.trailing_zeros() as usize;
            channels &= channels - 1;
            if self.slides[ch] != 1. {
                return true;
            }
        }
        false
    }
    pub fn slide_tick(&mut self) {
        let mut channels = self.touched_channels
            & (u64::MAX >> (64 - self.channel_count.max(c::FIXED_LAYOUT_CHANNELS)));
        while channels != 0 {
            let ch = channels.trailing_zeros() as usize;
            channels &= channels - 1;
            if self.slides[ch] != 1. {
                self.touched_channels |= 1u64 << ch;
                self.control_dirty |= 1u64 << ch;
                self.control_params[ch] |= 1 << c::channel::CUTOFF;
                let p = &mut self.channel[ch][c::channel::CUTOFF];
                p.seq = (if p.seq.is_finite() { p.seq } else { p.base } * self.slides[ch])
                    .clamp(30., 18000.);
                p.resolve();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replay_power_cache_is_bit_exact_through_hits_collisions_and_new_curves() {
        let mut cache = ChaseValues::try_new().unwrap();
        for pass in 0..2 {
            for i in 0..65535u32 {
                let n = i as f32 / 65534.;
                for base in [600f32, 1000., 2., 3600.] {
                    let input = if pass == 0 { n } else { 1. - n };
                    assert_eq!(cache.pow(base, input).to_bits(), base.powf(input).to_bits());
                    assert_eq!(cache.pow(base, input).to_bits(), base.powf(input).to_bits());
                }
            }
        }
    }

    #[test]
    fn cached_commands_and_slides_match_original_f32_arithmetic() {
        let mut params = Params::new(&crate::song::Song::default(), 48000.);
        for command in c::COMMANDS {
            for x in 0..=255 {
                params.command(15, command.letter, x);
                if command.letter == b'L' {
                    assert_eq!(
                        params.slides[15].to_bits(),
                        2f32.powf(((x >> 4) as f32 - (x & 15) as f32) / 48.)
                            .to_bits()
                    );
                } else if command.kind == c::CommandKind::Set {
                    if let Some((scope, index)) = command.target {
                        let (param, spec) = match scope {
                            c::Scope::Global => (&params.global[index], &c::global::SPECS[index]),
                            c::Scope::Channel => {
                                (&params.channel[15][index], &c::channel::SPECS[index])
                            }
                        };
                        assert_eq!(param.seq.to_bits(), command_value(spec, x).to_bits());
                    }
                }
            }
        }
    }

    #[test]
    fn prepared_modulation_and_smoothing_match_original_bit_for_bit() {
        fn original_advance(p: &mut Param, target: f32) {
            let next = p.value + (p.alpha * (target - p.value)).clamp(-p.slew, p.slew);
            p.value = if p.settle
                && (next == p.value || (target - next).abs() < 1e-7 * target.abs().max(1.))
            {
                target
            } else {
                next
            };
        }
        for spec in c::global::SPECS.iter().chain(c::channel::SPECS) {
            for sr in [22050., 48000., 192000.] {
                let mut actual = Param::default();
                actual.setup(spec, spec.default, sr);
                let mut reference = actual;
                for frame in 0..4096 {
                    let target = denormalize(spec, (frame % 257) as f32 / 256.);
                    actual.target = target;
                    let offset = (frame % 129) as f32 / 64. - 1.;
                    actual.modulate(spec, offset);
                    original_advance(
                        &mut reference,
                        denormalize(spec, (normalize(spec, target) + offset).clamp(0., 1.)),
                    );
                    assert_eq!(
                        actual.value.to_bits(),
                        reference.value.to_bits(),
                        "{}, sr={sr}, frame={frame}",
                        spec.key
                    );
                }
                for value in [0., -0., spec.min, spec.max] {
                    for target in [0., -0., spec.min, spec.max] {
                        actual.value = value;
                        reference.value = value;
                        actual.advance(target);
                        original_advance(&mut reference, target);
                        assert_eq!(actual.value.to_bits(), reference.value.to_bits());
                    }
                }
            }
        }
    }

    #[test]
    fn prepared_lanes_match_original_segment_arithmetic_bit_for_bit() {
        for target in 0..768 {
            let Some(spec) = lane_spec(target) else {
                continue;
            };
            for (from, to) in [(0, 65534), (65534, 0), (12345, 12346), (32767, 32767)] {
                for interp in [c::blob::INTERP_STEP, c::blob::INTERP_LINEAR] {
                    for span in [0, 1, 3, 64, 8191] {
                        let segment = LaneSegment {
                            target,
                            interp,
                            explicit: true,
                            has_value: true,
                            start_row: 0,
                            end_row: span,
                            from: from as f32 / c::blob::POINT_MAX as f32,
                            to: to as f32 / c::blob::POINT_MAX as f32,
                        };
                        for position in [0, span / 2, span.saturating_sub(1)] {
                            let playing = PlayingLane::new(&segment, position);
                            for frame in [0, 1, 17, 127, 2999, 6000] {
                                let fraction = frame as f64 / 6001.;
                                assert_eq!(
                                    playing.value(fraction).to_bits(),
                                    lane_value(spec, segment.value(position, fraction)).to_bits(),
                                    "target {target}, endpoints {from}/{to}, interp {interp}, span {span}, position {position}, frame {frame}"
                                );
                            }
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn grouped_lanes_match_two_scope_evaluation_through_mask_and_live_changes() {
        use crate::song::{Song, SongLane, SongPoint};
        let mut song = Song::default();
        for i in 0..8 {
            song.song_lanes[i] = SongLane {
                target: (258 + 32 * i) as u16,
                interp: c::blob::INTERP_LINEAR,
                count: 2,
                offset: i * 2,
            };
            let start = i * 2;
            song.song_points[start] = SongPoint {
                position: 0,
                value: 12345,
            };
            song.song_points[start + 1] = SongPoint {
                position: 8,
                value: 54321,
            };
            let lane = &mut song.lanes[0][i];
            lane.target = (258 + 32 * (i + 4)) as u16;
            lane.interp = c::blob::INTERP_LINEAR;
            lane.points[0] = 54321;
            lane.points[8] = 12345;
        }
        let mut actual = Params::new(&song, 48000.);
        let mut reference = Params::new(&song, 48000.);
        let mut start = 0.;
        for variant in 0..16 {
            for i in 0..8 {
                song.song_lanes[i].interp = if variant / 4 == 1 { 0 } else { 1 };
                song.lanes[0][i].interp = song.song_lanes[i].interp;
                song.song_points[i * 2 + 1].value = if variant / 4 == 2 { 12345 } else { 54321 };
                song.lanes[0][i].points[8] = if variant / 4 == 2 { 54321 } else { 12345 };
            }
            // Split and rejoin groups, including a one-quantum difference that
            // must never be treated as an approximate match.
            song.song_points[3].value = if variant % 4 == 1 {
                54320
            } else {
                song.song_points[3].value
            };
            // Re-enter the explicit row after cancellation to re-arm both
            // scopes and rebuild their groups with the edited endpoint.
            let row = Row::new(
                &song,
                48000.,
                0,
                if variant / 4 == 3 { 9 } else { 0 },
                0,
                start,
            );
            actual.begin_lanes(&row);
            reference.begin_lanes(&row);
            let first = start.ceil() as u64;
            let end = (start + row.length).ceil() as u64;
            for frame in first..end {
                for params in [&mut actual, &mut reference] {
                    match frame - first {
                        17 => {
                            params.set_live(258, 1234.);
                        }
                        29 => {
                            params.set_live(258, f32::NAN);
                        }
                        37 => params.command(1, b'C', 80),
                        53 => params.cancel_pattern_lanes(),
                        71 => params.cancel_song_lanes(),
                        _ => {}
                    }
                }
                actual.sample_lanes(&row, frame);
                // The original two-scope evaluator is the differential oracle:
                // calculate even masked song values, then overwrite by pattern.
                let fraction = (frame - first) as f64 / (end - first) as f64;
                for (lanes, armed, position) in [
                    (&row.song_lanes[..], reference.song_armed, row.song_position),
                    (&row.lanes[..], reference.lane_armed, row.row),
                ] {
                    for (lane, armed) in lanes.iter().zip(armed) {
                        if armed {
                            let id = lane.target as usize - 256;
                            let p = &mut reference.channel[id / 32][id % 32];
                            p.seq = lane_value(
                                lane_spec(lane.target).unwrap(),
                                lane.value(position, fraction),
                            );
                            p.resolve();
                        }
                    }
                }
                for (a, b) in actual
                    .channel
                    .iter()
                    .flatten()
                    .zip(reference.channel.iter().flatten())
                {
                    assert_eq!(a.seq.to_bits(), b.seq.to_bits(), "frame {frame}");
                    assert_eq!(a.target.to_bits(), b.target.to_bits(), "frame {frame}");
                }
            }
            start += row.length;
        }
    }

    #[test]
    fn mute_ramps_at_five_ms_slope_including_mid_ramp_retargeting() {
        let spec = &c::channel::SPECS[c::channel::MUTE];
        for sr in [22050., 48000., 192000.] {
            let mut p = Param::default();
            p.setup(spec, 0., sr);
            let duration = (spec.smooth_ms * sr / 1000.).ceil() as usize;
            let max_step = 1000. / (spec.smooth_ms * sr);
            for (target, frames) in [
                (1., duration / 2),
                (0., duration),
                (1., duration + 1),
                (0., duration + 1),
            ] {
                p.live = target;
                p.resolve();
                let start = p.value;
                for _ in 0..frames {
                    let previous = p.value;
                    p.tick();
                    assert!((p.value - previous).abs() <= max_step + 1e-7);
                    assert!((0. ..=1.).contains(&p.value));
                    assert!((p.value - target).abs() <= (previous - target).abs());
                }
                assert!((p.value - start).abs() > 0.1);
                if frames >= duration {
                    assert!((p.value - target).abs() < 1e-5);
                }
            }
        }
    }

    #[test]
    fn other_toggles_and_enums_still_change_immediately() {
        for spec in c::global::SPECS.iter().chain(c::channel::SPECS) {
            if matches!(spec.curve, Curve::Toggle | Curve::Enum) && spec.key != "mute" {
                let mut p = Param::default();
                p.setup(spec, spec.min, 48000.);
                p.live = spec.max;
                p.resolve();
                p.tick();
                assert_eq!(p.value, spec.max, "{}", spec.key);
            }
        }
    }
}
