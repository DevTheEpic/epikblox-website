use crate::service::Api;
use crossbeam_channel::{Receiver, Sender, bounded};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    time::{Duration, Instant, SystemTime},
};

enum State {
    Loading,
    Ready(PathBuf),
    Failed(Instant),
}
struct Job {
    key: String,
    path: String,
    file: PathBuf,
}
pub struct Images {
    dir: PathBuf,
    states: HashMap<String, State>,
    tx: Sender<Job>,
    rx: Receiver<(String, Option<PathBuf>)>,
}
fn png(bytes: &[u8]) -> bool {
    if bytes.len() < 33 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" || &bytes[12..16] != b"IHDR" {
        return false;
    }
    let w = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
    let h = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
    (1..=2048).contains(&w) && (1..=2048).contains(&h)
}
pub(crate) fn normalize_png(bytes: Vec<u8>) -> anyhow::Result<Vec<u8>> {
    if png(&bytes) {
        return Ok(bytes);
    }
    let mut reader = image::ImageReader::new(std::io::Cursor::new(&bytes)).with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(2048);
    limits.max_image_height = Some(2048);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    let decoded = reader.decode()?;
    let mut output = std::io::Cursor::new(Vec::new());
    decoded.write_to(&mut output, image::ImageFormat::Png)?;
    Ok(output.into_inner())
}
impl Images {
    pub fn new(api: Api, dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(files) = std::fs::read_dir(&dir) {
            for entry in files.flatten() {
                if entry.file_name().to_string_lossy().ends_with(".png")
                    && entry
                        .metadata()
                        .ok()
                        .and_then(|m| m.modified().ok())
                        .is_some_and(|t| {
                            SystemTime::now().duration_since(t).unwrap_or_default()
                                > Duration::from_secs(86400)
                        })
                {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
        let (tx, rx) = bounded::<Job>(64);
        let (replies, out) = bounded(64);
        for _ in 0..3 {
            let api = api.clone();
            let rx = rx.clone();
            let replies = replies.clone();
            std::thread::spawn(move || {
                for job in rx {
                    let ready = api
                        .bytes(&job.path, 8 * 1024 * 1024)
                        .ok()
                        .and_then(|b| normalize_png(b).ok())
                        .and_then(|bytes| {
                            let temporary = job.file.with_extension("tmp");
                            std::fs::write(&temporary, bytes).ok()?;
                            if job.file.exists() {
                                let _ = std::fs::remove_file(&job.file);
                            }
                            std::fs::rename(&temporary, &job.file).ok()?;
                            Some(job.file)
                        });
                    if replies.send((job.key, ready)).is_err() {
                        break;
                    }
                }
            });
        }
        Self {
            dir,
            states: HashMap::new(),
            tx,
            rx: out,
        }
    }
    pub fn poll(&mut self) {
        for (key, file) in self.rx.try_iter() {
            self.states.insert(
                key,
                match file {
                    Some(p) => State::Ready(p),
                    None => State::Failed(Instant::now()),
                },
            );
        }
    }
    pub fn get(&mut self, path: &str, revision: &str) -> Option<PathBuf> {
        if !path.starts_with('/') || path.starts_with("//") || path.contains(['\\', '\n', '\r']) {
            return None;
        }
        let key = format!("{path}|{revision}");
        match self.states.get(&key) {
            Some(State::Ready(p)) => return Some(p.clone()),
            Some(State::Loading) => return None,
            Some(State::Failed(t)) if t.elapsed() < Duration::from_secs(30) => return None,
            _ => {}
        }
        if self.states.len() >= 512 {
            self.states.retain(|_, v| matches!(v, State::Loading));
        }
        let digest = format!("{:x}", Sha256::digest(key.as_bytes()));
        let file = self.dir.join(format!("{digest}.png"));
        if file
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .is_some_and(|t| {
                SystemTime::now().duration_since(t).unwrap_or_default() < Duration::from_secs(300)
            })
        {
            self.states.insert(key, State::Ready(file.clone()));
            return Some(file);
        }
        let job = Job {
            key: key.clone(),
            path: path.into(),
            file,
        };
        if self.tx.try_send(job).is_ok() {
            self.states.insert(key, State::Loading);
        }
        None
    }
    pub fn portrait(&mut self, name: &str, revision: &str, full: bool) -> Option<PathBuf> {
        let encoded = url::form_urlencoded::byte_serialize(name.as_bytes()).collect::<String>();
        self.get(
            &format!(
                "/api/avatar-image?user={encoded}{}&format=png",
                if full { "" } else { "&view=headshot" }
            ),
            revision,
        )
    }
    pub fn item(&mut self, id: &str, revision: &str) -> Option<PathBuf> {
        let id = url::form_urlencoded::byte_serialize(id.as_bytes()).collect::<String>();
        self.get(&format!("/api/avatar-image?item={id}&format=png"), revision)
    }
    pub fn local(assets: &Path, id: &str) -> PathBuf {
        assets.join("places").join(format!("{id}.png"))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_png_headers() {
        let mut p = vec![0; 33];
        p[..8].copy_from_slice(b"\x89PNG\r\n\x1a\n");
        p[12..16].copy_from_slice(b"IHDR");
        p[16..20].copy_from_slice(&512u32.to_be_bytes());
        p[20..24].copy_from_slice(&512u32.to_be_bytes());
        assert!(png(&p));
        p[20..24].copy_from_slice(&65536u32.to_be_bytes());
        assert!(!png(&p));
        assert!(!png(b"<svg></svg>"));
    }
    #[test]
    fn webp_faces_are_cached_as_png_without_stretching() {
        let source = image::DynamicImage::new_rgba8(12, 7);
        let mut webp = std::io::Cursor::new(Vec::new());
        source
            .write_to(&mut webp, image::ImageFormat::WebP)
            .unwrap();
        let normalized = normalize_png(webp.into_inner()).unwrap();
        let decoded = image::load_from_memory(&normalized).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (12, 7));
        assert!(png(&normalized));
        assert!(normalize_png(b"<svg></svg>".to_vec()).is_err());
    }
}
