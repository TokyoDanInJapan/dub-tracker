use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering};
struct Count;
static BYTES: AtomicUsize = AtomicUsize::new(0);
unsafe impl GlobalAlloc for Count {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        let p = System.alloc(l);
        if !p.is_null() {
            BYTES.fetch_add(l.size(), Ordering::Relaxed);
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
    let before = BYTES.load(Ordering::Relaxed);
    let e = dubtracker_engine::engine::Engine::try_new(48000., 0).unwrap();
    let bytes = BYTES.load(Ordering::Relaxed) - before;
    println!(
        "owned_heap={bytes} engine_stack={} params={} song={} hit={}",
        std::mem::size_of_val(&e),
        std::mem::size_of::<dubtracker_engine::params::Params>(),
        std::mem::size_of::<dubtracker_engine::song::Song>(),
        std::mem::size_of::<dubtracker_engine::scheduler::Hit>()
    );
}
