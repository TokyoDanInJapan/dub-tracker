//! Exercise the actual exports, including every fallible init allocation.
use dubtracker_engine::{
    contract::{self as c, err},
    *,
};
use std::{
    alloc::{GlobalAlloc, Layout, System},
    cell::Cell,
};
thread_local! {
    static TRACK: Cell<bool> = const { Cell::new(false) };
    static CALLS: Cell<usize> = const { Cell::new(0) };
    static FAIL: Cell<usize> = const { Cell::new(0) };
}
struct Allocator;
fn reject() -> bool {
    TRACK.with(|t| t.get())
        && CALLS.with(|n| {
            n.set(n.get() + 1);
            FAIL.with(|f| f.get() == n.get())
        })
}
unsafe impl GlobalAlloc for Allocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if reject() {
            std::ptr::null_mut()
        } else {
            System.alloc(layout)
        }
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        if reject() {
            std::ptr::null_mut()
        } else {
            System.alloc_zeroed(layout)
        }
    }
    unsafe fn realloc(&self, p: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        if reject() {
            std::ptr::null_mut()
        } else {
            System.realloc(p, layout, size)
        }
    }
    unsafe fn dealloc(&self, p: *mut u8, layout: Layout) {
        System.dealloc(p, layout)
    }
}
#[global_allocator]
static ALLOC: Allocator = Allocator;
#[test]
fn fallible_init_and_every_sample_export_allocate_only_during_init() {
    assert_eq!(dt_sample_alloc(0, 1, 1, 48000.), err::NOT_INITIALISED);
    assert_eq!(dt_sample_write(0, 0, 1), err::NOT_INITIALISED);
    assert_eq!(dt_sample_commit(0), err::NOT_INITIALISED);
    assert_eq!(dt_sample_free(0), err::NOT_INITIALISED);
    assert_eq!(dt_init(f32::NAN, 1024), err::BAD_SAMPLE_RATE);
    assert_eq!(
        dt_init(48000., c::MAX_SAMPLE_POOL_FLOATS as u32 + 1),
        err::BAD_SAMPLE_POOL_SIZE
    );
    let mut succeeded = false;
    for n in 1..256 {
        CALLS.set(0);
        FAIL.set(n);
        TRACK.set(true);
        let code = dt_init(48000., 16384);
        TRACK.set(false);
        if code == 0 {
            assert_eq!(CALLS.get(), n - 1);
            succeeded = true;
            break;
        }
        assert_eq!(code, err::OUT_OF_MEMORY);
        assert_eq!(dt_process(1), err::NOT_INITIALISED);
    }
    assert!(succeeded);
    CALLS.set(0);
    FAIL.set(0);
    TRACK.set(true);
    assert_eq!(dt_init(48000., 16384), err::BAD_HEADER);
    for slot in [0, 31, 32, 63] {
        assert_eq!(dt_sample_alloc(slot, 2048, 2, 48000.), 0);
        assert_eq!(dt_sample_commit(slot), err::BAD_SAMPLE_STATE);
        assert_eq!(dt_sample_write(slot, 0, 4097), err::BAD_SAMPLE_RANGE);
        assert_eq!(dt_sample_write(slot, 1, 1), err::BAD_SAMPLE_RANGE);
        assert_eq!(dt_sample_write(slot, 0, 2048), 0); // upload is zero-filled at init
        assert_eq!(dt_sample_commit(slot), err::BAD_SAMPLE_STATE);
        assert_eq!(dt_sample_write(slot, 0, 1), err::BAD_SAMPLE_RANGE);
        assert_eq!(dt_sample_write(slot, 2048, 2048), 0);
        assert_eq!(dt_sample_commit(slot), 0);
        assert_eq!(dt_sample_commit(slot), err::BAD_SAMPLE_STATE);
        assert_eq!(dt_sample_write(slot, 4096, 1), err::BAD_SAMPLE_STATE);
        assert_eq!(dt_sample_alloc(slot, 4096, 1, 48000.), 0);
        assert_eq!(dt_sample_write(slot, 0, 4096), 0);
        assert_eq!(dt_sample_commit(slot), 0);
    }
    assert_eq!(dt_sample_alloc(3, 1, 1, 48000.), err::SAMPLE_POOL_FULL);
    assert_eq!(dt_sample_alloc(0, u32::MAX, 2, 48000.), err::BAD_SAMPLE);
    assert_eq!(dt_sample_alloc(0, 1, 1, f32::INFINITY), err::BAD_SAMPLE);
    for slot in [64, u32::MAX] {
        assert_eq!(dt_sample_alloc(slot, 1, 1, 48000.), err::BAD_SAMPLE);
        assert_eq!(dt_sample_write(slot, 0, 1), err::BAD_SAMPLE);
        assert_eq!(dt_sample_commit(slot), err::BAD_SAMPLE);
        assert_eq!(dt_sample_free(slot), err::BAD_SAMPLE);
    }
    for slot in [0, 31, 32, 63] {
        assert_eq!(dt_sample_free(slot), 0);
        assert_eq!(dt_sample_free(slot), 0);
        assert_eq!(dt_sample_write(slot, 0, 1), err::BAD_SAMPLE_STATE);
        assert_eq!(dt_sample_commit(slot), err::BAD_SAMPLE_STATE);
    }
    dt_stop();
    dt_panic();
    dt_status_ack();
    assert_eq!(dt_process(128), 0);
    TRACK.set(false);
    assert_eq!(CALLS.get(), 0);
}
