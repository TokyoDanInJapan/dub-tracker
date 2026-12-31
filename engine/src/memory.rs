//! Fallible construction helpers. Only initialization calls these.
use crate::contract::err;

pub fn filled<T: Clone>(len: usize, value: T) -> Result<Box<[T]>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(len).map_err(|_| err::OUT_OF_MEMORY)?;
    v.resize(len, value);
    Ok(v.into_boxed_slice())
}

/// Silence for delay lines. The allocator's zeroed pages are not written, so
/// memory that no effect uses stays untouched.
pub fn zeroed(len: usize) -> Result<Box<[f32]>, i32> {
    if len == 0 {
        return Ok(Box::default());
    }
    let layout = std::alloc::Layout::array::<f32>(len).map_err(|_| err::OUT_OF_MEMORY)?;
    // All-zero bits are 0.0, and the box frees with the same layout.
    unsafe {
        let p = std::alloc::alloc_zeroed(layout).cast::<f32>();
        if p.is_null() {
            return Err(err::OUT_OF_MEMORY);
        }
        Ok(Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, len)))
    }
}

pub fn boxed<T>(value: T) -> Result<Box<T>, i32> {
    let layout = std::alloc::Layout::new::<T>();
    // Engine is nonzero-sized. Allocation failure must not invoke the aborting
    // Box allocator; a failed init leaves the singleton available for retry.
    unsafe {
        let p = std::alloc::alloc(layout).cast::<T>();
        if p.is_null() {
            return Err(err::OUT_OF_MEMORY);
        }
        p.write(value);
        Ok(Box::from_raw(p))
    }
}

pub fn array<T, const N: usize>(mut f: impl FnMut(usize) -> Result<T, i32>) -> Result<[T; N], i32> {
    let mut values: [Option<T>; N] = std::array::from_fn(|_| None);
    for (i, v) in values.iter_mut().enumerate() {
        *v = Some(f(i)?);
    }
    Ok(values.map(Option::unwrap))
}
