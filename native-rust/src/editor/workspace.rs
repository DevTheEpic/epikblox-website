use super::{Editor, panels::RIBBON_HEIGHT};
use crate::ui::{self, Frame, Rect, Theme};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use uuid::Uuid;

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub(super) struct Dock {
    width: f32,
    split: f32,
    output_height: f32,
    left: bool,
    pub output: bool,
    pub toolbox: bool,
    pub explorer: bool,
    pub properties: bool,
}
impl Default for Dock {
    fn default() -> Self {
        Self {
            width: 0.,
            split: 0.49,
            output_height: 136.,
            left: false,
            output: false,
            toolbox: false,
            explorer: true,
            properties: true,
        }
    }
}
impl Dock {
    fn sane(self) -> Self {
        if [self.width, self.split, self.output_height]
            .iter()
            .all(|n| n.is_finite())
        {
            self
        } else {
            Self::default()
        }
    }
    pub fn right_width(&self, w: f32) -> f32 {
        let width = if self.width == 0. { (w * 0.225).clamp(216., 360.) } else { self.width };
        width.clamp(180., 520.).min(w * 0.51)
    }
    pub fn side_x(&self, w: f32) -> f32 {
        if self.left {
            0.
        } else {
            w - self.right_width(w)
        }
    }
    pub fn bottom(&self, h: f32) -> f32 {
        if self.output {
            self.output_height
                .clamp(66., 300.)
                .min((h - RIBBON_HEIGHT - 50.).max(0.) * 0.55)
        } else {
            0.
        }
    }
    pub fn inside_view(&self, f: &Frame, scale: f32) -> bool {
        let w = f.width as f32 / scale;
        let h = f.height as f32 / scale;
        let x = f.mx / scale;
        let y = f.my / scale;
        let side = self.right_width(w);
        let over_side = (self.explorer || self.properties || self.toolbox)
            && x >= self.side_x(w) - 4.
            && x <= self.side_x(w) + side + 4.;
        y > RIBBON_HEIGHT && y < h - 26. - self.bottom(h) - 3. && !over_side
    }
    pub fn tree_height(&self, available: f32) -> f32 {
        if !self.explorer {
            0.
        } else if self.properties {
            (available * self.split.clamp(0.18, 0.82)).max(0.)
        } else {
            available
        }
    }
}
#[derive(Serialize, Deserialize)]
struct Journal {
    revision: u64,
    name: String,
    world: Value,
    #[serde(default)]
    source: Option<(String, String)>,
}
pub(super) fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let tmp = path.with_extension(format!("{}.tmp", Uuid::new_v4()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let result = (|| -> Result<()> {
        let mut file = options.open(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp, path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}
struct Storage {
    layout: PathBuf,
    last_dock: Dock,
    journal: PathBuf,
    available: Option<(PathBuf, Journal)>,
    last_digest: Option<[u8; 32]>,
    last_save: Instant,
}
#[derive(Default)]
pub(super) struct Workspace {
    pub dock: Dock,
    storage: Option<Storage>,
    drag: u8,
    messages: VecDeque<String>,
    last_message: String,
}
impl Editor {
    pub(super) fn recovery_pending(&self) -> bool {
        self.workspace
            .storage
            .as_ref()
            .is_some_and(|s| s.available.is_some())
    }
    pub fn attach_profile(&mut self, profile: &Path, name: &str) {
        if name.is_empty() {
            return;
        }
        let result = (|| -> Result<Storage> {
            let place = self.id();
            ensure!(crate::protocol::uuid(place), "Invalid draft ID.");
            let account = format!("{:x}", Sha256::digest(name.to_ascii_lowercase().as_bytes()));
            let root = profile.join("Studio");
            let revisions = root.join(account).join(place);
            fs::create_dir_all(&revisions)?;
            let layout = root.join("panels.json");
            let dock = fs::read(&layout)
                .ok()
                .and_then(|b| serde_json::from_slice::<Dock>(&b).ok())
                .unwrap_or_default()
                .sane();
            self.workspace.dock = dock;
            let mut candidates = Vec::new();
            for entry in fs::read_dir(&revisions)?.flatten() {
                let path = entry.path();
                if path.extension().and_then(|v| v.to_str()) != Some("json") {
                    continue;
                }
                if let Ok(meta) = entry.metadata() {
                    if meta.len() <= 2_000_000 {
                        candidates.push((meta.modified().ok(), path));
                    }
                }
            }
            candidates.sort_by(|a, b| b.0.cmp(&a.0));
            let revision = self.document["revision"].as_u64().unwrap_or(0);
            let available = candidates.into_iter().find_map(|(_, path)| {
                let journal = serde_json::from_slice::<Journal>(&fs::read(&path).ok()?).ok()?;
                (journal.revision == revision && journal.world["parts"].is_array())
                    .then_some((path, journal))
            });
            Ok(Storage {
                layout,
                last_dock: dock,
                journal: revisions.join(format!("{}.json", Uuid::new_v4())),
                available,
                last_digest: None,
                last_save: Instant::now(),
            })
        })();
        match result {
            Ok(s) => self.workspace.storage = Some(s),
            Err(e) => self.error = format!("Local recovery unavailable. {e}"),
        }
    }
    fn unsaved_source(&self) -> Option<(String, String)> {
        let id = self.selected.as_ref()?;
        let saved = self.object(id)?["source"].as_str()?;
        (self.source != saved).then(|| (id.clone(), self.source.clone()))
    }
    pub(super) fn checkpoint(&mut self, force: bool) {
        if !self
            .workspace
            .storage
            .as_ref()
            .is_some_and(|s| force || s.last_save.elapsed() >= Duration::from_secs(2))
        {
            return;
        }
        let source = self.unsaved_source();
        let dirty = self.dirty() || source.is_some();
        let form = if self.form_changed() {
            self.part_form().ok()
        } else {
            None
        };
        let doc = &self.document;
        let storage = self.workspace.storage.as_mut().unwrap();
        storage.last_save = Instant::now();
        let result = (|| -> Result<()> {
            if self.workspace.dock != storage.last_dock {
                write_atomic(&storage.layout, &serde_json::to_vec(&self.workspace.dock)?)?;
                storage.last_dock = self.workspace.dock;
            }
            if !dirty {
                if storage.last_digest.is_some() {
                    fs::remove_file(&storage.journal)?;
                    storage.last_digest = None;
                }
                return Ok(());
            }
            let mut world = doc["world"].clone();
            if let Some(part) = form {
                let field = if part["s"].is_array() {
                    "parts"
                } else {
                    "models"
                };
                if let Some(obj) = world[field]
                    .as_array_mut()
                    .and_then(|v| v.iter_mut().find(|o| o["id"] == part["id"]))
                {
                    *obj = part;
                }
            }
            let journal = Journal {
                revision: doc["revision"].as_u64().unwrap_or(0),
                name: self.name.clone(),
                world,
                source,
            };
            let bytes = serde_json::to_vec(&journal)?;
            let digest: [u8; 32] = Sha256::digest(&bytes).into();
            if storage.last_digest != Some(digest) {
                write_atomic(&storage.journal, &bytes)?;
                storage.last_digest = Some(digest);
            }
            Ok(())
        })();
        if let Err(e) = result {
            self.error = format!("Could not save the local recovery copy. {e}");
        }
    }
    pub(super) fn discard_checkpoint(&mut self) {
        if let Some(s) = self.workspace.storage.take() {
            let _ = fs::remove_file(s.journal);
        }
    }
    pub(super) fn recovery_panel(&mut self, w: f32, h: f32, t: Theme) {
        if !self
            .workspace
            .storage
            .as_ref()
            .is_some_and(|s| s.available.is_some())
        {
            return;
        }
        let rect = Rect::new((w - 368.) * 0.5, (h - 92.) * 0.5, 368., 92.);
        ui::panel(rect, t);
        ui::label(
            rect.x + 12.,
            rect.y + 8.,
            17,
            344.,
            "Restore unsaved local edits for this revision?",
            t.fg,
        );
        let restore = ui::button(
            2510,
            Rect::new(rect.x + 12., rect.y + 46., 162., 30.),
            "Restore edits",
            true,
        );
        if !restore
            && !ui::outline(
                2511,
                Rect::new(rect.x + 185., rect.y + 46., 168., 30.),
                "Discard local copy",
                true,
            )
        {
            return;
        }
        let Some((path, journal)) = self
            .workspace
            .storage
            .as_mut()
            .and_then(|s| s.available.take())
        else {
            return;
        };
        if restore {
            self.document["world"] = journal.world;
            self.name = journal.name;
            self.redraw = true;
            if let Some((id, source)) = journal.source {
                if let Some(obj) = self.object(&id).cloned() {
                    self.select(obj);
                    self.source = source;
                }
            }
            self.status = "Recovered local edits.".into();
            self.checkpoint(true);
            if self
                .workspace
                .storage
                .as_ref()
                .is_none_or(|s| s.last_digest.is_none())
            {
                return;
            }
        }
        let _ = fs::remove_file(path);
    }
    pub(super) fn resize_docks(&mut self, f: &Frame) {
        let w = f.width as f32;
        let h = f.height as f32;
        let d = &mut self.workspace.dock;
        let x = d.side_x(w);
        let dock = d.right_width(w);
        let edge = if d.left { x + dock } else { x };
        let available = (h - RIBBON_HEIGHT - 26. - d.bottom(h)).max(1.);
        let available = if d.toolbox {
            (available - 105.).max(1.)
        } else {
            available
        };
        let split = RIBBON_HEIGHT + d.tree_height(available);
        if f.left != 0 && f.my > RIBBON_HEIGHT {
            self.workspace.drag = if d.output && (f.my - (h - 26. - d.bottom(h))).abs() <= 5. {
                3
            } else if (d.explorer || d.properties || d.toolbox) && (f.mx - edge).abs() <= 4. {
                1
            } else if d.explorer
                && d.properties
                && f.mx >= x
                && f.mx <= x + dock
                && (f.my - split).abs() <= 5.
            {
                2
            } else {
                0
            };
        }
        if f.focused == 0 || !unsafe { raylib_sys::IsMouseButtonDown(0) } {
            self.workspace.drag = 0;
        }
        match self.workspace.drag {
            1 => d.width = if d.left { f.mx } else { w - f.mx },
            2 => d.split = (f.my - RIBBON_HEIGHT) / available,
            3 => d.output_height = h - 26. - f.my,
            _ => {}
        }
    }
    pub(super) fn dock_left_right(&mut self) {
        self.workspace.dock.left = !self.workspace.dock.left;
    }
    pub(super) fn log_output(&mut self) {
        let msg = if self.error.is_empty() {
            &self.status
        } else {
            &self.error
        };
        if msg.is_empty() || msg == &self.workspace.last_message {
            return;
        }
        self.workspace.last_message = msg.clone();
        self.workspace.messages.push_back(msg.clone());
        if self.workspace.messages.len() > 128 {
            self.workspace.messages.pop_front();
        }
    }
    pub(super) fn output_panel(&self, r: Rect, t: Theme) {
        ui::fill(r, t.panel);
        ui::fill(Rect::new(r.x, r.y, r.w, 3.), t.line);
        ui::label(r.x + 8., r.y + 4., 16, r.w - 16., "Output", t.fg);
        let rows = ((r.h - 26.) / 19.).max(0.) as usize;
        ui::clip(Rect::new(r.x, r.y + 25., r.w, r.h - 25.));
        for (i, msg) in self
            .workspace
            .messages
            .iter()
            .skip(self.workspace.messages.len().saturating_sub(rows))
            .enumerate()
        {
            ui::label(
                r.x + 9.,
                r.y + 26. + 19. * i as f32,
                15,
                r.w - 18.,
                msg,
                t.fg,
            );
        }
        ui::unclip();
    }
}
impl Drop for Editor {
    fn drop(&mut self) {
        self.checkpoint(true);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::service::Api;
    use serde_json::json;
    #[test]
    fn recovery_requires_the_same_account_place_and_revision() {
        let location = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let place = Uuid::new_v4().to_string();
        let doc = |rev| json!({"id":place,"revision":rev,"name":"Baseplate","world":{"version":1,"spawn":[0.,0.55,0.],"parts":[]}});
        let open = |user, rev| {
            let mut editor =
                Editor::new(Api::at("http://127.0.0.1:19040").unwrap(), doc(rev)).unwrap();
            editor.attach_profile(&location, user);
            editor
        };
        {
            let mut editor = open("Creator", 2);
            editor.name = "Unsaved local title".into();
            editor.workspace.dock.left = true;
            editor.workspace.dock.output = true;
        }
        assert!(!open("Other", 2).recovery_pending());
        assert!(!open("Creator", 3).recovery_pending());
        let mut again = open("Creator", 2);
        assert!(again.workspace.dock.left && again.workspace.dock.output);
        assert_eq!(again.name, "Baseplate");
        let (path, saved) = again
            .workspace
            .storage
            .as_mut()
            .unwrap()
            .available
            .take()
            .unwrap();
        assert_eq!(saved.name, "Unsaved local title");
        fs::remove_file(&path).unwrap();
        drop(again);
        assert!(!open("Creator", 2).recovery_pending());
        fs::remove_dir_all(location).unwrap();
    }
}
