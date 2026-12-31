use dubtracker_engine::{engine::Engine, params::Params, song::Song};
use std::mem::{offset_of, size_of};
fn main() {
    println!(
        "Engine={} Params={} Song={} frame={} songs={} params={} voices={}",
        size_of::<Engine>(),
        size_of::<Params>(),
        size_of::<Song>(),
        offset_of!(Engine, frame),
        offset_of!(Engine, songs),
        offset_of!(Engine, params),
        offset_of!(Engine, voices)
    );
}
