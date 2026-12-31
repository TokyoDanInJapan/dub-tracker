//! Logical held groups. This replay never constructs a DSP voice or draws RNG.
use crate::contract::{
    inst_atmos, inst_hat, inst_kick, inst_sampler, inst_stab, inst_sub, instrument_common,
};
use crate::{
    contract as c,
    scheduler::{Event, Hit},
    song::{Instrument, Song},
};

#[derive(Clone, Copy, Default)]
pub(crate) struct Member {
    pub pitch: i32,
    pub identity: usize,
    pub hit: Hit,
    pub pan: f32,
}
#[derive(Clone, Copy, Default)]
pub(crate) struct Group {
    pub members: [Member; 6],
    pub len: usize,
    pub at: u64,
    pub kind: u32,
}
pub(crate) struct Notes {
    pub groups: [Group; c::CHANNELS],
    pending: [Option<Event>; c::CHANNELS],
    occupied: u64,
    pending_mask: u64,
}
impl Default for Notes {
    fn default() -> Self {
        Self {
            groups: [Group::default(); c::CHANNELS],
            pending: [None; c::CHANNELS],
            occupied: 0,
            pending_mask: 0,
        }
    }
}
impl Notes {
    pub fn clear(&mut self) {
        let mut mask = std::mem::take(&mut self.occupied);
        while mask != 0 {
            let ch = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            self.groups[ch] = Group::default();
            self.pending[ch] = None;
        }
        self.pending_mask = 0;
    }
    pub fn occupied(&self) -> u64 {
        self.occupied
    }
    #[cfg(test)]
    pub fn event(&mut self, event: Event, song: &Song) {
        self.event_ref(&event, song);
    }
    pub fn event_ref(&mut self, event: &Event, song: &Song) {
        let hit = &event.hit;
        self.occupied |= 1u64 << hit.ch;
        let pending = &mut self.pending[hit.ch];
        let old = &mut self.groups[hit.ch];
        if event.gate {
            if pending.as_ref().map_or_else(
                || old.len > 0 && old.members[0].hit.group == hit.group,
                |e| e.hit.group == hit.group,
            ) {
                *pending = None;
                self.pending_mask &= !(1u64 << hit.ch);
                old.len = 0;
            }
            return;
        }
        if hit.note == 254 {
            *pending = None;
            self.pending_mask &= !(1u64 << hit.ch);
            old.len = 0;
            return;
        }
        if hit.instrument == 0 {
            return;
        }
        let inst = &song.instruments[hit.instrument as usize - 1];
        if inst.kind == Instrument::EMPTY_KIND {
            return;
        }
        // A sample goes on from where it would have been, so it needs no sustain.
        let sample = inst.kind == inst_sampler::TYPE_ID;
        if !sample
            && (!matches!(
                inst.kind,
                inst_kick::TYPE_ID
                    | inst_hat::TYPE_ID
                    | inst_sub::TYPE_ID
                    | inst_stab::TYPE_ID
                    | inst_atmos::TYPE_ID
            ) || inst.p[instrument_common::SUSTAIN] <= 0.
                || (inst.kind == inst_kick::TYPE_ID
                    && (1. - inst.p[inst_kick::TAIL_LEVEL]) * inst.p[instrument_common::SUSTAIN]
                        <= 0.))
        {
            *pending = None;
            self.pending_mask &= !(1u64 << hit.ch);
            old.len = 0;
            return;
        }
        if hit.slide_frames > 0. && matches!(inst.kind, inst_sub::TYPE_ID | inst_stab::TYPE_ID) {
            // A slide reads the previous members' scale, volume and pan.
            self.flush_channel(hit.ch, song);
            self.materialise(*event, song);
        } else {
            // A normal hit replaces the whole group. Defer chord/member work
            // until a slide or callback boundary actually observes it. Gates
            // still compare the latest group identity in exact event order.
            *pending = Some(*event);
            self.pending_mask |= 1u64 << hit.ch;
        }
    }
    pub fn flush(&mut self, song: &Song) {
        while self.pending_mask != 0 {
            self.flush_channel(self.pending_mask.trailing_zeros() as usize, song);
        }
    }
    fn flush_channel(&mut self, ch: usize, song: &Song) {
        self.pending_mask &= !(1u64 << ch);
        if let Some(event) = self.pending[ch].take() {
            self.materialise(event, song);
        }
    }
    fn materialise(&mut self, event: Event, song: &Song) {
        let hit = event.hit;
        let inst = &song.instruments[hit.instrument as usize - 1];
        let old = &mut self.groups[hit.ch];
        let (notes, len) = crate::scheduler::hit_members(&hit, inst.kind == inst_stab::TYPE_ID);
        let reuse = hit.slide_frames > 0.
            && matches!(inst.kind, inst_sub::TYPE_ID | inst_stab::TYPE_ID)
            && old.len > 0
            && old.kind == inst.kind
            && old.members[0].hit.instrument == hit.instrument;
        // Members are sorted by target pitch and stable allocation order. Their
        // targets, rather than historical ramp progress, define this replay.
        // Update occupied members in place. Unused slots are never read;
        // avoiding a six-member clear/copy matters in dense prefix replay.
        let old_len = old.len;
        for (i, &(pitch, identity)) in notes[..len].iter().enumerate() {
            let mut member = Member {
                pitch,
                identity,
                hit,
                pan: if len > 1 {
                    (i as f32 / (len - 1) as f32 - 0.5) * 1.4
                } else {
                    0.
                },
            };
            if reuse && i < old_len {
                member.hit.scale = old.members[i].hit.scale;
                if hit.volume == 255 {
                    member.hit.volume = old.members[i].hit.volume;
                }
                member.pan = old.members[i].pan;
            }
            member.hit.slide_frames = 0.;
            old.members[i] = member;
        }
        old.len = len;
        old.at = event.at;
        old.kind = inst.kind;
    }
}
