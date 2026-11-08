use crate::motion;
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
    direction: Option<f32>,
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
        self.direction = None;
    }
    pub fn frame(&mut self, n: u64, yaw: f32, face_camera: bool) -> InputFrame {
        let across = (self.keys & D != 0) as u8 as f32 - (self.keys & A != 0) as u8 as f32;
        let ahead = (self.keys & W != 0) as u8 as f32 - (self.keys & S != 0) as u8 as f32;
        let (mut x, mut z) = (0.0, 0.0);
        unsafe { motion::ep_motion_direction(yaw, across, ahead, &mut x, &mut z) };
        // Send the same curved path to prediction and the authoritative server.
        // Starting, stopping and reversing must still take effect on this tick.
        if x != 0. || z != 0. {
            let target = x.atan2(z);
            let mut heading = target;
            if let Some(previous) = self.direction {
                let delta = (target - previous).sin().atan2((target - previous).cos());
                if delta.abs() < std::f32::consts::PI - 0.001 {
                    let step = 12. * crate::physics::STEP;
                    heading = previous + delta.clamp(-step, step);
                }
            }
            self.direction = Some(heading);
            (x, z) = (heading.sin(), heading.cos());
        } else {
            self.direction = None;
        }
        let jump = std::mem::take(&mut self.jump) || self.keys & UP != 0;
        InputFrame {
            n,
            x,
            z,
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
    #[test]
    fn held_jump_and_diagonal_transition_use_fixed_simulation_ticks() {
        let mut input=InputState::default();
        input.sample(W|UP,true,true,false);
        let first=input.frame(1,0.,false);
        input.sample(W|D|UP,false,true,false);
        let mut previous=first.x;
        for tick in 2..=5 {
            let frame=input.frame(tick,0.,false);
            assert!(frame.j && frame.x>previous);
            assert!((frame.x.hypot(frame.z)-1.).abs()<0.0001);
            previous=frame.x;
        }
        assert!((previous-0.5_f32.sqrt()).abs()<0.0001);
        input.sample(0,false,true,false);
        let stopped=input.frame(6,0.,false);
        assert_eq!((stopped.x,stopped.z,stopped.j),(0.,0.,false));
    }

}
