use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering};
struct Count;
static BYTES: AtomicUsize = AtomicUsize::new(0);
static ALLOCS: AtomicUsize = AtomicUsize::new(0);
unsafe impl GlobalAlloc for Count {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        let p = System.alloc(l);
        if !p.is_null() {
            BYTES.fetch_add(l.size(), Ordering::Relaxed);
            ALLOCS.fetch_add(1, Ordering::Relaxed);
        }
        p
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        BYTES.fetch_sub(l.size(), Ordering::Relaxed);
        System.dealloc(p, l);
    }
}
#[global_allocator]
static A: Count = Count;
fn main() {
    let b = std::fs::read(std::env::args().nth(1).expect("fixture")).unwrap();
    let before = BYTES.load(Ordering::Relaxed);
    let mut e = dubtracker_engine::engine::Engine::try_new(48000., 4096).unwrap();
    let bytes = BYTES.load(Ordering::Relaxed) - before;
    let allocs = ALLOCS.load(Ordering::Relaxed);
    for rev in 1..=10 {
        e.upload[..b.len()].copy_from_slice(&b);
        assert_eq!(e.load(b.len(), 1, rev), 0);
        e.play(0, 0);
        e.preview_on(0, 33, 64, 15, 32);
        for _ in 0..100 {
            e.process(128);
        }
        assert_eq!(e.play_chased_preroll(0, 32, rev, 16), 0);
        for _ in 0..100 {
            e.process(128);
        }
    }
    assert_eq!(ALLOCS.load(Ordering::Relaxed), allocs);
    println!(
        "owned_heap={bytes} engine_stack={} song={} post_init_allocations=0",
        std::mem::size_of_val(&e),
        std::mem::size_of::<dubtracker_engine::song::Song>()
    );
}
