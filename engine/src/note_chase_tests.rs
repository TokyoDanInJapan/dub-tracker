//! Independent Vec event list and held-group reducer; no production Queue,
//! schedule, Notes::event or prefix replay is used by the metadata oracle.
use super::*;
use crate::{
    note_chase::{Group, Member},
    song::{Cell, Instrument},
};

fn fixture(sr: f32) -> Engine {
    let mut e = super::chase_tests::fixture(sr, 16);
    let s = &mut e.songs[0];
    s.global[c::global::NOTE_CHASE] = 1.;
    s.bpm = 300.;
    s.swing = 0.37;
    for kind in [1, 2, 4, 5, 6, 7, 8] {
        s.instruments[kind as usize - 1] = Instrument::new(kind);
        s.instruments[kind as usize - 1].p[3] = 1.;
    }
    s.instruments[5].p[13] = 1.;
    s.instruments[4].p[18] = 1.;
    s.instruments[4].p[35] = 1.;
    s.instruments[6].p[14] = 1.;
    s.instruments[8] = Instrument::new(5);
    s.instruments[8].p[3] = 0.;
    for p in 0..2 {
        for row in 0..64 {
            for ch in 0..16 {
                let r = (row + ch * 3 + p * 11) % 23;
                let (note, slot, volume, chord, prob, cond, micro, cmd, x, cmd2, y) = match r {
                    0 => (48, 5, 24, 13, 255, 0, -48, b'E', 160, b'T', 70),
                    1 => (55, 0, 255, 14, 255, 0, 0, b'N', 15, b'E', 90),
                    2 => (62, 5, 32, 3, 255, 0, 48, b'N', 1, b'T', 200),
                    3 => (254, 0, 255, 0, 255, 0, 0, b'D', 15, 0, 0),
                    4 => (60, 6, 64, 0, 255, 0, -48, b'G', 32, 0, 0),
                    5 => (50, 4, 32, 0, 255, 0, 0, b'X', 0xf1, b'G', 255),
                    6 => (42, 4, 255, 0, 255, 0, 0, b'N', 3, b'X', 0x21),
                    7 => (60, 9, 64, 0, 255, 0, 0, 0, 0, 0, 0),
                    8 => (60, 5, 64, 3, 0, 0, 0, 0, 0, 0, 0),
                    9 => (60, 0, 64, 14, 70, 0, 0, b'G', 0, b'D', 3),
                    10 => (60, 5, 64, 13, 255, 0x12, 0, b'G', 16, b'G', 32),
                    11 => (60, 16, 64, 0, 255, 0, 0, 0, 0, 0, 0),
                    12 => (60, 7, 64, 0, 255, 0, 0, 0, 0, 0, 0),
                    13 => (60, 8, 64, 3, 255, 0, 0, 0, 0, 0, 0),
                    14 => (60, 1, 64, 0, 255, 0, 0, b'N', 1, 0, 0),
                    15 => (60, 2, 64, 0, 255, 0, 0, 0, 0, 0, 0),
                    16 => (0, 5, 255, 0, 255, 0, 0, b'G', 1, b'X', 255),
                    17 => (60, 0, 48, 3, 255, 0, 0, b'D', 2, b'D', 15),
                    _ => (0, 0, 255, 0, 255, 0, 0, 0, 0, 0, 0),
                };
                s.cells[(p * 64 + row) * 16 + ch] = Cell([
                    note,
                    slot,
                    volume,
                    chord,
                    prob,
                    cond,
                    micro as i8 as u8,
                    0,
                    cmd,
                    x,
                    cmd2,
                    y,
                ]);
            }
        }
    }
    e.params.load(s, true);
    e
}

fn reference_reduce(groups: &mut [Group; 16], event: Event, song: &Song) {
    let h = event.hit;
    let g = &mut groups[h.ch];
    if event.gate {
        if g.len > 0 && g.members[0].hit.group == h.group {
            g.len = 0;
        }
        return;
    }
    if h.note == 254 {
        g.len = 0;
        return;
    }
    let inst = song.instruments[h.instrument as usize - 1];
    if inst.kind == 0 {
        return;
    }
    if [0, 3, 8].contains(&inst.kind)
        || (inst.kind != 7 && inst.p[3] == 0.)
        || (inst.kind == 1 && inst.p[16] == 1.)
    {
        g.len = 0;
        return;
    }
    let (pitches, n) = if inst.kind == 5 {
        if let Some(chord) = h.song_chord {
            scheduler::voice_intervals(
                h.note,
                h.chord,
                &chord.intervals.map(i32::from)[..chord.count as usize],
            )
        } else {
            scheduler::chord_members(h.note, h.chord)
        }
    } else {
        scheduler::chord_members(h.note, 0)
    };
    let old = *g;
    *g = Group {
        len: n,
        at: event.at,
        kind: inst.kind,
        ..Group::default()
    };
    let n_reuse = if h.slide_frames != 0.
        && [4, 5].contains(&inst.kind)
        && old.kind == inst.kind
        && old.len > 0
        && old.members[0].hit.instrument == h.instrument
    {
        old.len.min(n)
    } else {
        0
    };
    for (i, &(pitch, identity)) in pitches.iter().enumerate().take(n) {
        let mut hit = h;
        hit.slide_frames = 0.;
        let pan = if i < n_reuse {
            hit.scale = old.members[i].hit.scale;
            if h.volume == 255 {
                hit.volume = old.members[i].hit.volume;
            }
            old.members[i].pan
        } else if n == 1 {
            0.
        } else {
            (i as f32 / (n - 1) as f32 - 0.5) * 1.4
        };
        g.members[i] = Member {
            pitch,
            identity,
            hit,
            pan,
        };
    }
}
struct Reference {
    groups: [Group; 16],
    pending: Vec<Event>,
    start: f64,
    group: u64,
    overflow: bool,
}
fn metadata(e: &Engine, end: usize) -> Reference {
    let song = &e.songs[0];
    let mut pending: Vec<Event> = Vec::new();
    let mut groups = [Group::default(); 16];
    let mut inherits = std::array::from_fn::<_, 16, _>(|ch| song.channels[ch][8] as u8);
    let mut passes = [0; 64];
    let mut seen = [false; 64];
    let mut start = 0f64;
    let mut previous = 0f64;
    let mut serial = 0;
    let mut group = 0;
    let mut overflow = false;
    for pos in 0..end {
        let row = pos % 64;
        let pat = song.orders[pos / 64] as usize;
        if seen[pat] && row == 0 {
            passes[pat] += 1;
        }
        seen[pat] = true;
        let straight = e.sr as f64 * 60. / (song.bpm as f64 * 4.);
        let length = straight
            * (1.
                + if row % 2 == 0 {
                    song.swing as f64
                } else {
                    -(song.swing as f64)
                });
        let tick = length / song.ticks as f64;
        for (ch, inherit) in inherits.iter_mut().enumerate() {
            let a = song.cell(pat, row, ch).0;
            if a[1] != 0 {
                *inherit = a[1];
            }
            if a[0] == 0
                || (a[5] != 0 && passes[pat] % (a[5] & 15) as u32 != (a[5] >> 4) as u32 - 1)
                || (a[4] != 255
                    && scheduler::probability_hash(
                        song.seed,
                        pat as u32,
                        row as u32,
                        ch as u32,
                        passes[pat],
                    ) % 100
                        >= a[4] as u32)
            {
                continue;
            }
            let last = |command: u8| {
                [8, 10]
                    .into_iter()
                    .filter(|&i| a[i] == command)
                    .map(|i| a[i + 1])
                    .next_back()
            };
            let delay = last(b'D').unwrap_or(0).min(song.ticks - 1);
            let x = last(b'X').unwrap_or(0);
            let gate = last(b'G').unwrap_or(0);
            let source = (start + (a[6] as i8) as f64 * straight / 96. + delay as f64 * tick)
                .max(previous.ceil());
            for repeat in 0..=x >> 4 {
                group += 1;
                let time = source + repeat as f64 * (x & 15).max(1) as f64 * tick;
                let h = Hit {
                    ch,
                    note: a[0],
                    instrument: *inherit,
                    chord: a[3],
                    song_chord: (a[7] & 2 != 0).then(|| song.chords[(a[3] & 15) as usize]),
                    volume: a[2],
                    throw: last(b'T').map_or(0., |v| if v == 0 { 1. } else { v as f32 / 255. }),
                    scale: last(b'E').map_or(1., |v| 2f32.powf((v as f32 - 128.) / 32.)),
                    group,
                    beat_frames: straight * 4.,
                    slide_frames: last(b'N').map_or(0., |v| v.max(1) as f64 * tick),
                    ratchet: repeat > 0,
                    preview: false,
                };
                for is_gate in [false, true] {
                    if is_gate && gate == 0 {
                        continue;
                    }
                    if pending.len() == 256 {
                        overflow = true;
                        continue;
                    }
                    pending.push(Event {
                        at: (time + if is_gate { gate as f64 * tick } else { 0. }).ceil() as u64,
                        serial,
                        gate: is_gate,
                        hit: h,
                    });
                    serial += 1;
                }
            }
        }
        pending.sort_by_key(|e| (e.at, !e.gate, e.serial));
        while pending.first().is_some_and(|e| e.at < start.ceil() as u64) {
            let event = pending.remove(0);
            reference_reduce(&mut groups, event, song);
        }
        previous = start;
        start += length;
    }
    pending.sort_by_key(|e| (e.at, !e.gate, e.serial));
    while pending.first().is_some_and(|e| e.at < start.ceil() as u64) {
        reference_reduce(&mut groups, pending.remove(0), song);
    }
    Reference {
        groups,
        pending,
        start,
        group,
        overflow,
    }
}
fn member_key(m: &Member) -> (i32, usize, u8, u8, u32, u32, u64, u32) {
    (
        m.pitch,
        m.identity,
        m.hit.instrument,
        m.hit.volume,
        m.hit.scale.to_bits(),
        m.hit.throw.to_bits(),
        m.hit.group,
        m.pan.to_bits(),
    )
}
#[test]
fn metadata_matches_independent_event_reference_all_boundaries() {
    for end in [
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 16, 23, 32, 63, 64, 65, 127, 128, 129, 191,
    ] {
        let mut e = fixture(22050.);
        let expected = metadata(&e, end);
        e.play_chased(end / 64, end % 64, 1);
        e.prepare_chase();
        assert_eq!(e.chase.start.to_bits(), expected.start.to_bits());
        for ch in 0..16 {
            let a = e.chase.notes.groups[ch];
            let b = expected.groups[ch];
            assert_eq!(a.len, b.len, "end {end}, ch {ch}");
            if a.len > 0 {
                assert_eq!(a.at, b.at);
                for i in 0..a.len {
                    assert_eq!(
                        member_key(&a.members[i]),
                        member_key(&b.members[i]),
                        "end {end}, ch {ch}, member {i}"
                    );
                }
            }
        }
        for b in expected.pending {
            let a = e.queue.pop_due(u64::MAX).unwrap();
            assert_eq!(
                (a.at, a.gate, a.hit.group, a.hit.instrument),
                (b.at, b.gate, b.hit.group, b.hit.instrument)
            );
        }
        assert!(e.queue.pop_due(u64::MAX).is_none());
        assert_eq!(
            e.status[st::ERROR_FLAGS] & st::FLAG_EVENT_OVERFLOW != 0,
            expected.overflow
        );
    }
}

// Sample-clock control oracle. At S, install independently verified records
// and pending events, then create fresh voices with the public allocator.
pub(super) fn audio_reference(mut e: Engine, start: usize, host: u64, private: bool) -> Engine {
    let reference = metadata(&e, start);
    e.play(0, 0);
    while e.frame < reference.start.ceil() as u64 {
        e.clock();
        e.frame += 1;
    }
    e.clear_audio();
    e.reset_random();
    e.queue.clear();
    e.passes.fill(0);
    e.seen.fill(false);
    e.reset_inherit();
    for pos in 0..start {
        let pat = e.songs[0].orders[pos / 64] as usize;
        e.reserve(pat, pos % 64);
        for ch in 0..16 {
            let slot = e.songs[0].cell(pat, pos % 64, ch).0[1];
            if slot != 0 {
                e.inherit[ch] = slot;
            }
        }
    }
    e.frame = host;
    e.render_frame = private.then_some(reference.start.ceil() as u64);
    e.group = reference.group;
    let offset = e.audio_frame().wrapping_sub(reference.start.ceil() as u64);
    for mut event in reference.pending {
        event.at = event.at.wrapping_add(offset);
        e.queue.push(event);
    }
    if start.is_multiple_of(64) {
        e.params.cancel_pattern_lanes();
    }
    let pat = e.songs[0].orders[start / 64] as usize;
    let pass = e.reserve(pat, start % 64);
    let mut row = Row::new(
        &e.songs[0],
        e.sr,
        start / 64,
        start % 64,
        pass,
        reference.start,
    );
    row.frame_offset = offset;
    e.schedule(&row);
    let next = e.successor(&row);
    e.schedule(&next);
    e.next_row_frame = next.frame_at(0.);
    e.next_tick_frame = row.frame_at(row.tick);
    e.tick = 1;
    e.params.begin_lanes(&row);
    e.params.sample_lanes(&row, e.audio_frame());
    for (ch, cell) in row.cells.iter().enumerate() {
        e.params.command(ch, cell.0[8], cell.0[9]);
        e.params.command(ch, cell.0[10], cell.0[11]);
    }
    e.params.slide_tick();
    e.current = Some(row);
    e.next = Some(next);
    e.row_started = true;
    let mut groups = reference.groups.into_iter().enumerate().collect::<Vec<_>>();
    groups.sort_by_key(|(ch, g)| (g.at, *ch));
    for (_, g) in groups {
        if g.len > 0 {
            e.voices
                .restore(&g, &e.songs[0], e.audio_frame(), &e.samples, 0);
        }
    }
    e.clock();
    e.settle_chase();
    e
}
#[test]
fn fresh_voice_audio_oracle_chased_and_preroll_sample_exact() {
    for (sr, destination, rows) in [
        (22050., 3usize, 0usize),
        (48000., 23, 0),
        (48000., 65, 16),
        (96000., 129, 32),
    ] {
        let mut actual = fixture(sr);
        actual.frame = 10037;
        actual.play_chased_preroll(destination / 64, destination % 64, 1, rows as u32);
        let start = destination.saturating_sub(rows);
        while !actual.chase.ready {
            actual.process(128);
        }
        let mut reference = audio_reference(fixture(sr), start, actual.frame, rows != 0);
        if rows != 0 {
            while !reference.at_destination(destination) {
                reference.clock();
                reference.sample();
                *reference.render_frame.as_mut().unwrap() += 1;
            }
        }
        for _ in 0..64 {
            actual.process(128);
            for i in 0..128 {
                reference.clock();
                let (l, r) = reference.sample();
                assert_eq!(
                    [l.to_bits(), r.to_bits()],
                    [actual.out_l[i].to_bits(), actual.out_r[i].to_bits()],
                    "sr {sr}, destination {destination}, preroll {rows}, sample {i}"
                );
                reference.frame += 1;
                if let Some(f) = &mut reference.render_frame {
                    *f += 1;
                }
            }
        }
    }
}
#[test]
fn ninety_six_members_restore_with_overflow_and_32_steal_tails() {
    let mut e = fixture(48000.);
    e.songs[0].cells.fill(Cell::default());
    for ch in 0..16 {
        e.songs[0].cells[ch] = Cell([60, 5, 64, 4, 255, 0, 0, 0, 0, 0, 0, 0]);
    }
    e.play_chased(0, 1, 1);
    e.prepare_chase();
    assert_eq!(
        e.chase.notes.groups.iter().map(|g| g.len).sum::<usize>(),
        96
    );
    e.init_chase();
    e.clock();
    assert_eq!(e.voices.count(), 32);
    assert_eq!(e.voices.tail_count(), 32);
    assert_ne!(e.status[st::ERROR_FLAGS] & st::FLAG_VOICE_OVERFLOW, 0);
}
#[test]
fn note_chase_live_latches_and_restart_and_cancellation_clear_metadata() {
    let mut e = fixture(48000.);
    e.play_chased(2, 63, 1);
    e.set_live(56, 0.);
    e.prepare_chase();
    assert!(e.chase.notes_enabled);
    assert!(e.chase.notes.groups.iter().any(|g| g.len > 0));
    e.restart_chase();
    assert!(!e.chase.notes_enabled);
    assert!(e.chase.notes.groups.iter().all(|g| g.len == 0));
    for cancel in 0..4 {
        e.set_live(56, 1.);
        e.play_chased(2, 63, 2);
        e.prepare_chase();
        match cancel {
            0 => e.stop(),
            1 => e.panic(),
            2 => e.play(0, 0),
            _ => {
                e.play_chased(0, 0, 3);
            }
        }
        assert!(e.chase.notes.groups.iter().all(|g| g.len == 0));
    }
}

#[test]
fn metadata_across_callback_budget_and_actual_edit_restart() {
    let mut e = fixture(48000.);
    e.songs[0].order_len = 128;
    for i in 0..128 {
        e.songs[0].orders[i] = (i % 2) as u16;
    }
    let expected = metadata(&e, 8191);
    e.play_chased(127, 63, 1);
    for _ in 0..32 {
        e.prepare_chase();
    }
    for ch in 0..16 {
        let a = e.chase.notes.groups[ch];
        let b = expected.groups[ch];
        assert_eq!(a.len, b.len);
        for i in 0..a.len {
            assert_eq!(member_key(&a.members[i]), member_key(&b.members[i]));
        }
    }
    assert!(e.chase.ready);
    // The restart path intentionally re-reads noteChase and discards events.
    e.set_live(56, 0.);
    e.restart_chase();
    assert_eq!(e.chase.position, 0);
    assert!(e.queue.pop_due(u64::MAX).is_none());
}

#[test]
fn gate_strict_boundary_g00_delayed_off_and_boundary_n() {
    for gate in [0, 15, 16, 17] {
        let mut e = fixture(48000.);
        e.songs[0].cells.fill(Cell::default());
        e.songs[0].cells[0] = Cell([60, 5, 24, 13, 255, 0, 0, 0, b'G', gate, b'E', 160]);
        e.play_chased(0, 1, 1);
        e.prepare_chase();
        assert_eq!(e.chase.notes.groups[0].len, if gate == 15 { 0 } else { 3 });
        e.init_chase();
        e.clock();
        assert_eq!(
            e.voices
                .voices
                .iter()
                .filter(|v| v.active && v.held)
                .count(),
            if gate == 15 || gate == 16 { 0 } else { 3 }
        );
        if gate == 17 {
            let end = e
                .current
                .as_ref()
                .unwrap()
                .frame_at(e.current.as_ref().unwrap().tick * 3.);
            while e.audio_frame() < end {
                e.clock();
                e.frame += 1;
            }
            assert!(e.voices.voices.iter().all(|v| !v.held));
        }
    }
    let mut e = fixture(48000.);
    e.songs[0].cells.fill(Cell::default());
    e.songs[0].cells[0] = Cell([60, 5, 24, 13, 255, 0, 0, 0, b'E', 160, 0, 0]);
    e.songs[0].cells[16] = Cell([65, 5, 255, 14, 255, 0, 0, 0, b'N', 2, b'T', 100]);
    e.play_chased(0, 1, 1);
    e.prepare_chase();
    e.init_chase();
    e.clock();
    let held = e
        .voices
        .voices
        .iter()
        .filter(|v| v.active && v.held)
        .collect::<Vec<_>>();
    assert_eq!(held.len(), 4);
    for (i, v) in held.iter().enumerate() {
        assert_eq!(v.hit.volume, if i < 3 { 24 } else { 255 });
        assert_eq!(v.hit.scale, if i < 3 { 2. } else { 1. });
        assert_eq!(v.hit.throw, 100. / 255.);
    }
}

#[test]
fn a_sampler_replaces_the_held_group_and_an_empty_slot_does_nothing() {
    for kind in [0, 7] {
        for ready in [false, true] {
            let mut e = Engine::try_new(48000., 1024).unwrap();
            e.songs[0].instruments[0] = Instrument::new(5);
            e.songs[0].instruments[0].p[3] = 1.;
            e.songs[0].instruments[1] = Instrument::new(kind);
            if kind == 7 {
                e.songs[0].instruments[1].p[14] = 1.;
            }
            e.songs[0].cells[0] = Cell([60, 1, 64, 13, 255, 0, 0, 0, 0, 0, 0, 0]);
            e.songs[0].cells[16] = Cell([60, 2, 64, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
            if ready {
                assert_eq!(e.sample_alloc(0, 1024, 1, 48000.), 0);
                e.upload[..4096].fill(0);
                assert_eq!(e.sample_write(0, 0, 1024), 0);
                assert_eq!(e.sample_commit(0), 0);
            }
            e.params.load(&e.songs[0], true);
            e.play_chased(0, 2, 1);
            e.prepare_chase();
            let group = &e.chase.notes.groups[0];
            assert_eq!(
                (group.len, group.kind),
                if kind == 0 { (3, 5) } else { (1, 7) }
            );
            // One that is not loaded plays nothing, as it did when it was struck.
            e.init_chase();
            e.restore_notes();
            assert_eq!(
                e.voices.count(),
                if kind == 0 { 3 } else { u32::from(ready) }
            );
        }
    }
}

fn m13_fixture(sr: f32, level: f32, sustain: f32) -> Engine {
    let mut e = fixture(sr);
    e.songs[0].instruments[0].p[3] = sustain;
    e.songs[0].instruments[0].p[16] = level;
    e.songs[0].instruments[0].p[17] = 0.4;
    e.songs[0].instruments[3].p[19] = 0.7;
    e
}
#[test]
fn m13_fresh_tail_and_drive_chase_preroll_sample_oracle() {
    for (level, sustain) in [(0.6, 1.), (1., 1.), (0.6, 0.)] {
        for (sr, destination, rows) in [
            (22050., 3usize, 0usize),
            (48000., 23, 0),
            (48000., 65, 16),
            (96000., 129, 32),
        ] {
            let mut actual = m13_fixture(sr, level, sustain);
            actual.frame = 10037;
            actual.play_chased_preroll(destination / 64, destination % 64, 1, rows as u32);
            let start = destination.saturating_sub(rows);
            while !actual.chase.ready {
                actual.process(128);
            }
            let mut reference = audio_reference(
                m13_fixture(sr, level, sustain),
                start,
                actual.frame,
                rows != 0,
            );
            if rows != 0 {
                while !reference.at_destination(destination) {
                    reference.clock();
                    reference.sample();
                    *reference.render_frame.as_mut().unwrap() += 1;
                }
            }
            for _ in 0..64 {
                actual.process(128);
                for i in 0..128 {
                    reference.clock();
                    let (l, r) = reference.sample();
                    assert_eq!(
                        [l.to_bits(), r.to_bits()],
                        [actual.out_l[i].to_bits(), actual.out_r[i].to_bits()],
                        "sr {sr}, destination {destination}, preroll {rows}, sample {i}"
                    );
                    reference.frame += 1;
                    if let Some(f) = &mut reference.render_frame {
                        *f += 1;
                    }
                }
            }
        }
    }
}

#[test]
fn m13_kick_effective_sustain_eligibility() {
    for (level, sustain, eligible) in [
        (0., 1., true),
        (0.6, 1., true),
        (1., 1., false),
        (0.6, 0., false),
    ] {
        let mut e = m13_fixture(48000., level, sustain);
        e.songs[0].cells.fill(Cell::default());
        e.songs[0].cells[0] = Cell([33, 1, 64, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
        let expected = metadata(&e, 1);
        assert_eq!(expected.groups[0].len, usize::from(eligible));
        e.play_chased(0, 1, 1);
        while !e.chase.ready {
            e.process(128);
        }
        e.process(1);
        assert_eq!(
            e.voices
                .voices
                .iter()
                .filter(|v| v.active && v.kind == 1)
                .count(),
            usize::from(eligible)
        );
    }
}

fn m14_fixture(sr: f32, level: f32, sustain: f32) -> Engine {
    let mut e = m13_fixture(sr, level, sustain);
    let s = &mut e.songs[0];
    s.instruments[0].p[c::inst_kick::KNOCK] = 0.305;
    for ch in &mut s.channels {
        ch[c::channel::WIDTH] = 1.;
        ch[c::channel::WIDTH_MS] = 30.;
    }
    let targets: Vec<_> = (0..768)
        .filter(|&id| {
            crate::song::lane_spec(id).is_some_and(|s| s.automation == c::Automation::Linear)
        })
        .collect();
    for i in 0..64 {
        s.song_lanes[i] = crate::song::SongLane {
            target: targets[i],
            interp: 1,
            count: 2,
            offset: i * 2,
        };
        s.song_points[i * 2] = crate::song::SongPoint {
            position: 0,
            value: 10000 + i as u16,
        };
        s.song_points[i * 2 + 1] = crate::song::SongPoint {
            position: 191,
            value: 50000 - i as u16,
        };
        for p in 0..s.patterns {
            s.lanes[p][i] = crate::song::Lane {
                target: targets[64 + i],
                interp: 1,
                ..crate::song::Lane::default()
            };
            s.lanes[p][i].points[0] = 50000 - i as u16;
            s.lanes[p][i].points[63] = 10000 + i as u16;
        }
    }
    e.params.load(&e.songs[0], true);
    e
}
#[test]
fn m14_full_lane_width_knock_chase_preroll_sample_oracle() {
    for (level, sustain) in [(0.6, 1.), (1., 1.), (0.6, 0.)] {
        for (sr, destination, rows) in [
            (22050., 3usize, 0usize),
            (48000., 23, 0),
            (48000., 65, 16),
            (96000., 129, 32),
        ] {
            let mut actual = m14_fixture(sr, level, sustain);
            actual.frame = 10037;
            actual.play_chased_preroll(destination / 64, destination % 64, 1, rows as u32);
            let start = destination.saturating_sub(rows);
            while !actual.chase.ready {
                actual.process(128);
            }
            let mut reference = audio_reference(
                m14_fixture(sr, level, sustain),
                start,
                actual.frame,
                rows != 0,
            );
            if rows != 0 {
                while !reference.at_destination(destination) {
                    reference.clock();
                    reference.sample();
                    *reference.render_frame.as_mut().unwrap() += 1;
                }
            }
            for _ in 0..64 {
                actual.process(128);
                for i in 0..128 {
                    reference.clock();
                    let (l, r) = reference.sample();
                    assert_eq!(
                        [l.to_bits(), r.to_bits()],
                        [actual.out_l[i].to_bits(), actual.out_r[i].to_bits()],
                        "sr {sr}, destination {destination}, preroll {rows}, sample {i}"
                    );
                    reference.frame += 1;
                    if let Some(f) = &mut reference.render_frame {
                        *f += 1;
                    }
                }
            }
        }
    }
}

#[test]
fn deferred_groups_match_reference_before_and_after_every_observation() {
    let e = fixture(48000.);
    let song = &e.songs[0];
    let mut notes = crate::note_chase::Notes::default();
    let mut reference = [Group::default(); 16];
    let mut rng = 7u32;
    for i in 0..20000 {
        rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
        let event = Event {
            at: i,
            gate: i % 7 == 0,
            hit: Hit {
                ch: (rng as usize >> 16) % 16,
                note: if i % 19 == 0 {
                    254
                } else {
                    30 + (rng % 72) as u8
                },
                instrument: 1 + (rng % 9) as u8,
                chord: ((rng >> 8) % 15) as u8 | (((i % 16) as u8) << 4),
                volume: if i % 3 == 0 { 255 } else { (rng % 65) as u8 },
                scale: (rng % 256) as f32 / 32.,
                slide_frames: if i % 5 == 0 { 100. } else { 0. },
                group: i / 4,
                ..Hit::default()
            },
            ..Event::default()
        };
        notes.event(event, song);
        reference_reduce(&mut reference, event, song);
        if i % 257 == 0 || i == 19999 {
            notes.flush(song);
            for (actual, expected) in notes.groups.iter().zip(&reference) {
                assert_eq!(actual.len, expected.len);
                if actual.len > 0 {
                    assert_eq!((actual.at, actual.kind), (expected.at, expected.kind));
                    for (a, b) in actual.members[..actual.len].iter().zip(&expected.members) {
                        assert_eq!(member_key(a), member_key(b));
                    }
                }
            }
        }
    }
}
#[test]
fn m18_insert_width_lfo_chords_match_fresh_preroll_oracle() {
    fn featured(sr: f32) -> Engine {
        let mut e = fixture(sr);
        let s = &mut e.songs[0];
        s.version = 17;
        s.chords.fill(crate::song::SongChord {
            count: 5,
            intervals: [0, 5, 8, 12, 17, 0],
        });
        for cell in &mut s.cells[..2 * 64 * 16] {
            if cell.0[1] == 5 {
                cell.0[7] |= 2;
            }
        }
        for ch in 0..16 {
            s.channels[ch][26] = 150.;
            s.channels[ch][22] = 1.;
            s.channels[ch][23] = 100.;
            s.channels[ch][12] = 3. + (ch % 3) as f32;
            s.channels[ch][10] = 0.6;
            s.channels[ch][11] = 4.;
            s.channels[ch][16] = 1.;
            for slot in 0..4 {
                let ins = &mut s.inserts[ch][slot];
                ins.kind = 1;
                for spec in c::insert_eq::SPECS {
                    ins.p[spec.index] = spec.default;
                }
                ins.p[2] = slot as f32;
                ins.p[4] = -9.;
                ins.p[5] = 5.;
            }
            for pat in 0..2 {
                let lane = &mut s.lanes[pat][32 + ch];
                lane.target = c::param_id::insert_param_id(ch as u32, 0, 3).unwrap() as u16;
                lane.interp = 1;
                for row in 0..64 {
                    lane.points[row] = (1000 + (379 * ch + 7919 * row) % 62000) as u16;
                }
            }
        }
        e.params.load(s, true);
        for ch in 0..16 {
            for slot in 0..4 {
                e.inserts[ch][slot].install(s.inserts[ch][slot], sr, false);
            }
        }
        e
    }
    for (sr, destination, rows) in [
        (48000., 23usize, 0usize),
        (48000., 65, 16),
        (96000., 129, 32),
    ] {
        let mut actual = featured(sr);
        actual.frame = 10037;
        actual.play_chased_preroll(destination / 64, destination % 64, 1, rows as u32);
        while !actual.chase.ready {
            actual.process(128);
        }
        let mut reference = audio_reference(
            featured(sr),
            destination.saturating_sub(rows),
            actual.frame,
            rows != 0,
        );
        if rows != 0 {
            while !reference.at_destination(destination) {
                reference.clock();
                reference.sample();
                *reference.render_frame.as_mut().unwrap() += 1;
            }
        }
        for _ in 0..32 {
            actual.process(128);
            for i in 0..128 {
                reference.clock();
                let (l, r) = reference.sample();
                assert_eq!(
                    [l.to_bits(), r.to_bits()],
                    [actual.out_l[i].to_bits(), actual.out_r[i].to_bits()],
                    "{sr}/{destination}/{rows}/{i}"
                );
                reference.frame += 1;
                if let Some(f) = &mut reference.render_frame {
                    *f += 1;
                }
            }
        }
    }
}

#[test]
fn m19_high_slot_insert_width_lfo_chords_fresh_preroll_oracle() {
    fn featured(sr: f32) -> Engine {
        let mut e = fixture(sr);
        let s = &mut e.songs[0];
        s.version = 17;
        s.chords.fill(crate::song::SongChord {
            count: 5,
            intervals: [0, 5, 8, 12, 17, 0],
        });
        for cell in &mut s.cells[..2 * 64 * 16] {
            if cell.0[1] == 5 {
                cell.0[7] |= 2;
            }
        }
        for ch in 0..16 {
            s.channels[ch][26] = 150.;
            s.channels[ch][22] = 1.;
            s.channels[ch][23] = 100.;
            s.channels[ch][12] = 3. + (ch % 3) as f32;
            s.channels[ch][10] = 0.6;
            s.channels[ch][11] = 4.;
            s.channels[ch][16] = 1.;
            for slot in 0..4 {
                let ins = &mut s.inserts[ch][slot];
                ins.kind = 1;
                for spec in c::insert_eq::SPECS {
                    ins.p[spec.index] = spec.default;
                }
                ins.p[2] = slot as f32;
                ins.p[4] = -9.;
                ins.p[5] = 5.;
            }
            for pat in 0..2 {
                let lane = &mut s.lanes[pat][32 + ch];
                lane.target = c::param_id::insert_param_id(ch as u32, 0, 3).unwrap() as u16;
                lane.interp = 1;
                for row in 0..64 {
                    lane.points[row] = (1000 + (379 * ch + 7919 * row) % 62000) as u16;
                }
            }
        }
        s.version = 18;
        s.instrument_count = 64;
        for i in 0..16 {
            s.instruments[48 + i] = s.instruments[i];
        }
        for cell in &mut s.cells[..2 * 64 * 16] {
            if cell.0[1] != 0 {
                cell.0[1] += 48;
            }
        }
        for ch in 0..16 {
            s.channels[ch][8] += 48.;
        }
        e.params.load(s, true);
        for ch in 0..16 {
            for slot in 0..4 {
                e.inserts[ch][slot].install(s.inserts[ch][slot], sr, false);
            }
        }
        e
    }
    for (sr, destination, rows) in [
        (48000., 23usize, 0usize),
        (48000., 65, 16),
        (96000., 129, 32),
    ] {
        let mut actual = featured(sr);
        actual.frame = 10037;
        actual.play_chased_preroll(destination / 64, destination % 64, 1, rows as u32);
        while !actual.chase.ready {
            actual.process(128);
        }
        let mut reference = audio_reference(
            featured(sr),
            destination.saturating_sub(rows),
            actual.frame,
            rows != 0,
        );
        if rows != 0 {
            while !reference.at_destination(destination) {
                reference.clock();
                reference.sample();
                *reference.render_frame.as_mut().unwrap() += 1;
            }
        }
        for _ in 0..32 {
            actual.process(128);
            for i in 0..128 {
                reference.clock();
                let (l, r) = reference.sample();
                assert_eq!(
                    [l.to_bits(), r.to_bits()],
                    [actual.out_l[i].to_bits(), actual.out_r[i].to_bits()],
                    "{sr}/{destination}/{rows}/{i}"
                );
                reference.frame += 1;
                if let Some(f) = &mut reference.render_frame {
                    *f += 1;
                }
            }
        }
    }
}

/// A song that strikes one sample at row 0, or later through its hit commands, with the sample loaded.
fn sampler_song(cell: [u8; 12], params: &[(usize, f32)]) -> Engine {
    use c::inst_sampler as p;
    let mut e = Engine::try_new(48000., 200_000).unwrap();
    let s = &mut e.songs[0];
    s.global[c::global::NOTE_CHASE] = 1.;
    s.global[c::global::LIMITER_ENABLED] = 0.;
    s.bpm = 120.;
    s.instruments[0] = Instrument::new(p::TYPE_ID);
    for &(i, x) in params {
        s.instruments[0].p[i] = x;
    }
    s.cells[0] = Cell(cell);
    e.params.load(&e.songs[0], true);
    let pcm = (0..160_000).map(|i| 0.4 * (i as f32 * (0.01 + i as f32 * 1e-7)).sin());
    assert_eq!(e.sample_alloc(0, 80_000, 2, 44100.), 0);
    for (n, chunk) in pcm.collect::<Vec<_>>().chunks(4096).enumerate() {
        for (i, x) in chunk.iter().enumerate() {
            e.upload[i * 4..i * 4 + 4].copy_from_slice(&x.to_le_bytes());
        }
        let at = (n * 4096) as u32;
        assert_eq!(e.sample_write(0, at, chunk.len() as u32), 0);
    }
    assert_eq!(e.sample_commit(0), 0);
    e
}

/// `frames` of output from the frame that playback started, or that a chased start launched.
fn heard(e: &mut Engine, frames: usize) -> Vec<[f32; 2]> {
    while e.status[st::PLAYING] == 0 || e.status[st::CHASE_STATE] == 1 {
        e.process(1);
        if e.status[st::PLAYING] == 1 && e.status[st::CHASE_STATE] == 2 {
            let mut out = vec![[e.out_l[0], e.out_r[0]]];
            out.extend(heard(e, frames - 1));
            return out;
        }
    }
    let mut out = Vec::with_capacity(frames + 128);
    while out.len() < frames {
        e.process(128);
        out.extend((0..128).map(|i| [e.out_l[i], e.out_r[i]]));
    }
    out.truncate(frames);
    out
}

#[test]
fn a_chased_start_joins_a_sample_where_playback_would_have_brought_it() {
    use c::inst_sampler as p;
    const HIT: [u8; 12] = [60, 1, 64, 0, 255, 0, 0, 0, 0, 0, 0, 0];
    let with = |at: usize, value: u8| {
        let mut cell = HIT;
        cell[at] = value;
        cell
    };
    let command = |letter: u8, value: u8| {
        let mut cell = HIT;
        (cell[8], cell[9]) = (letter, value);
        cell
    };
    let looped = |mode: f32, cross: f32| {
        vec![
            (p::LOOP, mode),
            (p::LOOP_START, 0.2),
            (p::LOOP_END, 0.45),
            (p::LOOP_CROSSFADE, cross),
        ]
    };
    type Case = (&'static str, [u8; 12], Vec<(usize, f32)>, bool);
    let cases: Vec<Case> = vec![
        ("one shot", HIT, vec![], true),
        ("tracked up", with(0, 63), vec![(p::TRACK, 1.)], true),
        ("reversed", HIT, vec![(p::REVERSE, 1.)], true),
        (
            "one shot fitted to beats",
            HIT,
            vec![(p::SYNC_BEATS, 4.)],
            true,
        ),
        (
            "slice",
            with(0, 61),
            vec![(p::SLICES, 2.), (p::TUNE, -12.)],
            true,
        ),
        ("forward loop", HIT, looped(1., 0.), true),
        ("loop with a crossfade", HIT, looped(1., 0.05), true),
        ("ping-pong loop", HIT, looped(2., 0.), true),
        (
            "loop fitted to beats",
            HIT,
            [looped(1., 0.05), vec![(p::SYNC_BEATS, 1.)]].concat(),
            true,
        ),
        (
            "looping slice",
            with(0, 61),
            [looped(1., 0.02), vec![(p::SLICES, 3.)]].concat(),
            true,
        ),
        (
            "looping slice fitted to beats",
            with(0, 62),
            vec![(p::LOOP, 2.), (p::SLICES, 4.), (p::SYNC_BEATS, 4.)],
            true,
        ),
        (
            "still decaying to nothing",
            HIT,
            vec![(p::SUSTAIN, 0.), (p::DECAY, 4.)],
            true,
        ),
        (
            "slow attack",
            with(2, 40),
            vec![(p::ATTACK, 3.), (p::SUSTAIN, 0.5)],
            true,
        ),
        ("delayed hit", command(b'D', 3), vec![], true),
        ("gate still open", command(b'G', 200), vec![], true),
        (
            "gate closed",
            command(b'G', 10),
            vec![(p::RELEASE, 0.01)],
            false,
        ),
        (
            "died away",
            HIT,
            vec![(p::SUSTAIN, 0.), (p::DECAY, 0.1)],
            false,
        ),
        ("ended", HIT, vec![(p::TUNE, 24.)], false),
    ];
    const ROW: usize = 6000;
    for (name, cell, params, sounds) in cases {
        for (row, preroll) in [(8, 0), (11, 0), (11, 4)] {
            let mut straight = sampler_song(cell, &params);
            straight.play(0, 0);
            let straight = heard(&mut straight, (row + 4) * ROW);
            let mut chased = sampler_song(cell, &params);
            assert_eq!(chased.play_chased_preroll(0, row, 1, preroll), 0);
            let chased = heard(&mut chased, 4 * ROW);
            let level = chased.iter().fold(0f32, |m, x| m.max(x[0].abs()));
            assert_eq!(level > 0.01, sounds, "{name} from row {row}: level {level}");
            // The first moments differ: it fades in, and the filters start empty.
            for (i, (a, b)) in chased
                .iter()
                .zip(&straight[row * ROW..])
                .enumerate()
                .skip(2400)
            {
                for side in 0..2 {
                    assert!(
                        (a[side] - b[side]).abs() < 2e-3,
                        "{name} from row {row} with {preroll} of preroll, frame {i}: {} against {}",
                        a[side],
                        b[side]
                    );
                }
            }
            let step = chased[..200].windows(2).map(|w| (w[1][0] - w[0][0]).abs());
            assert!(chased[0][0].abs() < 0.02 || preroll > 0, "{name}: a click");
            assert!(step.fold(0f32, f32::max) < 0.06, "{name}: a click");
        }
    }
}
