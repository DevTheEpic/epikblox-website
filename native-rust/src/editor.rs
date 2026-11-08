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
mod classic;
mod period;
mod file_dialog;
mod environment;
mod lighting;
mod explorer;
mod gizmo;
mod hierarchy;
mod panels;
mod workspace;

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
    local_multiplayer: bool,
    api: Api,
    pub document: Value,
    saved_world: Value,
    pub redraw: bool,
    close_confirm: bool,
    pub selected: Option<String>,
    secondary: std::collections::BTreeSet<String>,
    explorer: explorer::Explorer,
    environment: environment::EnvironmentFields,
    lighting_fields: lighting::LightingFields,
    transparency: String,
    before: Value,
    tool: u8,
    grid: f32,
    drag: Option<gizmo::Drag>,
    direct_drag: Option<gizmo::DirectDrag>,
    values: [String; 9],
    original_values: [String; 9],
    inspector_preview: Option<Value>,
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
    open_menu: Option<usize>,
    open_submenu: Option<usize>,
    period_panel: Option<period::Action>,
    brush_color: String,
    command_line: String,
    workspace: workspace::Workspace,
    source: String,
    object_name: String,
    color: String,
    pub camera: Camera,

    pub preview_id: Option<String>,
    action: Option<StudioAction>,
    pub rotating: bool,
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
            local_multiplayer: crate::site::local_origin(&api.origin())
                && document["localTestPlayers"] == 2,
            api: session,
            saved_world: document["world"].clone(),
            redraw: false,
            close_confirm: false,
            document,
            selected: None,
            secondary: Default::default(),
            explorer: Default::default(),
            environment: Default::default(),
            lighting_fields: Default::default(),
            transparency: String::new(),
            before: Value::Null,
            tool: 1,
            grid: 1.,
            drag: None,
            direct_drag: None,
            values: Default::default(),
            original_values: Default::default(),
            inspector_preview: None,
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
            open_menu: None,
            open_submenu: None,
            period_panel: None,
            brush_color: "#c4281c".into(),
            command_line: String::new(),
            workspace: Default::default(),
            source: String::new(),
            object_name: String::new(),
            color: String::new(),
            camera,
            preview_id: None,
            action: None,
            rotating: false,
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
    fn apply_batch(&mut self, mut edits: Vec<Edit>, mode: u8) {
        if self.busy {
            return;
        }
        let world = &mut self.document["world"];
        let order = |world: &Value| {
            hierarchy::items(world, "parts")
                .iter()
                .map(|p| hierarchy::id(p).to_owned())
                .collect::<Vec<_>>()
        };
        let original_order = (mode == 0
            && edits
                .iter()
                .any(|e| !e.id.starts_with('$') && (e.before.is_null() || e.after.is_null())))
        .then(|| order(world));
        for edit in &edits {
            match edit.id.as_str() {
                "$order" => {
                    if let Some(ids) = edit.after.as_array() {
                        let positions = ids
                            .iter()
                            .filter_map(Value::as_str)
                            .enumerate()
                            .map(|(i, k)| (k, i))
                            .collect::<std::collections::BTreeMap<_, _>>();
                        world["parts"].as_array_mut().unwrap().sort_by_key(|p| {
                            positions
                                .get(hierarchy::id(p))
                                .copied()
                                .unwrap_or(usize::MAX)
                        });
                    }
                }
                "$scripts" => world["scripts"] = edit.after.clone(),
                "$models" | "$sounds" | "$lighting" | "$starterTools" => {
                    let key = &edit.id[1..];
                    if edit.after.is_null() {
                        world.as_object_mut().unwrap().remove(key);
                    } else {
                        world[key] = edit.after.clone();
                    }
                }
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
        if let Some(original) = original_order {
            edits.push(Edit {
                id: "$order".into(),
                before: json!(original),
                after: json!(order(world)),
            });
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
        while self.undo.len() > 100
            || self.undo.len() > 1 && self.undo.iter().map(Vec::len).sum::<usize>() > 8000
        {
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
        let secondary = std::mem::take(&mut self.secondary);
        self.select(next);
        self.secondary = secondary
            .into_iter()
            .filter(|id| self.selected.as_ref() != Some(id) && self.object(id).is_some())
            .collect();
    }
    fn dirty(&self) -> bool {
        self.form_changed()
            || self.before["source"].is_string()
                && (self.before["source"] != self.source || self.before["name"] != self.object_name)
            || self.saved_world != self.document["world"]
            || self.document["name"].as_str() != Some(&self.name)
    }
    fn place_version(&self) -> u64 {
        if [&self.document["world"],&self.saved_world].iter().any(|w|w.get("starterTools").is_some()
            || hierarchy::items(w,"parts").iter().any(|p|["light","castShadow","roughness","metalness"].iter().any(|k|p.get(k).is_some()))
            || hierarchy::items(w,"models").iter().any(|m|m["kind"]=="Folder")) {return 4;}
        if hierarchy::enhanced(&self.document["world"]) || hierarchy::enhanced(&self.saved_world) {
            3
        } else {
            2
        }
    }
    fn supports_place_writes(&mut self) -> bool {
        let maximum = self.document["maxStudioFormat"]
            .as_u64()
            .or(self.document["studioFormat"].as_u64())
            .unwrap_or(0);
        if maximum >= self.place_version() {
            return true;
        }
        self.error = format!(
            "This backend must support Studio format {} before it can save or test this place.",
            self.place_version()
        );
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
        if !self.commit_form() || !self.supports_place_writes() {
            return;
        }
        if self.document["canPublish"] == true {
            self.request(reqwest::Method::PUT,format!("/api/build/v{}/games/{}",self.place_version(),self.id()),
                         json!({"name":self.name,"world":self.document["world"],"revision":self.document["revision"]}),Operation::Save);
        } else {
            let world = &self.document["world"];
            let mut edits = vec![];
            for (key, prop) in [
                ("$starterTools", "starterTools"),
                ("$scripts", "scripts"),
                ("$models", "models"),
                ("$lighting", "lighting"),
                ("$sounds", "sounds"),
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
                if id == "spawn" {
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
                self.send(format!("/api/build/v{}/games/{}/edits",self.place_version(),self.id()),
                json!({"operationId":uuid::Uuid::new_v4().to_string(),"edits":edits.iter().map(Edit::json).collect::<Vec<_>>()}),Operation::Save);
            }
        }
    }
    pub fn begin_preview(&mut self) {
        self.start_preview(false);
    }
    fn begin_local_multiplayer(&mut self) {
        self.start_preview(true);
    }
    fn start_preview(&mut self, two: bool) {
        if two && !self.local_multiplayer {
            self.error = "Start the local Studio host with --runtime to test two players.".into();
            return;
        }
        if !self.supports_place_writes() {
            return;
        }
        self.commit_script_buffer();
        if !self.commit_form() || !self.supports_place_writes() {
            return;
        }
        let path = if self.place_version() >= 3 {
            format!("/api/build/v{}/games/{}/preview",self.place_version(), self.id())
        } else {
            format!("/api/build/games/{}/preview", self.id())
        };
        let mut body = json!({"name":self.name,"revision":self.document["revision"],"world":self.document["world"]});
        if two {
            body["localPlayers"] = json!(2);
        }
        self.send(path, body, Operation::Preview);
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
    fn confirmation_open(&self) -> bool {
        self.close_confirm || self.publish_confirm || self.terrain_confirm
    }
    pub fn frame(&mut self, f: &Frame) {
        if (self.open_menu.is_some() || self.period_panel.is_some()) || self.confirmation_open() || self.recovery_pending() || self.explorer.menu.is_some() {
            self.rotating = false;
            return;
        }
        let scale = ui::display_scale();
        let viewport = self.workspace.dock.inside_view(f, scale);
        if viewport && (f.left != 0 || f.right != 0) {
            ui::focus(0);
            self.typing = false;
        }
        self.rotating = f.focused != 0 && f.right != 0 && (self.rotating || viewport);
        if self.rotating {
            let orbit = unsafe { raylib_sys::IsKeyDown(342) || raylib_sys::IsKeyDown(346) };
            let pivot = if orbit {
                self.selection_pivot().map(|(p, _)| p)
            } else {
                None
            };
            self.camera.turn(f.dx, f.dy, 1., f.height as f32);
            if let Some(p) = pivot {
                let d = self.camera.position.distance(p).clamp(1., 4096.);
                self.camera.position = p - self.camera.forward() * d;
            }
        }
        if !self.typing && f.focused != 0 && !self.explorer.choosing_parent && self.explorer.menu.is_none() {
            let key = |bit| (f.keys & (1u32 << bit) != 0) as u8 as f32;
            let direction = self.camera.forward() * (key(0u32) - key(1u32))
                + self.camera.right() * (key(3u32) - key(2u32))
                + Vec3::Y * (key(4u32) - key(5u32));
            let speed = if unsafe { raylib_sys::IsKeyDown(340) || raylib_sys::IsKeyDown(344) } {
                96.
            } else {
                32.
            };
            self.camera.position += direction.normalize_or_zero() * speed * f.dt.clamp(0., 0.1)
                + self.camera.forward() * (if viewport { f.wheel * 2. } else { 0. });
        }
        self.camera.target = self.camera.position + self.camera.forward();
    }
    fn select(&mut self, value: Value) {
        if self.selected.as_deref() != value["id"].as_str() {
            self.property_scroll = 0.;
        }
        self.redraw |= self.inspector_preview.take().is_some();
        self.refresh_environment_fields(&value);
        self.lighting_fields.reset(&value);
        self.secondary.clear();
        self.transparency = format!("{:.3}", 1.0 - value["alpha"].as_f64().unwrap_or(1.0));
        self.selected = value["id"].as_str().map(str::to_owned);
        self.object_name = value["name"].as_str().unwrap_or("").to_owned();
        self.color = value["color"].as_str().unwrap_or("").to_owned();
        self.source = value["source"].as_str().unwrap_or("").to_owned();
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
        self.original_values = self.values.clone();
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
        ["parts", "models", "scripts", "sounds"]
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
            || (self.open_menu.is_some() || self.period_panel.is_some())
            || self.explorer.menu.is_some()
            || self.explorer.choosing_parent
            || f.left == 0
            || self.recovery_pending()
            || !self.workspace.dock.inside_view(f, scale)
        {
            return;
        }
        ui::focus(0);
        if !self.commit_form() {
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
            let snap = |v: f32| {
                if self.grid > 0. {
                    (v / self.grid).round() * self.grid
                } else {
                    v
                }
            };
            let p = [snap(p.x), snap(p.y), snap(p.z)];
            let id = uuid::Uuid::new_v4().to_string();
            let mut value = json!({"id":id,"name":"Brick","p":p,"s":[4.,1.,2.],"q":[0.,0.,0.,1.],"shape":1,"color":"#a3a2a5","surface":"studs","locked":false});
            let parent = self.active_parent();
            if !parent.is_empty() {
                value["parent"] = json!(parent);
            }
            self.selected = Some(id.clone());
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
        if hit.is_none() && !explorer::multi_key() {
            self.commit_script_buffer();
            self.select(Value::Null);
        }
        if let Some((index, hit_point)) = hit {
            if let Some(id) = map.parts[index].extra.get("id").and_then(Value::as_str) {
                if let Some(part) = self.document["world"]["parts"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .find(|p| p["id"] == id)
                    .cloned()
                {
                    self.selected_object(part.clone(), explorer::multi_key());
                    if self.tool==1 && !explorer::multi_key() && (part["locked"]!=true || id=="baseplate") {
                        self.direct_drag=Some(gizmo::DirectDrag::new(index,part,hit_point,camera,f));
                    }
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
        if !self.commit_form() || !self.supports_place_writes() {
            return;
        }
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
        self.send(format!("/api/build/v{}/games/{}/publish",self.place_version(),self.id()),json!({"name":self.name,"world":self.document["world"],"revision":self.document["revision"],"thumbnail":image}),Operation::Publish);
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
