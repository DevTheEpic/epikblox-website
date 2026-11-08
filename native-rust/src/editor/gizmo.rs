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
    before: Vec<(usize, Value)>,
    sounds: Vec<Value>,
    multi: bool,
    extent: f32,
    primary: String,
    axis: usize,
    handle_axis: Vec3,
    center: Vec3,
    start: Vec2,
    pixels_per_unit: Vec2,
    first_vector: Option<Vec3>,
}
/// A Select-tool drag follows a horizontal plane through the grabbed point.
pub(super) struct DirectDrag {
    index: usize,
    original: Value,
    hit: Vec3,
    normal: Vec3,
    start: Vec2,
    activated: bool,
}
impl DirectDrag {
    pub(super) fn new(index:usize, original:Value, hit:Vec3, cam:&Camera, f:&Frame)->Self {
        let dir=(hit-cam.position).normalize_or_zero();
        let normal=if dir.y.abs()>0.15 {Vec3::Y} else {cam.forward()};
        Self{index,original,hit,normal,start:Vec2::new(f.mx,f.my),activated:false}
    }
    fn position(&self,cam:&Camera,f:&Frame,grid:f32)->Option<Vec3>{
        let ray=cam.aim(f.mx,f.my,f.width as f32,f.height as f32,false);
        let denom=ray.dot(self.normal);
        if denom.abs()<0.025{return None;}
        let distance=(self.hit-cam.position).dot(self.normal)/denom;
        if !(0.0..=3000.0).contains(&distance){return None;}
        let delta=cam.position+distance*ray-self.hit;
        let start:Vec3=serde_json::from_value(self.original["p"].clone()).ok()?;
        let p=start+Vec3::new(snap(delta.x,grid),snap(delta.y,grid),snap(delta.z,grid));
        (p.is_finite() && p.abs().max_element()<=2048.).then_some(p)
    }
}
fn screen(cam: &Camera, p: Vec3, viewport: Vec2) -> Option<Vec2> {
    cam.project(p,viewport)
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
// World-space group positions are preserved when parenting. Rotation uses a
// shared pivot; scaling a rotated assembly uniformly avoids shearing its parts.
pub(super) fn group_transform(
    before: &Value,
    tool: u8,
    axis: usize,
    delta: f32,
    grid: f32,
    center: Vec3,
    extent: f32,
) -> Option<Value> {
    let original: Vec3 = serde_json::from_value(before["p"].clone()).ok()?;
    let mut part = before.clone();
    let offset = original - center;
    let pos = match tool {
        MOVE => original + AXES[axis] * snap(delta, grid),
        ROTATE => {
            let angle = if grid > 0. {
                snap(delta.to_degrees(), 15.).to_radians()
            } else {
                delta
            };
            let rotation = Quat::from_axis_angle(AXES[axis], angle);
            if before["q"].is_array() {
                let q: Quat = serde_json::from_value(before["q"].clone()).ok()?;
                part["q"] = json!((rotation * q).normalize());
            }
            center + rotation * offset
        }
        SCALE => {
            let ratio = (1. + snap(delta, grid) / extent.max(0.25)).max(0.);
            if before["s"].is_array() {
                let size: Vec3 = serde_json::from_value(before["s"].clone()).ok()?;
                let scaled = size * ratio;
                if scaled.min_element() < 0.25 || scaled.max_element() > 256. {
                    return None;
                }
                part["s"] = json!(scaled);
            }
            center + offset * ratio
        }
        _ => return None,
    };
    if !pos.is_finite() || pos.abs().max_element() > 2048. {
        return None;
    }
    part["p"] = json!(pos);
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
        if let Some(mut drag)=self.direct_drag.take(){
            if f.focused==0 || f.pressed & (1<<1)!=0 || self.tool!=1 || self.busy
                || self.selected.as_deref()!=drag.original["id"].as_str() || self.preview_id.is_some()
                || map.parts.get(drag.index).and_then(|p|p.extra.get("id"))!=drag.original.get("id") {
                self.redraw=drag.activated;
                return true;
            }
            drag.activated |= drag.start.distance(Vec2::new(f.mx,f.my))>=3.;
            let released=f.keys&(1<<10)==0;
            if drag.activated {
                if let Some(p)=drag.position(cam,f,self.grid){
                    if released {
                        let mut after=drag.original.clone();after["p"]=json!(p);
                        if after!=drag.original {
                            self.apply(Edit{id:super::hierarchy::id(&after).into(),before:drag.original,after},0);
                        }
                        self.redraw=true;
                        return true;
                    }
                    Arc::make_mut(map).parts[drag.index].p=p.to_array();
                }
            }
            if released { self.redraw |= drag.activated; } else {self.direct_drag=Some(drag);}
            return true;
        }
        if self.open_menu.is_some() || self.period_panel.is_some() { return false; }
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
        if self.explorer.menu.is_some() || self.explorer.choosing_parent {
            return false;
        }
        let indices = self.selected_part_indices(map);
        if indices.is_empty() && self.before["asset"].is_null() {
            return false;
        }
        let multi = indices.len() != 1
            || !self.secondary.is_empty()
            || self.selected.as_ref().is_some_and(|s| self.is_model(s));
        if indices
            .iter()
            .any(|i| map.parts[*i].extra.get("locked") == Some(&Value::Bool(true)) && map.parts[*i].extra.get("id").and_then(Value::as_str)!=Some("baseplate"))
        {
            return false;
        }
        let vp = Vec2::new(f.width as f32, f.height as f32);
        let cursor = Vec2::new(f.mx, f.my);
        let mut handled = self.drag.is_some();
        if let Some(drag) = self.drag.as_ref() {
            let cancel = f.focused == 0
                || f.pressed & (1 << 1) != 0
                || self.selected.as_deref() != Some(&drag.primary);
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
            let result = |before: &Value| {
                if drag.multi {
                    group_transform(
                        before,
                        self.tool,
                        drag.axis,
                        delta,
                        self.grid,
                        drag.center,
                        drag.extent,
                    )
                } else {
                    transform(before, self.tool, drag.axis, delta, self.grid)
                }
            };
            let updated: Option<Vec<_>> = drag
                .before
                .iter()
                .map(|(i, part)| result(part).map(|after| (*i, after)))
                .collect();
            let points: Option<Vec<_>> = drag
                .sounds
                .iter()
                .map(|s| {
                    group_transform(
                        s,
                        self.tool,
                        drag.axis,
                        delta,
                        self.grid,
                        drag.center,
                        drag.extent,
                    )
                })
                .collect();
            let released = f.keys & (1 << 10) == 0;
            if let (Some(updated), Some(points)) = (updated, points) {
                if released {
                    let drag = self.drag.take().unwrap();
                    self.redraw = true;
                    if delta.abs() > 1e-4 {
                        let mut edits: Vec<_> = drag
                            .before
                            .into_iter()
                            .zip(updated)
                            .filter(|((_, before), (_, after))| before != after)
                            .map(|((_, before), (_, after))| Edit {
                                id: super::hierarchy::id(&before).into(),
                                before,
                                after,
                            })
                            .collect();
                        if !points.is_empty() {
                            let mut sounds =
                                super::hierarchy::items(&self.document["world"], "sounds").to_vec();
                            for point in points {
                                if let Some(original) =
                                    sounds.iter_mut().find(|s| s["id"] == point["id"])
                                {
                                    *original = point;
                                }
                            }
                            if sounds != super::hierarchy::items(&self.document["world"], "sounds")
                            {
                                edits.push(self.sounds_edit(sounds));
                            }
                        }
                        if !edits.is_empty() {
                            self.apply_batch(edits, 0);
                        }
                    }
                } else {
                    let map = Arc::make_mut(map);
                    for (i, after) in updated {
                        if let (Ok(p), Ok(q), Ok(s)) = (
                            serde_json::from_value(after["p"].clone()),
                            serde_json::from_value(after["q"].clone()),
                            serde_json::from_value(after["s"].clone()),
                        ) {
                            map.parts[i].p = p;
                            map.parts[i].q = q;
                            map.parts[i].s = s;
                        }
                    }
                }
            } else if released {
                self.drag = None;
                self.redraw = true;
                self.error = "The transform exceeds the supported position or size limits.".into();
            }
        }
        let sound_ids = if multi {
            self.selected_sound_ids()
        } else {
            Default::default()
        };
        let sounds: Vec<_> = super::hierarchy::items(&self.document["world"], "sounds")
            .iter()
            .filter(|s| sound_ids.contains(super::hierarchy::id(s)))
            .collect();
        let mut min = Vec3::splat(f32::INFINITY);
        let mut max = -min;
        for &index in &indices {
            let p = &map.parts[index];
            let pos = Vec3::from(p.p);
            let size = Vec3::from(p.s) * 0.5;
            let rot = Quat::from_array(p.q);
            let ext = (rot * Vec3::X).abs() * size.x
                + (rot * Vec3::Y).abs() * size.y
                + (rot * Vec3::Z).abs() * size.z;
            min = min.min(pos - ext);
            max = max.max(pos + ext);
        }
        for sound in &sounds {
            if let Ok(pos) = serde_json::from_value::<Vec3>(sound["p"].clone()) {
                min = min.min(pos);
                max = max.max(pos);
            }
        }
        if !min.is_finite() {
            return handled;
        }
        let center = (min + max) * 0.5;
        let extent = max - min;
        let q = if !multi {
            Quat::from_array(map.parts[indices[0]].q)
        } else {
            Quat::IDENTITY
        };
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
                let by_id = super::hierarchy::SceneIndex::new(&self.document["world"]);
                let before: Vec<_> = indices
                    .iter()
                    .filter_map(|i| {
                        let key = map.parts[*i].extra.get("id")?.as_str()?;
                        Some((*i, (*by_id.by_id.get(key)?).clone()))
                    })
                    .collect();
                self.drag = Some(Drag {
                    before,
                    sounds: sounds.into_iter().cloned().collect(),
                    multi,
                    extent: extent[axis].max(1.),
                    primary: self.selected.clone().unwrap_or_default(),
                    axis,
                    handle_axis: handle,
                    center,
                    start: cursor,
                    pixels_per_unit: pixels,
                    first_vector: first,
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
