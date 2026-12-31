use dubtracker_engine::engine::Engine;
use sha2::{Digest, Sha256};
use std::io::Write;
#[test]
fn accepted_m15_pcm() {
    let root = format!(
        "{}/m16",
        std::env::var("TMPDIR").expect("disk-backed TMPDIR")
    );
    let capture = std::env::var_os("M16_CAPTURE").is_some();
    let mut results = String::new();
    for name in [
        "deep-station",
        "undertow",
        "low-drift",
        "halflight",
        "pale-harbour",
        "bias-0",
        "bias-0.1",
        "bias-0.2",
        "bias-0.3",
        "bias-0.4",
        "m14-width-knock",
        "m14-128-lanes",
    ] {
        let mut b = std::fs::read(format!("{root}/{name}.dubt")).unwrap();
        let frames = if name.starts_with("bias-") {
            65536
        } else if name.starts_with("m14-") {
            262144
        } else {
            (48000.
                * (u16::from_le_bytes(b[18..20].try_into().unwrap()) as f64 * 64. * 60.
                    / f32::from_le_bytes(b[20..24].try_into().unwrap()) as f64
                    / 4.
                    + 2.))
                .ceil() as usize
        };
        let schedule = std::fs::read_to_string(format!("{root}/{name}.schedule")).unwrap();
        let actions: Vec<Vec<&str>> = schedule
            .lines()
            .map(|l| l.split_whitespace().collect())
            .collect();
        let mut e = Engine::new(48000.);
        e.upload[..b.len()].copy_from_slice(&b);
        assert_eq!(e.load(b.len(), 1, 1), 0);
        let mut h = Sha256::new();
        let mut f = 0;
        let mut a = 0;
        let mut file = capture.then(|| {
            std::io::BufWriter::new(
                std::fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(format!("{root}/{name}.native.f32le"))
                    .unwrap(),
            )
        });
        while f < frames {
            while a < actions.len() && actions[a][0].parse::<usize>().unwrap() == f {
                let v = &actions[a];
                match v[1] {
                    "play" => e.play(0, 0),
                    "stop" => e.stop(),
                    "preview" => e.preview_on(
                        v[2].parse().unwrap(),
                        v[3].parse().unwrap(),
                        v[4].parse().unwrap(),
                        v[5].parse().unwrap(),
                        v[6].parse().unwrap(),
                    ),
                    "live" => e.set_live(v[2].parse().unwrap(), v[3].parse().unwrap()),
                    "bias" => {
                        b[2368 + 3 * 256 + 4 + 20 * 4..2368 + 3 * 256 + 4 + 21 * 4]
                            .copy_from_slice(&v[2].parse::<f32>().unwrap().to_le_bytes());
                        e.upload[..b.len()].copy_from_slice(&b);
                        assert_eq!(e.load(b.len(), 0, 1), 0);
                    }
                    _ => panic!("unknown action"),
                };
                a += 1;
            }
            let n = 128.min(frames - f).min(if a < actions.len() {
                actions[a][0].parse::<usize>().unwrap() - f
            } else {
                128
            });
            assert!(n > 0);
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
        let line = format!(
            "{name} {frames} {}\n",
            h.finalize()
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect::<String>()
        );
        print!("{line}");
        results.push_str(&line);
    }
    let path = "tests/fixtures/m16/native.sha256";
    if capture {
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .unwrap()
            .write_all(results.as_bytes())
            .unwrap();
    } else {
        assert_eq!(results, std::fs::read_to_string(path).unwrap());
    }
}
