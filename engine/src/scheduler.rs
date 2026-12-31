//! Frozen row snapshots and a fixed-capacity stable min-heap.
use crate::{
    contract as c,
    song::{Cell, Lane, Song, SongLane, SongPoint},
};
pub fn probability_hash(seed: u32, pattern: u32, row: u32, channel: u32, pass: u32) -> u32 {
    let mut x = seed
        ^ pattern.wrapping_mul(c::hash::K1)
        ^ row.wrapping_mul(c::hash::K2)
        ^ channel.wrapping_mul(c::hash::K3)
        ^ pass.wrapping_mul(c::hash::K4);
    x ^= x >> 16;
    x = x.wrapping_mul(c::hash::M1);
    x ^= x >> 15;
    x = x.wrapping_mul(c::hash::M2);
    x ^ (x >> 16)
}
pub fn decision(seed: u32, pattern: u32, row: u32, ch: u32, pass: u32, prob: u8, cond: u8) -> bool {
    (cond == 0 || pass % (cond & 15) as u32 == (cond >> 4) as u32 - 1)
        && (prob == 255 || probability_hash(seed, pattern, row, ch, pass) % 100 < prob as u32)
}
#[derive(Clone, Copy, Default)]
pub struct Hit {
    pub ch: usize,
    pub note: u8,
    pub instrument: u8,
    pub chord: u8,
    pub song_chord: Option<crate::song::SongChord>,
    pub volume: u8,
    pub throw: f32,
    pub scale: f32,
    pub group: u64,
    pub preview: bool,
    /// Straight beat length frozen with the launching row (also for ratchets).
    pub beat_frames: f64,
    /// N duration in samples, frozen from the launching row's swung ticks.
    pub slide_frames: f64,
    pub ratchet: bool,
}
#[derive(Clone, Copy, Default)]
pub struct Event {
    pub at: u64,
    pub serial: u64,
    pub gate: bool,
    pub hit: Hit,
}
#[derive(Clone, Copy, Default)]
struct Queued {
    at: u64,
    serial: u64,
    slot: usize,
    gate: bool,
}
impl Queued {
    fn key(&self) -> (u64, bool, u64) {
        (self.at, !self.gate, self.serial)
    }
    fn before(&self, other: &Self) -> bool {
        self.key() < other.key()
    }
}
pub struct Queue {
    data: [Event; 1024],
    // Heap moves compact keys/slot indices, never the large immutable Hit payload.
    heap: [Queued; 1024],
    free: [usize; 1024],
    len: usize,
    capacity: usize,
    serial: u64,
    batch: bool,
    sorted: bool,
    scratch: [Queued; 1024],
}
impl Default for Queue {
    fn default() -> Self {
        Self {
            data: [Event::default(); 1024],
            heap: [Queued::default(); 1024],
            free: std::array::from_fn(|i| i),
            len: 0,
            capacity: 256,
            serial: 0,
            batch: false,
            sorted: true,
            scratch: [Queued::default(); 1024],
        }
    }
}
impl Queue {
    pub(crate) fn set_capacity(&mut self, capacity: usize) {
        assert!(capacity <= 1024 && self.len <= capacity);
        self.capacity = capacity;
    }
    pub(crate) fn is_full(&self) -> bool {
        self.len == self.capacity
    }
    pub fn clear(&mut self) {
        // Return only live slots. The remaining free suffix already contains
        // every other slot exactly once; physical slots are not tie keys.
        for (free, entry) in self.free[..self.len].iter_mut().zip(&self.heap[..self.len]) {
            *free = entry.slot;
        }
        self.len = 0;
        self.sorted = true;
        self.batch = false;
    }
    pub fn push(&mut self, mut e: Event) -> bool {
        if self.len == self.capacity {
            return false;
        }
        e.serial = self.serial;
        self.serial = self.serial.wrapping_add(1);
        let mut i = self.len;
        let slot = self.free[i];
        self.data[slot] = e;
        let key = Queued {
            at: e.at,
            serial: e.serial,
            slot,
            gate: e.gate,
        };
        self.len += 1;
        self.sorted &= i == 0 || !key.before(&self.heap[i - 1]);
        if self.batch {
            self.heap[i] = key;
            return true;
        }
        while i > 0 {
            let p = (i - 1) / 2;
            if !key.before(&self.heap[p]) {
                break;
            }
            self.heap[i] = self.heap[p];
            i = p;
        }
        self.heap[i] = key;
        true
    }
    /// Replay schedules a complete row before consuming anything. Appending
    /// preserves serial order within equal-time/gate keys; ordinary
    /// scheduling continues to use the heap.
    pub(crate) fn begin_batch(&mut self) {
        self.ensure_sorted();
        self.batch = true;
    }
    pub(crate) fn end_batch(&mut self) {
        self.ensure_sorted();
        self.batch = false;
    }
    fn ensure_sorted(&mut self) {
        if self.sorted {
            return;
        }
        // Existing ties are already in serial order; newly appended events
        // follow them in increasing serial order. Pack the tie rank and gate
        // priority beneath a relative timestamp so only integer keys move.
        // Keep the full comparator for serial wrap or an unusually wide span.
        let mut low = u64::MAX;
        let mut high = 0;
        let mut serial_ordered = self.batch;
        for e in &self.heap[..self.len] {
            low = low.min(e.at);
            high = high.max(e.at);
            serial_ordered &= e.serial < self.serial;
        }
        if serial_ordered && high - low <= (u32::MAX >> 11) as u64 {
            let mut keys = [0u32; 1024];
            for (i, e) in self.heap[..self.len].iter().enumerate() {
                keys[i] = (((e.at - low) as u32) << 11) | ((!e.gate as u32) << 10) | i as u32;
            }
            // The low eight rank bits are already ascending. Stable radix
            // passes sort the remaining two rank bits, priority and timestamp.
            let mut work = [0u32; 1024];
            let (mut input, mut output) = (&mut keys, &mut work);
            let max_key = ((high - low) << 11) | 1023 | 1024;
            for shift in [8, 16, 24] {
                if max_key >> shift == 0 {
                    break;
                }
                let mut counts = [0usize; 256];
                for &key in &input[..self.len] {
                    counts[((key >> shift) & 255) as usize] += 1;
                }
                let mut start = 0;
                // The top radix digit cannot exceed the packed span. Avoid
                // walking empty high buckets on these short row queues.
                let buckets = ((max_key >> shift).min(255) + 1) as usize;
                for count in &mut counts[..buckets] {
                    let n = *count;
                    *count = start;
                    start += n;
                }
                for &key in &input[..self.len] {
                    let index = &mut counts[((key >> shift) & 255) as usize];
                    output[*index] = key;
                    *index += 1;
                }
                std::mem::swap(&mut input, &mut output);
            }
            for (out, &key) in self.scratch[..self.len].iter_mut().zip(&input[..self.len]) {
                *out = self.heap[(key & 1023) as usize];
            }
            self.heap[..self.len].copy_from_slice(&self.scratch[..self.len]);
        } else {
            self.heap[..self.len].sort_unstable_by_key(Queued::key);
        }
        self.sorted = true;
    }
    pub(crate) fn translate(&mut self, offset: u64) {
        for entry in &mut self.heap[..self.len] {
            entry.at = entry.at.wrapping_add(offset);
            self.data[entry.slot].at = entry.at;
        }
    }
    /// Prefix replay consumes a whole row's events at once. Sorting compact
    /// keys preserves exactly (time, gate priority, serial) while avoiding a
    /// separate heap repair for every ratchet/gate. The sorted remainder is
    /// also a valid min-heap for subsequent ordinary scheduling and playback.
    pub(crate) fn drain_due(&mut self, frame: u64, mut consume: impl FnMut(&Event)) {
        if self.len == 0 || self.heap[0].at > frame {
            return;
        }
        self.ensure_sorted();
        let due = self.heap[..self.len].partition_point(|e| e.at <= frame);
        let remaining = self.len - due;
        for (i, entry) in self.heap[..due].iter().enumerate() {
            consume(&self.data[entry.slot]);
            self.free[remaining + i] = entry.slot;
        }
        self.heap.copy_within(due..self.len, 0);
        self.len = remaining;
    }
    pub fn pop_due(&mut self, frame: u64) -> Option<Event> {
        if self.len == 0 || self.heap[0].at > frame {
            return None;
        }
        let slot = self.heap[0].slot;
        let e = self.data[slot];
        self.len -= 1;
        self.free[self.len] = slot;
        self.sorted = self.len < 2;
        if self.len > 0 {
            let tail = self.heap[self.len];
            let mut i = 0;
            while i * 2 + 1 < self.len {
                let mut j = i * 2 + 1;
                if j + 1 < self.len && self.heap[j + 1].before(&self.heap[j]) {
                    j += 1;
                }
                if !self.heap[j].before(&tail) {
                    break;
                }
                self.heap[i] = self.heap[j];
                i = j;
            }
            self.heap[i] = tail;
        }
        Some(e)
    }
}
/// A value-only snapshot: endpoint edits and bank reuse cannot change this row.
#[derive(Clone, Copy)]
pub struct LaneSegment {
    pub target: u16,
    pub interp: u8,
    pub explicit: bool,
    pub has_value: bool,
    pub start_row: usize,
    pub end_row: usize,
    pub from: f32,
    pub to: f32,
}
impl LaneSegment {
    const EMPTY: Self = Self {
        target: c::blob::LANE_UNUSED,
        interp: 0,
        explicit: false,
        has_value: false,
        start_row: 0,
        end_row: 0,
        from: 0.,
        to: 0.,
    };
    fn new(lane: &Lane, row: usize, rows: usize) -> Self {
        if lane.target == c::blob::LANE_UNUSED {
            return Self::EMPTY;
        }
        let before = (0..=row)
            .rev()
            .find(|&r| lane.points[r] != c::blob::POINT_EMPTY);
        let after = (row + 1..rows).find(|&r| lane.points[r] != c::blob::POINT_EMPTY);
        Self::pattern_at(lane, row, before, after)
    }
    fn pattern_at(lane: &Lane, row: usize, before: Option<usize>, after: Option<usize>) -> Self {
        let a = before.unwrap_or(row);
        let b = if lane.interp == c::blob::INTERP_LINEAR {
            after.unwrap_or(a)
        } else {
            a
        };
        Self {
            target: lane.target,
            interp: lane.interp,
            explicit: before == Some(row),
            has_value: before.is_some(),
            start_row: a,
            end_row: b,
            from: lane.points[a] as f32 / c::blob::POINT_MAX as f32,
            to: lane.points[b] as f32 / c::blob::POINT_MAX as f32,
        }
    }
    fn song(lane: &SongLane, points: &[SongPoint], position: usize) -> Self {
        if lane.target == c::blob::LANE_UNUSED {
            return Self::EMPTY;
        }
        // One upper-bound search (at most 13 probes for 4096 points). No
        // references into a bank survive scheduling, and lookup never arms.
        let next = points.partition_point(|p| p.position as usize <= position);
        Self::song_at(lane, points, position, next)
    }
    fn song_at(lane: &SongLane, points: &[SongPoint], position: usize, next: usize) -> Self {
        let before = next.checked_sub(1).map(|i| points[i]);
        let after = points.get(next).copied();
        let a = before.unwrap_or_default();
        let z = if lane.interp == c::blob::INTERP_LINEAR {
            after.unwrap_or(a)
        } else {
            a
        };
        Self {
            target: lane.target,
            interp: lane.interp,
            explicit: before.is_some_and(|p| p.position as usize == position),
            has_value: before.is_some(),
            start_row: a.position as usize,
            end_row: z.position as usize,
            from: a.value as f32 / c::blob::POINT_MAX as f32,
            to: z.value as f32 / c::blob::POINT_MAX as f32,
        }
    }
    pub fn value(&self, row: usize, fraction: f64) -> f32 {
        if self.interp == c::blob::INTERP_LINEAR && self.end_row > self.start_row {
            let t =
                ((row - self.start_row) as f64 + fraction) / (self.end_row - self.start_row) as f64;
            (self.from as f64 + (self.to - self.from) as f64 * t) as f32
        } else {
            self.from
        }
    }
}

/// Monotone cursors for a first-arrival prefix. Edits restart these cursors;
/// they never refer to bank storage or affect normal lookahead snapshots.
pub(crate) struct ReplayLanes {
    pattern_before: [Option<usize>; c::MAX_AUTOMATION_LANES],
    pattern_next: [usize; c::MAX_AUTOMATION_LANES],
    song_next: [usize; c::MAX_SONG_LANES],
}

impl Default for ReplayLanes {
    fn default() -> Self {
        Self {
            pattern_before: [None; c::MAX_AUTOMATION_LANES],
            pattern_next: [0; c::MAX_AUTOMATION_LANES],
            song_next: [0; c::MAX_SONG_LANES],
        }
    }
}

#[derive(Clone, Copy)]
pub struct Row {
    pub song_position: usize,
    pub song_lane_mask: u64,
    pub lane_mask: u64,
    pub cancel_song: bool,
    pub song_lanes: [LaneSegment; c::MAX_SONG_LANES],
    pub order: usize,
    pub pattern: usize,
    pub row: usize,
    pub pass: u32,
    pub start: f64,
    /// Integer translation applied after rounding the cumulative song clock.
    /// Zero for ordinary play; wrapping arithmetic also represents a negative
    /// translation when a long prefix launches early in the host timeline.
    pub frame_offset: u64,
    pub length: f64,
    pub straight: f64,
    pub tick: f64,
    pub ticks: u8,
    pub cells: [Cell; c::CHANNELS],
    pub chords: [crate::song::SongChord; 16],
    pub cell_mask: u64,
    pub command_mask: u64,
    pub inherit_mask: u64,
    pub lanes: [LaneSegment; c::MAX_AUTOMATION_LANES],
}
impl Row {
    /// A frozen row retains its notes/chords across edits, but must never arm
    /// an automation reference belonging to a replaced positional instance.
    pub(crate) fn discard_insert_lanes(&mut self, changed: &[u8; c::CHANNELS]) {
        for (lanes, mask) in [
            (&mut self.lanes, &mut self.lane_mask),
            (&mut self.song_lanes, &mut self.song_lane_mask),
        ] {
            for (i, lane) in lanes.iter_mut().enumerate() {
                if c::param_id::decode_insert_param_id(lane.target as u32)
                    .is_some_and(|(ch, slot, _)| changed[ch as usize] & (1 << slot) != 0)
                {
                    *lane = LaneSegment::EMPTY;
                    *mask &= !(1 << i);
                }
            }
        }
    }
    pub fn frame_at(&self, offset: f64) -> u64 {
        ((self.start + offset).ceil() as u64).wrapping_add(self.frame_offset)
    }
    pub fn new(song: &Song, sr: f32, order: usize, row: usize, pass: u32, start: f64) -> Self {
        let song_lanes = std::array::from_fn(|i| {
            LaneSegment::song(
                &song.song_lanes[i],
                song.song_points(i),
                song.position(order, row),
            )
        });
        let lanes = std::array::from_fn(|i| {
            LaneSegment::new(
                &song.lanes[song.orders[order] as usize][i],
                row,
                song.rows(order),
            )
        });
        Self::with_lanes(song, sr, (order, row, pass, start), song_lanes, lanes)
    }
    pub(crate) fn chase(
        song: &Song,
        sr: f32,
        position: usize,
        pass: u32,
        start: f64,
        cursors: &mut ReplayLanes,
    ) -> Self {
        let (order, row) = song.locate(position);
        let rows = song.rows(order);
        if row == 0 {
            cursors.pattern_before.fill(None);
            cursors.pattern_next.fill(0);
        }
        let song_lanes = std::array::from_fn(|i| {
            let lane = &song.song_lanes[i];
            if lane.target == c::blob::LANE_UNUSED {
                return LaneSegment::EMPTY;
            }
            let points = song.song_points(i);
            let next = &mut cursors.song_next[i];
            while *next < points.len() && points[*next].position as usize <= position {
                *next += 1;
            }
            LaneSegment::song_at(lane, points, position, *next)
        });
        let lanes = std::array::from_fn(|i| {
            let lane = &song.lanes[song.orders[order] as usize][i];
            if lane.target == c::blob::LANE_UNUSED {
                return LaneSegment::EMPTY;
            }
            let next = &mut cursors.pattern_next[i];
            if *next <= row {
                if lane.points[*next] != c::blob::POINT_EMPTY {
                    cursors.pattern_before[i] = Some(*next);
                }
                *next += 1;
            }
            while *next < rows && lane.points[*next] == c::blob::POINT_EMPTY {
                *next += 1;
            }
            LaneSegment::pattern_at(
                lane,
                row,
                cursors.pattern_before[i],
                (*next < rows).then_some(*next),
            )
        });
        Self::with_lanes(song, sr, (order, row, pass, start), song_lanes, lanes)
    }
    fn with_lanes(
        song: &Song,
        sr: f32,
        position: (usize, usize, u32, f64),
        song_lanes: [LaneSegment; c::MAX_SONG_LANES],
        lanes: [LaneSegment; c::MAX_AUTOMATION_LANES],
    ) -> Self {
        let (order, row, pass, start) = position;
        let pattern = song.orders[order] as usize;
        let straight = sr as f64 * 60. / (song.bpm as f64 * 4.);
        let length = straight
            * (1.
                + if row & 1 == 0 {
                    song.swing as f64
                } else {
                    -(song.swing as f64)
                });
        let mut cell_mask = 0;
        let mut command_mask = 0;
        let mut inherit_mask = 0;
        let cells = std::array::from_fn(|ch| {
            let cell = song.cell(pattern, row, ch);
            let a = cell.0;
            if a[0] != 0 || a[1] != 0 {
                cell_mask |= 1u64 << ch;
            }
            if a[8] != 0 || a[10] != 0 {
                command_mask |= 1u64 << ch;
            }
            if a[1] != 0 {
                inherit_mask |= 1u64 << ch;
            }
            cell
        });
        Self {
            song_position: song.position(order, row),
            song_lane_mask: song_lanes.iter().enumerate().fold(0, |m, (i, l)| {
                if l.target != c::blob::LANE_UNUSED {
                    m | (1 << i)
                } else {
                    m
                }
            }),
            lane_mask: lanes.iter().enumerate().fold(0, |m, (i, l)| {
                if l.target != c::blob::LANE_UNUSED {
                    m | (1 << i)
                } else {
                    m
                }
            }),
            cancel_song: false,
            song_lanes,
            order,
            pattern,
            row,
            pass,
            start,
            frame_offset: 0,
            length,
            straight,
            tick: length / song.ticks as f64,
            ticks: song.ticks,
            cells,
            chords: song.chords,
            cell_mask,
            command_mask,
            inherit_mask,
            lanes,
        }
    }
}
pub fn chord_members(root: u8, chord: u8) -> ([(i32, usize); 6], usize) {
    let kind = (chord & 15) as usize;
    let intervals = if kind == 0 || kind > c::CHORDS.len() {
        &[][..]
    } else {
        c::CHORDS[kind - 1].intervals
    };
    voice_intervals(root, chord, intervals)
}
pub fn hit_members(hit: &Hit, enabled: bool) -> ([(i32, usize); 6], usize) {
    if !enabled {
        return chord_members(hit.note, 0);
    }
    if let Some(chord) = hit.song_chord {
        let intervals = chord.intervals.map(i32::from);
        voice_intervals(hit.note, hit.chord, &intervals[..chord.count as usize])
    } else {
        chord_members(hit.note, hit.chord)
    }
}
pub fn voice_intervals(root: u8, chord: u8, intervals: &[i32]) -> ([(i32, usize); 6], usize) {
    let mut notes = std::array::from_fn(|i| (root as i32, i));
    if intervals.is_empty() {
        return (notes, 1);
    }
    let n = intervals.len();
    for i in 0..n {
        notes[i].0 += intervals[i];
    }
    for note in notes
        .iter_mut()
        .take((((chord >> 4) & 3) as usize).min(n - 1))
    {
        note.0 += 12;
    }
    notes[..n].sort_unstable();
    if chord & 64 != 0 {
        for i in (1..n).step_by(2) {
            notes[i].0 += 12;
        }
        notes[..n].sort_unstable();
    }
    if chord & 128 != 0 {
        notes[n - 1].0 -= 12;
        notes[..n].sort_unstable();
    }
    (notes, n)
}

pub fn chord_notes(root: u8, chord: u8) -> ([i32; 6], usize) {
    let (members, count) = chord_members(root, chord);
    (members.map(|(pitch, _)| pitch), count)
}

#[cfg(test)]
mod queue_tests {
    use super::*;

    #[test]
    fn replay_batches_match_heap_with_ties_wrap_overflow_and_wide_times() {
        let mut batch = Queue::default();
        let mut heap = Queue::default();
        let mut rng = 7u64;
        for round in 0..300 {
            if round % 37 == 0 {
                batch.clear();
                heap.clear();
                batch.serial = u64::MAX - 40;
                heap.serial = u64::MAX - 40;
            }
            batch.begin_batch();
            for i in 0..(round % 280) {
                rng = rng.wrapping_mul(6364136223846793005).wrapping_add(1);
                let at = if round % 3 == 0 { rng } else { rng % 16 };
                let e = Event {
                    at,
                    gate: i % 3 == 0,
                    hit: Hit {
                        group: rng,
                        ..Hit::default()
                    },
                    ..Event::default()
                };
                assert_eq!(batch.push(e), heap.push(e));
            }
            batch.end_batch();
            let frame = if round % 7 == 0 { u64::MAX } else { 7 };
            let mut actual = Vec::new();
            batch.drain_due(frame, |e| actual.push(*e));
            for a in actual {
                let b = heap.pop_due(frame).unwrap();
                assert_eq!(
                    (a.at, a.gate, a.serial, a.hit.group),
                    (b.at, b.gate, b.serial, b.hit.group)
                );
            }
            assert!(heap.pop_due(frame).is_none());
            // Interleave ordinary scheduling with the sorted replay remainder.
            let e = Event {
                at: round,
                ..Event::default()
            };
            assert_eq!(batch.push(e), heap.push(e));
        }
        while let Some(a) = batch.pop_due(u64::MAX) {
            let b = heap.pop_due(u64::MAX).unwrap();
            assert_eq!(
                (a.at, a.gate, a.serial, a.hit.group),
                (b.at, b.gate, b.serial, b.hit.group)
            );
        }
        assert!(heap.pop_due(u64::MAX).is_none());
    }

    #[test]
    fn indexed_heap_matches_stable_sorted_events_through_reuse_and_full_queue() {
        let mut queue = Queue::default();
        let mut reference = Vec::<Event>::new();
        let mut serial = 0;
        let mut rng = 1u32;
        for iteration in 0..20000 {
            rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
            if iteration % 997 == 0 {
                queue.clear();
                reference.clear();
            }
            if iteration % 101 == 0 {
                let frame = (rng % 41) as u64;
                let mut actual = Vec::new();
                queue.drain_due(frame, |e| {
                    actual.push((e.at, e.gate, e.serial, e.hit.group))
                });
                let due = reference.partition_point(|e| e.at <= frame);
                let expected: Vec<_> = reference
                    .drain(..due)
                    .map(|e| (e.at, e.gate, e.serial, e.hit.group))
                    .collect();
                assert_eq!(actual, expected);
            }
            if rng & 3 != 0 {
                let e = Event {
                    at: (rng % 37) as u64,
                    gate: rng & 16 != 0,
                    hit: Hit {
                        group: iteration,
                        ..Hit::default()
                    },
                    ..Event::default()
                };
                let accepted = reference.len() < 256;
                assert_eq!(queue.push(e), accepted);
                if accepted {
                    reference.push(Event { serial, ..e });
                    serial += 1;
                    reference.sort_by_key(|e| (e.at, !e.gate, e.serial));
                }
            } else {
                let frame = (rng % 41) as u64;
                let expected = if reference.first().is_some_and(|e| e.at <= frame) {
                    Some(reference.remove(0))
                } else {
                    None
                };
                let actual = queue.pop_due(frame);
                let key = |e: Event| (e.at, e.gate, e.serial, e.hit.group);
                assert_eq!(actual.map(key), expected.map(key));
            }
        }
        queue.translate(100);
        for expected in reference {
            let actual = queue.pop_due(u64::MAX).unwrap();
            assert_eq!(
                (actual.at, actual.serial, actual.hit.group),
                (expected.at + 100, expected.serial, expected.hit.group)
            );
        }
        assert!(queue.pop_due(u64::MAX).is_none());
    }
}

#[cfg(test)]
mod m16_queue_tests {
    use super::*;
    #[test]
    fn expanded_batch_ties_overflow_reuse_and_serial_wrap() {
        for capacity in [256, 272, 512, 1024] {
            for serial in [0, u64::MAX - 800] {
                let mut q = Queue::default();
                q.set_capacity(capacity);
                q.serial = serial;
                let mut expected = Vec::new();
                q.begin_batch();
                for i in 0..capacity + 100 {
                    let e = Event {
                        at: ((i * 7919) % 197) as u64,
                        gate: i % 3 == 0,
                        hit: Hit {
                            group: i as u64,
                            ..Hit::default()
                        },
                        ..Event::default()
                    };
                    assert_eq!(q.push(e), i < capacity);
                    if i < capacity {
                        expected.push(Event {
                            serial: serial.wrapping_add(i as u64),
                            ..e
                        });
                    }
                }
                q.end_batch();
                expected.sort_by_key(|e| (e.at, !e.gate, e.serial));
                let mut actual = Vec::new();
                q.drain_due(u64::MAX, |e| {
                    actual.push((e.at, e.gate, e.serial, e.hit.group))
                });
                assert_eq!(
                    actual,
                    expected
                        .iter()
                        .map(|e| (e.at, e.gate, e.serial, e.hit.group))
                        .collect::<Vec<_>>()
                );
                assert!(!q.is_full());
                q.clear();
                for _ in 0..capacity {
                    assert!(q.push(Event::default()));
                }
                assert!(!q.push(Event::default()));
            }
        }
    }
}
