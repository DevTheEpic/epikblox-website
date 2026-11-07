use crate::map::Terrain;
use anyhow::{Result, ensure};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
fn smooth(v: f64) -> f64 {
    v * v * (3. - 2. * v)
}
fn noise(seed: u32, x: f64, z: f64) -> f64 {
    let ix = x.floor() as i32;
    let iz = z.floor() as i32;
    let fx = smooth(x - ix as f64);
    let fz = smooth(z - iz as f64);
    let hash = |a: i32, b: i32| {
        let mut h = seed ^ (a as u32).wrapping_mul(374761393) ^ (b as u32).wrapping_mul(668265263);
        h = (h ^ (h >> 13)).wrapping_mul(1274126177);
        (h ^ (h >> 16)) as f64 / 4294967295. * 2. - 1.
    };
    let a = hash(ix, iz) * (1. - fx) + hash(ix + 1, iz) * fx;
    let b = hash(ix, iz + 1) * (1. - fx) + hash(ix + 1, iz + 1) * fx;
    a * (1. - fz) + b * fz
}
#[derive(Clone, Copy)]
struct Hill {
    x: f64,
    z: f64,
    rx: f64,
    rz: f64,
    h: f64,
}
#[derive(Clone)]
struct Region {
    hills: [Hill; 3],
    lake: Option<Hill>,
}
pub fn generate(spec: &Value) -> Result<Terrain> {
    let seed = spec["seed"]
        .as_u64()
        .filter(|n| *n <= u32::MAX as u64)
        .ok_or_else(|| anyhow::anyhow!("Invalid terrain seed."))? as u32;
    ensure!(
        spec["size"] == 3000
            && ((spec["version"] == 1 && spec["cell"] == 12)
                || (spec["version"] == 2 && spec["cell"] == 4)),
        "Unsupported terrain descriptor."
    );
    let mut regions = HashMap::<(i32, i32), Region>::new();
    let n = 751usize;
    let cell = 4.;
    let mut heights = vec![0.; n * n];
    for j in 0..n {
        for i in 0..n {
            let x = i as f64 * cell - 1500.;
            let z = j as f64 * cell - 1500.;
            let mut h = 8. + noise(seed, x / 90. + 31., z / 90. - 17.) * 2.;
            let rx = (x / 240.).floor() as i32;
            let rz = (z / 240.).floor() as i32;
            let mut bank = f64::INFINITY;
            for b in rz - 1..=rz + 1 {
                for a in rx - 1..=rx + 1 {
                    let r = regions.entry((a, b)).or_insert_with(|| {
                        let random = |k: u32| {
                            (noise(
                                seed ^ (k + 1).wrapping_mul(1597334677),
                                (a + 23) as f64,
                                (b - 47) as f64,
                            ) + 1.)
                                / 2.
                        };
                        let hills = std::array::from_fn(|k| {
                            let k = k as u32;
                            Hill {
                                x: (a as f64 + random(k * 5)) * 240.,
                                z: (b as f64 + random(k * 5 + 1)) * 240.,
                                rx: 32. + random(k * 5 + 2) * 36.,
                                rz: 29. + random(k * 5 + 3) * 38.,
                                h: 16. + random(k * 5 + 4) * 60.,
                            }
                        });
                        let lake = (random(16) < 0.7).then(|| Hill {
                            x: (a as f64 + 0.2 + random(17) * 0.6) * 240.,
                            z: (b as f64 + 0.2 + random(18) * 0.6) * 240.,
                            rx: 40. + random(19) * 38.,
                            rz: 35. + random(20) * 32.,
                            h: 0.,
                        });
                        Region { hills, lake }
                    });
                    for hill in r.hills {
                        let d = ((x - hill.x) / hill.rx).powi(2) + ((z - hill.z) / hill.rz).powi(2);
                        if d < 9. {
                            h += hill.h * (-d).exp();
                        }
                    }
                    if let Some(lake) = r.lake {
                        let d = ((x - lake.x) / lake.rx).hypot((z - lake.z) / lake.rz);
                        if d < 1.45 {
                            bank = bank.min(-32. + 36. * (d - 0.18).max(0.));
                        }
                    }
                }
            }
            h = h.min(bank);
            let edge = smooth(((x.abs().max(z.abs()) - 80.) / 100.).clamp(0., 1.));
            let value = h.clamp(-48., 104.) * edge / cell;
            let rounded = (value + 0.5).floor();
            heights[j * n + i] = (if rounded == 0. {
                0f64.copysign(value)
            } else {
                rounded
            } * cell) as f32;
        }
    }
    for j in 0..n {
        for i in 1..n {
            heights[j * n + i] = heights[j * n + i].min(heights[j * n + i - 1] + 4.);
        }
        for i in (0..n - 1).rev() {
            heights[j * n + i] = heights[j * n + i].min(heights[j * n + i + 1] + 4.);
        }
    }
    for i in 0..n {
        for j in 1..n {
            heights[j * n + i] = heights[j * n + i].min(heights[(j - 1) * n + i] + 4.);
        }
        for j in (0..n - 1).rev() {
            heights[j * n + i] = heights[j * n + i].min(heights[(j + 1) * n + i] + 4.);
        }
    }
    let mut materials = Vec::with_capacity(750 * 750);
    for j in 0..750 {
        for i in 0..750 {
            let k = j * n + i;
            let h = heights[k]
                .min(heights[k + 1])
                .min(heights[k + n])
                .min(heights[k + n + 1]);
            materials.push(
                if h <= 0. {
                    "sand"
                } else if h >= 32. {
                    "rock"
                } else {
                    "grass"
                }
                .into(),
            );
        }
    }
    Ok(Terrain {
        columns: 750,
        rows: 750,
        cell: 4.,
        origin: [-1500., -1500.],
        heights,
        materials,
        bottom: -64.,
        water_level: Some(-8.),
        extra: BTreeMap::new(),
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_seed_rejected() {
        assert!(
            generate(&serde_json::json!({"size":3000,"version":2,"cell":4,"seed":-1})).is_err()
        );
    }
}
