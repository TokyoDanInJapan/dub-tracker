//! Per-sample control updates, channel strips and master output.
use super::{
    c, channel, dsp, global, master_output, st, Bell, Drive2x, Engine, HighPass, ReturnTone, Svf,
};
use c::{lfo_shape, lfo_target};

#[derive(Default)]
struct Mix {
    dry: [f32; 2],
    delay_in: [f32; 2],
    reverb_in: [f32; 2],
}

impl Engine {
    pub(super) fn sample_inner<const INSERTS: bool, const MODERN: bool>(
        &mut self,
        record_legacy: bool,
    ) -> (f32, f32) {
        let insert_frame = self.audio_frame();
        let refresh = self.dirty || self.audio_frame() & 15 == 0;
        self.dirty = false;

        self.advance_globals();
        self.update_synced_beats();
        let extent = self.songs[self.active]
            .channel_count
            .max(c::FIXED_LAYOUT_CHANNELS);
        let extent_mask = u64::MAX >> (64 - extent);

        self.advance_controls::<MODERN>(extent_mask, refresh, record_legacy);
        if refresh {
            self.configure_returns_and_ducking();
        }
        if INSERTS
            && (self.params.insert_awake != 0 || (refresh && self.params.insert_refresh != 0))
        {
            Self::prepare_inserts(
                &mut self.params,
                &mut self.inserts,
                &mut self.idle_strips,
                &mut self.reset_strips,
                self.sr,
                refresh,
            );
        }
        let hidden = self.hidden();
        self.voices.render_samples_cached(
            &self.songs[self.active],
            &mut self.rng,
            &mut self.upper_rng,
            &mut self.extension_rng,
            refresh,
            &self.samples,
        );

        self.advance_ducking();
        let independent = self.global_values[global::DUCK_ROUTING] == 1.;
        let mix =
            self.mix_channels::<INSERTS, MODERN>(extent_mask, insert_frame, hidden, independent);
        let out = self.mix_returns(mix, independent);
        self.master_output(out)
    }

    fn advance_globals(&mut self) {
        const GLOBAL_MASK: u64 = {
            let mut mask = 0;
            let mut i = 0;
            while i < global::SPECS.len() {
                mask |= 1u64 << global::SPECS[i].index;
                i += 1;
            }
            mask
        };
        // These two output controls also form the per-sample nonfinite
        // recovery boundary, including direct diagnostic fault injection.
        let mut globals = (std::mem::take(&mut self.params.global_dirty)
            | self.moving_globals
            | (1 << global::MASTER_GAIN)
            | (1 << global::OUTPUT_TRIM))
            & GLOBAL_MASK;
        #[cfg(test)]
        if self.disable_idle_skip {
            globals = GLOBAL_MASK;
        }
        self.moving_globals = 0;
        while globals != 0 {
            let index = globals.trailing_zeros() as usize;
            globals &= globals - 1;
            let p = &mut self.params.global[index];
            #[cfg(test)]
            if self.disable_idle_skip {
                p.forget_fixed_point();
            }
            p.tick();
            self.global_values[index] = p.value;
            if !p.is_stationary() {
                self.moving_globals |= 1 << index;
            }
        }
        let g = &self.global_values;
        if self.audio_frame() & 15 == 0 {
            self.glue.configure(g);
        }
    }

    fn update_synced_beats(&mut self) {
        if let Some(row) = &self.current {
            // The scheduled boundary is ceil(start), translated on the same
            // private source clock as audio. Every addressed row starts at
            // fraction zero, including song/pattern wraps and chased launches.
            let elapsed = self.audio_frame().wrapping_sub(row.frame_at(0.)) as f64;
            let fraction = (elapsed / row.length).clamp(0., 1.);
            self.synced_beats = (row.song_position as f64 + fraction) / 4.;
        }
    }

    fn advance_controls<const MODERN: bool>(
        &mut self,
        extent_mask: u64,
        refresh: bool,
        record_legacy: bool,
    ) {
        let update = std::mem::take(&mut self.params.control_dirty) | self.moving_controls;
        self.moving_controls = 0;
        self.advance_lfo_clocks(extent_mask);
        let mut controls =
            (update | if refresh { self.coefficient_dirty } else { 0 }) & extent_mask;
        #[cfg(test)]
        if self.disable_idle_skip {
            controls = extent_mask;
        }
        self.reset_strips |= controls;
        while controls != 0 {
            let ch = controls.trailing_zeros() as usize;
            controls &= controls - 1;
            let advance = update & (1u64 << ch) != 0;
            #[cfg(test)]
            let advance = advance || self.disable_idle_skip;
            if self.default_lfo_mask & (1 << ch) != 0 {
                self.lfos[ch].phase = self.default_lfo_phase;
            }

            if advance {
                self.coefficient_dirty |= 1u64 << ch;
                let (wave, modulated) = self.channel_lfo::<MODERN>(ch, record_legacy);
                self.advance_channel_params(ch, wave, modulated);
            }
            self.prepare_strip::<MODERN>(ch, advance, refresh);
        }
    }

    fn advance_lfo_clocks(&mut self, extent_mask: u64) {
        #[cfg(test)]
        if self.disable_idle_skip {
            self.default_lfo_mask = 0;
        }
        let mut rates = std::mem::take(&mut self.params.rate_dirty) & extent_mask;
        #[cfg(test)]
        if self.disable_idle_skip {
            rates = extent_mask;
        }
        while rates != 0 {
            let ch = rates.trailing_zeros() as usize;
            rates &= rates - 1;
            let step = self.params.channel[ch][channel::LFO_RATE].target as f64 / self.sr as f64;
            if self.default_lfo_mask & (1 << ch) != 0 && step != self.default_lfo_step {
                self.lfos[ch].phase = self.default_lfo_phase;
                self.default_lfo_mask &= !(1 << ch);
            }
            self.lfos[ch].step = step;
        }
        self.default_lfo_phase += self.default_lfo_step;
        let wrapped = self.default_lfo_phase >= 1.;
        if wrapped {
            self.default_lfo_phase -= 1.;
        }
        let mut clocks = extent_mask & !self.default_lfo_mask;
        while clocks != 0 {
            let ch = clocks.trailing_zeros() as usize;
            clocks &= clocks - 1;
            let l = &mut self.lfos[ch];
            l.phase += l.step;
            if l.phase >= 1. {
                l.phase -= 1.;
                l.from = l.to;
                l.to = if ch < c::blob::LEGACY_CHANNELS {
                    self.rng.bipolar()
                } else if ch < c::FIXED_LAYOUT_CHANNELS {
                    self.upper_rng.bipolar()
                } else {
                    self.extension_rng[ch - c::FIXED_LAYOUT_CHANNELS].bipolar()
                };
            }
        }
        if wrapped {
            let mut clocks = self.default_lfo_mask & extent_mask;
            while clocks != 0 {
                let ch = clocks.trailing_zeros() as usize;
                clocks &= clocks - 1;
                self.lfos[ch].from = self.lfos[ch].to;
                self.lfos[ch].to = self.extension_rng[ch - c::FIXED_LAYOUT_CHANNELS].bipolar();
            }
        }
    }

    fn channel_lfo<const MODERN: bool>(&mut self, ch: usize, record_legacy: bool) -> (f32, bool) {
        let l = &self.lfos[ch];
        let p = &self.params.channel[ch];
        let modulated = p[channel::LFO_DEPTH].value != 0. || p[channel::LFO_DEPTH].target != 0.;
        let sync = p[channel::LFO_SYNC].target as usize;
        let wave = if !modulated {
            0.
        } else if MODERN && p[channel::LFO_SHAPE].target >= 3. {
            let position = if sync == 0 {
                l.phase
            } else {
                self.synced_beats / crate::shaping::DIVISIONS[sync]
                    + p[channel::LFO_PHASE].target as f64
            };
            self.jumps[ch].wave(
                position,
                p[channel::LFO_SHAPE].target as u32,
                sync,
                if sync == 0 {
                    0.
                } else {
                    p[channel::LFO_PHASE].target
                },
                self.sr,
                false,
            )
        } else if sync != 0 {
            self.synced_lfos[ch].wave_shifted(
                self.synced_beats,
                sync,
                p[channel::LFO_SHAPE].target as u32,
                self.songs[self.active].seed,
                ch,
                p[channel::LFO_PHASE].target,
            )
        } else {
            match p[channel::LFO_SHAPE].target as u32 {
                lfo_shape::SINE => dsp::sine(l.phase as f32),
                lfo_shape::TRIANGLE => (1. - 4. * (l.phase - 0.5).abs()) as f32,
                _ => {
                    let t = (l.phase * l.phase * (3. - 2. * l.phase)) as f32;
                    l.from + (l.to - l.from) * t
                }
            }
        };
        if !modulated {
            self.jumps[ch].clear();
        } else if record_legacy && (!MODERN || p[channel::LFO_SHAPE].target < 3.) {
            self.jumps[ch].legacy(wave, true);
        }
        (wave, modulated)
    }

    #[inline(always)]
    fn advance_channel_params(&mut self, ch: usize, wave: f32, modulated: bool) {
        let values = &mut self.channel_values[ch];
        let p = &mut self.params.channel[ch];
        self.volume_gains[ch] = 1.;
        self.voices.pitch_ratios[ch] = 1.;
        let lfo_target = p[channel::LFO_TARGET].target as usize;
        let target = [
            channel::CUTOFF,
            channel::DELAY_SEND,
            channel::REVERB_SEND,
            channel::PAN,
            usize::MAX,
            usize::MAX,
        ][lfo_target];
        let depth = p[channel::LFO_DEPTH].value;
        let mut mask = (std::mem::take(&mut self.params.control_params[ch])
            | self.moving_params[ch])
            & ((1 << channel::SPECS.len()) - 1);
        if target < 32 && depth > 0. {
            mask |= 1 << target;
        }
        #[cfg(test)]
        if self.disable_idle_skip {
            mask = (1 << channel::SPECS.len()) - 1;
        }
        let pan_changed = mask & (1 << channel::PAN) != 0;
        let mut moving = 0;
        while mask != 0 {
            let index = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            let s = &channel::SPECS[index];
            debug_assert_eq!(s.index, index);
            #[cfg(test)]
            if self.disable_idle_skip {
                p[s.index].forget_fixed_point();
            }
            if s.index == target && depth > 0. {
                p[s.index].modulate(s, wave * depth);
            } else {
                p[s.index].tick();
            }
            values[s.index] = p[s.index].value;
            if !p[s.index].is_stationary() {
                moving |= 1 << s.index;
            }
        }
        if pan_changed {
            self.channel_pan[ch] = [
                ((1. - values[channel::PAN]) * 0.5).sqrt(),
                ((1. + values[channel::PAN]) * 0.5).sqrt(),
            ];
        }
        self.voices.pitch_enabled[ch] =
            lfo_target == lfo_target::PITCH as usize && p[channel::LFO_DEPTH].value != 0.;
        if lfo_target == lfo_target::VOLUME as usize {
            self.volume_gains[ch] = 1. - p[channel::LFO_DEPTH].value * (1. - wave) / 2.;
        } else if lfo_target == lfo_target::PITCH as usize && p[channel::LFO_DEPTH].value != 0. {
            self.voices.pitch_ratios[ch] = 2f32.powf(wave * p[channel::LFO_DEPTH].value);
        }
        self.moving_params[ch] = moving;
        if modulated || moving != 0 {
            self.moving_controls |= 1u64 << ch;
        }
    }

    fn prepare_strip<const MODERN: bool>(&mut self, ch: usize, advance: bool, refresh: bool) {
        let values = &self.channel_values[ch];
        let p = &self.params.channel[ch];
        if advance || (refresh && self.coefficient_dirty & (1u64 << ch) != 0) {
            if MODERN {
                self.wideners[ch].prepare(
                    values[channel::WIDTH],
                    values[channel::WIDTH_HZ],
                    values[channel::WIDTH_MS],
                    refresh,
                );
            } else {
                self.wideners[ch].prepare_legacy(
                    values[channel::WIDTH],
                    values[channel::WIDTH_HZ],
                    values[channel::WIDTH_MS],
                    refresh,
                );
            }
        }
        if MODERN {
            self.wideners[ch].prepare_top(p[channel::WIDTH_TOP_HZ].target, refresh);
            if self.wideners[ch].top_moving() {
                self.moving_controls |= 1 << ch;
            }
        }
        if refresh && self.coefficient_dirty & (1u64 << ch) != 0 {
            self.coefficient_dirty &= !(1u64 << ch);
            self.high_pass[ch].configure(
                values[channel::HP_HZ],
                p[channel::HP_HZ].target > 0.,
                self.sr,
            );
            self.channel_eq[ch].configure_q(
                values[channel::EQ_HZ],
                values[channel::EQ_DB],
                values[channel::EQ_Q],
                self.sr,
            );
            Svf::configure_pair(
                &mut self.filters[ch],
                values[channel::CUTOFF],
                values[channel::RESONANCE],
                self.sr,
            );
        }
        // Coefficient/gain changes cannot wake zero DSP histories. Width
        // preparation can start a tap fade, and HP configuration can start
        // a wet ramp: those clocks must keep processing even without input.
        if !self.high_pass[ch].controls_settled()
            || !(if MODERN {
                self.wideners[ch].is_idle()
            } else {
                self.wideners[ch].is_idle_legacy()
            })
            || !p[channel::WIDTH].is_stationary()
            || !p[channel::WIDTH_HZ].is_stationary()
        {
            self.idle_strips &= !(1u64 << ch);
        }
    }

    fn configure_returns_and_ducking(&mut self) {
        let g = &self.global_values;
        self.tape.configure(g, self.songs[self.active].bpm);
        self.plate.configure(g);
        self.return_tone[0].configure(
            g[global::DELAY_EQ_HZ],
            g[global::DELAY_EQ_DB],
            g[global::RETURN_WIDTH_SPLIT_HZ],
            self.sr,
        );
        self.return_tone[1].configure(
            g[global::REVERB_EQ_HZ],
            g[global::REVERB_EQ_DB],
            g[global::RETURN_WIDTH_SPLIT_HZ],
            self.sr,
        );
        self.attack = 1. - (-1. / (g[global::DUCK_ATTACK] * self.sr)).exp();
        self.release = 1. - (-1. / (g[global::DUCK_RELEASE] * self.sr)).exp();
    }

    fn advance_ducking(&mut self) {
        let (bus, _) = self.voices.rendered_buses();
        let g = &self.global_values;
        let source = g[global::DUCK_SOURCE] as usize;
        let level = if source < self.songs[self.active].channel_count {
            bus[source][0].abs().max(bus[source][1].abs()).min(1.)
        } else {
            0.
        };
        self.duck = dsp::zap(
            self.duck
                + if level > self.duck {
                    self.attack
                } else {
                    self.release
                } * (level - self.duck),
        );
    }

    fn mix_channels<const INSERTS: bool, const MODERN: bool>(
        &mut self,
        extent_mask: u64,
        insert_frame: u64,
        hidden: bool,
        independent: bool,
    ) -> Mix {
        let mut mix = Mix::default();
        let rendered_mask = self.voices.rendered_mask;
        let mut strips = (!self.idle_strips | rendered_mask) & extent_mask;
        #[cfg(test)]
        if self.disable_idle_skip {
            strips = extent_mask;
        }
        while strips != 0 {
            let ch = strips.trailing_zeros() as usize;
            strips &= strips - 1;
            self.idle_strips &= !(1u64 << ch);
            // Control time always advances, including on exactly silent strips.
            self.high_pass[ch].tick();
            if self.strip_idle::<INSERTS, MODERN>(ch) {
                if self.high_pass[ch].controls_settled() {
                    self.idle_strips |= 1u64 << ch;
                }
                continue;
            }
            self.reset_strips |= 1u64 << ch;
            if self.drive_oversampling {
                self.drive_strips |= 1u64 << ch;
            }

            let peak = self.mix_strip::<INSERTS, MODERN>(ch, insert_frame, independent, &mut mix);
            if !hidden && peak > f32::from_bits(self.status[12 + ch]) {
                self.status[12 + ch] = peak.to_bits();
                self.meter_dirty |= 1u64 << ch;
            }
        }
        if self.drive_oversampling {
            self.drive_phase = if self.drive_phase == 23 {
                0
            } else {
                self.drive_phase + 1
            };
        }
        mix
    }

    fn strip_idle<const INSERTS: bool, const MODERN: bool>(&self, ch: usize) -> bool {
        let (bus, throws) = self.voices.rendered_buses();
        let idle = bus[ch] == [0.; 2]
            && throws[ch] == [0.; 2]
            && self.high_pass[ch].is_idle()
            && self.filters[ch].iter().all(Svf::is_idle)
            && self.channel_eq[ch].is_idle()
            && (!INSERTS
                || self.params.insert_channels & (1 << ch) == 0
                || self.inserts[ch].iter().all(crate::inserts::Slot::is_idle))
            && (if MODERN {
                self.wideners[ch].is_idle()
            } else {
                self.wideners[ch].is_idle_legacy()
            })
            && self.channel_drive[ch].iter().all(Drive2x::is_idle)
            && self.params.channel[ch][channel::WIDTH].is_stationary()
            && self.params.channel[ch][channel::WIDTH_HZ].is_stationary();
        #[cfg(test)]
        let idle = idle && !self.disable_idle_skip;
        idle
    }

    fn mix_strip<const INSERTS: bool, const MODERN: bool>(
        &mut self,
        ch: usize,
        insert_frame: u64,
        independent: bool,
        mix: &mut Mix,
    ) -> f32 {
        let g = &self.global_values;
        let p = &self.channel_values[ch];
        let unmuted = 1. - p[channel::MUTE];
        let gain = p[channel::VOLUME]
            * unmuted
            * (1. - g[global::DUCK_DEPTH] * p[channel::DUCK_AMOUNT] * self.duck);
        let pan = self.channel_pan[ch];
        let send_gain = p[channel::VOLUME] * unmuted;
        let delay_duck =
            1. - g[global::DUCK_DEPTH] * p[channel::DELAY_SEND_DUCK_AMOUNT] * self.duck;
        let reverb_duck =
            1. - g[global::DUCK_DEPTH] * p[channel::REVERB_SEND_DUCK_AMOUNT] * self.duck;
        let throw_duck = if independent {
            1. - g[global::DUCK_DEPTH] * p[channel::THROW_DUCK_AMOUNT] * self.duck
        } else {
            1.
        };

        let strip =
            self.process_strip::<INSERTS>(ch, insert_frame, unmuted, throw_duck, &mut mix.delay_in);
        let p = &self.channel_values[ch];
        let Mix {
            dry,
            delay_in,
            reverb_in,
        } = mix;
        let mut peak = 0f32;
        let width = p[channel::WIDTH];
        let injection = if width != 0. {
            let mid = (strip[0] * pan[0] + strip[1] * pan[1]) * 0.5;
            if MODERN {
                self.wideners[ch].process(mid, width)
            } else {
                self.wideners[ch].process_legacy(mid, width)
            }
        } else {
            0.
        };
        let (dry_pair, send_pair) = crate::width::route(
            strip,
            pan,
            gain,
            send_gain,
            if width != 0. { Some(injection) } else { None },
        );
        for side in 0..2 {
            let x = dry_pair[side];
            let send = send_pair[side];
            peak = peak.max(x.abs());
            dry[side] += x;
            if independent {
                delay_in[side] += send * p[channel::DELAY_SEND] * delay_duck;
                reverb_in[side] += send * p[channel::REVERB_SEND] * reverb_duck;
            } else {
                delay_in[side] += x * p[channel::DELAY_SEND];
                reverb_in[side] += x * p[channel::REVERB_SEND];
            }
        }
        peak
    }

    #[inline(always)]
    fn process_strip<const INSERTS: bool>(
        &mut self,
        ch: usize,
        insert_frame: u64,
        unmuted: f32,
        throw_duck: f32,
        delay_in: &mut [f32; 2],
    ) -> [f32; 2] {
        let (bus, throws) = self.voices.rendered_buses();
        let p = &self.channel_values[ch];
        let mut strip = [0.; 2];
        for (side, sample) in strip.iter_mut().enumerate() {
            // Throws share the dry path's smoothed mute, but stay pre-filter/fader.
            let thrown = if self.volume_gains[ch] == 1. {
                throws[ch][side]
            } else {
                throws[ch][side] * self.volume_gains[ch]
            };
            delay_in[side] += thrown * unmuted * throw_duck;
            let x = self.high_pass[ch].process(side, bus[ch][side]);
            let x = self.filters[ch][side].process(x).0;
            let x = if self.drive_oversampling {
                let drive = &mut self.channel_drive[ch][side];
                if drive.is_idle() {
                    drive.set_idle_phase(self.drive_phase);
                }
                drive.process::<true>(x, p[channel::DRIVE])
            } else if p[channel::DRIVE] > 0. {
                (x * (1. + 4. * p[channel::DRIVE])).tanh() / (1. + 2. * p[channel::DRIVE])
            } else {
                x
            };
            let x = self.channel_eq[ch].process(side, x);
            *sample = if !INSERTS && self.volume_gains[ch] != 1. {
                x * self.volume_gains[ch]
            } else {
                x
            };
        }
        if INSERTS && self.params.insert_channels & (1 << ch) != 0 {
            let lines = self.insert_lines.len() / c::CHANNELS;
            strip = crate::inserts::process_chain(
                &mut self.inserts[ch],
                self.params.insert_slots[ch],
                strip,
                crate::inserts::Context {
                    sr: self.sr,
                    frame: insert_frame,
                    beats: self.synced_beats,
                    bpm: self.songs[self.active].bpm,
                    channel: ch,
                    slot: 0,
                    buses: bus,
                    lines: &mut self.insert_lines[ch * lines..][..lines],
                },
            );
        }
        if INSERTS && self.volume_gains[ch] != 1. {
            for x in &mut strip {
                *x *= self.volume_gains[ch];
            }
        }
        strip
    }

    #[inline(always)]
    fn mix_returns(&mut self, mix: Mix, independent: bool) -> [f32; 2] {
        let Mix {
            dry,
            delay_in,
            mut reverb_in,
        } = mix;
        let g = &self.global_values;
        let delay = self.tape.process(delay_in, g, &mut self.rng);
        let delay = self.return_tone[0].process(
            delay,
            g[global::DELAY_WIDTH_LOW],
            g[global::DELAY_WIDTH_HIGH],
        );
        for side in 0..2 {
            reverb_in[side] += delay[side] * g[global::DELAY_TO_REVERB];
        }
        let reverb = self.plate.process(reverb_in, g);
        let reverb = self.return_tone[1].process(
            reverb,
            g[global::REVERB_WIDTH_LOW],
            g[global::REVERB_WIDTH_HIGH],
        );
        let duck = 1. - g[global::DUCK_DEPTH] * g[global::DUCK_RETURNS] * self.duck;
        let delay_duck = 1. - g[global::DUCK_DEPTH] * g[global::DELAY_DUCK_AMOUNT] * self.duck;
        let reverb_duck = 1. - g[global::DUCK_DEPTH] * g[global::REVERB_DUCK_AMOUNT] * self.duck;
        let mut out = [0.; 2];
        for side in 0..2 {
            out[side] = if independent {
                (dry[side]
                    + delay[side] * g[global::DELAY_RETURN] * delay_duck
                    + reverb[side] * g[global::REVERB_RETURN] * reverb_duck)
                    * g[global::MASTER_GAIN]
            } else {
                // Keep the legacy evaluation order for bit-identical old songs.
                (dry[side]
                    + duck
                        * (delay[side] * g[global::DELAY_RETURN]
                            + reverb[side] * g[global::REVERB_RETURN]))
                    * g[global::MASTER_GAIN]
            };
        }
        out
    }

    fn master_output(&mut self, mut out: [f32; 2]) -> (f32, f32) {
        let g = &self.global_values;
        let mut bad = false;
        out = match self.glue.process(out, g[global::GLUE_ENABLED] == 1.) {
            Some(out) => out,
            None => {
                bad = true;
                [0.; 2]
            }
        };
        for (side, sample) in out.iter_mut().enumerate() {
            let x = if self.drive_oversampling {
                self.master_drive[side].process::<false>(*sample, g[global::MASTER_DRIVE])
                    * g[global::OUTPUT_TRIM]
            } else {
                master_output(*sample, g[global::MASTER_DRIVE], g[global::OUTPUT_TRIM])
            };
            if x.is_finite() {
                *sample = x;
            } else {
                bad = true;
                *sample = 0.;
            }
        }
        if bad {
            self.recover_nonfinite(&mut out);
        }
        self.limit_and_meter(out)
    }

    fn recover_nonfinite(&mut self, out: &mut [f32; 2]) {
        let g = &self.global_values;
        let glue_enabled = g[global::GLUE_ENABLED] == 1.;
        self.clear_drive_histories();
        if self.drive_oversampling {
            *out = [0.; 2];
        }
        self.glue.clear(glue_enabled);
        self.tape.clear();
        self.plate.clear();
        self.high_pass = [HighPass::default(); c::CHANNELS];
        self.channel_eq = [Bell::default(); c::CHANNELS];
        for width in &mut self.wideners {
            width.clear();
        }
        for ch in 0..c::CHANNELS {
            for slot in 0..4 {
                if self.inserts[ch][slot].kind != crate::song::Insert::EMPTY_KIND {
                    self.inserts[ch][slot]
                        .clear(self.params.inserts[ch][slot].map(|p| p.target), self.sr);
                }
            }
        }
        self.jumps.fill(Default::default());
        self.return_tone = [ReturnTone::default(); 2];
        self.dirty = true;
        self.status[st::ERROR_FLAGS] |= st::FLAG_NON_FINITE_OUTPUT;
    }

    fn limit_and_meter(&mut self, out: [f32; 2]) -> (f32, f32) {
        let g = &self.global_values;
        if self.limiter.latency() != 0 {
            // Lower ceilings constrain buffered audio immediately; upward
            // changes follow normal parameter smoothing.
            self.limiter.configure(
                g[global::LIMITER_CEILING_DB]
                    .min(self.params.global[global::LIMITER_CEILING_DB].target),
                g[global::LIMITER_RELEASE_MS],
                self.sr,
            );
        }
        let out = self.limiter.process(out);
        for (side, x) in out.iter().enumerate() {
            self.peak(st::MASTER_PEAK_L + side, x.abs());
        }
        (out[0], out[1])
    }
}
