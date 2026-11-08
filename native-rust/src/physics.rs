use crate::{
    input::InputFrame,
    map::{Map, Part},
    motion,
};
use anyhow::{Result, anyhow};
use glam::{Quat, Vec2, Vec3};
use rapier3d::na::{Quaternion, UnitQuaternion};
use rapier3d::parry::query::ShapeCastOptions;
use rapier3d::{
    control::{CharacterLength, KinematicCharacterController},
    prelude::*,
};
use std::{collections::HashMap, sync::Arc};

pub const STEP: f32 = 1.0 / 60.0;
const DT: f32 = STEP / 2.0;
const GRAVITY: f32 = 196.2;
const SKIN: f32 = 0.035;
const RADIUS: f32 = 0.85;
const MAX_STEP: f32 = 3.515206;
const JUMP: f32 = 50.0 + GRAVITY * DT / 2.0;
const SLOPE: f32 = std::f32::consts::PI / 3.0 + 0.001;
const WALKABLE: f32 = 0.4991337;

fn v(p: Vec3) -> Vector<Real> {
    vector![p.x, p.y, p.z]
}
fn g(p: Vector<Real>) -> Vec3 {
    Vec3::new(p.x, p.y, p.z)
}
fn pose(p: [f32; 3], q: [f32; 4]) -> Isometry<Real> {
    Isometry::from_parts(
        Translation::from(vector![p[0], p[1], p[2]]),
        UnitQuaternion::new_normalize(Quaternion::new(q[3], q[0], q[1], q[2])),
    )
}

#[derive(Clone, Copy, Debug)]
struct StepTarget {
    y: f32,
    direction: Vec2,
    part: usize,
    until: f32,
}
#[derive(Clone, Copy, Debug)]
struct LadderLock {
    index: usize,
    position: Vec2,
    toward: Vec2,
}
#[derive(Clone, Debug)]
struct Ladder {
    parts: Vec<usize>,
    center: Vec2,
    along: Vec2,
    width: f32,
    depth: f32,
    low: f32,
    high: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct Actor {
    body: RigidBodyHandle,
    collider: ColliderHandle,
    pub time: f32,
    pub velocity: Vec3,
    pub yaw: f32,
    pub vy: f32,
    pub speed: f32,
    pub grounded: bool,
    pub dead: bool,
    pub fly: bool,
    pub climbing: bool,
    pub swimming: bool,
    pub in_water: bool,
    pub launch: Vec2,
    pub state: &'static str,
    ground_time: f32,
    last_ground: f32,
    jump_until: f32,
    jump_cooldown: f32,
    climb_cooldown: f32,
    step_target: Option<StepTarget>,
    ladder_lock: Option<LadderLock>,
}

struct Sweep {
    movement: Vec3,
    grounded: bool,
    obstacles: Vec<(Vec3, Vec3)>,
    normal: Option<Vec3>,
}

pub struct Physics {
    debris: HashMap<String, [(RigidBodyHandle, glam::Mat4);6]>,
    pub map: Arc<Map>,
    pub actor: Actor,
    bodies: RigidBodySet,
    colliders: ColliderSet,
    query: QueryPipeline,
    query_dirty: bool,
    #[cfg(test)]
    query_refreshes: usize,
    controller: KinematicCharacterController,
    pipeline: PhysicsPipeline,
    islands: IslandManager,
    broad: BroadPhaseMultiSap,
    narrow: NarrowPhase,
    impulse: ImpulseJointSet,
    multibody: MultibodyJointSet,
    ccd: CCDSolver,
    integration: IntegrationParameters,
    parts: HashMap<usize, ColliderHandle>,
    original_parts: usize,
    proxies: HashMap<String, RigidBodyHandle>,
    terrain_shape: Option<SharedShape>,
    ladders: Vec<Ladder>,
    pub gone: std::collections::HashSet<usize>,
    pub events: Vec<&'static str>,
}

impl Physics {
    pub fn new(map: Arc<Map>) -> Result<Self> {
        Self::with_terrain(map, None)
    }
    pub fn rebuild(&self, map: Arc<Map>) -> Result<Self> {
        let terrain = match (&self.map.terrain, &map.terrain) {
            (Some(before), Some(after)) if Arc::ptr_eq(before, after) => self.terrain_shape.clone(),
            _ => None,
        };
        Self::with_terrain(map, terrain)
    }
    fn with_terrain(map: Arc<Map>, terrain_shape: Option<SharedShape>) -> Result<Self> {
        map.validate()?;
        let mut bodies = RigidBodySet::new();
        let mut colliders = ColliderSet::new();
        let body =
            bodies.insert(RigidBodyBuilder::kinematic_position_based().translation(v(map.spawn())));
        let collider = colliders.insert_with_parent(
            ColliderBuilder::capsule_y(3.0 - RADIUS, RADIUS)
                .translation(vector![0.0, 3.0, 0.0])
                .friction(0.0)
                .collision_groups(InteractionGroups::new(
                    Group::GROUP_2,
                    Group::GROUP_1 | Group::GROUP_2,
                )),
            body,
            &mut bodies,
        );
        let actor = Actor {
            body,
            collider,
            time: 0.0,
            velocity: Vec3::ZERO,
            yaw: 0.0,
            vy: 0.0,
            speed: 0.0,
            grounded: false,
            dead: false,
            fly: false,
            climbing: false,
            swimming: false,
            in_water: false,
            launch: Vec2::ZERO,
            state: "Idle",
            ground_time: 0.0,
            last_ground: -100.0,
            jump_until: 0.0,
            jump_cooldown: 0.0,
            climb_cooldown: 0.0,
            step_target: None,
            ladder_lock: None,
        };
        let controller = KinematicCharacterController {
            offset: CharacterLength::Absolute(SKIN),
            slide: true,
            max_slope_climb_angle: SLOPE,
            min_slope_slide_angle: SLOPE + 0.01,
            autostep: None,
            snap_to_ground: None,
            ..Default::default()
        };
        let integration = IntegrationParameters {
            dt: DT,
            ..Default::default()
        };
        let ladders = detect_ladders(&map);
        let original_parts = map.parts.len();
        let mut result = Self {
            map,
            original_parts,
            actor,
            bodies,
            colliders,
            query: QueryPipeline::new(),
            debris: HashMap::new(),
            query_dirty: true,
            #[cfg(test)]
            query_refreshes: 0,
            controller,
            pipeline: PhysicsPipeline::new(),
            islands: IslandManager::new(),
            broad: BroadPhaseMultiSap::new(),
            narrow: NarrowPhase::new(),
            impulse: ImpulseJointSet::new(),
            multibody: MultibodyJointSet::new(),
            ccd: CCDSolver::new(),
            integration,
            parts: HashMap::new(),
            proxies: HashMap::new(),
            terrain_shape,
            ladders,
            gone: Default::default(),
            events: vec![],
        };
        result.reset_parts()?;
        if let Some(terrain) = &result.map.terrain {
            let shape = if let Some(shape) = &result.terrain_shape {
                shape.clone()
            } else {
                let triangles = terrain.triangles();
                let mut points = Vec::with_capacity(triangles.len() * 3);
                let mut indices = Vec::with_capacity(triangles.len());
                for triangle in triangles {
                    let i = points.len() as u32;
                    for p in triangle {
                        points.push(point![p.x, p.y, p.z]);
                    }
                    indices.push([i, i + 1, i + 2]);
                }
                SharedShape::trimesh(points, indices)
                    .map_err(|e| anyhow!("Terrain collider: {e:?}"))?
            };
            result.terrain_shape = Some(shape.clone());
            result.colliders.insert(
                ColliderBuilder::new(shape)
                    .friction(0.6)
                    .user_data(u128::MAX),
            );
            result.query_dirty = true;
        }
        result.refresh();
        Ok(result)
    }
    pub fn position(&self) -> Vec3 {
        g(*self.bodies[self.actor.body].translation())
    }
    pub fn refresh(&mut self) {
        if !self.query_dirty {
            return;
        }
        self.bodies
            .propagate_modified_body_positions_to_colliders(&mut self.colliders);
        self.query.update(&self.colliders);
        self.query_dirty = false;
        #[cfg(test)]
        {
            self.query_refreshes += 1;
        }
    }
    #[cfg(test)]
    pub(crate) fn query_refresh_count(&self) -> usize {
        self.query_refreshes
    }
    fn translate(&mut self, position: Vec3) {
        if self.position() == position {
            return;
        }
        let body = &mut self.bodies[self.actor.body];
        body.set_translation(v(position), true);
        body.set_next_kinematic_translation(v(position));
        self.query_dirty = true;
        self.refresh();
    }
    pub fn place(&mut self, position: Vec3, rotation: Quat) {
        self.translate(position);
        let a = &mut self.actor;
        a.yaw = rotation.to_euler(glam::EulerRot::YXZ).0;
        a.vy = 0.0;
        a.dead = false;
        a.grounded = false;
        a.ground_time = 0.0;
        a.last_ground = -100.0;
        a.jump_until = 0.0;
        a.jump_cooldown = 0.0;
        a.step_target = None;
        a.ladder_lock = None;
        a.launch = Vec2::ZERO;
        a.velocity = Vec3::ZERO;
        a.speed = 0.0;
        a.state = "Idle";
        self.query_dirty |= !self.colliders[a.collider].is_enabled();
        self.colliders[a.collider].set_enabled(true);
    }
    pub fn dead(&mut self, dead: bool) {
        if self.actor.dead != dead {
            self.query_dirty = true;
        }
        self.actor.dead = dead;
        self.colliders[self.actor.collider].set_enabled(!dead);
        if dead {
            self.actor.vy = 0.0;
            self.actor.velocity = Vec3::ZERO;
            self.actor.speed = 0.0;
            self.actor.state = "Dead";
            self.actor.ladder_lock = None;
            self.actor.step_target = None;
        }
    }
    pub fn reset_parts(&mut self) -> Result<()> {
        self.query_dirty = true;
        Arc::make_mut(&mut self.map)
            .parts
            .truncate(self.original_parts);
        for (_, handle) in self.parts.drain() {
            self.colliders
                .remove(handle, &mut self.islands, &mut self.bodies, true);
        }
        self.gone.clear();
        for (index, part) in self.map.parts.iter().enumerate() {
            if !part.solid {
                continue;
            }
            let shape = part_shape(part)?;
            let handle = self.colliders.insert(
                ColliderBuilder::new(shape)
                    .position(pose(part.p, part.q))
                    .friction(0.5)
                    .user_data(index as u128 + 1),
            );
            self.parts.insert(index, handle);
        }
        self.refresh();
        Ok(())
    }
    pub fn is_runtime_part(&self, index: usize) -> bool {
        index >= self.original_parts && index < self.original_parts + 192
    }

    pub fn define_part(&mut self, index: usize, part: Part) -> Result<()> {
        anyhow::ensure!(
            self.is_runtime_part(index) && index < 30000,
            "Invalid dynamic part index."
        );
        part.validate()?;
        let shape = part.solid.then(|| part_shape(&part)).transpose()?;
        if let Some(handle) = self.parts.remove(&index) {
            self.colliders
                .remove(handle, &mut self.islands, &mut self.bodies, true);
            self.query_dirty = true;
        }
        self.gone.remove(&index);
        if let Some(shape) = shape {
            let handle = self.colliders.insert(
                ColliderBuilder::new(shape)
                    .position(pose(part.p, part.q))
                    .friction(0.5)
                    .user_data(index as u128 + 1),
            );
            self.parts.insert(index, handle);
            self.query_dirty = true;
        }
        let parts = &mut Arc::make_mut(&mut self.map).parts;
        if index > parts.len() {
            // Coalesced deltas may introduce slot N before its neighbors.
            // Vacant slots have neither geometry nor colliders.
            let vacant: Part = serde_json::from_value(serde_json::json!({"alpha":0,"solid":false}))?;
            parts.resize(index, vacant);
        }
        if index == parts.len() {
            parts.push(part);
        } else {
            parts[index] = part;
        }
        Ok(())
    }
    pub fn part_update(
        &mut self,
        index: usize,
        position: Option<[f32; 3]>,
        rotation: Option<[f32; 4]>,
        gone: bool,
    ) {
        let Some(handle) = self.parts.get(&index).copied() else {
            return;
        };
        if gone {
            self.gone.insert(index);
            self.query_dirty |= self.colliders[handle].is_enabled();
            self.colliders[handle].set_enabled(false);
        } else {
            self.gone.remove(&index);
            let collider = &mut self.colliders[handle];
            self.query_dirty |= !collider.is_enabled();
            collider.set_enabled(true);
            if let Some(p) = position {
                if p.into_iter().all(f32::is_finite) {
                    let position = vector![p[0], p[1], p[2]];
                    if collider.translation() != &position {
                        collider.set_translation(position);
                        self.query_dirty = true;
                    }
                }
            }
            if let Some(q) = rotation {
                let length = Quat::from_array(q).length_squared();
                if length.is_finite() && length > 1e-8 {
                    let rotation = pose([0.0; 3], q).rotation;
                    if collider.rotation() != &rotation {
                        collider.set_rotation(rotation);
                        self.query_dirty = true;
                    }
                }
            }
        }
    }
    pub fn proxy(&mut self, id: &str, position: [f32; 3], rotation: [f32; 4], dead: bool) {
        if !self.proxies.contains_key(id) {
            self.query_dirty = true;
        }
        let body = *self.proxies.entry(id.into()).or_insert_with(|| {
            let h = self
                .bodies
                .insert(RigidBodyBuilder::kinematic_position_based());
            self.colliders.insert_with_parent(
                ColliderBuilder::capsule_y(3.0 - RADIUS, RADIUS)
                    .translation(vector![0.0, 3.0, 0.0])
                    .collision_groups(InteractionGroups::new(
                        Group::GROUP_2,
                        Group::GROUP_1 | Group::GROUP_2,
                    )),
                h,
                &mut self.bodies,
            );
            h
        });
        let body = &mut self.bodies[body];
        let transform = pose(position, rotation);
        if body.is_enabled() == dead || body.position() != &transform {
            body.set_enabled(!dead);
            body.set_position(transform, true);
            self.query_dirty = true;
        }
    }
    pub fn remove_proxy(&mut self, id: &str) {
        if let Some(h) = self.proxies.remove(id) {
            self.query_dirty = true;
            self.bodies.remove(
                h,
                &mut self.islands,
                &mut self.colliders,
                &mut self.impulse,
                &mut self.multibody,
                true,
            );
        }
    }
    pub fn projectile_clearance(
        &self,
        start: [f32; 3],
        velocity: [f32; 3],
        age: f32,
    ) -> Option<f32> {
        let delta = Vec3::from(velocity) * age.clamp(0., 0.25);
        let distance = delta.length();
        if distance < 0.00001 {
            return None;
        }
        let direction = delta / distance;
        let map_only = |_: ColliderHandle, collider: &Collider| collider.user_data != 0;
        self.query
            .cast_ray(
                &self.bodies,
                &self.colliders,
                &Ray::new(point![start[0], start[1], start[2]], v(direction)),
                distance,
                true,
                QueryFilter::default().predicate(&map_only),
            )
            .map(|(_, distance)| distance)
    }

    pub fn cursor_target(&self, origin: Vec3, direction: Vec3) -> Vec3 {
        let distance = self.ray(origin, direction, 1000.).map_or(1000., |(_, t, _)| t);
        origin + direction * distance
    }

    fn ray(
        &self,
        origin: Vec3,
        direction: Vec3,
        length: f32,
    ) -> Option<(ColliderHandle, f32, Vec3)> {
        self.query
            .cast_ray_and_get_normal(
                &self.bodies,
                &self.colliders,
                &Ray::new(point![origin.x, origin.y, origin.z], v(direction)),
                length,
                true,
                QueryFilter::default()
                    .exclude_rigid_body(self.actor.body)
                    .groups(InteractionGroups::new(Group::GROUP_1, Group::GROUP_1)),
            )
            .map(|(h, hit)| (h, hit.time_of_impact, g(hit.normal)))
    }
    pub fn camera(&self, head: Vec3, wanted: Vec3) -> Vec3 {
        self.camera_with_history(head, wanted, None).0
    }
    pub fn camera_with_history(
        &self,
        head: Vec3,
        wanted: Vec3,
        last_safe: Option<Vec3>,
    ) -> (Vec3, bool) {
        let last_safe = last_safe.map(motion::Vector::from);
        let mut safe = 0;
        let point = unsafe {
            motion::ep_motion_camera_obstruction(
                std::ptr::from_ref(self).cast(),
                camera_overlap,
                camera_sweep,
                head.into(),
                wanted.into(),
                last_safe
                    .as_ref()
                    .map_or(std::ptr::null(), std::ptr::from_ref),
                &mut safe,
            )
        };
        (point.into(), safe != 0)
    }
    fn camera_filter(&self) -> QueryFilter<'_> {
        QueryFilter::default()
            .exclude_sensors()
            .exclude_rigid_body(self.actor.body)
            .groups(InteractionGroups::new(Group::GROUP_1, Group::GROUP_1))
    }
    fn sweep(&self, a: &Actor, desired: Vec3, snap: bool) -> Sweep {
        let mut controller = self.controller;
        controller.snap_to_ground = snap.then_some(CharacterLength::Absolute(0.18));
        let p = self.position();
        let floor = if desired.xz().length() > 1e-7 && desired.y <= 0.0 && desired.y >= -0.08 {
            self.ray(p + Vec3::Y * 0.08, -Vec3::Y, 0.2)
        } else {
            None
        };
        let flat =
            floor.filter(|(_, time, normal)| normal.y > 0.99999 && *time >= 0.08 && *time < 0.18);
        let ignore = flat.map(|(h, _, _)| h);
        let predicate =
            |handle, collider: &Collider| Some(handle) != ignore && !collider.is_sensor();
        let mut collisions = Vec::new();
        let moved = controller.move_shape(
            DT,
            &self.bodies,
            &self.colliders,
            &self.query,
            self.colliders[a.collider].shape(),
            self.colliders[a.collider].position(),
            v(if flat.is_some() {
                Vec3::new(desired.x, 0.0, desired.z)
            } else {
                desired
            }),
            QueryFilter {
                exclude_rigid_body: Some(a.body),
                predicate: Some(&predicate),
                ..Default::default()
            },
            |c| collisions.push(c),
        );
        let mut movement = g(moved.translation);
        let mut grounded = moved.grounded;
        if flat.is_some() {
            let end = self.ray(
                Vec3::new(p.x + movement.x, p.y + 0.08, p.z + movement.z),
                -Vec3::Y,
                0.2,
            );
            if let Some((_, time, normal)) = end.filter(|(_, t, n)| n.y > 0.99999 && *t >= 0.08) {
                let _ = normal;
                movement.y = 0.08 - time + SKIN;
                grounded = true;
            } else {
                movement.y = movement.y.min(desired.y);
                grounded = false;
            }
        }
        let mut normal = flat.map(|_| Vec3::Y);
        let mut obstacles = Vec::new();
        for c in collisions {
            let n = Vec3::new(c.hit.normal1.x, c.hit.normal1.y, c.hit.normal1.z);
            if n.y >= WALKABLE && normal.is_none_or(|old| n.y > old.y) {
                normal = Some(n);
            }
            if self.colliders[c.handle].user_data != 0
                && n.y < WALKABLE
                && n.y > -0.2
                && desired.x * n.x + desired.z * n.z < -0.00001
            {
                obstacles.push((
                    Vec3::new(c.hit.witness1.x, c.hit.witness1.y, c.hit.witness1.z),
                    n,
                ));
            }
        }
        Sweep {
            movement,
            grounded,
            normal,
            obstacles,
        }
    }
    fn support(&self, a: &Actor) -> Option<Vec3> {
        let p = self.position();
        if let Some((_, _, n)) = self
            .ray(p + Vec3::Y * 0.08, -Vec3::Y, 0.2)
            .filter(|(_, time, n)| n.y > 0.99999 && *time >= 0.08 && *time < 0.18)
        {
            return Some(n);
        }
        let hit = self.sweep(a, -Vec3::Y * 0.1, false);
        if !hit.grounded || hit.movement.y <= -0.095 {
            return None;
        }
        self.ray(p + Vec3::Y * 0.08, -Vec3::Y, 1.25)
            .filter(|(_, _, n)| n.y >= WALKABLE)
            .map(|(_, _, n)| n)
            .or(hit.normal)
    }
    fn find_step(
        &mut self,
        a: &Actor,
        desired: Vec3,
        obstacles: &[(Vec3, Vec3)],
    ) -> Option<StepTarget> {
        let length = desired.xz().length();
        if length < 0.0001 {
            return None;
        }
        let p = self.position();
        let direction = desired.xz() / length;
        let mut candidates = Vec::new();
        for (point, normal) in obstacles {
            let flat = normal.xz().length();
            if flat < 0.1 {
                continue;
            }
            let origin = Vec3::new(
                point.x - normal.x / flat * 0.08,
                p.y + MAX_STEP,
                point.z - normal.z / flat * 0.08,
            );
            let Some((handle, time, n)) = self.ray(origin, -Vec3::Y, MAX_STEP) else {
                continue;
            };
            if n.y < WALKABLE || time < 0.0001 {
                continue;
            }
            let part = self.colliders[handle].user_data;
            if part == 0 || part == u128::MAX {
                continue;
            }
            let y = p.y + MAX_STEP - time + SKIN;
            let rise = y - p.y;
            if !(0.04..=MAX_STEP + 0.003).contains(&rise) {
                continue;
            }
            candidates.push(StepTarget {
                y,
                direction,
                part: (part - 1) as usize,
                until: a.time + rise / 20.0 + 0.12,
            });
        }
        candidates.sort_by(|a, b| a.y.total_cmp(&b.y));
        for target in candidates {
            let height = target.y - p.y;
            if self.sweep(a, Vec3::Y * height, false).movement.y < height - 0.005 {
                continue;
            }
            self.translate(Vec3::new(p.x, target.y, p.z));
            let across = self
                .sweep(a, Vec3::new(desired.x, 0.0, desired.z), false)
                .movement;
            self.translate(p);
            if across.xz().dot(direction) >= length * 0.95 && across.y.abs() <= 0.02 {
                return Some(target);
            }
        }
        None
    }
    fn move_actor(
        &mut self,
        a: &mut Actor,
        desired: Vec3,
        steps: bool,
        ground: Option<Vec3>,
    ) -> (Vec3, bool) {
        let p = self.position();
        let speed = desired.xz().length();
        if a.step_target.is_some_and(|t| {
            !steps
                || speed < 0.001
                || a.time > t.until
                || self.gone.contains(&t.part)
                || desired.xz().dot(t.direction) < speed * 0.1
        }) {
            a.step_target = None;
        }
        let mut moved = self.sweep(a, desired, steps && a.step_target.is_none());
        if steps && a.step_target.is_none() && !moved.obstacles.is_empty() {
            let obstacles: Vec<_> = moved
                .obstacles
                .iter()
                .copied()
                .filter(|(_, n)| ground.is_none_or(|g| n.dot(g) < 0.99))
                .collect();
            a.step_target = self.find_step(a, desired, &obstacles);
        }
        if let Some(t) = a.step_target {
            let rise = (t.y - p.y).clamp(0.0, 20.0 * DT);
            let up = self.sweep(a, Vec3::Y * rise, false);
            if up.movement.y < rise - 0.005 {
                a.step_target = None;
            } else {
                self.translate(p + Vec3::Y * up.movement.y);
                moved = self.sweep(a, Vec3::new(desired.x, 0.0, desired.z), false);
                moved.movement.y += up.movement.y;
                self.translate(p);
            }
        }
        let mut next = p + moved.movement;
        if desired.y <= 0.0 && a.step_target.is_none() {
            if let Some((_, time, n)) = self.ray(
                Vec3::new(next.x, p.y + 0.1, next.z),
                -Vec3::Y,
                0.1 + (p.y - next.y).max(0.0) + SKIN * 2.0,
            ) {
                let y = p.y + 0.1 - time + SKIN;
                if n.y >= WALKABLE && y >= next.y && y <= p.y + SKIN {
                    next.y = y;
                    moved.grounded = true;
                }
            }
        }
        if a.step_target.is_some_and(|t| next.y >= t.y - 0.005) {
            self.translate(next);
            let support = self.sweep(a, -Vec3::Y * 0.18, false);
            self.translate(p);
            moved.grounded = support.grounded && support.movement.y > -0.175;
            a.step_target = None;
        }
        self.translate(next);
        (next - p, moved.grounded || a.step_target.is_some())
    }
    pub fn correct(&mut self, delta: Vec3) -> Vec3 {
        self.refresh();
        let mut a = self.actor;
        let target = a.step_target;
        a.step_target = None;
        let (moved, _) = self.move_actor(&mut a, delta, false, None);
        a.step_target = target.filter(|t| {
            a.time <= t.until && self.position().y < t.y - 0.005 && !self.gone.contains(&t.part)
        });
        self.actor = a;
        moved
    }
    fn ladder(&self, a: &Actor, input: &InputFrame) -> Option<usize> {
        if a.time < a.climb_cooldown || a.dead {
            return None;
        }
        let p = self.position();
        let direction = Vec2::new(input.x, input.z);
        self.ladders.iter().enumerate().find_map(|(index, ladder)| {
            if p.y + 4.0 < ladder.low || p.y > ladder.high + 0.55 {
                return None;
            }
            let d = p.xz() - ladder.center;
            let side = -ladder.along.y * d.x + ladder.along.x * d.y;
            if d.dot(ladder.along).abs() > ladder.width / 2.0 + 0.5
                || side.abs() > ladder.depth / 2.0 + RADIUS + 0.3
            {
                return None;
            }
            let count = ladder
                .parts
                .iter()
                .filter(|id| {
                    !self.gone.contains(id)
                        && self.map.parts[**id].p[1] >= p.y - 2.0
                        && self.map.parts[**id].p[1] <= p.y + 7.0
                })
                .count();
            let toward = (-ladder.along.y * direction.x + ladder.along.x * direction.y) * -side;
            (count >= 2
                && (toward > 0.025
                    || a.climbing && a.ladder_lock.is_some_and(|l| l.index == index)))
            .then_some(index)
        })
    }
    fn step_world(&mut self) {
            self.pipeline.step(
                &vector![0.0, -GRAVITY, 0.0],
                &self.integration,
                &mut self.islands,
                &mut self.broad,
                &mut self.narrow,
                &mut self.bodies,
                &mut self.colliders,
                &mut self.impulse,
                &mut self.multibody,
                &mut self.ccd,
                Some(&mut self.query),
                &(),
                &(),
            );
            self.query_dirty = false;
    }

    pub fn retain_debris(&mut self, players: &[crate::protocol::Player]) {
        self.debris.retain(|id,limbs| {
            if players.iter().any(|p|p.dead && &p.id==id){return true;}
            for (h,_) in limbs.iter() {
                self.bodies.remove(*h,&mut self.islands,&mut self.colliders,&mut self.impulse,&mut self.multibody,true);
            }
            self.query_dirty=true;
            false
        });
    }
    pub(crate) fn has_debris_room(&self, local: bool) -> bool {
        const MAX_CORPSES: usize = 24;
        self.debris.len() < if local { MAX_CORPSES } else { MAX_CORPSES - 1 }
    }
    pub fn break_character(&mut self, id:&str, bones:[glam::Mat4;6], bounds:[[f32;6];6], speed:Vec3) {
        if self.debris.contains_key(id) || !self.has_debris_room(true) {return;}
        let limbs=std::array::from_fn(|i| {
            let b=bounds[i];
            let low=Vec3::new(b[0],b[1],b[2]); let high=Vec3::new(b[3],b[4],b[5]);
            let middle=(low+high)*0.5;
            let (scale,rot,_)=bones[i].to_scale_rotation_translation();
            let at=bones[i].transform_point3(middle);
            let half=((high-low)*scale.abs()*0.48).max(Vec3::splat(0.05));
            let side = [0.,0.,1.,-1.,0.6,-0.6][i];
            let impulse=rot*Vec3::new(side*3.,if i==0{3.}else{1.},(i as f32-2.)*0.5);
            let body=RigidBodyBuilder::dynamic().translation(v(at)).rotation(v(rot.to_scaled_axis()))
                .linvel(v(speed.clamp_length_max(80.)+impulse)).angvel(vector![1.2,side,2.*side])
                .ccd_enabled(true).angular_damping(0.7);
            let h=self.bodies.insert(body);
            let shape=ColliderBuilder::cuboid(half.x,half.y,half.z).friction(0.65).restitution(0.08)
                .collision_groups(InteractionGroups::new(Group::GROUP_3,Group::GROUP_1 | Group::GROUP_3));
            self.colliders.insert_with_parent(shape,h,&mut self.bodies);
            (h,glam::Mat4::from_scale(scale)*glam::Mat4::from_translation(-middle))
        });
        self.debris.insert(id.to_owned(),limbs);
    }
    pub fn debris_pose(&self,id:&str)->Option<[glam::Mat4;6]> {
        let limbs=self.debris.get(id)?;
        Some(std::array::from_fn(|i|{
            let (handle,offset)=limbs[i];
            let body=&self.bodies[handle];
            let q=body.rotation().quaternion();
            glam::Mat4::from_rotation_translation(glam::Quat::from_xyzw(q.i,q.j,q.k,q.w),g(*body.translation()))*offset
        }))
    }

    pub fn launch_up(&mut self, speed: f32) {
        let a=&mut self.actor;
        a.vy=speed;
        a.grounded=false;
        a.last_ground=-100.;
        a.step_target=None;
        a.ground_time=0.;
    }
    pub fn step(&mut self, input: InputFrame) {
        self.events.clear();
        if self.actor.dead {
            // Keep local cosmetic bodies simulating during the respawn countdown.
            if !self.debris.is_empty() {self.step_world(); self.step_world();}
            return;
        }
        let mut a = self.actor;
        if input.j {
            a.jump_until = a.time + 0.12;
        }
        for _ in 0..2 {
            a.time += DT;
            let was_grounded = a.grounded;
            let p = self.position();
            let water = self.map.terrain.as_ref().and_then(|t| t.water_level);
            let depth = self
                .map
                .terrain
                .as_ref()
                .map(|t| t.depth(p.x, p.z))
                .unwrap_or(0.0);
            a.swimming = !a.fly && depth > 3.25 && water.is_some_and(|w| p.y < w - 1.1);
            a.in_water = !a.fly && depth > 0.0 && water.is_some_and(|w| p.y < w - 0.05);
            let support = if was_grounded && !a.swimming && a.step_target.is_none() {
                self.support(&a)
            } else {
                None
            };
            a.ground_time = if support.is_some() {
                a.ground_time + DT
            } else {
                0.0
            };
            if support.is_some() {
                a.last_ground = a.time;
            }
            let mut ladder = if a.fly || a.swimming {
                None
            } else {
                self.ladder(&a, &input)
            };
            if let Some(index) = ladder {
                if a.ladder_lock.is_none_or(|lock| lock.index != index) {
                    let l = &self.ladders[index];
                    let d = p.xz() - l.center;
                    let side = -l.along.y * d.x + l.along.x * d.y;
                    let sign = if side == 0.0 { 1.0 } else { side.signum() };
                    a.ladder_lock = Some(LadderLock {
                        index,
                        position: p.xz(),
                        toward: Vec2::new(l.along.y * sign, -l.along.x * sign),
                    });
                }
                let lock = a.ladder_lock.unwrap();
                let along = self.ladders[index].along;
                let sideways = Vec2::new(input.x, input.z).dot(along);
                if sideways.abs() > 0.5 {
                    a.launch = along * sideways.signum() * 10.0 - lock.toward * 6.0;
                    a.vy = JUMP * 0.72;
                    a.grounded = false;
                    a.ground_time = 0.0;
                    a.last_ground = -100.0;
                    a.step_target = None;
                    a.climb_cooldown = a.time + 0.35;
                    a.jump_until = 0.0;
                    a.jump_cooldown = a.time + 0.2;
                    a.ladder_lock = None;
                    ladder = None;
                    self.events.push("jump");
                }
            }
            if ladder.is_none() {
                a.ladder_lock = None;
            }
            a.climbing = ladder.is_some();
            if !a.fly
                && !a.swimming
                && a.jump_until > a.time
                && a.time >= a.jump_cooldown
                && (a.climbing
                    || a.ground_time >= DT * 2.0
                    || a.time - a.last_ground < 0.06 && !was_grounded)
            {
                a.vy = JUMP;
                a.step_target = None;
                a.grounded = false;
                a.ground_time = 0.0;
                if let Some(lock) = a.ladder_lock.take() {
                    a.launch = -lock.toward * 10.0;
                }
                a.climbing = false;
                a.climb_cooldown = a.time + 0.35;
                a.last_ground = -100.0;
                a.jump_until = 0.0;
                a.jump_cooldown = a.time + 0.2;
                self.events.push("jump");
            }
            let lock = a.ladder_lock;
            let travel = unsafe {
                motion::ep_motion_travel(
                    &motion::TravelInput {
                        position: p.into(),
                        support: support.unwrap_or(Vec3::ZERO).into(),
                        input_x: input.x,
                        input_z: input.z,
                        launch_x: a.launch.x,
                        launch_z: a.launch.y,
                        vy: a.vy,
                        water_level: water.unwrap_or(0.0),
                        anchor_x: lock.map_or(0.0, |l| l.position.x),
                        anchor_z: lock.map_or(0.0, |l| l.position.y),
                        toward_x: lock.map_or(0.0, |l| l.toward.x),
                        toward_z: lock.map_or(0.0, |l| l.toward.y),
                        fly: a.fly as i32,
                        swimming: a.swimming as i32,
                        climbing: a.climbing as i32,
                        stepping: a.step_target.is_some() as i32,
                        jump: input.j as i32,
                        up: input.u as i32,
                        down: input.d as i32,
                    },
                    DT,
                )
            };
            let desired = Vec3::from(travel.delta);
            a.vy = travel.vy;
            let before_y = a.vy;
            if a.climbing {
                a.launch = Vec2::ZERO;
            }
            let slope = support.filter(|_| travel.follows_slope != 0);
            let steps = was_grounded && a.vy <= 0.0 && !a.climbing && !a.fly && !a.swimming;
            let (moved, grounded) = self.move_actor(&mut a, desired, steps, slope);
            a.grounded = !a.swimming && grounded && before_y <= 0.0;
            a.launch *= (-(if a.grounded { 5.0 } else { 0.35 }) * DT).exp();
            if a.launch.length() < 0.5 {
                a.launch = Vec2::ZERO;
            }
            if a.grounded || before_y > 0.0 && moved.y < before_y * DT - 0.001 && !a.climbing {
                a.vy = 0.0;
            }
            if a.grounded && !was_grounded && before_y < -65.0 {
                self.events.push("fall");
            }
            a.velocity = moved / DT;
            a.speed = a.velocity.xz().length();
            a.yaw = unsafe {
                motion::ep_motion_facing(
                    a.yaw,
                    input.x,
                    input.z,
                    a.climbing as i32,
                    input.look_yaw.unwrap_or(f32::NAN),
                    DT,
                )
            };
            let q = UnitQuaternion::from_axis_angle(&Vector::y_axis(), a.yaw);
            self.bodies[a.body].set_rotation(q, true);
            self.bodies[a.body].set_next_kinematic_rotation(q);
            a.state = if a.swimming {
                if a.speed > 0.5 { "Swim" } else { "SwimIdle" }
            } else if a.climbing {
                "Climb"
            } else if a.grounded || before_y <= 0.0 && a.time - a.last_ground < 0.06 {
                if a.speed > 0.5 && input.x.hypot(input.z) > 0.05 {
                    "Walk"
                } else {
                    "Idle"
                }
            } else if a.vy > 1.0 {
                "Jump"
            } else {
                "Fall"
            };
            self.step_world();
        }
        self.actor = a;
        if self.position().y < -100.0 {
            self.events.push("void");
        }
    }
}

// Rapier scene queries for the C camera solver. These callbacks are used only
// synchronously by camera_with_history while its immutable Physics borrow lives.
unsafe extern "C" fn camera_overlap(
    world: *const std::ffi::c_void,
    point: motion::Vector,
    correction: *mut motion::Vector,
) -> i32 {
    let world = unsafe { &*world.cast::<Physics>() };
    let pose = Isometry::translation(point.x, point.y, point.z);
    let ball = Ball::new(0.28);
    let Some(handle) = world.query.intersection_with_shape(
        &world.bodies,
        &world.colliders,
        &pose,
        &ball,
        world.camera_filter(),
    ) else {
        return 0;
    };
    let Some(collider) = world.colliders.get(handle) else {
        return -1;
    };
    let Ok(Some(contact)) =
        rapier3d::parry::query::contact(collider.position(), collider.shape(), &pose, &ball, 0.0)
    else {
        return -1;
    };
    let push = g(*contact.normal1) * (0.015 - contact.dist).max(0.015);
    unsafe {
        *correction = push.into();
    }
    1
}
unsafe extern "C" fn camera_sweep(
    world: *const std::ffi::c_void,
    point: motion::Vector,
    direction: motion::Vector,
    distance: f32,
) -> f32 {
    let world = unsafe { &*world.cast::<Physics>() };
    let hit = world.query.cast_shape(
        &world.bodies,
        &world.colliders,
        &Isometry::translation(point.x, point.y, point.z),
        &v(direction.into()),
        &Ball::new(0.28),
        ShapeCastOptions {
            max_time_of_impact: distance,
            target_distance: 0.015,
            stop_at_penetration: true,
            ..Default::default()
        },
        world.camera_filter(),
    );
    hit.map_or(distance, |(_, hit)| (hit.time_of_impact - 0.015).max(0.0))
}

fn part_shape(part: &Part) -> Result<SharedShape> {
    if part.shape == 1 {
        return Ok(SharedShape::cuboid(
            part.s[0] / 2.0,
            part.s[1] / 2.0,
            part.s[2] / 2.0,
        ));
    }
    let mut points = vec![];
    if part.shape == 0 {
        for y in 0..=12 {
            for x in 0..24 {
                let a = y as f32 * std::f32::consts::PI / 12.0;
                let b = x as f32 * std::f32::consts::PI / 12.0;
                points.push(point![
                    a.sin() * b.cos() * part.s[0] / 2.0,
                    a.cos() * part.s[1] / 2.0,
                    a.sin() * b.sin() * part.s[2] / 2.0
                ]);
            }
        }
    } else {
        for end in [-0.5, 0.5] {
            for i in 0..24 {
                let a = i as f32 * std::f32::consts::TAU / 24.0;
                points.push(if part.shape == 2 {
                    point![
                        end * part.s[0],
                        a.cos() * part.s[1] / 2.0,
                        a.sin() * part.s[2] / 2.0
                    ]
                } else {
                    point![
                        a.cos() * part.s[0] / 2.0,
                        end * part.s[1],
                        a.sin() * part.s[2] / 2.0
                    ]
                });
            }
        }
    }
    SharedShape::convex_hull(&points).ok_or_else(|| anyhow!("Invalid rounded collider."))
}

fn detect_ladders(map: &Map) -> Vec<Ladder> {
    let mut columns: HashMap<[i32; 4], Vec<(usize, Vec2, f32, f32)>> = HashMap::new();
    for (index, p) in map.parts.iter().enumerate() {
        if !p.solid || p.shape != 1 || !(0.1..=1.35).contains(&p.s[1]) {
            continue;
        }
        let axis = if p.s[0] >= p.s[2] { 0 } else { 2 };
        let width = p.s[axis];
        let depth = p.s[2 - axis];
        if !(1.4..=18.0).contains(&width) || depth > 2.0 || width < depth * 1.7 {
            continue;
        }
        let q = p.rotation();
        let mut along = q * if axis == 0 { Vec3::X } else { Vec3::Z };
        let up = q * Vec3::Y;
        if along.y.abs() > 0.12 || up.y.abs() < 0.95 {
            continue;
        }
        if along.x < -0.01 || along.x.abs() < 0.01 && along.z < 0.0 {
            along = -along;
        }
        let yaw = along.z.atan2(along.x);
        let key = [
            (p.p[0] * 2.0).round() as i32,
            (p.p[2] * 2.0).round() as i32,
            (yaw * 20.0).round() as i32,
            width.round() as i32,
        ];
        columns
            .entry(key)
            .or_default()
            .push((index, along.xz(), depth, width));
    }
    let mut result = vec![];
    for mut column in columns.into_values() {
        column.sort_by(|a, b| map.parts[a.0].p[1].total_cmp(&map.parts[b.0].p[1]));
        let mut run: Vec<(usize, Vec2, f32, f32)> = vec![];
        let flush = |run: &[(usize, Vec2, f32, f32)], result: &mut Vec<Ladder>| {
            if run.len() < 3 {
                return;
            }
            let first = &map.parts[run[0].0];
            let last = &map.parts[run.last().unwrap().0];
            if last.p[1] - first.p[1] < 3.0 {
                return;
            }
            result.push(Ladder {
                parts: run.iter().map(|p| p.0).collect(),
                center: Vec2::new(first.p[0], first.p[2]),
                along: run[0].1,
                width: run.iter().map(|p| p.3).fold(f32::INFINITY, f32::min),
                depth: run.iter().map(|p| p.2).fold(0.0, f32::max),
                low: first.p[1] - first.s[1] / 2.0,
                high: last.p[1] + last.s[1] / 2.0,
            });
        };
        for rung in column {
            if let Some(last) = run.last() {
                let gap = map.parts[rung.0].p[1] - map.parts[last.0].p[1];
                if !(0.35..=4.0).contains(&gap) {
                    flush(&run, &mut result);
                    run.clear();
                }
            }
            run.push(rung);
        }
        flush(&run, &mut result);
    }
    result
}

use glam::Vec3Swizzles;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn brick_edits_reuse_terrain_collision_until_the_terrain_changes() {
        let map = Map::read(br#"{"parts":[],"terrain":{"columns":1,"rows":1,"cell":8,"origin":[-4,-4],"heights":[0,0,0,0]}}"#).unwrap();
        let before = Physics::new(Arc::new(map)).unwrap();
        let mut changed = (*before.map).clone();
        changed
            .parts
            .push(serde_json::from_value(serde_json::json!({"p":[0,4,0],"s":[4,1,4]})).unwrap());
        let edited = before.rebuild(Arc::new(changed.clone())).unwrap();
        assert_eq!(edited.parts.len(), 1);
        assert!(Arc::ptr_eq(
            &before.terrain_shape.as_ref().unwrap().0,
            &edited.terrain_shape.as_ref().unwrap().0
        ));
        Arc::make_mut(changed.terrain.as_mut().unwrap()).heights[0] = 1.;
        let terrain_edit = edited.rebuild(Arc::new(changed)).unwrap();
        assert!(!Arc::ptr_eq(
            &before.terrain_shape.as_ref().unwrap().0,
            &terrain_edit.terrain_shape.as_ref().unwrap().0
        ));
    }
    fn map() -> Arc<Map> {
        Arc::new(
            Map::read(br#"{"parts":[{"p":[0,-1,0],"s":[200,2,200]}],"spawns":[[0,0.04,0]]}"#)
                .unwrap(),
        )
    }
    #[test]
    fn camera_separates_a_head_overlapping_a_moving_wall() {
        let world = Physics::new(map()).unwrap();
        let head = Vec3::new(0., -0.03, 0.);
        let (camera, safe) = world.camera_with_history(head, head + Vec3::Z * 4., None);
        assert!(safe && camera.y >= 0.28 && camera.is_finite(), "{camera:?}");
    }
    #[test]
    fn native_controller_runs_jumps_stops_and_keeps_camera_out_of_walls() {
        let mut world = Physics::new(map()).unwrap();
        for _ in 0..60 {
            world.step(InputFrame::default());
        }
        let start = world.position();
        for n in 1..=60 {
            world.step(InputFrame {
                n,
                z: 1.0,
                ..Default::default()
            });
        }
        assert!(
            (world.position().z - start.z - 16.0).abs() < 0.2,
            "{:?}",
            world.position()
        );
        let stopped = world.position();
        for _ in 0..30 {
            world.step(InputFrame::default());
        }
        assert!(world.position().xz().distance(stopped.xz()) < 0.001);
        let ground = world.position().y;
        world.step(InputFrame {
            j: true,
            ..Default::default()
        });
        let mut high = ground;
        for _ in 0..90 {
            world.step(InputFrame::default());
            high = high.max(world.position().y);
        }
        assert!(
            (high - ground - 6.37).abs() < 0.2,
            "jump height {}",
            high - ground
        );
        let camera = world.camera(Vec3::new(0.0, 5.0, 0.0), Vec3::new(0.0, -4.0, 0.0));
        assert!(camera.y >= 0.25);
    }
}
