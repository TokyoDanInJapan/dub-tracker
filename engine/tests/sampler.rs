mod common;
use common::{advance, Blob};
use dubtracker_engine::{
    contract::{self as c, err, inst_sampler as p, status as s},
    engine::Engine,
};

fn blob() -> Blob {
    let mut b = Blob::new(1, &[0]);
    b.instrument(1, 7);
    b.inst_param(1, p::RELEASE, 8.);
    b.global(c::global::DELAY_RETURN, 0.);
    b.global(c::global::REVERB_RETURN, 0.);
    b
}
fn engine(b: &Blob, capacity: usize) -> Engine {
    let mut e = Engine::try_new(48000., capacity).unwrap();
    assert_eq!(b.load(&mut e, 1, 1), 0);
    e
}
fn write(e: &mut Engine, slot: u32, offset: usize, pcm: &[f32]) {
    for (chunk, values) in pcm.chunks(c::MAX_SAMPLE_UPLOAD_FLOATS).enumerate() {
        for (i, x) in values.iter().enumerate() {
            e.upload[i * 4..i * 4 + 4].copy_from_slice(&x.to_le_bytes());
        }
        assert_eq!(
            e.sample_write(
                slot,
                (offset + chunk * c::MAX_SAMPLE_UPLOAD_FLOATS) as u32,
                values.len() as u32
            ),
            0
        );
    }
}
fn upload(e: &mut Engine, slot: u32, channels: u32, pcm: &[f32]) {
    assert_eq!(
        e.sample_alloc(
            slot,
            (pcm.len() / channels as usize) as u32,
            channels,
            48000.
        ),
        0
    );
    write(e, slot, 0, pcm);
    assert_eq!(e.sample_commit(slot), 0);
}
#[test]
fn construction_leaves_the_sample_pool_pristine() {
    for capacity in [0, 1, 4096] {
        let mut e = Engine::try_new(48000., capacity).unwrap();
        let mut expected = [0; s::WORDS];
        expected[0] = c::STATUS_VERSION;
        expected[s::CHANNEL_COUNT] = 16;
        expected[s::SAMPLE_POOL_CAPACITY] = capacity as u32;
        assert_eq!(e.status, expected);
        assert!(e.upload.iter().all(|&v| v == 0));
        assert_eq!(e.samples.used(), 0);
        assert_eq!(e.samples.ready_bits(), [0, 0]);
        for slot in &e.samples.slots {
            assert_eq!(slot.generation, 0);
            assert_eq!(slot.frames, 0);
            assert!(!slot.ready);
        }
        if capacity > 0 {
            // The very first real upload can still use the entire pool at 0,
            // including a one-float pool, with the original first generation.
            assert_eq!(e.sample_alloc(0, capacity as u32, 1, 48000.), 0);
            assert_eq!(e.samples.slots[0].offset, 0);
            assert_eq!(e.samples.slots[0].generation, 1);
            assert_eq!(e.sample_write(0, 0, capacity as u32), 0);
            assert_eq!(e.sample_commit(0), 0);
            assert_eq!(e.samples.used(), capacity);
            assert_eq!(e.samples.ready_bits(), [1, 0]);
            assert_eq!(e.sample_free(0), 0);
            assert_eq!(e.samples.used(), 0);
            assert_eq!(e.samples.ready_bits(), [0, 0]);
        }
    }
}

#[test]
fn pool_first_fit_fragmentation_overflow_and_failed_replacement() {
    let b = blob();
    let mut e = engine(&b, 12);
    for i in 0..3 {
        upload(&mut e, i, 1, &[0.5; 4]);
    }
    assert_eq!(e.status[s::SAMPLE_POOL_USED], 12);
    e.preview_on(0, 60, 1, 0, 64);
    e.process(1);
    let generation = e.samples.slots[0].generation;
    assert_eq!(e.sample_alloc(0, 5, 1, 48000.), err::SAMPLE_POOL_FULL);
    assert_eq!(e.samples.slots[0].generation, generation);
    assert_eq!(e.voices.count(), 1);
    assert_eq!(e.sample_alloc(0, u32::MAX, 2, 48000.), err::BAD_SAMPLE);
    assert_eq!(e.voices.count(), 1);
    assert_eq!(e.sample_free(1), 0);
    assert_eq!(e.sample_free(0), 0);
    assert_eq!(e.sample_alloc(3, 7, 1, 48000.), 0);
    assert_eq!(e.samples.slots[3].offset, 0);
    assert_eq!(e.sample_free(3), 0);
    upload(&mut e, 0, 1, &[0.5; 4]);
    assert_eq!(e.sample_free(2), 0); // 8 free floats, separated by occupied slot 0? relocate below.
    upload(&mut e, 1, 1, &[0.5; 4]);
    upload(&mut e, 2, 1, &[0.5; 4]);
    assert_eq!(e.sample_free(0), 0);
    assert_eq!(e.sample_free(2), 0);
    assert_eq!(e.sample_alloc(3, 5, 1, 48000.), err::SAMPLE_POOL_FULL);
    assert_eq!(e.sample_alloc(1, 12, 1, 48000.), 0); // own range may be reused/coalesced
    assert_eq!(e.samples.slots[1].offset, 0);
    assert_eq!(e.status[s::SAMPLE_POOL_USED], 12);
    assert_eq!(e.sample_alloc(1, 1, 3, 48000.), err::BAD_SAMPLE);
    for rate in [f32::NAN, f32::INFINITY, 7999., 192001.] {
        assert_eq!(e.sample_alloc(1, 1, 1, rate), err::BAD_SAMPLE);
    }
    for rate in [8000., 192000.] {
        assert_eq!(e.sample_alloc(1, 1, 1, rate), 0);
    }
    assert!(matches!(
        Engine::try_new(48000., c::MAX_SAMPLE_POOL_FLOATS + 1),
        Err(err::BAD_SAMPLE_POOL_SIZE)
    ));
    let mut disabled = Engine::new(48000.);
    assert_eq!(
        disabled.sample_alloc(0, 1, 1, 48000.),
        err::SAMPLE_POOL_FULL
    );
}
#[test]
fn upload_state_atomic_chunks_and_high_slot_status() {
    let mut e = engine(&blob(), 16384);
    for slot in [31, 32, 63] {
        assert_eq!(e.sample_alloc(slot, 4097, 1, 48000.), 0);
        assert_eq!(e.sample_commit(slot), err::BAD_SAMPLE_STATE);
        assert_eq!(e.sample_write(slot, 1, 1), err::BAD_SAMPLE_RANGE);
        assert_eq!(e.sample_write(slot, 0, 4097), err::BAD_SAMPLE_RANGE);
        assert_eq!(e.sample_write(slot, 0, 0), err::BAD_SAMPLE_RANGE);
        e.upload[..4096 * 4].fill(0);
        e.upload[4095 * 4..4096 * 4].copy_from_slice(&f32::NAN.to_le_bytes());
        assert_eq!(e.sample_write(slot, 0, 4096), err::NON_FINITE_SAMPLE);
        e.upload[4095 * 4..4096 * 4].copy_from_slice(&0f32.to_le_bytes());
        assert_eq!(e.sample_write(slot, 0, 4096), 0);
        assert_eq!(e.sample_write(slot, 0, 1), err::BAD_SAMPLE_RANGE); // stale chunk
        assert_eq!(
            e.sample_write(slot, u32::MAX, u32::MAX),
            err::BAD_SAMPLE_RANGE
        );
        assert_eq!(e.sample_commit(slot), err::BAD_SAMPLE_STATE);
        for x in [f32::INFINITY, f32::NEG_INFINITY] {
            e.upload[..4].copy_from_slice(&x.to_le_bytes());
            assert_eq!(e.sample_write(slot, 4096, 1), err::NON_FINITE_SAMPLE);
        }
        write(&mut e, slot, 4096, &[0.]);
        assert_eq!(e.sample_commit(slot), 0);
        assert_eq!(e.sample_commit(slot), err::BAD_SAMPLE_STATE);
        assert_eq!(e.sample_write(slot, 4097, 1), err::BAD_SAMPLE_STATE);
    }
    assert_eq!(e.status[s::SAMPLES_READY_LO], 0x80000000);
    assert_eq!(e.status[s::SAMPLES_READY_HI], 0x80000001);
    assert_eq!(e.status[s::SAMPLE_POOL_USED], 4097 * 3);
    let status = e.status;
    e.ack();
    assert_eq!(e.status[26..31], status[26..31]);
    assert_eq!(e.status[s::ERROR_FLAGS], 0);
    assert_eq!(e.sample_free(63), 0);
    assert_eq!(e.status[s::LAST_SAMPLE_ERROR], 0);
    assert_eq!(e.sample_write(63, 0, 1), err::BAD_SAMPLE_STATE);
    assert_eq!(e.sample_commit(63), err::BAD_SAMPLE_STATE);
    assert_eq!(e.sample_free(63), 0);
    assert_eq!(e.status[s::ERROR_FLAGS] & s::FLAG_SAMPLE_REJECTED, 16);
    for slot in [64, u32::MAX] {
        assert_eq!(e.sample_alloc(slot, 1, 1, 48000.), err::BAD_SAMPLE);
        assert_eq!(e.sample_write(slot, 0, 1), err::BAD_SAMPLE);
        assert_eq!(e.sample_commit(slot), err::BAD_SAMPLE);
        assert_eq!(e.sample_free(slot), err::BAD_SAMPLE);
    }
}
#[test]
fn transactional_song_loads_and_latched_geometry_live_gain() {
    let mut b = blob();
    b.inst_param(1, p::LOOP, 1.);
    let mut e = engine(&b, 2048);
    upload(&mut e, 0, 1, &[0.5; 1024]);
    e.preview_on(0, 60, 1, 0, 64);
    advance(&mut e, 200);
    let generation = e.samples.slots[0].generation;
    b.inst_param(1, p::SLICES, 2.); // A version before 20 has no looping slices.
    assert_eq!(b.load(&mut e, 0, 2), err::BAD_SAMPLE);
    assert_eq!(e.status[s::APPLIED_REVISION], 1);
    assert_eq!(e.voices.count(), 1);
    b.inst_param(1, p::SLICES, 0.);
    b.inst_param(1, p::SAMPLE, 63.);
    b.inst_param(1, p::START, 1.);
    b.inst_param(1, p::TUNE, 24.);
    assert_eq!(b.load(&mut e, 0, 3), 0);
    advance(&mut e, 2048);
    assert_eq!(e.voices.count(), 1);
    assert!(e.out_l.iter().any(|x| x.abs() > 0.01));
    b.inst_param(1, p::GAIN, 0.);
    assert_eq!(b.load(&mut e, 0, 4), 0);
    advance(&mut e, 2048);
    assert!(e.out_l.iter().all(|x| x.abs() < 1e-6));
    e.stop();
    e.panic();
    assert_eq!(b.load(&mut e, 1, 5), 0);
    assert_eq!(e.samples.slots[0].generation, generation);
    assert_eq!(e.status[s::SAMPLES_READY_LO], 1);
}
#[test]
fn queued_hits_resolve_replacement_and_missed_hits_stay_missed() {
    let mut b = blob();
    b.note(0, 1, 0, 60, 1);
    b.note(0, 2, 1, 60, 1);
    let mut e = engine(&b, 24000);
    upload(&mut e, 0, 1, &[0.4; 24000]);
    e.play(0, 0);
    advance(&mut e, 5000);
    assert_eq!(e.sample_alloc(0, 24000, 1, 48000.), 0); // queued row 1 sees loading
    advance(&mut e, 1001);
    assert_eq!(e.voices.count(), 0);
    write(&mut e, 0, 0, &[0.2; 24000]);
    assert_eq!(e.sample_commit(0), 0);
    assert_eq!(e.voices.count(), 0);
    advance(&mut e, 6000);
    assert_eq!(e.voices.count(), 1);
    assert_eq!(
        e.voices.voices.iter().find(|v| v.active).unwrap().born,
        12000
    );
    e.panic();
    e.play(0, 0);
    advance(&mut e, 5000);
    upload(&mut e, 0, 1, &[0.3; 24000]);
    advance(&mut e, 1001);
    assert_eq!(e.voices.count(), 1);
}
#[test]
fn stereo_separation_survives_full_render_graph() {
    for right in [false, true] {
        let b = blob();
        let mut e = engine(&b, 4096);
        let pcm: Vec<_> = (0..2048)
            .flat_map(|i| {
                let x = (i as f32 * 0.1).sin() * 0.3;
                if right {
                    [0., x]
                } else {
                    [x, 0.]
                }
            })
            .collect();
        upload(&mut e, 0, 2, &pcm);
        e.preview_on(0, 60, 1, 0, 64);
        advance(&mut e, 512);
        let (silent, audible) = if right {
            (&e.out_l, &e.out_r)
        } else {
            (&e.out_r, &e.out_l)
        };
        assert!(silent.iter().all(|x| *x == 0.));
        assert!(audible.iter().any(|x| x.abs() > 0.01));
    }
}
#[test]
fn frozen_beat_swing_microtiming_ratchets_and_tempo_edits() {
    let mut b = blob();
    b.f32(24, 0.25);
    b.inst_param(1, p::SYNC_BEATS, 0.25);
    // row 1 starts at 7500; -24 micro units = -1500; ratchet spacing = 750.
    b.cell(
        0,
        1,
        0,
        [60, 1, 64, 0, 255, 0, (-24i8) as u8, 0, b'X', 0x21, 0, 0],
    );
    let mut e = engine(&b, 100);
    upload(&mut e, 0, 1, &[0.5; 100]);
    e.play(0, 0);
    advance(&mut e, 100);
    b.f32(20, 240.);
    assert_eq!(b.load(&mut e, 0, 2), 0);
    advance(&mut e, 7501);
    let born: Vec<_> = e
        .voices
        .voices
        .iter()
        .filter(|v| v.active)
        .map(|v| v.born)
        .collect();
    assert_eq!(born, vec![6000, 6750, 7500]);
    // All three retain 6000 output frames, regardless of swing or the edit.
    advance(&mut e, 4399);
    assert_eq!(e.frame, 12000);
    assert_eq!(e.voices.count(), 3);
    e.process(1);
    assert_eq!(e.voices.count(), 2);
    advance(&mut e, 750);
    assert_eq!(e.voices.count(), 1);
    advance(&mut e, 750);
    assert_eq!(e.voices.count(), 0);
}
#[test]
fn sample_actions_at_absolute_frames_are_partition_invariant() {
    let mut b = blob();
    b.inst_param(1, p::LOOP, 1.);
    b.inst_param(1, p::LOOP_CROSSFADE, 0.001);
    for row in 0..8 {
        b.note(0, row, row % 8, 60, 1);
    }
    let pcm: Vec<_> = (0..2048).map(|i| (i as f32 * 0.04).sin() * 0.4).collect();
    let render = |blocks: &[usize]| {
        let mut e = engine(&b, 4096);
        upload(&mut e, 0, 2, &pcm);
        e.play(0, 0);
        let mut out = Vec::new();
        let mut block = 0;
        for (action, end) in [97, 251, 733, 1001, 6011, 12003, 17001, 24000]
            .into_iter()
            .enumerate()
        {
            match action {
                0 => {}
                1 => {
                    for ch in 0..64 {
                        e.preview_on(ch % 8, 60, 1, 0, 64);
                    }
                }
                2 => {
                    assert_eq!(e.sample_free(0), 0);
                }
                3 => {
                    assert_eq!(e.sample_alloc(0, 1024, 2, 48000.), 0);
                    write(&mut e, 0, 0, &pcm[..1024]);
                }
                4 => {
                    write(&mut e, 0, 1024, &pcm[1024..]);
                    assert_eq!(e.sample_commit(0), 0);
                }
                5 => {
                    upload(&mut e, 0, 2, &pcm);
                    e.preview_on(3, 67, 1, 0, 37);
                }
                6 => {
                    e.sample_free(0);
                }
                7 => {
                    upload(&mut e, 0, 2, &pcm);
                    e.preview_on(7, 55, 1, 0, 64);
                }
                _ => unreachable!(),
            }
            while e.frame < end {
                let n = blocks[block % blocks.len()].min((end - e.frame) as usize);
                e.process(n);
                for i in 0..n {
                    out.extend([e.out_l[i].to_bits(), e.out_r[i].to_bits()]);
                }
                block += 1;
            }
        }
        out
    };
    let expected = render(&[128]);
    assert!(expected.iter().any(|&x| f32::from_bits(x).abs() > 0.01));
    assert_eq!(expected, render(&[1, 7, 83, 127, 16, 3]));
}
#[test]
fn sampler_cpu_benchmark() {
    sampler_cpu(false);
}

#[test]
fn limiter_sampler_cpu_benchmark() {
    sampler_cpu(true);
}

fn sampler_cpu(limiter: bool) {
    let mut b = common::dense_lanes();
    common::enable_mix(&mut b);
    b.global(46, f32::from(limiter));
    if limiter {
        b.global(0, 2.);
        b.global(20, 0.);
        b.global(22, 2.);
    }
    for slot in 1..=6 {
        b.instrument(slot, 7);
        b.inst_param(slot, p::LOOP, 1.);
        b.inst_param(slot, p::RELEASE, 8.);
    }
    for pattern in 0..3 {
        for row in 0..64 {
            for ch in 0..8 {
                b.cell(pattern, row, ch, [0, 0, 255, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
            }
        }
    }
    let mut e = engine(&b, 8192);
    let pcm: Vec<_> = (0..4096).map(|i| (i as f32 * 0.07).sin() * 0.02).collect();
    upload(&mut e, 0, 2, &pcm);
    e.play(0, 0);
    for i in 0..256 {
        e.preview_on(i % 8, 60, 1, 0, 32);
        e.process(1);
    }
    // One steal per frame keeps all 32 tails reading throughout, even though
    // their 96-frame lifetime is shorter than a browser block.
    let start = std::time::Instant::now();
    let blocks = 1000;
    for block in 0..blocks {
        if limiter {
            e.set_live(47, if block % 2 == 0 { -6. } else { 0. });
            e.set_live(48, if block % 2 == 0 { 20. } else { 500. });
        }
        assert_eq!(e.sample_alloc(1, 4096, 1, 48000.), 0);
        e.upload[..16384].fill(0);
        assert_eq!(e.sample_write(1, 0, 4096), 0);
        assert_eq!(e.sample_commit(1), 0);
        for i in 0..128 {
            e.preview_on(i % 8, 60, 1, 0, 32);
            assert_eq!(e.voices.count(), 32);
            assert_eq!(e.voices.tail_count(), 32);
            e.process(1);
            assert_eq!(e.voices.count(), 32);
            assert_eq!(e.voices.tail_count(), 32);
        }
    }
    let us = start.elapsed().as_secs_f64() * 1e6 / blocks as f64;
    if !cfg!(debug_assertions) {
        assert!(us < 1000., "M7 + M8 CPU gate: {us:.2} us / 128 frames");
    }
    println!("sampler + M8 (limiter={limiter}): {us:.2} us / 128 frames; {:.2}% of 48 kHz deadline; 32 stereo voices + 32 tails, 8 lanes, effects, 4096-float upload and 128 retriggers ({})",us/(128./48000.*1e6)*100.,if cfg!(debug_assertions){"debug"}else{"release"});
}

#[test]
fn failed_replacement_and_song_load_preserve_sample_audio_bit_for_bit() {
    let mut b = blob();
    b.inst_param(1, p::LOOP, 1.);
    let pcm: Vec<_> = (0..2048).map(|i| (i as f32 * 0.17).sin() * 0.2).collect();
    let mut a = engine(&b, 2048);
    let mut reference = engine(&b, 2048);
    for e in [&mut a, &mut reference] {
        upload(e, 0, 2, &pcm);
        e.preview_on(0, 60, 1, 0, 64);
        advance(e, 257);
    }
    assert_eq!(a.sample_alloc(0, 2049, 1, 48000.), err::SAMPLE_POOL_FULL);
    assert_eq!(a.sample_alloc(0, 0, 1, 48000.), err::BAD_SAMPLE);
    b.inst_param(1, p::SLICES, 2.);
    assert_eq!(b.load(&mut a, 0, 2), err::BAD_SAMPLE);
    for _ in 0..100 {
        a.process(128);
        reference.process(128);
        assert_eq!(a.out_l, reference.out_l);
        assert_eq!(a.out_r, reference.out_r);
    }
}
