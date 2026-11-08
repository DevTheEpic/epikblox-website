use crate::{
    camera::Camera,
    map::Map,
    service::Api,
    ui::{self, Frame},
};
use anyhow::{Result, ensure};
use base64::Engine;
use crossbeam_channel::{Receiver, Sender, unbounded};
use glam::{Quat, Vec3};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
mod gizmo;
mod panels;
mod workspace;
use panels::Tab;

pub enum StudioAction {
    Preview(String),
    Close,
}
const JOIN_BEACON: &str = include_str!("../../studio/templates/join-beacon.json");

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
    Save,
    Preview,
    Stop,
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
    saved_world: Value,
    pub redraw: bool,
    close_confirm: bool,
    pub selected: Option<String>,
    before: Value,
    tool: u8,
    grid: f32,
    drag: Option<gizmo::Drag>,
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
    undo: Vec<Vec<Edit>>,
    redo: Vec<Vec<Edit>>,
    pub thumbnail_requested: bool,
    publish_confirm: bool,
    terrain_confirm: bool,
    pub typing: bool,
    property_scroll: f32,
    tree_scroll: f32,
    tab: Tab,
    workspace: workspace::Workspace,
    source: String,
    object_name: String,
    color: String,
    pub camera: Camera,

    pub preview_id: Option<String>,
    action: Option<StudioAction>,
    pub rotating: bool,
    expanded: [bool; 3],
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
        // A queued Studio write must stay bound to the account that opened this draft.
        let session = Api::at(&api.origin())?;
        if let Some(cookie) = api.cookie() {
            session.browser_cookie(&cookie)?;
        }
        let (tx, rx) = unbounded();
        let name = document["name"].as_str().unwrap_or("My Game").into();
        let feet: [f32; 3] = serde_json::from_value(document["world"]["spawn"].clone())?;
        let mut camera = Camera::default();
        camera.yaw = 0.5;
        camera.pitch = -0.42;
        camera.position = Vec3::from(feet) - camera.forward() * 34.;
        camera.target = camera.position + camera.forward();

        Ok(Self {
            api: session,
            saved_world: document["world"].clone(),
            redraw: false,
            close_confirm: false,
            document,
            selected: None,
            before: Value::Null,
            tool: 1,
            grid: 1.,
            drag: None,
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
            thumbnail_requested: false,
            publish_confirm: false,
            terrain_confirm: false,
            typing: false,
            property_scroll: 0.,
            tree_scroll: 0.,
            tab: Tab::Home,
            workspace: Default::default(),
            source: String::new(),
            object_name: String::new(),
            color: String::new(),
            camera,
            preview_id: None,
            action: None,
            rotating: false,
            expanded: [true; 3],
        })
    }
    pub fn id(&self) -> &str {
        self.document["id"].as_str().unwrap_or("")
    }
    fn send(&mut self, path: String, body: Value, operation: Operation) {
        self.request(reqwest::Method::POST, path, body, operation);
    }
    fn request(
        &mut self,
        method: reqwest::Method,
        path: String,
        body: Value,
        operation: Operation,
    ) {
        if self.busy {
            return;
        }
        self.busy = true;
        self.error.clear();
        let api = self.api.clone();
        let tx = self.tx.clone();
        std::thread::spawn(move || {
            let result = api
                .json(method, &path, Some(&body))
                .map_err(|e| e.to_string());
            if let Err(orphaned) = tx.send(Reply { operation, result }) {
                let reply = orphaned.0;
                if matches!(reply.operation, Operation::Preview) {
                    if let Some(id) = reply
                        .result
                        .ok()
                        .and_then(|v| v["id"].as_str().map(str::to_owned))
                        .filter(|v| crate::protocol::uuid(v))
                    {
                        let _ = api.json(
                            reqwest::Method::POST,
                            &format!("/api/build/previews/{id}/stop"),
                            Some(&json!({})),
                        );
                    }
                }
            }
        });
    }
    pub fn apply(&mut self, edit: Edit, mode: u8) {
        self.apply_batch(vec![edit], mode);
    }
    fn apply_batch(&mut self, edits: Vec<Edit>, mode: u8) {
        if self.busy {
            return;
        }
        let world = &mut self.document["world"];
        for edit in &edits {
            match edit.id.as_str() {
                "$scripts" => world["scripts"] = edit.after.clone(),
                "$terrain" => {
                    if edit.after.is_null() {
                        world.as_object_mut().unwrap().remove("terrain");
                    } else {
                        world["terrain"] = edit.after.clone();
                    }
                }
                "$spawn" => {
                    world["spawn"] = edit.after.clone();
                    if let Some(marker) = world["parts"]
                        .as_array_mut()
                        .and_then(|a| a.iter_mut().find(|p| p["id"] == "spawn"))
                    {
                        marker["p"] = json!([
                            edit.after[0],
                            edit.after[1].as_f64().unwrap_or(0.)
                                - marker["s"][1].as_f64().unwrap_or(0.5) / 2.
                                - 0.05,
                            edit.after[2]
                        ]);
                    }
                }
                id => {
                    let parts = world["parts"].as_array_mut().unwrap();
                    if let Some(i) = parts.iter().position(|p| p["id"] == id) {
                        if edit.after.is_null() {
                            parts.remove(i);
                        } else {
                            parts[i] = edit.after.clone();
                        }
                    } else if !edit.after.is_null() {
                        parts.push(edit.after.clone());
                    }
                }
            }
        }
        if mode == 0 {
            self.undo.push(edits.clone());
            self.redo.clear();
        } else if mode == 1 {
            self.undo.pop();
            self.redo.push(edits.iter().map(Edit::reverse).collect());
        } else {
            self.redo.pop();
            self.undo.push(edits.clone());
        }
        if self.undo.len() > 100 {
            self.undo.remove(0);
        }
        self.redraw |= edits.iter().any(|edit| edit.id != "$scripts");
        self.status = "Draft changed.".into();
        self.error.clear();
        let next = self
            .selected
            .as_deref()
            .and_then(|id| self.object(id))
            .cloned()
            .or_else(|| {
                edits
                    .iter()
                    .find(|e| !e.id.starts_with('$') && !e.after.is_null())
                    .map(|e| e.after.clone())
            })
            .unwrap_or(Value::Null);
        self.select(next);
    }
    fn dirty(&self) -> bool {
        self.before["source"].is_string()
            && (self.before["source"] != self.source || self.before["name"] != self.object_name)
            || self.saved_world != self.document["world"]
            || self.document["name"].as_str() != Some(&self.name)
    }
    fn supports_place_writes(&mut self) -> bool {
        if self.document["studioFormat"].as_u64() == Some(2) {
            return true;
        }
        self.error = "Update the game backend before saving this Studio format.".into();
        false
    }
    fn commit_script_buffer(&mut self) {
        if self.before["source"].is_string()
            && (self.before["source"] != self.source || self.before["name"] != self.object_name)
        {
            let id = self.before["id"].as_str().unwrap_or("").to_owned();
            let mut script = self.before.clone();
            script["source"] = json!(self.source);
            script["name"] = json!(self.object_name);
            self.script_edit(&id, Some(script));
        }
    }
    fn save(&mut self) {
        if !self.supports_place_writes() {
            return;
        }
        self.commit_script_buffer();
        if self.document["canPublish"] == true {
            self.request(reqwest::Method::PUT,format!("/api/build/v2/games/{}",self.id()),
                         json!({"name":self.name,"world":self.document["world"],"revision":self.document["revision"]}),Operation::Save);
        } else {
            let world = &self.document["world"];
            let mut edits = vec![];
            for (key, prop) in [
                ("$scripts", "scripts"),
                ("$terrain", "terrain"),
                ("$spawn", "spawn"),
            ] {
                if self.saved_world[prop] != world[prop] {
                    edits.push(Edit {
                        id: key.into(),
                        before: self.saved_world[prop].clone(),
                        after: world[prop].clone(),
                    });
                }
            }
            let parts = |doc: &Value| {
                doc["parts"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|p| (p["id"].as_str().unwrap_or("").to_owned(), p.clone()))
                    .collect::<std::collections::BTreeMap<_, _>>()
            };
            let old = parts(&self.saved_world);
            let new = parts(world);
            let mut ids = old.keys().chain(new.keys()).collect::<Vec<_>>();
            ids.sort_unstable();
            ids.dedup();
            for id in ids {
                if matches!(id.as_str(), "spawn" | "baseplate") {
                    continue;
                }
                if old.get(id) != new.get(id) {
                    edits.push(Edit {
                        id: id.clone(),
                        before: old.get(id).cloned().unwrap_or_default(),
                        after: new.get(id).cloned().unwrap_or_default(),
                    });
                }
            }
            if !edits.is_empty() {
                self.send(format!("/api/build/v2/games/{}/edits",self.id()),
                json!({"operationId":uuid::Uuid::new_v4().to_string(),"edits":edits.iter().map(Edit::json).collect::<Vec<_>>()}),Operation::Save);
            }
        }
    }
    pub fn begin_preview(&mut self) {
        if !self.supports_place_writes() {
            return;
        }
        self.commit_script_buffer();
        self.send(format!("/api/build/games/{}/preview", self.id()),
                  json!({"name":self.name,"revision":self.document["revision"],"world":self.document["world"]}), Operation::Preview);
    }
    pub fn stop_preview(&mut self) {
        if let Some(id) = self.preview_id.take() {
            self.send(
                format!("/api/build/previews/{id}/stop"),
                json!({}),
                Operation::Stop,
            );
        }
    }
    pub fn report(&mut self, message: String) {
        self.error = message;
    }
    pub fn frame(&mut self, f: &Frame) {
        let scale = ui::display_scale();
        let viewport = self.workspace.dock.inside_view(f, scale) && !self.recovery_pending();
        if viewport && (f.left != 0 || f.right != 0) {
            ui::focus(0);
            self.typing = false;
        }
        self.rotating = f.focused != 0 && f.right != 0 && (self.rotating || viewport);
        if self.rotating {
            self.camera.turn(f.dx, f.dy, 1., f.height as f32);
        }
        if !self.typing && f.focused != 0 && (viewport || self.rotating) {
            let key = |bit| (f.keys & (1u32 << bit) != 0) as u8 as f32;
            let direction = self.camera.forward() * (key(0u32) - key(1u32))
                + self.camera.right() * (key(3u32) - key(2u32))
                + Vec3::Y * (key(4u32) - key(5u32));
            self.camera.position += direction.normalize_or_zero() * 32. * f.dt.clamp(0., 0.1)
                + self.camera.forward() * f.wheel * 2.;
        }
        self.camera.target = self.camera.position + self.camera.forward();
    }
    fn select(&mut self, value: Value) {
        self.selected = value["id"].as_str().map(str::to_owned);
        self.object_name = value["name"].as_str().unwrap_or("").to_owned();
        self.color = value["color"].as_str().unwrap_or("").to_owned();
        self.source = value["source"].as_str().unwrap_or("").to_owned();
        self.property_scroll = 0.;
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
                        if !self.busy
                            && !self.dirty()
                            && value["changed"] != false
                            && value["world"].is_object()
                            && value["revision"].as_u64().unwrap_or(0)
                                >= self.document["revision"].as_u64().unwrap_or(0)
                        {
                            self.name = value["name"].as_str().unwrap_or("My Game").into();
                            self.saved_world = value["world"].clone();
                            self.document = value;
                            self.redraw = true;
                            self.undo.clear();
                            self.redo.clear();
                            if let Some(obj) = self
                                .selected
                                .as_deref()
                                .and_then(|id| self.object(id))
                                .cloned()
                            {
                                self.select(obj);
                            } else {
                                self.select(Value::Null);
                            }
                        }
                    }
                    Operation::Save => {
                        if value["world"].is_object() {
                            self.document = value;
                            self.name = self.document["name"].as_str().unwrap_or("My Game").into();
                            self.redraw = true;
                        } else {
                            self.document["name"] = json!(self.name);
                            self.document["revision"] = value["revision"].clone();
                        }
                        self.saved_world = self.document["world"].clone();
                        self.status = "Draft saved.".into();
                    }
                    Operation::Preview => {
                        if let Some(id) =
                            value["id"].as_str().filter(|id| crate::protocol::uuid(id))
                        {
                            self.preview_id = Some(id.to_owned());
                            self.action = Some(StudioAction::Preview(format!("preview:{id}")));
                        } else {
                            self.error = "The play-test server returned an invalid ID.".into();
                        }
                    }
                    Operation::Stop => self.status = "Play test stopped.".into(),
                    Operation::Publish => {
                        self.saved_world = self.document["world"].clone();
                        self.document["name"] = json!(self.name);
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
        if !self.busy
            && !self.polling
            && !self.dirty()
            && self.preview_id.is_none()
            && self.poll_at.elapsed() > Duration::from_secs(3)
        {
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
    fn object(&self, id: &str) -> Option<&Value> {
        ["parts", "scripts"]
            .iter()
            .flat_map(|key| {
                self.document["world"][*key]
                    .as_array()
                    .into_iter()
                    .flatten()
            })
            .find(|p| p["id"] == id)
    }
    pub fn world_click(&mut self, f: &Frame, camera: &Camera, map: &Map) {
        let scale = ui::display_scale();
        if self.busy
            || self.preview_id.is_some()
            || self.close_confirm
            || self.publish_confirm
            || self.terrain_confirm
            || self.typing
            || f.left == 0
            || self.recovery_pending()
            || !self.workspace.dock.inside_view(f, scale)
        {
            return;
        }
        ui::focus(0);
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
                    self.commit_script_buffer();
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
    pub fn publish(&mut self) {
        if !self.supports_place_writes() {
            return;
        }
        self.commit_script_buffer();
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
        self.send(format!("/api/build/v2/games/{}/publish",self.id()),json!({"name":self.name,"world":self.document["world"],"revision":self.document["revision"],"thumbnail":image}),Operation::Publish);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn authoring_keeps_undo_source_and_draft_separate_from_runtime() {
        let template: Value = serde_json::from_str(JOIN_BEACON).unwrap();
        let mut initial = template.clone();
        initial["scripts"] = json!([]);
        initial["parts"].as_array_mut().unwrap().pop();
        let api = Api::at("http://127.0.0.1:1").unwrap();
        let mut studio=Editor::new(api,json!({"id":uuid::Uuid::new_v4().to_string(),"name":"Example","world":initial,"revision":3,"studioFormat":2})).unwrap();
        studio.sample();
        assert!(studio.dirty());
        assert!(!studio.busy);
        assert_eq!(studio.document["world"], template);
        assert_eq!(studio.saved_world, initial);
        let mut test_scene = crate::service::map_from_build(&studio.document["world"]).unwrap();
        test_scene.parts[2].color = "#0088ff".into();
        assert_eq!(studio.object("beacon").unwrap()["color"], "#a34c43");
        studio.apply_batch(
            studio
                .undo
                .last()
                .unwrap()
                .iter()
                .map(Edit::reverse)
                .collect(),
            1,
        );
        assert_eq!(studio.document["world"], initial);
        studio.apply_batch(studio.redo.last().unwrap().clone(), 2);
        let script = studio.object("welcome-ui").unwrap().clone();
        studio.select(script);
        studio.source = "on LocalPlayerAdded show \"Hello, {player}!\"".into();
        studio.commit_script_buffer();
        assert_eq!(
            studio.document["world"]["scripts"][1]["source"],
            "on LocalPlayerAdded show \"Hello, {player}!\""
        );
        assert_eq!(studio.saved_world, initial);
        studio.document["studioFormat"] = Value::Null;
        studio.save();
        assert!(!studio.busy);
        assert!(studio.error.contains("backend"));
    }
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
