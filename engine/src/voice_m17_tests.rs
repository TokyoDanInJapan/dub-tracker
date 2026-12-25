use super::shaping_tests::hit;
use super::*;

#[test]
fn min9_fifth_e3_second_inversion_has_one_voice_per_pitch() {
    let song = Song::default();
    let mut voices = Voices::new(48000.);
    voices.trigger(
        Hit {
            note: 52,
            chord: 0x2f,
            ..hit(5)
        },
        &song,
        0,
    );
    let notes: Vec<_> = voices
        .voices
        .iter()
        .filter(|v| v.active)
        .map(|v| v.note as i32)
        .collect();
    assert_eq!(notes, [59, 62, 64, 66, 67, 71]);
}

#[test]
fn rim_tone_decay_12db_time_is_independent_of_q() {
    for sr in [22050., 48000., 96000., 192000.] {
        for q in [1., 8., 40.] {
            let mut inst = Instrument::new(3);
            inst.p[1] = 0.0005;
            inst.p[3] = 1.;
            inst.p[8] = 520.;
            inst.p[9] = 520.;
            inst.p[10] = 0.;
            inst.p[11] = q;
            inst.p[15] = 0.110 / (12. * std::f32::consts::LN_10 / 20.);
            let mut voice = Voice::new(hit(3), 60, inst, 0, sr, 0.);
            let mut rng = Rng::new(81);
            let pcm: Vec<_> = (0..(sr * 0.3) as usize)
                .map(|i| voice.sample(sr, &mut rng, i % 32 == 0, inst)[0])
                .collect();
            let peaks: Vec<_> = (1..pcm.len() - 1)
                .filter(|&i| pcm[i] > pcm[i - 1] && pcm[i] >= pcm[i + 1])
                .collect();
            let &peak = peaks
                .iter()
                .max_by(|&&a, &&b| pcm[a].total_cmp(&pcm[b]))
                .unwrap();
            let threshold = pcm[peak] * 10f32.powf(-12. / 20.);
            let fall = *peaks
                .iter()
                .find(|&&i| i > peak && pcm[i] <= threshold)
                .unwrap();
            let ms = (fall - peak) as f32 / sr * 1000.;
            println!(
                "rim sr={sr}, q={q}, tau={}, peak={}, -12dB ms={ms}",
                inst.p[15], pcm[peak]
            );
            assert!((ms - 110.).abs() <= 15.);
        }
    }
}

#[test]
fn rim_decay_extremes_edits_release_and_steal_are_finite() {
    for sr in [22050., 48000., 192000.] {
        let mut inst = Instrument::new(3);
        inst.p[3] = 1.;
        let mut voice = Voice::new(hit(3), 60, inst, 0, sr, 0.);
        let mut rng = Rng::new(81);
        for decay in [0., 1., 0.000001, 0.08, 0.] {
            inst.p[15] = decay;
            for i in 0..2048 {
                assert!(voice
                    .sample(sr, &mut rng, i % 32 == 0, inst)
                    .iter()
                    .all(|x| x.is_finite()));
            }
        }
        voice.release();
        for i in 0..48000 {
            assert!(voice
                .sample(sr, &mut rng, i % 32 == 0, inst)
                .iter()
                .all(|x| x.is_finite()));
        }
        let mut song = Song::default();
        inst.p[15] = 0.08;
        song.instruments[2] = inst;
        let mut voices = Voices::new(sr);
        for i in 0..128 {
            voices.trigger(
                Hit {
                    ch: i % 16,
                    group: i as u64 + 1,
                    ..hit(3)
                },
                &song,
                i as u64,
            );
            let (bus, throws) = voices.render(&song, i as u64, &mut rng, i % 32 == 0);
            assert!(bus.iter().chain(&throws).flatten().all(|x| x.is_finite()));
        }
        assert_eq!(voices.count(), 32);
        assert_eq!(voices.tail_count(), 32);
    }
}
