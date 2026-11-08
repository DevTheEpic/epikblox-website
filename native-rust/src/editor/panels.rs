use super::{Edit, Editor, JOIN_BEACON, Operation, StudioAction};
use crate::ui::{self, Frame, Rect, Theme};
use glam::Vec3;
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
pub(super) enum Command {
    Copy,
    Cut,
    Paste,
    Group,
    Ungroup,
    Model,
    Folder,
    Tools,
    Parent,
    Rename,
    InsertPart,
    Lighting,
    Sound,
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
    PreviewTwo,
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
    Graphics,
}
impl Command {
    pub(super) fn label(self) -> &'static str {
        use Command::*;
        match self {
            Copy => "Copy",
            Cut => "Cut",
            Paste => "Paste",
            Group => "Group",
            Ungroup => "Ungroup",
            Model => "Model",
            Folder => "Folder",
            Tools => "Tools",
            Parent => "Set parent",
            Rename => "Rename",
            InsertPart => "Insert part",
            Lighting => "Lighting",
            Sound => "Sound",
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
            PreviewTwo => "2 Players",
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
            Graphics => crate::display::lighting::quality_name(),
        }
    }
    fn icon(self) -> i32 {
        use Command::*;
        match self {
            Copy | Cut | Duplicate => 8,
            Paste => 5,
            Group | Model | Folder | Tools => 6,
            Ungroup => 1,
            Parent => 12,
            Rename => 13,
            InsertPart => 1,
            Lighting => 10,
            Sound => 13,
            Move => 16,
            Rotate => 17,
            Scale => 18,
            Grid => 19,
            Save => 15,
            Select => 0,
            Part => 1,
            Undo => 2,
            Redo => 3,
            Preview | PreviewTwo => 4,
            Publish => 5,
            Sample => 6,
            Focus => 7,

            Delete => 9,
            Terrain => 10,
            ServerScript | ClientScript => 11,
            Explorer => 12,
            Properties => 13,
            Close => 14,
            Toolbox | Graphics => 6,
            Output => 11,
            SwitchDock => 12,
        }
    }
}
unsafe extern "C" {
    fn ep_studio_glyph(kind: i32, x: f32, y: f32, size: f32, color: u32);
}
pub(super) fn glyph(kind: i32, x: f32, y: f32, size: f32, color: u32) {
    unsafe { ep_studio_glyph(kind, x, y, size, color) }
}
pub(super) fn panel_title(r: Rect, title: &str, t: Theme) {
    ui::fill(r, t.hover);
    ui::fill(Rect::new(r.x, r.y + r.h - 1., r.w, 1.), t.line);
    ui::label(r.x + 8., r.y + 4., 16, r.w - 16., title, t.fg);
}
fn label(r: Rect, text: &str, t: Theme) {
    ui::label(r.x, r.y, 16, r.w, text, t.fg);
}
pub(super) fn image(assets: &Path, kind: &str, x: f32, y: f32, size: f32) {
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
        let confirmation = self.confirmation_open();
        let recovery = self.recovery_pending();
        let background_active = !confirmation && !recovery && self.explorer.menu.is_none();
        self.shortcuts(
            frame,
            self.typing,
            joining || self.busy || self.preview_id.is_some(),
        );
        if background_active && !self.typing && !self.busy && !joining {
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
        let full = ui::begin(frame);
        // Input belongs to the overlay for this whole frame, including a frame
        // in which it closes. Keep drawing the editor beneath it.
        let f = if background_active {
            full
        } else {
            Frame {
                dt: full.dt,
                width: full.width,
                height: full.height,
                mx: -1.,
                my: -1.,
                ..Default::default()
            }
        };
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
        if background_active {
            self.resize_docks(&f);
        }
        ui::input(background_active);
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
                ("Objects", &[Part, Folder, Tools, Duplicate, Delete]),
                ("Transform", &[Move, Rotate, Scale, Grid]),
                ("World", &[Terrain, Lighting, Sound]),
                ("Scripting", &[ServerScript, ClientScript]),
            ],
            Tab::Test if self.local_multiplayer => &[
                ("Local simulation", &[Preview, PreviewTwo]),
                ("Place", &[Sample]),
            ],
            Tab::Test => &[
                ("Simulation", &[Preview]),
                ("Local host required", &[PreviewTwo]),
                ("Place", &[Sample]),
            ],
            Tab::View => &[
                (
                    "Windows",
                    &[Explorer, Properties, Toolbox, Output, SwitchDock, Graphics],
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
                let enabled = self.action_enabled(cmd, pending);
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
                        Preview | PreviewTwo => 0x42a356ff,
                        Delete | Close => 0xc65047ff,
                        Undo | Redo | Focus => 0x3b85bdff,
                        _ => 0x5083adff,
                    }
                };
                if matches!(cmd, ServerScript | ClientScript | Sound | Lighting) {
                    image(
                        assets,
                        match cmd {
                            ServerScript => "Script",
                            Lighting => "Lighting",
                            Sound => "Sound",
                            _ => "LocalScript",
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
        if self.confirmation_open() && !recovery {
            // The click that opened a confirmation cannot also confirm it.
            ui::input(confirmation);
            self.confirmation(&full, t);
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
        if !recovery && !confirmation && !self.confirmation_open() {
            self.draw_context(&full, t, pending);
        }
        self.recovery_panel(w, h, t);
        ui::end();
        self.action.take()
    }
    pub(super) fn editable_part(&self) -> bool {
        self.before["s"].is_array()
            && (self.before["locked"] != true || self.selected.as_deref() == Some("baseplate"))
            && self.selected.as_deref() != Some("spawn")
    }
    pub(super) fn action_enabled(&self, c: Command, pending: bool) -> bool {
        use Command::*;
        match c {
            Explorer | Properties | Toolbox | Output | SwitchDock | Focus | Close => true,
            PreviewTwo => !pending && self.local_multiplayer,
            Undo => !pending && !self.undo.is_empty(),
            Redo => !pending && !self.redo.is_empty(),
            Save => !pending && self.dirty(),
            Publish => !pending && self.document["canPublish"] == true,
            Copy | Cut | Delete | Duplicate | Parent | Group => !pending && self.editable_objects(),
            Ungroup => {
                !pending
                    && self.secondary.is_empty()
                    && self.selected.as_ref().is_some_and(|s| self.is_model(s))
            }
            Rename => !pending && (self.editable_objects() || self.before["source"].is_string()),
            _ => !pending,
        }
    }
    pub(super) fn command(&mut self, c: Command) {
        use Command::*;
        if matches!(
            c,
            Copy | Cut
                | Paste
                | Duplicate
                | Group
                | Ungroup
                | Delete
                | Model
                | Folder
                | InsertPart
                | Sound
                | Lighting
                | Parent
        ) {
            self.commit_script_buffer();
            if !self.commit_form() {
                return;
            }
        }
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
            PreviewTwo => self.begin_local_multiplayer(),
            Publish => self.publish_confirm = true,
            Terrain => self.terrain_confirm = true,
            Sample => self.sample(),
            Graphics => crate::display::lighting::cycle_quality(),
            Tools => {self.workspace.dock.explorer=true;self.explorer.tools_open=!self.explorer.tools_open;self.explorer.collapsed.remove("$toolLibrary");},
            Toolbox => self.workspace.dock.toolbox = !self.workspace.dock.toolbox,
            Output => self.workspace.dock.output = !self.workspace.dock.output,
            SwitchDock => self.dock_left_right(),
            Explorer => self.workspace.dock.explorer = !self.workspace.dock.explorer,
            Properties => self.workspace.dock.properties = !self.workspace.dock.properties,
            Focus => {
                if let Some((focus, extent)) = self.selection_pivot() {
                    self.camera.position =
                        focus - self.camera.forward() * (extent * 1.6).clamp(7., 900.);
                }
            }
            Copy | Cut | Paste | Group | Ungroup | Model | Folder | Duplicate | Delete => {
                let result = match c {
                    Copy => self.copy_objects(false),
                    Cut => self
                        .copy_objects(false)
                        .and_then(|_| self.delete_selection()),
                    Duplicate => self.copy_objects(true),
                    Paste => self.paste_objects(),
                    Group => self.create_model(true),
                    Model => self.create_model(false),
                    Folder => self.create_container(false,true),
                    Ungroup => self.ungroup(),
                    _ => self.delete_selection(),
                };
                if let Err(error) = result {
                    self.error = error.to_string();
                }
            }
            Parent => {
                self.explorer.choosing_parent = true;
                self.status = "Select the new parent in Explorer. Esc cancels.".into();
            }
            Rename => {
                self.property_scroll = 0.;
                self.workspace.dock.properties = true;
                ui::focus(2060);
            }
            InsertPart => {
                let parent = self.active_parent();
                let p = self.camera.position + self.camera.forward() * 12.;
                let at = p.round().clamp(-Vec3::splat(2048.), Vec3::splat(2048.));
                let key = uuid::Uuid::new_v4().to_string();
                let mut obj = json!({"id":key,"name":"Part","p":at,"s":[4.,1.,2.],"q":[0,0,0,1],"color":"#a3a2a5","surface":"studs","shape":1,"locked":false});
                if !parent.is_empty() {
                    obj["parent"] = json!(parent);
                }
                self.selected = Some(key.clone());
                self.apply(
                    Edit {
                        id: key,
                        before: Value::Null,
                        after: obj,
                    },
                    0,
                );
            }
            Lighting => self.select_lighting(),
            Sound => self.insert_sound(),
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
    pub(super) fn starter_tools(&self)->Vec<u32>{
        self.document["world"]["starterTools"].as_array().map(|a|a.iter().filter_map(|v|v.as_u64().map(|n|n as u32)).collect()).unwrap_or_else(||vec![1,2,3,4])
    }
    fn properties(&mut self, f: &Frame, r: Rect, t: Theme, pending: bool) {
        if self.environment_properties(f, r, t, pending) {
            return;
        }
        ui::fill(r, t.panel);
        panel_title(Rect::new(r.x, r.y, r.w, 26.), "Properties", t);
        let inside = Rect::new(r.x + 1., r.y + 26., r.w - 1., (r.h - 26.).max(0.));
        if inside.h <= 1. {
            return;
        }
        if let Some(slot)=self.before["toolSlot"].as_u64().map(|v|v as u32){
            let mut starter=self.starter_tools();
            let included=starter.contains(&slot);
            ui::label(inside.x+9.,inside.y+6.,16,inside.w-18.,crate::display::tool_name(slot),t.fg);
            if ui::outline(2567,Rect::new(inside.x+8.,inside.y+32.,(inside.w-16.).min(225.),28.),
                if included{"Remove from StarterPack"}else{"Add to StarterPack"},!pending){
                let before=self.document["world"]["starterTools"].clone();
                if included{starter.retain(|v|*v!=slot);}else{starter.push(slot);}
                self.apply(super::Edit{id:"$starterTools".into(),before,after:serde_json::json!(starter)},0);
                self.select(serde_json::Value::Null);
            }
            return;
        }
        let script = self.before["source"].is_string();
        let selected = self.selected.is_some();
        let terrain = self.selected.as_deref() == Some("$terrain");
        let model = self.selected.as_ref().is_some_and(|s| self.is_model(s));
        let height = if model {
            155.
        } else if script {
            374.
        } else if terrain {
            190.
        } else if selected {
            if self.before["light"].is_object(){944.}else{764.}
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
            if model {
                if ui::button(2070, Rect::new(x, y + 64., w, 30.), "Apply name", !pending)
                    || (!pending && self.typing && ui::key_pressed(257))
                {
                    self.commit_form();
                    ui::focus(0);
                }
                if ui::outline(
                    2071,
                    Rect::new(x, y + 102., w, 30.),
                    "Set parent…",
                    !pending,
                ) {
                    self.command(Command::Parent);
                }
            } else if script {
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
                ) || (!pending && self.typing && ui::key_pressed(257))
                {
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
                            self.commit_form();
                        }
                    } else {
                        self.error = "Enter a finite number on each axis.".into();
                    }
                }
                if editable {
                    label(Rect::new(x, y + 339., 110., 24.), "Transparency", t);
                    self.typing |= ui::field(
                        2072,
                        Rect::new(x + 114., y + 335., (w - 114.).max(16.), 27.),
                        &mut self.transparency,
                        0,
                        8,
                    );
                    let mut after = self.before.clone();
                    for (i, (field, title)) in [("anchored", "Anchored"), ("solid", "Collision")]
                        .iter()
                        .enumerate()
                    {
                        let on = self.before[*field].as_bool().unwrap_or(true);
                        if ui::outline(
                            2073 + i as i32,
                            Rect::new(x + i as f32 * (w + 4.) / 2., y + 373., (w - 4.) / 2., 28.),
                            &format!("{title} {}", if on { "on" } else { "off" }),
                            !pending,
                        ) {
                            after[*field] = json!(!on);
                        }
                    }
                    let surface = after["surface"].as_str().unwrap_or("studs");
                    if ui::outline(
                        2075,
                        Rect::new(x, y + 408., w, 28.),
                        &format!("Surface  {surface}"),
                        !pending,
                    ) {
                        after["surface"] = json!(if surface == "studs" {
                            "smooth"
                        } else {
                            "studs"
                        });
                    }
                    let shape_name = match self.before["shape"].as_u64() {
                        Some(0) => "Ball",
                        Some(3) => "Cylinder",
                        _ => "Block",
                    };
                    if ui::outline(
                        2077,
                        Rect::new(x, y + 478., w, 28.),
                        &format!("Shape  {shape_name}"),
                        !pending,
                    ) {
                        after["shape"] = json!(match self.before["shape"].as_u64() {
                            Some(1) => 0,
                            Some(0) => 3,
                            _ => 1,
                        });
                    }
                    let allowed=!pending && self.document["maxStudioFormat"].as_u64().unwrap_or(0)>=4;
                    let button=|id,dy,text:&str|ui::outline(id,Rect::new(x,y+dy,w,26.),text,allowed);
                    use super::lighting::Field::*;
                    let mut field_submit=false;
                    let mut draw_value=|field,dy|{
                        let (active,submit)=self.lighting_fields.row(field,Rect::new(x,y+dy,w,26.),t,allowed);
                        self.typing|=active;field_submit|=submit;
                    };
                    draw_value(Roughness,519.);
                    draw_value(Metalness,549.);
                    let cast=after["castShadow"].as_bool().unwrap_or(true);
                    if button(2822,579.,if cast{"Cast shadow   On"}else{"Cast shadow   Off"}){after["castShadow"]=json!(!cast);}
                    let kind=after["light"]["kind"].as_str().unwrap_or("Off");
                    if button(2823,609.,&format!("Light   {kind}")){
                        let next=match kind {"Off"=>"Point","Point"=>"Spot","Spot"=>"Surface",_=>"Off"};
                        if next=="Off" {after.as_object_mut().unwrap().remove("light");}
                        else if after["light"].is_object(){after["light"]["kind"]=json!(next);}
                        else {after["light"]=json!({"kind":next,"color":"#ffffff","face":"Front","range":32,"brightness":5,"angle":70,"shadows":true});}
                    }
                    if after["light"].is_object(){
                        let l=&mut after["light"];let mut row=639.;
                        draw_value(Range,row);row+=30.;
                        draw_value(Brightness,row);row+=30.;
                        if l["kind"]=="Spot" {draw_value(Angle,row);row+=30.;}
                        draw_value(Color,row);row+=30.;
                        if l["kind"]!="Point"{
                            const FACES:[&str;6]=["Front","Back","Left","Right","Top","Bottom"];
                            let v=l["face"].as_str().unwrap_or("Front");
                            if button(2828,row,&format!("Emission face   {v}")){
                                let next=(FACES.iter().position(|s|*s==v).unwrap_or(0)+1)%FACES.len();
                                l["face"]=json!(FACES[next]);
                            }
                            row+=30.;
                        }
                        let enabled=l["shadows"].as_bool().unwrap_or(true);
                        if button(2829,row,if enabled{"Light shadows   On"}else{"Light shadows   Off"}){l["shadows"]=json!(!enabled);}
                    }
                    if field_submit && after==self.before {
                        self.commit_form();
                    } else if after != self.before {
                        match self.part_form() {
                            Ok(mut edited) => {
                                for key in ["surface","anchored","solid","shape","light","castShadow","roughness","metalness"] {
                                    if self.before[key] != after[key] {
                                        if key=="light" && after[key].is_object() && self.before[key].is_object(){
                                            for (field,value) in after[key].as_object().unwrap(){
                                                if self.before[key].get(field)!=Some(value){edited[key][field]=value.clone();}
                                            }
                                        }else if let Some(value)=after.get(key){edited[key]=value.clone();}else{edited.as_object_mut().unwrap().remove(key);}
                                    }
                                }
                                self.apply(
                                    Edit {
                                        id: id.clone(),
                                        before: self.before.clone(),
                                        after: edited,
                                    },
                                    0,
                                );
                            }
                            Err(e) => self.error = e.to_string(),
                        }
                    }
                    if ui::outline(
                        2076,
                        Rect::new(x, y + 444., w, 28.),
                        "Set parent…",
                        !pending,
                    ) {
                        self.command(Command::Parent);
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
