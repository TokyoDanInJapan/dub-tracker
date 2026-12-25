mod m16_common;
mod m18_common;
use dubtracker_engine::{contract as c, song::Song};
use m18_common::Blob;

fn modern() -> Blob {
    let mut b = Blob::new(16, 1, &[0]);
    b.u16(4, 19);
    b.bytes[15] = 16;
    b
}

#[test]
fn legacy_reserved_words_all_versions_both_banks_and_modes() {
    let legacy = [2., 0., 0., 0.3, 0.];
    for version in 1u16..=18 {
        let mut bytes = match version {
            1..=11 => std::fs::read(format!("tests/fixtures/m13/v{version}.dubt")).unwrap(),
            12 => std::fs::read("tests/fixtures/m14/v12-kick-tail.dubt").unwrap(),
            13..=14 => std::fs::read("tests/fixtures/m15/deep-station.dubt").unwrap(),
            15..=16 => m16_common::Blob::new(16, 1, &[0]).bytes,
            _ => Blob::new(16, 1, &[0]).bytes,
        };
        bytes[4..6].copy_from_slice(&version.to_le_bytes());
        if version == 18 {
            bytes[15] = 16;
        }
        let offset = match version {
            1..=6 => 1344,
            7..=16 => 2368,
            _ => 6464,
        };
        bytes[offset..offset + 256].fill(0);
        bytes[offset..offset + 4].copy_from_slice(&5u32.to_le_bytes());
        for s in c::instrument_specs(5).unwrap() {
            if s.since <= version {
                bytes[offset + 4 + 4 * s.index..offset + 8 + 4 * s.index]
                    .copy_from_slice(&s.default.to_le_bytes());
            }
        }
        let mut e = dubtracker_engine::engine::Engine::new(48000.);
        for (j, value) in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY, -999., 999., 0.]
            .iter()
            .enumerate()
        {
            for i in 36..=40 {
                bytes[offset + 4 + 4 * i..offset + 8 + 4 * i].copy_from_slice(&value.to_le_bytes());
            }
            e.upload[..bytes.len()].copy_from_slice(&bytes);
            assert_eq!(
                e.load(bytes.len(), u32::from(j == 0), j as u32),
                0,
                "v{version} poison {value}"
            );
            assert_eq!(&e.songs[e.active].instruments[0].p[36..=40], &legacy);
        }
    }
}

#[test]
fn version19_validation_neutral_render_and_partitions() {
    assert_eq!(c::BLOB_VERSION, 19);
    assert_eq!(c::blob::ACCEPTED_VERSIONS, &(1..=19).collect::<Vec<_>>());
    let mut b = modern();
    let off = b.instruments + 4 * 256 + 4;
    for i in 36..=40 {
        let default = f32::from_le_bytes(b.bytes[off + 4 * i..off + 4 * i + 4].try_into().unwrap());
        b.f32(off + 4 * i, f32::NAN);
        assert_eq!(
            Song::default().decode(&b.bytes),
            Err(c::err::NON_FINITE_PARAM)
        );
        b.f32(off + 4 * i, default);
    }
    for bad in [1., 2.5, 9.] {
        b.f32(off + 36 * 4, bad);
        assert_eq!(Song::default().decode(&b.bytes), Err(c::err::BAD_ENUM));
    }
    b.f32(off + 36 * 4, 2.);
    b.cell(0, 0, 0, [45, 5, 64, 3, 255, 0, 0, 0, 0, 0, 0, 0]);
    let mut current = b.engine();
    b.u16(4, 18);
    let mut old = b.engine();
    current.play(0, 0);
    old.play(0, 0);
    for block in 0..512 {
        current.process(128);
        let mut l = [0.; 128];
        let mut r = l;
        let mut offset = 0;
        for n in [1, 37, 79, 11] {
            old.process(n);
            l[offset..offset + n].copy_from_slice(&old.out_l[..n]);
            r[offset..offset + n].copy_from_slice(&old.out_r[..n]);
            offset += n;
        }
        for i in 0..128 {
            assert_eq!(
                current.out_l[i].to_bits(),
                l[i].to_bits(),
                "first L sample {}",
                block * 128 + i
            );
            assert_eq!(
                current.out_r[i].to_bits(),
                r[i].to_bits(),
                "first R sample {}",
                block * 128 + i
            );
        }
    }
}
