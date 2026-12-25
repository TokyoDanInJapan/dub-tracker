mod common;
use common::*;
use dubtracker_engine::{contract as c, engine::Engine};

fn legacy(version: u16) -> Blob {
    let mut b = if version == 1 { dense() } else { dense_lanes() };
    if version >= 3 {
        enable_mix(&mut b);
    }
    if version == 4 {
        b.u16(4, 4);
        for (id, value) in [(41, 2.), (42, 0.6), (43, 5.), (44, 0.4), (45, 0.35)] {
            b.global(id, value);
        }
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
fn frozen_pre_slice6_references() {
    // Captured BEFORE production changes, 14 November 2026, x86_64 Linux Rust 1.99.1.
    // 76,800 stereo frames per file/rate, little-endian f32 FNV-1a.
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
        [
            0xf92de2f5b6cdbc52,
            0x779a4d93241c8f83,
            0xc16b513c96c1689c,
            0xb2bf723a8f2650c2,
        ],
    ];
    for version in 1..=4 {
        for (i, sr) in [22050., 44100., 48000., 192000.].into_iter().enumerate() {
            let hash = reference(&legacy(version), sr);
            if cfg!(all(target_arch = "x86_64", target_os = "linux")) {
                assert_eq!(hash, expected[version as usize - 1][i], "v{version} {sr}");
            }
        }
    }
}

#[test]
fn v5_defaults_valid_zeros_and_legacy_bytes_roundtrip() {
    let mut e = Engine::new(48000.);
    for version in 1..=5 {
        let mut b = if version == 1 {
            Blob::new(1, &[0])
        } else {
            Blob::v5(1, &[0])
        };
        b.u16(4, version);
        for zero in [false, true] {
            for s in c::global::SPECS.iter().filter(|s| s.since == 5) {
                b.global(
                    s.index,
                    if version < 5 {
                        f32::NAN
                    } else if zero && s.min <= 0. {
                        0.
                    } else {
                        s.default
                    },
                );
            }
            // All-zero tap/crossfeed group is valid in v5 and must stay zero.
            for id in 41..=45 {
                b.global(id, 0.);
            }
            for mode in [1, 0, 1, 0] {
                assert_eq!(b.load(&mut e, mode, 17), 0);
                for s in c::global::SPECS.iter().filter(|s| s.since == 5) {
                    assert_eq!(
                        e.songs[e.active].global[s.index],
                        if version < 5 {
                            s.legacy
                        } else if zero && s.min <= 0. {
                            0.
                        } else {
                            s.default
                        }
                    );
                }
                if version == 5 {
                    let mut roundtrip = Blob::v5(1, &[0]);
                    for id in 0..64 {
                        roundtrip.global(id, e.songs[e.active].global[id]);
                    }
                    assert_eq!(&roundtrip.bytes[64..320], &b.bytes[64..320]);
                    assert_eq!(roundtrip.load(&mut e, mode, 18), 0);
                }
            }
        }
    }
}
#[test]
fn v5_nonfinite_ranges_reserved_slot_and_zero_groups_reject_transactionally() {
    let good = Blob::v5(1, &[0]);
    let mut e = good.engine();
    for s in c::global::SPECS.iter().filter(|s| s.since == 5) {
        for value in [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            s.min - 1.,
            s.max + 1.,
        ] {
            let mut bad = Blob::v5(1, &[0]);
            bad.global(s.index, value);
            let error = if !value.is_finite() {
                c::err::NON_FINITE_PARAM
            } else if s.index == 49 {
                c::err::BAD_ENUM
            } else {
                c::err::LIMIT_EXCEEDED
            };
            for mode in [0, 1] {
                assert_eq!(bad.load(&mut e, mode, 99), error);
                assert_eq!(e.status[c::status::APPLIED_REVISION], 1);
            }
        }
    }
    for (id, value, error) in [(49, 0.5, c::err::BAD_ENUM), (57, 1., c::err::BAD_HEADER)] {
        let mut bad = Blob::v5(1, &[0]);
        bad.global(id, value);
        assert_eq!(bad.load(&mut e, 0, 99), error);
    }
    // There is no v5 zero sentinel: ratio, attack, release and HP cannot be zero.
    for ids in [
        &[49, 50, 51, 52, 53, 55][..],
        &[35, 36, 37, 38, 39, 40],
        &[46, 47, 48],
    ] {
        let mut bad = Blob::v5(1, &[0]);
        for &id in ids {
            bad.global(id, 0.);
        }
        assert_eq!(bad.load(&mut e, 0, 99), c::err::LIMIT_EXCEEDED);
    }
    assert_eq!(e.status[c::status::APPLIED_REVISION], 1);
}
#[test]
fn glue_lanes_enforce_version_and_enabled_is_never_a_lane() {
    let mut e = Engine::new(48000.);
    for version in 2..=5 {
        for id in [49, 50, 51, 52, 53, 54, 55] {
            for interp in [0, 1] {
                let mut b = Blob::v5(1, &[0]);
                b.u16(4, version);
                b.lane(0, 0, id, interp, &[(0, 0), (1, 65534)]);
                assert_eq!(
                    b.load(&mut e, 0, 1),
                    if version == 5 && id != 49 && id != 54 {
                        0
                    } else {
                        c::err::BAD_LANE
                    },
                    "v{version}, id={id}, interp={interp}"
                );
            }
        }
    }
}
fn automated(sr: f32, blocks: &[usize]) -> Vec<u32> {
    let mut b = legacy(4);
    b.u16(4, 5);
    b.global(49, 1.);
    b.f32(20, 240.);
    for (lane, id) in [50, 51, 52, 53, 55].into_iter().enumerate() {
        b.lane(
            0,
            lane,
            id,
            1,
            &[(0, 0), (1, 65534), (2, 10000), (3, 50000)],
        );
    }
    let mut e = Engine::new(sr);
    assert_eq!(b.load(&mut e, 1, 1), 0);
    e.play(0, 0);
    let mut out = Vec::new();
    let mut index = 0;
    for (event, end) in [97, 101, 107, 997, 1703, 3001, 7019, 12000, 23003, 48000]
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
        for s in c::global::SPECS.iter().filter(|s| s.since == 5) {
            e.set_live(
                s.index as u32,
                if event % 3 == 0 {
                    f32::NAN
                } else if event % 2 == 0 {
                    s.min
                } else {
                    s.max
                },
            );
            b.global(s.index, if event % 2 == 0 { s.max } else { s.min });
        }
        assert_eq!(b.load(&mut e, 0, event as u32 + 2), 0);
        let threshold = e.songs[e.active].global[50];
        b.global(50, f32::NAN);
        assert_eq!(b.load(&mut e, 0, 99), c::err::NON_FINITE_PARAM);
        b.global(50, threshold);
        if event == 7 {
            e.panic();
            e.play(0, 0);
        }
        if event == 8 {
            assert_eq!(b.load(&mut e, 1, 99), 0);
            e.play(0, 0);
        }
    }
    assert!(out.iter().all(|x| f32::from_bits(*x).is_finite()));
    assert!(out.iter().any(|x| f32::from_bits(*x).abs() > 0.01));
    out
}
#[test]
fn glue_all_lanes_live_edits_resets_and_reversals_are_partition_invariant() {
    for sr in [22050., 48000., 192000.] {
        let expected = automated(sr, &[128]);
        assert_eq!(expected, automated(sr, &[1, 17, 93, 128, 3]));
        assert_eq!(expected, automated(sr, &(1..=128).collect::<Vec<_>>()));
    }
}
#[test]
fn v5_settled_bypass_matches_all_legacy_versions() {
    for version in 1..=4 {
        let old = legacy(version);
        let mut e = old.engine();
        // Re-encode decoded legacy values as v5, preserving instrument migrations.
        let mut new = if version == 1 {
            Blob::v5(3, &[0, 1, 2])
        } else {
            legacy(version)
        };
        new.bytes[12..old.bytes.len()].copy_from_slice(&old.bytes[12..]);
        new.u16(4, 5);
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
        assert_eq!(new.load(&mut e, 1, 1), 0);
        assert_eq!(reference(&old, 48000.), reference(&new, 48000.));
    }
}

#[test]
fn edit_load_keeps_detector_envelope_and_ramp_while_replace_resets() {
    let mut b = legacy(4);
    b.u16(4, 5);
    b.global(49, 1.);
    b.global(50, -30.);
    let mut a = b.engine();
    let mut control = b.engine();
    for e in [&mut a, &mut control] {
        e.play(0, 0);
        advance(e, 24001);
        e.set_live(49, 0.);
        advance(e, 79);
    }
    assert_eq!(b.load(&mut a, 0, 2), 0);
    // Identical edit in the middle of the disable ramp must change no audio bit.
    for _ in 0..20 {
        a.process(128);
        control.process(128);
        assert_eq!(a.out_l, control.out_l);
        assert_eq!(a.out_r, control.out_r);
    }
    // Replace also clears live enable overrides and starts fully at the new enable.
    assert_eq!(b.load(&mut a, 1, 3), 0);
    let mut fresh = b.engine();
    // Align the absolute grid; replace does not reset the transport frame counter.
    advance(&mut fresh, a.frame as usize);
    assert_eq!(b.load(&mut fresh, 1, 3), 0);
    for e in [&mut a, &mut fresh] {
        e.play(0, 0);
    }
    for _ in 0..100 {
        a.process(128);
        fresh.process(128);
        assert_eq!(a.out_l, fresh.out_l);
        assert_eq!(a.out_r, fresh.out_r);
    }
}
