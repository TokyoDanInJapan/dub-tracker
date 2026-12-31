mod common;
use common::*;

#[test]
fn v2_pre_m8_reference_render() {
    let b = dense_lanes();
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
    // Captured from the pre-M8 working-tree engine, release Rust 1.99.1,
    // x86_64 Linux, four seconds of the dense eight-lane fixture (stereo f32,
    // little endian, FNV-1a). Native/wasm libm equality is not promised.
    #[cfg(all(target_arch = "x86_64", target_os = "linux"))]
    assert_eq!(hash, 0x1c4069aa6ac45185);
    std::hint::black_box(hash);
}

use dubtracker_engine::{contract as c, engine::Engine};

#[test]
fn old_slots_use_legacy_values_and_v3_validates_transactionally() {
    let mut e = Blob::v3(1, &[0]).engine();
    for mut b in [Blob::new(1, &[0]), Blob::v2(1, &[0])] {
        for s in c::global::SPECS.iter().filter(|s| s.since > 2) {
            // Old reserved data is not read, even if it isn't a valid v3 value.
            b.global(s.index, f32::NAN);
        }
        for ch in 0..8 {
            for s in c::channel::SPECS.iter().filter(|s| s.since > 2) {
                b.channel(ch, s.index, f32::INFINITY);
            }
        }
        for revision in 2..4 {
            assert_eq!(b.load(&mut e, 1, revision), 0);
            for s in c::global::SPECS {
                if s.since > 2 {
                    assert_eq!(e.songs[e.active].global[s.index], s.legacy);
                }
            }
            for ch in 0..8 {
                for s in c::channel::SPECS {
                    if s.since > 2 {
                        assert_eq!(e.songs[e.active].channels[ch][s.index], s.legacy);
                    }
                }
            }
        }
    }
    let good = Blob::v3(1, &[0]);
    assert_eq!(good.load(&mut e, 1, 10), 0);
    assert_eq!(e.songs[e.active].global[23], 1.);
    let active = e.active;
    let mut bad = Blob::v3(1, &[0]);
    for (id, value, error) in [
        (27, f32::NAN, c::err::NON_FINITE_PARAM),
        (31, 3., c::err::LIMIT_EXCEEDED),
        (23, 0.5, c::err::BAD_ENUM),
    ] {
        bad.global(id, value);
        assert_eq!(bad.load(&mut e, 0, 11), error);
        assert_eq!(e.active, active);
        assert_eq!(e.status[c::status::APPLIED_REVISION], 10);
        bad.bytes.copy_from_slice(&good.bytes);
    }
    bad.lane(0, 0, 23, 0, &[(0, 0)]); // Routing is deliberately not lane eligible.
    assert_eq!(bad.load(&mut e, 0, 11), c::err::BAD_LANE);
    assert_eq!(e.active, active);
    bad.bytes.copy_from_slice(&good.bytes);
    bad.lane(0, 0, 27, 1, &[(0, 0), (3, 65534)]);
    bad.lane(0, 1, 27, 1, &[]);
    assert_eq!(bad.load(&mut e, 0, 11), c::err::BAD_LANE);
    assert_eq!(e.active, active);
    for ch in 0..8 {
        for s in c::channel::SPECS.iter().filter(|s| s.since == 3) {
            bad.bytes.copy_from_slice(&good.bytes);
            bad.channel(ch, s.index, f32::NAN);
            assert_eq!(bad.load(&mut e, 0, 11), c::err::NON_FINITE_PARAM);
            assert_eq!(e.active, active);
        }
    }
    let max = Blob::v3(64, &[63; 128]);
    assert_eq!(max.bytes.len(), 466496);
    assert_eq!(max.load(&mut e, 0, 12), 0);
}

#[test]
fn v2_matches_explicit_v3_legacy_settings() {
    let old = dense_lanes();
    let mut new = dense_lanes();
    new.promote_v3();
    for s in c::global::SPECS.iter().filter(|s| s.since > 2) {
        new.global(s.index, s.legacy);
    }
    for ch in 0..8 {
        for s in c::channel::SPECS.iter().filter(|s| s.since > 2) {
            new.channel(ch, s.index, s.legacy);
        }
    }
    for s in c::inst_atmos::SPECS.iter().filter(|s| s.since > 2) {
        new.inst_param(6, s.index, s.legacy);
    }
    let mut a = old.engine();
    let mut b = new.engine();
    a.play(0, 0);
    b.play(0, 0);
    for _ in 0..1500 {
        a.process(128);
        b.process(128);
        assert_eq!(a.out_l.map(f32::to_bits), b.out_l.map(f32::to_bits));
        assert_eq!(a.out_r.map(f32::to_bits), b.out_r.map(f32::to_bits));
    }
}

fn render_automated(blob: &Blob, blocks: &[usize]) -> Vec<u32> {
    let mut e = blob.engine();
    e.play(0, 0);
    let mut out = Vec::new();
    let mut block = 0;
    // Exact-frame live overrides, invalid loads, edits and release-to-neutral
    // exercise dirty refreshes independently of the render block boundary.
    for end in [8193, 16007, 24000, 40003, 65536] {
        while e.frame < end {
            let n = blocks[block % blocks.len()].min((end - e.frame) as usize);
            block += 1;
            assert_eq!(e.process(n), 0);
            for i in 0..n {
                out.extend([e.out_l[i].to_bits(), e.out_r[i].to_bits()]);
            }
        }
        match end {
            8193 => {
                e.set_live(273, 0.);
                e.set_live(27, -9.);
                e.set_live(31, 0.);
            }
            16007 => {
                let active = e.active;
                e.upload[..blob.bytes.len()].copy_from_slice(&blob.bytes);
                e.upload[blob.lane_offset(0, 0) + 3] = 1;
                assert_eq!(e.load(blob.bytes.len(), 0, 90), c::err::BAD_LANE);
                assert_eq!(e.active, active);
                e.set_live(273, 160.);
                e.set_live(27, f32::NAN);
                e.set_live(31, f32::NAN);
            }
            24000 => {
                assert_eq!(blob.load(&mut e, 0, 91), 0);
                e.set_live(23, 0.);
            }
            40003 => {
                e.set_live(23, 1.);
                e.set_live(273, f32::NAN);
            }
            _ => {}
        }
    }
    assert!(out.iter().any(|&bits| f32::from_bits(bits).abs() > 0.01));
    out
}

#[test]
fn every_new_lane_is_partition_invariant_with_live_edits_and_failed_loads() {
    let targets: Vec<_> = (24..=34).chain(270..=275).collect();
    for group in targets.chunks(8) {
        let mut b = dense_lanes();
        enable_mix(&mut b);
        b.f32(20, 240.);
        b.f32(24, 0.23);
        for (lane, target) in group.iter().enumerate() {
            b.lane(
                0,
                lane,
                *target,
                1,
                &[(0, 0), (1, 65534), (3, 16000), (7, 65534), (15, 0)],
            );
        }
        assert_eq!(
            render_automated(&b, &[128]),
            render_automated(&b, &[1, 17, 127, 3, 59, 64])
        );
    }
}

#[test]
fn new_neutral_controls_reach_exact_bypass_after_smoothing() {
    let mut b = dense_lanes();
    enable_mix(&mut b);
    let mut e = b.engine();
    for id in [27, 29, 275] {
        e.set_live(id, 0.);
    }
    for id in 31..=34 {
        e.set_live(id, 1.);
    }
    e.set_live(273, 0.);
    advance(&mut e, 48000);
    for id in [27, 29] {
        assert_eq!(e.params.global[id].value, 0.);
    }
    for id in 31..=34 {
        assert_eq!(e.params.global[id].value, 1.);
    }
    assert_eq!(e.params.channel[0][19].value, 0.);
}

fn duck_fixture(routing: f32) -> Blob {
    let mut b = Blob::v3(1, &[0]);
    for (id, value) in [
        (0, 1.),
        (1, 0.),
        (2, 0.8),
        (8, 1.),
        (9, 0.7),
        (13, 1.),
        (15, 0.),
        (16, 1.),
        (19, 0.),
        (20, 0.),
        (23, routing),
        (24, 0.),
        (25, 0.),
    ] {
        b.global(id, value);
    }
    // A muted kick still drives the detector. Sub sends have independent gain.
    b.channel(0, 7, 1.);
    for (id, value) in [(0, 1.), (4, 0.8), (5, 0.8), (6, 1.)] {
        b.channel(1, id, value);
    }
    for row in 0..8 {
        b.note(0, row, 0, 36, 1);
        b.cell(0, row, 1, [36, 4, 64, 0, 255, 0, 0, 0, b'T', 180, 0, 0]);
    }
    b
}
fn live_now(e: &mut Engine, id: u32, value: f32) {
    // Isolate routing from parameter settling in these graph tests.
    e.set_live(id, value);
    if id < 64 {
        e.params.global[id as usize].value = value;
    } else {
        e.params.channel[(id as usize - 256) / 32][(id as usize - 256) % 32].value = value;
    }
}
fn tail_energy(e: &mut Engine) -> f64 {
    e.stop();
    e.voices.clear();
    let mut sum = 0.;
    for _ in 0..200 {
        e.process(128);
        for i in 0..128 {
            sum += f64::from(e.out_l[i]).powi(2) + f64::from(e.out_r[i]).powi(2);
        }
    }
    sum
}

#[test]
fn independent_send_and_throw_ducking_and_legacy_routing() {
    // Measure each destination separately, after removing dry voices. The
    // detector and its muted source are identical across every comparison.
    for path in 0..3 {
        let mut energies = [0.; 3];
        for (mode, energy) in energies.iter_mut().enumerate() {
            let mut b = duck_fixture(if mode == 0 { 0. } else { 1. });
            b.channel(1, 4, if path == 0 { 1. } else { 0. });
            b.channel(1, 5, if path == 1 { 1. } else { 0. });
            b.global(9, 0.);
            for row in 0..8 {
                b.cell(
                    0,
                    row,
                    1,
                    [
                        36,
                        4,
                        64,
                        0,
                        255,
                        0,
                        0,
                        0,
                        if path == 2 { b'T' } else { 0 },
                        255,
                        0,
                        0,
                    ],
                );
            }
            // mode 1: unducked independent sends; mode 2: fully ducked.
            b.channel(1, 14 + path, if mode == 2 { 1. } else { 0. });
            let mut e = b.engine();
            e.play(0, 0);
            advance(&mut e, 30000);
            *energy = tail_energy(&mut e);
        }
        assert!(energies.iter().all(|v| *v > 1e-8), "silent path {path}");
        assert!(
            energies[2] < energies[1] * 0.95,
            "path {path}: {energies:?}"
        );
        // Legacy normal sends follow dry ducking; legacy throws bypass it.
        let expected = if path == 2 { energies[1] } else { energies[2] };
        assert!(
            (energies[0] / expected - 1.).abs() < 1e-5,
            "path {path}: {energies:?}"
        );
    }
    // In legacy routing the new amounts must be completely ignored.
    let a = duck_fixture(0.);
    let mut b = duck_fixture(0.);
    for id in [24, 25] {
        b.global(id, 1.);
    }
    for id in 14..=16 {
        b.channel(1, id, 1.);
    }
    let mut a = a.engine();
    let mut b = b.engine();
    a.play(0, 0);
    b.play(0, 0);
    for _ in 0..300 {
        a.process(128);
        b.process(128);
        assert_eq!(a.out_l.map(f32::to_bits), b.out_l.map(f32::to_bits));
        assert_eq!(a.out_r.map(f32::to_bits), b.out_r.map(f32::to_bits));
    }
}

#[test]
fn return_ducking_and_faders_never_change_feedback_or_delay_to_reverb() {
    for routing in [0., 1.] {
        let a = duck_fixture(routing);
        let mut b = duck_fixture(routing);
        b.global(19, 1.);
        b.global(24, 1.);
        b.global(25, 1.);
        b.global(8, 0.3);
        b.global(13, 0.5);
        let mut a = a.engine();
        let mut b = b.engine();
        a.play(0, 0);
        b.play(0, 0);
        let mut different = false;
        for _ in 0..300 {
            a.process(128);
            b.process(128);
            different |= a.out_l != b.out_l;
        }
        assert!(different);
        for e in [&mut a, &mut b] {
            e.stop();
            e.voices.clear();
            for (id, value) in [(16, 0.), (8, 1.), (13, 1.)] {
                live_now(e, id, value);
            }
        }
        let mut energy = 0.;
        for _ in 0..500 {
            a.process(128);
            b.process(128);
            assert_eq!(a.out_l.map(f32::to_bits), b.out_l.map(f32::to_bits));
            assert_eq!(a.out_r.map(f32::to_bits), b.out_r.map(f32::to_bits));
            energy += a.out_l.iter().map(|x| x * x).sum::<f32>();
        }
        assert!(energy > 0.01);
    }
}

#[test]
fn return_eq_width_are_outside_feedback_and_delay_feed_uses_processed_signal() {
    // Disable delay-to-reverb to isolate both effects' internal feedback. On
    // returning tone controls to bypass, their tails must still be identical.
    let mut a = duck_fixture(1.);
    a.global(9, 0.);
    let mut b = duck_fixture(1.);
    b.global(9, 0.);
    for (id, value) in [
        (27, 12.),
        (29, -12.),
        (31, 0.),
        (32, 2.),
        (33, 0.3),
        (34, 1.7),
    ] {
        b.global(id, value);
    }
    let mut a = a.engine();
    let mut b = b.engine();
    a.play(0, 0);
    b.play(0, 0);
    for _ in 0..300 {
        a.process(128);
        b.process(128);
    }
    for e in [&mut a, &mut b] {
        e.stop();
        e.voices.clear();
        for (id, value) in [(27, 0.), (29, 0.), (31, 1.), (32, 1.), (33, 1.), (34, 1.)] {
            live_now(e, id, value);
        }
    }
    for _ in 0..300 {
        a.process(128);
        b.process(128);
        assert_eq!(a.out_l.map(f32::to_bits), b.out_l.map(f32::to_bits));
        assert_eq!(a.out_r.map(f32::to_bits), b.out_r.map(f32::to_bits));
    }
    // Hear only plate output fed from delay. Changing delay EQ must change it,
    // even with the delay return fader at zero and delay duck amount at one.
    let mut a = duck_fixture(1.);
    a.channel(1, 5, 0.);
    a.global(8, 0.);
    a.global(24, 1.);
    let mut b = duck_fixture(1.);
    b.channel(1, 5, 0.);
    b.global(8, 0.);
    b.global(24, 1.);
    b.global(27, 12.);
    let mut a = a.engine();
    let mut b = b.engine();
    a.play(0, 0);
    b.play(0, 0);
    advance(&mut a, 30000);
    advance(&mut b, 30000);
    let ea = tail_energy(&mut a);
    let eb = tail_energy(&mut b);
    assert!(ea > 1e-8 && (eb / ea - 1.).abs() > 0.001, "{ea}, {eb}");
}

#[test]
fn independent_return_amounts_only_duck_their_own_return() {
    for path in 0..2 {
        let mut energies = [0.; 3];
        for (mode, energy) in energies.iter_mut().enumerate() {
            let mut b = duck_fixture(1.);
            b.global(9, 0.);
            b.global(19, 1.); // Ignored in independent routing.
            b.global(8, if path == 0 { 1. } else { 0. });
            b.global(13, if path == 1 { 1. } else { 0. });
            if mode == 1 {
                b.global(24 + path, 1.);
            }
            if mode == 2 {
                b.global(25 - path, 1.);
            }
            let mut e = b.engine();
            e.play(0, 0);
            advance(&mut e, 30000);
            *energy = tail_energy(&mut e);
        }
        assert_eq!(energies[0].to_bits(), energies[2].to_bits());
        assert!(
            energies[1] < energies[0] * 0.99,
            "path {path}: {energies:?}"
        );
    }
}
