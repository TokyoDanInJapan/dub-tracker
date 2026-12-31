//! Bounded stereo insert lifecycle. Settings never contain audio histories.
use crate::contract::insert_eq;
use crate::insert_fx::Fx;
use crate::{
    dsp::{Bell, StereoSvf},
    song::Insert,
};
#[derive(Clone, Copy, Default)]
pub(crate) struct Fade {
    pub value: f32,
    pub target: f32,
    start: f32,
    age: u32,
    frames: u32,
}
impl Fade {
    pub fn new(value: f32, frames: u32) -> Self {
        Self {
            value,
            target: value,
            start: value,
            age: frames,
            frames: frames.max(1),
        }
    }
    pub fn retarget(&mut self, target: f32) {
        if target != self.target {
            self.start = self.value;
            self.target = target;
            self.age = 0;
        }
    }
    pub fn tick(&mut self) {
        if self.age < self.frames {
            self.age += 1;
            self.value = if self.age == self.frames {
                self.target
            } else {
                self.start + (self.target - self.start) * self.age as f32 / self.frames as f32
            };
        }
    }
    pub fn settled(&self) -> bool {
        self.age == self.frames
    }
}
#[inline]
pub(crate) fn blend(dry: f32, wet: f32, weight: f32) -> f32 {
    if weight == 0. {
        dry
    } else if weight == 1. {
        wet
    } else {
        dry + weight * (wet - dry)
    }
}
#[derive(Clone, Copy, Default)]
pub(crate) struct EqPath {
    bell: Bell,
    sections: [StereoSvf; 2],
    pub topology: (u8, u8),
    configuration: Option<[u32; 4]>,
    k: f32,
    a: f32,
    db: f32,
}
impl EqPath {
    pub fn topology(p: &[f32; 15]) -> (u8, u8) {
        let shape = p[insert_eq::SHAPE] as u8;
        (
            shape,
            if matches!(shape, 3 | 4) {
                p[insert_eq::SLOPE] as u8
            } else {
                0
            },
        )
    }
    pub fn new(topology: (u8, u8), p: &[f32; 15], sr: f32) -> Self {
        let mut path = Self {
            topology,
            ..Self::default()
        };
        path.configure(p, sr);
        path
    }
    pub fn configure(&mut self, p: &[f32; 15], sr: f32) {
        if self.topology.0 == 0 {
            self.bell
                .configure_q(p[insert_eq::HZ], p[insert_eq::DB], p[insert_eq::Q], sr);
            return;
        }
        let key = [
            p[insert_eq::HZ].to_bits(),
            p[insert_eq::DB].to_bits(),
            p[insert_eq::Q].to_bits(),
            p[insert_eq::SHELF_SLOPE].to_bits(),
        ];
        if self.configuration == Some(key) {
            return;
        }
        self.configuration = Some(key);
        let g0 = (std::f32::consts::PI * p[insert_eq::HZ].min(0.45 * sr) / sr).tan();
        self.db = p[insert_eq::DB];
        let (g, k) = if matches!(self.topology.0, 1 | 2) {
            self.a = 10f32.powf(p[insert_eq::DB] / 40.);
            let k = ((self.a + 1. / self.a) * (1. / p[insert_eq::SHELF_SLOPE] - 1.) + 2.).sqrt();
            (
                if self.topology.0 == 1 {
                    g0 / self.a.sqrt()
                } else {
                    g0 * self.a.sqrt()
                },
                k,
            )
        } else {
            (g0, 1. / p[insert_eq::Q])
        };
        self.k = k;
        for section in &mut self.sections {
            section.configure_g(g, k);
        }
    }
    pub fn is_idle(&self) -> bool {
        if self.topology.0 == 0 {
            self.bell.is_idle()
        } else {
            self.sections.iter().all(StereoSvf::is_idle)
        }
    }
    #[inline]
    pub fn process(&mut self, x: [f32; 2]) -> [f32; 2] {
        if self.topology.0 == 0 {
            return [self.bell.process(0, x[0]), self.bell.process(1, x[1])];
        }
        self.process_other(x)
    }
    fn process_other(&mut self, x: [f32; 2]) -> [f32; 2] {
        match self.topology.0 {
            1 => self.process_shape::<1>(x),
            2 => self.process_shape::<2>(x),
            3 => self.process_shape::<3>(x),
            4 => self.process_shape::<4>(x),
            5 => self.process_shape::<5>(x),
            _ => self.process_shape::<255>(x),
        }
    }
    #[inline(always)]
    fn process_shape<const SHAPE: u8>(&mut self, mut x: [f32; 2]) -> [f32; 2] {
        for section in &mut self.sections[..1 + self.topology.1 as usize] {
            for (side, y) in x.iter_mut().enumerate() {
                let (low, band) = section.process(side, *y);
                *y = match SHAPE {
                    1 if self.db != 0. => {
                        *y + self.k * (self.a - 1.) * band + (self.a * self.a - 1.) * low
                    }
                    2 if self.db != 0. => {
                        self.a * self.a * *y
                            + self.k * (self.a - self.a * self.a) * band
                            + (1. - self.a * self.a) * low
                    }
                    3 => *y - self.k * band - low,
                    4 => low,
                    5 => *y - self.k * band,
                    _ => *y,
                };
            }
        }
        x
    }
}
/// What an effect can use besides its own state: transport, a read-only view
/// of every channel's bus before its strip, and the channel's chorus lines.
#[allow(dead_code)]
pub(crate) struct Context<'a> {
    pub sr: f32,
    pub frame: u64,
    pub beats: f64,
    pub bpm: f32,
    pub channel: usize,
    pub slot: usize,
    pub buses: &'a [[f32; 2]],
    /// Four slots of two sides each, one after the other.
    pub lines: &'a mut [f32],
}
#[derive(Clone, Copy, Default)]
pub(crate) struct Slot {
    pub kind: u32,
    paths: [EqPath; 2],
    fx: Fx,
    on: Fade,
    topology: Fade,
    weight: f32,
    active: bool,
    moving: bool,
    mode: u8,
}
impl Slot {
    pub fn install(&mut self, record: Insert, sr: f32, edit: bool) {
        *self = Self::default();
        self.kind = record.kind;
        let frames = (0.010 * sr).ceil() as u32;
        self.on = Fade::new(if edit { 0. } else { record.p[insert_eq::ON] }, frames);
        self.topology = Fade::new(1., frames);
        if record.kind != Insert::EMPTY_KIND {
            self.on.retarget(record.p[insert_eq::ON]);
            if !edit && record.p[insert_eq::ON] != 0. {
                self.start(&record.p, sr);
            }
        }
        self.weight = self.on.value * record.p[insert_eq::MIX];
        self.update_mode();
    }
    fn start(&mut self, p: &[f32; 15], sr: f32) {
        if self.kind == insert_eq::TYPE_ID {
            self.paths[0] = EqPath::new(EqPath::topology(p), p, sr);
        } else {
            self.fx = Fx::new(self.kind, p, sr);
        }
        self.active = true;
    }
    pub fn is_moving(&self) -> bool {
        self.moving
    }
    #[inline]
    pub fn prepare_if_changed(&mut self, p: &[f32; 15], sr: f32, refresh: bool, changed: bool) {
        if changed || refresh || self.moving {
            self.prepare(p, sr, refresh);
        }
    }
    pub fn clear(&mut self, p: [f32; 15], sr: f32) {
        self.install(Insert { kind: self.kind, p }, sr, false);
    }
    /// Advance on/topology clocks even when zero histories permit audio skipping.
    pub fn prepare(&mut self, p: &[f32; 15], sr: f32, refresh: bool) {
        self.on.retarget(p[insert_eq::ON]);
        self.on.tick();
        self.weight = self.on.value * p[insert_eq::MIX];
        if self.on.value == 0. && self.on.target == 0. {
            if self.active {
                self.paths = [EqPath::default(); 2];
                self.fx = Fx::None;
                self.active = false;
            }
            self.topology = Fade::new(1., self.on.frames);
            self.moving = false;
            self.update_mode();
            return;
        }
        if !self.active {
            self.start(p, sr);
        }
        if self.kind != insert_eq::TYPE_ID {
            self.moving = self.fx.prepare(p, sr, refresh) || !self.on.settled();
            self.update_mode();
            return;
        }
        let wanted = EqPath::topology(p);
        if self.topology.settled() && wanted != self.paths[0].topology {
            self.paths[1] = EqPath::new(wanted, p, sr);
            self.topology = Fade::new(0., self.on.frames);
            self.topology.retarget(1.);
        }
        let fading = !self.topology.settled();
        self.topology.tick();
        if fading && self.topology.settled() {
            self.paths[0] = self.paths[1];
            self.paths[1] = EqPath::default();
        }
        // Keep a coalesced topology request awake after its predecessor ends.
        self.moving =
            !self.on.settled() || !self.topology.settled() || wanted != self.paths[0].topology;
        if refresh {
            self.paths[0].configure(p, sr);
            if !self.topology.settled() {
                self.paths[1].configure(p, sr);
            }
        }
        self.update_mode();
    }
    fn update_mode(&mut self) {
        self.mode = if !self.active {
            0
        } else if self.kind != insert_eq::TYPE_ID {
            3
        } else if self.topology.settled() && self.paths[0].topology.0 == 0 && self.weight == 1. {
            1
        } else {
            2
        };
    }
    pub fn is_idle(&self) -> bool {
        !self.active
            || (self.fx.is_idle()
                && self.paths[0].is_idle()
                && (self.topology.settled() || self.paths[1].is_idle()))
    }
    #[inline]
    pub fn process_stereo(&mut self, dry: [f32; 2], context: &mut Context<'_>) -> [f32; 2] {
        if self.mode == 0 {
            return dry;
        }
        if self.mode == 1 {
            let bell = &mut self.paths[0].bell;
            return [bell.process(0, dry[0]), bell.process(1, dry[1])];
        }
        if self.mode == 3 {
            let frames = context.lines.len() / 4;
            let line = &mut context.lines[context.slot * frames..][..frames];
            let wet = self.fx.process(dry, context.buses, line);
            return [
                blend(dry[0], wet[0], self.weight),
                blend(dry[1], wet[1], self.weight),
            ];
        }
        let mut wet = self.paths[0].process(dry);
        if !self.topology.settled() {
            let incoming = self.paths[1].process(dry);
            for side in 0..2 {
                wet[side] = blend(wet[side], incoming[side], self.topology.value);
            }
        }
        [
            blend(dry[0], wet[0], self.weight),
            blend(dry[1], wet[1], self.weight),
        ]
    }
}
/// One call per occupied strip keeps type dispatch out of the legacy strip
/// loop. Slot order and every stereo operation remain sample ordered.
#[inline]
pub(crate) fn process_chain(
    slots: &mut [Slot; 4],
    occupied: u8,
    strip: [f32; 2],
    context: Context<'_>,
) -> [f32; 2] {
    // A single settled bell needs neither array-return dispatch nor endpoint
    // blending. Keep the original Bell arithmetic in the strip's registers.
    if occupied.is_power_of_two() {
        let slot = &mut slots[occupied.trailing_zeros() as usize];
        if slot.mode == 1 {
            let bell = &mut slot.paths[0].bell;
            return [bell.process(0, strip[0]), bell.process(1, strip[1])];
        }
    }
    process_chain_general(slots, occupied, strip, context)
}
#[inline(never)]
fn process_chain_general(
    slots: &mut [Slot; 4],
    mut occupied: u8,
    mut strip: [f32; 2],
    mut context: Context<'_>,
) -> [f32; 2] {
    while occupied != 0 {
        let index = occupied.trailing_zeros() as usize;
        occupied &= occupied - 1;
        context.slot = index;
        strip = slots[index].process_stereo(strip, &mut context);
    }
    strip
}
#[cfg(test)]
mod tests {
    use super::*;
    fn settings(shape: f32) -> [f32; 15] {
        let mut p = [0.; 15];
        for s in crate::contract::insert_eq::SPECS {
            p[s.index] = s.default;
        }
        p[2] = shape;
        p
    }
    fn context() -> Context<'static> {
        Context {
            sr: 48000.,
            frame: 0,
            beats: 0.,
            bpm: 120.,
            channel: 0,
            slot: 0,
            buses: &[],
            lines: &mut [],
        }
    }
    fn response(p: [f32; 15], hz: f64) -> f64 {
        let mut path = EqPath::new(EqPath::topology(&p), &p, 48000.);
        let mut energy = 0.;
        let mut input = 0.;
        // Two seconds settling, then one second, coherent integer-Hz tones.
        for i in 0..144000 {
            let x = (std::f64::consts::TAU * hz * i as f64 / 48000.).sin() as f32;
            let y = path.process([x, x])[0];
            if i >= 96000 {
                energy += (y as f64).powi(2);
                input += (x as f64).powi(2);
            }
        }
        10. * (energy / input).log10()
    }
    #[test]
    fn measured_eq_acceptance_and_shared_bell_bits() {
        let mut p = settings(0.);
        p[3] = 933.;
        p[4] = -9.;
        p[5] = 5.;
        let mut eq = EqPath::new((0, 0), &p, 48000.);
        let mut bell = Bell::default();
        bell.configure_q(933., -9., 5., 48000.);
        for i in 0..100000 {
            let x = [(i as f32 * 0.17).sin(), (i as f32 * 0.071).cos()];
            assert_eq!(
                eq.process(x).map(f32::to_bits),
                [bell.process(0, x[0]), bell.process(1, x[1])].map(f32::to_bits)
            );
        }
        for hz in [635., 933., 1270.] {
            println!("M18 bell {hz}: {:.6} dB", response(p, hz));
        }
        for shape in [1., 2.] {
            for db in [-12., 12.] {
                let mut p = settings(shape);
                p[4] = db;
                let db_measured = response(p, 1000.);
                println!("M18 shelf {shape} {db}: {db_measured:.6} dB");
                assert!((db_measured - db as f64 / 2.).abs() < 0.2);
                for slope in [0.1, 0.5, 1.] {
                    p[7] = slope;
                    let values = [20., 100., 1000., 10000., 22000.].map(|hz| response(p, hz));
                    let increasing = (shape == 2.) == (db > 0.);
                    assert!(values.windows(2).all(|w| if increasing {
                        w[1] >= w[0] - 0.001
                    } else {
                        w[1] <= w[0] + 0.001
                    }));
                }
            }
        }
        for shape in [3., 4.] {
            let mut p = settings(shape);
            let one = response(p, 1000.);
            assert!((one + 3.).abs() < 0.2);
            p[6] = 1.;
            let two = response(p, 1000.);
            assert!((two + 6.).abs() < 0.3);
            println!("M18 pass {shape}: {one:.6}, {two:.6} dB");
            for hz in [500., 2000.] {
                p[6] = 0.;
                let a = response(p, hz);
                p[6] = 1.;
                let b = response(p, hz);
                assert!((b - 2. * a).abs() < 0.1);
            }
        }
        let mut p = settings(5.);
        p[5] = 2.;
        let notch = response(p, 1000.);
        println!("M18 notch: {notch:.3} dB");
        assert!(notch < -30.);
    }
    #[test]
    fn sleeping_preparation_matches_every_sample_reference() {
        for sr in [8000., 48000., 96000.] {
            let mut p = settings(0.);
            p[4] = -9.;
            let mut fast = Slot::default();
            fast.install(Insert { kind: 1, p }, sr, false);
            let mut reference = fast;
            for i in 0..24000 {
                let changed = i % 137 == 0;
                if changed {
                    p[0] = if i % 3 == 0 { 0. } else { 1. };
                    p[1] = [0., 0.3, 1.][(i / 137) % 3];
                    p[2] = ((i / 137) % 6) as f32;
                    p[3] = if i % 2 == 0 { 933. } else { 7777. };
                    p[6] = (i % 2) as f32;
                }
                fast.prepare_if_changed(&p, sr, i % 16 == 0, changed);
                reference.prepare(&p, sr, i % 16 == 0);
                let x = [(i as f32 * 0.17).sin(), (i as f32 * 0.071).cos()];
                assert_eq!(
                    fast.process_stereo(x, &mut context()).map(f32::to_bits),
                    reference
                        .process_stereo(x, &mut context())
                        .map(f32::to_bits),
                    "sr={sr} sample={i}"
                );
                assert_eq!(fast.is_idle(), reference.is_idle());
            }
        }
    }
    #[test]
    fn exact_on_mix_topology_endpoints_and_warm_state() {
        for sr in [8000., 22050., 44100., 48000., 96000., 192000.] {
            let n = (0.010f32 * sr).ceil() as usize;
            let mut p = settings(0.);
            p[4] = -9.;
            let mut slot = Slot::default();
            slot.install(Insert { kind: 1, p }, sr, false);
            let mut reference = slot;
            for i in 0..n * 3 {
                let dry = [(i as f32 * 0.2).sin(), -0.];
                slot.prepare(&p, sr, i % 16 == 0);
                reference.prepare(&p, sr, i % 16 == 0);
                assert_eq!(
                    slot.process_stereo(dry, &mut context()).map(f32::to_bits),
                    reference.paths[0].process(dry).map(f32::to_bits)
                );
            }
            p[0] = 0.;
            for k in 1..=n {
                slot.prepare(&p, sr, k % 16 == 0);
                assert_eq!(
                    slot.on.value,
                    if k == n { 0. } else { 1. - k as f32 / n as f32 }
                );
                slot.process_stereo([0.; 2], &mut context());
            }
            assert!(!slot.active);
            assert!(slot.is_idle());
            assert_eq!(
                slot.process_stereo([-0., 1.], &mut context())
                    .map(f32::to_bits),
                [-0f32, 1.].map(f32::to_bits)
            );
            p[0] = 1.;
            p[1] = 0.;
            for k in 1..=n {
                slot.prepare(&p, sr, k % 16 == 0);
                assert_eq!(slot.on.value, k as f32 / n as f32);
                assert_eq!(
                    slot.process_stereo([1., -0.], &mut context())
                        .map(f32::to_bits),
                    [1f32, -0.].map(f32::to_bits)
                );
            }
            assert!(!slot.paths[0].is_idle());
            p[2] = 3.;
            p[6] = 1.;
            for k in 0..n {
                slot.prepare(&p, sr, k % 16 == 0);
                slot.process_stereo([0.; 2], &mut context());
            }
            assert_eq!(slot.paths[0].topology, (3, 1));
            assert!(slot.topology.settled());
            // Repeated topology requests are coalesced to one incoming path.
            for k in 0..n * 4 {
                p[2] = (k % 6) as f32;
                slot.prepare(&p, sr, k % 16 == 0);
                assert!(slot
                    .process_stereo([0.1, -0.1], &mut context())
                    .iter()
                    .all(|x| x.is_finite()));
            }
            p[2] = 5.;
            for _ in 0..n * 2 {
                slot.prepare(&p, sr, true);
                slot.process_stereo([0.; 2], &mut context());
            }
            assert_eq!(slot.paths[0].topology, (5, 0));
        }
    }
    #[test]
    fn extreme_coefficients_and_cleared_repeatability() {
        let mut peak = 0f32;
        for sr in [8000., 22050., 44100., 48000., 96000., 192000.] {
            for shape in 0..6 {
                for hz in [20., 20000.] {
                    for q in [0.3, 12.] {
                        for db in [-24., 24.] {
                            let mut p = settings(shape as f32);
                            p[3] = hz;
                            p[4] = db;
                            p[5] = q;
                            p[6] = 1.;
                            p[7] = 0.1;
                            let path = EqPath::new(EqPath::topology(&p), &p, sr);
                            let mut a = path;
                            let mut b = path;
                            for i in 0..8192 {
                                if i % 16 == 0 {
                                    p[3] = if i % 32 == 0 { hz } else { 1000. };
                                    a.configure(&p, sr);
                                    b.configure(&p, sr);
                                }
                                let x = if i == 0 { [1., -1.] } else { [0.; 2] };
                                let y = a.process(x);
                                assert_eq!(y.map(f32::to_bits), b.process(x).map(f32::to_bits));
                                assert!(y.iter().all(|v| v.is_finite()));
                                peak = peak.max(y[0].abs());
                            }
                        }
                    }
                }
            }
        }
        println!("M18 extreme modulated impulse peak {peak}");
    }
    #[test]
    fn finite_ramp_retarget_duration_and_signed_zero() {
        let mut f = Fade::new(0., 480);
        f.retarget(1.);
        for _ in 0..240 {
            f.tick();
        }
        assert_eq!(f.value, 0.5);
        f.retarget(0.);
        for _ in 0..479 {
            f.tick();
        }
        assert!(f.value > 0.);
        f.tick();
        assert_eq!(f.value, 0.);
        assert_eq!(blend(-0., 1., 0.).to_bits(), (-0f32).to_bits());
        assert_eq!(blend(1., -0., 1.).to_bits(), (-0f32).to_bits());
    }
}
