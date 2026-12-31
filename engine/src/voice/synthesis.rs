//! Voice state and synthesis for a single sample, including steal tails.
use super::{
    dsp, inst_atmos, inst_hat, inst_kick, inst_membrane, inst_rim, inst_sampler, inst_stab,
    inst_sub, instrument_common, stab_sub, Instrument, Rng, Samples, Voice,
};
use crate::noise::ColourDesign;

impl Voice {
    pub(super) fn sample_with_pool(
        &mut self,
        sr: f32,
        rng: &mut Rng,
        refresh: bool,
        inst: &Instrument,
        samples: &Samples,
        colour: &ColourDesign,
    ) -> [f32; 2] {
        if !self.active {
            return [0.; 2];
        }
        if refresh {
            self.prepare(inst, sr);
            if self.kind == inst_atmos::TYPE_ID && self.noise_model == 1 {
                self.bed.configure(&self.p, sr, colour);
            }
        }

        self.advance_envelope();
        let (ratio, modulated) = self.advance_pitch();
        self.advance_slide();
        self.age += 1;
        if self.kind == inst_sampler::TYPE_ID {
            return self.sample_playback(samples);
        }
        let drift = if self.kind == inst_stab::TYPE_ID {
            self.drift_ratio(sr)
        } else {
            1.
        };

        // Each synth consumes this draw, even when its noise level is zero.
        let noise = rng.bipolar();
        let (raw, side) = match self.kind {
            inst_kick::TYPE_ID => (self.sample_kick(sr, noise, ratio, modulated), 0.),
            inst_hat::TYPE_ID => (self.sample_hat(sr, noise), 0.),
            inst_rim::TYPE_ID => (self.sample_rim(sr, noise), 0.),
            inst_sub::TYPE_ID => (self.sample_sub(sr, ratio, modulated), 0.),
            inst_stab::TYPE_ID if self.stab_extended => (
                self.sample_stab_extended(sr, noise, drift, ratio, modulated),
                0.,
            ),
            inst_stab::TYPE_ID => (self.sample_stab(sr, noise, drift, ratio, modulated), 0.),
            inst_atmos::TYPE_ID if self.noise_model == 1 => {
                self.sample_noise_bed(noise, rng, colour)
            }
            inst_atmos::TYPE_ID => self.sample_atmos(sr, noise, rng),
            inst_membrane::TYPE_ID => {
                let base = if self.slide.is_some() {
                    self.base_freq
                } else {
                    self.base_target
                };
                (
                    self.membrane
                        .next(&mut self.phase, base * ratio / sr, noise),
                    0.,
                )
            }
            _ => (0., 0.),
        };
        self.voice_output(raw, side)
    }

    fn advance_envelope(&mut self) {
        if self.kind == inst_kick::TYPE_ID {
            // Track the independent decay even at level zero. The neutral path
            // retains the old arithmetic and exhaustion criterion exactly.
            let level = self.p[inst_kick::TAIL_LEVEL];
            if self.stage == 0 {
                self.env = (self.env + self.attack).min(1.);
                self.tail_env = self.env;
                if self.env >= 1. {
                    self.stage = 1;
                }
            } else {
                if self.stage == 1 {
                    self.env += self.decay * (self.p[instrument_common::SUSTAIN] - self.env);
                    self.tail_env = dsp::zap(self.tail_env * self.tail_coefficient);
                } else {
                    self.env *= self.release;
                    self.tail_env = dsp::zap(self.tail_env * self.release);
                }
                let exhausted = if level == 0. {
                    self.env < 1e-5
                } else {
                    (1. - level) * self.env < 1e-5 && level * self.tail_env < 1e-5
                };
                if exhausted
                    && (self.stage == 2 || (1. - level) * self.p[instrument_common::SUSTAIN] == 0.)
                {
                    self.active = false;
                    self.held = false;
                }
            }
        } else if self.stage == 0 {
            self.env = (self.env + self.attack).min(1.);
            if self.env >= 1. {
                self.stage = 1;
            }
        } else if self.stage == 1 {
            self.env += self.decay * (self.p[instrument_common::SUSTAIN] - self.env);
            if self.p[instrument_common::SUSTAIN] == 0. && self.env < 1e-5 {
                self.active = false;
                self.held = false;
            }
        } else {
            self.env *= self.release;
            if self.env < 1e-5 {
                self.active = false;
            }
        }
    }

    fn advance_pitch(&mut self) -> (f32, bool) {
        let envelope_enabled = self.pitch_envelope.enabled();
        let bounce_enabled = self.bounce.enabled();
        let ratio = if self.kind == inst_membrane::TYPE_ID {
            let pitch_enabled = self.membrane.pitch.enabled();
            if pitch_enabled || bounce_enabled {
                // Both new stages add semitones: one conversion for their sum.
                let pitch = if pitch_enabled {
                    self.membrane.pitch.next_offset()
                } else {
                    0.
                };
                let bounce = if bounce_enabled {
                    self.bounce.next_offset()
                } else {
                    0.
                };
                crate::membrane::semitone_ratio(pitch + bounce) * self.pitch_ratio
            } else {
                self.pitch_ratio
            }
        } else {
            let ratio = if envelope_enabled {
                self.pitch_envelope.next() * self.pitch_ratio
            } else {
                self.pitch_ratio
            };
            if bounce_enabled {
                ratio * self.bounce.next()
            } else {
                ratio
            }
        };
        let modulated = bounce_enabled
            || envelope_enabled
            || self.pitch_modulated
            || self.pitch_ratio != 1.
            || self.slide.is_some();
        (ratio, modulated)
    }

    fn advance_slide(&mut self) {
        if let Some(slide) = &mut self.slide {
            let previous = slide.current;
            let note = slide.next();
            if note != previous || self.slide_tune != self.p[instrument_common::TUNE] {
                self.slide_tune = self.p[instrument_common::TUNE];
                self.base_freq =
                    440. * 2f32.powf((note + self.p[instrument_common::TUNE] - 69.) / 12.);
            }
            self.freq = self.base_freq;
        }
    }

    fn sample_playback(&mut self, samples: &Samples) -> [f32; 2] {
        let Some(raw) = self
            .playback
            .as_mut()
            .and_then(|p| p.next_pitched(samples, self.pitch_ratio))
        else {
            self.active = false;
            self.held = false;
            self.last = [0.; 2];
            return self.last;
        };
        let gain = self.env * self.p[instrument_common::GAIN] * Self::tracker_gain(self.hit.volume);
        self.last = std::array::from_fn(|side| self.svf[side].process(raw[side]).0 * gain);
        self.last
    }

    fn sample_kick(&mut self, sr: f32, noise: f32, ratio: f32, modulated: bool) -> f32 {
        let p = &self.p;
        self.pitch = dsp::zap(self.pitch * self.pitch_decay);
        let hz = if modulated {
            self.base_target * 2f32.powf(p[inst_kick::PITCH_ENV] * self.pitch / 12.) * ratio
        } else {
            self.target * 2f32.powf(p[inst_kick::PITCH_ENV] * self.pitch / 12.)
        };
        self.phase[0] = (self.phase[0] + (hz / sr).min(0.45)).fract();
        let click = noise * p[inst_kick::CLICK] * (-(self.age as f32) / (sr * 0.002)).exp();
        let x = (dsp::sine(self.phase[0]) + click) * (1. + p[inst_kick::DRIVE] * 2.);
        self.lp[0] = dsp::zap(self.lp[0] + self.tone * (x.tanh() - self.lp[0]));
        let old = self.lp[0] * 0.9;
        let bound = 0.9 * p[inst_kick::KNOCK] * self.knock_q;
        let raw = if bound >= 1e-5 {
            old + bound * dsp::sine(self.knock_phase)
        } else {
            old
        };
        // Silent bookkeeping retains aged state for later live edits,
        // without changing the envelope lifetime or any RNG draws.
        let phase = self.knock_phase + self.knock_step;
        // Both operands are non-negative and the step is at most
        // 0.45: one subtraction is the exact fractional part.
        self.knock_phase = if phase >= 1. { phase - 1. } else { phase };
        self.knock_q = dsp::zap(self.knock_q * self.knock_coefficient);
        raw
    }

    fn sample_hat(&mut self, sr: f32, noise: f32) -> f32 {
        let p = &self.p;
        let mut metal = 0.;
        let base = [2053., 3041., 4027., 5497., 6673., 8111.];
        let tune = self.target / 261.62555;
        for (i, b) in base.iter().enumerate() {
            let dt = (*b * tune / sr).min(0.45);
            self.phase[i] = (self.phase[i] + dt).fract();
            metal += dsp::oscillator(self.phase[i], dt, 0.5, 1.);
        }
        let x = noise * (1. - p[inst_hat::METALLIC]) + metal * (p[inst_hat::METALLIC] / 6.);
        self.lp[0] = dsp::zap(self.lp[0] + self.hp * (x - self.lp[0]));
        self.svf[0].process(x - self.lp[0]).1 * 0.45
    }

    fn sample_rim(&mut self, sr: f32, noise: f32) -> f32 {
        let p = &self.p;
        let burst = if self.age < (sr * 0.0015) as u64 {
            noise * p[inst_rim::NOISE] + 0.3
        } else {
            0.
        };
        let resonators = if p[inst_rim::TONE_DECAY] == 0. {
            (self.svf[0].bandpass_normalized(burst) + self.svf[1].bandpass_normalized(burst)) * 3.
        } else {
            (self.svf[0].bandpass_ring(burst, self.rim_ring_scale[0])
                + self.svf[1].bandpass_ring(burst, self.rim_ring_scale[1]))
                * 3.
        };
        if p[inst_rim::BODY] == 0. {
            resonators
        } else {
            resonators
                + self.body_hp.process(noise)
                    * ((self.age - 1) as f32 * self.body_decay).exp()
                    * p[inst_rim::BODY]
                    * 0.149
        }
    }

    fn sample_sub(&mut self, sr: f32, ratio: f32, modulated: bool) -> f32 {
        let p = &self.p;
        if self.slide.is_none() {
            self.freq += self.glide * (self.target - self.freq);
            self.base_freq += self.glide * (self.base_target - self.base_freq);
        }
        let frequency = if modulated {
            self.base_freq * ratio
        } else {
            self.freq
        };
        let increment = if modulated {
            (frequency / sr).min(0.45)
        } else {
            self.freq / sr
        };
        self.phase[0] = (self.phase[0] + increment).fract();
        let mut x = dsp::sine(self.phase[0])
            + 0.33
                * p[inst_sub::HARMONICS]
                * (1. - frequency * 6. / sr).clamp(0., 1.)
                * dsp::sine((3. * self.phase[0]).fract());
        if p[inst_sub::HARMONIC2] != 0. {
            x += 0.33
                * p[inst_sub::HARMONIC2]
                * (1. - 4. * frequency / sr).clamp(0., 1.)
                * dsp::sine((2. * self.phase[0]).fract());
        }
        x = self.drive.process(x, frequency);
        self.lp[0] = dsp::zap(self.lp[0] + self.tone * (x - self.lp[0]));
        self.lp[0] * 0.8
    }

    fn sample_stab(&mut self, sr: f32, noise: f32, drift: f32, ratio: f32, modulated: bool) -> f32 {
        let p = &self.p;
        self.filter_env = dsp::zap(self.filter_env * self.filter_decay);
        // Follow even a 5 ms envelope sample by sample. The shared
        // parameter refresh must not quantize this moving cutoff.
        let cutoff = p[inst_stab::FILTER_CUTOFF]
            * 2f32.powf((p[inst_stab::FILTER_ENV] * self.filter_env + self.velocity_filter) / 12.);
        if self.filter_slope == 0 {
            self.svf[0].configure(cutoff, p[inst_stab::FILTER_RES], sr);
        } else {
            let cutoff = cutoff.clamp(5., 0.45 * sr);
            if cutoff != self.slope_cutoff {
                self.slope_cutoff = cutoff;
                self.slope_coefficient = 1. - (-std::f32::consts::TAU * cutoff / sr).exp();
            }
        }
        let base = if self.slide.is_some() {
            self.freq
        } else if modulated {
            self.base_target
        } else {
            self.target
        };
        let frequency = base * drift;
        let frequency = if modulated {
            frequency * ratio
        } else {
            frequency
        };
        let a = (frequency / self.detune / sr).min(0.45);
        let b = (frequency * self.detune / sr).min(0.45);
        self.phase[0] = (self.phase[0] + a).fract();
        self.phase[1] = (self.phase[1] + b).fract();
        let sub_increment = if modulated {
            (frequency * 0.5 / sr).min(0.45)
        } else {
            frequency * 0.5 / sr
        };
        self.phase[2] = (self.phase[2] + sub_increment).fract();
        let x = (dsp::oscillator(
            self.phase[0],
            a,
            p[inst_stab::PULSE_WIDTH],
            p[inst_stab::OSC_MIX],
        ) + dsp::oscillator(
            self.phase[1],
            b,
            p[inst_stab::PULSE_WIDTH],
            p[inst_stab::OSC_MIX],
        )) * 0.35
            + stab_sub(self.phase[2], p[inst_stab::SUB_OSC])
            + noise * p[inst_stab::NOISE] * 0.15;
        if self.filter_slope == 0 {
            self.svf[0].process(x).0 * 0.45
        } else {
            self.lp[0] = dsp::zap(self.lp[0] + self.slope_coefficient * (x - self.lp[0]));
            0.45 * self.lp[0]
        }
    }

    // Keep enabled M20 DSP out of the legacy per-sample instruction path.
    #[inline(never)]
    fn sample_stab_extended(
        &mut self,
        sr: f32,
        noise: f32,
        drift: f32,
        ratio: f32,
        modulated: bool,
    ) -> f32 {
        let p = &self.p;
        self.filter_env = dsp::zap(self.filter_env * self.filter_decay);
        // Follow even a 5 ms envelope sample by sample. The shared
        // parameter refresh must not quantize this moving cutoff.
        let mut semitones = p[inst_stab::FILTER_ENV] * self.filter_env + self.velocity_filter;
        if p[inst_stab::FILTER_SWEEP] != 0. {
            // Age zero is the first sample, as for the pitch envelope.
            // Chase starts fresh here; edits evaluate against that age.
            let elapsed = (self.age - 1) as f64 - self.sweep_delay;
            if elapsed > 0. {
                semitones +=
                    (1. - (elapsed * self.sweep_rate).exp()) as f32 * p[inst_stab::FILTER_SWEEP];
            }
        }
        let cutoff = p[inst_stab::FILTER_CUTOFF] * 2f32.powf(semitones / 12.);
        if self.filter_slope == 0 {
            self.svf[0].configure(cutoff, p[inst_stab::FILTER_RES], sr);
        } else {
            let cutoff = cutoff.clamp(5., 0.45 * sr);
            if cutoff != self.slope_cutoff {
                self.slope_cutoff = cutoff;
                self.slope_coefficient = 1. - (-std::f32::consts::TAU * cutoff / sr).exp();
            }
        }
        let base = if self.slide.is_some() {
            self.freq
        } else if modulated {
            self.base_target
        } else {
            self.target
        };
        let frequency = base * drift;
        let frequency = if modulated {
            frequency * ratio
        } else {
            frequency
        };
        let oscillators = if self.unison == 2 {
            let a = (frequency / self.detune / sr).min(0.45);
            let b = (frequency * self.detune / sr).min(0.45);
            self.phase[0] = (self.phase[0] + a).fract();
            self.phase[1] = (self.phase[1] + b).fract();
            dsp::oscillator(
                self.phase[0],
                a,
                p[inst_stab::PULSE_WIDTH],
                p[inst_stab::OSC_MIX],
            ) + dsp::oscillator(
                self.phase[1],
                b,
                p[inst_stab::PULSE_WIDTH],
                p[inst_stab::OSC_MIX],
            )
        } else {
            let mut sum = 0.;
            for i in 0..self.unison as usize {
                let dt = (frequency * self.unison_ratio[i] / sr).min(0.45);
                self.unison_phase[i] = (self.unison_phase[i] + dt).fract();
                sum += dsp::oscillator(
                    self.unison_phase[i],
                    dt,
                    p[inst_stab::PULSE_WIDTH],
                    p[inst_stab::OSC_MIX],
                );
            }
            sum * self.unison_gain
        };
        let sub_increment = if modulated {
            (frequency * 0.5 / sr).min(0.45)
        } else {
            frequency * 0.5 / sr
        };
        self.phase[2] = (self.phase[2] + sub_increment).fract();
        let mut noise = noise * p[inst_stab::NOISE] * 0.15;
        if p[inst_stab::NOISE_GAIN] != 0. {
            noise *= self.noise_gain;
        }
        let x = oscillators * 0.35 + stab_sub(self.phase[2], p[inst_stab::SUB_OSC]) + noise;
        if self.filter_slope == 0 {
            self.svf[0].process(x).0 * 0.45
        } else {
            self.lp[0] = dsp::zap(self.lp[0] + self.slope_coefficient * (x - self.lp[0]));
            0.45 * self.lp[0]
        }
    }

    fn sample_noise_bed(&mut self, noise: f32, rng: &mut Rng, colour: &ColourDesign) -> (f32, f32) {
        let p = &self.p;
        let n2 = rng.bipolar();
        if rng.next_u32() as f64 / (u32::MAX as f64) < self.bed.probability {
            self.crackle = noise;
        }
        self.crackle = dsp::zap(self.crackle * self.bed.crackle_decay);
        let [a, b] = self.bed.next(noise, n2, colour);
        let mut side =
            (b - a) * p[inst_atmos::RAIN] * p[inst_atmos::WIDTH] * 0.16 * crate::noise::BED_TRIM;
        let mut mid = a * p[inst_atmos::RAIN] * 0.3 * crate::noise::BED_TRIM;
        if self.bed_gain_db != 0. {
            side *= self.bed_gain;
            mid *= self.bed_gain;
        }
        self.hiss_lp = dsp::zap(self.hiss_lp + self.hp * (noise - self.hiss_lp));
        let raw = self.crackle * p[inst_atmos::CRACKLE] * 0.25
            + (noise - self.hiss_lp) * p[inst_atmos::HISS] * 0.055
            + mid;
        (raw, side)
    }

    fn sample_atmos(&mut self, sr: f32, noise: f32, rng: &mut Rng) -> (f32, f32) {
        let p = &self.p;
        let n2 = rng.bipolar();
        if rng.next_u32() as f64 / (u32::MAX as f64) < 35. / sr as f64 {
            self.crackle = noise;
        }
        self.crackle = dsp::zap(self.crackle * 0.86);
        self.lp[0] = dsp::zap(self.lp[0] + self.tone * (noise - self.lp[0]));
        self.lp[1] = dsp::zap(self.lp[1] + self.tone * (n2 - self.lp[1]));
        let side = (self.lp[1] - self.lp[0]) * p[inst_atmos::RAIN] * p[inst_atmos::WIDTH] * 0.16;
        self.hiss_lp = dsp::zap(self.hiss_lp + self.hp * (noise - self.hiss_lp));
        let raw = self.crackle * p[inst_atmos::CRACKLE] * 0.25
            + (noise - self.hiss_lp) * p[inst_atmos::HISS] * 0.055
            + self.lp[0] * p[inst_atmos::RAIN] * 0.3;
        (raw, side)
    }

    fn voice_output(&mut self, raw: f32, side: f32) -> [f32; 2] {
        let p = &self.p;
        let vol = if self.hit.volume == 255 {
            1.
        } else {
            self.hit.volume as f32 / 64.
        };
        // Fixed output trims preserve each instrument's parameter relationships
        // (including atmos stereo width). Rim is calibrated after Q normalization;
        // stab after reinforcing oscillator polarity and a clean master bypass.
        // Targets at unity mix gain: kick/sub -6, m9 stab -8, rim -10,
        // hat -12 and atmos -18 dBFS; see default_instrument_peak_calibration.
        let trim = match self.kind {
            inst_hat::TYPE_ID => 3.55,
            inst_rim::TYPE_ID => 3.05,
            inst_sub::TYPE_ID => 1.02,
            inst_stab::TYPE_ID => 0.757,
            inst_atmos::TYPE_ID => 1.24,
            inst_membrane::TYPE_ID => 0.17638,
            _ => 1.,
        };
        let amplitude = if self.kind == inst_kick::TYPE_ID && p[inst_kick::TAIL_LEVEL] != 0. {
            (1. - p[inst_kick::TAIL_LEVEL]) * self.env + p[inst_kick::TAIL_LEVEL] * self.tail_env
        } else {
            self.env
        };
        let gain = if self.slide_volume {
            self.volume_gain +=
                self.volume_coefficient * (Self::tracker_gain(self.hit.volume) - self.volume_gain);
            amplitude * p[instrument_common::GAIN] * self.volume_gain * trim
        } else if self.kind == inst_atmos::TYPE_ID {
            if self.volume_ramp_left > 0 {
                // Sample-counted linear gain ramp, independent of render blocks
                // and the parameter refresh grid. Retarget from the current gain.
                self.volume_gain += (vol * vol - self.volume_gain) / self.volume_ramp_left as f32;
                self.volume_ramp_left -= 1;
            }
            amplitude * p[instrument_common::GAIN] * self.volume_gain * trim
        } else {
            amplitude * p[instrument_common::GAIN] * vol * vol * trim
        };
        let gain = if self.member_gain != 1. || self.member_target != 1. {
            self.member_gain += self.member_coefficient * (self.member_target - self.member_gain);
            gain * self.member_gain
        } else {
            gain
        };
        let pan = if self.kind == inst_stab::TYPE_ID {
            self.pan * p[inst_stab::SPREAD]
        } else {
            0.
        };
        self.last = [
            (raw - side) * gain * (1. - pan).sqrt(),
            (raw + side) * gain * (1. + pan).sqrt(),
        ];
        self.last
    }
}
