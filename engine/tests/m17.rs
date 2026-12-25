mod common;
mod m14_common;
mod m16_common;
use dubtracker_engine::{contract as c, song::Song};

#[test]
fn versions_and_reserved_slots() {
    assert_eq!(c::BLOB_VERSION, 19);
    assert_eq!(c::blob::ACCEPTED_VERSIONS, &(1..=19).collect::<Vec<_>>());
    assert_eq!((c::ABI_VERSION, c::STATUS_VERSION), (6, 7));
    for version in 1u16..=16 {
        let mut bytes = if version <= 11 {
            std::fs::read(format!("tests/fixtures/m13/v{version}.dubt")).unwrap()
        } else if version == 12 {
            std::fs::read("tests/fixtures/m14/v12-kick-tail.dubt").unwrap()
        } else if version <= 14 {
            std::fs::read("tests/fixtures/m15/deep-station.dubt").unwrap()
        } else {
            m16_common::Blob::new(16, 1, &[0]).bytes
        };
        bytes[4..6].copy_from_slice(&version.to_le_bytes());
        let inst = if version < 7 { 1344 } else { 2368 };
        bytes[inst..inst + 256].fill(0);
        bytes[inst..inst + 4].copy_from_slice(&3u32.to_le_bytes());
        for p in c::inst_rim::SPECS {
            if p.since <= version {
                bytes[inst + 4 + p.index * 4..inst + 8 + p.index * 4]
                    .copy_from_slice(&p.default.to_le_bytes());
            }
        }
        for value in [f32::NAN, f32::INFINITY, -1., 0., 0.3, 0.707, 1., 8., 9.] {
            // Early versions physically have sixteen parameter slots per channel, so eqQ
            // bytes belong to the following channel and cannot be poisoned.
            if version >= 7 {
                bytes[320 + 25 * 4..324 + 25 * 4].copy_from_slice(&value.to_le_bytes());
            }
            bytes[inst + 4 + 15 * 4..inst + 8 + 15 * 4].copy_from_slice(&value.to_le_bytes());
            let mut s = Song::default();
            let result = s.decode(&bytes);
            if version < 16 {
                assert_eq!(result, Ok(()), "v{version}: {value}");
                assert_eq!(s.channels[0][25], 0.707);
                assert_eq!(s.instruments[0].p[15], 0.);
            } else if value.is_finite() && (0.3..=1.).contains(&value) {
                assert_eq!(result, Ok(()));
                assert_eq!(s.channels[0][25], value);
                assert_eq!(s.instruments[0].p[15], value);
            } else {
                assert!(result.is_err(), "{value}");
            }
        }
    }
}

#[test]
fn chord_15_is_versioned_and_all_voicings_fit_six_members() {
    use dubtracker_engine::scheduler::chord_notes;
    let mut b = m16_common::Blob::new(16, 1, &[0]);
    b.cell(0, 0, 0, [52, 5, 64, 0x2f, 255, 0, 0, 0, 0, 0, 0, 0]);
    assert!(Song::default().decode(&b.bytes).is_err());
    b.u16(4, 16);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(1);
    assert_eq!(e.voices.count(), 6);
    assert_eq!(chord_notes(52, 0x2f), ([59, 62, 64, 66, 67, 71], 6));
    for bits in (0..=240).step_by(16) {
        let (notes, n) = chord_notes(52, bits | 15);
        assert_eq!(n, 6);
        assert!(notes.windows(2).all(|w| w[0] <= w[1]));
    }
}

#[test]
fn eq_q_live_smoothing_and_automation_reach_channel_filter() {
    let mut b = m16_common::Blob::new(64, 1, &[0]);
    b.u16(4, 16);
    b.channel(63, c::channel::EQ_DB, -9.);
    b.channel(63, c::channel::EQ_HZ, 933.);
    b.lanes(&[vec![(m16_common::id(63, 25), 0, vec![(0, 65534)])]], &[]);
    let mut e = b.engine();
    e.play(0, 0);
    e.process(128);
    let p = &e.params.channel[63][25];
    assert_eq!(p.target, 8.);
    assert!(p.value > 0.707 && p.value < 8.);
    e.set_live(m16_common::id(63, 25) as u32, 4.);
    for _ in 0..100 {
        e.process(128);
    }
    assert!((e.params.channel[63][25].value - 4.).abs() < 0.001);
}

#[test]
fn v16_parameter_bounds_are_independent() {
    for (q, decay) in [(0.3, 0.), (8., 1.), (0.707, 0.), (4., 0.07962066)] {
        let mut b = m16_common::Blob::new(16, 1, &[0]);
        b.u16(4, 16);
        b.channel(0, 25, q);
        b.f32(b.instruments + 2 * 256 + 4 + 15 * 4, decay);
        let e = b.engine();
        assert_eq!(e.songs[e.active].channels[0][25], q);
        assert_eq!(e.songs[e.active].instruments[2].p[15], decay);
        for value in [f32::NAN, f32::INFINITY, -1., 9.] {
            let mut bad = b.bytes.clone();
            bad[320 + 25 * 4..324 + 25 * 4].copy_from_slice(&value.to_le_bytes());
            assert!(Song::default().decode(&bad).is_err());
            let mut bad = b.bytes.clone();
            let off = b.instruments + 2 * 256 + 4 + 15 * 4;
            bad[off..off + 4].copy_from_slice(&value.to_le_bytes());
            assert!(Song::default().decode(&bad).is_err());
        }
    }
}
