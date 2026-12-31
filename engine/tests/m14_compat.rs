mod common;
mod m14_common;
use common::Blob;
use sha2::{Digest, Sha256};
use std::io::Write;
fn fixture(bytes: Vec<u8>) -> Blob {
    let patterns = u16::from_le_bytes(bytes[16..18].try_into().unwrap()) as usize;
    let orders = u16::from_le_bytes(bytes[18..20].try_into().unwrap()) as usize;
    let cells = (6464 + orders * 2 + 3) & !3;
    Blob {
        bytes,
        patterns,
        cells,
    }
}
fn render(
    mut b: Blob,
    frames: usize,
    events: bool,
    capture: Option<&str>,
    parts: &[usize],
) -> (String, String) {
    let mut e = b.engine();
    e.play(0, 0);
    let mut hash = Sha256::new();
    let mut trace = Sha256::new();
    let mut file = capture.map(|p| {
        std::io::BufWriter::new(
            std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(format!("{p}.native.f32le"))
                .unwrap(),
        )
    });
    let mut status = capture.map(|p| {
        std::io::BufWriter::new(
            std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(format!("{p}.native.status"))
                .unwrap(),
        )
    });
    let mut f = 0;
    let mut block = 0;
    while f < frames {
        if events && f % 8192 == 0 {
            let event = f / 8192;
            for ch in 0..16 {
                e.set_live(266 + 32 * ch, if event % 3 != 0 { 0.7 } else { 0. });
                e.set_live(276 + 32 * ch, (event % 9) as f32);
            }
            if event % 11 == 1 {
                for i in 0..96 {
                    let slot = if b.bytes[2368 + 3 * 256] == 4 && i % 2 != 0 {
                        4
                    } else {
                        1
                    };
                    e.preview_on(i % 16, 33 + i % 72, slot, 0, 48);
                    e.process(1);
                }
            }
            if event % 11 == 2 {
                for ch in 0..16 {
                    e.preview_off(ch);
                }
            }
            if matches!(event, 4 | 7 | 13 | 18 | 22) {
                b.inst_param(1, 16, if event % 2 == 0 { 1. } else { 0. });
                b.inst_param(4, 19, if event % 2 == 0 { 0. } else { 1. });
                b.global(54, (event % 2) as f32);
                b.global(56, if event == 7 { 0. } else { 1. });
                assert_eq!(b.load(&mut e, 0, event as u32), 0);
            }
            if event == 6 {
                e.play_chased(1, 17, 17);
            }
            if event == 8 {
                e.play_chased_preroll(1, 16, 18, 16);
            }
            if event == 12 {
                e.play_chased_preroll(1, 32, 19, 16);
            }
            if event == 16 {
                e.panic();
            }
            if event == 17 {
                e.play_chased_preroll(1, 32, 20, 16);
            }
            if event == 24 {
                assert_eq!(b.load(&mut e, 1, 24), 0);
                e.play(0, 0);
            }
            if event == 32 {
                e.stop();
            }
            if event == 33 {
                e.play(0, 0);
            }
            for ch in 0..16 {
                if event % 5 == 0 {
                    e.set_live(258 + 32 * ch, f32::NAN);
                }
            }
        }
        if !events && f == frames - 96000 {
            e.stop();
        }
        let n = if e.status[88] == 1 {
            128
        } else {
            let n = parts[block % parts.len()];
            block += 1;
            n
        };
        let n = n.min(frames - f).min(if events {
            8192 - f % 8192
        } else if f < frames - 96000 {
            (frames - 96000 - f).min(128)
        } else {
            128
        });
        assert_eq!(e.process(n), 0);
        let mut pcm = [0u8; 1024];
        for i in 0..n {
            pcm[i * 8..i * 8 + 4].copy_from_slice(&e.out_l[i].to_le_bytes());
            pcm[i * 8 + 4..i * 8 + 8].copy_from_slice(&e.out_r[i].to_le_bytes());
        }
        hash.update(&pcm[..n * 8]);
        if let Some(file) = &mut file {
            file.write_all(&pcm[..n * 8]).unwrap();
        }
        f += n;
        if events && f % 128 == 0 {
            for i in [
                1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47,
            ] {
                let bytes = e.status[if (28..48).contains(&i) { i + 48 } else { i }].to_le_bytes();
                trace.update(bytes);
                if let Some(file) = &mut status {
                    file.write_all(&bytes).unwrap();
                }
            }
        }
    }
    (
        hash.finalize().iter().map(|x| format!("{x:02x}")).collect(),
        trace
            .finalize()
            .iter()
            .map(|x| format!("{x:02x}"))
            .collect(),
    )
}
#[test]
fn frozen_m13_enabled_native() {
    let root = std::env::var("M14_FIXTURES").unwrap_or("tests/fixtures/m14".into());
    let capture = std::env::var_os("M14_CAPTURE").is_some();
    if capture {
        assert_eq!(dubtracker_engine::contract::BLOB_VERSION, 12);
    }
    for name in [
        "kick-tail",
        "sub-drive",
        "mixed-chase-preroll",
        "lanes-routing",
        "low-drift-2026-11-26",
        "halflight-2026-11-26",
        "undertow-2026-11-26",
        "deep-station-2026-11-26",
    ] {
        let path = format!("{root}/v12-{name}");
        let bytes = std::fs::read(format!("{path}.dubt")).unwrap();
        let events = !name.ends_with("2026-11-26");
        let frames = if events {
            393216
        } else {
            (48000.
                * (u16::from_le_bytes(bytes[18..20].try_into().unwrap()) as f64 * 64. * 60.
                    / f32::from_le_bytes(bytes[20..24].try_into().unwrap()) as f64
                    / 4.
                    + 2.))
                .ceil() as usize
        };
        let (hash, trace) = render(
            fixture(bytes.clone()),
            frames,
            events,
            capture.then_some(path.as_str()),
            &[128],
        );
        println!("{name} {frames} {hash} {trace}");
        let result = format!("{frames} {hash} {trace}\n");
        if capture {
            std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(format!("{path}.native.sha256"))
                .unwrap()
                .write_all(result.as_bytes())
                .unwrap();
        } else {
            assert_eq!(
                result,
                std::fs::read_to_string(format!("{path}.native.sha256")).unwrap(),
                "{name}"
            );
            let modern = m14_common::neutral(&fixture(bytes.clone()));
            let (modern_hash, modern_trace) = render(modern, frames, events, None, &[128]);
            assert_eq!(
                (&hash, &trace),
                (&modern_hash, &modern_trace),
                "{name} neutral v13"
            );
            if events {
                assert_eq!(
                    hash,
                    render(fixture(bytes), frames, true, None, &[1, 37, 79, 11]).0,
                    "{name} partitions"
                );
            }
        }
    }
}
