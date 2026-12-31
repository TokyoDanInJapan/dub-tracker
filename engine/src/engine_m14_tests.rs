use super::*;
#[test]
fn width_idle_skip_history_edits_and_panic() {
    for sr in [22050., 48000., 96000.] {
        for os in [0., 1.] {
            let mut a = Engine::new(sr);
            let mut b = Engine::new(sr);
            b.disable_idle_skip = true;
            for e in [&mut a, &mut b] {
                e.songs[0].global[c::global::DRIVE_OVERSAMPLING] = os;
                e.songs[0].instruments[0].p[18] = 0.305;
                e.songs[0].instruments[0].p[3] = 1.;
                e.params.load(&e.songs[0], true);
            }
            for frame in 0..24000 {
                for e in [&mut a, &mut b] {
                    if frame % 997 == 0 {
                        for ch in 0..16 {
                            let base = 256 + ch * 32;
                            e.set_live(
                                base + 22,
                                if !(6000..=18000).contains(&frame) {
                                    2.
                                } else {
                                    0.
                                },
                            );
                            e.set_live(base + 23, 100. + (frame % 7900) as f32);
                            e.set_live(base + 24, if frame % 2 == 0 { 30. } else { 1. });
                        }
                    }
                    match frame {
                        10 | 19000 => e.preview_on(15, 36, 1, 0, 64),
                        2500 => e.preview_off(15),
                        12000 => e.panic(),
                        _ => {}
                    }
                    e.process(1);
                }
                assert_eq!(
                    a.out_l[0].to_bits(),
                    b.out_l[0].to_bits(),
                    "{sr}/{os}/{frame}"
                );
                assert_eq!(a.out_r[0].to_bits(), b.out_r[0].to_bits());
                assert_eq!(a.status, b.status);
            }
        }
    }
}
