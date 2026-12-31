mod common;
use common::*;

#[test]
fn pre_slice_v3_reference_render() {
    let mut b = dense_lanes();
    enable_mix(&mut b);
    b.inst_param(6, 13, 0.);
    for i in 35..=40 {
        b.global(i, 0.);
    }
    for i in 18..=21 {
        b.inst_param(5, i, 0.);
    }
    for i in 46..=48 {
        b.global(i, 0.);
    }
    let mut e = b.engine();
    e.play(0, 0);
    let mut hash = 0xcbf29ce484222325u64;
    for _ in 0..1500 {
        e.process(128);
        for i in 0..128 {
            for x in [e.out_l[i], e.out_r[i]] {
                for byte in x.to_le_bytes() {
                    hash = (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3);
                }
            }
        }
    }
    #[cfg(all(target_arch = "x86_64", target_os = "linux"))]
    assert_eq!(hash, 0xc27ab7d6b1d7cc69);
    std::hint::black_box(hash);
}

use dubtracker_engine::contract as c;

#[test]
fn reserved_groups_migrate_and_populated_groups_validate_transactionally() {
    for version in 1..=3 {
        let mut b = if version == 1 {
            Blob::new(1, &[0])
        } else {
            Blob::v2(1, &[0])
        };
        if version == 3 {
            b.promote_v3();
        }
        for i in 35..=40 {
            b.global(i, 0.);
        }
        for i in 18..=21 {
            b.inst_param(5, i, 0.);
        }
        let mut e = b.engine();
        for mode in [0, 1, 0] {
            assert_eq!(b.load(&mut e, mode, 11), 0);
            assert_eq!(e.songs[e.active].global[35], 0.);
            assert_eq!(e.songs[e.active].instruments[4].p[18..21], [0.; 3]);
            let original = b.bytes.clone();
            let active = e.active;
            for (id, value, error) in [
                (18, 2., c::err::LIMIT_EXCEEDED),
                (20, f32::NAN, c::err::NON_FINITE_PARAM),
            ] {
                b.inst_param(5, 21, 0.2);
                b.inst_param(5, id, value);
                assert_eq!(b.load(&mut e, mode, 12), error);
                assert_eq!(e.active, active);
                assert_eq!(e.status[c::status::APPLIED_REVISION], 11);
                b.bytes.copy_from_slice(&original);
            }
            if version == 3 {
                b.global(35, 1.); // A partial group is invalid, not a migration.
                assert_eq!(b.load(&mut e, mode, 12), c::err::LIMIT_EXCEEDED);
                assert_eq!(e.active, active);
                b.bytes.copy_from_slice(&original);
            }
        }
    }
    let good = Blob::v3(1, &[0]);
    let mut e = good.engine();
    let mut bad = Blob::v3(1, &[0]);
    for (id, value, error) in [
        (35, 0.5, c::err::BAD_ENUM),
        (36, 0., c::err::LIMIT_EXCEEDED),
        (37, f32::INFINITY, c::err::NON_FINITE_PARAM),
        (38, 1.01, c::err::LIMIT_EXCEEDED),
        (39, 2., c::err::LIMIT_EXCEEDED),
        (40, 0., c::err::LIMIT_EXCEEDED),
    ] {
        bad.global(id, value);
        for mode in [0, 1] {
            let active = e.active;
            assert_eq!(bad.load(&mut e, mode, 999), error);
            assert_eq!(e.active, active);
            assert_eq!(e.status[c::status::APPLIED_REVISION], 1);
        }
        bad.bytes.copy_from_slice(&good.bytes);
    }
}

#[test]
fn b_command_exponential_mapping_and_lane_override() {
    let mut b = Blob::v3(1, &[0]);
    b.lane(0, 0, 37, 1, &[(0, 0), (4, 65534)]);
    b.cell(0, 0, 0, [0, 0, 255, 0, 255, 0, 0, 0, b'B', 128, 0, 0]);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(1);
    assert!((e.params.global[37].target - 0.2 * 60f32.powf(128. / 255.)).abs() < 1e-6);
    advance(&mut e, 6000);
    assert!((e.params.global[37].target - 0.2 * 60f32.powf(128. / 255.)).abs() < 1e-6);
    for byte in 0..=255 {
        e.params.command(0, b'B', byte);
        assert!((e.params.global[37].target - 0.2 * 60f32.powf(byte as f32 / 255.)).abs() < 2e-6);
        assert_eq!(e.params.global[10].target, e.params.global[10].base);
    }
    e.params.command(0, b'K', 0);
    assert_eq!(e.params.global[37].target, 12.);
    assert_eq!(e.params.global[10].target, c::global::SPECS[10].min);
    e.set_live(37, 2.);
    e.params.command(0, b'B', 0);
    assert_eq!(e.params.global[37].target, 2.);
    e.set_live(37, f32::NAN);
    assert_eq!(e.params.global[37].target, 0.2);
}

fn articulated() -> Blob {
    let mut b = dense_lanes();
    enable_mix(&mut b);
    for (i, value) in [(18, 1.), (19, 36.), (20, 10.), (21, 2.)] {
        b.inst_param(5, i, value);
    }
    for (lane, target) in [36, 37, 38, 39, 40, 258, 290, 322].iter().enumerate() {
        b.lane(
            0,
            lane,
            *target,
            1,
            &[(0, 0), (1, 65534), (3, 10000), (9, 65534)],
        );
    }
    b
}
fn render(blocks: &[usize]) -> Vec<u32> {
    let b = articulated();
    let mut e = b.engine();
    e.play(0, 0);
    let mut out = Vec::new();
    let mut block = 0;
    for (index, end) in [7001, 7019, 7503, 17003, 26000, 40009, 65000, 96000]
        .into_iter()
        .enumerate()
    {
        while e.frame < end {
            let n = blocks[block % blocks.len()].min((end - e.frame) as usize);
            block += 1;
            e.process(n);
            for i in 0..n {
                out.extend([e.out_l[i].to_bits(), e.out_r[i].to_bits()]);
            }
        }
        e.set_live(35, (index % 2) as f32);
        if index == 1 {
            let mut bad = articulated();
            bad.global(37, f32::NAN);
            assert_eq!(bad.load(&mut e, 0, 90), c::err::NON_FINITE_PARAM);
        }
        if index == 2 {
            assert_eq!(b.load(&mut e, 0, 91), 0);
        }
        if index == 3 {
            e.set_live(37, 0.2);
            e.preview_on(4, 48, 5, 3, 64);
        }
        if index == 4 {
            e.set_live(37, f32::NAN);
        }
    }
    assert!(out.iter().any(|&x| f32::from_bits(x).abs() > 0.01));
    out
}
#[test]
fn articulation_and_plate_are_deterministic_across_partitions_and_edits() {
    let reference = render(&[128]);
    assert_eq!(reference, render(&[128]));
    assert_eq!(reference, render(&[1, 17, 93, 128, 3]));
}

#[test]
fn articulated_stab_stress_cpu() {
    stab_stress_cpu(false);
}

#[test]
fn limiter_articulated_stab_stress_cpu() {
    stab_stress_cpu(true);
}

fn stab_stress_cpu(limiter: bool) {
    let mut b = articulated();
    b.global(c::global::LIMITER_ENABLED, f32::from(limiter));
    if limiter {
        b.global(0, 2.);
        b.global(20, 0.);
        b.global(22, 2.);
    }
    b.inst_param(5, 3, 1.);
    b.inst_param(5, 4, 8.);
    for pattern in 0..3 {
        for row in 0..64 {
            for ch in 0..8 {
                b.cell(pattern, row, ch, [0, 0, 255, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
            }
        }
    }
    for (name, switch_blocks) in [
        ("legacy", 0),
        ("modern", usize::MAX),
        ("reversals", 1),
        ("warm copies", 32),
    ] {
        b.global(
            35,
            if matches!(switch_blocks, 1 | usize::MAX) {
                1.
            } else {
                0.
            },
        );
        let mut e = b.engine();
        e.play(0, 0);
        for i in 0..80 {
            e.preview_on(i % 8, 48, 5, 3, 64);
            e.process(1);
        }
        let start = std::time::Instant::now();
        for block in 0..1000 {
            if limiter {
                e.set_live(47, if block % 2 == 0 { -6. } else { 0. });
                e.set_live(48, if block % 2 == 0 { 20. } else { 500. });
            }
            if switch_blocks > 0 && switch_blocks != usize::MAX {
                e.set_live(35, ((block / switch_blocks) % 2) as f32);
            }
            for i in 0..8 {
                e.preview_on(i, 48, 5, 3, 64);
                e.process(16);
            }
            assert_eq!(e.voices.count(), 32);
            assert!(e.voices.tail_count() >= 20);
        }
        let us = start.elapsed().as_secs_f64() * 1000.;
        println!("M8 articulated stabs ({name}, limiter={limiter}): {us:.2} us / 128 frames; 32 voices, steal tails, 8 lanes");
        if !cfg!(debug_assertions) {
            assert!(us < 1000., "M8 CPU gate ({name}): {us:.2} us");
        }
    }
}
