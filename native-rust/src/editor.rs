use crate::{
    camera::Camera,
    map::Map,
    service::Api,
    ui::{self, Frame, Rect, Theme},
};
use anyhow::{Result, ensure};
use base64::Engine;
use crossbeam_channel::{Receiver, Sender, unbounded};
use glam::{Quat, Vec3};
use serde_json::{Value, json};
use std::time::{Duration, Instant};

#[derive(Clone, Debug)]
pub struct Edit {
    pub id: String,
    pub before: Value,
    pub after: Value,
}
impl Edit {
    pub fn reverse(&self) -> Self {
        Self {
            id: self.id.clone(),
            before: self.after.clone(),
            after: self.before.clone(),
        }
    }
    fn json(&self) -> Value {
        json!({"id":self.id,"before":self.before,"after":self.after})
    }
}
enum Operation {
    Poll,
    Change(Edit, u8),
    Publish,
    Invite,
}
struct Reply {
    operation: Operation,
    result: Result<Value, String>,
}
pub struct Editor {
    api: Api,
    pub document: Value,
    pub selected: Option<String>,
    before: Value,
    tool: u8,
    values: [String; 9],
    name: String,
    invite: String,
    error: String,
    status: String,
    busy: bool,
    polling: bool,
    poll_at: Instant,
    tx: Sender<Reply>,
    rx: Receiver<Reply>,
    undo: Vec<Edit>,
    redo: Vec<Edit>,
    publish_confirm: bool,
    terrain_confirm: bool,
    pub typing: bool,
    property_scroll: f32,
}
pub fn pick(map: &Map, origin: Vec3, direction: Vec3) -> Option<(usize, Vec3)> {
    let mut nearest = None;
    let mut distance = 2000f32;
    for (i, part) in map.parts.iter().enumerate() {
        if part.alpha <= 0. {
            continue;
        }
        let q = Quat::from_array(part.q).normalize().inverse();
        let p = q * (origin - Vec3::from(part.p));
        let d = q * direction;
        let size = Vec3::from(part.s) / 2.;
        let mut near = 0f32;
        let mut far = distance;
        for axis in 0..3 {
            if d[axis].abs() < 1e-7 {
                if p[axis].abs() > size[axis] {
                    far = -1.;
                    break;
                }
            } else {
                let a = (-size[axis] - p[axis]) / d[axis];
                let b = (size[axis] - p[axis]) / d[axis];
                near = near.max(a.min(b));
                far = far.min(a.max(b));
            }
        }
        if near <= far && far >= 0. && near < distance {
            distance = near;
            nearest = Some((i, origin + direction * near));
        }
    }
    nearest
}
impl Editor {
    pub fn new(api: Api, document: Value) -> Result<Self> {
        ensure!(
            crate::protocol::uuid(document["id"].as_str().unwrap_or(""))
                && document["world"]["parts"].is_array(),
            "Invalid private game."
        );
        let (tx, rx) = unbounded();
        let name = document["name"].as_str().unwrap_or("My Game").into();
        Ok(Self {
            api,
            document,
            selected: None,
            before: Value::Null,
            tool: 0,
            values: Default::default(),
            name,
            invite: String::new(),
            error: String::new(),
            status: String::new(),
            busy: false,
            polling: false,
            poll_at: Instant::now(),
            tx,
            rx,
            undo: vec![],
            redo: vec![],
            publish_confirm: false,
            terrain_confirm: false,
            typing: false,
            property_scroll: 0.,
        })
    }
    pub fn id(&self) -> &str {
        self.document["id"].as_str().unwrap_or("")
    }
    fn send(&mut self, path: String, body: Value, operation: Operation) {
        if self.busy {
            return;
        }
        self.busy = true;
        self.error.clear();
        let api = self.api.clone();
        let tx = self.tx.clone();
        std::thread::spawn(move || {
            let result = api
                .json(reqwest::Method::POST, &path, Some(&body))
                .map_err(|e| e.to_string());
            let _ = tx.send(Reply { operation, result });
        });
    }
    pub fn apply(&mut self, edit: Edit, mode: u8) {
        let path = format!("/api/build/games/{}/edits", self.id());
        self.send(
            path,
            json!({"operationId":uuid::Uuid::new_v4().to_string(),"edits":[edit.json()]}),
            Operation::Change(edit, mode),
        );
    }
    fn select(&mut self, value: Value) {
        self.selected = value["id"].as_str().map(str::to_owned);
        self.before = value;
        let p: Vec3 = serde_json::from_value(self.before["p"].clone()).unwrap_or(Vec3::ZERO);
        let s: Vec3 = serde_json::from_value(self.before["s"].clone()).unwrap_or(Vec3::ONE);
        let q: Quat = serde_json::from_value(self.before["q"].clone()).unwrap_or(Quat::IDENTITY);
        let (a, b, c) = q.to_euler(glam::EulerRot::XYZ);
        let values = [
            p.x,
            p.y,
            p.z,
            s.x,
            s.y,
            s.z,
            a.to_degrees(),
            b.to_degrees(),
            c.to_degrees(),
        ];
        for (i, n) in values.into_iter().enumerate() {
            self.values[i] = format!("{n:.2}");
        }
    }
    fn poll(&mut self) {
        while let Ok(reply) = self.rx.try_recv() {
            if matches!(reply.operation, Operation::Poll) {
                self.polling = false;
            } else {
                self.busy = false;
            }
            match reply.result {
                Ok(value) => match reply.operation {
                    Operation::Poll => {
                        if value["changed"] != false
                            && value["world"].is_object()
                            && value["revision"].as_u64().unwrap_or(0)
                                >= self.document["revision"].as_u64().unwrap_or(0)
                        {
                            self.document = value;
                        }
                    }
                    Operation::Change(edit, mode) => {
                        self.document = value;
                        self.status = "Saved.".into();
                        if mode == 0 {
                            self.undo.push(edit.clone());
                            self.redo.clear();
                        } else if mode == 1 {
                            self.undo.pop();
                            self.redo.push(edit.reverse());
                        } else {
                            self.redo.pop();
                            self.undo.push(edit.clone());
                        }
                        if self.undo.len() > 100 {
                            self.undo.remove(0);
                        }
                        if !edit.after.is_null() && edit.id != "$terrain" {
                            self.select(edit.after);
                        } else {
                            self.selected = None;
                            self.before = Value::Null;
                        }
                    }
                    Operation::Publish => {
                        self.document["revision"] = value["revision"].clone();
                        self.status = format!("Published. {}", value["url"].as_str().unwrap_or(""));
                        self.publish_confirm = false;
                    }
                    Operation::Invite => {
                        self.status = "Invitation sent.".into();
                        self.invite.clear();
                    }
                },
                Err(e) => self.error = e,
            }
        }
        if !self.busy && !self.polling && self.poll_at.elapsed() > Duration::from_secs(3) {
            self.polling = true;
            self.poll_at = Instant::now();
            let path = format!(
                "/api/build/games/{}?revision={}",
                self.id(),
                self.document["revision"].as_u64().unwrap_or(1)
            );
            let api = self.api.clone();
            let tx = self.tx.clone();
            std::thread::spawn(move || {
                let result = api
                    .json(reqwest::Method::GET, &path, None)
                    .map_err(|e| e.to_string());
                let _ = tx.send(Reply {
                    operation: Operation::Poll,
                    result,
                });
            });
        }
    }
    pub fn world_click(&mut self, f: &Frame, camera: &Camera, map: &Map) {
        let scale = ui::display_scale();
        if self.tool == 0
            || self.busy
            || self.typing
            || f.left == 0
            || f.my < 104. * scale
            || f.mx > f.width as f32 - 276. * scale
        {
            return;
        }
        let hit = pick(
            map,
            camera.position,
            camera.aim(f.mx, f.my, f.width as f32, f.height as f32, false),
        );
        if self.tool == 2 {
            let p = hit
                .map(|(_, p)| p + Vec3::Y * 0.5)
                .unwrap_or(camera.position + camera.forward() * 20.);
            let p = [p.x.round(), p.y.round(), p.z.round()];
            let id = uuid::Uuid::new_v4().to_string();
            let value = json!({"id":id,"name":"Brick","p":p,"s":[4.,1.,2.],"q":[0.,0.,0.,1.],"shape":1,"color":"#a3a2a5","surface":"studs","locked":false});
            self.apply(
                Edit {
                    id,
                    before: Value::Null,
                    after: value,
                },
                0,
            );
            return;
        }
        if let Some((index, _)) = hit {
            if let Some(id) = map.parts[index].extra.get("id").and_then(Value::as_str) {
                if let Some(part) = self.document["world"]["parts"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .find(|p| p["id"] == id)
                    .cloned()
                {
                    self.select(part);
                }
            }
        }
    }
    pub fn selected_part(&self, map: &Map) -> Option<usize> {
        let selected = self.selected.as_deref()?;
        map.parts
            .iter()
            .position(|p| p.extra.get("id").and_then(Value::as_str) == Some(selected))
    }
    pub fn draw(&mut self, f: &Frame, dark: bool) -> bool {
        let logical = ui::begin(f);
        let f = &logical;
        self.poll();
        let t = Theme::new(dark);
        ui::theme(dark);
        self.typing = false;
        let w = f.width as f32;
        let h = f.height as f32;
        ui::fill(Rect::new(0., 48., w, 48.), t.panel);
        for (i, label) in ["Walk", "Select", "Brick"].iter().enumerate() {
            let r = Rect::new(12. + i as f32 * 88., 56., 80., 32.);
            if ui::outline(2000 + i as i32, r, label, !self.busy) {
                self.tool = i as u8;
                ui::focus(0);
            }
            if self.tool == i as u8 {
                ui::fill(Rect::new(r.x, r.y + 30., r.w, 2.), t.fg);
            }
        }
        if ui::outline(
            2004,
            Rect::new(290., 56., 80., 32.),
            "Undo",
            !self.busy && !self.undo.is_empty(),
        ) {
            self.apply(self.undo.last().unwrap().reverse(), 1);
        }
        if ui::outline(
            2005,
            Rect::new(380., 56., 80., 32.),
            "Redo",
            !self.busy && !self.redo.is_empty(),
        ) {
            self.apply(self.redo.last().unwrap().clone(), 2);
        }
        if ui::outline(2006, Rect::new(470., 56., 110., 32.), "Terrain", !self.busy) {
            self.terrain_confirm = !self.terrain_confirm;
        }
        let px = w - 266.;
        if f.mx >= px && f.my >= 96. {
            self.property_scroll =
                (self.property_scroll - f.wheel * 38.).clamp(0., (860. - h).max(0.));
        }
        let offset = self.property_scroll;
        ui::fill(Rect::new(px, 96., 266., h - 96.), t.panel);
        ui::fill(Rect::new(px, 96., 1., h - 96.), t.line);
        ui::clip(Rect::new(px, 96., 266., h - 96.));
        ui::label(px + 16., 110. - offset, 23, 234., "Properties", t.fg);
        let locked = self.before["locked"] == true
            || self.before["id"] == "baseplate"
            || self.before["id"] == "spawn";
        if self.selected.is_some() {
            ui::label(
                px + 16.,
                150.,
                18,
                234.,
                self.before["name"].as_str().unwrap_or("Brick"),
                t.muted,
            );
            for (row, label) in ["Position", "Size", "Rotation"].iter().enumerate() {
                let y = 198. + row as f32 * 88. - offset;
                ui::label(px + 16., y, 17, 234., label, t.fg);
                for axis in 0..3 {
                    let index = row * 3 + axis;
                    self.typing |= ui::field(
                        2020 + index as i32,
                        Rect::new(px + 16. + axis as f32 * 80., y + 28., 72., 36.),
                        &mut self.values[index],
                        0,
                        16,
                    );
                }
            }
            if ui::button(
                2030,
                Rect::new(px + 16., 484. - offset, 234., 36.),
                "Apply",
                !self.busy && !locked,
            ) {
                let values: Result<Vec<f32>, _> =
                    self.values.iter().map(|v| v.parse::<f32>()).collect();
                match values {
                    Ok(v) if v.iter().all(|n| n.is_finite()) => {
                        let mut after = self.before.clone();
                        after["p"] = json!([v[0], v[1], v[2]]);
                        after["s"] = json!([v[3], v[4], v[5]]);
                        after["q"] = json!(
                            Quat::from_euler(
                                glam::EulerRot::XYZ,
                                v[6].to_radians(),
                                v[7].to_radians(),
                                v[8].to_radians()
                            )
                            .to_array()
                        );
                        self.apply(
                            Edit {
                                id: self.selected.clone().unwrap(),
                                before: self.before.clone(),
                                after,
                            },
                            0,
                        );
                    }
                    _ => self.error = "Enter a valid number for each axis.".into(),
                }
            }
            if ui::outline(
                2031,
                Rect::new(px + 16., 536. - offset, 234., 34.),
                "Delete Brick",
                !self.busy && !locked,
            ) {
                self.apply(
                    Edit {
                        id: self.selected.clone().unwrap(),
                        before: self.before.clone(),
                        after: Value::Null,
                    },
                    0,
                );
            }
            if locked {
                ui::label(
                    px + 16.,
                    584. - offset,
                    17,
                    234.,
                    "This part is locked.",
                    t.muted,
                );
            }
        } else {
            ui::label(
                px + 16.,
                154. - offset,
                19,
                234.,
                "Choose Select, then click a brick to move, scale or rotate it.",
                t.muted,
            );
        }
        let bottom = 620. - offset;
        self.typing |= ui::field(
            2040,
            Rect::new(px + 16., bottom, 234., 36.),
            &mut self.name,
            0,
            60,
        );
        if ui::button(
            2041,
            Rect::new(px + 16., bottom + 50., 234., 38.),
            if self.publish_confirm {
                "Confirm Publish"
            } else {
                "Publish"
            },
            !self.busy && self.document["canPublish"] == true,
        ) {
            if self.publish_confirm {
                self.publish();
            } else {
                self.publish_confirm = true;
            }
        }
        self.typing |= ui::field(
            2042,
            Rect::new(px + 16., bottom + 112., 234., 34.),
            &mut self.invite,
            0,
            20,
        );
        if self.invite.is_empty() {
            ui::label(
                px + 26.,
                bottom + 120.,
                17,
                214.,
                "Editor username",
                t.muted,
            );
        }
        if ui::outline(
            2043,
            Rect::new(px + 16., bottom + 158., 234., 34.),
            "Invite Editor",
            !self.busy && !self.invite.is_empty() && self.document["canPublish"] == true,
        ) {
            self.send(
                "/api/build/invite".into(),
                json!({"gameId":self.id(),"username":self.invite}),
                Operation::Invite,
            );
        }
        ui::unclip();
        if self.terrain_confirm {
            ui::panel(Rect::new(18., 112., 430., 170.), t);
            ui::label(34., 126., 23, 398., "Generate 3000 × 3000 Terrain?", t.fg);
            ui::label(
                34.,
                164.,
                18,
                398.,
                "Existing bricks stay in your game.",
                t.muted,
            );
            if ui::button(
                2050,
                Rect::new(34., 214., 180., 38.),
                "Generate",
                !self.busy,
            ) {
                let before = self.document["world"]["terrain"].clone();
                let seed = (uuid::Uuid::new_v4().as_u128() & 0xffffffff) as u32;
                self.apply(
                    Edit {
                        id: "$terrain".into(),
                        before,
                        after: json!({"version":2,"size":3000,"cell":4,"seed":seed}),
                    },
                    0,
                );
                self.terrain_confirm = false;
            }
            if ui::outline(2051, Rect::new(230., 214., 180., 38.), "Cancel", true) {
                self.terrain_confirm = false;
            }
        }
        ui::fill(Rect::new(0., h - 36., px, 36.), t.panel);
        ui::label(
            14.,
            h - 27.,
            17,
            px - 28.,
            if !self.error.is_empty() {
                &self.error
            } else if self.busy {
                "Saving…"
            } else {
                &self.status
            },
            if self.error.is_empty() {
                t.muted
            } else {
                0xc4281cff
            },
        );
        ui::end();
        self.tool != 0 || self.typing
    }
    fn publish(&mut self) {
        unsafe extern "C" {
            fn ep_thumbnail(bytes: *mut u8, capacity: i32) -> i32;
        }
        let mut bytes = vec![0u8; 295000];
        let count = unsafe { ep_thumbnail(bytes.as_mut_ptr(), bytes.len() as i32) };
        if count <= 0 {
            self.error = "Could not capture the map thumbnail.".into();
            return;
        }
        bytes.truncate(count as usize);
        let image = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        );
        self.send(format!("/api/build/games/{}/publish",self.id()),json!({"name":self.name,"world":self.document["world"],"revision":self.document["revision"],"thumbnail":image}),Operation::Publish);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn editor_picks_rotated_bricks_and_reverses_edits() {
        let map=Map::read(br##"{"parts":[{"id":"one","p":[0,2,0],"s":[4,4,2],"q":[0,0.70710678,0,0.70710678]}],"spawns":[[0,0,0]]}"##).unwrap();
        let (index, p) = pick(&map, Vec3::new(0., 2., 10.), -Vec3::Z).unwrap();
        assert_eq!(index, 0);
        assert!((p.z - 2.).abs() < 0.001);
        let edit = Edit {
            id: "one".into(),
            before: json!({"p":[0,2,0]}),
            after: json!({"p":[3,2,0]}),
        };
        assert_eq!(edit.reverse().reverse().after, edit.after);
    }
}
