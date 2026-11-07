use crate::service::Api;
use anyhow::{Result, ensure};
use crossbeam_channel::{Receiver, Sender, bounded};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

#[derive(Clone, Default)]
pub struct Appearance {
    pub face: Option<PathBuf>,
    pub shirt: Option<PathBuf>,
    pub pants: Option<PathBuf>,
    pub tshirt: Option<PathBuf>,
    pub accessories: Vec<Accessory>,
}
#[derive(Clone)]
pub struct Accessory {
    pub file: PathBuf,
    pub builtin: String,
    pub attach: usize,
    pub fit: Value,
}
struct Job {
    key: String,
    name: String,
}
pub struct Appearances {
    tx: Sender<Job>,
    rx: Receiver<(String, Result<Appearance, String>)>,
    ready: HashMap<String, Appearance>,
    pending: HashMap<String, Instant>,
    failed: HashMap<String, Instant>,
}
pub fn valid_glb(bytes: &[u8]) -> bool {
    if bytes.len() < 28
        || bytes.len() > 8 * 1024 * 1024
        || &bytes[..4] != b"glTF"
        || u32::from_le_bytes(bytes[4..8].try_into().unwrap()) != 2
        || u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize != bytes.len()
    {
        return false;
    }
    let size = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    if size > 2 * 1024 * 1024 || 20 + size > bytes.len() || &bytes[16..20] != b"JSON" {
        return false;
    }
    let Ok(doc) = serde_json::from_slice::<Value>(&bytes[20..20 + size]) else {
        return false;
    };
    for table in ["buffers", "images"] {
        let list = doc[table].as_array().cloned().unwrap_or_default();
        if list.len() > 128 {
            return false;
        }
        for item in list {
            if let Some(uri) = item["uri"].as_str() {
                if !uri.starts_with("data:image/png;base64,")
                    && !uri.starts_with("data:image/jpeg;base64,")
                {
                    return false;
                }
            }
        }
    }
    let meshes = doc["meshes"].as_array().cloned().unwrap_or_default();
    if meshes.len() > 128 {
        return false;
    }
    for a in doc["accessors"].as_array().into_iter().flatten() {
        if a["count"].as_u64().unwrap_or(u64::MAX) > 500_000 {
            return false;
        }
    }
    true
}
fn file(api: &Api, dir: &Path, url: &str, extension: &str) -> Result<PathBuf> {
    let path = dir.join(format!("{:x}.{extension}", Sha256::digest(url.as_bytes())));
    if path.is_file() {
        return Ok(path);
    }
    let mut bytes = api.bytes(url, 8 * 1024 * 1024)?;
    if extension == "png" {
        bytes = crate::images::normalize_png(bytes)?;
    }
    ensure!(
        if extension == "glb" {
            valid_glb(&bytes)
        } else {
            bytes.len() >= 33 && bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        },
        "Invalid appearance asset."
    );
    let temporary = path.with_extension("part");
    std::fs::write(&temporary, &bytes)?;
    std::fs::rename(&temporary, &path)?;
    Ok(path)
}
fn load(api: &Api, assets: &Path, dir: &Path, name: &str) -> Result<Appearance> {
    let encoded = url::form_urlencoded::byte_serialize(name.as_bytes()).collect::<String>();
    let v = api.json(
        reqwest::Method::GET,
        &format!("/api/avatar-profile?user={encoded}"),
        None,
    )?;
    let profile = &v["profile"];
    let mut result = Appearance::default();
    let face = profile["face"].as_str().unwrap_or("Smile");
    result.face = if face == "Smile" {
        Some(assets.join("face.png"))
    } else if face == "Frown" {
        Some(assets.join("frown.png"))
    } else {
        file(
            api,
            dir,
            &format!(
                "/api/faces/{}/image",
                url::form_urlencoded::byte_serialize(face.as_bytes()).collect::<String>()
            ),
            "png",
        )
        .ok()
    };
    for equipped in profile["equippedItems"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .take(64)
    {
        if ["2026-epikblox-visor", "cone", "cheez-hat", "teapot-hat"].contains(&equipped) {
            result.accessories.push(Accessory {
                file: assets.join("accessories").join(format!("{equipped}.glb")),
                builtin: equipped.into(),
                attach: 0,
                fit: Value::Null,
            });
            continue;
        }
        let Some(item) = v["items"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|i| i["_id"] == equipped)
        else {
            continue;
        };
        let path = format!(
            "/api/catalog/creations/{equipped}/{}",
            if item["kind"] == "accessory" {
                "model"
            } else {
                "image"
            }
        );
        match item["kind"].as_str().unwrap_or("") {
            "shirt" => result.shirt = Some(file(api, dir, &path, "png")?),
            "pants" => result.pants = Some(file(api, dir, &path, "png")?),
            "tshirt" => result.tshirt = Some(file(api, dir, &path, "png")?),
            "accessory" => {
                let attach = match item["attach"].as_str().unwrap_or("body") {
                    "head" => 0,
                    "body" => 1,
                    "rightarm" => 2,
                    "leftarm" => 3,
                    "rightleg" => 4,
                    "leftleg" => 5,
                    _ => 1,
                };
                result.accessories.push(Accessory {
                    file: file(api, dir, &path, "glb")?,
                    builtin: String::new(),
                    attach,
                    fit: item["fit"].clone(),
                });
            }
            _ => {}
        }
    }
    Ok(result)
}
impl Appearances {
    pub fn new(api: Api, assets: PathBuf, dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&dir);
        let (tx, jobs) = bounded::<Job>(64);
        let (replies, rx) = bounded(64);
        for _ in 0..2 {
            let api = api.clone();
            let assets = assets.clone();
            let dir = dir.clone();
            let jobs = jobs.clone();
            let replies = replies.clone();
            std::thread::spawn(move || {
                for job in jobs {
                    let value = load(&api, &assets, &dir, &job.name).map_err(|e| e.to_string());
                    if replies.send((job.key, value)).is_err() {
                        break;
                    }
                }
            });
        }
        Self {
            tx,
            rx,
            ready: HashMap::new(),
            pending: HashMap::new(),
            failed: HashMap::new(),
        }
    }
    pub fn get(&mut self, name: &str, revision: &str) -> Appearance {
        for (key, result) in self.rx.try_iter() {
            self.pending.remove(&key);
            match result {
                Ok(value) => {
                    self.ready.insert(key, value);
                }
                Err(_) => {
                    self.failed.insert(key, Instant::now());
                }
            }
        }
        let key = format!("{name}:{revision}");
        if let Some(value) = self.ready.get(&key) {
            return value.clone();
        }
        if !name.is_empty()
            && !self.pending.contains_key(&key)
            && self
                .failed
                .get(&key)
                .is_none_or(|t| t.elapsed() > Duration::from_secs(30))
            && self
                .tx
                .try_send(Job {
                    key: key.clone(),
                    name: name.into(),
                })
                .is_ok()
        {
            self.pending.insert(key, Instant::now());
        }
        if self.ready.len() > 128 {
            self.ready.clear();
        }
        Appearance::default()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn external_glb_assets_are_rejected() {
        let json = br#"{"buffers":[{"uri":"../../private.bin"}],"accessors":[]}"#;
        let mut b = b"glTF".to_vec();
        b.extend(2u32.to_le_bytes());
        b.extend(((json.len() + 20) as u32).to_le_bytes());
        b.extend((json.len() as u32).to_le_bytes());
        b.extend(b"JSON");
        b.extend(json);
        assert!(!valid_glb(&b));
        assert!(!valid_glb(b"bad"));
    }
}
