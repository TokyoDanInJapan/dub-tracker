mod common;
mod m14_common;
use common::Blob;
use dubtracker_engine::{contract as c, song::Song};
use m14_common::{encode, neutral};
fn targets() -> Vec<u16> {
    (0..768)
        .filter(|id| {
            dubtracker_engine::song::lane_spec(*id)
                .is_some_and(|s| s.since <= 13 && s.automation == c::Automation::Linear)
        })
        .collect()
}
fn full(patterns: usize, songs: usize, points: usize) -> Blob {
    let t = targets();
    let ps = (0..patterns)
        .map(|_| {
            (0..64)
                .map(|i| (t[64 + i], 1, vec![(0, 12345), (63, 54321)]))
                .collect()
        })
        .collect::<Vec<_>>();
    let ss = (0..songs)
        .map(|i| {
            (
                t[i],
                1,
                (0..points)
                    .map(|j| ((j * 8192 / points) as u16, 12345))
                    .collect(),
            )
        })
        .collect::<Vec<_>>();
    encode(Blob::v8(patterns, &[0; 128]), &ps, &ss)
}
#[test]
fn sparse_layout_limits_and_bank_reuse() {
    let b = full(64, 64, 512);
    assert_eq!(b.bytes.len(), 1465540);
    assert_eq!(c::UPLOAD_CAPACITY, 4194304);
    let mut e = b.engine();
    assert_eq!(e.songs[e.active].song_points.len(), 32768);
    assert_eq!(e.songs[e.active].song_points(63).len(), 512);
    for (patterns, songs, points) in [(1, 0, 0), (3, 64, 0), (1, 8, 4096)] {
        let b = full(patterns, songs, points);
        assert_eq!(b.load(&mut e, 1, 1), 0);
    }
    let t = targets();
    let base = Blob::v8(1, &[0; 128]);
    let points = (0..4096).map(|i| ((i * 2) as u16, 0)).collect::<Vec<_>>();
    let mut ss = (0..8)
        .map(|i| (t[i], 1, points.clone()))
        .collect::<Vec<_>>();
    ss.push((t[8], 1, vec![(0, 0)]));
    let bad = encode(base, &[vec![]], &ss);
    assert_eq!(bad.load(&mut e, 0, 2), c::err::BAD_LANE);
    assert_eq!(e.songs[e.active].song_points(7).len(), 4096);
    let bad = full(1, 1, 4097);
    assert_eq!(bad.load(&mut e, 0, 2), c::err::BAD_LANE);
    let tiny = encode(Blob::v8(1, &[0]), &[vec![]], &[]);
    assert_eq!(tiny.load(&mut e, 1, 3), 0);
    assert!(e.songs[e.active]
        .song_lanes
        .iter()
        .all(|l| l.target == 65535));
    assert!(e.songs[e.active]
        .lanes
        .iter()
        .flatten()
        .all(|l| l.target == 65535));
    let legacy = Blob::maximum_v8();
    assert_eq!(legacy.load(&mut e, 1, 4), 0);
}
#[test]
fn malformed_count_tables_records_and_suffixes() {
    let b = full(3, 1, 2);
    let table = b.cells + 3 * 64 * 16 * 12;
    let records = table + 8;
    let cases = [
        (table, 65u16),
        (table + 6, 1),
        (records, 65535),
        (
            records + 132,
            u16::from_le_bytes(b.bytes[records..records + 2].try_into().unwrap()),
        ),
    ];
    for (o, value) in cases {
        let mut bad = Blob {
            bytes: b.bytes.clone(),
            cells: b.cells,
            patterns: b.patterns,
        };
        bad.u16(o, value);
        assert!(Song::default().decode(&bad.bytes).is_err(), "offset {o}");
    }
    for cut in [table - 1, table + 5, records + 131, b.bytes.len() - 1] {
        let mut bad = b.bytes[..cut].to_vec();
        bad[8..12].copy_from_slice(&(cut as u32).to_le_bytes());
        assert!(Song::default().decode(&bad).is_err());
    }
    let t = targets();
    let bad = encode(Blob::v8(1, &[0]), &[vec![(t[0], 1, vec![]); 65]], &[]);
    assert_eq!(Song::default().decode(&bad.bytes), Err(c::err::BAD_LANE));
    for (target, interp) in [(280, 1), (267, 1), (65534, 0)] {
        let bad = encode(Blob::v8(1, &[0]), &[vec![(target, interp, vec![])]], &[]);
        assert_eq!(Song::default().decode(&bad.bytes), Err(c::err::BAD_LANE));
    }
    let mut old = Blob::v8(1, &[0]);
    let ps = vec![];
    let ss = (0..9).map(|i| (t[i], 1, vec![])).collect::<Vec<_>>();
    let suffix = encode(Blob::v8(1, &[0]), &[ps], &ss);
    let at = suffix.cells + 64 * 16 * 12 + 4;
    old.bytes.truncate(old.lane_offset(1, 0));
    old.bytes.extend_from_slice(&suffix.bytes[at..]);
    old.u16(4, 12);
    old.u32(8, old.bytes.len() as u32);
    assert_eq!(Song::default().decode(&old.bytes), Err(c::err::BAD_LANE));
}
#[test]
fn old_reserved_width_and_knock_bytes_are_ignored() {
    for version in 1..=12 {
        let path = if version == 12 {
            "tests/fixtures/m14/v12-kick-tail.dubt".into()
        } else {
            format!("tests/fixtures/m13/v{version}.dubt")
        };
        let original = std::fs::read(path).unwrap();
        let mut reference = Song::default();
        reference.decode(&original).unwrap();
        for junk in [f32::NAN, f32::INFINITY, -9999., 0.7] {
            let mut b = original.clone();
            for ch in 0..b[12] as usize {
                for id in 22..=24 {
                    let o = 320 + ch * 128 + id * 4;
                    b[o..o + 4].copy_from_slice(&junk.to_le_bytes());
                }
            }
            let inst = if b[12] == 8 { 1344 } else { 2368 };
            for i in 0..16 {
                let o = inst + i * 256;
                if b[o] == 1 {
                    for id in 18..=20 {
                        b[o + 4 + id * 4..o + 8 + id * 4].copy_from_slice(&junk.to_le_bytes());
                    }
                }
            }
            let mut s = Song::default();
            s.decode(&b).unwrap();
            assert_eq!(
                s.global[c::global::NOTE_CHASE],
                reference.global[c::global::NOTE_CHASE]
            );
            for ch in s.channels {
                assert_eq!(&ch[22..25], &[0., 1000., 12.]);
            }
            for inst in s.instruments {
                if inst.kind == 1 {
                    assert_eq!(&inst.p[18..21], &[0., 1000., 0.015]);
                }
            }
        }
    }
    let mut old = Blob::v8(1, &[0]);
    old.u16(4, 12);
    let mut b = neutral(&old);
    for (o, junk) in [
        (320 + 22 * 4, f32::NAN),
        (320 + 23 * 4, 0.),
        (2368 + 4 + 18 * 4, 2.),
    ] {
        let save = b.bytes[o..o + 4].to_vec();
        b.f32(o, junk);
        assert!(Song::default().decode(&b.bytes).is_err());
        b.bytes[o..o + 4].copy_from_slice(&save);
    }
}
#[test]
fn lanes_63_127_live_precedence_commands_and_chase() {
    let ts = targets();
    let song_target = 258;
    let pattern_target = 290;
    let others = ts
        .into_iter()
        .filter(|&t| t != song_target && t != pattern_target)
        .collect::<Vec<_>>();
    let mut ps = (0..63)
        .map(|i| (others[63 + i], 1, vec![(0, 1000), (63, 50000)]))
        .collect::<Vec<_>>();
    ps.push((pattern_target, 1, vec![(0, 50000), (63, 1000)]));
    let mut ss = (0..63)
        .map(|i| (others[i], 1, vec![(0, 1000), (127, 50000)]))
        .collect::<Vec<_>>();
    ss.push((song_target, 1, vec![(0, 1000), (127, 50000)]));
    let b = encode(Blob::v8(2, &[0, 1]), &[ps.clone(), ps], &ss);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(128);
    assert!(e.params.channel[0][2].seq.is_finite());
    assert!(e.params.channel[1][2].seq.is_finite());
    for id in [song_target, pattern_target] {
        e.set_live(id as u32, 1234.);
        e.process(1);
        assert_eq!(e.params.channel[(id as usize - 256) / 32][2].target, 1234.);
        e.set_live(id as u32, f32::NAN);
        e.process(1);
        assert_ne!(e.params.channel[(id as usize - 256) / 32][2].target, 1234.);
    }
    e.params.command(1, b'C', 10);
    e.process(128);
    let command = e.params.channel[1][2].seq;
    e.process(128);
    assert_eq!(e.params.channel[1][2].seq, command);
    e.play_chased(1, 63, 1);
    while e.status[88] == 1 {
        e.process(128);
    }
    assert!(e.params.channel[0][2].seq.is_finite());
    assert!(e.params.channel[1][2].seq.is_finite());
}
fn dry(knock: f32, width: f32) -> Blob {
    let mut b = Blob::v8(1, &[0]);
    b.u16(4, 12);
    b.u32(28, 1);
    for (id, v) in [
        (0, 1.),
        (c::global::MASTER_DRIVE, 0.),
        (c::global::OUTPUT_TRIM, 1.),
        (16, 0.),
        (8, 0.),
        (13, 0.),
        (46, 0.),
        (49, 0.),
        (54, 0.),
    ] {
        b.global(id, v);
    }
    for (id, v) in [
        (0, 1.),
        (1, 0.),
        (2, 18000.),
        (3, 0.),
        (4, 0.),
        (5, 0.),
        (6, 0.),
        (10, 0.),
        (13, 0.),
        (17, 0.),
        (19, 0.),
    ] {
        b.channel(0, id, v);
    }
    let mut b = neutral(&b);
    b.channel(0, 22, width);
    b.inst_param(1, 18, knock);
    b
}
fn band(x: &[f32], low: usize, high: usize) -> f64 {
    (low..=high)
        .filter(|hz| hz % 20 == 0)
        .map(|hz| {
            let (mut re, mut im) = (0., 0.);
            for (i, &x) in x.iter().enumerate() {
                let a = std::f64::consts::TAU * hz as f64 * i as f64 / 48000.;
                re += x as f64 * a.cos();
                im -= x as f64 * a.sin();
            }
            re * re + im * im
        })
        .sum()
}
#[test]
fn knock_default_kick_spectral_acceptance() {
    let mut bands = Vec::new();
    for knock in [0., 0.305] {
        let b = dry(knock, 0.);
        let mut e = b.engine();
        e.preview_on(0, 36, 1, 0, 64);
        let mut pcm = Vec::new();
        while pcm.len() < 2400 {
            let n = (2400 - pcm.len()).min(128);
            e.process(n);
            pcm.extend_from_slice(&e.out_l[..n]);
        }
        bands.push([band(&pcm, 600, 1500), band(&pcm, 90, 150)]);
    }
    let lift = 10. * (bands[1][0] / bands[0][0]).log10();
    let bass = 10. * (bands[1][1] / bands[0][1]).log10();
    println!("knock 0.305: treble {lift:.6} dB, absolute bass {bass:.6} dB");
    assert!((lift - 8.).abs() <= 0.2);
    assert!(bass.abs() < 0.1);
}
#[test]
fn settled_width_and_knock_zero_after_enabled_history_are_bit_exact() {
    let b = dry(0.305, 2.);
    let mut a = b.engine();
    let mut reference = dry(0., 0.).engine();
    for e in [&mut a, &mut reference] {
        e.preview_on(0, 36, 1, 0, 64);
        common::advance(e, 4000);
    }
    let off = dry(0., 0.);
    assert_eq!(off.load(&mut a, 0, 2), 0);
    assert_eq!(off.load(&mut reference, 0, 2), 0);
    common::advance(&mut a, 30000);
    common::advance(&mut reference, 30000);
    for e in [&mut a, &mut reference] {
        e.preview_on(0, 48, 1, 0, 64);
    }
    for _ in 0..64 {
        a.process(128);
        reference.process(128);
        assert_eq!(a.out_l.map(f32::to_bits), reference.out_l.map(f32::to_bits));
        assert_eq!(a.out_r.map(f32::to_bits), reference.out_r.map(f32::to_bits));
    }
}
