//! Map a hit to held voices or start new voices, retaining steal tails.
use super::{
    aged_envelope, c, inst_atmos, inst_kick, inst_membrane, inst_sampler, inst_stab, inst_sub,
    instrument_common, Fade, Hit, Instrument, Playback, Samples, Song, Voice, Voices,
};
use crate::note_chase::Group;

impl Voices {
    pub fn trigger_samples(
        &mut self,
        hit: Hit,
        song: &Song,
        frame: u64,
        samples: &Samples,
    ) -> bool {
        self.trigger_inner(hit, song, frame, samples, None)
    }
    /// Bring the samples that are fitted to beats to a new tempo.
    pub(crate) fn follow_tempo(&mut self, beat_frames: f64) {
        for v in self.voices.iter_mut().filter(|v| v.active) {
            if let Some(playback) = &mut v.playback {
                playback.follow(beat_frames);
            }
        }
    }
    pub(crate) fn restore(
        &mut self,
        group: &Group,
        song: &Song,
        frame: u64,
        samples: &Samples,
        elapsed: u64,
    ) -> bool {
        let hit = group.members[0].hit;
        self.trigger_inner(hit, song, frame, samples, Some((group, elapsed)))
    }
    fn trigger_inner(
        &mut self,
        hit: Hit,
        song: &Song,
        frame: u64,
        samples: &Samples,
        restored: Option<(&Group, u64)>,
    ) -> bool {
        if hit.note == c::blob::NOTE_OFF {
            self.release_channel(hit.ch, false);
            return false;
        }
        if hit.instrument == 0 || hit.instrument as usize > song.instrument_count {
            return false;
        }
        let inst = song.instruments[hit.instrument as usize - 1];
        if inst.kind == Instrument::EMPTY_KIND {
            return false;
        }

        let (mut notes, count) = Self::trigger_notes(&hit, inst.kind, restored.map(|r| r.0));
        let mut reused = [false; c::MAX_VOICES];
        let sliding = hit.slide_frames > 0.
            && matches!(
                inst.kind,
                inst_sub::TYPE_ID | inst_stab::TYPE_ID | inst_membrane::TYPE_ID
            );

        let mapped = if sliding {
            self.map_slides(hit, &inst, &mut notes[..count], &mut reused)
        } else if self.retrigger_held(hit, &inst) {
            return false;
        } else {
            0
        };
        if mapped == 0 {
            self.release_channel(hit.ch, false);
        }
        let mut envelope = None;
        let playback = if inst.kind == inst_sampler::TYPE_ID {
            let Some(playback) = Playback::new(samples, inst, hit.note, self.sr, hit.beat_frames)
            else {
                return false;
            };
            // A restored sample goes on from where it would have been. A synth starts afresh.
            if let Some((_, elapsed)) = restored {
                let Some(aged) = aged_envelope(&inst, hit.scale, self.sr, elapsed) else {
                    return false;
                };
                let Some(playback) = playback.skip(elapsed) else {
                    return false;
                };
                envelope = Some(aged);
                Some(playback)
            } else {
                Some(playback)
            }
        } else {
            None
        };

        // All new members share this initial patch. Each copies only its DSP state.
        let patch_index = if inst.kind == inst_membrane::TYPE_ID && mapped < count {
            let index = hit.instrument as usize - 1;
            self.cache_membrane_patch(index, &inst);
            Some(index)
        } else {
            None
        };
        let mut overflow = false;
        for (i, note) in notes.iter().enumerate().take(count).skip(mapped) {
            let (slot, stolen) = self.reserve_slot(&reused);
            overflow |= stolen;
            let pan = if count > 1 {
                (i as f32 / (count - 1) as f32 - 0.5) * 1.4
            } else {
                0.
            };
            let (hit, pan) = restored.map_or((hit, pan), |(group, _)| {
                (group.members[i].hit, group.members[i].pan)
            });
            self.voices[slot] = if matches!(inst.kind, inst_kick::TYPE_ID | inst_stab::TYPE_ID) {
                self.cached_start(i, hit, note.0, &inst, frame, pan)
            } else {
                let patch = patch_index.and_then(|index| self.membrane_patches[index].as_ref());
                Voice::new_prepared(hit, note.0, &inst, frame, self.sr, pan, patch)
            };
            self.start_member(slot, &inst, note.1, song.seed, frame, playback);
            if let Some((env, stage)) = envelope {
                self.voices[slot].env = env;
                self.voices[slot].stage = stage;
            }
        }
        overflow
    }

    fn trigger_notes(
        hit: &Hit,
        kind: u32,
        restored: Option<&Group>,
    ) -> ([(i32, usize); c::MAX_CHORD_NOTES], usize) {
        let (mut notes, count) = crate::scheduler::hit_members(
            hit,
            matches!(kind, inst_stab::TYPE_ID | inst_membrane::TYPE_ID),
        );
        let count = if let Some(group) = restored {
            for (note, member) in notes.iter_mut().zip(&group.members).take(group.len) {
                *note = (member.pitch, member.identity);
            }
            group.len
        } else {
            count
        };
        (notes, count)
    }

    fn map_slides(
        &mut self,
        hit: Hit,
        inst: &Instrument,
        notes: &mut [(i32, usize)],
        reused: &mut [bool; c::MAX_VOICES],
    ) -> usize {
        let count = notes.len();
        let mut mapped = 0;
        notes.sort_unstable();
        let mut eligible = [0usize; c::MAX_VOICES];
        let mut len = 0;
        for (i, v) in self.voices.iter().enumerate() {
            if v.active
                && v.held
                && v.kind == inst.kind
                && v.hit.ch == hit.ch
                && v.hit.instrument == hit.instrument
                && v.hit.preview == hit.preview
            {
                eligible[len] = i;
                len += 1;
            }
        }
        eligible[..len].sort_unstable_by(|&a, &b| {
            self.voices[a]
                .base_note()
                .total_cmp(&self.voices[b].base_note())
                .then(self.voices[a].allocation.cmp(&self.voices[b].allocation))
        });
        for (i, &slot) in eligible[..len].iter().enumerate() {
            let v = &mut self.voices[slot];
            if i >= count {
                v.release();
                continue;
            }

            Self::retarget_slide(v, hit, inst, notes[i], self.slide_volume_coefficient);
            // Only metadata changes. Envelope, filter, oscillators and pan carry on.
            reused[slot] = true;
            mapped += 1;
        }
        mapped
    }

    fn retarget_slide(
        v: &mut Voice,
        hit: Hit,
        inst: &Instrument,
        (pitch, member): (i32, usize),
        coefficient: f32,
    ) {
        let from = v.base_note();
        if matches!(v.kind, inst_stab::TYPE_ID | inst_membrane::TYPE_ID) && v.slide.is_none() {
            // A stab reads base_target directly until its first slide;
            // tune edits may have left the cached slide frequency behind.
            v.base_freq = v.base_target;
        }
        v.slide = Some(crate::shaping::Slide::new(
            from,
            pitch as f32,
            hit.slide_frames,
        ));
        v.slide_tune = v.p[instrument_common::TUNE];
        v.note = pitch as f32;
        if inst.kind == inst_stab::TYPE_ID {
            v.member_target = Self::member_level(inst, member);
            v.member_coefficient = coefficient;
        }
        let volume = if hit.volume == c::blob::VOLUME_EMPTY {
            v.hit.volume
        } else {
            hit.volume
        };
        if hit.volume != c::blob::VOLUME_EMPTY {
            v.slide_volume = true;
            v.volume_coefficient = coefficient;
        }
        v.hit = Hit {
            volume,
            scale: v.hit.scale,
            ..hit
        };
    }

    fn retrigger_held(&mut self, hit: Hit, inst: &Instrument) -> bool {
        let glide = inst.kind == inst_sub::TYPE_ID && inst.p[inst_sub::GLIDE] > 0.;
        if !glide && inst.kind != inst_atmos::TYPE_ID {
            return false;
        }
        let Some(v) = self.voices.iter_mut().find(|v| {
            v.active
                && v.held
                && v.hit.ch == hit.ch
                && v.kind == inst.kind
                && (inst.kind != inst_atmos::TYPE_ID
                    || v.noise_model == inst.p[inst_atmos::NOISE_MODEL] as u8)
                && v.hit.preview == hit.preview
        }) else {
            return false;
        };
        if inst.kind == inst_atmos::TYPE_ID
            && Voice::tracker_gain(v.hit.volume) != Voice::tracker_gain(hit.volume)
        {
            v.volume_ramp_left = (self.sr * 0.05).ceil() as u32;
        }
        v.note = hit.note as f32;
        v.slide = None;
        if hit.ratchet {
            v.latch_pitch(inst, self.sr);
        }
        v.hit = hit;
        if inst.kind == inst_sub::TYPE_ID && !v.slide_volume {
            v.volume_gain = Voice::tracker_gain(hit.volume);
        }
        v.prepare(inst, self.sr);
        if inst.kind == inst_atmos::TYPE_ID && v.noise_model == 1 {
            v.bed.configure(&v.p, self.sr, &self.colour);
        }
        true
    }

    fn cache_membrane_patch(&mut self, index: usize, inst: &Instrument) {
        let key = std::array::from_fn(|i| inst.p[inst_membrane::RATIO2 + i].to_bits());
        let cached = &mut self.membrane_patches[index];
        if cached.is_none_or(|p| p.key != key) {
            *cached = Some(crate::membrane::Patch::new(&inst.p, self.sr, key));
        }
    }

    fn reserve_slot(&mut self, reused: &[bool; c::MAX_VOICES]) -> (usize, bool) {
        if let Some(slot) = self.voices.iter().position(|v| !v.active) {
            return (slot, false);
        }
        // Prefer a released voice, then the oldest allocation. Preserve the
        // fading voice's last sample if a second steal interrupts its tail.
        let slot = self
            .voices
            .iter()
            .enumerate()
            .filter(|(i, _)| !reused[*i])
            .min_by_key(|(_, v)| (v.held, v.allocation))
            .map(|(i, _)| i)
            .unwrap_or(0);
        if self.voices[slot].active {
            let f = &self.fades[slot];
            if f.left > 0 {
                self.residuals
                    .add(f.voice.hit.ch, f.last, f.voice.hit.throw);
            }
            self.fades[slot] = Fade {
                voice: self.voices[slot],
                left: self.residuals.len as u32,
                // Free/replace can follow a steal before any render call.
                last: self.voices[slot].last,
            };
        }
        (slot, true)
    }

    fn cached_start(
        &mut self,
        i: usize,
        hit: Hit,
        pitch: i32,
        inst: &Instrument,
        frame: u64,
        pan: f32,
    ) -> Voice {
        let cached = &mut self.starts[hit.instrument as usize - 1][i];
        if cached.as_ref().is_none_or(|v| {
            v.kind != inst.kind
                || v.note != pitch as f32
                || v.hit.scale.to_bits() != hit.scale.to_bits()
                || v.hit.volume != hit.volume
                || v.p
                    .iter()
                    .zip(&inst.p)
                    .any(|(a, b)| a.to_bits() != b.to_bits())
        }) {
            *cached = Some(Voice::new_prepared(
                hit, pitch, inst, frame, self.sr, pan, None,
            ));
        }
        let mut voice = cached.unwrap();
        voice.hit = hit;
        voice.born = frame;
        voice.pan = pan;
        voice
    }

    fn start_member(
        &mut self,
        slot: usize,
        inst: &Instrument,
        member: usize,
        song_seed: u32,
        frame: u64,
        playback: Option<Playback>,
    ) {
        let v = &mut self.voices[slot];
        if inst.kind == inst_stab::TYPE_ID {
            v.member_gain = Self::member_level(inst, member);
            v.member_target = v.member_gain;
            v.articulation(song_seed);
        }
        if inst.kind == inst_atmos::TYPE_ID && v.noise_model == 1 {
            let hit = v.hit;
            let seed = crate::scheduler::probability_hash(
                song_seed
                    ^ frame as u32
                    ^ (frame >> 32) as u32
                    ^ ((hit.ch as u32) << 24)
                    ^ ((hit.instrument as u32) << 16)
                    ^ ((hit.note as u32) << 8)
                    ^ u32::from(hit.preview),
                0,
                0,
                0,
                0,
            );
            v.bed.seed(seed);
            v.bed.configure(&v.p, self.sr, &self.colour);
        }
        v.playback = playback;
        v.allocation = self.serial;
        self.serial = self.serial.wrapping_add(1);
    }

    pub(super) fn member_level(inst: &Instrument, member: usize) -> f32 {
        let db = inst.p[if member == 0 {
            inst_stab::CHORD_LEVEL1
        } else {
            inst_stab::CHORD_LEVEL2 + (member - 1)
        }];
        if db == 0. {
            1.
        } else {
            10f32.powf(db / 20.)
        }
    }
}
