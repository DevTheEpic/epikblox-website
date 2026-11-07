use glam::Vec3;

#[derive(Clone, Copy, Debug)]
pub struct Camera {
    pub yaw: f32,
    pub pitch: f32,
    pub distance: f32,
    pub shift_lock: bool,
    pub position: Vec3,
    pub target: Vec3,
}

impl Default for Camera {
    fn default() -> Self {
        Self {
            yaw: 0.0,
            pitch: -0.22,
            distance: 14.0,
            shift_lock: false,
            position: Vec3::new(0.0, 8.0, 14.0),
            target: Vec3::new(0.0, 5.0, 0.0),
        }
    }
}

impl Camera {
    pub fn turn(&mut self, x: f32, y: f32, sensitivity: f32) {
        if !x.is_finite() || !y.is_finite() {
            return;
        }
        let speed = 0.003 * sensitivity.clamp(0.05, 5.0);
        self.yaw = (self.yaw + x * speed).rem_euclid(std::f32::consts::TAU);
        self.pitch = (self.pitch - y * speed).clamp(-1.48, 1.48);
    }
    pub fn zoom(&mut self, steps: f32) {
        if !steps.is_finite() || steps == 0.0 {
            return;
        }
        let factor = (-steps.clamp(-10.0, 10.0) * 0.18).exp();
        let mut distance = self.distance * factor;
        if self.first_person() && factor > 1.0 {
            distance = 3.0;
        } else if !self.first_person() && factor < 1.0 && distance < 1.5 {
            distance = 0.05;
        }
        self.distance = distance.clamp(0.05, 160.0);
    }
    pub fn first_person(&self) -> bool {
        self.distance <= 0.7
    }
    pub fn forward(&self) -> Vec3 {
        Vec3::new(
            self.yaw.sin() * self.pitch.cos(),
            self.pitch.sin(),
            -self.yaw.cos() * self.pitch.cos(),
        )
    }
    pub fn right(&self) -> Vec3 {
        Vec3::new(self.yaw.cos(), 0.0, self.yaw.sin())
    }
    pub fn body_yaw(&self) -> f32 {
        self.yaw.sin().atan2(-self.yaw.cos())
    }
    pub fn desired(&self, feet: Vec3) -> (Vec3, Vec3) {
        let head = feet + Vec3::Y * 5.0;
        let shoulder = if self.shift_lock && !self.first_person() {
            self.right() * 1.75
        } else {
            Vec3::ZERO
        };
        (head, head + shoulder - self.forward() * self.distance)
    }
    pub fn place(&mut self, feet: Vec3, safe: Vec3) {
        let _ = feet;
        self.position = safe;
        self.target = safe + self.forward();
    }
    pub fn aim(&self, x: f32, y: f32, width: f32, height: f32, locked: bool) -> Vec3 {
        if locked {
            return self.forward();
        }
        let nx = 2.0 * x / width.max(1.0) - 1.0;
        let ny = 1.0 - 2.0 * y / height.max(1.0);
        let forward = self.forward();
        let right = self.right();
        let up = right.cross(forward);
        let tan = (65.0f32.to_radians() / 2.0).tan();
        (forward + right * nx * width / height.max(1.0) * tan + up * ny * tan).normalize_or_zero()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_mouse_uses_pixels_and_center_aim_matches_the_drawn_camera() {
        let mut c = Camera::default();
        c.turn(100.0, 0.0, 1.0);
        assert!((c.yaw - 0.3).abs() < 1e-6);
        for (w, h) in [(800.0, 600.0), (1920.0, 1080.0)] {
            assert!(c.aim(w / 2.0, h / 2.0, w, h, false).distance(c.forward()) < 1e-6);
        }
        c.turn(f32::NAN, 0.0, 1.0);
        assert!(c.yaw.is_finite());
    }
    #[test]
    fn zoom_keeps_first_person_entry_and_exit_distinct() {
        let mut c = Camera::default();
        for _ in 0..40 {
            c.zoom(1.0);
        }
        assert!(c.first_person());
        c.zoom(-0.1);
        assert_eq!(c.distance, 3.0);
    }
}
