mod common;
mod m14_common;
use common::Blob;
use dubtracker_engine::{contract as c, song::Song};
#[test]
fn bias_version_legacy_reserved_bytes_and_v14_validation() {
    assert_eq!(c::BLOB_VERSION, 19);
    assert_eq!(c::ABI_VERSION, 6);
    assert_eq!(c::STATUS_VERSION, 7);
    assert_eq!(c::blob::ACCEPTED_VERSIONS, &(1..=19).collect::<Vec<_>>());
    let p = c::inst_sub::SPECS.iter().find(|p| p.index == 20).unwrap();
    assert_eq!(
        (p.min, p.max, p.default, p.legacy, p.smooth_ms),
        (0., 0.4, 0.2, 0.2, 20.)
    );
    assert_eq!(p.since, 14);
    assert!(matches!(p.curve, c::Curve::Lin));
    assert!(matches!(p.automation, c::Automation::None));
    for version in 1..=14 {
        let mut b = if version < 7 {
            Blob::new(1, &[0])
        } else {
            Blob::v8(1, &[0])
        };
        if version < 7 {
            // Use the existing frozen historical layout, including its lane suffix.
            b.bytes = std::fs::read(format!("tests/fixtures/m13/v{version}.dubt")).unwrap();
        } else if version < 12 {
            b.bytes = std::fs::read(format!("tests/fixtures/m13/v{version}.dubt")).unwrap();
        } else {
            b.u16(4, 12);
            if version >= 13 {
                b = m14_common::sparse(b);
            }
        }
        b.u16(4, version);
        let base = if version < 7 { 1344 } else { 2368 };
        // Install a sub with every parameter valid for this version.
        b.bytes[base..base + 256].fill(0);
        b.u32(base, 4);
        for spec in c::instrument_specs(4).unwrap() {
            if spec.since <= version {
                b.f32(base + 4 + spec.index * 4, spec.default);
            }
        }
        for value in [0., 0.1, 0.2, 0.3, 0.4, f32::NAN, f32::INFINITY, -1., 1.] {
            b.f32(base + 4 + 20 * 4, value);
            let mut song = Song::default();
            let result = song.decode(&b.bytes);
            if version <= 13 {
                assert_eq!(result, Ok(()), "version {version}, value {value}");
                assert_eq!(song.instruments[0].p[20], 0.2);
            } else if value.is_finite() && (0. ..=0.4).contains(&value) {
                assert_eq!(result, Ok(()));
                assert_eq!(song.instruments[0].p[20], value);
            } else {
                assert!(result.is_err());
            }
        }
    }
}
