mod common;
mod m14_common;
use common::Blob;
use sha2::{Digest, Sha256};
fn modern(old: &Blob) -> Blob {
    m14_common::neutral(old)
}

fn render(b: &Blob, frames: usize, events: bool, parts: &[usize]) -> String {
    let mut e = b.engine();
    e.play(0, 0);
    let mut hash = Sha256::new();
    let mut pcm = [0u8; 128 * 8];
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
                for i in 0..64 {
                    e.preview_on(i % 16, 48 + i % 24, 5, 3, 48);
                }
            }
            if event % 11 == 2 {
                for ch in 0..16 {
                    e.preview_off(ch);
                }
            }
            if event == 4 {
                e.upload[..b.bytes.len()].copy_from_slice(&b.bytes);
                assert_eq!(e.load(b.bytes.len(), 0, 1), 0);
            }
            if event == 6 {
                e.play(0, 63);
            }
            if event == 8 {
                e.play_chased(1, 17, 17);
            }
            if event == 12 {
                e.play_chased_preroll(1, 16, 18, 16);
            }
            if event == 32 {
                e.stop();
            }
            if event == 33 {
                e.play(0, 0);
            }
        }
        let n = if e.status[88] == 1 {
            128
        } else {
            let n = parts[block % parts.len()];
            block += 1;
            n
        };
        let n = n
            .min(frames - f)
            .min(if events { 8192 - f % 8192 } else { 128 });
        assert_eq!(e.process(n), 0);
        for i in 0..n {
            pcm[i * 8..i * 8 + 4].copy_from_slice(&e.out_l[i].to_le_bytes());
            pcm[i * 8 + 4..i * 8 + 8].copy_from_slice(&e.out_r[i].to_le_bytes());
        }
        hash.update(&pcm[..n * 8]);
        f += n;
    }
    hash.finalize().iter().map(|b| format!("{b:02x}")).collect()
}
#[test]
fn frozen_m13_native_versions_demos_neutral_and_partitions() {
    let capture = std::env::var_os("M13_CAPTURE").is_some();
    let root = std::env::var("M13_FIXTURES").unwrap_or("tests/fixtures/m13".into());
    let names: Vec<_> = (1..=11)
        .map(|v| format!("v{v}"))
        .chain(
            [
                "deep-station",
                "undertow",
                "low-drift",
                "halflight",
                "undertow-effa102",
                "halflight-effa102",
            ]
            .map(str::to_owned),
        )
        .collect();
    for name in names {
        if let Ok(filter) = std::env::var("M13_NAMES") {
            if !filter.split(',').any(|n| n == name) {
                continue;
            }
        }
        let bytes = std::fs::read(format!("{root}/{name}.dubt")).unwrap();
        let patterns = u16::from_le_bytes(bytes[16..18].try_into().unwrap()) as usize;
        let orders = u16::from_le_bytes(bytes[18..20].try_into().unwrap()) as usize;
        let cells = ((if bytes[12] == 8 { 5440 } else { 6464 }) + orders * 2 + 3) & !3;
        let frames = if name.starts_with('v') {
            393216
        } else {
            (48000.
                * (orders as f64 * 64. * 60.
                    / f32::from_le_bytes(bytes[20..24].try_into().unwrap()) as f64
                    / 4.
                    + 2.))
                .ceil() as usize
        };
        let b = Blob {
            bytes,
            patterns,
            cells,
        };
        let events = matches!(name.as_str(), "v9" | "v10" | "v11");
        let hash = render(&b, frames, events, &[128]);
        println!("{name} {frames} {hash}");
        let path = format!("{root}/{name}.native.sha256");
        if capture {
            assert!(
                !std::path::Path::new(&path).exists(),
                "never overwrite a frozen reference"
            );
            std::fs::write(path, format!("{hash}\n")).unwrap();
        } else {
            assert_eq!(
                hash,
                std::fs::read_to_string(path).unwrap().trim(),
                "{name} frozen PCM"
            );
            if name.starts_with('v') {
                assert_eq!(
                    hash,
                    render(&modern(&b), frames, events, &[1, 37, 79, 11]),
                    "{name} v12/partitions"
                );
            }
        }
    }
}
