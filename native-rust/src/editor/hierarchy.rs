use super::{Edit, Editor};
use crate::map::Map;
use anyhow::{Result, anyhow, ensure};
use glam::{Quat, Vec3};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    ffi::{CStr, CString},
};

const MAX_PARTS: usize = 1500;
const MAX_MODELS: usize = 256;
const MAX_DEPTH: usize = 32;
const CLIP_PREFIX: &str = "EpikBlox Studio objects v1\n";
pub(super) fn items<'a>(world: &'a Value, field: &str) -> &'a [Value] {
    world[field].as_array().map(Vec::as_slice).unwrap_or(&[])
}
pub(super) fn id(object: &Value) -> &str {
    object["id"].as_str().unwrap_or("")
}
pub(super) fn parent(object: &Value) -> &str {
    object["parent"].as_str().unwrap_or("")
}
fn change_parent(object: &mut Value, target: &str) {
    if target.is_empty() {
        object.as_object_mut().unwrap().remove("parent");
    } else {
        object["parent"] = json!(target);
    }
}
fn locked(object: &Value) -> bool {
    id(object) == "spawn" || (object["locked"] == true && id(object) != "baseplate")
}
pub(super) fn enhanced(world: &Value) -> bool {
    !items(world, "models").is_empty()
        || !items(world, "sounds").is_empty()
        || world["lighting"].is_object()
        || items(world, "parts").iter().any(|p| {
            ["parent", "anchored", "solid", "alpha"]
                .iter()
                .any(|key| !p[*key].is_null())
        })
}

pub(super) fn validate_part(p: &Value) -> Result<()> {
    ensure!(p.is_object(), "Invalid part.");
    let pos: Vec3 = serde_json::from_value(p["p"].clone())?;
    let size: Vec3 = serde_json::from_value(p["s"].clone())?;
    let rot: Quat = serde_json::from_value(p["q"].clone())?;
    ensure!(
        pos.is_finite() && pos.abs().max_element() <= 2048.,
        "Position must be inside ±2048 studs."
    );
    ensure!(
        size.is_finite() && size.min_element() >= 0.25 && size.max_element() <= 256.,
        "Size must be between 0.25 and 256 studs."
    );
    ensure!(
        rot.is_finite() && (0.99..=1.01).contains(&rot.length()),
        "Invalid rotation."
    );
    let name = p["name"].as_str().unwrap_or("");
    ensure!(
        !name.trim().is_empty() && name.encode_utf16().count() <= 60,
        "Use an object name of 1 to 60 characters."
    );
    let color = p["color"].as_str().unwrap_or("").as_bytes();
    ensure!(
        color.len() == 7 && color[0] == b'#' && color[1..].iter().all(|c| c.is_ascii_hexdigit()),
        "Use a color such as #3388cc."
    );
    ensure!(
        matches!(p["surface"].as_str(), Some("studs" | "smooth"))
            && matches!(p["shape"].as_u64(), Some(0 | 1 | 3)),
        "Unsupported surface or shape."
    );
    for key in ["solid", "anchored"] {
        ensure!(
            p.get(key).is_none() || p[key].is_boolean(),
            "Invalid {key} value."
        );
    }
    ensure!(
        p.get("alpha").is_none()
            || p["alpha"]
                .as_f64()
                .is_some_and(|n| (0.0..=1.0).contains(&n)),
        "Transparency must be between 0 and 1."
    );
    Ok(())
}
fn check_models(models: &[Value], parts: &[Value]) -> Result<()> {
    ensure!(
        models.len() <= MAX_MODELS && parts.len() <= MAX_PARTS,
        "A place supports up to 256 models and 1500 parts."
    );
    let mut ids = BTreeSet::new();
    let mut links = BTreeMap::new();
    for (object, is_model) in models
        .iter()
        .map(|m| (m, true))
        .chain(parts.iter().map(|p| (p, false)))
    {
        let key = id(object);
        ensure!(
            !key.is_empty()
                && key.len() <= 64
                && key
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
                && ids.insert(key),
            "Invalid or duplicate object ID."
        );
        if is_model {
            let name = object["name"].as_str().unwrap_or("");
            ensure!(
                !name.trim().is_empty() && name.encode_utf16().count() <= 60,
                "A model needs a name of 1 to 60 characters."
            );
            links.insert(key, parent(object));
        }
    }
    for object in models.iter().chain(parts) {
        let mut at = parent(object);
        let mut depth = usize::from(links.contains_key(id(object)));
        while !at.is_empty() {
            depth += 1;
            ensure!(
                depth <= MAX_DEPTH && at != id(object),
                "Models cannot contain themselves or nest more than 32 levels."
            );
            at = links
                .get(at)
                .ok_or_else(|| anyhow!("Choose an existing parent model."))?;
        }
    }
    Ok(())
}
pub(super) struct SceneIndex<'a> {
    pub by_id: BTreeMap<&'a str, &'a Value>,
    pub children: BTreeMap<&'a str, Vec<&'a Value>>,
    pub models: BTreeSet<&'a str>,
}
impl<'a> SceneIndex<'a> {
    pub fn new(world: &'a Value) -> Self {
        let mut s = Self {
            by_id: BTreeMap::new(),
            children: BTreeMap::new(),
            models: BTreeSet::new(),
        };
        for (is_model, object) in items(world, "models")
            .iter()
            .map(|m| (true, m))
            .chain(items(world, "parts").iter().map(|p| (false, p)))
        {
            s.by_id.insert(id(object), object);
            s.children.entry(parent(object)).or_default().push(object);
            if is_model {
                s.models.insert(id(object));
            }
        }
        for sound in items(world, "sounds") {
            s.by_id.insert(id(sound), sound);
            s.children.entry(parent(sound)).or_default().push(sound);
        }
        s
    }
    pub(super) fn roots(&self, selected: &BTreeSet<&str>) -> BTreeSet<String> {
        selected
            .iter()
            .filter(|key| {
                let Some(obj) = self.by_id.get(**key) else {
                    return false;
                };
                let mut at = parent(obj);
                for _ in 0..=MAX_DEPTH {
                    if at.is_empty() {
                        return true;
                    }
                    if selected.contains(at) {
                        return false;
                    }
                    let Some(p) = self.by_id.get(at) else {
                        return false;
                    };
                    at = parent(p);
                }
                false
            })
            .map(|s| s.to_string())
            .collect()
    }
    pub(super) fn descendants(&self, roots: &BTreeSet<String>) -> BTreeSet<String> {
        let mut pending: Vec<_> = roots.iter().map(String::as_str).collect();
        let mut included = BTreeSet::new();
        while let Some(at) = pending.pop() {
            if !included.insert(at.to_owned()) {
                continue;
            }
            if let Some(kids) = self.children.get(at) {
                pending.extend(kids.iter().map(|v| id(v)));
            }
        }
        included
    }
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Objects {
    models: Vec<Value>,
    parts: Vec<Value>,
    #[serde(default)]
    sounds: Vec<Value>,
}
impl Objects {
    fn snapshot(world: &Value, selected: &BTreeSet<&str>) -> Result<(Self, BTreeSet<String>)> {
        let scene = SceneIndex::new(world);
        let roots = scene.roots(selected);
        ensure!(!roots.is_empty(), "Select a part or model first.");
        let members = scene.descendants(&roots);
        let collect = |field| {
            items(world, field)
                .iter()
                .filter(|o| members.contains(id(o)))
                .cloned()
                .collect::<Vec<_>>()
        };
        let objects = Self {
            models: collect("models"),
            parts: collect("parts"),
            sounds: collect("sounds"),
        };
        ensure!(
            !objects.parts.iter().any(locked),
            "Spawn and locked parts cannot be changed as a group."
        );
        Ok((objects, roots))
    }
    fn inside_clipboard(mut self, roots: &BTreeSet<String>) -> Self {
        for obj in self
            .models
            .iter_mut()
            .chain(self.parts.iter_mut())
            .chain(self.sounds.iter_mut())
        {
            if roots.contains(id(obj)) {
                change_parent(obj, "");
            }
        }
        self
    }
    fn install(&self, editor: &mut Editor, target: &str) -> Result<()> {
        ensure!(
            target.is_empty() || editor.is_model(target),
            "Choose Workspace or a model."
        );
        let mut leaves = self.parts.clone();
        leaves.extend_from_slice(&self.sounds);
        check_models(&self.models, &leaves)?;
        for sound in &self.sounds {
            let pos: Vec3 = serde_json::from_value(sound["p"].clone())?;
            ensure!(
                pos.is_finite()
                    && pos.abs().max_element() <= 2048.
                    && matches!(
                        sound["asset"].as_str(),
                        Some("tick" | "boing" | "bass" | "impact")
                    )
                    && sound["enabled"].is_boolean()
                    && sound["volume"]
                        .as_f64()
                        .is_some_and(|n| (0.0..=1.).contains(&n))
                    && sound["radius"]
                        .as_f64()
                        .is_some_and(|n| (1.0..=512.).contains(&n)),
                "Invalid sound in clipboard."
            );
        }

        ensure!(
            self.models.len() + self.parts.len() + self.sounds.len() > 0,
            "The clipboard is empty."
        );
        ensure!(
            !self.parts.iter().any(locked),
            "Cannot paste a locked part."
        );
        let world = &editor.document["world"];
        let mut models = items(world, "models").to_vec();
        let mut sounds = items(world, "sounds").to_vec();
        ensure!(
            sounds.len() + self.sounds.len() <= 8,
            "A place supports up to eight sounds."
        );
        ensure!(
            models.len() + self.models.len() <= MAX_MODELS
                && items(world, "parts").len() + self.parts.len() <= MAX_PARTS,
            "The paste would exceed the place limits."
        );
        let remap: BTreeMap<_, _> = self
            .models
            .iter()
            .chain(&self.parts)
            .chain(&self.sounds)
            .map(|obj| (id(obj), uuid::Uuid::new_v4().to_string()))
            .collect();
        let mut selection = vec![];
        let mut edits = vec![];
        for (is_model, original) in self
            .models
            .iter()
            .map(|m| (true, m))
            .chain(self.parts.iter().map(|p| (false, p)))
        {
            let mut copy = original.clone();
            let new_id = remap[id(original)].clone();
            copy["id"] = json!(new_id);
            if parent(original).is_empty() {
                change_parent(&mut copy, target);
                selection.push(new_id.clone());
            } else {
                change_parent(&mut copy, &remap[parent(original)]);
            }
            if is_model {
                models.push(copy);
            } else {
                validate_part(&copy)?;
                copy["p"][0] = json!((copy["p"][0].as_f64().unwrap() + 4.).min(2048.));
                edits.push(Edit {
                    id: new_id,
                    before: Value::Null,
                    after: copy,
                });
            }
        }
        for original in &self.sounds {
            let mut copy = original.clone();
            let new_id = &remap[id(original)];
            copy["id"] = json!(new_id);
            if parent(original).is_empty() {
                change_parent(&mut copy, target);
                selection.push(new_id.clone());
            } else {
                change_parent(&mut copy, &remap[parent(original)]);
            }
            copy["p"][0] = json!((copy["p"][0].as_f64().unwrap() + 4.).min(2048.));
            sounds.push(copy);
        }
        if !self.sounds.is_empty() {
            edits.insert(0, editor.sounds_edit(sounds));
        }
        check_models(&models, items(world, "parts"))?;
        if models.len() != items(world, "models").len() {
            edits.insert(0, editor.models_edit(models));
        }
        editor.apply_batch(edits, 0);
        editor.select_ids(selection);
        Ok(())
    }
}
impl Editor {
    pub(super) fn is_model(&self, key: &str) -> bool {
        items(&self.document["world"], "models")
            .iter()
            .any(|m| id(m) == key)
    }
    pub(super) fn selection_ids(&self) -> BTreeSet<&str> {
        self.secondary
            .iter()
            .map(String::as_str)
            .chain(self.selected.as_deref())
            .collect()
    }
    pub(super) fn selected_object(&mut self, value: Value, add: bool) {
        self.commit_script_buffer();
        if !self.commit_form() {
            return;
        }
        let key = id(&value).to_owned();
        let combinable = self.is_model(&key) || value["s"].is_array() || value["asset"].is_string();
        if !add
            || !combinable
            || !(self.before["s"].is_array()
                || self.before["asset"].is_string()
                || self.selected.as_ref().is_some_and(|s| self.is_model(s)))
        {
            self.select(value);
            return;
        }
        let mut ids = self.secondary.clone();
        if self.selected.as_deref() == Some(&key) {
            let new_active = ids.pop_last();
            self.select(
                new_active
                    .as_deref()
                    .and_then(|s| self.object(s))
                    .cloned()
                    .unwrap_or(Value::Null),
            );
        } else if !ids.remove(&key) {
            if let Some(old) = self.selected.clone() {
                ids.insert(old);
            }
            self.select(value);
        }
        self.secondary = ids;
    }
    pub(super) fn select_ids(&mut self, ids: Vec<String>) {
        let mut valid: Vec<_> = ids
            .into_iter()
            .filter(|s| self.object(s).is_some())
            .collect();
        let active = valid
            .pop()
            .and_then(|s| self.object(&s).cloned())
            .unwrap_or(Value::Null);
        self.select(active);
        self.secondary = valid.into_iter().collect();
    }
    pub(super) fn sounds_edit(&self, sounds: Vec<Value>) -> Edit {
        Edit {
            id: "$sounds".into(),
            before: self.document["world"]["sounds"].clone(),
            after: if sounds.is_empty() {
                Value::Null
            } else {
                json!(sounds)
            },
        }
    }
    pub(super) fn models_edit(&self, models: Vec<Value>) -> Edit {
        Edit {
            id: "$models".into(),
            before: self.document["world"]["models"].clone(),
            after: if models.is_empty() {
                Value::Null
            } else {
                json!(models)
            },
        }
    }
    pub(super) fn editable_objects(&self) -> bool {
        self.selected.as_ref().is_some_and(|s| self.is_model(s))
            || self.editable_part()
            || self.before["asset"].is_string()
    }
    pub(super) fn create_model(&mut self, group: bool) -> Result<()> {
        self.create_container(group,false)
    }
    pub(super) fn create_container(&mut self, group: bool, folder:bool) -> Result<()> {
        let world = &self.document["world"];
        let selected = self.selection_ids();
        let scene = SceneIndex::new(world);
        let roots = scene.roots(&selected);
        if group {
            ensure!(!roots.is_empty(), "Select parts or models to group.");
        }
        let mut outer = roots
            .iter()
            .next()
            .map(|key| parent(scene.by_id[key.as_str()]))
            .unwrap_or("");
        if !group {
            outer = self
                .selected
                .as_deref()
                .filter(|s| scene.models.contains(s))
                .unwrap_or("");
        } else if !roots
            .iter()
            .all(|key| parent(scene.by_id[key.as_str()]) == outer)
        {
            outer = "";
        }
        let model_id = uuid::Uuid::new_v4().to_string();
        let mut model = json!({"id":model_id,"name":"Model"});
        if folder {model["kind"]=json!("Folder"); model["name"]=json!("Folder");}
        change_parent(&mut model, outer);
        let mut sounds = items(world, "sounds").to_vec();
        let mut models = items(world, "models").to_vec();
        models.push(model);
        let mut edits = vec![];
        if group {
            for key in roots {
                let before = *scene.by_id.get(key.as_str()).unwrap();
                ensure!(
                    !locked(before),
                    "Spawn and locked parts must stay in Workspace."
                );
                if let Some(m) = models.iter_mut().find(|m| id(m) == key) {
                    change_parent(m, &model_id);
                } else if let Some(m) = sounds.iter_mut().find(|m| id(m) == key) {
                    change_parent(m, &model_id);
                } else {
                    let mut after = before.clone();
                    change_parent(&mut after, &model_id);
                    edits.push(Edit {
                        id: key,
                        before: before.clone(),
                        after,
                    });
                }
            }
        }
        check_models(&models, items(world, "parts"))?;
        if sounds != items(world, "sounds") {
            edits.insert(0, self.sounds_edit(sounds));
        }
        edits.insert(0, self.models_edit(models));
        self.apply_batch(edits, 0);
        self.select_ids(vec![model_id]);
        Ok(())
    }
    pub(super) fn reparent_selection(&mut self, target: &str) -> Result<()> {
        let world = &self.document["world"];
        let scene = SceneIndex::new(world);
        let roots = scene.roots(&self.selection_ids());
        ensure!(
            !roots.is_empty() && (target.is_empty() || scene.models.contains(target)),
            "Choose Workspace or an existing model."
        );
        let mut sounds = items(world, "sounds").to_vec();
        let mut models = items(world, "models").to_vec();
        let mut edits = vec![];
        for key in &roots {
            let original = scene.by_id[key.as_str()];
            ensure!(
                !locked(original),
                "Spawn and locked parts must stay in Workspace."
            );
            if parent(original) == target {
                continue;
            }
            if let Some(m) = models.iter_mut().find(|m| id(m) == key) {
                change_parent(m, target);
            } else if let Some(m) = sounds.iter_mut().find(|m| id(m) == key) {
                change_parent(m, target);
            } else {
                let mut after = original.clone();
                change_parent(&mut after, target);
                edits.push(Edit {
                    id: key.clone(),
                    before: original.clone(),
                    after,
                });
            }
        }
        check_models(&models, items(world, "parts"))?;
        if models != items(world, "models") {
            edits.insert(0, self.models_edit(models));
        }
        if sounds != items(world, "sounds") {
            edits.insert(0, self.sounds_edit(sounds));
        }
        if !edits.is_empty() {
            self.apply_batch(edits, 0);
            self.select_ids(roots.into_iter().collect());
        }
        Ok(())
    }
    pub(super) fn ungroup(&mut self) -> Result<()> {
        let world = &self.document["world"];
        let key = self.selected.as_deref().unwrap_or("");
        ensure!(
            self.secondary.is_empty() && self.is_model(key),
            "Select one model to ungroup."
        );
        let outer = parent(self.object(key).unwrap());
        let mut models = items(world, "models").to_vec();
        models.retain(|m| id(m) != key);
        let mut children = vec![];
        let mut edits = vec![];
        for m in &mut models {
            if parent(m) == key {
                children.push(id(m).to_owned());
                change_parent(m, outer);
            }
        }
        let mut sounds = items(world, "sounds").to_vec();
        for m in &mut sounds {
            if parent(m) == key {
                children.push(id(m).to_owned());
                change_parent(m, outer);
            }
        }
        if sounds != items(world, "sounds") {
            edits.insert(0, self.sounds_edit(sounds));
        }
        for part in items(world, "parts") {
            if parent(part) == key {
                let mut after = part.clone();
                change_parent(&mut after, outer);
                children.push(id(part).to_owned());
                edits.push(Edit {
                    id: id(part).into(),
                    before: part.clone(),
                    after,
                });
            }
        }
        edits.insert(0, self.models_edit(models));
        self.apply_batch(edits, 0);
        self.select_ids(children);
        Ok(())
    }
    pub(super) fn delete_selection(&mut self) -> Result<()> {
        let world = &self.document["world"];
        let (objects, _) = Objects::snapshot(world, &self.selection_ids())?;
        let mut edits = objects
            .parts
            .into_iter()
            .map(|p| Edit {
                id: id(&p).into(),
                before: p,
                after: Value::Null,
            })
            .collect::<Vec<_>>();
        if !objects.models.is_empty() {
            let removed: BTreeSet<_> = objects.models.iter().map(id).collect();
            let kept = items(world, "models")
                .iter()
                .filter(|m| !removed.contains(id(m)))
                .cloned()
                .collect();
            edits.insert(0, self.models_edit(kept));
        }
        if !objects.sounds.is_empty() {
            let removed: BTreeSet<_> = objects.sounds.iter().map(id).collect();
            edits.insert(
                0,
                self.sounds_edit(
                    items(world, "sounds")
                        .iter()
                        .filter(|m| !removed.contains(id(m)))
                        .cloned()
                        .collect(),
                ),
            );
        }
        self.apply_batch(edits, 0);
        self.select(Value::Null);
        Ok(())
    }
    pub(super) fn copy_objects(&mut self, duplicate: bool) -> Result<()> {
        let world = &self.document["world"];
        let (objects, roots) = Objects::snapshot(world, &self.selection_ids())?;
        let target = roots
            .iter()
            .next()
            .and_then(|s| self.object(s))
            .map(parent)
            .unwrap_or("")
            .to_owned();
        let target = if roots
            .iter()
            .all(|k| self.object(k).is_some_and(|o| parent(o) == target))
        {
            target
        } else {
            String::new()
        };
        let clip = objects.inside_clipboard(&roots);
        if duplicate {
            return clip.install(self, &target);
        }
        let bytes = CString::new(format!("{CLIP_PREFIX}{}", serde_json::to_string(&clip)?))?;
        unsafe {
            raylib_sys::SetClipboardText(bytes.as_ptr());
        }
        self.status = "Copied selected objects.".into();
        Ok(())
    }
    pub(super) fn model_file(&mut self,save:bool)->Result<()> {
        self.commit_script_buffer();
        if !self.commit_form(){return Ok(());}
        let Some(path)=super::file_dialog::model_path(save)? else{return Ok(());};
        if save {
            let (parts,roots)=Objects::snapshot(&self.document["world"],&self.selection_ids())?;
            let bytes=serde_json::to_vec_pretty(&parts.inside_clipboard(&roots))?;
            super::workspace::write_atomic(&path,&bytes)?;
        } else {
            use std::io::Read;
            let file=std::fs::File::open(&path)?;
            let mut bytes=Vec::new();
            file.take(1_500_001).read_to_end(&mut bytes)?;
            ensure!(bytes.len()<=1_500_000,"Model file exceeds the size limit.");
            let objects:Objects=serde_json::from_slice(&bytes)?;
            let target=self.active_parent();
            objects.install(self,&target)?;
        }
        self.status=if save{"Saved selected model."}else{"Inserted model from file."}.into();
        Ok(())
    }
    pub(super) fn paste_objects(&mut self) -> Result<()> {
        let ptr = unsafe { raylib_sys::GetClipboardText() };
        ensure!(!ptr.is_null(), "Copy one or more Studio objects first.");
        let bytes = unsafe { CStr::from_ptr(ptr) }.to_bytes();
        ensure!(
            bytes.len() <= 1_500_000,
            "Clipboard object data is too large."
        );
        let s = std::str::from_utf8(bytes)?
            .strip_prefix(CLIP_PREFIX)
            .ok_or_else(|| anyhow!("Copy one or more Studio objects first."))?;
        let mut deserializer = serde_json::Deserializer::from_str(s);
        let clip = Objects::deserialize(&mut deserializer)?;
        deserializer.end()?;
        let target = self
            .selected
            .as_deref()
            .filter(|s| self.is_model(s))
            .unwrap_or("")
            .to_string();
        clip.install(self, &target)
    }
    pub(super) fn selected_sound_ids(&self) -> BTreeSet<String> {
        let scene = SceneIndex::new(&self.document["world"]);
        let members = scene.descendants(&scene.roots(&self.selection_ids()));
        items(&self.document["world"], "sounds")
            .iter()
            .map(id)
            .filter(|key| members.contains(*key))
            .map(str::to_owned)
            .collect()
    }
    pub(super) fn selected_part_indices(&self, map: &Map) -> Vec<usize> {
        if self.selected.is_none() {
            return vec![];
        }
        if self.secondary.is_empty() && self.before["s"].is_array() {
            return self.selected_part(map).into_iter().collect();
        }
        let scene = SceneIndex::new(&self.document["world"]);
        let members = scene.descendants(&scene.roots(&self.selection_ids()));
        map.parts
            .iter()
            .enumerate()
            .filter(|(_, p)| {
                p.extra
                    .get("id")
                    .and_then(Value::as_str)
                    .is_some_and(|key| members.contains(key))
            })
            .map(|(i, _)| i)
            .collect()
    }
    pub(super) fn active_parent(&self) -> String {
        if self.selected.as_ref().is_some_and(|s| self.is_model(s)) {
            self.selected.clone().unwrap()
        } else {
            parent(&self.before).to_owned()
        }
    }
}

impl Editor {
    pub(super) fn form_changed(&self) -> bool {
        if self.selected.as_deref().is_some_and(|s| self.is_model(s)) {
            return self.object_name != self.before["name"].as_str().unwrap_or("");
        }
        self.editable_part()
            && (self.lighting_fields.changed() || self.values != self.original_values
                || self.object_name != self.before["name"].as_str().unwrap_or("")
                || self.color != self.before["color"].as_str().unwrap_or("")
                || self.transparency
                    != format!("{:.3}", 1.0 - self.before["alpha"].as_f64().unwrap_or(1.)))
    }
    pub(super) fn part_form(&self) -> Result<Value> {
        let mut after = self.before.clone();
        if self.selected.as_deref().is_some_and(|s| self.is_model(s)) {
            let n = self.object_name.trim();
            ensure!(
                !n.is_empty() && n.encode_utf16().count() <= 60,
                "Use a model name of 1 to 60 characters."
            );
            after["name"] = json!(n);
            return Ok(after);
        }
        let v = self
            .values
            .iter()
            .map(|s| s.trim().parse::<f32>())
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(|_| anyhow!("Enter a finite number on each axis."))?;
        ensure!(
            v.iter().all(|n| n.is_finite()),
            "Enter a finite number on each axis."
        );
        if self.values[..3] != self.original_values[..3] {
            after["p"] = json!(&v[..3]);
        }
        if self.values[3..6] != self.original_values[3..6] {
            after["s"] = json!(&v[3..6]);
        }
        if self.values[6..] != self.original_values[6..] {
            after["q"] = json!(
                Quat::from_euler(
                    glam::EulerRot::XYZ,
                    v[6].to_radians(),
                    v[7].to_radians(),
                    v[8].to_radians()
                )
                .to_array()
            );
        }
        after["name"] = json!(self.object_name.trim());
        after["color"] = json!(self.color.trim().to_ascii_lowercase());
        let current = format!("{:.3}", 1.0 - self.before["alpha"].as_f64().unwrap_or(1.));
        if self.transparency != current {
            let t = self
                .transparency
                .trim()
                .parse::<f64>()
                .ok()
                .filter(|v| v.is_finite() && (0.0..=1.0).contains(v))
                .ok_or_else(|| anyhow!("Transparency must be a number from 0 to 1."))?;
            after["alpha"] = json!(1. - t);
        }
        self.lighting_fields.apply(&mut after)?;
        validate_part(&after)?;
        Ok(after)
    }
    pub(super) fn commit_form(&mut self) -> bool {
        if !self.form_changed() {
            return true;
        }
        match self.part_form() {
            Ok(after) => {
                if self.is_model(id(&after)) {
                    let mut models = items(&self.document["world"], "models").to_vec();
                    if let Some(m) = models.iter_mut().find(|m| id(m) == id(&after)) {
                        *m = after;
                    }
                    self.apply(self.models_edit(models), 0);
                    return true;
                }
                self.apply(
                    Edit {
                        id: id(&after).into(),
                        before: self.before.clone(),
                        after,
                    },
                    0,
                );
                true
            }
            Err(e) => {
                self.error = e.to_string();
                false
            }
        }
    }
    pub(super) fn selection_pivot(&self) -> Option<(Vec3, f32)> {
        let world = &self.document["world"];
        let scene = SceneIndex::new(world);
        let group = scene.descendants(&scene.roots(&self.selection_ids()));
        let mut min = Vec3::splat(f32::INFINITY);
        let mut max = -min;
        for key in group {
            let obj = scene.by_id[key.as_str()];
            let Ok(pos) = serde_json::from_value::<Vec3>(obj["p"].clone()) else {
                continue;
            };
            let ext = serde_json::from_value::<Vec3>(obj["s"].clone()).unwrap_or(Vec3::ONE) * 0.5;
            min = min.min(pos - ext);
            max = max.max(pos + ext);
        }
        if min.is_finite() {
            Some(((min + max) * 0.5, (max - min).length()))
        } else {
            serde_json::from_value(world["spawn"].clone())
                .ok()
                .map(|p| (p, 8.))
        }
    }
    pub fn preview_form(&mut self, map: &mut std::sync::Arc<Map>) {
        if self.before["s"].is_null() {
            return;
        }
        if !self.form_changed() && self.inspector_preview.is_none() {
            return;
        }
        if self.drag.is_some() {
            return;
        }
        let Ok(next) = self.part_form() else {
            return;
        };
        if self.inspector_preview.as_ref() == Some(&next) {
            return;
        }
        if let Some(i) = self.selected_part(map) {
            let part = &mut std::sync::Arc::make_mut(map).parts[i];
            if let (Ok(p), Ok(q), Ok(s)) = (
                serde_json::from_value(next["p"].clone()),
                serde_json::from_value(next["q"].clone()),
                serde_json::from_value(next["s"].clone()),
            ) {
                part.p = p;
                part.q = q;
                part.s = s;
                part.color = next["color"].as_str().unwrap().into();
                part.alpha = next["alpha"].as_f64().unwrap_or(1.) as f32;
                for key in ["roughness","metalness","light"] {
                    if let Some(v)=next.get(key) {part.extra.insert(key.into(),v.clone());}
                    else {part.extra.remove(key);}
                }
            }
        }
        self.inspector_preview = Some(next);
    }
    pub fn draw_selection(&self, map: &Map) {
        for i in self.selected_part_indices(map) {
            let part = &map.parts[i];
            let size = Vec3::from(part.s) * 0.5 + Vec3::splat(0.02);
            let at = Vec3::from(part.p);
            let q = Quat::from_array(part.q);
            let point = |bits| {
                let corner = Vec3::new(
                    if bits & 1 == 0 { -size.x } else { size.x },
                    if bits & 2 == 0 { -size.y } else { size.y },
                    if bits & 4 == 0 { -size.z } else { size.z },
                );
                let v = at + q * corner;
                raylib_sys::Vector3 {
                    x: v.x,
                    y: v.y,
                    z: v.z,
                }
            };
            for start in 0..8 {
                for axis in [1, 2, 4] {
                    if start & axis == 0 {
                        unsafe {
                            raylib_sys::DrawLine3D(
                                point(start),
                                point(start | axis),
                                raylib_sys::Color {
                                    r: 255,
                                    g: 215,
                                    b: 70,
                                    a: 255,
                                },
                            );
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::service::Api;
    fn draft() -> Editor {
        let original: Value = serde_json::from_str(super::super::JOIN_BEACON).unwrap();
        let mut world = original;
        let mut second = world["parts"][2].clone();
        second["id"] = json!("pin");
        second["p"] = json!([12., 5., 20.]);
        world["parts"].as_array_mut().unwrap().push(second);
        world["sounds"] = json!([{"id":"tone","name":"Room tone","asset":"tick","p":[2.,3.,4.],"volume":0.5,"radius":48.,"enabled":true}]);
        Editor::new(Api::at("http://127.0.0.1:1").unwrap(),json!({"id":uuid::Uuid::new_v4().to_string(),"world":world,"name":"Objects","revision":1,"studioFormat":2,"maxStudioFormat":3})).unwrap()
    }
    fn undo(e: &mut Editor) {
        let b = e.undo.last().unwrap().iter().map(Edit::reverse).collect();
        e.apply_batch(b, 1);
    }
    fn redo(e: &mut Editor) {
        let b = e.redo.last().unwrap().clone();
        e.apply_batch(b, 2);
    }
    #[test]
    fn grouping_sound_and_parts_keeps_transforms_and_rejects_cycles_atomically() {
        let mut e = draft();
        let original = e.document["world"].clone();
        e.select_ids(vec!["beacon".into(), "pin".into(), "tone".into()]);
        e.create_model(true).unwrap();
        let group = e.selected.clone().unwrap();
        for key in ["tone", "beacon", "pin"] {
            assert_eq!(parent(e.object(key).unwrap()), group);
        }
        assert_eq!(e.object("pin").unwrap()["p"], original["parts"][3]["p"]);
        assert_eq!(e.object("tone").unwrap()["p"], original["sounds"][0]["p"]);
        let grouped = e.document["world"].clone();
        undo(&mut e);
        assert_eq!(e.document["world"], original);
        redo(&mut e);
        assert_eq!(e.document["world"], grouped);
        e.select_ids(vec![group.clone()]);
        e.create_model(false).unwrap();
        let child = e.selected.clone().unwrap();
        let before = e.document["world"].clone();
        e.select_ids(vec![group.clone()]);
        assert!(e.reparent_selection(&child).is_err());
        assert_eq!(e.document["world"], before);
        e.ungroup().unwrap();
        assert_eq!(parent(e.object("tone").unwrap()), "");
        assert!(e.object(&group).is_none());
        assert_eq!(parent(e.object(&child).unwrap()), "");
        undo(&mut e);
        assert_eq!(e.document["world"], before);
    }
    #[test]
    fn copy_remaps_descendants_and_preserves_order_on_bulk_delete_undo() {
        let mut e = draft();
        e.select_ids(vec!["beacon".into(), "tone".into()]);
        e.create_model(true).unwrap();
        let existing_group = e.selected.clone().unwrap();
        let grouped = e.document["world"].clone();
        e.copy_objects(true).unwrap();
        let duplicate = e.selected.clone().unwrap();
        assert_ne!(duplicate, existing_group);
        let copied = items(&e.document["world"], "parts")
            .iter()
            .find(|p| parent(p) == duplicate)
            .unwrap();
        assert_ne!(id(copied), "beacon");
        assert_eq!(copied["p"][0], 4.);
        let sound = items(&e.document["world"], "sounds")
            .iter()
            .find(|p| parent(p) == duplicate)
            .unwrap();
        assert_eq!(sound["asset"], "tick");
        assert_eq!(sound["p"][0], 6.);
        undo(&mut e);
        assert_eq!(e.document["world"], grouped);
        e.select_ids(vec![existing_group]);
        e.delete_selection().unwrap();
        assert!(e.object("beacon").is_none());
        assert!(e.object("tone").is_none());
        undo(&mut e);
        assert_eq!(e.document["world"], grouped);
    }
    #[test]
    fn clipboard_limits_and_invalid_part_values_do_not_dirty_the_draft() {
        let mut e = draft();
        let before = e.document["world"].clone();
        let mut part = e.object("beacon").unwrap().clone();
        part["color"] = json!("broken");
        assert!(
            Objects {
                parts: vec![part],
                models: vec![],
                sounds: vec![]
            }
            .install(&mut e, "")
            .is_err()
        );
        assert_eq!(e.document["world"], before);
        e.select_ids(vec!["beacon".into()]);
        e.transparency = "1.2".into();
        assert!(!e.commit_form());
        assert_eq!(e.document["world"], before);
        e.transparency = "0.25".into();
        e.values[0] = "5".into();
        assert!(e.commit_form());
        assert_eq!(e.object("beacon").unwrap()["p"][0], 5.);
        assert_eq!(e.object("beacon").unwrap()["alpha"], 0.75);
        e.document["maxStudioFormat"] = Value::Null;
        assert!(!e.supports_place_writes());
    }
}
