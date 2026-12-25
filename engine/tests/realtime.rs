mod common;
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
thread_local! {static TRACK:Cell<bool>=const{Cell::new(false)};static ALLOCS:Cell<usize>=const{Cell::new(0)};}
struct Counting;
fn count() {
    TRACK.with(|t| {
        if t.get() {
            ALLOCS.with(|a| a.set(a.get() + 1));
        }
    });
}
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        count();
        System.alloc(l)
    }
    unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 {
        count();
        System.alloc_zeroed(l)
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, n: usize) -> *mut u8 {
        count();
        System.realloc(p, l, n)
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l)
    }
}
#[global_allocator]
static ALLOCATOR: Counting = Counting;
#[test]
fn plate_warm_copies_and_fade_reversals_never_allocate() {
    use dubtracker_engine::engine::Engine;
    let mut b = common::dense_lanes();
    common::enable_mix(&mut b);
    for sr in [22050f32, 48000., 192000.] {
        let mut e = Engine::try_new(sr, 0).unwrap();
        assert_eq!(b.load(&mut e, 1, 1), 0);
        let steps = (sr * 0.02).ceil() as usize;
        ALLOCS.set(0);
        TRACK.set(true);
        e.play(0, 0);
        for (model, frames) in [
            (0., steps * 3),
            (1., steps * 3),
            (0., steps / 2),
            (1., steps * 2),
            (0., steps * 3),
        ] {
            e.set_live(35, model);
            let mut remaining = frames;
            while remaining > 0 {
                let n = remaining.min(128);
                e.process(n);
                remaining -= n;
            }
        }
        TRACK.set(false);
        assert_eq!(ALLOCS.get(), 0);
    }
}

#[test]
fn no_allocations_after_init() {
    let mut b = common::dense_lanes();
    common::enable_mix(&mut b);
    let mut edited = common::dense_lanes();
    common::enable_mix(&mut edited);
    edited.lane(0, 0, 258, 1, &[(0, 32767), (31, 65534), (63, 0)]);
    for blob in [&mut b, &mut edited] {
        for (id, value) in [(18, 1.), (19, 48.), (20, 10.), (21, 2.)] {
            blob.inst_param(5, id, value);
        }
    }
    let v1 = common::dense();
    let mut e = b.engine();
    let ptrs = (
        e.upload.as_ptr(),
        e.out_l.as_ptr(),
        e.out_r.as_ptr(),
        e.status.as_ptr(),
    );
    TRACK.with(|t| t.set(true));
    e.play(0, 0);
    for i in 0..400 {
        e.process(128);
        if i % 100 == 0 {
            let blob = if i % 200 == 0 { &edited } else { &b };
            assert_eq!(blob.load(&mut e, 0, i), 0);
            e.set_live(260, 0.8);
            e.set_live(263, (i / 100 % 2) as f32);
            e.set_live(20, (i / 100 % 2) as f32);
            e.set_live(22, 0.5);
            for id in 24..=40 {
                e.set_live(id, (i % 7) as f32);
            }
            for ch in 0..8 {
                for id in 14..=19 {
                    e.set_live(256 + ch * 32 + id, (i % 7) as f32);
                }
            }
            e.set_live(35, (i / 100 % 2) as f32);
            e.preview_on(3, 36, 4, 0, 64);
            e.preview_off(3);
            e.preview_on(7, 60, 6, 0, 64);
            e.preview_on(7, 60, 6, 0, 32);
            e.ack();
        }
    }
    assert_eq!(v1.load(&mut e, 0, 900), 0);
    e.process(128);
    assert_eq!(v1.load(&mut e, 0, 901), 0);
    e.process(128);
    e.panic();
    b.load(&mut e, 1, 999);
    TRACK.with(|t| t.set(false));
    assert_eq!(ALLOCS.with(Cell::get), 0);
    assert_eq!(
        ptrs,
        (
            e.upload.as_ptr(),
            e.out_l.as_ptr(),
            e.out_r.as_ptr(),
            e.status.as_ptr()
        )
    );
}

#[test]
fn sampler_success_errors_render_detach_and_nonfinite_paths_never_allocate() {
    use dubtracker_engine::{
        contract::{err, inst_sampler as p},
        engine::Engine,
    };
    let mut b = common::dense_lanes();
    b.instrument(1, 7);
    b.inst_param(1, p::LOOP, 1.);
    b.inst_param(1, p::RELEASE, 8.);
    let mut e = Engine::try_new(48000., 16384).unwrap();
    b.load(&mut e, 1, 1);
    let pool = e.samples.as_ptr();
    let upload = e.upload.as_ptr();
    let capacity = e.samples.capacity();
    ALLOCS.set(0);
    TRACK.set(true);
    assert_eq!(e.sample_alloc(0, 4096, 2, 48000.), 0);
    e.upload[..16384].fill(0);
    e.upload[16380..16384].copy_from_slice(&f32::NAN.to_le_bytes());
    assert_eq!(e.sample_write(0, 0, 4096), err::NON_FINITE_SAMPLE);
    e.upload[..16384].fill(0);
    assert_eq!(e.sample_write(0, 0, 4096), 0);
    assert_eq!(e.sample_write(0, 4096, 4096), 0);
    assert_eq!(e.sample_commit(0), 0);
    for i in 0..200 {
        e.preview_on(i % 8, 60, 1, 0, 64);
        e.process(1);
    }
    assert_eq!(e.voices.tail_count(), 32);
    assert_eq!(e.sample_alloc(0, 20000, 1, 48000.), err::SAMPLE_POOL_FULL);
    assert_eq!(e.sample_free(0), 0);
    assert_eq!(e.voices.count(), 0);
    assert_eq!(e.voices.tail_count(), 0);
    assert_eq!(e.sample_alloc(63, 4096, 1, 48000.), 0);
    assert_eq!(e.sample_write(63, 0, 4096), 0);
    assert_eq!(e.sample_commit(63), 0);
    assert_eq!(b.load(&mut e, 0, 2), 0);
    e.process(128);
    e.stop();
    e.panic();
    e.ack();
    assert_eq!(b.load(&mut e, 1, 3), 0);
    TRACK.set(false);
    assert_eq!(ALLOCS.get(), 0);
    assert_eq!(e.samples.as_ptr(), pool);
    assert_eq!(e.samples.capacity(), capacity);
    assert_eq!(e.upload.as_ptr(), upload);
}

#[test]
fn limiter_replaces_edits_live_changes_and_panic_never_allocate() {
    use dubtracker_engine::engine::Engine;
    let mut on = common::dense_lanes();
    common::enable_mix(&mut on);
    on.global(46, 1.);
    on.lane(0, 0, 47, 1, &[(0, 0), (1, 65534)]);
    on.lane(0, 1, 48, 1, &[(0, 0), (1, 65534)]);
    let mut off = common::dense_lanes();
    common::enable_mix(&mut off);
    for sr in [22050., 48000., 192000.] {
        let mut e = Engine::new(sr);
        ALLOCS.set(0);
        TRACK.set(true);
        for mode in [1, 0, 1] {
            for b in [&on, &off, &on] {
                assert_eq!(b.load(&mut e, mode, 1), 0);
                e.play(0, 0);
                for i in 0..100 {
                    e.set_live(46, (i % 2) as f32);
                    e.set_live(47, if i % 2 == 0 { -6. } else { 0. });
                    e.set_live(48, if i % 2 == 0 { 20. } else { 500. });
                    e.process(128);
                    e.ack();
                }
                e.stop();
                e.panic();
            }
        }
        TRACK.set(false);
        assert_eq!(ALLOCS.get(), 0);
    }
}

#[test]
fn shaped_noise_edits_models_steals_and_resets_never_allocate() {
    use dubtracker_engine::engine::Engine;
    let mut blobs = [common::Blob::v3(1, &[0]), common::Blob::v3(1, &[0])];
    for (i, b) in blobs.iter_mut().enumerate() {
        b.inst_param(6, 13, i as f32);
        b.inst_param(6, 17, 1.);
        b.inst_param(6, 18, 2.);
        b.inst_param(6, 19, 100.);
        b.inst_param(6, 20, 20.);
    }
    for sr in [22050., 44100., 48000., 192000.] {
        let mut e = Engine::new(sr);
        ALLOCS.set(0);
        TRACK.set(true);
        for step in 0..8 {
            assert_eq!(
                blobs[step % 2].load(&mut e, if step == 0 { 1 } else { 0 }, step as u32),
                0
            );
            for i in 0..160 {
                e.preview_off(i % 8);
                e.preview_on(i % 8, 60, 6, 0, 64);
                e.process(1);
            }
            assert_eq!(e.voices.count(), 32);
            assert_eq!(e.voices.tail_count(), 32);
            e.set_live(35, (step % 2) as f32);
            e.process(127);
            e.ack();
        }
        e.stop();
        e.panic();
        assert_eq!(blobs[1].load(&mut e, 1, 99), 0);
        TRACK.set(false);
        assert_eq!(ALLOCS.get(), 0);
    }
}

#[test]
fn delay_taps_lanes_queued_fades_glides_and_reset_never_allocate() {
    use dubtracker_engine::engine::Engine;
    let mut b = common::Blob::v4(1, &[0]);
    for (lane, id) in (41..=45).enumerate() {
        b.lane(
            0,
            lane,
            id,
            if id == 41 || id == 43 { 0 } else { 1 },
            &[(0, 0), (1, 65534), (2, 10000), (3, 65534)],
        );
    }
    for sr in [22050., 44100., 48000., 192000.] {
        let mut e = Engine::new(sr);
        ALLOCS.set(0);
        TRACK.set(true);
        for mode in [1, 0, 1] {
            assert_eq!(b.load(&mut e, mode, 1), 0);
            e.play(0, 0);
            for step in 0..400 {
                e.set_live(41, (step % 8) as f32);
                e.set_live(43, ((step + 3) % 8) as f32);
                e.set_live(42, 0.7);
                e.set_live(44, 0.8);
                e.set_live(45, (step % 3) as f32 * 0.5);
                e.set_live(21, (step / 23 % 2) as f32);
                e.set_live(263, (step / 7 % 2) as f32);
                e.process(128);
            }
            e.panic();
        }
        TRACK.set(false);
        assert_eq!(ALLOCS.get(), 0);
    }
}

#[test]
fn glue_lanes_live_ramps_edits_replaces_and_panic_never_allocate() {
    use dubtracker_engine::{contract as c, engine::Engine};
    let mut b = common::Blob::v5(1, &[0]);
    b.global(49, 1.);
    for (lane, id) in [50, 51, 52, 53, 55].into_iter().enumerate() {
        b.lane(0, lane, id, 1, &[(0, 0), (1, 65534), (2, 0)]);
    }
    for sr in [22050., 48000., 192000.] {
        let mut e = Engine::new(sr);
        ALLOCS.set(0);
        TRACK.set(true);
        for mode in [1, 0, 1] {
            assert_eq!(b.load(&mut e, mode, 1), 0);
            e.play(0, 0);
            for step in 0..200 {
                e.preview_on(step % 8, 48, 5, 3, 64);
                for s in c::global::SPECS.iter().filter(|s| s.since == 5) {
                    e.set_live(s.index as u32, if step % 2 == 0 { s.min } else { s.max });
                }
                e.process(128);
                if step % 7 == 0 {
                    assert_eq!(b.load(&mut e, 0, 2), 0);
                }
            }
            e.panic();
        }
        TRACK.set(false);
        assert_eq!(ALLOCS.get(), 0);
    }
}

#[test]
fn oversampling_all_stages_moving_zero_silent_edits_and_resets_never_allocate() {
    use dubtracker_engine::engine::Engine;
    let mut b = common::dense_lanes();
    common::enable_mix(&mut b);
    b.u16(4, 6);
    b.global(54, 1.);
    b.global(46, 1.);
    for sr in [22050., 48000., 192000.] {
        let mut e = Engine::new(sr);
        ALLOCS.set(0);
        TRACK.set(true);
        for mode in [1, 0, 1] {
            assert_eq!(b.load(&mut e, mode, 1), 0);
            e.play(0, 0);
            for i in 0..100 {
                e.set_live(20, (i % 2) as f32);
                for ch in 0..8 {
                    e.set_live(269 + ch * 32, (i % 2) as f32);
                }
                e.set_live(54, (i % 2) as f32);
                e.process(128);
                e.ack();
                if i % 7 == 0 {
                    assert_eq!(b.load(&mut e, 0, 2), 0);
                }
            }
            e.panic();
            for _ in 0..100 {
                e.process(128);
            }
        }
        TRACK.set(false);
        assert_eq!(ALLOCS.get(), 0);
    }
}

#[test]
fn sixteen_channels_reused_legacy_banks_and_sample_operations_never_allocate() {
    use dubtracker_engine::{contract as c, engine::Engine};
    let mut b = common::Blob::v7(64, &[63; 128]);
    for ch in 0..16 {
        b.note(63, 0, ch, 60, 5);
    }
    let old = common::Blob::v6(1, &[0]);
    let mut e = Engine::try_new(48000., 4096).unwrap();
    ALLOCS.set(0);
    TRACK.set(true);
    for (revision, blob) in [&b, &b, &old, &old, &b].iter().enumerate() {
        assert_eq!(blob.load(&mut e, 1, revision as u32), 0);
        e.play(0, 0);
        for ch in 0..16 {
            e.set_live(256 + ch * 32 + 13, 0.7);
            e.preview_on(ch, 60, 6, 0, 64);
        }
        e.process(128);
        e.ack();
        assert_eq!(e.sample_alloc(63, 1024, 1, 48000.), 0);
        e.upload[..4096].fill(0);
        assert_eq!(e.sample_write(63, 0, 1024), 0);
        assert_eq!(e.sample_commit(63), 0);
        assert_eq!(e.sample_free(63), 0);
    }
    assert_eq!(e.load(c::UPLOAD_CAPACITY + 1, 1, 99), c::err::BAD_LENGTH);
    e.panic();
    TRACK.set(false);
    assert_eq!(ALLOCS.get(), 0);
}

#[test]
fn full_song_tables_load_render_edits_reuse_and_reset_never_allocate() {
    use dubtracker_engine::engine::Engine;
    let b = common::Blob::maximum_v8();
    let mut edited = common::Blob::maximum_v8();
    edited.global(0, 0.7);
    let old = common::Blob::v7(1, &[0]);
    for sr in [22050., 48000., 192000.] {
        let mut e = Engine::new(sr);
        let points = [
            e.songs[0].song_points.as_ptr(),
            e.songs[1].song_points.as_ptr(),
        ];
        ALLOCS.set(0);
        TRACK.set(true);
        for mode in [1, 0, 1] {
            for blob in [&b, &edited, &old, &old, &b] {
                assert_eq!(blob.load(&mut e, mode, 1), 0);
                e.play(0, 0);
                for i in 0..64 {
                    e.set_live(258, if i % 2 == 0 { 1000. } else { f32::NAN });
                    e.process(128);
                }
                e.set_loop(true);
                e.play(127, 62);
                common::advance(&mut e, (sr * 0.3) as usize);
                e.stop();
                e.panic();
                e.ack();
            }
        }
        TRACK.set(false);
        assert_eq!(ALLOCS.get(), 0);
        assert_eq!(
            points,
            [
                e.songs[0].song_points.as_ptr(),
                e.songs[1].song_points.as_ptr()
            ]
        );
    }
}

#[test]
fn chase_preparation_launch_restarts_and_cancellation_never_allocate() {
    let b = common::Blob::maximum_v8();
    let mut edit = common::Blob::v8(1, &[0; 128]);
    edit.cell(0, 0, 15, [60, 5, 48, 0, 255, 0, 0, 0, b'C', 80, b'L', 0x10]);
    let mut e = b.engine();
    ALLOCS.set(0);
    TRACK.set(true);
    for i in 0..3 {
        e.play_chased(127, 63, i);
        e.process(128);
        assert_eq!(edit.load(&mut e, 0, i), 0);
        e.set_live(738, 3000.);
        for _ in 0..33 {
            e.process(128);
        }
        e.ack();
        e.play_chased(0, 0, i);
        e.process(128);
        e.stop();
        e.play_chased(0, 0, i);
        e.panic();
        assert_eq!(b.load(&mut e, 1, i), 0);
    }
    TRACK.set(false);
    assert_eq!(ALLOCS.get(), 0);
}

#[test]
fn preroll_dsp_edits_uploads_launch_and_every_cancel_never_allocate() {
    use dubtracker_engine::{contract::status as st, engine::Engine};
    let mut b = common::Blob::v8(1, &[0; 128]);
    for ch in 0..16 {
        b.note(0, 48, ch, 48, (ch % 6 + 1) as u8);
        b.channel(ch, 4, 0.7);
        b.channel(ch, 5, 0.7);
    }
    for id in [46, 49, 54] {
        b.global(id, 1.);
    }
    for sr in [48000., 96000.] {
        let mut e = Engine::try_new(sr, 1024).unwrap();
        let pointers = (
            e.upload.as_ptr(),
            e.samples.as_ptr(),
            e.out_l.as_ptr(),
            e.status.as_ptr(),
        );
        ALLOCS.set(0);
        TRACK.set(true);
        assert_eq!(b.load(&mut e, 1, 1), 0);
        for action in 0..5 {
            e.play_chased_preroll(127, 63, action, 16);
            for _ in 0..40 {
                e.process(128);
            }
            assert_eq!(b.load(&mut e, 0, 2), 0);
            e.set_live(738, 4321.);
            e.sample_alloc(0, 1024, 1, sr);
            e.upload[..4096].fill(0);
            e.sample_write(0, 0, 1024);
            e.sample_commit(0);
            e.sample_free(0);
            for _ in 0..40 {
                e.process(128);
            }
            match action {
                0 => e.stop(),
                1 => e.panic(),
                2 => e.play(0, 0),
                3 => {
                    e.play_chased_preroll(0, 63, 9, 32);
                }
                _ => {
                    assert_eq!(b.load(&mut e, 1, 3), 0);
                }
            }
        }
        e.play_chased_preroll(0, 63, 10, 16);
        while e.status[st::CHASE_STATE] == 1 {
            e.process(128);
            e.ack();
        }
        e.process(128);
        e.panic();
        TRACK.set(false);
        assert_eq!(ALLOCS.get(), 0);
        assert_eq!(
            pointers,
            (
                e.upload.as_ptr(),
                e.samples.as_ptr(),
                e.out_l.as_ptr(),
                e.status.as_ptr()
            )
        );
    }
}

#[test]
fn m10_modulation_slides_steal_tails_and_preroll_never_allocate() {
    let mut b = common::Blob::v8(2, &[0, 1]);
    b.u16(4, 9);
    b.inst_param(5, 22, 12.);
    b.inst_param(5, 23, -12.);
    b.inst_param(5, 24, 0.09);
    b.inst_param(5, 25, 0.012);
    b.inst_param(4, 12, -5.);
    b.inst_param(3, 12, 1.);
    for ch in 0..16 {
        b.channel(ch, 20, (ch % 8 + 1) as f32);
        b.channel(ch, 11, if ch % 2 == 0 { 4. } else { 5. });
        b.channel(ch, 10, 0.8);
        b.channel(ch, 12, 2.);
    }
    for p in 0..2 {
        for r in 0..64 {
            for ch in 0..16 {
                b.cell(p, r, ch, [60, 5, 32, 3, 255, 0, 0, 0, b'N', 2, b'X', 0x11]);
            }
        }
    }
    let mut e = b.engine();
    ALLOCS.set(0);
    TRACK.set(true);
    e.play(0, 0);
    for i in 0..200 {
        e.preview_on(i % 16, 60, 5, 3, 32);
        e.process(1);
    }
    assert_eq!(e.voices.count(), 32);
    assert_eq!(e.voices.tail_count(), 32);
    for _ in 0..200 {
        e.process(128);
    }
    e.stop();
    assert_eq!(e.play_chased_preroll(1, 0, 99, 16), 0);
    while e.status[88] == 1 {
        e.process(128);
    }
    assert_eq!(b.load(&mut e, 0, 2), 0);
    e.process(128);
    e.panic();
    TRACK.set(false);
    assert_eq!(ALLOCS.get(), 0);
}

#[test]
fn membrane_triggers_edits_steals_and_preroll_do_not_allocate() {
    use dubtracker_engine::{engine::Engine, song::Instrument};
    let mut b = common::Blob::v8(1, &[0]);
    b.u16(4, 10);
    b.u32(2368 + 7 * 256, 8);
    let inst = Instrument::new(8);
    for i in 0..63 {
        b.inst_param(8, i, inst.p[i]);
    }
    let mut e = Engine::new(48000.);
    assert_eq!(b.load(&mut e, 1, 1), 0);
    ALLOCS.set(0);
    TRACK.set(true);
    e.play(0, 0);
    for i in 0..512 {
        e.preview_on(i % 16, 48, 8, 3, 64);
        e.process(1);
        if i % 32 == 0 {
            assert_eq!(b.load(&mut e, 0, i), 0);
            e.set_live(277, 0.25);
        }
    }
    e.play_chased_preroll(0, 16, 1, 16);
    for _ in 0..600 {
        e.process(128);
    }
    TRACK.set(false);
    assert_eq!(ALLOCS.get(), 0);
}

#[test]
fn m12_metadata_restoration_restart_and_preroll_never_allocate() {
    let mut b = common::Blob::v8(2, &[0, 1, 0]);
    b.u16(4, 11);
    b.global(56, 1.);
    b.inst_param(5, 3, 1.);
    b.inst_param(5, 35, 1.);
    for p in 0..2 {
        for row in 0..64 {
            for ch in 0..16 {
                b.cell(
                    p,
                    row,
                    ch,
                    [60, 5, 64, 4, 255, 0, 0, 0, b'X', 255, b'G', 255],
                );
            }
        }
    }
    let mut e = b.engine();
    ALLOCS.set(0);
    TRACK.set(true);
    for preroll in [0, 16] {
        e.play_chased_preroll(2, 1, 1, preroll);
        for i in 0..500 {
            e.process(128);
            if i == 2 {
                b.load(&mut e, 0, 2);
            }
        }
        e.stop();
    }
    TRACK.set(false);
    assert_eq!(ALLOCS.get(), 0);
}

#[path = "m14_common/mod.rs"]
mod m14_common;
#[test]
fn m14_full_lanes_width_knock_load_chase_and_edits_never_allocate() {
    use dubtracker_engine::{contract as c, song::lane_spec};
    let targets: Vec<_> = (0..768)
        .filter(|&id| {
            lane_spec(id).is_some_and(|s| s.since <= 13 && s.automation == c::Automation::Linear)
        })
        .collect();
    let patterns = (0..64)
        .map(|_| {
            (0..64)
                .map(|i| (targets[i + 64], 1, vec![(0, 1000), (63, 50000)]))
                .collect()
        })
        .collect::<Vec<_>>();
    let songs = (0..64)
        .map(|i| (targets[i], 1, (0..512).map(|j| (j * 16, 12345)).collect()))
        .collect::<Vec<_>>();
    let mut b = m14_common::encode(common::Blob::v8(64, &[0; 128]), &patterns, &songs);
    for ch in 0..16 {
        b.channel(ch, 22, 1.);
    }
    b.inst_param(1, 18, 0.305);
    let mut e = dubtracker_engine::engine::Engine::new(48000.);
    ALLOCS.set(0);
    TRACK.set(true);
    assert_eq!(b.load(&mut e, 1, 1), 0);
    e.play(0, 0);
    for i in 0..400 {
        e.preview_on(i % 16, 36, 1, 0, 64);
        e.set_live(280 + 32 * (i % 16), if i % 2 == 0 { 1. } else { 30. });
        e.process(128);
    }
    assert_eq!(e.play_chased_preroll(127, 63, 1, 16), 0);
    for i in 0..80 {
        e.process(128);
        if i == 35 {
            assert_eq!(b.load(&mut e, 0, 2), 0);
        }
    }
    e.panic();
    TRACK.set(false);
    assert_eq!(ALLOCS.get(), 0);
}

#[path = "m16_common/mod.rs"]
mod m16_common;
#[test]
fn expanded_load_audio_chase_preview_and_failed_load_never_allocate() {
    let b = m16_common::Blob::new(64, 64, &[63; 128]);
    let small = m16_common::Blob::new(64, 1, &[0]);
    let mut e = b.engine();
    ALLOCS.set(0);
    TRACK.set(true);
    for i in 0..3 {
        assert_eq!(b.load(&mut e, 1, i), 0);
        e.play(0, 0);
        for ch in 0..64 {
            e.preview_on(ch, 33, 4, 0, 32);
        }
        e.process(128);
        assert_eq!(e.play_chased_preroll(127, 63, 2, 16), 0);
        e.process(128);
        assert_eq!(small.load(&mut e, 0, 3), 0);
        e.process(128);
        e.stop();
    }
    TRACK.set(false);
    assert_eq!(ALLOCS.get(), 0);
}
#[path = "m18_common/mod.rs"]
mod m18_common;
#[test]
fn m18_load_edit_chase_preroll_and_all_fades_do_not_allocate() {
    let mut b = m18_common::Blob::new(64, 2, &[0, 1]);
    for ch in 0..64 {
        for slot in 0..4 {
            b.insert(ch, slot, &[(4, -9.)]);
        }
        b.channel(ch, 26, 150.);
        b.channel(ch, 10, 0.6);
        b.channel(ch, 12, 3.);
    }
    b.chord(0, &[0, 5, 8, 12, 17]);
    b.cell(0, 0, 63, [59, 5, 32, 0, 255, 0, 208, 2, 88, 0x21, 71, 6]);
    let mut e = b.engine();
    ALLOCS.set(0);
    TRACK.set(true);
    for pass in 0..4 {
        assert_eq!(b.load(&mut e, pass % 2, pass + 2), 0);
        e.play(0, 0);
        for frame in 0..1100 {
            if frame % 100 == 0 {
                for ch in 0..64 {
                    e.set_live(8192 + ch * 64, if frame % 200 == 0 { 0. } else { 1. });
                    e.set_live(8194 + ch * 64, (frame / 100 % 6) as f32);
                }
            }
            e.process(1);
        }
        e.play_chased_preroll(1, 32, pass + 1, 16);
        for _ in 0..50 {
            e.process(128);
        }
        e.stop();
        e.panic();
    }
    TRACK.set(false);
    assert_eq!(ALLOCS.get(), 0);
}

#[test]
fn m20_unison_sweep_noise_edits_steals_and_chase_allocate_nothing() {
    let mut b = m18_common::Blob::new(16, 1, &[0]);
    b.u16(4, 19);
    b.bytes[15] = 16;
    let off = b.instruments + 4 * 256 + 4;
    for (i, v) in [
        (3, 1.),
        (17, 1.),
        (36, 8.),
        (37, 72.),
        (38, 0.02),
        (39, 0.005),
        (40, 48.),
    ] {
        b.f32(off + 4 * i, v);
    }
    b.global(dubtracker_engine::contract::global::NOTE_CHASE, 1.);
    b.cell(0, 0, 0, [45, 5, 64, 2, 255, 0, 0, 0, 0, 0, 0, 0]);
    let mut e = b.engine();
    ALLOCS.set(0);
    TRACK.set(true);
    for frame in 0..512 {
        if frame % 16 == 0 {
            for ch in 0..8 {
                e.preview_on(ch, 45, 5, 2, 48);
            }
        }
        if frame % 32 == 0 {
            b.f32(off + 37 * 4, if frame % 64 == 0 { 72. } else { -72. });
            assert_eq!(b.load(&mut e, 0, frame), 0);
        }
        assert_eq!(e.process(128), 0);
    }
    e.preview_off(0);
    assert_eq!(e.play_chased_preroll(0, 32, 1, 16), 0);
    for _ in 0..1000 {
        assert_eq!(e.process(128), 0);
    }
    TRACK.set(false);
    assert_eq!(ALLOCS.get(), 0);
}
