use super::{Edit, Editor, JOIN_BEACON, Operation, StudioAction};
use crate::ui::{self, Frame, Rect, Theme};
use glam::{Quat, Vec3};
use serde_json::{Value, json};
use std::path::Path;

pub(super) const RIBBON_HEIGHT: f32 = 110.;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Tab {
    Home,
    Model,
    Test,
    View,
}
#[derive(Clone, Copy, PartialEq)]
enum Command {
    Save,
    Move,
    Rotate,
    Scale,
    Grid,
    Select,
    Part,
    Undo,
    Redo,
    Preview,
    Publish,
    Sample,
    Focus,
    Duplicate,
    Delete,
    Terrain,
    ServerScript,
    ClientScript,
    Explorer,
    Properties,
    Close,
    Toolbox,
    Output,
    SwitchDock,
}
impl Command {
    fn label(self) -> &'static str {
        use Command::*;
        match self {
            Move => "Move",
            Rotate => "Rotate",
            Scale => "Scale",
            Grid => "Snap",
            Save => "Save",
            Select => "Select",
            Part => "Part",
            Undo => "Undo",
            Redo => "Redo",
            Preview => "Play",
            Publish => "Publish",
            Sample => "Join Beacon",
            Focus => "Focus",
            Duplicate => "Duplicate",
            Delete => "Delete",
            Terrain => "Terrain",
            ServerScript => "Script",
            ClientScript => "LocalScript",
            Explorer => "Explorer",
            Properties => "Properties",
            Close => "Close",
            Toolbox => "Toolbox",
            Output => "Output",
            SwitchDock => "Dock side",
        }
    }
    fn icon(self) -> i32 {
        use Command::*;
        match self {
            Move => 16,
            Rotate => 17,
            Scale => 18,
            Grid => 19,
            Save => 15,
            Select => 0,
            Part => 1,
            Undo => 2,
            Redo => 3,
            Preview => 4,
            Publish => 5,
            Sample => 6,
            Focus => 7,
            Duplicate => 8,
            Delete => 9,
            Terrain => 10,
            ServerScript | ClientScript => 11,
            Explorer => 12,
            Properties => 13,
            Close => 14,
            Toolbox => 6,
            Output => 11,
            SwitchDock => 12,
        }
    }
}
unsafe extern "C" {
    fn ep_studio_glyph(kind: i32, x: f32, y: f32, size: f32, color: u32);
}
fn glyph(kind: i32, x: f32, y: f32, size: f32, color: u32) {
    unsafe { ep_studio_glyph(kind, x, y, size, color) }
}
fn panel_title(r: Rect, title: &str, t: Theme) {
    ui::fill(r, t.hover);
    ui::fill(Rect::new(r.x, r.y + r.h - 1., r.w, 1.), t.line);
    ui::label(r.x + 8., r.y + 4., 16, r.w - 16., title, t.fg);
}
fn label(r: Rect, text: &str, t: Theme) {
    ui::label(r.x, r.y, 16, r.w, text, t.fg);
}
fn image(assets: &Path, kind: &str, x: f32, y: f32, size: f32) {
    ui::image(
        &assets.join("studio").join(format!("{kind}.png")),
        Rect::new(x, y, size, size),
        0xffffffff,
        false,
    );
}

impl Editor {
    pub fn draw(
        &mut self,
        frame: &Frame,
        dark: bool,
        assets: &Path,
        joining: bool,
    ) -> Option<StudioAction> {
        self.poll();
        if !self.typing && !self.busy && !joining {
            for (key, tool) in [
                1,
                super::gizmo::MOVE,
                super::gizmo::SCALE,
                super::gizmo::ROTATE,
            ]
            .iter()
            .enumerate()
            {
                if frame.pressed & (1 << (24 + key)) != 0 {
                    self.tool = *tool;
                    ui::focus(0);
                }
            }
        }
        let f = ui::begin(frame);
        ui::theme(dark);
        self.typing = false;
        let t = Theme::new(dark);
        let w = f.width as f32;
        let h = f.height as f32;
        let pending = self.busy || joining || self.preview_id.is_some();
        if !pending && !self.typing && f.pressed & (1 << 22) != 0 {
            self.begin_preview();
        }
        self.checkpoint(false);
        let recovery = self.recovery_pending();
        if !recovery {
            self.resize_docks(&f);
        }
        ui::input(!recovery);
        let dock = self.workspace.dock.right_width(w);
        let px = self.workspace.dock.side_x(w);
        ui::fill(
            Rect::new(0., 0., w, 30.),
            if dark { 0x25272bff } else { 0xe8ecf1ff },
        );
        let tabs = [
            (Tab::Home, "Home"),
            (Tab::Model, "Model"),
            (Tab::Test, "Test"),
            (Tab::View, "View"),
        ];
        for (i, (tab, title)) in tabs.iter().enumerate() {
            let r = Rect::new(i as f32 * 66., 0., 66., 30.);
            if ui::hit(r) && f.left != 0 {
                self.tab = *tab;
                ui::focus(0);
            }
            if self.tab == *tab {
                ui::fill(r, t.panel);
                ui::fill(Rect::new(r.x, r.y, 66., 3.), 0x2981c4ff);
            }
            ui::label(r.x + 12., 7., 16, 54., title, t.fg);
        }
        let title = format!(
            "{}{}  –  EpikBlox Studio",
            self.name,
            if self.dirty() { " *" } else { "" }
        );
        if w > 520. {
            ui::label(278., 7., 16, w - 288., &title, t.muted);
        }
        ui::fill(Rect::new(0., 30., w, RIBBON_HEIGHT - 30.), t.panel);
        ui::fill(Rect::new(0., RIBBON_HEIGHT - 1., w, 1.), t.line);
        use Command::*;
        let groups: &[(&str, &[Command])] = match self.tab {
            Tab::Home => &[
                ("Tools", &[Select, Part]),
                ("History", &[Undo, Redo]),
                ("Game", &[Preview, Save, Publish]),
                ("Place", &[Sample, Close]),
            ],
            Tab::Model => &[
                ("Objects", &[Part, Duplicate, Delete]),
                ("Transform", &[Move, Rotate, Scale, Grid]),
                ("World", &[Terrain]),
                ("Scripting", &[ServerScript, ClientScript]),
            ],
            Tab::Test => &[("Simulation", &[Preview]), ("Place", &[Sample])],
            Tab::View => &[
                (
                    "Windows",
                    &[Explorer, Properties, Toolbox, Output, SwitchDock],
                ),
                ("Camera", &[Focus]),
            ],
        };
        let count = groups.iter().map(|g| g.1.len()).sum::<usize>() as f32;
        let bw = ((w - 8. - groups.len() as f32 * 6.) / count).clamp(41., 78.);
        let mut x = 4.;
        for (group, buttons) in groups {
            let start = x;
            for &cmd in *buttons {
                let enabled = match cmd {
                    Explorer | Properties | Toolbox | Output | SwitchDock | Focus | Close => true,
                    Undo => !pending && !self.undo.is_empty(),
                    Redo => !pending && !self.redo.is_empty(),
                    Save => !pending && self.dirty(),
                    Publish => !pending && self.document["canPublish"] == true,
                    Delete | Duplicate => !pending && self.editable_part(),
                    _ => !pending,
                };
                let r = Rect::new(x, 32., bw, 56.);
                let chosen = match cmd {
                    Move => self.tool == super::gizmo::MOVE,
                    Rotate => self.tool == super::gizmo::ROTATE,
                    Scale => self.tool == super::gizmo::SCALE,
                    Grid => self.grid > 0.,
                    Select => self.tool == 1,
                    Part => self.tool == 2,
                    Explorer => self.workspace.dock.explorer,
                    Properties => self.workspace.dock.properties,
                    Toolbox => self.workspace.dock.toolbox,
                    Output => self.workspace.dock.output,
                    _ => false,
                };
                if chosen || (enabled && ui::hit(r)) {
                    ui::fill(r, t.hover);
                }
                let fg = if enabled { t.fg } else { t.muted };
                let icon_color = if !enabled {
                    t.muted
                } else {
                    match cmd {
                        Preview => 0x42a356ff,
                        Delete | Close => 0xc65047ff,
                        Undo | Redo | Focus => 0x3b85bdff,
                        _ => 0x5083adff,
                    }
                };
                if matches!(cmd, ServerScript | ClientScript) {
                    image(
                        assets,
                        if cmd == ServerScript {
                            "Script"
                        } else {
                            "LocalScript"
                        },
                        x + (bw - 24.) / 2.,
                        36.,
                        24.,
                    );
                } else {
                    glyph(cmd.icon(), x + (bw - 25.) / 2., 36., 25., icon_color);
                }
                let title = cmd.label();
                let size = if ui::measure(15, title) > bw - 2. {
                    12
                } else {
                    15
                };
                let dx = ((bw - ui::measure(size, title)) / 2.).max(0.);
                ui::label(x + dx, 67., size, bw, title, fg);
                if enabled && ui::hit(r) && f.left != 0 {
                    self.command(cmd);
                    ui::focus(0);
                }
                x += bw;
            }
            ui::label(
                start + ((x - start - ui::measure(13, *group)) / 2.).max(0.),
                92.,
                13,
                x - start,
                group,
                t.muted,
            );
            ui::fill(Rect::new(x + 2., 37., 1., 64.), t.line);
            x += 6.;
        }
        let bottom = self.workspace.dock.bottom(h);
        let dock_h = (h - RIBBON_HEIGHT - 26. - bottom).max(0.);
        let toolbox_h = if self.workspace.dock.toolbox {
            dock_h.min(105.)
        } else {
            0.
        };
        let available = (dock_h - toolbox_h).max(0.);
        let tree_h = self.workspace.dock.tree_height(available);
        if self.workspace.dock.explorer {
            self.tree(&f, Rect::new(px, RIBBON_HEIGHT, dock, tree_h), t, assets);
        }
        if self.workspace.dock.properties {
            self.properties(
                &f,
                Rect::new(px, RIBBON_HEIGHT + tree_h, dock, available - tree_h),
                t,
                pending,
            );
        }
        if toolbox_h > 0. {
            let y = RIBBON_HEIGHT + available;
            ui::fill(Rect::new(px, y, dock, toolbox_h), t.panel);
            panel_title(Rect::new(px, y, dock, 24.), "Toolbox", t);
            for (i, cmd) in [Part, ServerScript, ClientScript, Sample]
                .into_iter()
                .enumerate()
            {
                let col = (i % 2) as f32;
                let row = (i / 2) as f32;
                let width = (dock - 12.) / 2.;
                if ui::outline(
                    2520 + i as i32,
                    Rect::new(
                        px + 4. + col * (width + 4.),
                        y + 30. + row * 34.,
                        width,
                        29.,
                    ),
                    cmd.label(),
                    !pending,
                ) {
                    self.command(cmd);
                }
            }
        }
        if self.workspace.dock.explorer
            || self.workspace.dock.properties
            || self.workspace.dock.toolbox
        {
            ui::fill(Rect::new(px, RIBBON_HEIGHT, 1., dock_h), t.line);
        }
        self.log_output();
        if bottom > 0. {
            self.output_panel(Rect::new(0., h - 26. - bottom, w, bottom), t);
        }
        if self.terrain_confirm || self.publish_confirm || self.close_confirm {
            self.confirmation(&f, t);
        }
        let msg = if !self.error.is_empty() {
            self.error.as_str()
        } else if joining {
            "Opening play test…"
        } else if self.busy {
            "Contacting the server…"
        } else if !self.status.is_empty() {
            self.status.as_str()
        } else {
            "Ready"
        };
        ui::fill(Rect::new(0., h - 26., w, 26.), t.panel);
        ui::fill(Rect::new(0., h - 26., w, 1.), t.line);
        ui::label(
            8.,
            h - 21.,
            15,
            w - 16.,
            msg,
            if self.error.is_empty() {
                t.fg
            } else {
                0xbf473cff
            },
        );
        ui::input(true);
        self.recovery_panel(w, h, t);
        ui::end();
        self.action.take()
    }
    fn editable_part(&self) -> bool {
        self.before["s"].is_array()
            && self.before["locked"] != true
            && !matches!(self.selected.as_deref(), Some("baseplate" | "spawn"))
    }
    fn command(&mut self, c: Command) {
        use Command::*;
        match c {
            Move => self.tool = super::gizmo::MOVE,
            Rotate => self.tool = super::gizmo::ROTATE,
            Scale => self.tool = super::gizmo::SCALE,
            Grid => {
                self.grid = if self.grid == 1. {
                    4.
                } else if self.grid == 4. {
                    0.
                } else if self.grid == 0. {
                    0.25
                } else {
                    1.
                };
                self.status = format!(
                    "Grid snap: {} studs. Rotation snap: {}°.",
                    self.grid,
                    if self.grid > 0. { 15 } else { 0 }
                );
            }
            Save => self.save(),
            Select => self.tool = 1,
            Part => self.tool = 2,
            Undo => {
                if let Some(edits) = self.undo.last() {
                    self.apply_batch(edits.iter().map(Edit::reverse).collect(), 1)
                }
            }
            Redo => {
                if let Some(edits) = self.redo.last() {
                    self.apply_batch(edits.clone(), 2)
                }
            }
            Preview => self.begin_preview(),
            Publish => self.publish_confirm = true,
            Terrain => self.terrain_confirm = true,
            Sample => self.sample(),
            Toolbox => self.workspace.dock.toolbox = !self.workspace.dock.toolbox,
            Output => self.workspace.dock.output = !self.workspace.dock.output,
            SwitchDock => self.dock_left_right(),
            Explorer => self.workspace.dock.explorer = !self.workspace.dock.explorer,
            Properties => self.workspace.dock.properties = !self.workspace.dock.properties,
            Focus => {
                let focus: Vec3 = serde_json::from_value(self.before["p"].clone())
                    .or_else(|_| serde_json::from_value(self.document["world"]["spawn"].clone()))
                    .unwrap_or(Vec3::ZERO);
                let size: Vec3 =
                    serde_json::from_value(self.before["s"].clone()).unwrap_or(Vec3::splat(5.));
                self.camera.position =
                    focus - self.camera.forward() * size.length().clamp(12., 120.);
            }
            Duplicate => {
                let mut part = self.before.clone();
                let id = uuid::Uuid::new_v4().to_string();
                part["id"] = json!(&id);
                part["p"][0] = json!(part["p"][0].as_f64().unwrap_or(0.) + 4.);
                self.selected = Some(id.clone());
                self.apply(
                    Edit {
                        id,
                        before: Value::Null,
                        after: part,
                    },
                    0,
                );
            }
            Delete => {
                if let Some(id) = self.selected.clone() {
                    self.apply(
                        Edit {
                            id,
                            before: self.before.clone(),
                            after: Value::Null,
                        },
                        0,
                    )
                }
            }
            ServerScript | ClientScript => {
                let context = if c == ServerScript {
                    "server"
                } else {
                    "client"
                };
                let id = uuid::Uuid::new_v4().to_string();
                let target = self
                    .selected
                    .as_deref()
                    .filter(|id| {
                        self.document["world"]["parts"]
                            .as_array()
                            .is_some_and(|p| p.iter().any(|v| v["id"] == *id))
                    })
                    .unwrap_or("baseplate");
                let source = if c == ServerScript {
                    format!(r##"on PlayerAdded set {target}.Color = "#45b86c""##)
                } else {
                    "on LocalPlayerAdded show \"Welcome, {player}!\"".into()
                };
                self.selected = Some(id.clone());
                self.script_edit(
                    &id,
                    Some(json!({"id":id,"context":context,"name":c.label(),"source":source})),
                );
                self.workspace.dock.properties = true;
            }
            Close => {
                if self.dirty() {
                    self.close_confirm = true;
                } else {
                    self.action = Some(StudioAction::Close)
                }
            }
        }
    }
    pub(super) fn script_edit(&mut self, id: &str, value: Option<Value>) {
        let before = self.document["world"]["scripts"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let mut after = before.clone();
        match (after.iter().position(|s| s["id"] == id), value) {
            (Some(i), Some(s)) => after[i] = s,
            (None, Some(s)) => after.push(s),
            (Some(i), None) => {
                after.remove(i);
            }
            _ => return,
        };
        self.apply(
            Edit {
                id: "$scripts".into(),
                before: json!(before),
                after: json!(after),
            },
            0,
        );
    }
    pub(super) fn sample(&mut self) {
        let sample: Value = serde_json::from_str(JOIN_BEACON).expect("checked Studio template");
        let before = self.document["world"]["scripts"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let extras = sample["scripts"].as_array().expect("template scripts");
        if self.object("beacon").is_some()
            || extras
                .iter()
                .any(|s| self.object(s["id"].as_str().unwrap()).is_some())
        {
            self.error = "This place already uses a Join Beacon object ID.".into();
            return;
        }
        let mut scripts = before.clone();
        scripts.extend(extras.iter().cloned());
        self.selected = Some("beacon".into());
        self.apply_batch(
            vec![
                Edit {
                    id: "beacon".into(),
                    before: Value::Null,
                    after: sample["parts"][2].clone(),
                },
                Edit {
                    id: "$scripts".into(),
                    before: json!(before),
                    after: json!(scripts),
                },
            ],
            0,
        );
    }
    fn tree(&mut self, f: &Frame, r: Rect, t: Theme, assets: &Path) {
        ui::fill(r, t.panel);
        panel_title(Rect::new(r.x, r.y, r.w, 26.), "Explorer", t);
        let inner = Rect::new(r.x, r.y + 26., r.w, (r.h - 26.).max(0.));
        let mut rows = Vec::new();
        for (group, name, icon) in [
            (0, "Workspace", "Workspace"),
            (1, "ServerScriptService", "ServerScriptService"),
            (2, "Client scripts", "LocalScript"),
        ] {
            rows.push((Some(group), String::new(), name.to_owned(), icon, 0u32));
            if !self.expanded[group] {
                continue;
            }
            if group == 0 {
                for part in self.document["world"]["parts"]
                    .as_array()
                    .into_iter()
                    .flatten()
                {
                    rows.push((
                        None,
                        part["id"].as_str().unwrap_or("").to_owned(),
                        part["name"].as_str().unwrap_or("Part").to_owned(),
                        "Part",
                        crate::map::parse_color(part["color"].as_str().unwrap_or("#777777"), 1.),
                    ));
                }
                if self.document["world"]["terrain"].is_object() {
                    rows.push((
                        None,
                        "$terrain".into(),
                        "Terrain".into(),
                        "Terrain",
                        0x68a668ff,
                    ));
                }
            } else {
                let context = if group == 1 { "server" } else { "client" };
                for script in self.document["world"]["scripts"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|s| s["context"] == context)
                {
                    rows.push((
                        None,
                        script["id"].as_str().unwrap_or("").to_owned(),
                        script["name"].as_str().unwrap_or("Script").to_owned(),
                        if group == 1 { "Script" } else { "LocalScript" },
                        0,
                    ));
                }
            }
        }
        let row_h = 23.;
        if inner.contains(f.mx, f.my) {
            self.tree_scroll -= f.wheel * row_h * 2.;
        }
        self.tree_scroll = self
            .tree_scroll
            .clamp(0., (rows.len() as f32 * row_h - inner.h).max(0.));
        ui::clip(inner);
        for (i, (group, id, name, icon, color)) in rows.into_iter().enumerate() {
            let y = inner.y + i as f32 * row_h - self.tree_scroll;
            if y + row_h <= inner.y || y >= inner.y + inner.h {
                continue;
            }
            let row = Rect::new(inner.x + 1., y, inner.w - 1., row_h);
            if group.is_none() && self.selected.as_ref() == Some(&id) {
                ui::fill(
                    row,
                    if t.bg == 0x15171bff {
                        0x314e69ff
                    } else {
                        0xd4e8f7ff
                    },
                );
            }
            let x = inner.x + if group.is_some() { 23. } else { 42. };
            if let Some(g) = group {
                ui::label(
                    inner.x + 7.,
                    y + 2.,
                    16,
                    16.,
                    if self.expanded[g] { "-" } else { "+" },
                    t.muted,
                );
            }
            match icon {
                "Part" => glyph(1, x, y + 3., 16., color),
                "Terrain" => glyph(10, x, y + 3., 16., color),
                _ => image(assets, icon, x, y + 2., 18.),
            }
            ui::label(
                x + 23.,
                y + 3.,
                16,
                inner.w - (x - inner.x) - 25.,
                &name,
                t.fg,
            );
            if inner.contains(f.mx, f.my) && ui::hit(row) && f.left != 0 {
                ui::focus(0);
                if let Some(g) = group {
                    self.expanded[g] = !self.expanded[g];
                } else if id == "$terrain" {
                    let spec = self.document["world"]["terrain"].clone();
                    self.commit_script_buffer();
                    self.select(json!({"id":id,"name":"Terrain","spec":spec}));
                } else if let Some(obj) = self.object(&id).cloned() {
                    self.commit_script_buffer();
                    self.select(obj);
                }
            }
        }
        ui::unclip();
    }
    fn properties(&mut self, f: &Frame, r: Rect, t: Theme, pending: bool) {
        ui::fill(r, t.panel);
        panel_title(Rect::new(r.x, r.y, r.w, 26.), "Properties", t);
        let inside = Rect::new(r.x + 1., r.y + 26., r.w - 1., (r.h - 26.).max(0.));
        if inside.h <= 1. {
            return;
        }
        let script = self.before["source"].is_string();
        let selected = self.selected.is_some();
        let terrain = self.selected.as_deref() == Some("$terrain");
        let height = if script {
            374.
        } else if terrain {
            190.
        } else if selected {
            385.
        } else {
            190.
        };
        let source_rect = Rect::new(
            r.x + 9.,
            inside.y + 121. - self.property_scroll,
            r.w - 18.,
            155.,
        );
        if inside.contains(f.mx, f.my) && !(script && source_rect.contains(f.mx, f.my)) {
            self.property_scroll -= f.wheel * 34.;
        }
        self.property_scroll = self.property_scroll.clamp(0., (height - inside.h).max(0.));
        ui::clip(inside);
        let x = r.x + 9.;
        let y = inside.y + 7. - self.property_scroll;
        let w = r.w - 18.;
        let field_row = |id, dy, title: &str, value: &mut String, limit| {
            label(Rect::new(x, y + dy + 4., 66., 24.), title, t);
            ui::field(
                id,
                Rect::new(x + 70., y + dy, w - 70., 27.),
                value,
                0,
                limit,
            )
        };
        if terrain {
            for (i, k) in ["size", "cell", "seed"].iter().enumerate() {
                label(
                    Rect::new(x, y + 27. * i as f32, w, 24.),
                    &format!("{k}    {}", self.before["spec"][*k]),
                    t,
                );
            }
            if ui::outline(
                2050,
                Rect::new(x, y + 92., w, 30.),
                "Regenerate terrain",
                !pending,
            ) {
                self.terrain_confirm = true;
            }
        } else if selected {
            let id = self.selected.clone().unwrap();
            ui::label(x, y, 14, w, &id, t.muted);
            self.typing |= field_row(2060, 25., "Name", &mut self.object_name, 60);
            if script {
                label(
                    Rect::new(x, y + 62., w, 25.),
                    &format!(
                        "Runs on the {}",
                        self.before["context"].as_str().unwrap_or("server")
                    ),
                    t,
                );
                label(Rect::new(x, y + 91., w, 20.), "Source", t);
                self.typing |= ui::field(
                    2061,
                    Rect::new(x, y + 114., w, 155.),
                    &mut self.source,
                    6,
                    4096,
                );
                if ui::button(
                    2062,
                    Rect::new(x, y + 279., w, 32.),
                    "Apply Script",
                    !pending,
                ) {
                    let mut s = self.before.clone();
                    s["source"] = json!(self.source);
                    s["name"] = json!(self.object_name);
                    self.script_edit(&id, Some(s));
                }
                if ui::outline(
                    2063,
                    Rect::new(x, y + 320., w, 30.),
                    "Delete Script",
                    !pending,
                ) {
                    self.script_edit(&id, None);
                }
            } else {
                self.typing |= field_row(2064, 61., "Color", &mut self.color, 7);
                for (row, title) in ["Position", "Size", "Rotation °"].iter().enumerate() {
                    let top = y + 101. + row as f32 * 63.;
                    label(Rect::new(x, top, w, 20.), title, t);
                    for axis in 0..3 {
                        let at = row * 3 + axis;
                        let bw = (w - 8.) / 3.;
                        self.typing |= ui::field(
                            2020 + at as i32,
                            Rect::new(x + axis as f32 * (bw + 4.), top + 22., bw, 27.),
                            &mut self.values[at],
                            0,
                            20,
                        );
                    }
                }
                let is_spawn = id == "spawn";
                let editable = self.editable_part();
                if ui::button(
                    2030,
                    Rect::new(x, y + 294., w, 32.),
                    if is_spawn { "Move Spawn" } else { "Apply Part" },
                    !pending && (is_spawn || editable),
                ) {
                    let values = self
                        .values
                        .iter()
                        .map(|v| v.parse::<f32>())
                        .collect::<Result<Vec<_>, _>>();
                    if let Ok(v) = values
                        && v.iter().all(|n| n.is_finite())
                    {
                        if is_spawn {
                            self.apply(
                                Edit {
                                    id: "$spawn".into(),
                                    before: self.document["world"]["spawn"].clone(),
                                    after: json!([
                                        v[0],
                                        v[1] + self.before["s"][1].as_f64().unwrap_or(0.5) as f32
                                            / 2.
                                            + 0.05,
                                        v[2]
                                    ]),
                                },
                                0,
                            );
                        } else {
                            let mut after = self.before.clone();
                            after["p"] = json!(&v[..3]);
                            after["s"] = json!(&v[3..6]);
                            after["name"] = json!(self.object_name);
                            after["color"] = json!(self.color);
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
                                    id,
                                    before: self.before.clone(),
                                    after,
                                },
                                0,
                            );
                        }
                    } else {
                        self.error = "Enter a finite number on each axis.".into();
                    }
                }
            }
        } else {
            self.typing |= field_row(2040, 0., "Place", &mut self.name, 60);
            ui::label(
                x,
                y + 48.,
                16,
                w,
                "Select an object to edit its properties.",
                t.muted,
            );
            self.typing |= field_row(2042, 99., "Editor", &mut self.invite, 20);
            if ui::outline(
                2043,
                Rect::new(x, y + 137., w, 29.),
                "Invite editor",
                !pending && self.document["canPublish"] == true && !self.invite.is_empty(),
            ) {
                self.send(
                    "/api/build/invite".into(),
                    json!({"gameId":self.id(),"username":self.invite}),
                    Operation::Invite,
                );
            }
        }
        ui::unclip();
    }
    fn confirmation(&mut self, f: &Frame, t: Theme) {
        let w = 310.;
        let x = ((f.width as f32 - w) / 2.).max(0.);
        let y = RIBBON_HEIGHT + 14.;
        ui::panel(Rect::new(x, y, w, 124.), t);
        label(
            Rect::new(x + 12., y + 13., w - 24., 32.),
            if self.close_confirm {
                "Discard unsaved changes and close?"
            } else if self.terrain_confirm {
                "Generate 3000 × 3000 terrain?"
            } else {
                "Publish this version?"
            },
            t,
        );
        if ui::button(
            2051,
            Rect::new(x + 12., y + 61., 138., 34.),
            if self.close_confirm {
                "Discard"
            } else if self.terrain_confirm {
                "Generate"
            } else {
                "Publish"
            },
            !self.busy,
        ) {
            if self.close_confirm {
                self.discard_checkpoint();
                self.action = Some(StudioAction::Close);
                self.close_confirm = false;
            } else if self.terrain_confirm {
                let before = self.document["world"]["terrain"].clone();
                self.apply(Edit{id:"$terrain".into(),before,after:json!({"version":2,"size":3000,"cell":4,"seed":uuid::Uuid::new_v4().as_u128() as u32})},0);
                self.terrain_confirm = false;
            } else {
                self.thumbnail_requested = true;
                self.publish_confirm = false;
            }
        }
        if ui::outline(
            2052,
            Rect::new(x + 158., y + 61., 138., 34.),
            "Cancel",
            true,
        ) {
            self.terrain_confirm = false;
            self.publish_confirm = false;
            self.close_confirm = false;
        }
    }
}
