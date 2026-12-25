use dubtracker_engine::engine::Engine;
use sha2::{Digest, Sha256};
use std::io::Write;
#[test]
fn frozen_m18_head_demos_and_features_pcm() {
    let root = format!(
        "{}/m19",
        std::env::var("TMPDIR").expect("disk-backed TMPDIR")
    );
    let neutral = std::env::var_os("M19_NEUTRAL").is_some();
    let features_only = std::env::var_os("M19_FEATURES_ONLY").is_some();
    let capture = std::env::var_os("M19_CAPTURE").is_some();
    let mut results = String::new();
    for entry in include_str!("fixtures/m19/inputs.txt").lines() {
        let mut entry = entry.split_whitespace();
        let name = entry.next().unwrap();
        if features_only && !name.starts_with("v17-") {
            continue;
        }
        let frames: usize = entry.next().unwrap().parse().unwrap();
        if capture && std::path::Path::new(&format!("{root}/{name}.native.f32le")).exists() {
            assert_eq!(
                std::fs::metadata(format!("{root}/{name}.native.f32le"))
                    .unwrap()
                    .len(),
                (frames * 8) as u64
            );
            use std::io::Read;
            let mut file = std::fs::File::open(format!("{root}/{name}.native.f32le")).unwrap();
            let mut h = Sha256::new();
            let mut bytes = [0u8; 65536];
            loop {
                let n = file.read(&mut bytes).unwrap();
                if n == 0 {
                    break;
                }
                h.update(&bytes[..n]);
            }
            results.push_str(&format!(
                "{name} {frames} {}\n",
                h.finalize()
                    .iter()
                    .map(|v| format!("{v:02x}"))
                    .collect::<String>()
            ));
            continue;
        }
        let mut b = std::fs::read(format!("{root}/{name}.dubt")).unwrap();
        if neutral {
            assert_eq!(b[4], 17);
            b[4] = 18;
            b[15] = 16;
        }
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
                    "edit" => {
                        b = std::fs::read(format!("{root}/{}.dubt", v[2])).unwrap();
                        if neutral {
                            assert_eq!(b[4], 17);
                            b[4] = 18;
                            b[15] = 16;
                        }
                        e.upload[..b.len()].copy_from_slice(&b);
                        assert_eq!(e.load(b.len(), 0, 2), 0);
                    }
                    "chase" => {
                        assert_eq!(
                            e.play_chased_preroll(
                                v[2].parse().unwrap(),
                                v[3].parse().unwrap(),
                                v[4].parse().unwrap(),
                                v[5].parse().unwrap()
                            ),
                            0
                        );
                    }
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
    let path = "tests/fixtures/m19/native.sha256";
    if capture {
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .unwrap()
            .write_all(results.as_bytes())
            .unwrap();
    } else {
        let expected = std::fs::read_to_string(path).unwrap();
        let expected = expected
            .lines()
            .filter(|s| !features_only || s.starts_with("v17-"))
            .map(|s| format!("{s}\n"))
            .collect::<String>();
        assert_eq!(results, expected);
    }
}
