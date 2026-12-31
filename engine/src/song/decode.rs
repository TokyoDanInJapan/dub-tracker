//! Validate the wire layout before decoding records into the inactive bank.
use super::{
    b, c, err, insert_spec, migrate_points, target_key, target_valid, Insert, Instrument, Lane,
    Song, SongChord, SongLane, SongPoint, TARGET_KEYS,
};

// Decode validates up to 131,072 command bytes per edit. Use the frozen
// command alphabet directly, rather than a linear metadata search per byte.
const COMMAND_VALID: [bool; 256] = {
    let mut valid = [false; 256];
    valid[0] = true;
    let mut i = 0;
    while i < c::COMMANDS.len() {
        valid[c::COMMANDS[i].letter as usize] = true;
        i += 1;
    }
    valid
};

fn u16_at(x: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([x[i], x[i + 1]])
}
fn u32_at(x: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([x[i], x[i + 1], x[i + 2], x[i + 3]])
}
fn f32_at(x: &[u8], i: usize) -> f32 {
    f32::from_bits(u32_at(x, i))
}
fn params(
    x: &[u8],
    offset: usize,
    out: &mut [f32],
    specs: &[c::ParamSpec],
    version: u16,
) -> Result<(), i32> {
    // Only pre-v4 writers used these complete reserved-zero groups.
    // V4 must validate the actual values, even for an all-zero group.
    let reserved = if specs.first().is_some_and(|s| s.key == "masterGain") {
        Some(c::global::REVERB_MODEL..=c::global::REVERB_MOD_RATE_HZ)
    } else if specs.iter().any(|s| s.key == "phaseVariation") {
        Some(c::inst_stab::PHASE_VARIATION..=c::inst_stab::DRIFT_RATE_HZ)
    } else if specs.iter().any(|s| s.key == "noiseModel") {
        Some(c::inst_atmos::NOISE_MODEL..=c::inst_atmos::CRACKLE_DECAY_MS)
    } else {
        None
    };
    let reserved =
        reserved.filter(|r| version <= 3 && r.clone().all(|i| f32_at(x, offset + 4 * i) == 0.));
    let limiter_reserved = version <= 3
        && specs.first().is_some_and(|s| s.key == "masterGain")
        && (c::global::LIMITER_ENABLED..=c::global::LIMITER_RELEASE_MS)
            .all(|i| f32_at(x, offset + 4 * i) == 0.);
    let mut indexed = [None; 64];
    for spec in specs {
        indexed[spec.index] = Some(spec);
    }
    for (i, v) in out.iter_mut().enumerate() {
        // Newly assigned slots were reserved in old blobs. Their bytes have orders
        // parameter meaning, even when zero is a valid value in the new range.
        if let Some(s) = indexed[i].filter(|s| {
            s.since > version
                || reserved.as_ref().is_some_and(|r| r.contains(&i))
                || (limiter_reserved
                    && (c::global::LIMITER_ENABLED..=c::global::LIMITER_RELEASE_MS).contains(&i))
        }) {
            *v = s.legacy;
            continue;
        }
        let mut n = f32_at(x, offset + 4 * i);
        if version < b::VARIABLE_CHANNELS_SINCE
            && offset == b::GLOBAL_PARAMS_OFFSET
            && i == c::global::DUCK_SOURCE
        {
            if !n.is_finite() {
                return Err(err::NON_FINITE_PARAM);
            }
            let max = if version <= b::LEGACY_MAX_VERSION {
                8.
            } else {
                16.
            };
            if !(0. ..=max).contains(&n) || n.fract() != 0. {
                return Err(err::BAD_ENUM);
            }
            if n == max {
                n = 64.;
            }
        }
        if !n.is_finite() {
            return Err(err::NON_FINITE_PARAM);
        }
        if let Some(s) = indexed[i] {
            if matches!(s.curve, c::Curve::Enum | c::Curve::Toggle) {
                if n < s.min
                    || n > s.max
                    || (version <= 16 && s.key == "lfoShape" && n > 2.)
                    || n.fract() != 0.
                {
                    return Err(err::BAD_ENUM);
                }
            } else if n < s.min || n > s.max {
                return Err(err::LIMIT_EXCEEDED);
            }
            *v = n;
        } else {
            if n != 0. {
                return Err(err::BAD_HEADER);
            }
            *v = 0.;
        }
    }
    Ok(())
}

// Legacy blobs have fewer channels on the wire than the engine can address.
struct Layout {
    version: u16,
    channels: usize,
    addressable: usize,
    instrument_count: usize,
    patterns: usize,
    orders: usize,
    instruments_offset: usize,
    orders_offset: usize,
    lengths_offset: usize,
    cells_offset: usize,
    lanes_offset: usize,
}

impl Layout {
    fn read(x: &[u8]) -> Result<Self, i32> {
        if x.len() < b::HEADER_SIZE || x.len() > c::UPLOAD_CAPACITY {
            return Err(err::BAD_LENGTH);
        }
        if x[..4] != b::MAGIC {
            return Err(err::BAD_MAGIC);
        }
        let version = u16_at(x, b::OFF_BLOB_VERSION);
        // The frozen contract explicitly enumerates every accepted wire version.
        // Do not infer support from a future generated current-version number.
        if !b::ACCEPTED_VERSIONS.contains(&version) {
            return Err(err::UNSUPPORTED_VERSION);
        }
        let legacy = version <= b::LEGACY_MAX_VERSION;
        let channels = if legacy {
            b::LEGACY_CHANNELS
        } else if version < b::VARIABLE_CHANNELS_SINCE {
            c::FIXED_LAYOUT_CHANNELS
        } else {
            x[b::OFF_CHANNELS] as usize
        };
        if channels == 0 || channels > c::CHANNELS {
            return Err(err::BAD_HEADER);
        }
        let addressable = if version < b::VARIABLE_CHANNELS_SINCE {
            c::FIXED_LAYOUT_CHANNELS
        } else {
            channels
        };
        let instrument_count = if version >= b::VARIABLE_INSTRUMENTS_SINCE {
            let count = x[b::OFF_INSTRUMENT_COUNT] as usize;
            if count == 0 || count > c::INSTRUMENT_SLOTS {
                return Err(err::BAD_HEADER);
            }
            count
        } else {
            if x[b::OFF_INSTRUMENT_COUNT] != 0 {
                return Err(err::BAD_HEADER);
            }
            c::FIXED_LAYOUT_INSTRUMENT_SLOTS
        };
        let instruments_offset = if legacy {
            b::LEGACY_INSTRUMENTS_OFFSET
        } else if version < b::VARIABLE_CHANNELS_SINCE {
            b::INSTRUMENTS_OFFSET
        } else {
            b::CHANNEL_PARAMS_OFFSET
                + channels * b::CHANNEL_RECORD_SIZE
                + if version >= b::INSERTS_SINCE {
                    channels * c::INSERT_SLOTS * b::INSERT_RECORD_SIZE
                } else {
                    0
                }
        };
        let orders_offset = if legacy {
            b::LEGACY_ORDERS_OFFSET
        } else if version < b::VARIABLE_CHANNELS_SINCE {
            b::ORDERS_OFFSET
        } else {
            instruments_offset
                + instrument_count * b::INSTRUMENT_RECORD_SIZE
                + if version >= b::SONG_CHORDS_SINCE {
                    c::SONG_CHORDS * b::SONG_CHORD_RECORD_SIZE
                } else {
                    0
                }
        };
        if u16_at(x, b::OFF_HEADER_SIZE) as usize != b::HEADER_SIZE
            || x[b::OFF_CHANNELS] as usize != channels
            || x[b::OFF_ROWS] != 64
            || x[32..64].iter().any(|&v| v != 0)
        {
            return Err(err::BAD_HEADER);
        }
        let patterns = u16_at(x, b::OFF_NUM_PATTERNS) as usize;
        let orders = u16_at(x, b::OFF_ORDER_LENGTH) as usize;
        if patterns == 0
            || patterns > c::MAX_PATTERNS
            || orders == 0
            || orders > c::MAX_ORDERS
            || !(1..=16).contains(&x[b::OFF_TICKS_PER_ROW])
        {
            return Err(err::LIMIT_EXCEEDED);
        }
        let lengths_offset = (orders_offset + orders * 2 + 3) & !3;
        let cells_offset = if version >= b::PATTERN_LENGTHS_SINCE {
            (lengths_offset + patterns + 3) & !3
        } else {
            lengths_offset
        };
        let lanes_offset = cells_offset + patterns * c::ROWS * channels * b::CELL_SIZE;

        Ok(Self {
            version,
            channels,
            addressable,
            instrument_count,
            patterns,
            orders,
            instruments_offset,
            orders_offset,
            lengths_offset,
            cells_offset,
            lanes_offset,
        })
    }

    fn lane_offsets(&self, x: &[u8], counts: &mut [usize]) -> Result<(usize, usize), i32> {
        let Self {
            version,
            patterns,
            lanes_offset,
            ..
        } = *self;
        let records_offset = if version >= 13 {
            let end = lanes_offset
                .checked_add((patterns * 2 + 3) & !3)
                .ok_or(err::BAD_LENGTH)?;
            let table = x.get(lanes_offset..end).ok_or(err::BAD_LENGTH)?;
            for (p, count) in counts.iter_mut().enumerate() {
                *count = u16_at(table, p * 2) as usize;
                if *count > c::MAX_AUTOMATION_LANES {
                    return Err(err::BAD_LANE);
                }
            }
            if table[patterns * 2..].iter().any(|&b| b != 0) {
                return Err(err::BAD_HEADER);
            }
            end
        } else {
            if version >= 2 {
                counts.fill(c::LEGACY_MAX_AUTOMATION_LANES);
            }
            lanes_offset
        };
        let records = counts
            .iter()
            .try_fold(0usize, |n, &v| n.checked_add(v))
            .ok_or(err::BAD_LENGTH)?;
        let total = records_offset
            .checked_add(
                records
                    .checked_mul(b::LANE_RECORD_SIZE)
                    .ok_or(err::BAD_LENGTH)?,
            )
            .ok_or(err::BAD_LENGTH)?;
        if (version < 8 && total != x.len())
            || total > x.len()
            || u32_at(x, b::OFF_TOTAL_LENGTH) as usize != x.len()
        {
            return Err(err::BAD_LENGTH);
        }
        Ok((records_offset, total))
    }
}

impl Song {
    pub fn decode(&mut self, x: &[u8]) -> Result<(), i32> {
        let layout = Layout::read(x)?;
        let mut counts = [0usize; c::MAX_PATTERNS];
        let (records_offset, song_lanes_offset) =
            layout.lane_offsets(x, &mut counts[..layout.patterns])?;
        let Layout {
            version,
            channels,
            addressable,
            instrument_count,
            patterns,
            orders,
            ..
        } = layout;
        // The fixed prefix has been bounds checked above. The variable suffix
        // checks each record before any field read, including zero-point lanes.
        self.inserts.fill([Insert::default(); 4]);
        self.chords.fill(SongChord::default());
        if version >= b::INSERTS_SINCE {
            self.decode_inserts(x, channels, version)?;
        }
        if version >= b::SONG_CHORDS_SINCE {
            self.decode_chords(
                x,
                layout.instruments_offset + instrument_count * b::INSTRUMENT_RECORD_SIZE,
            )?;
        }
        self.song_lanes.fill(SongLane::default());
        self.decode_lengths(x, &layout)?;
        if version >= 8 {
            self.decode_song_lanes(x, song_lanes_offset, &layout)?;
        }

        let (bpm, swing) = Self::decode_tempo(x)?;
        self.decode_mixer(x, &layout)?;
        self.decode_instruments(x, &layout)?;
        self.decode_orders(x, &layout)?;
        // Unreachable cells are invalidated by the committed dimensions; every
        // reachable cell is overwritten below, avoiding maximum-bank clears.
        self.decode_cells(x, &layout)?;
        self.decode_pattern_lanes(x, &layout, records_offset, &counts[..patterns])?;

        // Publish the new dimensions only once the last lane has passed validation.
        self.version = version;
        self.instrument_count = instrument_count;
        self.channel_count = addressable;
        self.wire_channels = channels;
        self.bpm = bpm;
        self.swing = swing;
        self.ticks = x[b::OFF_TICKS_PER_ROW];
        self.seed = u32_at(x, b::OFF_SEED);
        self.patterns = patterns;
        self.order_len = orders;
        Ok(())
    }

    fn decode_inserts(&mut self, x: &[u8], channels: usize, version: u16) -> Result<(), i32> {
        let mut offset = b::CHANNEL_PARAMS_OFFSET + channels * b::CHANNEL_RECORD_SIZE;
        for chain in &mut self.inserts[..channels] {
            for slot in chain {
                let kind = u32_at(x, offset);
                slot.kind = kind;
                if kind != Insert::EMPTY_KIND
                    && c::insert_type_since(kind).is_none_or(|v| v > version)
                {
                    return Err(err::BAD_ENUM);
                }
                for i in 0..15 {
                    let bits = u32_at(x, offset + 4 + i * 4);
                    if let Some(spec) = insert_spec(kind, i) {
                        let v = f32::from_bits(bits);
                        if !v.is_finite() {
                            return Err(err::NON_FINITE_PARAM);
                        }
                        if matches!(spec.curve, c::Curve::Enum | c::Curve::Toggle) {
                            if v < spec.min || v > spec.max || v.fract() != 0. {
                                return Err(err::BAD_ENUM);
                            }
                        } else if v < spec.min || v > spec.max {
                            return Err(err::LIMIT_EXCEEDED);
                        }
                        slot.p[i] = v;
                    } else if bits != 0 {
                        return Err(err::BAD_HEADER);
                    }
                }
                offset += b::INSERT_RECORD_SIZE;
            }
        }
        Ok(())
    }

    fn decode_chords(&mut self, x: &[u8], offset: usize) -> Result<(), i32> {
        for (i, chord) in self.chords.iter_mut().enumerate() {
            let r = &x[offset + i * b::SONG_CHORD_RECORD_SIZE
                ..offset + (i + 1) * b::SONG_CHORD_RECORD_SIZE];
            let n = r[0] as usize;
            if n > 6 || r[7] != 0 || r[1 + n..7].iter().any(|&v| v != 0) {
                return Err(err::BAD_HEADER);
            }
            chord.count = n as u8;
            for j in 0..n {
                let v = r[1 + j] as i8;
                if !(-24..=48).contains(&v) || (j > 0 && v <= chord.intervals[j - 1]) {
                    return Err(err::BAD_HEADER);
                }
                chord.intervals[j] = v;
            }
        }
        Ok(())
    }

    fn decode_tempo(x: &[u8]) -> Result<(f32, f32), i32> {
        let bpm = f32_at(x, b::OFF_BPM);
        let swing = f32_at(x, b::OFF_SWING);
        if !bpm.is_finite() || !swing.is_finite() {
            return Err(err::NON_FINITE_PARAM);
        }
        if !(40. ..=240.).contains(&bpm) || !(0. ..=c::MAX_SWING).contains(&swing) {
            return Err(err::LIMIT_EXCEEDED);
        }
        Ok((bpm, swing))
    }

    fn decode_mixer(&mut self, x: &[u8], layout: &Layout) -> Result<(), i32> {
        let Layout {
            version,
            channels,
            instrument_count,
            ..
        } = *layout;
        params(
            x,
            b::GLOBAL_PARAMS_OFFSET,
            &mut self.global,
            c::global::SPECS,
            version,
        )?;
        if version >= b::VARIABLE_CHANNELS_SINCE
            && self.global[c::global::DUCK_SOURCE] != 64.
            && self.global[c::global::DUCK_SOURCE] >= channels as f32
        {
            return Err(err::BAD_ENUM);
        }
        for ch in channels..c::CHANNELS {
            self.channels[ch].fill(0.);
            for s in c::channel::SPECS {
                self.channels[ch][s.index] = s.default;
            }
        }
        for ch in 0..channels {
            params(
                x,
                b::CHANNEL_PARAMS_OFFSET + ch * b::CHANNEL_RECORD_SIZE,
                &mut self.channels[ch],
                c::channel::SPECS,
                version,
            )?;
            if self.channels[ch][c::channel::DEFAULT_INSTRUMENT] > instrument_count as f32 {
                return Err(err::BAD_ENUM);
            }
        }
        Ok(())
    }

    fn decode_instruments(&mut self, x: &[u8], layout: &Layout) -> Result<(), i32> {
        let Layout {
            version,
            instruments_offset,
            instrument_count,
            ..
        } = *layout;
        // Absent records stay unreachable: all selectors and triggers use M,
        // and every newly reachable record is fully decoded before bank swap.
        for i in 0..instrument_count {
            let offset = instruments_offset + i * b::INSTRUMENT_RECORD_SIZE;
            let kind = u32_at(x, offset);
            if kind == c::inst_membrane::TYPE_ID && version < 10 {
                return Err(err::BAD_ENUM);
            }
            let specs = if kind == Instrument::EMPTY_KIND {
                &[][..]
            } else {
                c::instrument_specs(kind).ok_or(err::BAD_ENUM)?
            };
            self.instruments[i].kind = kind;
            params(x, offset + 4, &mut self.instruments[i].p, specs, version)?;
            if version < c::blob::SLICE_LOOPS_SINCE
                && kind == c::inst_sampler::TYPE_ID
                && self.instruments[i].p[c::inst_sampler::SLICES] > 0.
                && self.instruments[i].p[c::inst_sampler::LOOP] != 0.
            {
                return Err(err::BAD_SAMPLE);
            }
        }
        Ok(())
    }

    /// The rows of each pattern, and where each order entry starts. An order entry with a bad
    /// pattern counts as a whole pattern here: decode_orders refuses it later, as it always has.
    fn decode_lengths(&mut self, x: &[u8], layout: &Layout) -> Result<(), i32> {
        self.pattern_rows.fill(c::ROWS as u8);
        if layout.version >= b::PATTERN_LENGTHS_SINCE {
            let table = x
                .get(layout.lengths_offset..layout.cells_offset)
                .ok_or(err::BAD_LENGTH)?;
            let (lengths, padding) = table.split_at(layout.patterns);
            if padding.iter().any(|&v| v != 0) {
                return Err(err::BAD_HEADER);
            }
            for (rows, &v) in self.pattern_rows.iter_mut().zip(lengths) {
                if !(b::PATTERN_LENGTH_MIN..=c::ROWS).contains(&(v as usize)) || v % 2 != 0 {
                    return Err(err::LIMIT_EXCEEDED);
                }
                *rows = v;
            }
        }
        let mut start = 0;
        for i in 0..layout.orders {
            self.starts[i] = start;
            let pattern = u16_at(x, layout.orders_offset + i * 2) as usize;
            start += self
                .pattern_rows
                .get(pattern)
                .map_or(c::ROWS as u32, |&v| v as u32);
        }
        Ok(())
    }

    fn decode_orders(&mut self, x: &[u8], layout: &Layout) -> Result<(), i32> {
        let Layout {
            orders,
            patterns,
            orders_offset,
            lengths_offset,
            ..
        } = *layout;
        for i in 0..orders {
            let p = u16_at(x, orders_offset + i * 2);
            if p as usize >= patterns {
                return Err(err::BAD_ORDER_REF);
            }
            self.orders[i] = p;
        }
        if x[orders_offset + orders * 2..lengths_offset]
            .iter()
            .any(|&v| v != 0)
        {
            return Err(err::BAD_HEADER);
        }
        Ok(())
    }

    fn decode_cells(&mut self, x: &[u8], layout: &Layout) -> Result<(), i32> {
        let Layout {
            version,
            instrument_count,
            cells_offset,
            lanes_offset,
            channels,
            ..
        } = *layout;
        // Reuse only bytes validated under this exact version and instrument bound.
        // A failed partial pass invalidates the bank cache before any writes.
        // No hash or revision stands in for comparing all twelve cell bytes.
        let cached = if self.validated_cell_version == version
            && self.validated_cell_instruments == instrument_count
        {
            self.validated_cells
        } else {
            0
        };
        self.validated_cells = 0;
        let wire = x[cells_offset..lanes_offset].as_chunks::<12>().0;
        let same = |a: &[u8; 12], b: &[u8; 12]| {
            u64::from_le_bytes(a[..8].try_into().unwrap())
                == u64::from_le_bytes(b[..8].try_into().unwrap())
                && u32::from_le_bytes(a[8..].try_into().unwrap())
                    == u32::from_le_bytes(b[8..].try_into().unwrap())
        };
        for (index, (row, dest)) in wire
            .chunks_exact(channels)
            .zip(self.cells[..wire.len()].chunks_exact_mut(channels))
            .enumerate()
        {
            if (index + 1) * channels <= cached
                && row.iter().zip(dest.iter()).all(|(a, b)| same(a, &b.0))
            {
                continue;
            }
            // Alternating rows are common with swung/microtimed starts. Both
            // candidates are already validated within this invocation.
            let repeated = [1, 2].into_iter().any(|distance| {
                index.checked_sub(distance).is_some_and(|previous| {
                    row.iter()
                        .zip(&wire[previous * channels..(previous + 1) * channels])
                        .all(|(a, b)| same(a, b))
                })
            });
            if repeated {
                for (a, cell) in row.iter().zip(dest) {
                    cell.0 = *a;
                }
                continue;
            }
            for (a, cell) in row.iter().zip(dest) {
                if (a[0] > 127 && a[0] != 254)
                    || a[1] as usize > instrument_count
                    || (a[2] > 64 && a[2] != 255)
                    || (a[7] & 2 == 0
                        && (a[3] & 15) != 0
                        && c::CHORDS
                            .get((a[3] & 15) as usize - 1)
                            .is_none_or(|chord| chord.since > version))
                    || (a[4] > 100 && a[4] != 255)
                    || (a[5] != 0 && (a[5] >> 4 == 0 || a[5] & 15 == 0 || a[5] >> 4 > a[5] & 15))
                    || (a[6] as i8) < -48
                    || (a[6] as i8) > 48
                    || a[7] & !(if version >= 17 { 3 } else { 1 }) != 0
                    || !COMMAND_VALID[a[8] as usize]
                    || !COMMAND_VALID[a[10] as usize]
                {
                    return Err(err::BAD_CELL);
                }
                cell.0 = *a;
            }
        }
        self.validated_cell_version = version;
        self.validated_cell_instruments = instrument_count;
        self.validated_cells = wire.len();
        Ok(())
    }

    fn decode_pattern_lanes(
        &mut self,
        x: &[u8],
        layout: &Layout,
        records_offset: usize,
        counts: &[usize],
    ) -> Result<(), i32> {
        let Layout {
            version,
            channels,
            patterns,
            ..
        } = *layout;
        // Overwritten records need no preliminary clear. Still clear every
        // absent pattern/slot so successful bank reuse has identical contents.
        self.lanes[patterns..].fill([Lane::default(); c::MAX_AUTOMATION_LANES]);
        for (pattern, &count) in counts.iter().enumerate() {
            self.lanes[pattern][count..].fill(Lane::default());
        }
        if version >= 2 {
            let mut offset = records_offset;
            for (pattern, &count) in counts.iter().enumerate() {
                let mut targets = [0u64; TARGET_KEYS / 64];
                for lane in 0..count {
                    let target = u16_at(x, offset + b::LANE_TARGET);
                    let interp = x[offset + b::LANE_INTERP];
                    if x[offset + b::LANE_RESERVED] != 0 {
                        return Err(err::BAD_LANE);
                    }
                    if target == b::LANE_UNUSED {
                        if version >= 13 {
                            return Err(err::BAD_LANE);
                        }
                        if interp != b::INTERP_STEP {
                            return Err(err::BAD_LANE);
                        }
                    } else {
                        if !target_valid(target, version, channels) {
                            return Err(err::BAD_LANE);
                        }
                        let spec = self.resolve_param(target).ok_or(err::BAD_LANE)?;
                        if spec.since > version
                            || spec.automation == c::Automation::None
                            || interp > b::INTERP_LINEAR
                            || (interp == b::INTERP_LINEAR
                                && spec.automation != c::Automation::Linear)
                            || {
                                let key = target_key(target).unwrap();
                                targets[key / 64] & (1 << (key % 64)) != 0
                            }
                        {
                            return Err(err::BAD_LANE);
                        }
                    }
                    if target != b::LANE_UNUSED {
                        let key = target_key(target).unwrap();
                        targets[key / 64] |= 1 << (key % 64);
                    }
                    let data = &x[offset + b::LANE_POINTS..offset + b::LANE_RECORD_SIZE];
                    let record = &mut self.lanes[pattern][lane];
                    record.target = target;
                    record.interp = interp;
                    for (row, bytes) in data.as_chunks::<2>().0.iter().enumerate() {
                        let point = u16::from_le_bytes([bytes[0], bytes[1]]);
                        if target == b::LANE_UNUSED && point != b::POINT_EMPTY {
                            return Err(err::BAD_LANE);
                        }
                        record.points[row] = point;
                    }
                    migrate_points(target, version, channels, record.points.iter_mut())?;
                    offset += b::LANE_RECORD_SIZE;
                }
            }
        }
        Ok(())
    }

    fn decode_song_lanes(
        &mut self,
        x: &[u8],
        mut cursor: usize,
        layout: &Layout,
    ) -> Result<(), i32> {
        let Layout {
            orders,
            version,
            addressable: channels,
            orders_offset,
            ..
        } = *layout;
        fn take<'a>(x: &'a [u8], cursor: &mut usize, size: usize) -> Result<&'a [u8], i32> {
            let end = cursor.checked_add(size).ok_or(err::BAD_LENGTH)?;
            let record = x.get(*cursor..end).ok_or(err::BAD_LENGTH)?;
            *cursor = end;
            Ok(record)
        }
        let suffix = take(x, &mut cursor, b::SONG_LANES_SUFFIX_SIZE)?;
        let count = u16_at(suffix, b::SONG_LANES_COUNT) as usize;
        let limit = if version < 13 {
            c::LEGACY_MAX_SONG_LANES
        } else {
            c::MAX_SONG_LANES
        };
        if count > limit || u16_at(suffix, b::SONG_LANES_RESERVED) != 0 {
            return Err(err::BAD_LANE);
        }
        let mut used = 0usize;
        for i in 0..count {
            let header = take(x, &mut cursor, b::SONG_LANE_HEADER_SIZE)?;
            let target = u16_at(header, b::SONG_LANE_TARGET);
            let interp = header[b::SONG_LANE_INTERP];
            let count = u16_at(header, b::SONG_LANE_POINT_COUNT) as usize;
            let spec = self.resolve_param(target).ok_or(err::BAD_LANE)?;
            if !target_valid(target, version, channels)
                || spec.since > version
                || count > c::MAX_SONG_LANE_POINTS
                || header[b::SONG_LANE_RESERVED] != 0
                || u16_at(header, b::SONG_LANE_RESERVED2) != 0
                || spec.automation == c::Automation::None
                || interp > b::INTERP_LINEAR
                || (interp == b::INTERP_LINEAR && spec.automation != c::Automation::Linear)
                || self.song_lanes[..i].iter().any(|l| l.target == target)
            {
                return Err(err::BAD_LANE);
            }
            let end = used.checked_add(count).ok_or(err::BAD_LANE)?;
            if end > c::MAX_SONG_LANE_POINTS_TOTAL {
                return Err(err::BAD_LANE);
            }
            let mut previous = None;
            // Validate each complete point before reporting a truncated later
            // point, preserving the decoder's historical error precedence.
            let available = count.min((x.len() - cursor) / b::SONG_LANE_POINT_SIZE);
            let data = take(x, &mut cursor, available * b::SONG_LANE_POINT_SIZE)?;
            for (point, dest) in data
                .as_chunks::<4>()
                .0
                .iter()
                .zip(&mut self.song_points[used..end])
            {
                let position = u16_at(point, b::SONG_POINT_POSITION);
                let value = u16_at(point, b::SONG_POINT_VALUE);
                if position as usize >= orders * c::ROWS
                    || previous.is_some_and(|p| position <= p)
                    || value == b::POINT_EMPTY
                {
                    return Err(err::BAD_LANE);
                }
                *dest = SongPoint { position, value };
                previous = Some(position);
            }
            migrate_points(
                target,
                version,
                channels,
                self.song_points[used..used + available]
                    .iter_mut()
                    .map(|p| &mut p.value),
            )?;
            if available != count {
                return Err(err::BAD_LENGTH);
            }
            // From here on a position counts played rows. A point on a row that is never played goes.
            let mut kept = used;
            for i in used..end {
                let SongPoint { position, value } = self.song_points[i];
                let (order, row) = (position as usize / c::ROWS, position as usize % c::ROWS);
                let pattern = u16_at(x, orders_offset + order * 2) as usize;
                if row
                    < self
                        .pattern_rows
                        .get(pattern)
                        .map_or(c::ROWS, |&v| v as usize)
                {
                    let position = (self.starts[order] as usize + row) as u16;
                    self.song_points[kept] = SongPoint { position, value };
                    kept += 1;
                }
            }
            let (count, end) = (kept - used, kept);
            self.song_lanes[i] = SongLane {
                target,
                interp,
                count,
                offset: used,
            };
            used = end;
        }
        if cursor != x.len() {
            return Err(err::BAD_LENGTH);
        }
        Ok(())
    }
}
