mod common;
use common::{advance, Blob};
use dubtracker_engine::{
    contract::{self as c, err, status as st},
    engine::Engine,
    params::{lane_value, Params},
    scheduler::Row,
    song::{lane_spec, Song, SongPoint},
};
fn at(e: &mut Engine, frame: u64) {
    assert!(e.frame <= frame);
    advance(e, (frame + 1 - e.frame) as usize);
}
fn ramp() -> Blob {
    let mut b = Blob::v8(1, &[0]);
    b.song_lanes(&[(0, 1, &[(0, 0), (4, 65534)])]);
    b
}
fn command(b: &mut Blob, row: usize, fx: [u8; 4]) {
    b.cell(
        0,
        row,
        0,
        [0, 0, 255, 0, 255, 0, 0, 0, fx[0], fx[1], fx[2], fx[3]],
    );
}
fn close(a: f32, b: f32) {
    assert!((a - b).abs() < 0.00002 * b.abs().max(1.), "{a} != {b}");
}
#[test]
fn frozen_v1_through_v7_and_empty_v8_are_bit_identical() {
    for version in 1..=7 {
        let dir = if version == 7 { "song-lanes" } else { "m9" };
        let bytes = std::fs::read(format!("tests/fixtures/{dir}/v{version}.dubt")).unwrap();
        let expected = std::fs::read(format!("tests/fixtures/{dir}/v{version}.f32le")).unwrap();
        let mut b = Blob {
            cells: if version == 7 { 6472 } else { 5448 },
            patterns: 3,
            bytes,
        };
        for promote in [false, true] {
            if promote {
                // Re-encode decoded legacy values before changing version.
                let old = b.engine();
                let song = &old.songs[old.active];
                for s in c::global::SPECS {
                    b.global(s.index, song.global[s.index]);
                }
                for ch in 0..b.bytes[12] as usize {
                    for s in c::channel::SPECS {
                        b.channel(ch, s.index, song.channels[ch][s.index]);
                    }
                }
                for slot in 1..=16 {
                    for i in 0..63 {
                        b.inst_param(slot, i, song.instruments[slot - 1].p[i]);
                    }
                }
                if version < 7 {
                    b.promote_v7();
                }
                b.song_lanes(&[]);
            }
            let mut e = b.engine();
            e.play(0, 0);
            for (block, pcm) in expected.as_chunks::<1024>().0.iter().enumerate() {
                e.process(128);
                for i in 0..128 {
                    for (side, v) in [e.out_l[i], e.out_r[i]].iter().enumerate() {
                        let offset = (i * 2 + side) * 4;
                        assert_eq!(
                            v.to_le_bytes(),
                            pcm[offset..offset + 4],
                            "v{version} promoted {promote} frame {}",
                            block * 128 + i
                        );
                    }
                }
            }
        }
    }
}
#[test]
fn all_suffix_rejections_are_transactional_and_reads_are_checked() {
    let mut good = ramp();
    good.song_lanes(&[(0, 1, &[(0, 0), (4, 65534)]), (258, 0, &[])]);
    let suffix = good.lane_offset(1, 0);
    let original = good.bytes.clone();
    let mut e = good.engine();
    e.play(0, 0);
    at(&mut e, 100);
    let before = e.params.global[0].seq;
    let mutations = [
        (suffix, 9),
        (suffix + 2, 1), // suffix cap/reserved
        (suffix + 4, 65535),
        (suffix + 4, 54),
        (suffix + 4, 768), // sentinel/none/invalid
        (suffix + 6, 2),
        (suffix + 7, 1),
        (suffix + 8, 4097),
        (suffix + 10, 1),
        (suffix + 12, 64),
        (suffix + 16, 0),
        (suffix + 16, 65535), // range/duplicate/range
        (suffix + 14, 65535),
        (suffix + 20, 0), // empty value/duplicate target
    ];
    for (offset, value) in mutations {
        good.bytes = original.clone();
        good.u16(offset, value);
        for mode in [0, 1] {
            assert_eq!(
                good.load(&mut e, mode, 99),
                err::BAD_LANE,
                "offset {offset} value {value}"
            );
            assert_eq!(e.status[st::APPLIED_REVISION], 1);
            assert_eq!(e.params.global[0].seq, before);
            assert_eq!(e.frame, 101);
        }
    }
    // Descending distinct positions, plus an enum with linear interpolation.
    for lanes in [vec![(0, 1, vec![(2, 0), (1, 1)])], vec![(1, 1, vec![])]] {
        let refs: Vec<_> = lanes
            .iter()
            .map(|(t, i, p)| (*t, *i, p.as_slice()))
            .collect();
        good.song_lanes(&refs);
        assert_eq!(good.load(&mut e, 0, 99), err::BAD_LANE);
    }
    // Every byte boundary of the variable suffix, including absent suffix.
    for length in suffix..original.len() {
        good.bytes = original[..length].to_vec();
        good.u32(8, length as u32);
        assert_eq!(good.load(&mut e, 0, 99), err::BAD_LENGTH, "length {length}");
    }
    for length in [0, 1, 63, suffix - 1] {
        good.bytes = original[..length].to_vec();
        assert_eq!(good.load(&mut e, 0, 99), err::BAD_LENGTH);
    }
    good.bytes = original.clone();
    good.bytes.push(0);
    good.u32(8, good.bytes.len() as u32);
    assert_eq!(good.load(&mut e, 0, 99), err::BAD_LENGTH);
    good.bytes = original;
    good.u32(8, good.bytes.len() as u32 - 1);
    assert_eq!(good.load(&mut e, 0, 99), err::BAD_LENGTH);
}
#[test]
fn every_target_and_interpolation_zero_points_and_scope_overlap() {
    let mut b = ramp();
    let mut song = Song::default();
    for target in (0..=1100).chain([65535]) {
        for interp in 0..=2 {
            b.song_lanes(&[(target, interp, &[])]);
            let allowed = lane_spec(target).is_some_and(|s| {
                s.since <= 8
                    && s.automation != c::Automation::None
                    && interp <= 1
                    && (interp == 0 || s.automation == c::Automation::Linear)
            });
            assert_eq!(
                song.decode(&b.bytes),
                if allowed { Ok(()) } else { Err(err::BAD_LANE) },
                "{target} {interp}"
            );
        }
    }
    b.lane(0, 0, 0, 1, &[(0, 65534)]);
    b.song_lanes(&[(0, 1, &[])]);
    assert_eq!(song.decode(&b.bytes), Ok(()));
    let mut e = b.engine();
    e.play(0, 0);
    e.process(1);
    assert_eq!(e.params.global[0].seq, 2.);
}
#[test]
fn maximum_blob_packed_storage_and_v8_legacy_v8_bank_reuse() {
    let b = Blob::maximum_v8();
    assert_eq!(b.bytes.len(), 991876);
    assert_eq!(std::mem::size_of::<SongPoint>(), 4);
    let mut e = b.engine();
    assert_eq!(
        e.songs
            .iter()
            .map(|s| s.song_points.len() * 4)
            .sum::<usize>(),
        262144
    );
    for version in 1..=7 {
        let mut old = Blob::v7(1, &[0]);
        if version < 7 {
            old = Blob::v6(1, &[0]);
            old.u16(4, version);
            if version == 1 {
                old.bytes.truncate(old.lane_offset(0, 0));
                old.u32(8, old.bytes.len() as u32);
            }
        }
        for blob in [&b, &b, &old, &old, &b] {
            assert_eq!(blob.load(&mut e, 0, 1), 0);
            let song = &e.songs[e.active];
            if blob.bytes[4] < 8 {
                assert!(song
                    .song_lanes
                    .iter()
                    .all(|l| l.target == 65535 && l.count == 0));
            } else {
                assert!(song.song_lanes[..8].iter().all(|l| l.count == 4096));
                assert_eq!(song.song_points(7)[4095].position, 8190);
            }
        }
    }
    let start = std::time::Instant::now();
    for _ in 0..100 {
        assert_eq!(b.load(&mut e, 0, 1), 0);
    }
    println!(
        "maximum v8 native copy+decode: {:.2} us; Row {} bytes; points {} bytes per bank",
        start.elapsed().as_secs_f64() * 1e4,
        std::mem::size_of::<Row>(),
        e.songs[0].song_points.len() * 4
    );
}
#[test]
fn frame_exact_segments_across_forward_and_repeated_pattern_boundaries() {
    for sr in [22050., 48000., 192000.] {
        let mut b = Blob::v8(2, &[0, 1, 0]);
        b.f32(20, 137.);
        b.f32(24, 0.31);
        b.song_lanes(&[
            (258, 1, &[(62, 0), (130, 65534)]),
            (257, 0, &[(62, 0), (65, 32767), (128, 65534)]),
        ]);
        let mut song = Song::default();
        song.decode(&b.bytes).unwrap();
        let mut params = Params::new(&song, sr);
        let mut start = 137.;
        for pos in 62..=131 {
            let row = Row::new(&song, sr, pos / 64, pos % 64, 0, start);
            assert_eq!(row.song_position, pos);
            params.begin_lanes(&row);
            let first = start.ceil() as u64;
            let end = (start + row.length).ceil() as u64;
            for frame in first..end {
                params.sample_lanes(&row, frame);
                let fraction = (frame - first) as f64 / (end - first) as f64;
                let n = (((pos - 62) as f64 + fraction) / 68.).min(1.) as f32;
                assert_eq!(
                    params.channel[0][2].seq.to_bits(),
                    lane_value(&c::channel::SPECS[2], n).to_bits()
                );
                assert_eq!(
                    params.channel[0][1].seq,
                    if pos < 65 {
                        -1.
                    } else if pos < 128 {
                        0.
                    } else {
                        1.
                    }
                );
            }
            start += row.length;
        }
    }
}
#[test]
fn no_chase_and_independent_scope_arming() {
    let mut b = ramp();
    b.lane(0, 0, 0, 1, &[(0, 65534), (3, 32767)]);
    let mut e = b.engine();
    e.play(0, 1);
    at(&mut e, 11999);
    assert!(e.params.global[0].seq.is_nan());
    at(&mut e, 12000);
    assert_eq!(e.params.global[0].seq, 1.); // pattern arms at 3
    at(&mut e, 18000);
    assert_eq!(e.params.global[0].seq, 1.); // song point at 4 is masked
    b.lane(0, 0, 65535, 0, &[]);
    b.load(&mut e, 0, 2);
    at(&mut e, 30000);
    assert_eq!(e.params.global[0].seq, 2.); // underlying song resumes
}
#[test]
fn pattern_masks_each_sample_then_song_resumes_at_boundary() {
    let mut b = Blob::v8(2, &[0, 1]);
    b.song_lanes(&[(0, 1, &[(62, 0), (66, 65534)])]);
    b.lane(0, 0, 0, 0, &[(62, 32767)]);
    let mut e = b.engine();
    e.play(0, 62);
    at(&mut e, 11999);
    assert_eq!(e.params.global[0].seq, 1.);
    at(&mut e, 15000);
    assert_eq!(e.params.global[0].seq, 1.25);
    e.set_live(0, 0.2);
    at(&mut e, 18000);
    assert_eq!(e.params.global[0].seq, 1.5);
    assert_eq!(e.params.global[0].target, 0.2);
    e.set_live(0, f32::NAN);
    assert_eq!(e.params.global[0].target, 1.5);
}
#[test]
fn set_commands_cancel_both_scopes_and_each_rearms_at_own_point() {
    let mut b = ramp();
    b.song_lanes(&[(2, 1, &[(0, 0), (3, 65534)])]);
    b.lane(0, 0, 2, 0, &[(0, 32767), (5, 0)]);
    command(&mut b, 1, [b'F', 20, b'F', 40]);
    b.cell(0, 1, 15, [0, 0, 255, 0, 255, 0, 0, 0, b'F', 60, b'F', 80]);
    let mut e = b.engine();
    e.play(0, 0);
    at(&mut e, 0);
    close(e.params.global[2].seq, 0.55);
    at(&mut e, 17999);
    close(e.params.global[2].seq, 1.1 * 80. / 255.);
    at(&mut e, 18000);
    close(e.params.global[2].seq, 1.1);
    at(&mut e, 30000);
    assert_eq!(e.params.global[2].seq, 0.);
}
#[test]
fn slides_cancel_both_scopes_and_either_explicit_cutoff_point_stops_slide() {
    for song_first in [false, true] {
        let mut b = ramp();
        b.song_lanes(&[(
            258,
            1,
            &[(0, 0), (if song_first { 2 } else { 3 }, 32767), (5, 65534)],
        )]);
        b.lane(
            0,
            0,
            258,
            1,
            &[(0, 0), (if song_first { 3 } else { 2 }, 65534)],
        );
        command(&mut b, 1, [b'L', 0x10, 0, 0]);
        let mut e = b.engine();
        e.play(0, 0);
        at(&mut e, 11999);
        assert_ne!(e.params.slides[0], 1.);
        at(&mut e, 12000);
        assert_eq!(e.params.slides[0], 1.);
        close(
            e.params.channel[0][2].seq,
            if song_first {
                (30f32 * 18000.).sqrt()
            } else {
                18000.
            },
        );
        at(&mut e, 18000);
        close(e.params.channel[0][2].seq, 18000.);
        // Same-row L follows both points and applies at tick zero.
        command(&mut b, 0, [b'L', 0x10, 0, 0]);
        b.load(&mut e, 1, 2);
        e.play(0, 0);
        e.process(1);
        close(e.params.channel[0][2].seq, 30. * 2f32.powf(1. / 48.));
        command(&mut b, 0, [b'L', 0x10, b'C', 0]);
        b.load(&mut e, 1, 3);
        e.play(0, 0);
        e.process(1);
        assert_eq!(e.params.slides[0], 1.);
        assert_eq!(e.params.channel[0][2].seq, 30.);
    }
}
#[test]
fn wrap_and_every_loop_transition_cancel_before_destination_points() {
    for looping in [false, true] {
        for destination_point in [false, true] {
            let mut b = Blob::v8(1, &[0, 0]);
            let mut points = vec![(65, 65534), (126, 0)];
            if destination_point {
                points.insert(0, (64, 32767));
                points.insert(0, (0, 32767));
            }
            b.song_lanes(&[(0, 1, &points)]);
            let mut e = b.engine();
            e.set_loop(looping);
            e.play(1, 126 % 64);
            at(&mut e, 11999);
            let held = e.params.global[0].seq;
            at(&mut e, 12000);
            assert_eq!(e.status[st::ORDER_INDEX], if looping { 1 } else { 0 });
            assert_eq!(
                e.params.global[0].seq,
                if destination_point { 1. } else { held }
            );
            at(&mut e, 15000);
            assert_eq!(
                e.params.global[0].seq,
                if destination_point && looping {
                    1.5
                } else if destination_point {
                    1.
                } else {
                    held
                }
            );
        }
    }
    // Loop back to a predecessor-containing segment must not chase, even at order > 0.
    let mut b = Blob::v8(1, &[0, 0]);
    b.song_lanes(&[(0, 1, &[(0, 0), (126, 65534)])]);
    let mut e = b.engine();
    e.set_loop(true);
    e.play(1, 62);
    at(&mut e, 15000);
    assert_eq!(e.params.global[0].seq, 2.);
}
#[test]
fn loop_toggles_only_affect_unscheduled_rows() {
    for initially_on in [false, true] {
        let mut b = Blob::v8(1, &[0, 0]);
        b.song_lanes(&[(0, 1, &[(62, 0), (66, 65534)])]);
        let mut e = b.engine();
        e.set_loop(initially_on);
        e.play(0, 62);
        at(&mut e, 6000); // row 0 is already scheduled
        e.set_loop(!initially_on);
        at(&mut e, 12000);
        assert_eq!(e.status[st::ORDER_INDEX], if initially_on { 0 } else { 1 });
        if initially_on {
            close(e.params.global[0].seq, 2. * 11999. / 24000.);
        } else {
            assert_eq!(e.params.global[0].seq, 1.);
        }
    }
}
#[test]
fn endpoint_edits_are_frozen_through_reused_banks_and_base_edits_disarm_both() {
    let mut b = ramp();
    let mut e = b.engine();
    e.play(0, 0);
    at(&mut e, 1000);
    for rev in 2..12 {
        b.song_lanes(&[(0, 1, &[(0, 65534), (4, 32767)])]);
        assert_eq!(b.load(&mut e, 0, rev), 0);
    }
    at(&mut e, 11999);
    close(e.params.global[0].seq, 2. * 11999. / 24000.);
    at(&mut e, 12000);
    assert_eq!(e.params.global[0].seq, 1.5);
    b.lane(0, 0, 0, 1, &[(0, 65534), (5, 0)]);
    b.global(0, 1.3);
    b.load(&mut e, 0, 12);
    at(&mut e, 23999);
    assert!(e.params.global[0].seq.is_nan());
    at(&mut e, 24000);
    assert_eq!(e.params.global[0].seq, 1.); // song re-arms, pattern continuation cannot mask
    at(&mut e, 30000);
    assert_eq!(e.params.global[0].seq, 0.);
}
#[test]
fn removal_retarget_emptying_and_compaction_keep_scope_target_identity() {
    for target in [None, Some(0), Some(2)] {
        let mut b = ramp();
        b.song_lanes(&[
            (0, 1, &[(0, 0), (4, 65534)]),
            (257, 1, &[(0, 0), (4, 65534)]),
        ]);
        let mut e = b.engine();
        e.play(0, 0);
        at(&mut e, 1000);
        let points = [(4, 65534)];
        let mut lanes = vec![(257, 1, &[(0, 0), (4, 65534)][..])];
        if let Some(t) = target {
            lanes.push((t, 1, if t == 0 { &[] } else { &points }));
        }
        b.song_lanes(&lanes);
        b.load(&mut e, 0, 2);
        at(&mut e, 11999);
        let held = e.params.global[0].seq;
        at(&mut e, 18000);
        assert_eq!(e.params.global[0].seq, held);
        assert_eq!(e.params.channel[0][1].seq, 0.5);
        at(&mut e, 24000);
        assert_eq!(e.params.global[0].seq, held);
        assert_eq!(e.params.channel[0][1].seq, 1.);
        if target == Some(2) {
            close(e.params.global[2].seq, 1.1);
        }
    }
    // Disarmed state also follows its target through a slot swap.
    let mut b = ramp();
    b.song_lanes(&[
        (0, 1, &[(0, 0), (4, 65534)]),
        (257, 1, &[(0, 0), (4, 65534)]),
    ]);
    command(&mut b, 1, [b'P', 128, 0, 0]);
    let mut e = b.engine();
    e.play(0, 0);
    at(&mut e, 6000);
    b.song_lanes(&[
        (257, 1, &[(0, 0), (4, 65534)]),
        (0, 1, &[(0, 0), (4, 65534)]),
    ]);
    b.load(&mut e, 0, 2);
    at(&mut e, 23999);
    assert_eq!(e.params.channel[0][1].seq, 0.);
    close(e.params.global[0].seq, 2. * 23999. / 24000.);
    at(&mut e, 24000);
    assert_eq!(e.params.channel[0][1].seq, 1.);
}
#[test]
fn stop_panic_play_replace_and_failed_load_lifetimes() {
    let b = ramp();
    let mut a = b.engine();
    let mut z = b.engine();
    a.play(0, 0);
    z.play(0, 0);
    advance(&mut a, 1000);
    advance(&mut z, 1000);
    let mut bad = ramp();
    bad.song_lanes(&[(65535, 0, &[])]);
    for mode in [0, 1] {
        assert_eq!(bad.load(&mut a, mode, 99), err::BAD_LANE);
        for _ in 0..20 {
            a.process(128);
            z.process(128);
            assert_eq!(a.out_l, z.out_l);
            assert_eq!(a.params.global[0].seq, z.params.global[0].seq);
        }
    }
    for panic in [false, true] {
        if panic {
            a.panic();
        } else {
            a.stop();
        }
        let held = a.params.global[0].seq;
        advance(&mut a, 2000);
        assert_eq!(a.params.global[0].seq.to_bits(), held.to_bits());
        a.set_live(0, 1.7);
        a.play(0, 2);
        a.process(1);
        assert!(a.params.global[0].seq.is_nan());
        assert_eq!(a.params.global[0].target, 1.7);
    }
    b.load(&mut a, 1, 2);
    assert!(a.params.global[0].seq.is_nan());
    assert!(a.params.global[0].live.is_nan());
    assert_eq!(a.status[st::PLAYING], 0);
}
fn partition_render(sr: f32, block: usize, order: usize) -> Vec<u32> {
    let mut b = Blob::v8(2, &[0, 1, 0]);
    b.f32(20, 240.);
    b.f32(24, 0.31);
    b.song_lanes(&[
        (258, 1, &[(62, 0), (126, 32767), (132, 65534)]),
        (0, 0, &[(62, 32767), (126, 20000), (129, 65534)]),
    ]);
    for p in 0..2 {
        for row in [0, 2, 62] {
            b.note(p, row, 0, 48, 5);
        }
    }
    let mut e = Engine::new(sr);
    b.load(&mut e, 1, 1);
    e.play(order, 62);
    let mut pcm = Vec::new();
    for event in 0..4 {
        let end = ((event + 1) as f32 * sr * 0.1) as u64;
        while e.frame < end {
            let n = block.min((end - e.frame) as usize);
            e.process(n);
            for i in 0..n {
                pcm.extend([e.out_l[i].to_bits(), e.out_r[i].to_bits()]);
            }
        }
        if event == 0 {
            b.song_lanes(&[
                (258, 1, &[(62, 0), (126, 40000), (132, 65534)]),
                (0, 0, &[(62, 32767), (126, 20000), (129, 65534)]),
            ]);
            b.load(&mut e, 0, 2);
        }
        e.set_live(258, if event == 1 { 2000. } else { f32::NAN });
    }
    assert!(pcm.iter().any(|&v| f32::from_bits(v).abs() > 0.001));
    pcm
}
#[test]
fn exact_pcm_partitions_1_37_128_at_three_rates_across_both_occurrences() {
    for sr in [22050., 48000., 192000.] {
        for order in [0, 1] {
            let reference = partition_render(sr, 128, order);
            for block in [1, 37] {
                assert_eq!(reference, partition_render(sr, block, order));
            }
        }
    }
}

#[test]
fn full_table_segment_lookup_covers_every_song_position_and_last_position() {
    let mut b = Blob::maximum_v8();
    let last = b.bytes.len() - 4;
    b.u16(last, 8191); // Inclusive legal maximum, still strictly ordered.
    let mut song = Song::default();
    song.decode(&b.bytes).unwrap();
    for position in 0..8192 {
        let row = Row::new(&song, 48000., position / 64, position % 64, 0, 0.);
        for (i, lane) in row.song_lanes[..8].iter().enumerate() {
            let before = if i == 7 && position == 8190 {
                8188
            } else if position == 8191 && i == 7 {
                8191
            } else {
                position / 2 * 2
            };
            let after = if i == 7 && before == 8188 {
                8191
            } else {
                (before + 2).min(if i == 7 { 8191 } else { 8190 })
            };
            assert_eq!(lane.start_row, before);
            assert_eq!(lane.end_row, after);
            assert_eq!(lane.explicit, position == before);
            assert!(lane.has_value);
        }
    }
}
