use dubtracker_engine::engine::Engine;
use sha2::{Digest, Sha256};
use std::io::Write;
#[test]
fn frozen_m14_demos_and_drive_sweep() {
    let capture = std::env::var_os("M15_CAPTURE").is_some();
    let raw = if capture {
        std::env::var("M15_RAW").unwrap_or_else(|_| {
            format!(
                "{}/m15",
                std::env::var("TMPDIR").expect("capture requires disk-backed TMPDIR")
            )
        })
    } else {
        String::new()
    };
    for name in [
        "deep-station",
        "undertow",
        "low-drift",
        "halflight",
        "pale-harbour",
        "sweep",
    ] {
        let path = format!("tests/fixtures/m15/{name}");
        let mut b = std::fs::read(format!("{path}.dubt")).unwrap();
        let sweep = name == "sweep";
        let frames = if sweep {
            101 * 8192
        } else {
            (48000.
                * (u16::from_le_bytes(b[18..20].try_into().unwrap()) as f64 * 64. * 60.
                    / f32::from_le_bytes(b[20..24].try_into().unwrap()) as f64
                    / 4.
                    + 2.))
                .ceil() as usize
        };
        let mut e = Engine::new(48000.);
        e.upload[..b.len()].copy_from_slice(&b);
        assert_eq!(e.load(b.len(), 1, 1), 0);
        if !sweep {
            e.play(0, 0);
        }
        let mut h = Sha256::new();
        let mut file = capture.then(|| {
            std::io::BufWriter::new(
                std::fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(format!("{raw}/{name}.native.f32le"))
                    .unwrap(),
            )
        });
        let mut f = 0;
        while f < frames {
            if sweep && f % 8192 == 0 {
                b[2368 + 3 * 256 + 4 + 19 * 4..2368 + 3 * 256 + 4 + 20 * 4]
                    .copy_from_slice(&(f as f32 / 8192. / 100.).to_le_bytes());
                e.upload[..b.len()].copy_from_slice(&b);
                assert_eq!(e.load(b.len(), 0, 2), 0);
                if f == 0 {
                    e.preview_on(0, 27, 4, 0, 64);
                }
            }
            if !sweep && f == frames - 96000 {
                e.stop();
            }
            let n = (frames - f).min(128).min(if !sweep && f < frames - 96000 {
                frames - 96000 - f
            } else {
                128
            });
            assert_eq!(e.process(n), 0);
            for i in 0..n {
                for x in [e.out_l[i], e.out_r[i]] {
                    let bytes = x.to_le_bytes();
                    h.update(bytes);
                    if let Some(file) = &mut file {
                        file.write_all(&bytes).unwrap();
                    }
                }
            }
            f += n;
        }
        let hash = format!(
            "{frames} {}\n",
            h.finalize()
                .iter()
                .map(|x| format!("{x:02x}"))
                .collect::<String>()
        );
        println!("{name} {hash}");
        if capture {
            std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(format!("{path}.native.sha256"))
                .unwrap()
                .write_all(hash.as_bytes())
                .unwrap();
        } else {
            assert_eq!(
                hash,
                std::fs::read_to_string(format!("{path}.native.sha256")).unwrap()
            );
        }
    }
}
