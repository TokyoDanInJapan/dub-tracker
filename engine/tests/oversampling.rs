mod common;
use common::*;
use dubtracker_engine::{contract as c, engine::Engine};

fn legacy(version: u16) -> Blob {
    let mut b = if version == 1 { dense() } else { dense_lanes() };
    if version >= 3 {
        enable_mix(&mut b);
    }
    if version >= 4 {
        b.u16(4, 4);
        for (id, value) in [(41, 2.), (42, 0.6), (43, 5.), (44, 0.4), (45, 0.35)] {
            b.global(id, value);
        }
    }
    if version == 5 {
        b.u16(4, 5);
        b.global(49, 1.);
        b.global(50, -24.);
        b.global(51, 4.);
    }
    b.global(20, 0.7);
    for ch in 0..8 {
        b.channel(ch, 13, 0.1 + ch as f32 * 0.12);
    }
    b
}
fn reference(b: &Blob, sr: f32) -> u64 {
    let mut e = Engine::new(sr);
    assert_eq!(b.load(&mut e, 1, 1), 0);
    e.play(0, 0);
    let mut hash = 0xcbf29ce484222325u64;
    for block in 0..600 {
        if block % 37 == 0 {
            e.set_live(1, (block / 37 % 8) as f32);
        }
        if block % 53 == 0 {
            e.set_live(21, (block / 53 % 2) as f32);
        }
        e.process(128);
        for i in 0..128 {
            for x in [e.out_l[i], e.out_r[i]] {
                for byte in x.to_le_bytes() {
                    hash = (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3);
                }
            }
        }
    }
    hash
}
#[test]
fn frozen_pre_slice7_references() {
    // Captured BEFORE production changes, 15 November 2026, x86_64 Linux.
    // 76,800 stereo f32 frames, FNV-1a, active channel/master drive, v5 glue.
    let expected = [
        [
            0x9eb8128dd5247f53u64,
            0xce94bf5287dc6533,
            0xf3ab29982771dbf3,
            0x903f1fa1e93c1ed0,
        ],
        [
            0x8ca80b61fa8c490d,
            0xc5e1f0ede43d76aa,
            0x4c70c023172c7159,
            0xb4979438f26f4b32,
        ],
        [
            0x667be4753c59d40c,
            0x09054e918b805c27,
            0x4910ab93dd4a8ea9,
            0x1ad1a4d83b7334e7,
        ],
        [
            0xa90c933c0d70a999,
            0xc896b1f0a58a5c95,
            0x8f0740908c7907f9,
            0x5c9407e743b54866,
        ],
        [
            0x8e2e768304726191,
            0x6d3606fc11e23086,
            0x3160b48e8a14d796,
            0xcf7d7f400fd348b3,
        ],
    ];
    for version in 1..=5 {
        for (i, sr) in [22050., 44100., 48000., 192000.].into_iter().enumerate() {
            let hash = reference(&legacy(version), sr);
            if cfg!(all(target_arch = "x86_64", target_os = "linux")) {
                assert_eq!(hash, expected[version as usize - 1][i], "v{version} {sr}");
            }
        }
    }
}

fn promote(b: &Blob) -> Blob {
    let e = b.engine();
    let mut new = Blob::v6(b.patterns, &[0, 1, 2][..b.patterns]);
    new.bytes[12..b.bytes.len()].copy_from_slice(&b.bytes[12..]);
    for s in c::global::SPECS {
        new.global(s.index, e.songs[e.active].global[s.index]);
    }
    for ch in 0..8 {
        for s in c::channel::SPECS {
            new.channel(ch, s.index, e.songs[e.active].channels[ch][s.index]);
        }
    }
    for slot in 1..=6 {
        for id in 0..63 {
            new.inst_param(slot, id, e.songs[e.active].instruments[slot - 1].p[id]);
        }
    }
    new
}
#[test]
fn v6_off_matches_frozen_legacy_renders() {
    for version in 1..=5 {
        let old = legacy(version);
        let new = promote(&old);
        for sr in [22050., 44100., 48000., 192000.] {
            assert_eq!(reference(&old, sr), reference(&new, sr), "v{version} {sr}");
        }
    }
}
#[test]
fn v6_roundtrip_legacy_migration_validation_and_no_lanes() {
    let mut e = Engine::new(48000.);
    for version in 1..=6 {
        let mut b = if version == 1 {
            Blob::new(1, &[0])
        } else {
            Blob::v6(1, &[0])
        };
        b.u16(4, version);
        for value in [0., 1., f32::NAN, f32::INFINITY, -1., 0.5, 2.] {
            b.global(54, value);
            for mode in [1, 0, 1, 0] {
                let before = e.status[c::status::OUTPUT_LATENCY_FRAMES];
                let revision = e.status[c::status::APPLIED_REVISION];
                let code = b.load(&mut e, mode, 17);
                if version < 6 || value == 0. || value == 1. {
                    assert_eq!(code, 0);
                    assert_eq!(
                        e.songs[e.active].global[54],
                        if version < 6 { 0. } else { value }
                    );
                    if version == 6 {
                        let mut roundtrip = Blob::v6(1, &[0]);
                        for i in 0..64 {
                            roundtrip.global(i, e.songs[e.active].global[i]);
                        }
                        assert_eq!(&roundtrip.bytes[64..320], &b.bytes[64..320]);
                        assert_eq!(roundtrip.load(&mut e, mode, 17), 0);
                    }
                } else {
                    assert_eq!(
                        code,
                        if value.is_finite() {
                            c::err::BAD_ENUM
                        } else {
                            c::err::NON_FINITE_PARAM
                        }
                    );
                    assert_eq!(e.status[c::status::OUTPUT_LATENCY_FRAMES], before);
                    assert_eq!(e.status[c::status::APPLIED_REVISION], revision);
                }
            }
        }
        if version >= 2 {
            b.global(54, 0.);
            for interp in [0, 1] {
                b.lane(0, 0, 54, interp, &[(0, 0), (1, 65534)]);
                for mode in [0, 1] {
                    assert_eq!(b.load(&mut e, mode, 99), c::err::BAD_LANE);
                }
            }
        }
    }
}
fn impulse(sr: f32, os: bool, limiter: bool, edit: bool) -> (Vec<f64>, u32) {
    let mut b = Blob::v6(1, &[0]);
    for (id, value) in [
        (0, 1.),
        (8, 0.),
        (13, 0.),
        (20, 0.),
        (22, 1.),
        (46, f32::from(limiter)),
        (54, f32::from(os)),
    ] {
        b.global(id, value);
    }
    b.channel(0, 0, 1.);
    b.channel(0, 13, 0.);
    b.instrument(1, 7);
    let mut e = Engine::try_new(sr, 4096).unwrap();
    assert_eq!(b.load(&mut e, 1, 1), 0);
    assert_eq!(e.sample_alloc(0, 4096, 1, sr), 0);
    e.upload[..16384].fill(0);
    e.upload[512..516].copy_from_slice(&0.1f32.to_le_bytes());
    assert_eq!(e.sample_write(0, 0, 4096), 0);
    assert_eq!(e.sample_commit(0), 0);
    e.preview_on(0, 60, 1, 0, 64);
    let latency = if limiter {
        (f64::from(sr) * 0.005).ceil() as u32
    } else {
        0
    } + if os { 46 } else { 0 };
    assert_eq!(e.status[c::status::OUTPUT_LATENCY_FRAMES], latency);
    let mut out = Vec::new();
    for i in 0..4096 {
        if edit && i == 140 {
            b.global(54, f32::from(!os));
            b.global(46, f32::from(!limiter));
            assert_eq!(b.load(&mut e, 0, 2), 0);
            e.set_live(54, f32::from(!os));
            e.set_live(46, f32::from(!limiter));
            b.global(54, 0.5);
            assert_eq!(b.load(&mut e, 1, 99), c::err::BAD_ENUM);
        }
        assert_eq!(e.process(1), 0);
        out.push(f64::from(e.out_l[0]));
        e.ack();
        assert_eq!(e.status[c::status::OUTPUT_LATENCY_FRAMES], latency);
    }
    e.panic();
    assert_eq!(e.status[c::status::OUTPUT_LATENCY_FRAMES], latency);
    advance(&mut e, 2048);
    assert!(e.out_l.iter().chain(&e.out_r).all(|x| *x == 0.));
    b.global(54, f32::from(!os));
    b.global(46, f32::from(!limiter));
    assert_eq!(b.load(&mut e, 1, 3), 0);
    assert_eq!(
        e.status[c::status::OUTPUT_LATENCY_FRAMES],
        if !limiter {
            (f64::from(sr) * 0.005).ceil() as u32
        } else {
            0
        } + if !os { 46 } else { 0 }
    );
    (out, latency)
}
#[test]
fn whole_engine_impulse_centre_all_four_latency_states_and_edit_latch() {
    for sr in [22050., 44100., 48000., 192000.] {
        let mut baseline = None;
        for os in [false, true] {
            for limiter in [false, true] {
                let (out, latency) = impulse(sr, os, limiter, false);
                assert_eq!(
                    out,
                    impulse(sr, os, limiter, true).0,
                    "edit must preserve histories"
                );
                let centre = out
                    .iter()
                    .enumerate()
                    .map(|(i, x)| i as f64 * x)
                    .sum::<f64>()
                    / out.iter().sum::<f64>();
                assert!(out.iter().any(|x| x.abs() > 1e-4));
                let zero = *baseline.get_or_insert(centre);
                assert!(
                    (centre - zero - f64::from(latency)).abs() < 0.001,
                    "sr={sr}, os={os}, limiter={limiter}: centre={centre} baseline={zero}"
                );
            }
        }
    }
}
fn partition(sr: f32, blocks: &[usize]) -> Vec<u32> {
    let mut b = promote(&legacy(5));
    b.global(54, 1.);
    b.global(46, 1.);
    for ch in 0..8 {
        b.lane(
            0,
            ch,
            (269 + ch * 32) as u16,
            1,
            &[(0, 0), (1, 65534), (2, 0), (3, 65534)],
        );
    }
    let mut e = Engine::new(sr);
    assert_eq!(b.load(&mut e, 1, 1), 0);
    e.play(0, 0);
    let mut out = Vec::new();
    let mut index = 0;
    for (event, end) in [97, 101, 997, 1703, 3001, 7019, 12000, 23003, 48000]
        .into_iter()
        .enumerate()
    {
        while e.frame < end {
            let n = blocks[index % blocks.len()].min((end - e.frame) as usize);
            index += 1;
            assert_eq!(e.process(n), 0);
            for i in 0..n {
                out.extend([e.out_l[i].to_bits(), e.out_r[i].to_bits()]);
            }
        }
        b.global(54, (event % 2) as f32);
        b.global(20, (event % 2) as f32);
        e.set_live(
            20,
            if event % 3 == 0 {
                f32::NAN
            } else {
                (event % 2) as f32
            },
        );
        for ch in 0..8 {
            b.channel(ch, 13, ((event + ch) % 2) as f32);
            e.set_live(
                269 + ch as u32 * 32,
                if event % 3 == 0 {
                    f32::NAN
                } else {
                    (event % 2) as f32
                },
            );
        }
        assert_eq!(b.load(&mut e, 0, event as u32 + 2), 0);
        e.set_live(54, 0.);
        if event == 6 {
            e.panic();
            e.play(0, 0);
        }
        e.ack();
        assert_eq!(
            e.status[c::status::OUTPUT_LATENCY_FRAMES],
            (f64::from(sr) * 0.005).ceil() as u32 + 46
        );
    }
    assert!(out.iter().any(|x| f32::from_bits(*x).abs() > 0.01));
    out
}
#[test]
fn moving_drives_through_zero_edits_panic_and_lanes_partition_equally() {
    for sr in [22050., 48000., 192000.] {
        let expected = partition(sr, &[128]);
        assert_eq!(expected, partition(sr, &[1, 17, 93, 128, 3]));
        assert_eq!(expected, partition(sr, &(1..=128).collect::<Vec<_>>()));
    }
}
