use glam::Vec2;
use serde::{Deserialize, Serialize};

pub const W: u32 = 1;
pub const S: u32 = 2;
pub const A: u32 = 4;
pub const D: u32 = 8;
pub const UP: u32 = 16;
pub const DOWN: u32 = 32;

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
pub struct InputFrame {
    pub n: u64,
    pub x: f32,
    pub z: f32,
    pub j: bool,
    #[serde(rename = "lookYaw", skip_serializing_if = "Option::is_none")]
    pub look_yaw: Option<f32>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub u: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub d: bool,
}

#[derive(Default)]
pub struct InputState {
    keys: u32,
    jump: bool,
}

impl InputState {
    pub fn sample(&mut self, keys: u32, jump_pressed: bool, focused: bool, blocked: bool) {
        if !focused || blocked {
            self.clear();
            return;
        }
        self.keys = keys;
        self.jump |= jump_pressed;
    }
    pub fn clear(&mut self) {
        self.keys = 0;
        self.jump = false;
    }
    pub fn frame(&mut self, n: u64, yaw: f32, face_camera: bool) -> InputFrame {
        let across = (self.keys & D != 0) as u8 as f32 - (self.keys & A != 0) as u8 as f32;
        let ahead = (self.keys & W != 0) as u8 as f32 - (self.keys & S != 0) as u8 as f32;
        let v = Vec2::new(
            across * yaw.cos() + ahead * yaw.sin(),
            across * yaw.sin() - ahead * yaw.cos(),
        )
        .clamp_length_max(1.0);
        let jump = std::mem::take(&mut self.jump);
        InputFrame {
            n,
            x: v.x,
            z: v.y,
            j: jump,
            look_yaw: face_camera.then(|| yaw.sin().atan2(-yaw.cos())),
            u: self.keys & UP != 0,
            d: self.keys & DOWN != 0,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn diagonal_speed_jump_edge_and_focus_release() {
        let mut s = InputState::default();
        s.sample(W | D, true, true, false);
        let a = s.frame(1, 0.0, false);
        assert!((a.x.hypot(a.z) - 1.0).abs() < 1e-6);
        assert!(a.j);
        assert!(!s.frame(2, 0.0, false).j);
        s.sample(W, false, false, false);
        let a = s.frame(3, 0.0, false);
        assert_eq!((a.x, a.z), (0.0, 0.0));
    }
}
