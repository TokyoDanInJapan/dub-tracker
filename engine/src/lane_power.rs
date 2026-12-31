//! Exact positive-base, unit-exponent specialisation of Rust's wasm powf.
//! Only the base-dependent logarithm is prepared; the exponent-dependent
//! operations retain their original f32 ordering and rounding. Native lanes
//! continue to call the platform powf. No polynomial or coefficient is changed.
//!
//! Source: rust-lang/compiler-builtins, libm/src/math/powf.rs (fdlibm).
//! https://github.com/rust-lang/compiler-builtins/blob/main/libm/src/math/powf.rs
/*
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 * Developed at SunPro, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this software is freely
 * granted, provided that this notice is preserved.
 * Conversion to float by Ian Lance Taylor, Cygnus Support.
 */
use crate::contract as c;

#[derive(Clone, Copy)]
pub(crate) struct Power {
    base: f32,
    hi: f32,
    lo: f32,
}
impl Power {
    pub(crate) const EMPTY: Self = Self {
        base: 1.,
        hi: 0.,
        lo: 0.,
    };
    pub(crate) const fn new(base: f32) -> Self {
        // Checked during constant evaluation of the generated spec tables.
        assert!(base >= 1. && base < 18446744073709551616.);
        let bits = base.to_bits();
        let mut n = (bits >> 23) as i32 - 127;
        let j = bits & 0x007fffff;
        let mut ix = j | 0x3f800000;
        let k = if j <= 0x1cc471 {
            0
        } else if j < 0x5db3d7 {
            1
        } else {
            n += 1;
            ix -= 0x00800000;
            0
        };
        let bp = [1., 1.5][k];
        let dp_h = [0., f32::from_bits(0x3f15c000)][k];
        let dp_l = [0., f32::from_bits(0x35d1cfdc)][k];
        let ax = f32::from_bits(ix);
        let u = ax - bp;
        let v = 1. / (ax + bp);
        let s = u * v;
        let s_h = f32::from_bits(s.to_bits() & 0xfffff000);
        let t_h =
            f32::from_bits(((ix >> 1) & 0xfffff000 | 0x20000000) + 0x00400000 + ((k as u32) << 21));
        let t_l = ax - (t_h - bp);
        let s_l = v * ((u - s_h * t_h) - s_h * t_l);
        let s2 = s * s;
        let mut r = s2
            * s2
            * (f32::from_bits(0x3f19999a)
                + s2 * (f32::from_bits(0x3edb6db7)
                    + s2 * (f32::from_bits(0x3eaaaaab)
                        + s2 * (f32::from_bits(0x3e8ba305)
                            + s2 * (f32::from_bits(0x3e6c3255)
                                + s2 * f32::from_bits(0x3e53f142))))));
        r += s_l * (s_h + s);
        let s2 = s_h * s_h;
        let t_h = f32::from_bits((3. + s2 + r).to_bits() & 0xfffff000);
        let t_l = r - ((t_h - 3.) - s2);
        let u = s_h * t_h;
        let v = s_l * t_h + t_l * s;
        let p_h = f32::from_bits((u + v).to_bits() & 0xfffff000);
        let p_l = v - (p_h - u);
        let z_h = f32::from_bits(0x3f764000) * p_h;
        let z_l = f32::from_bits(0xb8f623c6) * p_h + p_l * f32::from_bits(0x3f76384f) + dp_l;
        let t = n as f32;
        let hi = f32::from_bits((((z_h + z_l) + dp_h) + t).to_bits() & 0xfffff000);
        let lo = z_l - (((hi - t) - dp_h) - z_h);
        Self { base, hi, lo }
    }
    #[inline(always)]
    pub fn value(self, y: f32) -> f32 {
        // Every prepared base comes from the immutable parameter table;
        // PlayingLane::normalized clamps every finite interpolation to [0,1].
        // The exponent-dependent arithmetic below is still the original powf.
        debug_assert!((1. ..18446744073709551616.).contains(&self.base));
        debug_assert!((0. ..=1.).contains(&y));
        if y == 0. || self.base == 1. {
            return 1.;
        }
        if y == 1. {
            return self.base;
        }
        if y == 0.5 {
            return self.base.sqrt();
        }
        let y1 = f32::from_bits(y.to_bits() & 0xfffff000);
        let p_l = (y - y1) * self.hi + y * self.lo;
        let mut p_h = y1 * self.hi;
        let z = p_l + p_h;
        let j = z.to_bits() as i32;
        let i = j & 0x7fffffff;
        let k = (i >> 23) - 127;
        let mut n = 0;
        if i > 0x3f000000 {
            n = j + (0x00800000 >> (k + 1));
            let k = ((n & 0x7fffffff) >> 23) - 127;
            let t = f32::from_bits(n as u32 & !(0x007fffff >> k));
            n = ((n & 0x007fffff) | 0x00800000) >> (23 - k);
            if j < 0 {
                n = -n;
            }
            p_h -= t;
        }
        let t = f32::from_bits((p_l + p_h).to_bits() & 0xffff8000);
        let u = t * f32::from_bits(0x3f317200);
        let v = (p_l - (t - p_h)) * f32::from_bits(0x3f317218) + t * f32::from_bits(0x35bfbe8c);
        let z = u + v;
        let w = v - (z - u);
        let t = z * z;
        let t1 = z - t
            * (f32::from_bits(0x3e2aaaab)
                + t * (f32::from_bits(0xbb360b61)
                    + t * (f32::from_bits(0x388ab355)
                        + t * (f32::from_bits(0xb5ddea0e) + t * f32::from_bits(0x3331bb4c)))));
        let r = (z * t1) / (t1 - 2.) - (w + z * w);
        let z = 1. - (r - z);
        f32::from_bits((z.to_bits() as i32 + (n << 23)) as u32)
    }
}
const fn powers(specs: &[c::ParamSpec]) -> [Power; 64] {
    let mut out = [Power::EMPTY; 64];
    let mut i = 0;
    while i < specs.len() {
        let s = &specs[i];
        if matches!(s.curve, c::Curve::Exp) {
            out[s.index] = Power::new(s.max / s.min);
        }
        i += 1;
    }
    out
}
const GLOBAL: [Power; 64] = powers(c::global::SPECS);
const CHANNEL: [Power; 64] = powers(c::channel::SPECS);
pub(crate) fn for_target(target: usize) -> Power {
    if target < 64 {
        GLOBAL[target]
    } else {
        c::param_id::decode_channel_param_id(target as u32)
            .map_or(Power::EMPTY, |(_, i, _)| CHANNEL[i as usize])
    }
}

// Differential diagnostic against this toolchain's untouched wasm powf.
// Include every point value, adjacent floats, tiny exponents and random unit
// floats for every exponential curve, including exact 0, 0.5 and 1.
#[cfg(feature = "bench-internals")]
#[no_mangle]
pub extern "C" fn dt_bench_lane_power_check() -> u32 {
    for power in GLOBAL.into_iter().chain(CHANNEL) {
        let mut rng = 1u32;
        for i in 0..262144u32 {
            rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
            let n = match i % 4 {
                0 => (i / 4).min(65534) as f32 / 65534.,
                1 => f32::from_bits(
                    ((i / 4).min(65534) as f32 / 65534.)
                        .to_bits()
                        .saturating_sub(1),
                ),
                2 => f32::from_bits(rng % 0x3f800001),
                _ => (rng as f64 / u32::MAX as f64) as f32,
            };
            if power.value(n).to_bits() != power.base.powf(n).to_bits() {
                return i + 1;
            }
        }
        for n in [0., 0.5, 1.] {
            if power.value(n).to_bits() != power.base.powf(n).to_bits() {
                return u32::MAX;
            }
        }
    }
    0
}
