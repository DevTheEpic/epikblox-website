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
    progressive: bool,
    key: String,
    name: String,
}
struct LoadedAppearance {
    finished: bool,
    value: Appearance,
    incomplete: bool,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OutfitNotice {
    Loading,
    Partial,
    Failed,
}
impl OutfitNotice {
    pub fn label(self) -> &'static str {
        match self {
            Self::Loading => "Your outfit is still loading…",
            Self::Partial => "Part of your outfit couldn't load.",
            Self::Failed => "Your outfit couldn't load.",
        }
    }
}

pub struct Appearances {
    tx: Sender<Job>,
    rx: Receiver<(String, Result<LoadedAppearance, String>)>,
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
                let embedded=match table {
                    "images"=>uri.starts_with("data:image/png;base64,") || uri.starts_with("data:image/jpeg;base64,"),
                    _=>uri.starts_with("data:application/octet-stream;base64,") || uri.starts_with("data:application/gltf-buffer;base64,"),
                };
                if !embedded {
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
fn valid_asset(bytes: &[u8], extension: &str) -> bool {
    if extension == "glb" { return valid_glb(bytes); }
    if bytes.len() < 33 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") { return false; }
    let mut reader = image::ImageReader::with_format(std::io::Cursor::new(bytes), image::ImageFormat::Png);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(2048);
    limits.max_image_height = Some(2048);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    reader.decode().is_ok()
}
fn file(api: &Api, dir: &Path, url: &str, extension: &str) -> Result<PathBuf> {
    let path = dir.join(format!("{:x}.{extension}", Sha256::digest(url.as_bytes())));
    let key = crate::diagnostics::asset_key(path.file_name().and_then(|s| s.to_str()).unwrap_or(""));
    if let Ok(meta) = path.metadata() {
        if meta.len() <= 8*1024*1024 && std::fs::read(&path).is_ok_and(|bytes| valid_asset(&bytes, extension)) {
            crate::diagnostics::event("avatar_disk_hit",key,meta.len() as i64);
            return Ok(path);
        }
        // Recover from truncated caches left by an interrupted install or an older client.
        if let Err(error) = std::fs::remove_file(&path) {
            if error.kind() != std::io::ErrorKind::NotFound { return Err(error.into()); }
        }
    }
    crate::diagnostics::event("avatar_http_begin",key,0);
    let start=Instant::now();
    let fetched=api.asset_bytes(url,8*1024*1024,|status|crate::diagnostics::event("avatar_http_status",key,i64::from(status)));
    crate::diagnostics::event(if fetched.is_ok() {"avatar_http_done"} else {"avatar_http_fail"},key,start.elapsed().as_micros() as i64);
    let mut bytes=fetched?;
    crate::diagnostics::event("avatar_http_bytes",key,bytes.len() as i64);
    if extension == "png" {
        bytes = crate::images::normalize_png(bytes)?;
    }
    ensure!(valid_asset(&bytes, extension), "Invalid appearance asset.");
    // Different players can request the same texture concurrently.
    let temporary = path.with_extension(format!("{}.part", uuid::Uuid::new_v4()));
    std::fs::write(&temporary, &bytes)?;
    if let Err(error) = std::fs::rename(&temporary, &path) {
        let _ = std::fs::remove_file(&temporary);
        if !path.is_file() {
            return Err(error.into());
        }
    }
    Ok(path)
}
fn load(api: &Api, assets: &Path, dir: &Path, name: &str, mut progress: impl FnMut(&Appearance)) -> Result<LoadedAppearance> {
    let encoded = url::form_urlencoded::byte_serialize(name.as_bytes()).collect::<String>();
    crate::diagnostics::event("avatar_profile_begin",0,0);
    let started=Instant::now();
    let result = api.json(
        reqwest::Method::GET,
        &format!("/api/avatar-profile?user={encoded}"),
        None,
    );
    crate::diagnostics::event(if result.is_ok() {"avatar_profile_done"} else {"avatar_profile_fail"},0,started.elapsed().as_micros() as i64);
    let v=result?;
    let profile = &v["profile"];
    let mut result = Appearance::default();
    let mut incomplete = false;
    let mut asset = |url: &str, extension: &str| match file(api, dir, url, extension) {
        Ok(path) => Some(path),
        Err(_) => {
            incomplete = true;
            None
        }
    };
    let face = profile["face"].as_str().unwrap_or("Smile");
    result.face = Some(assets.join(if face == "Frown" { "frown.png" } else { "face.png" }));
    let mut equipped_items: Vec<_> = profile["equippedItems"].as_array().into_iter()
        .flatten().filter_map(Value::as_str).take(64).collect();
    let items = v["items"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    // Show bundled gear first, then clothes, before waiting on downloaded models.
    equipped_items.sort_by_key(|id| match items.iter().find(|item| item["_id"] == *id) {
        None => 0,
        Some(item) if item["kind"] == "accessory" => 2,
        Some(_) => 1,
    });
    for equipped in equipped_items {
        if ["2026-epikblox-visor", "cone", "cheez-hat", "teapot-hat"].contains(&equipped) {
            result.accessories.push(Accessory {
                file: assets.join("accessories").join(format!("{equipped}.glb")),
                builtin: equipped.into(),
                attach: 0,
                fit: Value::Null,
            });
            progress(&result);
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
            "shirt" => result.shirt = asset(&path, "png"),
            "pants" => result.pants = asset(&path, "png"),
            "tshirt" => result.tshirt = asset(&path, "png"),
            "accessory" => {
                let Some(file) = asset(&path, "glb") else {
                    continue;
                };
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
                    file,
                    builtin: String::new(),
                    attach,
                    fit: item["fit"].clone(),
                });
            }
            _ => {}
        }
        progress(&result);
    }
    if face != "Smile" && face != "Frown" {
        let encoded_face = url::form_urlencoded::byte_serialize(face.as_bytes()).collect::<String>();
        if let Some(custom) = asset(&format!("/api/faces/{encoded_face}/image"), "png") { result.face = Some(custom); }
    }
    Ok(LoadedAppearance {
        finished: true,
        value: result,
        incomplete,
    })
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
                    let value = load(&api, &assets, &dir, &job.name, |value| {
                        if job.progressive {
                            let update = LoadedAppearance { finished: false, value: value.clone(), incomplete: false };
                            let _ = replies.try_send((job.key.clone(), Ok(update)));
                        }
                    }).map_err(|e| e.to_string());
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
    pub fn notice(&self, key: &str, now: Instant) -> Option<OutfitNotice> {
        #[cfg(feature="native")]
        if let Some(notice)=self.ready.get(key).and_then(crate::avatar_assets::notice) {return Some(notice);}
        if let Some(start) = self.pending.get(key) {
            return (now.saturating_duration_since(*start) >= Duration::from_secs(4))
                .then_some(OutfitNotice::Loading);
        }
        self.failed.get(key).map(|_| {
            if self.ready.contains_key(key) { OutfitNotice::Partial } else { OutfitNotice::Failed }
        })
    }
    pub fn retry(&mut self, key: &str) {
        #[cfg(feature="native")]
        if let Some(look)=self.ready.get(key){crate::avatar_assets::retry(look);}
        if !self.pending.contains_key(key) {
            if let Some(failure) = self.failed.get_mut(key) {
                if let Some(expired) = Instant::now().checked_sub(Duration::from_secs(31)) {
                    *failure = expired;
                }
            }
        }
    }
    pub fn get(&mut self, name: &str, revision: &str) -> Appearance {
        for (key, result) in self.rx.try_iter() {
            if let Ok(update) = &result {
                if !update.finished {
                    self.ready.insert(key, update.value.clone());
                    continue;
                }
            }
            self.pending.remove(&key);
            match result {
                Ok(value) => {
                    if value.incomplete {
                        self.failed.insert(key.clone(), Instant::now());
                    } else {
                        self.failed.remove(&key);
                    }
                    self.ready.insert(key, value.value);
                }
                Err(_) => {
                    self.failed.insert(key, Instant::now());
                }
            }
        }
        let key = format!("{name}:{revision}");
        if !name.is_empty()
            && (!self.ready.contains_key(&key) || self.failed.contains_key(&key))
            && !self.pending.contains_key(&key)
            && self
                .failed
                .get(&key)
                .is_none_or(|t| t.elapsed() > Duration::from_secs(30))
            && self
                .tx
                .try_send(Job {
                    progressive: !self.ready.contains_key(&key),
                    key: key.clone(),
                    name: name.into(),
                })
                .is_ok()
        {
            self.pending.insert(key.clone(), Instant::now());
        }
        if let Some(value) = self.ready.get(&key) {
            return value.clone();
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
    fn a_missing_accessory_keeps_valid_clothes_and_retries_without_hiding_them() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(
            1,
            1,
            image::Rgba([255, 20, 20, 255]),
        ))
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
        let png = png.into_inner();
        let server = std::thread::spawn(move || {
            for _ in 0..4 {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let mut request = vec![];
                while request.len() < 8192 && !request.ends_with(b"\r\n\r\n") {
                    let mut byte = [0u8];
                    socket.read_exact(&mut byte).unwrap();
                    request.push(byte[0]);
                }
                let request = String::from_utf8(request).unwrap();
                let path = request.split_whitespace().nth(1).unwrap();
                let (status, kind, bytes) = if path.starts_with("/api/avatar-profile?") {
                    ("200 OK", "application/json", serde_json::to_vec(&serde_json::json!({
                        "profile":{"face":"Smile","equippedItems":["missing-accessory","shirt","pants","2026-epikblox-visor"]},
                        "items":[{"_id":"missing-accessory","kind":"accessory"},{"_id":"shirt","kind":"shirt"},{"_id":"pants","kind":"pants"}]
                    })).unwrap())
                } else if path.ends_with("/missing-accessory/model") {
                    ("404 Not Found", "application/json", b"{}".to_vec())
                } else {
                    assert!(path.ends_with("/shirt/image") || path.ends_with("/pants/image"));
                    ("200 OK", "image/png", png.clone())
                };
                write!(socket,"HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",bytes.len()).unwrap();
                socket.write_all(&bytes).unwrap();
            }
        });
        let directory =
            std::env::temp_dir().join(format!("epik-appearance-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&directory).unwrap();
        let corrupt = directory.join(format!("{:x}.png", Sha256::digest(b"/api/catalog/creations/shirt/image")));
        std::fs::write(&corrupt, b"damaged").unwrap();
        let mut progress = Vec::new();
        let loaded = load(
            &Api::at(&origin).unwrap(),
            &directory,
            &directory,
            "OutfitUser",
            |appearance| progress.push((appearance.accessories.len(), appearance.shirt.is_some())),
        )
        .unwrap();
        server.join().unwrap();
        assert_eq!(progress.first(),Some(&(1,false)), "Bundled gear should appear before the downloads");
        assert!(valid_asset(&std::fs::read(corrupt).unwrap(), "png"));
        assert!(loaded.incomplete);
        assert!(loaded.value.shirt.as_ref().unwrap().is_file());
        assert!(loaded.value.pants.as_ref().unwrap().is_file());
        assert_eq!(loaded.value.accessories.len(), 1);
        assert_eq!(loaded.value.accessories[0].builtin, "2026-epikblox-visor");
        let (tx, jobs) = bounded(1);
        let (replies, rx) = bounded(1);
        let mut appearances = Appearances {
            tx,
            rx,
            ready: HashMap::new(),
            pending: HashMap::new(),
            failed: HashMap::new(),
        };
        replies.send(("OutfitUser:r1".into(), Ok(loaded))).unwrap();
        assert!(appearances.get("OutfitUser", "r1").shirt.is_some());
        assert!(jobs.is_empty(), "A partial outfit retried every frame.");
        assert_eq!(appearances.notice("OutfitUser:r1", Instant::now()), Some(OutfitNotice::Partial));
        appearances.retry("OutfitUser:r1");
        assert!(appearances.get("OutfitUser", "r1").shirt.is_some());
        assert_eq!(jobs.try_recv().unwrap().name, "OutfitUser");
        assert_eq!(appearances.notice("OutfitUser:r1", Instant::now()), None);
        assert_eq!(appearances.notice("OutfitUser:r1", Instant::now() + Duration::from_secs(5)), Some(OutfitNotice::Loading));
        std::fs::remove_dir_all(directory).unwrap();
    }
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
