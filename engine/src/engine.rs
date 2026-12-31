//! Sequencing and per-sample render graph; all storage is owned at construction.
use crate::contract::{channel, global};
use crate::{
    contract::{self as c, err, status as st},
    dsp::{self, Bell, HighPass, Plate, ReturnTone, Rng, Svf, Tape},
    glue::Glue,
    limiter::Limiter,
    oversampling::Drive2x,
    params::{ChaseValues, Params},
    sample::Samples,
    scheduler::{self, Event, Hit, Queue, Row},
    song::Song,
    voice::Voices,
};
mod render;

#[derive(Clone, Copy, Default)]
struct Lfo {
    phase: f64,
    step: f64,
    from: f32,
    to: f32,
}

struct Chase {
    position: usize,
    start: f64,
    ready: bool,
    preroll_rows: u32,
    window_start: usize,
    initialized: bool,
    warmup_callbacks: u8,
    initial_inherit: [u8; c::CHANNELS],
    initial_inherit_mask: u64,
    lanes: scheduler::ReplayLanes,
    notes_enabled: bool,
    notes: crate::note_chase::Notes,
    previous_start: u64,
    restore_pending: bool,
}

impl Default for Chase {
    fn default() -> Self {
        Self {
            position: 0,
            start: 0.,
            ready: false,
            preroll_rows: 0,
            window_start: 0,
            initialized: false,
            warmup_callbacks: 0,
            initial_inherit: [1; c::CHANNELS],
            initial_inherit_mask: 0,
            lanes: scheduler::ReplayLanes::default(),
            notes_enabled: false,
            notes: crate::note_chase::Notes::default(),
            previous_start: 0,
            restore_pending: false,
        }
    }
}

fn master_output(x: f32, drive: f32, trim: f32) -> f32 {
    let x = if drive == 0. {
        x
    } else {
        dsp::saturate(x, 1. + 2. * drive)
    };
    x * trim
}
pub struct Engine {
    pub upload: Box<[u8]>,
    pub out_l: [f32; 128],
    pub out_r: [f32; 128],
    pub status: [u32; st::WORDS],
    pub frame: u64,
    // Private source clock: its seed/grid origin is song frame zero, and it
    // starts at ceil(S). Only the public position is mapped to the host at D.
    render_frame: Option<u64>,
    render_to_host: u64,
    pub songs: [Song; 2],
    pub active: usize,
    pub params: Box<Params>,
    pub voices: Box<Voices>,
    pub samples: Samples,
    sr: f32,
    queue: Box<Queue>,
    current: Option<Row>,
    next: Option<Row>,
    next_row_frame: u64,
    next_tick_frame: u64,
    row_started: bool,
    tick: u8,
    passes: [u32; 64],
    seen: [bool; 64],
    inherit: [u8; c::CHANNELS],
    inherit_dirty: u64,
    meter_dirty: u64,
    group: u64,
    loop_pattern: bool,
    chase: Box<Chase>,
    chase_values: ChaseValues,
    rng: Rng,
    upper_rng: Rng,
    extension_rng: [Rng; c::CHANNELS - c::FIXED_LAYOUT_CHANNELS],
    channel_values: [[f32; 32]; c::CHANNELS],
    volume_gains: [f32; c::CHANNELS],
    channel_pan: [[f32; 2]; c::CHANNELS],
    drive_phase: usize,
    moving_params: [u32; c::CHANNELS],
    moving_controls: u64,
    coefficient_dirty: u64,
    idle_strips: u64,
    reset_strips: u64,
    drive_strips: u64,
    // Equal default-rate extension clocks share the exact repeated f64 add.
    // A rate change materializes the previous phase before leaving this group.
    default_lfo_phase: f64,
    default_lfo_step: f64,
    default_lfo_mask: u64,
    lfos: [Lfo; c::CHANNELS],
    jumps: [crate::jump_lfo::JumpLfo; c::CHANNELS],
    inserts: Box<[[crate::inserts::Slot; 4]]>,
    /// Chorus memory: channels, then slots, then sides.
    insert_lines: Box<[f32]>,
    synced_lfos: [crate::shaping::SyncedLfo; c::CHANNELS],
    synced_beats: f64,
    filters: [[Svf; 2]; c::CHANNELS],
    high_pass: [HighPass; c::CHANNELS],
    channel_eq: [Bell; c::CHANNELS],
    wideners: Box<[crate::width::Widener]>,
    return_tone: [ReturnTone; 2],
    tape: Tape,
    plate: Plate,
    limiter: Limiter,
    glue: Glue,
    drive_oversampling: bool,
    channel_drive: Box<[[Drive2x; 2]]>,
    master_drive: [Drive2x; 2],
    duck: f32,
    attack: f32,
    release: f32,
    dirty: bool,
    global_values: [f32; 64],
    moving_globals: u64,
    #[cfg(test)]
    disable_idle_skip: bool,
}
impl Engine {
    #[cfg(feature = "bench-internals")]
    pub(crate) fn bench_strip_count(&self) -> u32 {
        let voices = self.voices.bench_channel_mask();
        (0..self.songs[self.active].channel_count)
            .filter(|&ch| {
                voices & (1u64 << ch) != 0
                    || !self.filters[ch].iter().all(Svf::is_idle)
                    || !self.high_pass[ch].is_idle()
                    || !self.channel_eq[ch].is_idle()
                    || !self.inserts[ch].iter().all(crate::inserts::Slot::is_idle)
                    || !self.wideners[ch].is_idle()
                    || !self.channel_drive[ch].iter().all(Drive2x::is_idle)
            })
            .count() as u32
    }
    pub fn new(sr: f32) -> Self {
        Self::try_new(sr, 0).expect("engine allocation")
    }
    pub fn try_new(sr: f32, sample_pool_floats: usize) -> Result<Self, i32> {
        if !sr.is_finite() || !(22050. ..=192000.).contains(&sr) {
            return Err(err::BAD_SAMPLE_RATE);
        }
        let samples = Samples::new(sample_pool_floats)?;
        let songs = [Song::try_new()?, Song::try_new()?];
        let params = crate::memory::boxed(Params::try_new(&songs[0], sr)?)?;
        let mut wideners = Vec::new();
        wideners
            .try_reserve_exact(c::CHANNELS)
            .map_err(|_| err::OUT_OF_MEMORY)?;
        for _ in 0..c::CHANNELS {
            wideners.push(crate::width::Widener::new(sr)?);
        }
        let mut e = Self {
            upload: crate::memory::filled(c::UPLOAD_CAPACITY, 0)?,
            samples,
            out_l: [0.; 128],
            out_r: [0.; 128],
            status: [0; st::WORDS],
            frame: 0,
            render_frame: None,
            render_to_host: 0,
            glue: Glue::new(sr, &songs[0].global),
            songs,
            active: 0,
            params,
            voices: crate::memory::boxed(Voices::try_new(sr)?)?,
            sr,
            queue: crate::memory::boxed(Queue::default())?,
            current: None,
            next: None,
            next_row_frame: 0,
            next_tick_frame: 0,
            row_started: false,
            tick: 0,
            passes: [0; 64],
            seen: [false; 64],
            inherit: [1; c::CHANNELS],
            inherit_dirty: 0,
            meter_dirty: 0,
            group: 0,
            loop_pattern: false,
            chase: crate::memory::boxed(Chase::default())?,
            chase_values: ChaseValues::try_new()?,
            rng: Rng::new(1),
            upper_rng: Rng::new(1),
            extension_rng: [Rng::new(1); c::CHANNELS - c::FIXED_LAYOUT_CHANNELS],
            channel_values: [[0.; 32]; c::CHANNELS],
            volume_gains: [1.; c::CHANNELS],
            channel_pan: [[0.5f32.sqrt(); 2]; c::CHANNELS],
            drive_phase: 0,
            moving_params: [u32::MAX; c::CHANNELS],
            moving_controls: u64::MAX,
            coefficient_dirty: u64::MAX,
            idle_strips: 0,
            reset_strips: 0,
            drive_strips: 0,
            default_lfo_phase: 0.,
            default_lfo_step: channel::SPECS[channel::LFO_RATE].default as f64 / sr as f64,
            default_lfo_mask: u64::MAX << c::FIXED_LAYOUT_CHANNELS,
            lfos: [Lfo::default(); c::CHANNELS],
            jumps: [crate::jump_lfo::JumpLfo::default(); c::CHANNELS],
            inserts: crate::memory::filled(c::CHANNELS, [crate::inserts::Slot::default(); 4])?,
            insert_lines: crate::memory::zeroed(
                c::CHANNELS * 4 * 2 * crate::insert_fx::line_frames(sr),
            )?,
            synced_lfos: [crate::shaping::SyncedLfo::default(); c::CHANNELS],
            synced_beats: 0.,
            filters: [[Svf::default(); 2]; c::CHANNELS],
            high_pass: [HighPass::default(); c::CHANNELS],
            channel_eq: [Bell::default(); c::CHANNELS],
            wideners: wideners.into_boxed_slice(),
            return_tone: [ReturnTone::default(); 2],
            tape: Tape::try_new(sr)?,
            plate: Plate::try_new(sr)?,
            limiter: Limiter::try_new(sr)?,
            drive_oversampling: false,
            channel_drive: crate::memory::filled(c::CHANNELS, [Drive2x::default(); 2])?,
            master_drive: [Drive2x::default(); 2],
            duck: 0.,
            attack: 0.,
            release: 0.,
            dirty: true,
            global_values: [0.; 64],
            moving_globals: u64::MAX,
            #[cfg(test)]
            disable_idle_skip: false,
        };
        e.status[0] = c::STATUS_VERSION;
        e.status[st::CHANNEL_COUNT] = c::DEFAULT_CHANNELS as u32;
        e.initialize_strips();
        e.reset_random();
        e.sample_status(err::OK);
        e.prime_sample_upload();
        Ok(e)
    }
    // Default strip caches are capacity work done once at construction. No
    // audio/LFO clock advances. All default values are already at their target.
    fn initialize_strips(&mut self) {
        for ch in 0..c::CHANNELS {
            for spec in channel::SPECS {
                let p = &mut self.params.channel[ch][spec.index];
                p.tick();
                self.channel_values[ch][spec.index] = p.value;
            }
            let v = &self.channel_values[ch];
            self.high_pass[ch].configure(v[channel::HP_HZ], false, self.sr);
            self.channel_eq[ch].configure_q(
                v[channel::EQ_HZ],
                v[channel::EQ_DB],
                v[channel::EQ_Q],
                self.sr,
            );
            Svf::configure_pair(
                &mut self.filters[ch],
                v[channel::CUTOFF],
                v[channel::RESONANCE],
                self.sr,
            );
            self.wideners[ch].prepare(
                v[channel::WIDTH],
                v[channel::WIDTH_HZ],
                v[channel::WIDTH_MS],
                true,
            );
        }
        self.moving_controls = (1 << c::FIXED_LAYOUT_CHANNELS) - 1;
        self.moving_params.fill(0);
        self.moving_params[..c::FIXED_LAYOUT_CHANNELS].fill(u32::MAX);
        self.coefficient_dirty = self.moving_controls;
        self.params.control_dirty = self.moving_controls;
        self.params.control_params.fill(0);
        self.params.control_params[..c::FIXED_LAYOUT_CHANNELS].fill(u32::MAX);
        self.idle_strips = !self.moving_controls;
    }
    // V8 can lazily compile even an optimizing-only wasm module. Exercise the
    // shared upload paths during construction, before any audio deadline, so
    // the first real upload cannot compile them inside a preroll callback.
    // Use one zero already in the pool and restore the pristine slot/status.
    fn prime_sample_upload(&mut self) {
        if self.samples.capacity() == 0 {
            return;
        }
        let slot = self.samples.slots[0];
        let status = self.status;
        // Indirect calls also prevent the wasm compiler from only compiling
        // inlined copies here and leaving the real entry points cold.
        let alloc =
            std::hint::black_box(Self::sample_alloc as fn(&mut Self, u32, u32, u32, f32) -> i32);
        let write = std::hint::black_box(Self::sample_write as fn(&mut Self, u32, u32, u32) -> i32);
        let commit = std::hint::black_box(Self::sample_commit as fn(&mut Self, u32) -> i32);
        let free = std::hint::black_box(Self::sample_free as fn(&mut Self, u32) -> i32);
        let code = alloc(self, 0, 1, 1, self.sr);
        debug_assert_eq!(code, err::OK);
        let code = write(self, 0, 0, 1);
        debug_assert_eq!(code, err::OK);
        let code = commit(self, 0);
        debug_assert_eq!(code, err::OK);
        let code = free(self, 0);
        debug_assert_eq!(code, err::OK);
        self.samples.slots[0] = slot;
        self.status = status;
    }
    fn sample_status(&mut self, code: i32) -> i32 {
        self.status[st::SAMPLE_POOL_USED] = self.samples.used() as u32;
        let bits = self.samples.ready_bits();
        self.status[st::SAMPLES_READY_LO] = bits[0];
        self.status[st::SAMPLES_READY_HI] = bits[1];
        self.status[st::SAMPLE_POOL_CAPACITY] = self.samples.capacity() as u32;
        self.status[st::LAST_SAMPLE_ERROR] = code as u32;
        if code != err::OK {
            self.status[st::ERROR_FLAGS] |= st::FLAG_SAMPLE_REJECTED;
        }
        code
    }
    // Keep these paths shared with construction's priming calls in wasm.
    #[inline(never)]
    pub fn sample_alloc(&mut self, slot: u32, frames: u32, channels: u32, rate: f32) -> i32 {
        let value = match self.samples.plan(slot, frames, channels, rate) {
            Ok(value) => value,
            Err(code) => return self.sample_status(code),
        };
        self.voices.detach(slot as usize);
        self.samples.reserve(slot as usize, value);
        self.restart_sample_chase();
        self.sample_status(err::OK)
    }
    #[inline(never)]
    pub fn sample_write(&mut self, slot: u32, offset: u32, count: u32) -> i32 {
        let code = self.samples.write(slot, offset, count, &self.upload);
        self.sample_status(code)
    }
    #[inline(never)]
    pub fn sample_commit(&mut self, slot: u32) -> i32 {
        let code = self.samples.commit(slot);
        if code == err::OK {
            self.restart_sample_chase();
        }
        self.sample_status(code)
    }
    #[inline(never)]
    pub fn sample_free(&mut self, slot: u32) -> i32 {
        if slot >= c::SAMPLE_SLOTS as u32 {
            return self.sample_status(err::BAD_SAMPLE);
        }
        self.voices.detach(slot as usize);
        self.samples.free(slot as usize);
        self.restart_sample_chase();
        self.sample_status(err::OK)
    }
    fn restart_sample_chase(&mut self) {
        if self.status[st::CHASE_STATE] == 1 {
            self.restart_chase();
        }
    }
    fn audio_frame(&self) -> u64 {
        self.render_frame.unwrap_or(self.frame)
    }
    fn hidden(&self) -> bool {
        self.status[st::CHASE_STATE] == 1 && self.chase.preroll_rows > 0
    }
    fn cancel_chase(&mut self) {
        self.chase.notes.clear();
        self.chase.restore_pending = false;
        if self.hidden() {
            self.clear_audio();
            self.render_frame = None;
            self.render_to_host = 0;
        }
        self.status[st::CHASE_STATE] = 0;
        self.status[st::CHASE_PREROLL_REMAINING] = 0;
    }
    fn decode_load(&mut self, len: usize, mode: u32) -> Result<(), i32> {
        if len > self.upload.len() {
            Err(err::BAD_LENGTH)
        } else if mode > 1 {
            Err(err::BAD_ENUM)
        } else {
            self.songs[1 - self.active]
                .decode(&self.upload[..len])
                .and_then(|()| {
                    if mode == 0
                        && (self.songs[1 - self.active].channel_count
                            != self.songs[self.active].channel_count
                            || self.songs[1 - self.active].instrument_count
                                != self.songs[self.active].instrument_count)
                    {
                        Err(err::BAD_HEADER)
                    } else {
                        Ok(())
                    }
                })
        }
    }
    pub fn load(&mut self, len: usize, mode: u32, revision: u32) -> i32 {
        let result = self.decode_load(len, mode);
        if let Err(code) = result {
            self.status[st::LAST_LOAD_ERROR] = code as u32;
            self.status[st::ERROR_FLAGS] |= st::FLAG_LOAD_REJECTED;
            return code;
        }
        self.apply_load(mode, revision)
    }
    #[cfg(feature = "bench-internals")]
    pub(crate) fn bench_decode_load(&mut self, len: usize, mode: u32) -> i32 {
        self.decode_load(len, mode)
            .map_or_else(|code| code, |()| err::OK)
    }
    pub(crate) fn apply_load(&mut self, mode: u32, revision: u32) -> i32 {
        self.active = 1 - self.active;
        let replace = mode == 1;
        self.params.load(&self.songs[self.active], replace);
        let mut changed_types = [0u8; c::CHANNELS];
        for (ch, changed) in changed_types.iter_mut().enumerate() {
            for slot in 0..4 {
                let record = self.songs[self.active].inserts[ch][slot];
                if replace || self.inserts[ch][slot].kind != record.kind {
                    *changed |= 1 << slot;
                    self.inserts[ch][slot].install(record, self.sr, !replace);
                    self.reset_strips |= 1 << ch;
                }
            }
        }
        if !replace && changed_types.iter().any(|&mask| mask != 0) {
            for row in [&mut self.current, &mut self.next].into_iter().flatten() {
                row.discard_insert_lanes(&changed_types);
            }
        }
        self.dirty = true;
        if replace {
            self.panic();
            let count = self.songs[self.active].channel_count;
            let mask = u64::MAX >> (64 - count);
            self.status[st::TRIG_BITS_LO] &= mask as u32;
            self.status[st::TRIG_BITS_HI] &= (mask >> 32) as u32;
            let mut removed = self.meter_dirty & !mask;
            while removed != 0 {
                let ch = removed.trailing_zeros() as usize;
                removed &= removed - 1;
                self.status[st::CHANNEL_PEAK0 + ch] = 0;
            }
            self.meter_dirty &= mask;
            self.limiter
                .set_enabled(self.songs[self.active].global[global::LIMITER_ENABLED] == 1.);
            self.drive_oversampling =
                self.songs[self.active].global[global::DRIVE_OVERSAMPLING] == 1.;
            self.status[st::OUTPUT_LATENCY_FRAMES] = self.limiter.latency()
                + if self.drive_oversampling {
                    c::DRIVE_OVERSAMPLING_LATENCY_FRAMES as u32
                } else {
                    0
                };
            self.synced_beats = 0.;
            self.status[st::ORDER_INDEX] = 0;
            self.status[st::PATTERN] = 0;
            self.status[st::ROW] = 0;
            self.status[st::TICK] = 0;
            self.status[st::PASS_COUNT] = 0;
            self.status[st::ROW_START_FRAME_LO] = 0;
            self.status[st::ROW_START_FRAME_HI] = 0;
            self.reset_inherit();
            self.reset_random();
        } else if self.status[st::CHASE_STATE] == 1 {
            self.status[st::CHASE_ORDER_INDEX] = self.status[st::CHASE_ORDER_INDEX]
                .min(self.songs[self.active].order_len as u32 - 1);
            let rows = self.songs[self.active].rows(self.status[st::CHASE_ORDER_INDEX] as usize);
            self.status[st::CHASE_ROW] = self.status[st::CHASE_ROW].min(rows as u32 - 1);
            self.restart_chase();
        }
        self.status[st::CHANNEL_COUNT] = self.songs[self.active].channel_count as u32;
        self.queue
            .set_capacity(if self.songs[self.active].version < 15 {
                256
            } else {
                (16 * self.songs[self.active].channel_count).max(256)
            });
        self.status[st::APPLIED_REVISION] = revision;
        self.status[st::LAST_LOAD_ERROR] = 0;
        err::OK
    }
    fn reset_inherit(&mut self) {
        let mut mask = self.inherit_dirty | self.params.touched_channels;
        while mask != 0 {
            let ch = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            self.inherit[ch] = self.params.channel[ch][channel::DEFAULT_INSTRUMENT].target as u8;
        }
        self.inherit_dirty = self.params.touched_channels;
    }
    fn reset_random(&mut self) {
        self.jumps.fill(Default::default());
        self.default_lfo_phase = 0.;
        self.default_lfo_mask = u64::MAX << c::FIXED_LAYOUT_CHANNELS;
        self.rng = Rng::new(self.songs[self.active].seed);
        self.upper_rng = Rng::new(self.songs[self.active].seed ^ 0xa511e9b3);
        for (i, rng) in self.extension_rng.iter_mut().enumerate() {
            *rng = Rng::new(scheduler::probability_hash(
                self.songs[self.active].seed ^ 0xa511e9b3,
                0,
                0,
                (i + c::FIXED_LAYOUT_CHANNELS) as u32,
                0,
            ));
        }
        for (ch, l) in self.lfos.iter_mut().enumerate() {
            let rng = if ch < c::blob::LEGACY_CHANNELS {
                &mut self.rng
            } else if ch < c::FIXED_LAYOUT_CHANNELS {
                &mut self.upper_rng
            } else {
                &mut self.extension_rng[ch - c::FIXED_LAYOUT_CHANNELS]
            };
            *l = Lfo {
                phase: 0.,
                step: 0.,
                from: rng.bipolar(),
                to: rng.bipolar(),
            };
        }
    }
    fn reserve(&mut self, pattern: usize, row: usize) -> u32 {
        if !self.seen[pattern] {
            self.seen[pattern] = true;
            self.passes[pattern] = 0;
        } else if row == 0 {
            self.passes[pattern] = self.passes[pattern].wrapping_add(1);
        }
        self.passes[pattern]
    }
    fn successor(&mut self, prev: &Row) -> Row {
        let song = &self.songs[self.active];
        let loop_pattern = self.loop_pattern && !self.hidden();
        // An edit may have shortened the song or the pattern since `prev` was read.
        let here = prev.order % song.order_len;
        let row = if prev.row + 1 < song.rows(here) {
            prev.row + 1
        } else {
            0
        };
        let order = if row == 0 && !loop_pattern {
            (prev.order + 1) % song.order_len
        } else {
            here
        };
        let pattern = song.orders[order] as usize;
        let pass = self.reserve(pattern, row);
        let cancel_song = row == 0 && (loop_pattern || order == 0);
        let mut next = Row::new(
            &self.songs[self.active],
            self.sr,
            order,
            row,
            pass,
            prev.start + prev.length,
        );
        next.cancel_song = cancel_song;
        next.frame_offset = prev.frame_offset;
        next
    }
    pub fn play(&mut self, order: usize, row: usize) {
        let song = &self.songs[self.active];
        if order >= song.order_len || row >= song.rows(order) {
            return;
        }
        self.cancel_chase();
        self.render_frame = None;
        self.render_to_host = 0;
        self.queue.clear();
        self.voices.release_all();
        self.params.reset_sequence();
        self.passes = [0; 64];
        self.seen = [false; 64];
        self.reset_inherit();
        self.reset_random();
        let pattern = self.songs[self.active].orders[order] as usize;
        let pass = self.reserve(pattern, row);
        let first = Row::new(
            &self.songs[self.active],
            self.sr,
            order,
            row,
            pass,
            self.frame as f64,
        );
        self.schedule(&first);
        let next = self.successor(&first);
        self.schedule(&next);
        self.next_row_frame = next.frame_at(0.);
        self.next_tick_frame = first.frame_at(0.);
        self.current = Some(first);
        self.next = Some(next);
        self.row_started = false;
        self.tick = 0;
        self.status[st::PLAYING] = 1;
        self.status[st::TICK] = 0;
        Self::position(&mut self.status, &first);
    }
    pub fn stop(&mut self) {
        self.cancel_chase();
        self.params.cancel_lanes();
        self.current = None;
        self.next = None;
        self.queue.clear();
        self.voices.release_all();
        self.status[st::PLAYING] = 0;
    }
    pub fn panic(&mut self) {
        let cleared_by_stop = self.hidden();
        self.stop();
        if !cleared_by_stop {
            self.clear_audio();
        }
    }
    fn clear_audio(&mut self) {
        self.voices.clear();
        self.tape.clear();
        self.plate.clear();
        self.limiter.clear();
        self.clear_drive_histories();
        self.glue
            .clear(self.params.global[global::GLUE_ENABLED].target == 1.);
        let reset = std::mem::take(&mut self.reset_strips) | self.params.touched_channels;
        self.moving_controls |= reset;
        self.coefficient_dirty |= reset;
        self.idle_strips &= !reset;
        let mut strips = reset;
        while strips != 0 {
            let ch = strips.trailing_zeros() as usize;
            strips &= strips - 1;
            self.moving_params[ch] = u32::MAX;
            self.filters[ch] = [Svf::default(); 2];
            self.high_pass[ch] = HighPass::default();
            self.channel_eq[ch] = Bell::default();
            self.wideners[ch].clear();
            self.jumps[ch].clear();
            for slot in 0..4 {
                if self.inserts[ch][slot].kind != crate::song::Insert::EMPTY_KIND {
                    self.inserts[ch][slot]
                        .clear(self.params.inserts[ch][slot].map(|p| p.target), self.sr);
                }
            }
        }
        self.return_tone = [ReturnTone::default(); 2];
        self.duck = 0.;
        self.dirty = true;
        self.status[st::ACTIVE_VOICES] = 0;
    }

    /// Prepare a linear prefix. Live overrides remain in Params;
    /// no copy at launch can overwrite writes made during preparation.
    pub fn play_chased(&mut self, order: usize, row: usize, generation: u32) -> i32 {
        self.play_chased_preroll(order, row, generation, 0)
    }

    pub fn play_chased_preroll(
        &mut self,
        order: usize,
        row: usize,
        generation: u32,
        preroll_rows: u32,
    ) -> i32 {
        let error = if order >= self.songs[self.active].order_len {
            err::BAD_ORDER_REF
        } else if row >= self.songs[self.active].rows(order) {
            err::BAD_CELL
        } else {
            err::OK
        };
        self.status[st::CHASE_ERROR] = error as u32;
        if error != err::OK {
            return error;
        }
        self.cancel_chase();
        self.chase.preroll_rows = preroll_rows;
        self.params.reset_sequence();
        self.reset_inherit();
        let mut mask = self.chase.initial_inherit_mask | self.inherit_dirty;
        self.chase.initial_inherit_mask = self.inherit_dirty;
        while mask != 0 {
            let ch = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            self.chase.initial_inherit[ch] = self.inherit[ch];
        }
        self.status[st::CHASE_STATE] = 1;
        self.status[st::CHASE_GENERATION] = generation;
        self.status[st::CHASE_ORDER_INDEX] = order as u32;
        self.status[st::CHASE_ROW] = row as u32;
        self.status[st::CHASE_LAUNCH_FRAME_LO] = 0;
        self.status[st::CHASE_LAUNCH_FRAME_HI] = 0;
        self.restart_chase();
        err::OK
    }

    fn restart_chase(&mut self) {
        if self.chase.initialized && self.render_frame.is_some() {
            self.clear_audio();
        }
        self.render_frame = None;
        self.render_to_host = 0;
        self.chase.initialized = false;
        self.chase.warmup_callbacks = 0;
        self.chase.notes_enabled = self.params.global[global::NOTE_CHASE].target != 0.;
        self.chase.notes.clear();
        self.chase.previous_start = 0;
        self.chase.restore_pending = false;
        let destination = self.destination();
        self.chase.window_start = destination.saturating_sub(self.chase.preroll_rows as usize);
        self.status[st::CHASE_PREROLL_REMAINING] = 0;
        if self.chase.preroll_rows > 0 {
            self.status[st::TRIG_BITS_LO] = 0;
            self.status[st::TRIG_BITS_HI] = 0;
            self.clear_peaks();
            self.status[st::ACTIVE_VOICES] = 0;
        }
        self.current = None;
        self.next = None;
        self.queue.clear();
        self.params.reset_sequence();
        self.passes.fill(0);
        self.seen.fill(false);
        let mut mask = self.inherit_dirty | self.chase.initial_inherit_mask;
        while mask != 0 {
            let ch = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            self.inherit[ch] = self.chase.initial_inherit[ch];
        }
        self.inherit_dirty = self.chase.initial_inherit_mask;
        self.chase.position = 0;
        self.chase.start = 0.;
        self.chase.ready = false;
        self.chase.lanes = scheduler::ReplayLanes::default();
        self.status[st::PLAYING] = 0;
    }

    fn destination(&self) -> usize {
        self.songs[self.active].position(
            self.status[st::CHASE_ORDER_INDEX] as usize,
            self.status[st::CHASE_ROW] as usize,
        )
    }

    // Do not put prefix snapshots or their temporaries on the ordinary
    // process call's stack (especially the one-frame wasm render path).
    #[inline(never)]
    fn prepare_chase(&mut self) {
        let destination = self.chase.window_start;
        let end = destination.min(self.chase.position + 256);
        while self.chase.position < end {
            let (order, index) = self.songs[self.active].locate(self.chase.position);
            let pattern = self.songs[self.active].orders[order] as usize;
            let pass = self.reserve(pattern, index);
            let row = Row::chase(
                &self.songs[self.active],
                self.sr,
                self.chase.position,
                pass,
                self.chase.start,
                &mut self.chase.lanes,
            );
            if self.chase.notes_enabled {
                self.queue.begin_batch();
                self.schedule_at(&row, self.chase.previous_start as f64);
                self.queue.end_batch();
                self.replay_notes_before(row.start.ceil() as u64);
                self.chase.previous_start = row.start.ceil() as u64;
            }
            if index == 0 {
                self.params.cancel_pattern_lanes();
            }
            // With looping off the first-arrival prefix cannot wrap the song.
            // Inheritance is independent of probability, condition and note.
            if !self.chase.notes_enabled {
                // Note scheduling already visited every cell in channel order.
                let mut mask = row.inherit_mask;
                self.inherit_dirty |= mask;
                while mask != 0 {
                    let ch = mask.trailing_zeros() as usize;
                    mask &= mask - 1;
                    self.inherit[ch] = row.cells[ch].0[1];
                }
            }
            // Replay defers conversion until a reader needs the value.
            // Launch rebuilds normal audio grouping and evaluation plans.
            self.params.begin_chase_lanes(&row);
            let mut commands = row.command_mask;
            while commands != 0 {
                let ch = commands.trailing_zeros() as usize;
                commands &= commands - 1;
                let cell = &row.cells[ch];
                self.params
                    .chase_command(ch, cell.0[8], cell.0[9], &mut self.chase_values);
                self.params
                    .chase_command(ch, cell.0[10], cell.0[11], &mut self.chase_values);
            }
            // L disarms both cutoff lanes; explicit cutoff points stop L.
            // Thus no active lane can overwrite a sliding parameter between
            // ticks. Repeat the exact f32 multiply, never exponentiate it.
            if self.params.has_slides() {
                for _ in 0..row.ticks {
                    self.params.slide_tick();
                }
            }
            self.chase.start = row.start + row.length;
            self.params
                .defer_chase_lanes(self.chase.start.ceil() as u64 - 1, &mut self.chase_values);
            self.chase.position += 1;
        }
        self.params.flush_chase_lanes(&mut self.chase_values);
        if self.chase.notes_enabled && self.chase.position == destination {
            self.replay_notes_before(self.chase.start.ceil() as u64);
        }
        self.chase.notes.flush(&self.songs[self.active]);
        self.chase.ready = self.chase.position == destination && self.chase.preroll_rows == 0;
    }

    fn replay_notes_before(&mut self, boundary: u64) {
        if boundary == 0 {
            return;
        }
        self.queue.drain_due(boundary - 1, |event| {
            self.chase.notes.event_ref(event, &self.songs[self.active]);
        });
    }
    fn restore_notes(&mut self) {
        self.chase.restore_pending = false;
        let mut channels = [0usize; c::CHANNELS];
        let mut len = 0;
        let mut occupied = self.chase.notes.occupied();
        while occupied != 0 {
            let ch = occupied.trailing_zeros() as usize;
            occupied &= occupied - 1;
            if self.chase.notes.groups[ch].len > 0 {
                channels[len] = ch;
                len += 1;
            }
        }
        channels[..len].sort_unstable_by_key(|&ch| (self.chase.notes.groups[ch].at, ch));
        let start = self.chase.start.ceil() as u64;
        for &ch in &channels[..len] {
            let group = &self.chase.notes.groups[ch];
            if group.len > 0
                && self.voices.restore(
                    group,
                    &self.songs[self.active],
                    self.audio_frame(),
                    &self.samples,
                    start.saturating_sub(group.at),
                )
            {
                self.status[st::ERROR_FLAGS] |= st::FLAG_VOICE_OVERFLOW;
            }
        }
        self.chase.notes.clear();
    }
    #[cold]
    #[inline(never)]
    fn init_chase(&mut self) {
        self.clear_audio();
        self.reset_random();
        if self.chase.notes_enabled {
            self.queue.translate(
                self.audio_frame()
                    .wrapping_sub(self.chase.start.ceil() as u64),
            );
            self.chase.restore_pending = true;
        } else {
            self.queue.clear();
        }
        let (order, row) = self.songs[self.active].locate(self.chase.window_start);
        if row == 0 {
            self.params.cancel_pattern_lanes();
        }
        let pattern = self.songs[self.active].orders[order] as usize;
        let pass = self.reserve(pattern, row);
        // Keep the original f64 accumulator even after launch. Translating it
        // before ceil could change a boundary through floating-point rounding.
        let mut first = Row::new(
            &self.songs[self.active],
            self.sr,
            order,
            row,
            pass,
            self.chase.start,
        );
        first.frame_offset = self
            .audio_frame()
            .wrapping_sub(self.chase.start.ceil() as u64);
        self.schedule(&first);
        let next = self.successor(&first);
        self.schedule(&next);
        self.next_row_frame = next.frame_at(0.);
        self.next_tick_frame = first.frame_at(0.);
        self.current = Some(first);
        self.next = Some(next);
        self.row_started = false;
        self.tick = 0;
        self.chase.initialized = true;
    }
    #[cold]
    #[inline(never)]
    fn launch_chase(&mut self) {
        if self.chase.preroll_rows == 0 {
            self.init_chase();
        } else {
            self.render_to_host = self.frame.wrapping_sub(self.audio_frame());
        }
        self.status[st::CHASE_PREROLL_REMAINING] = 0;
        self.status[st::PLAYING] = 1;
        self.status[st::CHASE_STATE] = 2;
        self.status[st::CHASE_LAUNCH_FRAME_LO] = self.frame as u32;
        self.status[st::CHASE_LAUNCH_FRAME_HI] = (self.frame >> 32) as u32;
    }
    fn settle_chase(&mut self) {
        self.params.settle();
        self.tape.settle_time(
            self.params.global[global::DELAY_DIVISION].target,
            self.songs[self.active].bpm,
        );
    }
    pub fn set_loop(&mut self, on: bool) {
        self.loop_pattern = on;
    }
    fn clear_drive_histories(&mut self) {
        self.drive_phase = 0;
        let mut strips = std::mem::take(&mut self.drive_strips);
        while strips != 0 {
            let ch = strips.trailing_zeros() as usize;
            strips &= strips - 1;
            self.channel_drive[ch] = [Drive2x::default(); 2];
        }
        self.master_drive = [Drive2x::default(); 2];
    }
    pub fn set_live(&mut self, id: u32, value: f32) {
        if self.params.set_live(id, value) {
            self.dirty = true;
        }
    }
    pub fn preview_on(&mut self, ch: u32, note: u32, instrument: u32, chord: u32, volume: u32) {
        self.preview_scaled(ch, note, instrument, chord, volume, 1.);
    }
    pub(crate) fn preview_scaled(
        &mut self,
        ch: u32,
        note: u32,
        instrument: u32,
        chord: u32,
        volume: u32,
        scale: f32,
    ) {
        if ch >= self.songs[self.active].channel_count as u32
            || !(1..=127).contains(&note)
            || instrument > self.songs[self.active].instrument_count as u32
            || chord > 511
            || (chord & 256 != 0 && self.songs[self.active].version < 17)
            || chord & 15 > c::CHORDS.len() as u32
            || (volume > 64 && volume != 255)
        {
            return;
        }
        self.group = self.group.wrapping_add(1);
        let instrument = if instrument == 0 {
            self.inherit[ch as usize]
        } else {
            instrument as u8
        };
        let hit = Hit {
            ch: ch as usize,
            note: note as u8,
            instrument,
            chord: chord as u8,
            song_chord: (chord & 256 != 0)
                .then(|| self.songs[self.active].chords[(chord & 15) as usize]),
            volume: volume as u8,
            scale,
            group: self.group,
            preview: true,
            beat_frames: self.sr as f64 * 60. / self.songs[self.active].bpm as f64,
            ..Hit::default()
        };
        self.trigger(hit);
    }
    pub fn preview_off(&mut self, ch: u32) {
        if ch < self.songs[self.active].channel_count as u32 {
            self.voices.release_channel(ch as usize, true);
        }
    }
    fn push(&mut self, event: Event) {
        if !self.queue.push(event) {
            self.status[st::ERROR_FLAGS] |= st::FLAG_EVENT_OVERFLOW;
        }
    }
    fn schedule(&mut self, row: &Row) {
        self.schedule_at(
            row,
            self.audio_frame().wrapping_sub(row.frame_offset) as f64,
        );
    }
    fn schedule_at(&mut self, row: &Row, earliest: f64) {
        let mut mask = row.cell_mask;
        self.inherit_dirty |= row.inherit_mask;
        while mask != 0 {
            let ch = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            let a = row.cells[ch].0;
            if a[1] != 0 {
                self.inherit[ch] = a[1];
            }
            if a[0] == 0 {
                continue;
            }
            let seed = self.songs[self.active].seed;
            if !scheduler::decision(
                seed,
                row.pattern as u32,
                row.row as u32,
                ch as u32,
                row.pass,
                a[4],
                a[5],
            ) {
                continue;
            }
            let (mut delay, mut extra, mut spacing, mut gate, mut throw, mut scale) =
                (0, 0, 1, 0, 0., 1.);
            let mut slide_frames = 0.;
            for i in [8, 10] {
                let x = a[i + 1];
                match a[i] {
                    b'N' => slide_frames = x.max(1) as f64 * row.tick,
                    b'D' => delay = x.min(row.ticks - 1),
                    b'X' => {
                        extra = x >> 4;
                        spacing = (x & 15).max(1);
                    }
                    b'G' => gate = x,
                    b'T' => throw = if x == 0 { 1. } else { x as f32 / 255. },
                    b'E' => scale = 2f32.powf((x as f32 - 128.) / 32.),
                    _ => {}
                }
            }
            let source =
                (row.start + (a[6] as i8) as f64 * row.straight / 96. + delay as f64 * row.tick)
                    .max(earliest);
            for i in 0..=extra {
                // Scheduling cannot drain the queue. Once full, all remaining
                // ratchets (and their gates) will be rejected. Reserve their
                // group identities without constructing those rejected events.
                if self.queue.is_full() {
                    self.group = self.group.wrapping_add((extra - i + 1) as u64);
                    self.status[st::ERROR_FLAGS] |= st::FLAG_EVENT_OVERFLOW;
                    break;
                }
                self.group = self.group.wrapping_add(1);
                let time = source + i as f64 * spacing as f64 * row.tick;
                let hit = Hit {
                    ch,
                    note: a[0],
                    instrument: self.inherit[ch],
                    chord: a[3],
                    song_chord: (a[7] & 2 != 0).then(|| row.chords[(a[3] & 15) as usize]),
                    volume: a[2],
                    throw,
                    scale,
                    group: self.group,
                    preview: false,
                    beat_frames: row.straight * 4.,
                    slide_frames,
                    ratchet: i > 0,
                };
                self.push(Event {
                    at: (time.ceil() as u64).wrapping_add(row.frame_offset),
                    hit,
                    ..Event::default()
                });
                if gate > 0 {
                    self.push(Event {
                        at: ((time + gate as f64 * row.tick).ceil() as u64)
                            .wrapping_add(row.frame_offset),
                        gate: true,
                        hit,
                        ..Event::default()
                    });
                }
            }
        }
    }
    fn position(status: &mut [u32; st::WORDS], r: &Row) {
        status[st::ORDER_INDEX] = r.order as u32;
        status[st::PATTERN] = r.pattern as u32;
        status[st::ROW] = r.row as u32;
        status[st::PASS_COUNT] = r.pass;
        let frame = r.frame_at(0.);
        status[st::ROW_START_FRAME_LO] = frame as u32;
        status[st::ROW_START_FRAME_HI] = (frame >> 32) as u32;
    }
    // Keep snapshot moves and scheduling out of the per-sample clock's stack
    // frame and generated hot path, including for one-frame process calls.
    #[cold]
    #[inline(never)]
    fn advance_row(&mut self) {
        let next = self.next.take().unwrap();
        if next.row == 0
            || self
                .current
                .as_ref()
                .is_some_and(|current| current.pattern != next.pattern)
        {
            self.params.cancel_pattern_lanes();
        }
        if next.cancel_song {
            self.params.cancel_song_lanes();
        }
        if self
            .current
            .as_ref()
            .is_some_and(|current| current.straight != next.straight)
        {
            self.voices.follow_tempo(next.straight * 4.);
        }
        self.row_started = false;
        self.tick = 0;
        let future = self.successor(&next);
        self.schedule(&future);
        self.next_row_frame = future.frame_at(0.);
        self.next_tick_frame = next.frame_at(0.);
        self.current = Some(next);
        self.next = Some(future);
    }
    fn clock(&mut self) {
        if self.current.is_none() {
            return;
        }
        let frame = self.audio_frame();
        let hidden = self.hidden();
        // Borrow snapshots on ordinary samples. Only move/copy a full Row at
        // row transitions; the added eight segments never copy per sample.
        if self.next.is_some() && frame >= self.next_row_frame {
            self.advance_row();
        }
        if let Some(row) = self.current.as_ref() {
            if !self.row_started {
                self.params.begin_lanes(row);
            }
            self.params.sample_lanes(row, frame);
            if !self.row_started {
                if !hidden {
                    Self::position(&mut self.status, row);
                    let host_frame = row.frame_at(0.).wrapping_add(self.render_to_host);
                    self.status[st::ROW_START_FRAME_LO] = host_frame as u32;
                    self.status[st::ROW_START_FRAME_HI] = (host_frame >> 32) as u32;
                }
                let mut mask = row.command_mask;
                while mask != 0 {
                    let ch = mask.trailing_zeros() as usize;
                    mask &= mask - 1;
                    let a = row.cells[ch].0;
                    self.params.command(ch, a[8], a[9]);
                    self.params.command(ch, a[10], a[11]);
                }
                self.row_started = true;
                self.dirty = true;
            }
            while self.tick < row.ticks && frame >= self.next_tick_frame {
                self.params.slide_tick();
                if !hidden {
                    self.status[st::TICK] = self.tick as u32;
                }
                self.tick += 1;
                // Use the original absolute formula, once per tick; repeated
                // ceil/conversion on intervening samples cannot change it.
                self.next_tick_frame = row.frame_at(self.tick as f64 * row.tick);
            }
        }
        if self.chase.restore_pending {
            self.restore_notes();
        }
        while let Some(e) = self.queue.pop_due(frame) {
            if e.gate {
                self.voices.gate(e.hit.group);
            } else {
                self.trigger(e.hit);
            }
        }
    }
    fn trigger(&mut self, hit: Hit) {
        if self.voices.trigger_samples(
            hit,
            &self.songs[self.active],
            self.audio_frame(),
            &self.samples,
        ) {
            self.status[st::ERROR_FLAGS] |= st::FLAG_VOICE_OVERFLOW;
        }
        if !self.hidden()
            && hit.note != 254
            && hit.instrument > 0
            && self.songs[self.active].instruments[hit.instrument as usize - 1].kind
                != crate::song::Instrument::EMPTY_KIND
        {
            self.status[if hit.ch < 32 {
                st::TRIG_BITS_LO
            } else {
                st::TRIG_BITS_HI
            }] |= 1u32 << (hit.ch & 31);
        }
    }
    fn peak(&mut self, index: usize, v: f32) {
        if self.hidden() {
            return;
        }
        let old = f32::from_bits(self.status[index]);
        if v > old {
            self.status[index] = v.to_bits();
        }
    }
    fn clear_peaks(&mut self) {
        let mut mask = std::mem::take(&mut self.meter_dirty);
        while mask != 0 {
            let ch = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            self.status[st::CHANNEL_PEAK0 + ch] = 0;
        }
        self.status[st::MASTER_PEAK_L] = 0;
        self.status[st::MASTER_PEAK_R] = 0;
    }
    pub fn ack(&mut self) {
        self.status[st::ERROR_FLAGS] = 0;
        self.status[st::TRIG_BITS_LO] = 0;
        self.status[st::TRIG_BITS_HI] = 0;
        self.clear_peaks();
    }
    // At most K full 128-frame blocks, regardless of host partition size.
    // The mute is applied by discarding sample() only after the limiter.
    #[inline(never)]
    fn prepare_preroll(&mut self) {
        if self.chase.position < self.chase.window_start {
            self.prepare_chase();
            return;
        }
        if !self.chase.initialized {
            self.render_frame = Some(self.chase.start.ceil() as u64);
            self.init_chase();
            self.clock();
            self.settle_chase();
        }
        let destination = self.destination();
        // Only audio callbacks warm the DSP; control-prefix replay does not.
        // Restart this budget on every preparation, including edit/sample restarts.
        let warming = self.chase.warmup_callbacks < 32;
        if warming {
            self.chase.warmup_callbacks += 1;
        }
        let budget = if !warming && self.sr <= 48000. {
            256
        } else {
            128
        };
        for _ in 0..budget {
            if self.at_destination(destination) {
                break;
            }
            self.clock();
            let _ = self.sample();
            *self.render_frame.as_mut().unwrap() += 1;
        }
        self.chase.ready = self.at_destination(destination);
        self.status[st::CHASE_PREROLL_REMAINING] = if self.chase.ready {
            0
        } else {
            let current = self.current.as_ref().unwrap().song_position;
            let position = current + usize::from(self.audio_frame() >= self.next_row_frame);
            destination.saturating_sub(position) as u32
        };
    }
    fn at_destination(&self, destination: usize) -> bool {
        self.current
            .as_ref()
            .is_some_and(|r| r.song_position == destination)
            || (self
                .next
                .as_ref()
                .is_some_and(|r| r.song_position == destination)
                && self.audio_frame() >= self.next_row_frame)
    }
    pub fn process(&mut self, frames: usize) -> i32 {
        if !(1..=128).contains(&frames) {
            return err::FRAMES_TOO_LARGE;
        }
        // The top has no window. P=0 retains the slice-5 callback protocol.
        let at_top = self.status[st::CHASE_STATE] == 1
            && self.chase.preroll_rows > 0
            && self.destination() == 0;
        if at_top {
            self.render_frame = Some(0);
            self.init_chase();
            self.chase.ready = true;
        }
        let launching = self.status[st::CHASE_STATE] == 1 && self.chase.ready;
        if self.status[st::CHASE_STATE] == 1 && !launching {
            if self.chase.preroll_rows == 0 {
                self.prepare_chase();
            } else {
                self.prepare_preroll();
            }
            self.out_l[..frames].fill(0.);
            self.out_r[..frames].fill(0.);
            self.frame = self.frame.wrapping_add(frames as u64);
            self.status[st::FRAMES_LO] = self.frame as u32;
            self.status[st::FRAMES_HI] = (self.frame >> 32) as u32;
            return err::OK;
        }
        if launching {
            self.launch_chase();
        }
        match (
            self.params.insert_channels != 0,
            self.params.modern_controls,
        ) {
            (false, false) => self.process_audio::<false, false>(frames, launching, at_top),
            (false, true) => self.process_audio::<false, true>(frames, launching, at_top),
            (true, false) => self.process_audio::<true, false>(frames, launching, at_top),
            (true, true) => self.process_audio::<true, true>(frames, launching, at_top),
        }
        self.status[st::FRAMES_LO] = self.frame as u32;
        self.status[st::FRAMES_HI] = (self.frame >> 32) as u32;
        self.status[st::ACTIVE_VOICES] = self.voices.count();
        err::OK
    }
    #[inline]
    fn process_audio<const INSERTS: bool, const MODERN: bool>(
        &mut self,
        frames: usize,
        launching: bool,
        at_top: bool,
    ) {
        // If a row changes inside this block, tracking the remaining samples
        // is harmless. Hoist the boundary/transport reads out of the loop.
        let record_from = if self.current.is_some() {
            self.next_row_frame.saturating_sub(self.audio_frame())
        } else {
            u64::MAX
        };
        for i in 0..frames {
            self.clock();
            if launching && i == 0 && (self.chase.preroll_rows == 0 || at_top) {
                self.settle_chase();
            }
            // Host edits happen between callbacks; enum shape lanes change
            // only at row boundaries. Retain the preceding legacy wave at
            // either boundary, without writing jump history on every sample.
            let record_legacy = i + 1 == frames || (i + 1) as u64 >= record_from;
            let (l, r) = self.sample_inner::<INSERTS, MODERN>(record_legacy);
            self.out_l[i] = l;
            self.out_r[i] = r;
            self.frame = self.frame.wrapping_add(1);
            if let Some(frame) = &mut self.render_frame {
                *frame = frame.wrapping_add(1);
            }
        }
    }
    // Keep lifecycle dispatch out of the no-insert sample loop's compiled body.
    #[inline(never)]
    fn prepare_inserts(
        params: &mut Params,
        inserts: &mut [[crate::inserts::Slot; 4]],
        idle_strips: &mut u64,
        reset_strips: &mut u64,
        sr: f32,
        refresh: bool,
    ) {
        let mut insert_channels =
            params.insert_awake | if refresh { params.insert_refresh } else { 0 };
        while insert_channels != 0 {
            let ch = insert_channels.trailing_zeros() as usize;
            insert_channels &= insert_channels - 1;
            let changed = params.tick_insert_channel(ch);
            // The slot indexes state, settings and the packed change mask together.
            #[allow(clippy::needless_range_loop)]
            for slot in 0..4 {
                if inserts[ch][slot].kind != crate::song::Insert::EMPTY_KIND {
                    inserts[ch][slot].prepare_if_changed(
                        &params.insert_values[ch][slot],
                        sr,
                        refresh,
                        changed & (0xffff << (slot * 16)) != 0,
                    );
                    if inserts[ch][slot].is_moving() {
                        params.insert_awake |= 1 << ch;
                    }
                }
            }
            if *idle_strips & (1 << ch) != 0
                && !inserts[ch].iter().all(crate::inserts::Slot::is_idle)
            {
                *idle_strips &= !(1 << ch);
            }
            *reset_strips |= 1 << ch;
            if refresh {
                params.insert_refresh &= !(1 << ch);
            }
        }
    }
    #[inline]
    fn sample(&mut self) -> (f32, f32) {
        self.sample_tracking(true)
    }
    #[inline]
    fn sample_tracking(&mut self, record_legacy: bool) -> (f32, f32) {
        match (
            self.params.insert_channels != 0,
            self.params.modern_controls,
        ) {
            (false, false) => self.sample_inner::<false, false>(record_legacy),
            (false, true) => self.sample_inner::<false, true>(record_legacy),
            (true, false) => self.sample_inner::<true, false>(record_legacy),
            (true, true) => self.sample_inner::<true, true>(record_legacy),
        }
    }
}

#[cfg(test)]
#[path = "preroll_tests.rs"]
mod preroll_tests;

#[cfg(test)]
#[path = "chase_tests.rs"]
mod chase_tests;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_extension_clocks_materialize_exactly_after_idle_rate_changes() {
        let mut a = Engine::new(48000.);
        let mut b = Engine::new(48000.);
        b.disable_idle_skip = true;
        for e in [&mut a, &mut b] {
            e.songs[e.active].channel_count = 64;
            e.songs[e.active].wire_channels = 64;
            e.params.load(&e.songs[e.active], true);
            e.play(0, 0);
        }
        for block in 0..2400 {
            for e in [&mut a, &mut b] {
                if [400, 800, 1200].contains(&block) {
                    e.set_live(
                        c::param_id::channel_param_id(63, 9).unwrap(),
                        if block == 800 {
                            c::channel::SPECS[9].default
                        } else {
                            7.
                        },
                    );
                }
                if block == 1600 {
                    for ch in [16, 32, 63] {
                        e.set_live(c::param_id::channel_param_id(ch, 10).unwrap(), 0.7);
                        e.set_live(c::param_id::channel_param_id(ch, 12).unwrap(), 2.);
                        e.preview_on(ch, 33, 4, 0, 32);
                    }
                }
                e.process(128);
            }
            assert_eq!(a.out_l.map(f32::to_bits), b.out_l.map(f32::to_bits));
            assert_eq!(a.out_r.map(f32::to_bits), b.out_r.map(f32::to_bits));
            assert_eq!(a.extension_rng.map(|r| r.0), b.extension_rng.map(|r| r.0));
            for ch in 0..64 {
                let phase = if a.default_lfo_mask & (1 << ch) != 0 {
                    a.default_lfo_phase
                } else {
                    a.lfos[ch].phase
                };
                assert_eq!(phase.to_bits(), b.lfos[ch].phase.to_bits());
                assert_eq!(a.lfos[ch].from.to_bits(), b.lfos[ch].from.to_bits());
                assert_eq!(a.lfos[ch].to.to_bits(), b.lfos[ch].to.to_bits());
            }
        }
    }

    #[test]
    fn idle_skip_is_bit_exact_through_controls_reactivation_and_detached_tails() {
        for sr in [22050., 48000., 192000.] {
            for os in [false, true] {
                let mut a = Engine::try_new(sr, 1024).unwrap();
                let mut b = Engine::try_new(sr, 1024).unwrap();
                b.disable_idle_skip = true;
                for e in [&mut a, &mut b] {
                    e.songs[e.active].channel_count = 64;
                    e.songs[e.active].wire_channels = 64;
                    e.params.load(&e.songs[e.active], true);
                    e.drive_oversampling = os;
                    e.songs[e.active].instruments[0] = crate::song::Instrument::new(7);
                    e.songs[e.active].instruments[0].p[c::inst_sampler::LOOP] = 1.;
                    assert_eq!(e.sample_alloc(0, 1024, 1, sr), 0);
                    for i in 0..1024 {
                        e.upload[i * 4..i * 4 + 4]
                            .copy_from_slice(&(0.2 * (i as f32 * 0.1).sin()).to_le_bytes());
                    }
                    assert_eq!(e.sample_write(0, 0, 1024), 0);
                    assert_eq!(e.sample_commit(0), 0);
                    let lane = &mut e.songs[e.active].lanes[0][0];
                    lane.target = 738;
                    lane.interp = 1;
                    lane.points[0] = 0;
                    lane.points[1] = 65534;
                    e.play(0, 0);
                }
                let mut skipped = false;
                for frame in 0..18000 {
                    for e in [&mut a, &mut b] {
                        if frame % 997 == 0 {
                            for ch in 0..c::CHANNELS {
                                for (id, value) in [
                                    (17, if frame % 2 == 0 { 200. } else { 0. }),
                                    (19, 6.),
                                    (13, 0.8),
                                    (9, 12.),
                                    (10, 0.2),
                                    (12, 2.),
                                    (22, if frame % 3 == 0 { 0. } else { 2. }),
                                    (23, if frame % 2 == 0 { 100. } else { 8000. }),
                                    (24, if frame % 2 == 0 { 1. } else { 30. }),
                                    (20, if frame % 3 == 0 { 0. } else { 3. }),
                                ] {
                                    e.set_live(
                                        c::param_id::channel_param_id(ch as u32, id as u32)
                                            .unwrap(),
                                        value,
                                    );
                                }
                            }
                        }
                        match frame {
                            1000 | 7000 => {
                                e.preview_on(63, 60, 1, 0, 64);
                                e.preview_on(32, 60, 1, 0, 64);
                                e.preview_on(15, 60, 1, 0, 64);
                                e.preview_on(8, 48, 5, 0, 64);
                            }
                            1200 => {
                                e.set_live(743, 1.);
                            }
                            1300 => {
                                e.sample_free(0);
                            }
                            3000 => {
                                e.preview_off(8);
                                e.set_live(743, 0.);
                            }
                            6500 => {
                                e.panic();
                                e.play(0, 0);
                            }
                            9000 => {
                                e.preview_off(8);
                            }
                            _ => {}
                        }
                        e.process(1);
                    }
                    skipped |= a.channel_drive[0][0].is_idle();
                    assert_eq!(
                        a.out_l[0].to_bits(),
                        b.out_l[0].to_bits(),
                        "{sr} Hz, OS {os}, frame {frame}"
                    );
                    assert_eq!(a.out_r[0].to_bits(), b.out_r[0].to_bits());
                    assert_eq!(a.status, b.status);
                    assert_eq!(a.rng.0, b.rng.0);
                    assert_eq!(a.upper_rng.0, b.upper_rng.0);
                    assert_eq!(a.extension_rng.map(|r| r.0), b.extension_rng.map(|r| r.0));
                }
                assert!(skipped);
                // Materialize the lazy clock before comparing physical ring
                // storage. Zero histories are unchanged; the phase is checked
                // against the independently advanced reference representation.
                if os {
                    for strip in &mut a.channel_drive {
                        for drive in strip {
                            if drive.is_idle() {
                                drive.set_idle_phase(a.drive_phase);
                            }
                        }
                    }
                }
                assert_eq!(a.channel_drive, b.channel_drive);
            }
        }
    }

    #[test]
    fn upper_lfos_and_voices_do_not_consume_the_legacy_rng() {
        let mut a = Engine::new(48000.);
        let mut b = Engine::new(48000.);
        for e in [&mut a, &mut b] {
            e.preview_on(0, 60, 6, 0, 64);
        }
        for ch in 8..16 {
            b.set_live(c::param_id::channel_param_id(ch, 9).unwrap(), 20.);
            b.set_live(c::param_id::channel_param_id(ch, 7).unwrap(), 1.);
            b.preview_on(ch, 60, 6, 0, 64);
        }
        for _ in 0..8000 {
            a.process(1);
            b.process(1);
            assert_eq!(a.rng.0, b.rng.0);
        }
        assert_ne!(a.upper_rng.0, b.upper_rng.0);
    }

    #[test]
    fn oversampling_panic_and_nonfinite_recovery_clear_histories_keep_applied_latency() {
        for limiter in [false, true] {
            let mut e = Engine::new(48000.);
            e.drive_oversampling = true;
            e.limiter.set_enabled(limiter);
            let latency = e.limiter.latency() + 46;
            e.status[st::OUTPUT_LATENCY_FRAMES] = latency;
            for fault in 0..3 {
                for stage in e
                    .channel_drive
                    .iter_mut()
                    .flatten()
                    .chain(&mut e.master_drive)
                {
                    for _ in 0..100 {
                        stage.process::<true>(0.2, 0.7);
                    }
                }
                // This test injects histories directly, bypassing the render
                // path that records which strip histories need clearing.
                e.drive_strips = u64::MAX;
                if fault == 0 {
                    e.panic();
                } else {
                    if fault == 1 {
                        e.params.global[c::global::MASTER_GAIN].value = f32::NAN;
                    } else {
                        e.params.global[c::global::OUTPUT_TRIM].value = f32::INFINITY;
                    }
                    e.process(1);
                    assert_ne!(e.status[st::ERROR_FLAGS] & st::FLAG_NON_FINITE_OUTPUT, 0);
                    e.params.global[c::global::MASTER_GAIN].value = 1.;
                    e.params.global[c::global::OUTPUT_TRIM].value = 1.;
                }
                assert!(e.drive_oversampling);
                assert_eq!(&*e.channel_drive, &[[Drive2x::default(); 2]; c::CHANNELS]);
                assert_eq!(e.master_drive, [Drive2x::default(); 2]);
                e.ack();
                assert_eq!(e.status[st::OUTPUT_LATENCY_FRAMES], latency);
                e.process(128);
                assert!(e.out_l.iter().chain(&e.out_r).all(|x| *x == 0.));
            }
        }
    }

    #[test]
    fn glue_is_after_master_gain_and_before_drive_trim_and_limiter() {
        for limit in [false, true] {
            let mut dry = Engine::new(48000.);
            let mut wet = Engine::new(48000.);
            for e in [&mut dry, &mut wet] {
                e.songs[e.active].instruments[0] = crate::song::Instrument::new(1);
                for (id, value) in [(0, 1.7), (8, 0.), (13, 0.), (20, 0.), (22, 1.), (50, -30.)] {
                    let p = &mut e.params.global[id];
                    p.base = value;
                    p.value = value;
                    p.resolve();
                }
                e.preview_on(0, 36, 1, 0, 64);
            }
            for (id, value) in [(20, 0.6), (22, 1.3), (49, 1.)] {
                let p = &mut wet.params.global[id];
                p.base = value;
                p.value = value;
                p.resolve();
            }
            let mut globals = [0.; 64];
            for s in c::global::SPECS {
                globals[s.index] = wet.params.global[s.index].value;
            }
            wet.glue.clear(true);
            wet.limiter.set_enabled(limit);
            let mut reference = Glue::new(48000., &globals);
            let mut limiter = Limiter::try_new(48000.).unwrap();
            limiter.set_enabled(limit);
            limiter.configure(
                globals[c::global::LIMITER_CEILING_DB],
                globals[c::global::LIMITER_RELEASE_MS],
                48000.,
            );
            for frame in 0..12000 {
                if frame % 16 == 0 {
                    reference.configure(&globals);
                }
                dry.process(1);
                wet.process(1);
                let expected = reference
                    .process([dry.out_l[0], dry.out_r[0]], true)
                    .unwrap();
                let expected = expected.map(|x| master_output(x, 0.6, 1.3));
                let expected = limiter.process(expected);
                assert_eq!([wet.out_l[0], wet.out_r[0]], expected);
            }
        }
    }

    #[test]
    fn glue_coefficients_only_refresh_on_absolute_grid_despite_dirty_edits() {
        let mut e = Engine::new(48000.);
        e.process(1);
        let original = e.glue;
        e.set_live(c::global::GLUE_DETECTOR_HP_HZ as u32, 300.);
        e.process(15);
        assert_eq!(e.glue, original);
        e.process(1);
        assert_ne!(e.glue, original);
    }

    #[test]
    fn song_ramps_keep_the_absolute_coefficient_grid_without_dirtying() {
        use crate::song::{SongLane, SongPoint};
        let mut e = Engine::new(48000.);
        let song = &mut e.songs[e.active];
        song.song_lanes[0] = SongLane {
            target: c::global::GLUE_DETECTOR_HP_HZ as u16,
            interp: 1,
            count: 2,
            offset: 0,
        };
        song.song_points[0] = SongPoint {
            position: 0,
            value: 0,
        };
        song.song_points[1] = SongPoint {
            position: 1,
            value: 65534,
        };
        e.play(0, 0);
        for _ in 0..3 {
            e.process(1); // absolute grid frame
            let original = e.glue;
            let target = e.params.global[c::global::GLUE_DETECTOR_HP_HZ].seq;
            for _ in 0..15 {
                // Observe immediately after automation, before DSP consumes dirty.
                e.clock();
                assert!(!e.dirty);
                e.process(1);
                assert_eq!(e.glue, original);
            }
            assert_ne!(e.params.global[c::global::GLUE_DETECTOR_HP_HZ].seq, target);
        }
    }

    #[test]
    fn glue_panic_and_nonfinite_output_recovery_clear_all_history() {
        for enabled in [false, true] {
            let mut e = Engine::new(48000.);
            e.set_live(
                c::global::GLUE_ENABLED as u32,
                if enabled { 1. } else { 0. },
            );
            e.process(1);
            let mut cleared = e.glue;
            cleared.clear(enabled);
            for _ in 0..1000 {
                e.glue.process([1., -0.5], enabled).unwrap();
            }
            e.panic();
            assert_eq!(e.glue, cleared);
            for _ in 0..1000 {
                e.glue.process([1., -0.5], enabled).unwrap();
            }
            // Corrupt the pre-glue master bus, then repair it after recovery.
            let param = &mut e.params.global[c::global::MASTER_GAIN];
            param.value = f32::NAN;
            e.process(1);
            assert_eq!(
                e.status[st::ERROR_FLAGS] & st::FLAG_NON_FINITE_OUTPUT,
                st::FLAG_NON_FINITE_OUTPUT
            );
            assert_eq!(e.glue, cleared);
            assert_eq!(e.out_l[0], 0.);
            assert_eq!(e.out_r[0], 0.);
            e.params.global[c::global::MASTER_GAIN].value = 1.;
            e.process(128);
            assert!(e.out_l.iter().chain(&e.out_r).all(|x| x.is_finite()));
        }
    }

    #[test]
    fn master_zero_drive_is_bit_exact_bypass() {
        for x in [
            0.,
            -0.,
            f32::MIN_POSITIVE,
            -1e-20,
            0.001,
            -0.5,
            1.,
            -2.,
            f32::MAX,
        ] {
            assert_eq!(master_output(x, 0., 1.).to_bits(), x.to_bits());
        }
    }

    #[test]
    fn master_drive_has_unity_small_signal_gain_and_post_saturation_trim() {
        for drive in [0., 0.01, 0.25, 0.5, 1.] {
            for x in [-1e-5, 1e-5] {
                assert!((master_output(x, drive, 1.) / x - 1.).abs() < 1e-6);
            }
            for trim in [0., 0.25, 0.5, 1., 2.] {
                for x in [-2., -0.5, 0., 0.5, 2.] {
                    assert_eq!(
                        master_output(x, drive, trim),
                        master_output(x, drive, 1.) * trim
                    );
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "engine_shaping_tests.rs"]
mod shaping_tests;

#[cfg(test)]
#[path = "note_chase_tests.rs"]
mod note_chase_tests;

#[cfg(test)]
#[path = "engine_m14_tests.rs"]
mod m14_tests;

#[cfg(test)]
mod m16_tests {
    use super::*;
    #[test]
    fn ignored_live_writes_do_not_refresh_a_ramping_filter() {
        for version in [14, 15] {
            let mut a = Engine::new(48000.);
            let mut b = Engine::new(48000.);
            for e in [&mut a, &mut b] {
                e.songs[0].version = version;
                e.params.load(&e.songs[0], true);
                e.preview_on(0, 33, 6, 0, 32);
                e.process(128);
                e.set_live(c::param_id::channel_param_id(0, 2).unwrap(), 100.);
            }
            for frame in 0..2048 {
                for id in [
                    63,
                    64,
                    255,
                    282,
                    767,
                    768,
                    1024,
                    2047,
                    2048,
                    3583,
                    3584,
                    u32::MAX,
                ] {
                    b.set_live(id, 500.);
                }
                b.set_live(c::param_id::channel_param_id(0, 2).unwrap(), f32::INFINITY);
                if version == 15 {
                    b.set_live(c::global::DUCK_SOURCE as u32, 16.);
                    b.set_live(c::global::DUCK_SOURCE as u32, 63.);
                }
                a.process(1);
                b.process(1);
                assert_eq!(
                    a.out_l[0].to_bits(),
                    b.out_l[0].to_bits(),
                    "v{version} frame {frame}"
                );
                assert_eq!(a.out_r[0].to_bits(), b.out_r[0].to_bits());
                assert_eq!(a.status, b.status);
            }
        }
    }
    #[test]
    fn default_padding_preserves_pcm_and_all_shared_random_draws() {
        let mut a = Engine::new(48000.);
        let mut b = Engine::new(48000.);
        b.songs[0].channel_count = 64;
        b.songs[0].wire_channels = 64;
        b.params.load(&b.songs[0], true);
        for e in [&mut a, &mut b] {
            for ch in 0..16 {
                e.preview_on(ch, 33, 6, 0, 32);
                e.set_live(c::param_id::channel_param_id(ch, 12).unwrap(), 2.);
                e.set_live(c::param_id::channel_param_id(ch, 10).unwrap(), 0.3);
            }
        }
        for _ in 0..1000 {
            a.process(128);
            b.process(128);
            assert_eq!(a.out_l.map(f32::to_bits), b.out_l.map(f32::to_bits));
            assert_eq!(a.out_r.map(f32::to_bits), b.out_r.map(f32::to_bits));
            assert_eq!(a.rng.0, b.rng.0);
            assert_eq!(a.upper_rng.0, b.upper_rng.0);
        }
    }
    #[test]
    fn extension_stream_seeds_wraps_and_voice_draws_are_isolated() {
        let mut e = Engine::new(48000.);
        e.songs[0].channel_count = 64;
        e.params.load(&e.songs[0], true);
        for ch in 16..64 {
            let mut rng = Rng::new(scheduler::probability_hash(
                e.songs[0].seed ^ 0xa511e9b3,
                0,
                0,
                ch as u32,
                0,
            ));
            let from = rng.bipolar();
            let to = rng.bipolar();
            assert_eq!(e.lfos[ch].from.to_bits(), from.to_bits());
            assert_eq!(e.lfos[ch].to.to_bits(), to.to_bits());
            assert_eq!(e.extension_rng[ch - 16].0, rng.0);
        }
        let mut reference = Engine::new(48000.);
        reference.songs[0].channel_count = 64;
        reference.params.load(&reference.songs[0], true);
        e.set_live(c::param_id::channel_param_id(63, 9).unwrap(), 20.);
        e.preview_on(63, 33, 6, 0, 32);
        for _ in 0..1000 {
            e.process(128);
            reference.process(128);
            assert_eq!(e.rng.0, reference.rng.0);
            assert_eq!(e.upper_rng.0, reference.upper_rng.0);
            assert_eq!(
                e.extension_rng[..47]
                    .iter()
                    .map(|r| r.0)
                    .collect::<Vec<_>>(),
                reference.extension_rng[..47]
                    .iter()
                    .map(|r| r.0)
                    .collect::<Vec<_>>()
            );
        }
        assert_ne!(e.extension_rng[47].0, reference.extension_rng[47].0);
    }
}

#[cfg(test)]
#[path = "engine_m17_tests.rs"]
mod engine_m17_tests;
#[cfg(test)]
mod m18_tests {
    use super::*;
    #[test]
    fn m19_high_slots_preserve_forced_strip_oracle_and_cache_rotation() {
        for populated in [false, true] {
            let mut a = setup(48000.);
            let mut b = setup(48000.);
            b.disable_idle_skip = true;
            for e in [&mut a, &mut b] {
                e.songs[0].version = 18;
                e.songs[0].instrument_count = 64;
                for slot in 0..64 {
                    e.songs[0].instruments[slot] =
                        crate::song::Instrument::new(1 + slot as u32 % 8);
                }
                if !populated {
                    e.songs[0].inserts.fill([crate::song::Insert::default(); 4]);
                    for chain in &mut e.inserts {
                        for slot in chain {
                            slot.install(crate::song::Insert::default(), 48000., false);
                        }
                    }
                }
                e.params.load(&e.songs[0], true);
            }
            for block in 0..1200 {
                for e in [&mut a, &mut b] {
                    if !(400..800).contains(&block) {
                        e.preview_on((block % 32) as u32, 33, (1 + block % 64) as u32, 15, 32);
                    }
                    if block == 400 {
                        e.panic();
                    }
                    e.process(128);
                }
                for (side, actual, expected) in
                    [("left", &a.out_l, &b.out_l), ("right", &a.out_r, &b.out_r)]
                {
                    for (i, (actual, expected)) in actual.iter().zip(expected).enumerate() {
                        assert_eq!(actual.to_bits(), expected.to_bits(), "{side} {block}/{i}");
                    }
                }
            }
        }
    }

    fn setup(sr: f32) -> Engine {
        let mut e = Engine::new(sr);
        e.songs[0].version = 17;
        e.songs[0].channel_count = 64;
        e.songs[0].wire_channels = 64;
        for ch in [0, 31, 63] {
            for slot in 0..4 {
                let record = &mut e.songs[0].inserts[ch][slot];
                record.kind = 1;
                for p in c::insert_eq::SPECS {
                    record.p[p.index] = p.default;
                }
                record.p[2] = slot as f32;
                record.p[4] = -9.;
                record.p[5] = 12.;
            }
            e.songs[0].channels[ch][22] = 1.;
            e.songs[0].channels[ch][23] = 100.;
            e.songs[0].channels[ch][24] = 1.;
            e.songs[0].channels[ch][26] = 150.;
            e.songs[0].channels[ch][10] = 0.6;
            e.songs[0].channels[ch][11] = 4.;
            e.songs[0].channels[ch][12] = 3.;
            e.songs[0].channels[ch][16] = 1.;
        }
        e.params.load(&e.songs[0], true);
        for ch in 0..64 {
            for slot in 0..4 {
                e.inserts[ch][slot].install(e.songs[0].inserts[ch][slot], sr, false);
            }
        }
        e.dirty = true;
        e
    }
    #[test]
    fn new_paths_idle_skip_matches_forced_processing_through_edits_and_reset() {
        for sr in [22050., 48000., 96000.] {
            let mut a = setup(sr);
            let mut b = setup(sr);
            b.disable_idle_skip = true;
            for frame in 0..24000 {
                for e in [&mut a, &mut b] {
                    for ch in [0, 31, 63] {
                        let base = 8192 + ch * 64;
                        match frame {
                            0 | 9000 => e.preview_on(ch, 33, 4, 0, 32),
                            200 => e.set_live(base + 2, 4.),
                            250 => e.set_live(base + 2, 5.),
                            300 => e.set_live(base + 2, 1.),
                            1000 => e.set_live(base, 0.),
                            1800 => e.set_live(base, 1.),
                            2000 => e.set_live(base + 1, 0.),
                            3000 => e.set_live(base + 1, 1.),
                            4000 => {
                                e.set_live(c::param_id::channel_param_id(ch, 26).unwrap(), 20000.)
                            }
                            4400 => {
                                e.set_live(c::param_id::channel_param_id(ch, 26).unwrap(), 400.)
                            }
                            5000 => e.preview_off(ch),
                            6000 => e.set_live(c::param_id::channel_param_id(ch, 12).unwrap(), 5.),
                            8000 => e.panic(),
                            13000 => e.stop(),
                            18000 => e.panic(),
                            _ => {}
                        }
                    }
                    e.process(1);
                }
                assert_eq!(
                    [a.out_l[0].to_bits(), a.out_r[0].to_bits()],
                    [b.out_l[0].to_bits(), b.out_r[0].to_bits()],
                    "sr={sr}, frame={frame}"
                );
            }
        }
    }
    /// One channel for each of the newer types, with four slots of it. Channel 5
    /// has only a compressor that listens to channel 0, and starts silent.
    fn setup_effects(sr: f32) -> Engine {
        let mut e = Engine::new(sr);
        e.songs[0].version = 17;
        e.songs[0].channel_count = 64;
        e.songs[0].wire_channels = 64;
        for (ch, kind) in [(0, 2), (1, 3), (2, 4), (63, 3), (5, 2)] {
            for slot in 0..if ch == 5 { 1 } else { 4 } {
                let record = &mut e.songs[0].inserts[ch][slot];
                record.kind = kind;
                for p in c::insert_specs(kind).unwrap() {
                    record.p[p.index] = p.default;
                }
                match kind {
                    2 if ch == 5 => record.p[c::insert_compressor::SOURCE] = 0.,
                    3 => record.p[c::insert_chorus::FEEDBACK] = 0.2 * slot as f32,
                    _ => {}
                }
            }
        }
        e.params.load(&e.songs[0], true);
        for ch in 0..64 {
            for slot in 0..4 {
                e.inserts[ch][slot].install(e.songs[0].inserts[ch][slot], sr, false);
            }
        }
        e.dirty = true;
        e
    }
    #[test]
    fn newer_effects_idle_skip_matches_forced_processing_through_edits_and_reset() {
        for sr in [22050., 48000.] {
            let mut a = setup_effects(sr);
            let mut b = setup_effects(sr);
            b.disable_idle_skip = true;
            let mut heard = 0f32;
            for frame in 0..40000 {
                for e in [&mut a, &mut b] {
                    for ch in [0, 1, 2, 63] {
                        let base = 8192 + ch * 64;
                        match frame {
                            0 | 12000 | 30000 => e.preview_on(ch, 33, 4, 0, 32),
                            700 => e.set_live(base + 2, 1.),
                            1000 => e.set_live(base + 16, 0.),
                            1900 => e.set_live(base + 16, 1.),
                            2000 => e.set_live(base + 1, 0.3),
                            2500 => e.set_live(base + 5, 3.),
                            3000 => e.preview_off(ch),
                            9000 => e.panic(),
                            14000 => e.stop(),
                            20000 => e.set_live(base + 32 + 2, 0.),
                            _ => {}
                        }
                    }
                    // Channel 5 wakes while the compressor above is still held down.
                    if frame == 12200 {
                        e.preview_on(5, 45, 4, 0, 32);
                    }
                    e.process(1);
                }
                heard = heard.max(a.out_l[0].abs());
                assert_eq!(
                    [a.out_l[0].to_bits(), a.out_r[0].to_bits()],
                    [b.out_l[0].to_bits(), b.out_r[0].to_bits()],
                    "sr={sr}, frame={frame}"
                );
            }
            assert!(heard > 0.01 && heard.is_finite());
        }
    }
    #[test]
    fn legacy_jump_bookkeeping_at_boundaries_matches_sample_oracle() {
        for sr in [22050., 48000., 96000.] {
            let mut actual = setup(sr);
            let mut reference = setup(sr);
            for e in [&mut actual, &mut reference] {
                e.songs[0].bpm = 240.;
                for (lane, ch) in [0, 31, 63].into_iter().enumerate() {
                    e.songs[0].lanes[0][lane].target =
                        c::param_id::channel_param_id(ch, 12).unwrap() as u16;
                    for row in 0..64 {
                        let shape = [0, 3, 1, 4, 2, 5][row % 6];
                        e.songs[0].lanes[0][lane].points[row] = ((shape * 65534 + 2) / 5) as u16;
                    }
                    e.songs[0].channels[ch as usize][16] = if ch == 31 { 0. } else { 1. };
                }
                e.params.load(&e.songs[0], true);
                e.play(0, 0);
                for ch in [0, 31, 63] {
                    e.preview_on(ch, 33, 4, 0, 32);
                }
            }
            for block in 0..5000 {
                for e in [&mut actual, &mut reference] {
                    if block % 73 == 0 {
                        e.set_live(
                            c::param_id::channel_param_id(31, 12).unwrap(),
                            if block % 2 == 0 { f32::NAN } else { 3. },
                        );
                    }
                    if block % 197 == 0 {
                        e.set_live(c::global::DRIVE_OVERSAMPLING as u32, (block % 2) as f32);
                    }
                }
                let n = [1, 17, 128, 63][block % 4];
                actual.process(n);
                for i in 0..n {
                    reference.clock();
                    let (l, r) = reference.sample();
                    assert_eq!(
                        [actual.out_l[i].to_bits(), actual.out_r[i].to_bits()],
                        [l.to_bits(), r.to_bits()],
                        "sr={sr} block={block} sample={i}"
                    );
                    reference.frame += 1;
                }
            }
        }
    }
    #[test]
    fn song_chord_negative_microtime_ratchets_keep_frozen_payload() {
        let mut e = setup(48000.);
        e.songs[0].chords[15] = crate::song::SongChord {
            count: 5,
            intervals: [0, 5, 8, 12, 17, 0],
        };
        e.songs[0].cells[64] =
            crate::song::Cell([59, 5, 32, 15, 255, 0, 208, 2, b'X', 0x21, b'G', 6]);
        e.play(0, 0);
        e.songs[0].chords[15] = crate::song::SongChord {
            count: 1,
            intervals: [48, 0, 0, 0, 0, 0],
        };
        let mut count = 0;
        while let Some(event) = e.queue.pop_due(u64::MAX) {
            if !event.gate {
                assert_eq!(event.hit.song_chord.unwrap().count, 5);
                assert_eq!(scheduler::hit_members(&event.hit, true).1, 5);
                count += 1;
            }
        }
        assert_eq!(count, 3);
    }
}
