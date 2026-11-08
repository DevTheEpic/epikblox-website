use super::{
    Editor,
    hierarchy::{SceneIndex, id, items, parent},
    panels::{Command, glyph, image, panel_title},
};
use crate::{
    map::parse_color,
    ui::{self, Frame, Rect, Theme},
};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

#[derive(Default)]
pub(super) struct Explorer {
    search: String,
    pub(super) tools_open: bool,
    pub(super) collapsed: BTreeSet<String>,
    pub menu: Option<(f32, f32)>,
    pub choosing_parent: bool,
}
pub(super) fn multi_key() -> bool {
    ui::mouse_mods(0) & ui::MOD_CONTROL != 0
}
pub(super) struct Row {
    key: String,
    name: String,
    icon: &'static str,
    depth: usize,
    branch: bool,
    color: u32,
}
const WORKSPACE: &str = "$workspace";
impl Editor {
    pub(super) fn shortcuts(&mut self, frame: &Frame, typing: bool, busy: bool) {
        if frame.focused == 0
            || typing
            || busy
            || self.close_confirm
            || self.terrain_confirm
            || self.publish_confirm
            || self.recovery_pending()
        {
            return;
        }
        if ui::key_pressed(256) {
            self.explorer.menu = None;
            self.explorer.choosing_parent = false;
        }
        if self.explorer.menu.is_some() || self.explorer.choosing_parent {
            return;
        }
        let ctrl = |code| ui::key_pressed(code) && ui::key_mods(code) & ui::MOD_CONTROL != 0;
        let plain = |code| ui::key_pressed(code) && ui::key_mods(code) & ui::MOD_CONTROL == 0;
        let command = if ctrl(65) {
            Some(Command::Classic(super::period::Action::All))
        } else if ctrl(82) {
            Some(Command::Classic(super::period::Action::Turn))
        } else if ctrl(70) {
            Some(Command::Classic(super::period::Action::Find))
        } else if ctrl(85) {
            Some(Command::Ungroup)
        } else if plain(290) {
            Some(Command::Classic(super::period::Action::Help))
        } else if ctrl(67) {
            Some(Command::Copy)
        } else if ctrl(88) {
            Some(Command::Cut)
        } else if ctrl(86) {
            Some(Command::Paste)
        } else if ctrl(68) {
            Some(Command::Duplicate)
        } else if ctrl(71) {
            Some(if ui::key_mods(71) & ui::MOD_SHIFT != 0 {
                Command::Ungroup
            } else {
                Command::Group
            })
        } else if ctrl(90) {
            Some(if ui::key_mods(90) & ui::MOD_SHIFT != 0 {
                Command::Redo
            } else {
                Command::Undo
            })
        } else if ctrl(89) {
            Some(Command::Redo)
        } else if ctrl(83) {
            Some(Command::Save)
        } else if plain(261) {
            Some(Command::Delete)
        } else if plain(291) {
            Some(Command::Rename)
        } else if plain(70) {
            Some(Command::Focus)
        } else {
            None
        };
        if let Some(command) = command {
            if self.action_enabled(command, false) {
                self.command(command);
            }
        }
    }
    fn rows(&self) -> Vec<Row> {
        let world = &self.document["world"];
        let scene = SceneIndex::new(world);
        let query = self.explorer.search.trim().to_lowercase();
        let mut visible = BTreeSet::new();
        if !query.is_empty() {
            for object in scene.by_id.values().filter(|v| {
                v["name"]
                    .as_str()
                    .unwrap_or("")
                    .to_lowercase()
                    .contains(&query)
            }) {
                let mut at = id(object);
                while !at.is_empty() && visible.insert(at) {
                    let Some(obj) = scene.by_id.get(at) else {
                        break;
                    };
                    at = parent(obj);
                }
            }
        }
        let env = self.environment_rows();
        let env_icons: BTreeMap<_, _> = env
            .iter()
            .map(|(key, _, icon)| (key.as_str(), *icon))
            .collect();
        let row = |key: &str, name: &str, icon, depth, branch, color| Row {
            key: key.into(),
            name: name.into(),
            icon,
            depth,
            branch,
            color,
        };
        let mut rows = vec![row(WORKSPACE, "Workspace", "Workspace", 0, true, 0)];
        if !self.explorer.collapsed.contains(WORKSPACE) || !query.is_empty() {
            let mut stack: Vec<(&Value, usize)> = scene
                .children
                .get("")
                .into_iter()
                .flatten()
                .rev()
                .map(|o| (*o, 1))
                .collect();
            let mut visited = BTreeSet::new();
            while let Some((obj, level)) = stack.pop() {
                let key = id(obj);
                if !visited.insert(key) || (!query.is_empty() && !visible.contains(key)) {
                    continue;
                }
                let model = scene.models.contains(key);
                let icon = if model {
                    "Folder"
                } else {
                    env_icons.get(key).copied().unwrap_or("Part")
                };
                rows.push(row(
                    key,
                    obj["name"].as_str().unwrap_or("Object"),
                    icon,
                    level,
                    model,
                    parse_color(obj["color"].as_str().unwrap_or("#929aa1"), 1.),
                ));
                if model && (!self.explorer.collapsed.contains(key) || !query.is_empty()) {
                    stack.extend(
                        scene
                            .children
                            .get(key)
                            .into_iter()
                            .flatten()
                            .rev()
                            .map(|o| (*o, level + 1)),
                    );
                }
            }
            if world["terrain"].is_object() && ("terrain".contains(&query)) {
                rows.push(row("$terrain", "Terrain", "Terrain", 1, false, 0x68a668ff));
            }
        }
        for (key, name, icon) in env.iter().filter(|(_, _, icon)| *icon == "Lighting") {
            if query.is_empty() || name.to_lowercase().contains(&query) {
                rows.push(row(key, name, icon, 0, false, 0));
            }
        }
        for (key, name, icon, context, child_icon) in [
            (
                "$server",
                "ServerScriptService",
                "ServerScriptService",
                "server",
                "Script",
            ),
            (
                "$client",
                "Client scripts",
                "LocalScript",
                "client",
                "LocalScript",
            ),
        ] {
            let scripts: Vec<_> = items(world, "scripts")
                .iter()
                .filter(|s| {
                    s["context"] == context
                        && s["name"]
                            .as_str()
                            .unwrap_or("")
                            .to_lowercase()
                            .contains(&query)
                })
                .collect();
            if !query.is_empty() && scripts.is_empty() {
                continue;
            }
            rows.push(row(key, name, icon, 0, true, 0));
            if !self.explorer.collapsed.contains(key) || !query.is_empty() {
                for s in scripts {
                    rows.push(row(
                        id(s),
                        s["name"].as_str().unwrap_or("Script"),
                        child_icon,
                        1,
                        false,
                        0,
                    ));
                }
            }
        }
        let starter=self.starter_tools();
        let show=|name:&str| query.is_empty()||name.to_lowercase().contains(&query);
        rows.push(row("$starterPack","StarterPack","Folder",0,true,0));
        if !self.explorer.collapsed.contains("$starterPack") || !query.is_empty() {
            for slot in &starter {
                let name=crate::display::tool_name(*slot);
                if show(name) {rows.push(row(&format!("$gear-{slot}"),name,"Tool",1,false,0));}
            }
        }
        if self.explorer.tools_open {
            rows.push(row("$toolLibrary","Tool Library","Folder",0,true,0));
            if !self.explorer.collapsed.contains("$toolLibrary") || !query.is_empty() {
                for slot in 1..=10 {
                    let name=crate::display::tool_name(slot);
                    if show(name){rows.push(row(&format!("$library-{slot}"),name,"Tool",1,false,0));}
                }
            }
        }
        rows
    }
    pub(super) fn tree(&mut self, f: &Frame, r: Rect, t: Theme, assets: &Path) {
        ui::fill(r, t.panel);
        panel_title(Rect::new(r.x, r.y, r.w, 20.), "Explorer", t);
        if r.h < 54. {
            return;
        }
        let search = Rect::new(r.x + 4., r.y + 22., r.w - 8., 20.);
        self.typing |= ui::field(2528, search, &mut self.explorer.search, 0, 80);
        if self.explorer.search.is_empty() {
            ui::label(
                search.x + 8.,
                search.y + 3.,
                14,
                search.w - 16.,
                "Search objects",
                t.muted,
            );
        }
        let inner = Rect::new(r.x + 1., r.y + 44., r.w - 1., (r.h - 44.).max(0.));
        let rows = self.rows();
        let row_h = 19.;
        if inner.contains(f.mx, f.my) {
            self.tree_scroll -= f.wheel * row_h * 2.;
        }
        self.tree_scroll = self
            .tree_scroll
            .clamp(0., (rows.len() as f32 * row_h - inner.h).max(0.));
        let mut event = None;
        ui::clip(inner);
        for (i, row) in rows.iter().enumerate() {
            let y = inner.y + i as f32 * row_h - self.tree_scroll;
            if y >= inner.y + inner.h {
                break;
            }
            if y + row_h <= inner.y {
                continue;
            }
            let rect = Rect::new(inner.x, y, inner.w, row_h);
            let selected =
                self.selected.as_ref() == Some(&row.key) || self.secondary.contains(&row.key);
            if selected {
                ui::fill(
                    rect,
                    if t.bg == 0x15171bff {
                        0x314e69ff
                    } else {
                        0xd4e8f7ff
                    },
                );
            }
            let x = inner.x + 4. + (row.depth.min(8) as f32) * 14.;
            let model = self.is_model(&row.key);
            if row.branch {
                ui::label(
                    x,
                    y + 3.,
                    14,
                    14.,
                    if self.explorer.collapsed.contains(&row.key) {
                        "+"
                    } else {
                        "-"
                    },
                    t.muted,
                );
            }
            match row.icon {
                "Part" => glyph(1, x + 13., y + 2., 14., row.color),
                "Terrain" => glyph(10, x + 13., y + 2., 14., row.color),
                other => image(assets, other, x + 12., y + 1., 16.),
            }
            ui::label(
                x + 31.,
                y + 1.,
                14,
                (inner.x + inner.w - x - 42.).max(1.),
                &row.name,
                t.fg,
            );
            if inner.contains(f.mx, f.my)
                && rect.contains(f.mx, f.my)
                && self.explorer.menu.is_none()
                && !self.recovery_pending()
            {
                let right = ui::mouse_pressed(1);
                if right || ui::hit(rect) {
                    event = Some((row.key.clone(), row.branch, model, f.mx < x + 16., right));
                }
            }
        }
        ui::unclip();
        if let Some((key, branch, model, arrow, right)) = event {
            ui::focus(0);
            if self.explorer.choosing_parent {
                if model || key == WORKSPACE {
                    let target = if key == WORKSPACE { "" } else { &key };
                    match self.reparent_selection(target) {
                        Ok(()) => {
                            self.explorer.choosing_parent = false;
                        }
                        Err(e) => self.error = e.to_string(),
                    }
                } else {
                    self.error = "Choose Workspace or a model as the parent.".into();
                }
                return;
            }
            if branch && !right && (!model || arrow) {
                if !self.explorer.collapsed.remove(&key) {
                    self.explorer.collapsed.insert(key);
                }
                return;
            }
            if !self.commit_form() {
                return;
            }
            if let Some(slot)=key.strip_prefix("$gear-").or_else(||key.strip_prefix("$library-")).and_then(|v|v.parse::<u32>().ok()){
                self.commit_script_buffer();
                self.select(serde_json::json!({"id":key,"name":crate::display::tool_name(slot),"toolSlot":slot}));
                self.workspace.dock.properties=true;
                return;
            }
            if key == WORKSPACE {
                self.commit_script_buffer();
                self.select(Value::Null);
            } else if key == "$terrain" {
                self.commit_script_buffer();
                self.select(serde_json::json!({"id":key,"name":"Terrain","spec":self.document["world"]["terrain"]}));
            } else if key == "$lighting" {
                self.commit_script_buffer();
                self.select_environment(&key);
            } else {
                if let Some(obj) = self.object(&key).cloned() {
                    if !right
                        || !(self.selected.as_ref() == Some(&key) || self.secondary.contains(&key))
                    {
                        self.selected_object(obj, !right && multi_key());
                    }
                } else {
                    return;
                }
            }
            if right {
                self.explorer.menu = Some((f.mx, f.my));
            }
        }
    }
    pub(super) fn draw_context(&mut self, f: &Frame, t: Theme, pending: bool) {
        let Some((x, y)) = self.explorer.menu else {
            return;
        };
        let x = x.clamp(0., (f.width as f32 - 172.).max(0.));
        let cmds = if self.before["source"].is_string() {
            vec![Command::Rename]
        } else {
            vec![
                Command::InsertPart,
                Command::Model,
                Command::Rename,
                Command::Copy,
                Command::Cut,
                Command::Paste,
                Command::Duplicate,
                Command::Group,
                Command::Ungroup,
                Command::Parent,
                Command::Delete,
            ]
        };
        let row = 25.;
        let h = cmds.len() as f32 * row + 4.;
        let y = y.clamp(0., (f.height as f32 - h).max(0.));
        let rect = Rect::new(x, y, 172., h);
        ui::panel(rect, t);
        for (i, cmd) in cmds.iter().enumerate() {
            let r = Rect::new(x + 2., y + 2. + i as f32 * row, 168., row);
            let enabled = self.action_enabled(*cmd, pending);
            if r.contains(f.mx, f.my) {
                ui::fill(r, t.hover);
            }
            ui::label(
                r.x + 8.,
                r.y + 4.,
                15,
                r.w - 12.,
                cmd.label(),
                if enabled { t.fg } else { t.muted },
            );
            if enabled && ui::hit(r) {
                self.explorer.menu = None;
                self.command(*cmd);
                return;
            }
        }
        if f.left != 0 && !rect.contains(f.mx, f.my) {
            self.explorer.menu = None;
        }
    }
}
