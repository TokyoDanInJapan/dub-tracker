//! Bounded, transactional decoding. Every bank owns maximum-size cell storage.
use crate::contract::{self as c, blob as b, err};

mod decode;

#[derive(Clone, Copy)]
pub struct Lane {
    pub target: u16,
    pub interp: u8,
    pub points: [u16; c::ROWS],
}
impl Default for Lane {
    fn default() -> Self {
        Self {
            target: b::LANE_UNUSED,
            interp: b::INTERP_STEP,
            points: [b::POINT_EMPTY; c::ROWS],
        }
    }
}

/// Packed sparse point storage: exactly four bytes per point in both banks.
#[derive(Clone, Copy, Default)]
#[repr(C)]
pub struct SongPoint {
    pub position: u16,
    pub value: u16,
}
#[derive(Clone, Copy)]
pub struct SongLane {
    pub target: u16,
    pub interp: u8,
    pub count: usize,
    pub offset: usize,
}
impl Default for SongLane {
    fn default() -> Self {
        Self {
            target: b::LANE_UNUSED,
            interp: b::INTERP_STEP,
            count: 0,
            offset: 0,
        }
    }
}

// Parameter metadata is immutable. Keep lookup independent of lane count.
const fn spec_map(specs: &'static [c::ParamSpec]) -> [Option<&'static c::ParamSpec>; 64] {
    let mut map = [None; 64];
    let mut i = 0;
    while i < specs.len() {
        map[specs[i].index] = Some(&specs[i]);
        i += 1;
    }
    map
}
const GLOBAL_SPECS: [Option<&c::ParamSpec>; 64] = spec_map(c::global::SPECS);
const CHANNEL_SPECS: [Option<&c::ParamSpec>; 64] = spec_map(c::channel::SPECS);
pub fn lane_spec(target: u16) -> Option<&'static c::ParamSpec> {
    let id = target as usize;
    if id < 64 {
        GLOBAL_SPECS[id]
    } else if let Some((_, index, _)) = c::param_id::decode_channel_param_id(target as u32) {
        CHANNEL_SPECS[index as usize]
    } else {
        None
    }
}

// V8 and earlier encoded this enum against 0..3, including sparse song lanes.
#[cfg(test)]
#[inline(always)]
fn migrate_lfo_target(target: u16, point: u16, version: u16) -> u16 {
    if version <= 8
        && c::param_id::decode_channel_param_id(target as u32)
            .is_some_and(|(_, i, _)| i == c::channel::LFO_TARGET as u32)
        && point != b::POINT_EMPTY
    {
        let k = (3. * point as f64 / 65534. + 0.5).floor();
        (k * 65534. / 5.).round() as u16
    } else {
        point
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Cell(pub [u8; b::CELL_SIZE]);
impl Default for Cell {
    fn default() -> Self {
        Self([0, 0, 255, 0, 255, 0, 0, 0, 0, 0, 0, 0])
    }
}
#[derive(Clone, Copy)]
pub struct Instrument {
    pub kind: u32,
    pub p: [f32; 63],
}
impl Instrument {
    pub const EMPTY_KIND: u32 = 0;
    pub fn new(kind: u32) -> Self {
        let mut v = Self { kind, p: [0.; 63] };
        if let Some(specs) = c::instrument_specs(kind) {
            for s in specs {
                v.p[s.index] = s.default;
            }
        }
        v
    }
}
#[derive(Clone, Copy, Default)]
pub struct Insert {
    pub kind: u32,
    pub p: [f32; 15],
}
impl Insert {
    pub const EMPTY_KIND: u32 = 0;
}
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct SongChord {
    pub count: u8,
    pub intervals: [i8; 6],
}
pub const INSERT_KEY: usize = 64 + 32 * c::CHANNELS;
pub const TARGET_KEYS: usize = INSERT_KEY + 64 * c::CHANNELS;
pub fn insert_spec(kind: u32, index: usize) -> Option<&'static c::ParamSpec> {
    c::insert_specs(kind)?.iter().find(|s| s.index == index)
}

/// Compact internal key; public IDs are decoded exactly once at the boundary.
pub fn target_key(id: u16) -> Option<usize> {
    if let Some((ch, slot, i)) = c::param_id::decode_insert_param_id(id as u32) {
        Some(INSERT_KEY + ch as usize * 64 + slot as usize * 16 + i as usize)
    } else if id < 64 {
        Some(id as usize)
    } else {
        c::param_id::decode_channel_param_id(id as u32)
            .map(|(ch, i, _)| 64 + ch as usize * 32 + i as usize)
    }
}
pub fn key_id(key: usize) -> u16 {
    if key >= INSERT_KEY {
        (8192 + key - INSERT_KEY) as u16
    } else if key < 64 {
        key as u16
    } else {
        c::param_id::channel_param_id(((key - 64) / 32) as u32, ((key - 64) % 32) as u32).unwrap()
            as u16
    }
}
fn target_valid(target: u16, version: u16, channels: usize) -> bool {
    target < 64
        || (version >= 17
            && c::param_id::decode_insert_param_id(target as u32)
                .is_some_and(|(ch, _, _)| (ch as usize) < channels))
        || c::param_id::decode_channel_param_id(target as u32)
            .is_some_and(|(ch, _, since)| since <= version && (ch as usize) < channels)
}
#[cfg(test)]
fn migrate_point(target: u16, point: u16, version: u16, channels: usize) -> Result<u16, i32> {
    if target != c::global::DUCK_SOURCE as u16 || point == b::POINT_EMPTY {
        return Ok(migrate_lfo_target(target, point, version));
    }
    let range = if version <= 6 {
        8.
    } else if version < 15 {
        16.
    } else {
        64.
    };
    let selected = (point as f32 / b::POINT_MAX as f32 * range + 0.5).floor();
    if version >= 15 {
        if selected != 64. && selected >= channels as f32 {
            return Err(err::BAD_LANE);
        }
        Ok(point)
    } else {
        let value = if selected == range { 64. } else { selected };
        Ok((value * b::POINT_MAX as f32 / 64.).round() as u16)
    }
}

// Migration belongs to the lane, not to every point in every lane. Most
// lanes require no second pass; retain the historical f32/f64 arithmetic for
// the two enums whose wire domains changed.
fn migrate_points<'a>(
    target: u16,
    version: u16,
    channels: usize,
    points: impl Iterator<Item = &'a mut u16>,
) -> Result<(), i32> {
    if target == c::global::DUCK_SOURCE as u16 {
        let range = if version <= 6 {
            8.
        } else if version < 15 {
            16.
        } else {
            64.
        };
        for point in points {
            if *point == b::POINT_EMPTY {
                continue;
            }
            let selected = (*point as f32 / b::POINT_MAX as f32 * range + 0.5).floor();
            if version >= 15 {
                if selected != 64. && selected >= channels as f32 {
                    return Err(err::BAD_LANE);
                }
            } else {
                let value = if selected == range { 64. } else { selected };
                *point = (value * b::POINT_MAX as f32 / 64.).round() as u16;
            }
        }
        return Ok(());
    } else if version <= 8
        && c::param_id::decode_channel_param_id(target as u32)
            .is_some_and(|(_, i, _)| i == c::channel::LFO_TARGET as u32)
    {
        for point in points {
            if *point != b::POINT_EMPTY {
                let k = (3. * *point as f64 / 65534. + 0.5).floor();
                *point = (k * 65534. / 5.).round() as u16;
            }
        }
        return Ok(());
    }
    if version <= 16
        && c::param_id::decode_channel_param_id(target as u32)
            .is_some_and(|(_, i, _)| i == c::channel::LFO_SHAPE as u32)
    {
        // Same f32 normalization/multiply/round as historical lane evaluation.
        for point in points {
            if *point != b::POINT_EMPTY {
                let k = (*point as f32 / 65534. * 2. + 0.5).floor();
                *point = (k * 65534. / 5.).round() as u16;
            }
        }
    }
    Ok(())
}

pub struct Song {
    pub version: u16,
    pub channel_count: usize,
    pub wire_channels: usize,
    pub bpm: f32,
    pub swing: f32,
    pub ticks: u8,
    pub seed: u32,
    pub patterns: usize,
    pub order_len: usize,
    pub orders: [u16; c::MAX_ORDERS],
    /// Rows that each pattern plays.
    pub pattern_rows: [u8; c::MAX_PATTERNS],
    /// Rows played before each order entry. Song positions in the engine count played rows only.
    pub starts: [u32; c::MAX_ORDERS],
    pub global: [f32; 64],
    pub channels: [[f32; 32]; c::CHANNELS],
    pub inserts: Box<[[Insert; 4]]>,
    pub chords: [SongChord; 16],
    pub instrument_count: usize,
    pub instruments: [Instrument; c::INSTRUMENT_SLOTS],
    pub cells: Box<[Cell]>,
    validated_cell_version: u16,
    validated_cell_instruments: usize,
    validated_cells: usize,
    pub song_lanes: [SongLane; c::MAX_SONG_LANES],
    pub song_points: Box<[SongPoint]>,
    pub lanes: Box<[[Lane; c::MAX_AUTOMATION_LANES]]>,
}
impl Default for Song {
    fn default() -> Self {
        Self::try_new().expect("song allocation")
    }
}
impl Song {
    pub fn try_new() -> Result<Self, i32> {
        let mut v = Self {
            version: 15,
            channel_count: c::DEFAULT_CHANNELS,
            wire_channels: c::DEFAULT_CHANNELS,
            bpm: 120.,
            swing: 0.,
            ticks: 6,
            seed: 1,
            patterns: 1,
            order_len: 1,
            orders: [0; c::MAX_ORDERS],
            pattern_rows: [c::ROWS as u8; c::MAX_PATTERNS],
            starts: std::array::from_fn(|i| (i * c::ROWS) as u32),
            global: [0.; 64],
            channels: [[0.; 32]; c::CHANNELS],
            inserts: crate::memory::filled(c::CHANNELS, [Insert::default(); 4])?,
            chords: [SongChord::default(); 16],
            instrument_count: c::DEFAULT_INSTRUMENT_SLOTS,
            instruments: [Instrument::new(Instrument::EMPTY_KIND); c::INSTRUMENT_SLOTS],
            song_lanes: [SongLane::default(); c::MAX_SONG_LANES],
            song_points: crate::memory::filled(
                c::MAX_SONG_LANE_POINTS_TOTAL,
                SongPoint::default(),
            )?,
            cells: crate::memory::filled(c::MAX_PATTERNS * c::ROWS * c::CHANNELS, Cell::default())?,
            validated_cell_version: 0,
            validated_cell_instruments: 0,
            validated_cells: 0,
            lanes: crate::memory::filled(
                c::MAX_PATTERNS,
                [Lane::default(); c::MAX_AUTOMATION_LANES],
            )?,
        };
        for s in c::global::SPECS {
            v.global[s.index] = s.default;
        }
        for ch in &mut v.channels {
            for s in c::channel::SPECS {
                ch[s.index] = s.default;
            }
        }
        for kind in c::inst_kick::TYPE_ID..=c::inst_atmos::TYPE_ID {
            v.instruments[kind as usize - 1] = Instrument::new(kind);
        }
        Ok(v)
    }
}

impl Song {
    pub fn resolve_param(&self, target: u16) -> Option<&'static c::ParamSpec> {
        if let Some((ch, slot, i)) = c::param_id::decode_insert_param_id(target as u32) {
            insert_spec(self.inserts[ch as usize][slot as usize].kind, i as usize)
        } else {
            lane_spec(target)
        }
    }
    /// Rows that an order entry plays.
    pub fn rows(&self, order: usize) -> usize {
        self.pattern_rows[self.orders[order] as usize] as usize
    }
    pub fn position(&self, order: usize, row: usize) -> usize {
        self.starts[order] as usize + row
    }
    /// The order entry and row of a song position.
    pub fn locate(&self, position: usize) -> (usize, usize) {
        let order =
            self.starts[..self.order_len].partition_point(|&start| start as usize <= position) - 1;
        (order, position - self.starts[order] as usize)
    }
    pub fn song_points(&self, lane: usize) -> &[SongPoint] {
        let start = self.song_lanes[lane].offset;
        &self.song_points[start..start + self.song_lanes[lane].count]
    }
    pub fn cell(&self, pattern: usize, row: usize, ch: usize) -> Cell {
        if pattern >= self.patterns || row >= c::ROWS || ch >= self.wire_channels {
            Cell::default()
        } else {
            self.cells[(pattern * c::ROWS + row) * self.wire_channels + ch]
        }
    }
}

#[cfg(test)]
mod m16_tests {
    use super::*;
    #[test]
    fn exhaustive_decoder_duck_migration_matches_old_f32_selection() {
        for (version, range) in [(6, 8f32), (7, 16.), (14, 16.)] {
            for q in 0..=65535u16 {
                let migrated =
                    migrate_point(c::global::DUCK_SOURCE as u16, q, version, 16).unwrap();
                let mut actual = q;
                migrate_points(
                    c::global::DUCK_SOURCE as u16,
                    version,
                    16,
                    std::iter::once(&mut actual),
                )
                .unwrap();
                assert_eq!(actual, migrated);
                if q == b::POINT_EMPTY {
                    assert_eq!(migrated, q);
                    continue;
                }
                let old = (q as f32 / 65534. * range + 0.5).floor();
                let expected = if old == range { 64. } else { old };
                assert_eq!(
                    crate::params::lane_value(
                        &c::global::SPECS[c::global::DUCK_SOURCE],
                        migrated as f32 / 65534.
                    ),
                    expected,
                    "version {version}, q {q}"
                );
                assert_eq!(migrate_point(0, q, version, 16), Ok(q));
            }
        }
    }
}
