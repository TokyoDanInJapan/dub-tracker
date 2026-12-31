mod common;
use common::*;
use dubtracker_engine::{contract as c, engine::Engine};

fn legacy(version: u16) -> Blob {
    let mut b = if version == 1 { dense() } else { dense_lanes() };
    if version == 3 {
        enable_mix(&mut b);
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
fn frozen_pre_slice5_references() {
    // Captured before touching production DSP/decoder code, 14 November 2026.
    // 76,800 stereo frames, little-endian f32 FNV-1a, x86_64 Linux Rust 1.99.1.
    let expected = [
        [
            0xc2b79ea25cab3266u64,
            0x9f539c5e5af6657a,
            0x035a5b7544c176b7,
            0x251178f32381a72e,
        ],
        [
            0x7692f9558f24163a,
            0xa8dffeee9edef9f7,
            0x7a3b7ffe309794e8,
            0x4222ec979284f269,
        ],
        [
            0x0640f267e3d23af9,
            0x0cf1e1d006438fe8,
            0x7863f891ab1bac39,
            0xe8b36cc8902ec02e,
        ],
    ];
    for version in 1..=3 {
        for (i, sr) in [22050., 44100., 48000., 192000.].into_iter().enumerate() {
            let hash = reference(&legacy(version), sr);
            if cfg!(all(target_arch = "x86_64", target_os = "linux")) {
                assert_eq!(
                    hash,
                    expected[version as usize - 1][i],
                    "v{version}, {sr} Hz"
                );
            }
        }
    }
}

#[test]
fn v4_neutral_taps_match_v3_at_four_rates() {
    let old = legacy(3);
    let mut new = legacy(3);
    new.u16(4, 4);
    for sr in [22050., 44100., 48000., 192000.] {
        assert_eq!(reference(&old, sr), reference(&new, sr));
    }
}
#[test]
fn v4_zero_group_roundtrip_and_old_reserved_bytes() {
    let mut e = Engine::new(48000.);
    for version in 1..=4 {
        let mut b = if version == 1 {
            Blob::new(1, &[0])
        } else {
            Blob::v4(1, &[0])
        };
        b.u16(4, version);
        for id in 41..=45 {
            b.global(id, if version < 4 { f32::NAN } else { 0. });
        }
        for mode in [1, 0, 1, 0] {
            assert_eq!(b.load(&mut e, mode, 17), 0);
            for s in c::global::SPECS.iter().filter(|s| s.since == 4) {
                assert_eq!(
                    e.songs[e.active].global[s.index],
                    if version < 4 { s.legacy } else { 0. }
                );
            }
            // Encode the decoded values and load into the reused bank.
            if version == 4 {
                let mut roundtrip = Blob::v4(1, &[0]);
                for id in 41..=45 {
                    roundtrip.global(id, e.songs[e.active].global[id]);
                }
                assert_eq!(roundtrip.load(&mut e, mode, 18), 0);
                assert_eq!(&e.songs[e.active].global[41..46], &[0.; 5]);
            }
        }
    }
}
#[test]
fn malformed_v4_and_all_old_sentinels_reject_transactionally() {
    let good = Blob::v4(1, &[0]);
    let mut e = good.engine();
    for (id, value, error) in [
        (41, 0.5, c::err::BAD_ENUM),
        (43, 8., c::err::BAD_ENUM),
        (42, -0.1, c::err::LIMIT_EXCEEDED),
        (44, 1.1, c::err::LIMIT_EXCEEDED),
        (45, 1.1, c::err::LIMIT_EXCEEDED),
        (42, f32::NAN, c::err::NON_FINITE_PARAM),
        (45, f32::INFINITY, c::err::NON_FINITE_PARAM),
    ] {
        let mut bad = Blob::v4(1, &[0]);
        bad.global(id, value);
        for mode in [0, 1] {
            assert_eq!(bad.load(&mut e, mode, 99), error);
            assert_eq!(e.status[c::status::APPLIED_REVISION], 1);
        }
    }
    for group in 0..4 {
        let mut bad = Blob::v4(1, &[0]);
        match group {
            0 => {
                for i in 35..=40 {
                    bad.global(i, 0.);
                }
            }
            1 => {
                for i in 46..=48 {
                    bad.global(i, 0.);
                }
            }
            2 => {
                for i in 18..=21 {
                    bad.inst_param(5, i, 0.);
                }
            }
            _ => {
                for i in 13..=20 {
                    bad.inst_param(6, i, 0.);
                }
            }
        }
        for mode in [0, 1] {
            assert_eq!(bad.load(&mut e, mode, 99), c::err::LIMIT_EXCEEDED);
            assert_eq!(e.status[c::status::APPLIED_REVISION], 1);
        }
        bad.u16(4, 3);
        assert_eq!(bad.load(&mut e, 0, 1), 0);
    }
    let mut bad = Blob::v4(1, &[0]);
    bad.bytes.pop();
    bad.u32(8, bad.bytes.len() as u32);
    assert_eq!(bad.load(&mut e, 0, 99), c::err::BAD_LENGTH);
    let mut bad = Blob::v4(1, &[0]);
    bad.u16(4, c::BLOB_VERSION + 1);
    assert_eq!(bad.load(&mut e, 0, 99), c::err::UNSUPPORTED_VERSION);
}
#[test]
fn lanes_enforce_since_for_every_global_and_channel_target() {
    let mut e = Engine::new(48000.);
    for version in 2..=4 {
        for target in (0..64).chain(256..512) {
            let Some(s) = dubtracker_engine::song::lane_spec(target) else {
                continue;
            };
            let mut b = Blob::v4(1, &[0]);
            b.u16(4, version);
            for interp in [0, 1] {
                b.lane(0, 0, target, interp, &[(0, 0), (1, 65534)]);
                let allowed = s.since <= version
                    && s.automation != c::Automation::None
                    && (interp == 0 || s.automation == c::Automation::Linear);
                assert_eq!(
                    b.load(&mut e, 0, 1),
                    if allowed { 0 } else { c::err::BAD_LANE },
                    "v{version}, target={target}, interp={interp}"
                );
            }
        }
    }
}
fn automated(sr: f32, blocks: &[usize]) -> Vec<u32> {
    let mut b = legacy(3);
    b.u16(4, 4);
    b.f32(20, 240.);
    for (lane, id) in (41..=45).enumerate() {
        b.lane(
            0,
            lane,
            id,
            if id == 41 || id == 43 { 0 } else { 1 },
            &[
                (0, 32767),
                (1, 65534),
                (2, 0),
                (3, 45000),
                (4, 0),
                (5, 65534),
            ],
        );
    }
    let mut e = Engine::new(sr);
    assert_eq!(b.load(&mut e, 1, 1), 0);
    e.play(0, 0);
    let mut out = Vec::new();
    let mut index = 0;
    for (event, end) in [997, 1703, 3001, 7019, 12000, 23003, 48000]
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
        e.set_live(21, (event % 2) as f32);
        e.set_live(263, (event % 2) as f32);
        e.set_live(41, ((event + 3) % 8) as f32);
        e.set_live(43, ((event + 5) % 8) as f32);
        e.set_live(42, if event % 2 == 0 { 0.8 } else { f32::NAN });
        e.set_live(44, 0.6);
        e.set_live(45, if event % 2 == 0 { 0.5 } else { f32::NAN });
        b.f32(20, 110. + event as f32 * 20.);
        assert_eq!(b.load(&mut e, 0, event as u32 + 2), 0);
        b.global(41, 0.5);
        assert_eq!(b.load(&mut e, 0, 99), c::err::BAD_ENUM);
        b.global(41, 1.);
    }
    assert!(out.iter().all(|x| f32::from_bits(*x).is_finite()));
    assert!(out.iter().any(|x| f32::from_bits(*x).abs() > 0.01));
    out
}
#[test]
fn all_tap_lanes_live_edits_modes_tempo_and_mute_are_partition_invariant() {
    for sr in [22050., 44100., 48000., 192000.] {
        assert_eq!(automated(sr, &[128]), automated(sr, &[1, 17, 93, 128, 3]));
    }
    assert_eq!(
        automated(48000., &[128]),
        automated(48000., &(1..=128).collect::<Vec<_>>())
    );
}
