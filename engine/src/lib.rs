//! Dubtracker's single-threaded, import-free C ABI. Native clients use `Engine`
//! directly; ABI pointers are 32-bit WebAssembly linear-memory offsets.
mod insert_fx;
mod inserts;
mod jump_lfo;
#[rustfmt::skip]
#[allow(clippy::match_like_matches_macro)]
pub mod contract;
mod dsp;
pub mod engine;
mod glue;
mod limiter;
mod membrane;
mod memory;
mod noise;
mod note_chase;
mod oversampling;
pub mod params;
pub mod sample;
pub mod scheduler;
mod shaping;
pub mod song;
mod sub_drive;
mod voice;
use contract::err;
use engine::Engine;
use std::cell::UnsafeCell;
struct Singleton(UnsafeCell<Option<Box<Engine>>>);
// The host must serialize ABI calls. An AudioWorklet's wasm instance is single-threaded.
unsafe impl Sync for Singleton {}
static ENGINE: Singleton = Singleton(UnsafeCell::new(None));
fn with<R>(fallback: R, f: impl FnOnce(&mut Engine) -> R) -> R {
    unsafe {
        match (&mut *ENGINE.0.get()).as_deref_mut() {
            Some(e) => f(e),
            None => fallback,
        }
    }
}
#[no_mangle]
pub extern "C" fn dt_abi_version() -> u32 {
    contract::ABI_VERSION
}
#[no_mangle]
pub extern "C" fn dt_init(sample_rate: f32, sample_pool_floats: u32) -> i32 {
    if !sample_rate.is_finite() || !(22050. ..=192000.).contains(&sample_rate) {
        return err::BAD_SAMPLE_RATE;
    }
    unsafe {
        let slot = &mut *ENGINE.0.get();
        if slot.is_some() {
            return err::BAD_HEADER;
        }
        let engine = match Engine::try_new(sample_rate, sample_pool_floats as usize)
            .and_then(memory::boxed)
        {
            Ok(engine) => engine,
            Err(code) => return code,
        };
        *slot = Some(engine);
    }
    err::OK
}
#[no_mangle]
pub extern "C" fn dt_upload_ptr() -> u32 {
    with(0, |e| e.upload.as_mut_ptr() as usize as u32)
}
#[no_mangle]
pub extern "C" fn dt_load_song(len: u32, mode: u32, revision: u32) -> i32 {
    with(err::NOT_INITIALISED, |e| {
        e.load(len as usize, mode, revision)
    })
}
#[no_mangle]
pub extern "C" fn dt_play(order_index: u32, row: u32) {
    with((), |e| e.play(order_index as usize, row as usize));
}
#[no_mangle]
pub extern "C" fn dt_play_chased(order_index: u32, row: u32, generation: u32) -> i32 {
    with(err::NOT_INITIALISED, |e| {
        e.play_chased(order_index as usize, row as usize, generation)
    })
}
#[no_mangle]
pub extern "C" fn dt_play_chased_preroll(
    order_index: u32,
    row: u32,
    generation: u32,
    preroll_rows: u32,
) -> i32 {
    with(err::NOT_INITIALISED, |e| {
        e.play_chased_preroll(order_index as usize, row as usize, generation, preroll_rows)
    })
}
#[no_mangle]
pub extern "C" fn dt_stop() {
    with((), |e| e.stop());
}
#[no_mangle]
pub extern "C" fn dt_panic() {
    with((), |e| e.panic());
}
#[no_mangle]
pub extern "C" fn dt_set_loop_pattern(on: u32) {
    with((), |e| e.set_loop(on != 0));
}
#[no_mangle]
pub extern "C" fn dt_set_live(id: u32, value: f32) {
    with((), |e| e.set_live(id, value));
}
#[no_mangle]
pub extern "C" fn dt_preview_on(channel: u32, note: u32, instrument: u32, chord: u32, volume: u32) {
    with((), |e| {
        e.preview_on(channel, note, instrument, chord, volume)
    });
}
#[no_mangle]
pub extern "C" fn dt_preview_off(channel: u32) {
    with((), |e| e.preview_off(channel));
}
#[no_mangle]
pub extern "C" fn dt_process(frames: u32) -> i32 {
    with(err::NOT_INITIALISED, |e| e.process(frames as usize))
}
#[no_mangle]
pub extern "C" fn dt_out_l() -> u32 {
    with(0, |e| e.out_l.as_ptr() as usize as u32)
}
#[no_mangle]
pub extern "C" fn dt_out_r() -> u32 {
    with(0, |e| e.out_r.as_ptr() as usize as u32)
}
#[no_mangle]
pub extern "C" fn dt_status() -> u32 {
    with(0, |e| e.status.as_ptr() as usize as u32)
}
#[no_mangle]
pub extern "C" fn dt_status_ack() {
    with((), |e| e.ack());
}

#[no_mangle]
pub extern "C" fn dt_sample_alloc(slot: u32, frames: u32, channels: u32, rate: f32) -> i32 {
    with(err::NOT_INITIALISED, |e| {
        e.sample_alloc(slot, frames, channels, rate)
    })
}
#[no_mangle]
pub extern "C" fn dt_sample_write(slot: u32, offset_floats: u32, count_floats: u32) -> i32 {
    with(err::NOT_INITIALISED, |e| {
        e.sample_write(slot, offset_floats, count_floats)
    })
}
#[no_mangle]
pub extern "C" fn dt_sample_commit(slot: u32) -> i32 {
    with(err::NOT_INITIALISED, |e| e.sample_commit(slot))
}
#[no_mangle]
pub extern "C" fn dt_sample_free(slot: u32) -> i32 {
    with(err::NOT_INITIALISED, |e| e.sample_free(slot))
}

#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_membrane_occupancy() -> u32 {
    with(0, |e| e.voices.membrane_occupancy())
}

#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_occupancy() -> u32 {
    with(0, |e| {
        e.voices.count() | ((e.voices.tail_count() as u32) << 8)
    })
}

#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_peak_occupancy() -> u32 {
    with(0, |e| e.voices.bench_peak_occupancy)
}

mod width;

#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_lane_counts() -> u32 {
    with(0, |e| e.params.bench_lane_counts())
}
#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_kick_occupancy() -> u32 {
    with(0, |e| e.voices.bench_kick_occupancy())
}

#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_preview_scaled(
    ch: u32,
    note: u32,
    instrument: u32,
    chord: u32,
    volume: u32,
    scale: f32,
) {
    if (0.0625..=15.9375).contains(&scale) {
        with((), |e| {
            e.preview_scaled(ch, note, instrument, chord, volume, scale)
        });
    }
}

#[cfg(target_arch = "wasm32")]
mod lane_power;

#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_strip_count() -> u32 {
    with(0, |e| e.bench_strip_count())
}

// Component timing only. The host must call apply only after successful decode;
// production keeps the single synchronous, transactional dt_load_song call.
#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_decode_load(len: u32, mode: u32) -> i32 {
    with(err::NOT_INITIALISED, |e| {
        e.bench_decode_load(len as usize, mode)
    })
}
#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_apply_load(mode: u32, revision: u32) -> i32 {
    with(err::NOT_INITIALISED, |e| e.apply_load(mode, revision))
}

// Diagnostic only: target-specific M19 capacity costs, not production ABI.
#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_m19_layout(index: u32) -> u32 {
    match index {
        0 => std::mem::size_of::<Option<voice::Voice>>() as u32,
        1 => std::mem::size_of::<Option<membrane::Patch>>() as u32,
        2 => std::mem::size_of::<song::Song>() as u32,
        3 => std::mem::size_of::<engine::Engine>() as u32,
        _ => 0,
    }
}
#[cfg(test)]
#[test]
fn m19_cache_layout() {
    println!(
        "Option<Voice>={} Option<Patch>={} added_caches={}",
        std::mem::size_of::<Option<voice::Voice>>(),
        std::mem::size_of::<Option<membrane::Patch>>(),
        288 * std::mem::size_of::<Option<voice::Voice>>()
            + 48 * std::mem::size_of::<Option<membrane::Patch>>()
    );
}
