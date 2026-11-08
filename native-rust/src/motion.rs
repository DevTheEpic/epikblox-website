//! C gameplay rules shared by the native player and headless prediction tests.
use glam::Vec3;
use std::ffi::c_void;

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub(crate) struct Vector {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}
impl From<Vec3> for Vector {
    fn from(v: Vec3) -> Self {
        Self {
            x: v.x,
            y: v.y,
            z: v.z,
        }
    }
}
impl From<Vector> for Vec3 {
    fn from(v: Vector) -> Self {
        Self::new(v.x, v.y, v.z)
    }
}

#[repr(C)]
pub(crate) struct TravelInput {
    pub position: Vector,
    pub support: Vector,
    pub input_x: f32,
    pub input_z: f32,
    pub launch_x: f32,
    pub launch_z: f32,
    pub vy: f32,
    pub water_level: f32,
    pub anchor_x: f32,
    pub anchor_z: f32,
    pub toward_x: f32,
    pub toward_z: f32,
    pub fly: i32,
    pub swimming: i32,
    pub climbing: i32,
    pub stepping: i32,
    pub jump: i32,
    pub up: i32,
    pub down: i32,
}
#[repr(C)]
pub(crate) struct Travel {
    pub delta: Vector,
    pub vy: f32,
    pub follows_slope: i32,
}
unsafe extern "C" {
    pub(crate) fn ep_motion_turn(
        yaw: &mut f32,
        pitch: &mut f32,
        dx: f32,
        dy: f32,
        height: f32,
        sensitivity: f32,
        locked: i32,
    );
    pub(crate) fn ep_motion_orbit_keys(
        yaw: &mut f32,
        pitch: &mut f32,
        turn: i32,
        tilt: i32,
        dt: f32,
    );
    pub(crate) fn ep_motion_zoom(distance: f32, wheel: f32, steps: i32) -> f32;
    pub(crate) fn ep_motion_direction(yaw: f32, right: f32, ahead: f32, x: &mut f32, z: &mut f32);
    pub(crate) fn ep_motion_facing(
        yaw: f32,
        x: f32,
        z: f32,
        climbing: i32,
        look_yaw: f32,
        dt: f32,
    ) -> f32;
    pub(crate) fn ep_motion_travel(input: &TravelInput, dt: f32) -> Travel;
    pub(crate) fn ep_motion_camera_obstruction(
        world: *const c_void,
        overlap: unsafe extern "C" fn(*const c_void, Vector, *mut Vector) -> i32,
        sweep: unsafe extern "C" fn(*const c_void, Vector, Vector, f32) -> f32,
        head: Vector,
        desired: Vector,
        last_safe: *const Vector,
        safe: &mut i32,
    ) -> Vector;
}
