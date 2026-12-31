//! Fixed first-fit sample storage and latched, stereo Hermite playback.
use crate::{
    contract::{self as c, err, inst_sampler as p},
    song::Instrument,
};

#[derive(Clone, Copy, Default)]
pub struct Slot {
    pub offset: usize,
    pub frames: usize,
    pub channels: usize,
    pub rate: f32,
    pub generation: u64,
    written: usize,
    pub ready: bool,
}
impl Slot {
    fn len(self) -> usize {
        self.frames * self.channels
    }
}
pub struct Samples {
    data: Box<[f32]>,
    pub slots: [Slot; c::SAMPLE_SLOTS],
    index: [usize; c::SAMPLE_SLOTS],
    len: usize,
    used: usize,
    ready_bits: [u32; 2],
}
impl Samples {
    pub fn new(capacity: usize) -> Result<Self, i32> {
        if capacity > c::MAX_SAMPLE_POOL_FLOATS {
            return Err(err::BAD_SAMPLE_POOL_SIZE);
        }
        Ok(Self {
            data: crate::memory::filled(capacity, 0.)?,
            slots: [Slot::default(); 64],
            index: [0; 64],
            len: 0,
            used: 0,
            ready_bits: [0; 2],
        })
    }
    pub fn capacity(&self) -> usize {
        self.data.len()
    }
    pub fn used(&self) -> usize {
        self.used
    }
    /// Read-only pointer for identity tests; the ABI never exposes pool memory.
    pub fn as_ptr(&self) -> *const f32 {
        self.data.as_ptr()
    }
    pub fn ready_bits(&self) -> [u32; 2] {
        self.ready_bits
    }
    pub fn plan(&self, slot: u32, frames: u32, channels: u32, rate: f32) -> Result<Slot, i32> {
        if slot >= 64
            || frames == 0
            || !(1..=2).contains(&channels)
            || !rate.is_finite()
            || !(c::MIN_SAMPLE_RATE as f32..=c::MAX_SAMPLE_RATE as f32).contains(&rate)
        {
            return Err(err::BAD_SAMPLE);
        }
        let len = frames.checked_mul(channels).ok_or(err::BAD_SAMPLE)? as usize;
        let mut offset = 0;
        for &i in &self.index[..self.len] {
            if i == slot as usize {
                continue;
            }
            let s = self.slots[i];
            if len <= s.offset - offset {
                break;
            }
            offset = s.offset + s.len();
        }
        if len > self.data.len() - offset {
            return Err(err::SAMPLE_POOL_FULL);
        }
        Ok(Slot {
            offset,
            frames: frames as usize,
            channels: channels as usize,
            rate,
            generation: self.slots[slot as usize].generation.wrapping_add(1),
            ..Slot::default()
        })
    }
    pub fn free(&mut self, slot: usize) {
        self.used -= self.slots[slot].len();
        self.ready_bits[slot / 32] &= !(1 << (slot % 32));
        if let Some(i) = self.index[..self.len].iter().position(|&s| s == slot) {
            self.index.copy_within(i + 1..self.len, i);
            self.len -= 1;
        }
        let generation = self.slots[slot].generation.wrapping_add(1);
        self.slots[slot] = Slot {
            generation,
            ..Slot::default()
        };
    }
    pub fn reserve(&mut self, slot: usize, value: Slot) {
        self.free(slot);
        let i = self.index[..self.len].partition_point(|&s| self.slots[s].offset < value.offset);
        self.index.copy_within(i..self.len, i + 1);
        self.index[i] = slot;
        self.len += 1;
        self.slots[slot] = value;
        self.used += value.len();
    }
    pub fn write(&mut self, slot: u32, offset: u32, count: u32, upload: &[u8]) -> i32 {
        let Some(s) = self.slots.get_mut(slot as usize) else {
            return err::BAD_SAMPLE;
        };
        if s.frames == 0 || s.ready {
            return err::BAD_SAMPLE_STATE;
        }
        let count = count as usize;
        if count == 0
            || count > c::MAX_SAMPLE_UPLOAD_FLOATS
            || offset as usize != s.written
            || count > s.len() - s.written
            || count > upload.len() / 4
        {
            return err::BAD_SAMPLE_RANGE;
        }
        let values = || {
            upload[..count * 4]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|b| f32::from_le_bytes(*b))
        };
        if values().any(|v| !v.is_finite()) {
            return err::NON_FINITE_SAMPLE;
        }
        for (dst, v) in self.data[s.offset + s.written..][..count]
            .iter_mut()
            .zip(values())
        {
            *dst = v;
        }
        s.written += count;
        err::OK
    }
    pub fn commit(&mut self, slot: u32) -> i32 {
        let Some(s) = self.slots.get_mut(slot as usize) else {
            return err::BAD_SAMPLE;
        };
        if s.frames == 0 || s.ready || s.written != s.len() {
            return err::BAD_SAMPLE_STATE;
        }
        s.ready = true;
        self.ready_bits[slot as usize / 32] |= 1 << (slot % 32);
        err::OK
    }
}

#[derive(Clone, Copy, Default)]
// Position increases in playback order. Reverse maps oriented frame i to b-1-i;
// stereo channels use the same phase, region and loop mapping for every tap.
pub struct Playback {
    pub slot: usize,
    pub generation: u64,
    a: i64,
    b: i64,
    lo: f64,
    hi: f64,
    cross: f64,
    mode: u32,
    reverse: bool,
    looped: bool,
    pos: f64,
    increment: f64,
    /// Frames in the beat that it is fitted to, or 0 when it is not.
    beat: f64,
    varying_rate: bool,
    age: u64,
    /// The age it started at: 0, or later when a chase restores it part of the way through.
    from: u64,
    duration: f64,
    fade: f64,
}
impl Playback {
    pub fn new(samples: &Samples, inst: Instrument, note: u8, sr: f32, beat: f64) -> Option<Self> {
        let v = inst.p;
        let slot = v[p::SAMPLE] as usize;
        let s = samples.slots.get(slot)?;
        if !s.ready || v[p::START] >= v[p::END] {
            return None;
        }
        let mut a = (v[p::START] as f64 * s.frames as f64).floor() as i64;
        let mut b = (v[p::END] as f64 * s.frames as f64).floor() as i64;
        let mode = v[p::LOOP] as u32;
        let slices = v[p::SLICES] as i64;
        if slices > 0 {
            let k = note as i64 - v[p::ROOT_NOTE] as i64;
            if k < 0 || k >= slices {
                return None;
            }
            let len = b - a;
            b = a + (k + 1) * len / slices;
            a += k * len / slices;
        }
        if a >= b {
            return None;
        }
        let reverse = v[p::REVERSE] != 0.;
        // Loop points are fractions of the sample, or of each slice.
        let (from, frames) = if slices > 0 {
            (a, b - a)
        } else {
            (0, s.frames as i64)
        };
        let point = |x: f32| (from + (x as f64 * frames as f64).floor() as i64).clamp(a, b);
        let (la, lb) = (point(v[p::LOOP_START]), point(v[p::LOOP_END]));
        if mode != 0 && lb - la < 2 {
            return None;
        }
        let (lo, hi) = if reverse {
            ((b - lb) as f64, (b - la) as f64)
        } else {
            ((la - a) as f64, (lb - a) as f64)
        };
        // Crossfade is specified in source seconds; quantize to whole frames.
        let cross = if mode == 1 {
            (v[p::LOOP_CROSSFADE] as f64 * s.rate as f64)
                .round()
                .min(((hi - lo) / 2.).floor())
        } else {
            0.
        };
        let length = (b - a) as f64;
        let period = match mode {
            1 => hi - lo - cross,
            2 => 2. * (hi - lo - 1.),
            _ => length,
        };
        let sync = v[p::SYNC_BEATS] > 0.;
        let duration = v[p::SYNC_BEATS] as f64 * beat / slices.max(1) as f64;
        let increment = if sync {
            period / duration
        } else {
            let pitch = v[p::TUNE] as f64
                + if slices == 0 && v[p::TRACK] != 0. {
                    note as f64 - v[p::ROOT_NOTE] as f64
                } else {
                    0.
                };
            s.rate as f64 / sr as f64 * 2f64.powf(pitch / 12.)
        };
        let duration = if mode == 0 {
            if sync {
                duration
            } else {
                length / increment
            }
        } else {
            f64::INFINITY
        };
        Some(Self {
            slot,
            generation: s.generation,
            a,
            b,
            lo,
            hi,
            cross,
            mode,
            reverse,
            looped: sync || lo == 0.,
            pos: if sync && mode != 0 { lo + cross } else { 0. },
            increment,
            beat: if sync { beat } else { 0. },
            varying_rate: false,
            age: 0,
            from: 0,
            duration,
            fade: (sr as f64 * 0.001).min(duration / 2.).max(1.),
        })
    }
    /// Play on at a new tempo from here, if it is fitted to beats.
    pub(crate) fn follow(&mut self, beat: f64) {
        if self.beat > 0. && self.beat != beat {
            self.increment *= self.beat / beat;
            self.beat = beat;
            // From now on the position says when it ends, not the age.
            self.varying_rate = true;
        }
    }
    /// Move to where `frames` of playback would have brought it, without pitch modulation.
    /// It fades in from there. None when it would have ended by then.
    pub(crate) fn skip(mut self, frames: u64) -> Option<Self> {
        if frames as f64 >= self.duration {
            return None;
        }
        let pos = self.pos + frames as f64 * self.increment;
        self.pos = pos;
        if self.mode == 1 && pos >= self.hi {
            self.looped = true;
            self.pos =
                self.lo + self.cross + (pos - self.hi).rem_euclid(self.hi - self.lo - self.cross);
        } else if self.mode == 2 && pos >= self.lo {
            let period = 2. * (self.hi - self.lo - 1.);
            self.looped |= pos >= self.lo + period;
            self.pos = self.lo + (pos - self.lo).rem_euclid(period);
        }
        self.age = frames;
        self.from = frames;
        Some(self)
    }
    fn read(&self, samples: &Samples, pos: f64, side: usize, looping: bool) -> f32 {
        let s = samples.slots[self.slot];
        let tap = |i: i64| {
            // The first pass into an unsynced loop still follows the intro.
            // Only later cycles wrap/mirror taps below the loop start.
            let oriented = if looping && (self.looped || i as f64 >= self.lo) {
                if (i as f64) >= self.lo && (i as f64) < self.hi {
                    // Interior integer taps need neither wrapping nor mirroring.
                    // Avoid eight f64 remainders per stereo Hermite sample.
                    i as f64
                } else if self.mode == 2 {
                    let span = self.hi - self.lo - 1.;
                    let phase = (i as f64 - self.lo).rem_euclid(2. * span);
                    self.lo
                        + if phase <= span {
                            phase
                        } else {
                            2. * span - phase
                        }
                } else {
                    self.lo + (i as f64 - self.lo).rem_euclid(self.hi - self.lo)
                }
            } else {
                (i as f64).clamp(0., (self.b - self.a - 1) as f64)
            } as i64;
            let frame = if self.reverse {
                self.b - 1 - oriented
            } else {
                self.a + oriented
            };
            samples.data[s.offset + frame as usize * s.channels + side.min(s.channels - 1)]
        };
        let i = pos.floor() as i64;
        let t = (pos - i as f64) as f32;
        let (a, b, c, d) = (tap(i - 1), tap(i), tap(i + 1), tap(i + 2));
        b + 0.5 * t * (c - a + t * (2. * a - 5. * b + 4. * c - d + t * (3. * (b - c) + d - a)))
    }
    pub fn next(&mut self, samples: &Samples) -> Option<[f32; 2]> {
        self.next_pitched(samples, 1.)
    }
    pub fn next_pitched(&mut self, samples: &Samples, ratio: f32) -> Option<[f32; 2]> {
        self.varying_rate |= ratio != 1.;
        let increment = if ratio == 1. {
            self.increment
        } else {
            self.increment * ratio as f64
        };
        let finished = if self.varying_rate {
            self.mode == 0 && self.pos >= (self.b - self.a) as f64
        } else {
            self.age as f64 >= self.duration
        };
        let s = samples.slots[self.slot];
        if !s.ready || s.generation != self.generation || finished {
            return None;
        }
        // Unsynced loops can have an intro before the loop. Synced loops start
        // after the overlap, so their first cycle already has the final period.
        let looping = self.mode != 0 && self.pos >= self.lo;
        let remaining = if self.varying_rate && self.mode == 0 {
            ((self.b - self.a) as f64 - self.pos) / increment
        } else {
            self.duration - self.age as f64
        };
        let gain = (((self.age - self.from + 1) as f64 / self.fade).min(1.)
            * (remaining / self.fade).min(1.)) as f32;
        let mut out = [0.; 2];
        for (side, value) in out.iter_mut().enumerate() {
            let mut x = self.read(samples, self.pos, side, looping);
            if self.mode == 1 && self.cross > 0. && self.pos >= self.hi - self.cross {
                let t = (self.pos - (self.hi - self.cross)) / self.cross;
                x = x * (1. - t) as f32
                    + self.read(
                        samples,
                        self.lo + self.pos - (self.hi - self.cross),
                        side,
                        true,
                    ) * t as f32;
            }
            *value = x * gain;
        }
        self.age += 1;
        self.pos += increment;
        if self.mode == 0 && !self.varying_rate {
            self.pos = self.age as f64 * self.increment;
        } else if self.mode == 1 && self.pos >= self.hi {
            self.looped = true;
            self.pos = self.lo
                + self.cross
                + (self.pos - self.hi).rem_euclid(self.hi - self.lo - self.cross);
        } else if self.mode == 2 && self.pos >= self.lo {
            let period = 2. * (self.hi - self.lo - 1.);
            self.looped |= self.pos >= self.lo + period;
            self.pos = self.lo + (self.pos - self.lo).rem_euclid(period);
        }
        Some(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(frames: usize, channels: usize) -> Samples {
        let mut pool = Samples::new(frames * channels + 8).unwrap();
        let slot = pool
            .plan(0, frames as u32, channels as u32, 48000.)
            .unwrap();
        pool.reserve(0, slot);
        pool.slots[0].ready = true;
        // Poison neighbouring allocations: every interpolation tap must stay inside.
        pool.data.fill(1e20);
        for i in 0..frames {
            for ch in 0..channels {
                pool.data[i * channels + ch] =
                    (i as f32 * 0.37).sin() * if ch == 0 { 1. } else { -0.3 };
            }
        }
        pool
    }
    fn playback(pool: &Samples, inst: Instrument) -> Playback {
        Playback::new(pool, inst, 60, 48000., 24000.).unwrap()
    }
    #[test]
    fn hermite_matches_independent_polynomial_and_stereo() {
        let pool = fixture(16, 2);
        let mut inst = Instrument::new(7);
        inst.p[p::START] = 0.25;
        inst.p[p::END] = 0.75;
        let mut voice = playback(&pool, inst);
        for reverse in [false, true] {
            voice.reverse = reverse;
            for n in 0..80 {
                let pos = n as f64 / 10.;
                let i = pos.floor() as i64;
                let t = (pos - i as f64) as f32;
                let y: [f32; 4] = std::array::from_fn(|k| {
                    let j = (i + k as i64 - 1).clamp(0, 7);
                    pool.data[(if reverse { 11 - j } else { 4 + j }) as usize * 2]
                });
                let m0 = (y[2] - y[0]) / 2.;
                let m1 = (y[3] - y[1]) / 2.;
                let expected = (2. * t * t * t - 3. * t * t + 1.) * y[1]
                    + (t * t * t - 2. * t * t + t) * m0
                    + (-2. * t * t * t + 3. * t * t) * y[2]
                    + (t * t * t - t * t) * m1;
                let actual = voice.read(&pool, pos, 0, false);
                assert!((actual - expected).abs() < 1e-6);
                assert!((voice.read(&pool, pos, 1, false) + actual * 0.3).abs() < 1e-6);
            }
        }
    }
    #[test]
    fn unsynced_loop_intro_matches_unwrapped_hermite_at_entry() {
        let pool = fixture(256, 2);
        for mode in [1., 2.] {
            for reverse in [0., 1.] {
                let mut inst = Instrument::new(7);
                inst.p[p::LOOP] = mode;
                inst.p[p::LOOP_START] = 0.25;
                inst.p[p::LOOP_END] = 0.75;
                inst.p[p::LOOP_CROSSFADE] = 0.;
                inst.p[p::REVERSE] = reverse;
                inst.p[p::TUNE] = -12.;
                let mut v = playback(&pool, inst);
                assert_eq!(v.pos, 0.);
                assert_eq!(v.increment, 0.5);
                while v.pos <= v.lo + 1. {
                    let pos = v.pos;
                    let actual = v.next(&pool).unwrap();
                    if pos < v.lo - 1. {
                        continue;
                    }
                    let i = pos.floor() as usize;
                    let t = (pos - i as f64) as f32;
                    for (side, value) in actual.into_iter().enumerate() {
                        let y: [f32; 4] = std::array::from_fn(|k| {
                            let frame = i + k - 1;
                            let frame = if reverse == 1. { 255 - frame } else { frame };
                            pool.data[frame * 2 + side]
                        });
                        let m0 = (y[2] - y[0]) / 2.;
                        let m1 = (y[3] - y[1]) / 2.;
                        let expected = (2. * t * t * t - 3. * t * t + 1.) * y[1]
                            + (t * t * t - 2. * t * t + t) * m0
                            + (-2. * t * t * t + 3. * t * t) * y[2]
                            + (t * t * t - t * t) * m1;
                        assert!(
                            (value - expected).abs() < 1e-6,
                            "mode={mode}, reverse={reverse}, pos={pos}, side={side}: {value} != {expected}"
                        );
                    }
                }
                let first_cycle_end = if mode == 1. {
                    v.hi
                } else {
                    v.lo + 2. * (v.hi - v.lo - 1.)
                };
                while v.age < (first_cycle_end / v.increment) as u64 {
                    assert!(!v.looped);
                    v.next(&pool);
                }
                assert!(v.looped);
                assert_eq!(v.pos, v.lo);
                // Once the intro has finished, match a loop that wraps every tap.
                inst.p[p::SYNC_BEATS] = 1.;
                let reference = playback(&pool, inst);
                for _ in 0..4 {
                    let expected =
                        std::array::from_fn(|side| reference.read(&pool, v.pos, side, true));
                    assert_eq!(v.next(&pool).unwrap(), expected);
                }
            }
        }
    }
    #[test]
    fn tiny_regions_boundaries_reverse_and_slices() {
        for n in [1, 2, 3, 63, 64, 65] {
            let pool = fixture(n, 1);
            for reverse in [0., 1.] {
                let mut inst = Instrument::new(7);
                inst.p[p::REVERSE] = reverse;
                let mut v = playback(&pool, inst);
                assert_eq!(
                    v.read(&pool, 0., 0, false),
                    pool.data[if reverse == 1. { n - 1 } else { 0 }]
                );
                for _ in 0..n {
                    assert!(v
                        .next(&pool)
                        .unwrap()
                        .iter()
                        .all(|x| x.is_finite() && x.abs() < 2.));
                }
                assert!(v.next(&pool).is_none());
                inst.p[p::START] = 1.;
                assert!(Playback::new(&pool, inst, 60, 48000., 24000.).is_none());
            }
            let mut inst = Instrument::new(7);
            inst.p[p::SLICES] = 64.;
            for k in 0..64 {
                let result = Playback::new(&pool, inst, 60 + k, 48000., 24000.);
                let a = k as usize * n / 64;
                let b = (k as usize + 1) * n / 64;
                assert_eq!(result.is_some(), a < b);
                if let Some(v) = result {
                    assert_eq!((v.a, v.b), (a as i64, b as i64));
                }
            }
            assert!(Playback::new(&pool, inst, 59, 48000., 24000.).is_none());
            assert!(Playback::new(&pool, inst, 124, 48000., 24000.).is_none());
        }
    }
    #[test]
    fn rates_sync_durations_and_slice_durations() {
        let pool = fixture(101, 1);
        for bpm in [40., 97., 120., 240.] {
            for sr in [22050., 48000., 192000.] {
                for slices in [0, 3, 64] {
                    let mut inst = Instrument::new(7);
                    inst.p[p::SYNC_BEATS] = 0.125;
                    inst.p[p::SLICES] = slices as f32;
                    inst.p[p::TUNE] = 24.;
                    let beat = sr as f64 * 60. / bpm;
                    let mut v = Playback::new(&pool, inst, 60, sr, beat).unwrap();
                    let expected = (0.125 * beat / slices.max(1) as f64).ceil() as usize;
                    for _ in 0..expected {
                        assert!(v.next(&pool).is_some());
                    }
                    assert!(v.next(&pool).is_none());
                }
            }
        }
        let mut inst = Instrument::new(7);
        inst.p[p::TUNE] = 12.;
        let v = Playback::new(&pool, inst, 72, 96000., 1.).unwrap();
        assert_eq!(v.increment, 2.);
        inst.p[p::TRACK] = 0.;
        let v = Playback::new(&pool, inst, 72, 96000., 1.).unwrap();
        assert_eq!(v.increment, 1.);
    }
    #[test]
    fn slices_loop_inside_themselves() {
        let pool = fixture(1000, 1);
        for (from, to) in [(0., 1.), (0.25, 0.75)] {
            for (mode, reverse) in [(1., 0.), (2., 0.), (1., 1.), (2., 1.)] {
                for k in 0..4 {
                    let mut inst = Instrument::new(7);
                    inst.p[p::SLICES] = 4.;
                    inst.p[p::LOOP] = mode;
                    inst.p[p::REVERSE] = reverse;
                    inst.p[p::LOOP_START] = from;
                    inst.p[p::LOOP_END] = to;
                    inst.p[p::LOOP_CROSSFADE] = 0.;
                    let mut v = Playback::new(&pool, inst, 60 + k, 48000., 1.).unwrap();
                    assert_eq!((v.a, v.b), (k as i64 * 250, (k as i64 + 1) * 250));
                    let size = (250. * to as f64).floor() - (250. * from as f64).floor();
                    assert_eq!(v.hi - v.lo, size);
                    for _ in 0..3000 {
                        assert!(v.next(&pool).is_some());
                        assert!(v.pos >= 0. && v.pos < v.lo + 2. * size);
                    }
                }
            }
        }
    }
    #[test]
    fn a_new_tempo_changes_what_is_left_of_a_fitted_sample() {
        let pool = fixture(4000, 1);
        for slices in [0., 2.] {
            let mut inst = Instrument::new(7);
            inst.p[p::SYNC_BEATS] = 4.;
            inst.p[p::SLICES] = slices;
            let whole = 4. * 6000. / (slices as f64).max(1.);
            let mut v = Playback::new(&pool, inst, 60, 48000., 6000.).unwrap();
            v.follow(6000.);
            assert!(!v.varying_rate, "the same tempo changes nothing");
            for _ in 0..(whole / 4.) as usize {
                v.next(&pool).unwrap();
            }
            // A quarter has played. The rest takes twice as long at half the tempo.
            v.follow(12000.);
            let left = std::iter::from_fn(|| v.next(&pool)).count() as f64;
            assert!(
                (left - whole * 1.5).abs() <= 1.,
                "{left} of {}",
                whole * 1.5
            );
        }
        let mut free = playback(&pool, Instrument::new(7));
        let before = free.increment;
        free.follow(1.);
        assert_eq!((free.increment, free.varying_rate), (before, false));
    }
    #[test]
    fn loop_mapping_large_increments_and_crossfade_periods() {
        let pool = fixture(8, 1);
        for reverse in [0., 1.] {
            for mode in [1., 2.] {
                for cross in [0., 2. / 48000., 0.05] {
                    let mut inst = Instrument::new(7);
                    inst.p[p::LOOP] = mode;
                    inst.p[p::REVERSE] = reverse;
                    inst.p[p::LOOP_CROSSFADE] = cross;
                    let mut v = playback(&pool, inst);
                    for i in -40i64..40 {
                        let j = if mode == 1. {
                            i.rem_euclid(8)
                        } else {
                            let j = i.rem_euclid(14);
                            j.min(14 - j)
                        };
                        let j = if reverse == 1. { 7 - j } else { j };
                        assert_eq!(v.read(&pool, i as f64, 0, true), pool.data[j as usize]);
                    }
                    v.increment = 10000.125;
                    for _ in 0..500 {
                        assert!(v
                            .next(&pool)
                            .unwrap()
                            .iter()
                            .all(|x| x.is_finite() && x.abs() < 2.));
                    }
                    inst.p[p::SYNC_BEATS] = 1.;
                    let mut v = Playback::new(&pool, inst, 60, 48000., 128.).unwrap();
                    assert_eq!(v.pos, v.lo + v.cross);
                    // Power-of-two output period gives exact arithmetic for this fixture.
                    for _ in 0..128 {
                        v.next(&pool);
                    }
                    let mut a = v;
                    for _ in 0..128 {
                        v.next(&pool);
                    }
                    for _ in 0..256 {
                        assert_eq!(a.next(&pool), v.next(&pool));
                    }
                }
            }
        }
        let mut inst = Instrument::new(7);
        inst.p[p::LOOP] = 1.;
        inst.p[p::END] = 0.125;
        assert!(Playback::new(&pool, inst, 60, 48000., 24000.).is_none());
        inst.p[p::END] = 0.25;
        assert!(Playback::new(&pool, inst, 60, 48000., 24000.).is_some());
        inst.p[p::SLICES] = 2.;
        assert!(Playback::new(&pool, inst, 60, 48000., 24000.).is_none());
    }
    #[test]
    fn overlap_is_linear_continuous_and_capped() {
        let mut pool = fixture(8, 1);
        for i in 0..8 {
            pool.data[i] = i as f32;
        }
        let mut inst = Instrument::new(7);
        inst.p[p::LOOP] = 1.;
        inst.p[p::LOOP_CROSSFADE] = 0.05;
        let mut v = playback(&pool, inst);
        assert_eq!(v.cross, 4.);
        v.age = 100;
        v.pos = 6.;
        v.increment = 0.;
        assert_eq!(v.next(&pool).unwrap(), [4., 4.]); // .5 * frame6 + .5 * frame2
        v.pos = 8. - 1e-8;
        let before = v.next(&pool).unwrap();
        v.pos = 4.;
        let after = v.next(&pool).unwrap();
        assert!((before[0] - after[0]).abs() < 1e-6);
    }
    #[test]
    fn allocator_matches_independent_occupancy_map_and_all_64_slots() {
        let mut pool = Samples::new(129).unwrap();
        for slot in 0..64 {
            let value = pool.plan(slot, 1, 1, 48000.).unwrap();
            pool.reserve(slot as usize, value);
            assert_eq!(pool.write(slot, 0, 1, &[0; 4]), 0);
            assert_eq!(pool.commit(slot), 0);
        }
        assert_eq!(pool.ready_bits(), [u32::MAX; 2]);
        let mut rng = crate::dsp::Rng::new(123);
        for _ in 0..2000 {
            let slot = rng.next_u32() % 64;
            if rng.next_u32().is_multiple_of(4) {
                pool.free(slot as usize);
                continue;
            }
            let n = 1 + (rng.next_u32() % 12) as usize;
            let mut occupied = [false; 129];
            for (i, s) in pool.slots.iter().enumerate() {
                if i != slot as usize {
                    occupied[s.offset..s.offset + s.len()].fill(true);
                }
            }
            let expected =
                (0..=129 - n).find(|&offset| occupied[offset..offset + n].iter().all(|x| !*x));
            let old = pool.slots[slot as usize];
            match (pool.plan(slot, n as u32, 1, 48000.), expected) {
                (Ok(value), Some(offset)) => {
                    assert_eq!(value.offset, offset);
                    pool.reserve(slot as usize, value);
                }
                (Err(err::SAMPLE_POOL_FULL), None) => {
                    assert_eq!(pool.slots[slot as usize].generation, old.generation);
                }
                _ => panic!("allocator disagrees with occupancy map"),
            }
            assert_eq!(pool.used(), pool.slots.iter().map(|s| s.len()).sum());
            assert!(pool.used() <= 129);
        }
    }
    #[test]
    fn subregion_loops_never_read_outside_markers_and_generation_blocks_reuse() {
        let mut pool = fixture(16, 2);
        for i in 0..16 {
            if !(6..11).contains(&i) {
                pool.data[i * 2] = 1e20;
                pool.data[i * 2 + 1] = 1e20;
            }
        }
        for mode in [1., 2.] {
            for reverse in [0., 1.] {
                let mut inst = Instrument::new(7);
                inst.p[p::START] = 0.25;
                inst.p[p::END] = 0.875;
                inst.p[p::LOOP_START] = 6. / 16.;
                inst.p[p::LOOP_END] = 11. / 16.;
                inst.p[p::LOOP] = mode;
                inst.p[p::REVERSE] = reverse;
                inst.p[p::SYNC_BEATS] = 0.01;
                let mut v = playback(&pool, inst);
                if mode == 1. {
                    assert_eq!(v.cross, 2.);
                } // odd loop caps at two whole frames
                for _ in 0..1000 {
                    assert!(v.next(&pool).unwrap().iter().all(|x| x.abs() < 2.));
                }
            }
        }
        let mut v = playback(&pool, Instrument::new(7));
        pool.free(0);
        let value = pool.plan(0, 1, 1, 48000.).unwrap();
        pool.reserve(0, value);
        pool.write(0, 0, 1, &0.25f32.to_le_bytes());
        pool.commit(0);
        assert!(v.next(&pool).is_none());
    }
}

#[cfg(test)]
mod pitched_tests {
    use super::*;
    #[test]
    fn varying_rate_integrates_in_all_modes_sync_slices_and_reverse() {
        let mut samples = Samples::new(4096).unwrap();
        let slot = samples.plan(0, 4096, 1, 48000.).unwrap();
        samples.reserve(0, slot);
        samples.slots[0].ready = true;
        for i in 0..4096 {
            samples.data[i] = (i as f32 * 0.03).sin();
        }
        for mode in 0..3 {
            for reverse in [0., 1.] {
                for sync in [0., 1.] {
                    for slices in [0., 4.] {
                        let mut inst = Instrument::new(7);
                        inst.p[p::LOOP] = mode as f32;
                        inst.p[p::REVERSE] = reverse;
                        inst.p[p::SYNC_BEATS] = sync;
                        inst.p[p::SLICES] = slices;
                        inst.p[p::LOOP_CROSSFADE] = 0.;
                        let mut play = Playback::new(&samples, inst, 60, 48000., 4096.).unwrap();
                        let mut pos = play.pos;
                        let mut age = 0;
                        for i in 0..6000 {
                            let ratio = if i % 200 < 100 { 2. } else { 0.5 };
                            let finished = mode == 0 && pos >= (play.b - play.a) as f64;
                            let out = play.next_pitched(&samples, ratio);
                            if finished {
                                assert!(out.is_none());
                                break;
                            }
                            assert!(out.unwrap().iter().all(|x| x.is_finite() && x.abs() < 1.01));
                            age += 1;
                            pos += play.increment * ratio as f64;
                            if mode == 1 && pos >= play.hi {
                                pos = play.lo + (pos - play.hi).rem_euclid(play.hi - play.lo);
                            } else if mode == 2 && pos >= play.lo {
                                pos = play.lo
                                    + (pos - play.lo).rem_euclid(2. * (play.hi - play.lo - 1.));
                            }
                            assert_eq!(play.pos, pos);
                            assert_eq!(play.age, age);
                        }
                        assert!(play.varying_rate);
                    }
                }
            }
        }
    }
    #[test]
    fn once_modulated_one_shot_never_snaps_back_to_age_times_increment() {
        let mut samples = Samples::new(4096).unwrap();
        let slot = samples.plan(0, 4096, 1, 48000.).unwrap();
        samples.reserve(0, slot);
        samples.slots[0].ready = true;
        let mut play = Playback::new(&samples, Instrument::new(7), 60, 48000., 24000.).unwrap();
        for _ in 0..100 {
            play.next(&samples);
        }
        for _ in 0..100 {
            play.next_pitched(&samples, 2.);
        }
        assert_eq!(play.pos, 300.);
        for _ in 0..100 {
            play.next(&samples);
        }
        assert_eq!(play.pos, 400.);
        let mut count = 0;
        while play.next_pitched(&samples, 0.5).is_some() {
            count += 1;
        }
        assert_eq!(count, 7392);
    }
}
