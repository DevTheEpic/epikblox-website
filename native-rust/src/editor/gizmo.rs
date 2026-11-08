use super::{Edit, Editor};
use crate::{camera::Camera, map::Map, ui::Frame};
use glam::{Quat, Vec2, Vec3};
use serde_json::{Value, json};
use std::sync::Arc;

pub(super) const MOVE: u8 = 3;
pub(super) const ROTATE: u8 = 4;
pub(super) const SCALE: u8 = 5;
const COLORS: [u32; 3] = [0xdd4d42ff, 0x59b346ff, 0x498bd6ff];
const AXES: [Vec3; 3] = [Vec3::X, Vec3::Y, Vec3::Z];
unsafe extern "C" {
    fn ep_studio_segment(x: f32, y: f32, end_x: f32, end_y: f32, thickness: f32, color: u32);
}

pub(super) struct Drag {
    before: Value,
    axis: usize,
    handle_axis: Vec3,
    center: Vec3,
    start: Vec2,
    pixels_per_unit: Vec2,
    first_vector: Option<Vec3>,
    part: usize,
}
fn screen(cam: &Camera, p: Vec3, viewport: Vec2) -> Option<Vec2> {
    let delta = p - cam.position;
    let forward = cam.forward();
    let right = cam.right();
    let depth = delta.dot(forward);
    if depth < 0.1 {
        return None;
    }
    let scale = viewport.y / (2. * (65f32.to_radians() / 2.).tan() * depth);
    Some(viewport / 2. + Vec2::new(delta.dot(right), -delta.dot(right.cross(forward))) * scale)
}
fn segment_distance(cursor: Vec2, a: Vec2, b: Vec2) -> f32 {
    let ab = b - a;
    let t = (cursor - a).dot(ab) / ab.length_squared().max(0.001);
    cursor.distance(a + ab * t.clamp(0., 1.))
}
fn ring_vector(
    cam: &Camera,
    cursor: Vec2,
    viewport: Vec2,
    center: Vec3,
    axis: Vec3,
) -> Option<Vec3> {
    let dir = cam.aim(cursor.x, cursor.y, viewport.x, viewport.y, false);
    let denom = dir.dot(axis);
    if denom.abs() < 0.025 {
        return None;
    }
    let t = (center - cam.position).dot(axis) / denom;
    if t < 0. {
        return None;
    }
    (cam.position + dir * t - center).try_normalize()
}
fn snap(n: f32, step: f32) -> f32 {
    if step > 0. {
        (n / step).round() * step
    } else {
        n
    }
}
fn transform(before: &Value, tool: u8, axis: usize, delta: f32, grid: f32) -> Option<Value> {
    let mut part = before.clone();
    let index = AXES[axis];
    match tool {
        MOVE => {
            let mut p: Vec3 = serde_json::from_value(before["p"].clone()).ok()?;
            p[axis] = (p[axis] + snap(delta, grid)).clamp(-2048., 2048.);
            part["p"] = json!(p);
        }
        SCALE => {
            let mut s: Vec3 = serde_json::from_value(before["s"].clone()).ok()?;
            s[axis] = (s[axis] + snap(delta, grid)).clamp(0.25, 256.);
            part["s"] = json!(s);
        }
        ROTATE => {
            let q: Quat = serde_json::from_value(before["q"].clone()).ok()?;
            let angle = if grid > 0. {
                snap(delta.to_degrees(), 15.).to_radians()
            } else {
                delta
            };
            part["q"] = json!((Quat::from_axis_angle(index, angle) * q).normalize());
        }
        _ => return None,
    }
    Some(part)
}
fn segment(a: Vec2, b: Vec2, width: f32, color: u32) {
    unsafe {
        ep_studio_segment(a.x, a.y, b.x, b.y, width, color);
    }
}

impl Editor {
    /// Only the displayed copy changes during a drag. Release records one undoable edit.
    pub fn manipulate(&mut self, f: &Frame, cam: &Camera, map: &mut Arc<Map>) -> bool {
        let in_view = self
            .workspace
            .dock
            .inside_view(f, crate::ui::display_scale())
            && !self.recovery_pending()
            && !self.close_confirm
            && !self.publish_confirm
            && !self.terrain_confirm;
        if !matches!(self.tool, MOVE | ROTATE | SCALE) || self.busy || self.thumbnail_requested {
            return false;
        }
        let Some(i) = self.selected_part(map) else {
            return false;
        };
        if self.before["locked"] == true
            || self
                .selected
                .as_deref()
                .is_some_and(|id| matches!(id, "spawn" | "baseplate"))
        {
            return false;
        }
        let vp = Vec2::new(f.width as f32, f.height as f32);
        let cursor = Vec2::new(f.mx, f.my);
        let mut handled = self.drag.is_some();
        if let Some(drag) = self.drag.as_ref() {
            let cancel = f.focused == 0 || f.pressed & (1 << 1) != 0 || i != drag.part;
            if cancel {
                self.redraw = true;
                self.drag = None;
                return true;
            }
            let delta = if self.tool == ROTATE {
                ring_vector(cam, cursor, vp, drag.center, drag.handle_axis)
                    .zip(drag.first_vector)
                    .map_or(0., |(now, start)| {
                        start.cross(now).dot(drag.handle_axis).atan2(start.dot(now))
                    })
            } else {
                (cursor - drag.start).dot(drag.pixels_per_unit)
                    / drag.pixels_per_unit.length_squared().max(0.001)
            };
            if let Some(after) = transform(&drag.before, self.tool, drag.axis, delta, self.grid) {
                if f.keys & (1 << 10) == 0 {
                    let before = self.drag.take().unwrap().before;
                    self.redraw = true;
                    if delta.abs() > 1e-4 && before != after {
                        self.apply(
                            Edit {
                                id: self.selected.clone().unwrap(),
                                before,
                                after,
                            },
                            0,
                        );
                    }
                } else {
                    let part = &mut Arc::make_mut(map).parts[i];
                    if let (Ok(p), Ok(q), Ok(s)) = (
                        serde_json::from_value(after["p"].clone()),
                        serde_json::from_value(after["q"].clone()),
                        serde_json::from_value(after["s"].clone()),
                    ) {
                        part.p = p;
                        part.q = q;
                        part.s = s;
                    }
                }
            }
        }
        let part = &map.parts[i];
        let center = Vec3::from(part.p);
        let q = Quat::from_array(part.q);
        let Some(origin) = screen(cam, center, vp) else {
            return handled;
        };
        let span = (center.distance(cam.position) * 100. / vp.y.max(200.)).clamp(2., 100.);
        let mut candidate = None;
        let mut distance = 9.;
        for axis in 0..3 {
            let handle = if self.tool == SCALE {
                q * AXES[axis]
            } else {
                AXES[axis]
            };
            let color = if self.drag.as_ref().is_some_and(|d| d.axis == axis) {
                0xffd05aff
            } else {
                COLORS[axis]
            };
            if self.tool == ROTATE {
                let u = AXES[(axis + 1) % 3];
                let v = AXES[(axis + 2) % 3];
                let mut prev = None;
                for n in 0..=48 {
                    let angle = n as f32 * std::f32::consts::TAU / 48.;
                    let p = screen(cam, center + (u * angle.cos() + v * angle.sin()) * span, vp);
                    if let (Some(a), Some(b)) = (prev, p) {
                        segment(a, b, 2., color);
                        let d = segment_distance(cursor, a, b);
                        if d < distance {
                            if let Some(first) = ring_vector(cam, cursor, vp, center, handle) {
                                candidate = Some((axis, handle, Vec2::ZERO, Some(first)));
                                distance = d;
                            }
                        }
                    }
                    prev = p;
                }
            } else if let Some(end) = screen(cam, center + handle * span, vp) {
                let dir = end - origin;
                if dir.length() < 9. {
                    continue;
                }
                segment(origin, end, 3., color);
                let u = dir.normalize();
                let side = Vec2::new(-u.y, u.x);
                if self.tool == MOVE {
                    segment(end, end - u * 10. + side * 5., 3., color);
                    segment(end, end - u * 10. - side * 5., 3., color);
                } else {
                    segment(end - u * 3., end + u * 3., 8., color);
                }
                let d = segment_distance(cursor, origin + dir * 0.25, end);
                if d < distance {
                    candidate = Some((axis, handle, dir / span, None));
                    distance = d;
                }
            }
        }
        if self.drag.is_none() && in_view && !self.typing && f.focused != 0 && f.left != 0 {
            if let Some((axis, handle, pixels, first)) = candidate {
                self.drag = Some(Drag {
                    before: self.before.clone(),
                    axis,
                    handle_axis: handle,
                    center,
                    start: cursor,
                    pixels_per_unit: pixels,
                    first_vector: first,
                    part: i,
                });
                handled = true;
            }
        }
        handled
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_gizmos_snap_sizes_positions_and_world_rotations() {
        let part = json!({"id":"beacon","p":[2.,3.,4.],"s":[3.,4.,5.],"q":[0.,0.,0.,1.]});
        assert_eq!(
            transform(&part, MOVE, 1, 1.8, 1.).unwrap()["p"],
            json!([2., 5., 4.])
        );
        assert_eq!(
            transform(&part, SCALE, 0, -10., 1.).unwrap()["s"],
            json!([0.25, 4., 5.])
        );
        let value = transform(&part, ROTATE, 1, 17f32.to_radians(), 1.).unwrap();
        let q: Quat = serde_json::from_value(value["q"].clone()).unwrap();
        assert!((q.angle_between(Quat::from_rotation_y(15f32.to_radians()))).abs() < 0.001);
        assert_eq!(part["s"], json!([3., 4., 5.]));
        let c = Camera::default();
        let vp = Vec2::new(1280., 720.);
        let look = c.position + c.forward() * 10.;
        assert!(screen(&c, look, vp).unwrap().distance(vp / 2.) < 0.002);
        assert!(screen(&c, look + c.right(), vp).unwrap().x > vp.x / 2.);
    }
}
