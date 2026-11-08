//! Presentation of authoritative world updates. Gameplay objects use the same
//! visual interpolation and ballistic equations as the retained browser client.
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeMap, VecDeque};
use std::time::Instant;

unsafe extern "C" {
    fn ep_world_part_pose(
        start: *const f32,
        rotation: *const f32,
        target: *const f32,
        target_rotation: *const f32,
        age: f32,
        position: *mut f32,
        orientation: *mut f32,
    );
    fn ep_world_projectile_pose(
        kind: i32,
        start: *const f32,
        velocity: *const f32,
        age: f32,
        clearance: f32,
        position: *mut f32,
        direction: *mut f32,
    );
}

pub type Pose = ([f32; 3], [f32; 4]);

#[derive(Debug, Clone, Copy)]
pub struct PartMotion {
    pub from: Pose,
    pub at: Instant,
}

impl PartMotion {
    pub fn sample(&self, target: Pose, now: Instant) -> Pose {
        if self.from == target {
            return target;
        }
        let mut pose = ([0.; 3], [0.; 4]);
        unsafe {
            ep_world_part_pose(
                self.from.0.as_ptr(),
                self.from.1.as_ptr(),
                target.0.as_ptr(),
                target.1.as_ptr(),
                now.saturating_duration_since(self.at).as_secs_f32(),
                pose.0.as_mut_ptr(),
                pose.1.as_mut_ptr(),
            );
        }
        pose
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct Projectile {
    pub id: u64,
    pub kind: String,
    pub p: [f32; 3],
    pub v: [f32; 3],
    pub color: Option<String>,
    #[serde(skip, default = "Instant::now")]
    pub received_at: Instant,
}

impl Projectile {
    pub fn read(value: &Value, now: Instant) -> Option<Self> {
        let mut shot: Self = serde_json::from_value(value.clone()).ok()?;
        if shot.slot() == 0 || !shot.p.iter().chain(&shot.v).all(|n| n.is_finite()) {
            return None;
        }
        shot.received_at = now;
        Some(shot)
    }

    pub fn slot(&self) -> i32 {
        match self.kind.as_str() {
            "rocket" => 1,
            "pellet" => 3,
            "superball" => 4,
            "bomb" => 5,
            "paintball" => 6,
            _ => 0,
        }
    }

    pub fn tint(&self) -> u32 {
        let default = match self.slot() {
            1 => "#0d69ff",
            3 => "#a3a2a5",
            _ => "#c4281c",
        };
        crate::map::parse_color(self.color.as_deref().unwrap_or(default), 1.)
    }

    pub fn sample(&self, age: f32, clearance: Option<f32>) -> ([f32; 3], [f32; 3]) {
        let mut p = [0.; 3];
        let mut direction = [0.; 3];
        unsafe {
            ep_world_projectile_pose(
                self.slot(),
                self.p.as_ptr(),
                self.v.as_ptr(),
                age,
                clearance.unwrap_or(-1.),
                p.as_mut_ptr(),
                direction.as_mut_ptr(),
            );
        }
        (p, direction)
    }
}

pub struct Burst {
    pub p: [f32; 3],
    pub radius: f32,
    pub at: Instant,
}
pub struct PaintImpact {
    pub p: [f32; 3],
    pub color: u32,
    pub seed: u32,
    pub at: Instant,
}

#[derive(Default)]
pub struct CombatVisuals {
    pub bursts: VecDeque<Burst>,
    pub paint: VecDeque<PaintImpact>,
    paint_sequence: u32,
}

fn position(value: &Value) -> Option<[f32; 3]> {
    let p: [f32; 3] = serde_json::from_value(value["p"].clone()).ok()?;
    p.into_iter().all(f32::is_finite).then_some(p)
}

impl CombatVisuals {
    pub fn apply(&mut self, shots: &mut BTreeMap<u64, Projectile>, value: &Value, now: Instant) {
        match value["op"].as_str() {
            Some("projectile" | "bounce" | "bomb-tick") => {
                if let Some(shot) = Projectile::read(&value["projectile"], now) {
                    if shots.len() < 4096 || shots.contains_key(&shot.id) {
                        shots.insert(shot.id, shot);
                    }
                }
            }
            Some("remove-projectile") => {
                if let Some(id) = value["id"].as_u64() {
                    shots.remove(&id);
                }
            }
            Some("explosion") => {
                if let Some(id) = value["projectile"].as_u64() {
                    shots.remove(&id);
                }
                if let Some(p) = position(value) {
                    if self.bursts.len() == 12 {
                        self.bursts.pop_front();
                    }
                    let radius = value["radius"].as_f64().unwrap_or(12.).clamp(0., 64.) as f32;
                    self.bursts.push_back(Burst { p, radius, at: now });
                }
            }
            Some("paint-splat") => {
                if let Some(p) = position(value) {
                    if self.paint.len() == 40 {
                        self.paint.pop_front();
                    }
                    self.paint_sequence = self.paint_sequence.wrapping_add(1);
                    self.paint.push_back(PaintImpact {
                        p,
                        color: crate::map::parse_color(
                            value["color"].as_str().unwrap_or("#c4281c"),
                            1.,
                        ),
                        seed: self.paint_sequence,
                        at: now,
                    });
                }
            }
            Some("map-reset") => {
                shots.clear();
                *self = Self::default();
            }
            _ => {}
        }
    }

    pub fn expire(&mut self, now: Instant) {
        self.bursts
            .retain(|b| now.saturating_duration_since(b.at).as_secs_f32() < 1.15);
        self.paint
            .retain(|s| now.saturating_duration_since(s.at).as_secs_f32() < 24.);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::time::Duration;

    #[test]
    fn visual_prediction_stops_at_walls_and_at_quarter_second() {
        let now = Instant::now();
        let rocket = Projectile::read(
            &json!({"id":7,"kind":"rocket","p":[0,2,0],"v":[0,0,100]}),
            now,
        )
        .unwrap();
        assert_eq!(rocket.sample(2., None).0, [0., 2., 25.]);
        assert!((rocket.sample(2., Some(10.)).0[2] - 9.97).abs() < 0.001);
        let paint = Projectile::read(
            &json!({"id":8,"kind":"paintball","p":[0,10,0],"v":[0,0,20]}),
            now,
        )
        .unwrap();
        assert!((paint.sample(2., None).0[1] - (10. - 106.2 * 0.25 * 0.25 / 2.)).abs() < 0.001);
    }

    #[test]
    fn world_events_keep_distinct_projectiles_and_bounded_lifetimes() {
        let now = Instant::now();
        let mut shots = BTreeMap::new();
        let mut fx = CombatVisuals::default();
        let bomb = json!({"id":2,"kind":"bomb","p":[2,4,5],"v":[0,0,1],"color":"#c4281c"});
        fx.apply(
            &mut shots,
            &json!({"op":"projectile","projectile":bomb}),
            now,
        );
        fx.apply(&mut shots, &json!({"op":"bomb-tick","projectile":{"color":"#1b2a35","id":2,"kind":"bomb","p":[3,1,5],"v":[0,0,0]}}), now);
        assert_eq!(shots[&2].tint(), 0x1b2a35ff);
        fx.apply(
            &mut shots,
            &json!({"op":"explosion","projectile":2,"p":[3,1,5],"radius":12}),
            now,
        );
        assert!(shots.is_empty());
        for i in 0..48 {
            fx.apply(
                &mut shots,
                &json!({"op":"paint-splat","p":[i,0,0],"color":"#22ff22"}),
                now,
            );
        }
        assert_eq!(fx.paint.len(), 40);
        assert_eq!(fx.bursts.len(), 1);
        fx.expire(now + Duration::from_secs(2));
        assert_eq!(fx.bursts.len(), 0);
        assert_eq!(fx.paint.len(), 40);
        fx.expire(now + Duration::from_secs(25));
        assert_eq!(fx.paint.len(), 0);
    }
}
