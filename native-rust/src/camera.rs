use crate::motion;
use glam::Vec3;

// Rest-pose bounding-box center of the R6 head mesh.
const HEAD_HEIGHT: f32 = 4.5;

#[derive(Clone, Copy, Debug)]
pub struct Camera {
    pub yaw: f32,
    pub pitch: f32,
    pub distance: f32,
    pub shift_lock: bool,
    pub last_safe: Option<Vec3>,
    /// Last followed character revision and death state for camera obstruction history.
    pub subject: Option<(u64, bool)>,
    pub clipped_first_person: bool,
    pub position: Vec3,
    pub target: Vec3,
}

impl Default for Camera {
    fn default() -> Self {
        Self {
            yaw: std::f32::consts::PI,
            pitch: -4.0f32.atan2(14.0),
            distance: 4.0f32.hypot(14.0),
            shift_lock: false,
            last_safe: None,
            subject: None,
            clipped_first_person: false,
            position: Vec3::new(0.0, HEAD_HEIGHT + 4.0, -14.0),
            target: Vec3::new(0.0, HEAD_HEIGHT, 0.0),
        }
    }
}

impl Camera {
    pub fn turn(&mut self, x: f32, y: f32, sensitivity: f32, height: f32) {
        let locked = self.first_person() || self.shift_lock;
        unsafe {
            motion::ep_motion_turn(
                &mut self.yaw,
                &mut self.pitch,
                x,
                y,
                height,
                sensitivity,
                locked as i32,
            )
        };
        self.target = self.position + self.forward();
    }
    pub fn orbit_keys(&mut self, turn: i32, tilt: i32, dt: f32) {
        unsafe { motion::ep_motion_orbit_keys(&mut self.yaw, &mut self.pitch, turn, tilt, dt) };
        self.target = self.position + self.forward();
    }
    pub fn zoom(&mut self, wheel: f32) {
        self.distance = unsafe { motion::ep_motion_zoom(self.distance, wheel, 0) };
    }
    pub fn zoom_key(&mut self, step: i32) {
        self.distance = unsafe { motion::ep_motion_zoom(self.distance, 0., step) };
    }
    pub fn first_person(&self) -> bool {
        self.distance <= 0.7 || self.clipped_first_person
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
    pub fn rest_head(feet: Vec3) -> Vec3 {
        feet + Vec3::Y * HEAD_HEIGHT
    }
    pub fn desired(&self, feet: Vec3) -> (Vec3, Vec3) {
        let head = Self::rest_head(feet);
        (head, self.orbit_eye(head))
    }
    fn orbit_eye(&self, head: Vec3) -> Vec3 {
        let shoulder = if self.shift_lock && !self.first_person() {
            self.right() * 1.75
        } else {
            Vec3::ZERO
        };
        head + shoulder - self.forward() * self.distance
    }
    pub fn place(&mut self, feet: Vec3, safe: Vec3) {
        self.place_at_head(Self::rest_head(feet), safe);
    }
    fn place_at_head(&mut self, head: Vec3, eye: Vec3) {
        self.clipped_first_person = eye.distance(head) <= 0.7;
        self.position = eye;
        self.target = if self.first_person() || self.shift_lock {
            eye + self.forward()
        } else {
            head
        };
    }
    pub fn follow_head(&mut self, head: Vec3, revision: u64, dead: bool, physics: &crate::physics::Physics) {
        let subject = Some((revision, dead));
        if self.subject != subject {
            self.last_safe = None;
            self.clipped_first_person = false;
            self.subject = subject;
        }
        let (eye, clear) = physics.camera_with_history(head, self.orbit_eye(head), self.last_safe);
        if clear { self.last_safe = Some(eye); }
        self.place_at_head(head, eye);
    }
    fn view_axes(&self) -> (Vec3, Vec3) {
        let forward = (self.target - self.position).try_normalize().unwrap_or_else(|| self.forward());
        let right = forward.cross(Vec3::Y).try_normalize().unwrap_or_else(|| self.right());
        (forward, right)
    }
    pub fn project(&self, p: Vec3, viewport: glam::Vec2) -> Option<glam::Vec2> {
    let delta = p - self.position;
    let (forward, right) = self.view_axes();
    let depth = delta.dot(forward);
    if depth < 0.1 {
        return None;
    }
    let scale = viewport.y / (2. * (65f32.to_radians() / 2.).tan() * depth);
    Some(viewport / 2. + glam::Vec2::new(delta.dot(right), -delta.dot(right.cross(forward))) * scale)
    }
    pub fn aim(&self, x: f32, y: f32, width: f32, height: f32, locked: bool) -> Vec3 {
        let (forward, right) = self.view_axes();
        if locked {
            return forward;
        }
        let nx = 2.0 * x / width.max(1.0) - 1.0;
        let ny = 1.0 - 2.0 * y / height.max(1.0);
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
        c.turn(100.0, 0.0, 1.0, 800.0);
        let turn = std::f32::consts::TAU * 1.2 / 8.0;
        assert!((c.yaw - std::f32::consts::PI - turn).abs() < 1e-6);
        for (w, h) in [(800.0, 600.0), (1920.0, 1080.0)] {
            assert!(c.aim(w / 2.0, h / 2.0, w, h, false).distance(c.forward()) < 1e-6);
        }
        c.turn(f32::NAN, 0.0, 1.0, 800.0);
        assert!(c.yaw.is_finite());
    }
    #[test]
    fn entry_pivot_and_drag_match_browser_at_both_viewport_heights() {
        let start = Camera::default();
        let feet = Vec3::new(8., 2., -3.);
        let (head, eye) = start.desired(feet);
        assert!(head.distance(feet + Vec3::Y * 4.5) < 1e-5);
        assert!((eye - head).distance(Vec3::new(0., 4., -14.)) < 1e-5);
        let mut a = start;
        let mut b = start;
        a.turn(90., 45., 1., 900.);
        b.turn(60., 30., 1., 600.);
        assert!((a.yaw - b.yaw).abs() < 1e-6 && (a.pitch - b.pitch).abs() < 1e-6);
        let mut locked = start;
        locked.shift_lock = true;
        locked.turn(90., 45., 1., 900.);
        assert!((locked.yaw - start.yaw - 0.6 * (a.yaw - start.yaw)).abs() < 1e-6);
        a.place(feet, head + Vec3::X * 0.3);
        assert!(a.first_person());
        a.place(feet, eye);
        assert!(!a.first_person());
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
