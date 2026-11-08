//! CPU workers prepare immutable avatar assets. Only the owning render thread
//! publishes GPU resources, one image or mesh chunk between frames.
mod decode;
use crate::diagnostics::{asset_key, event, stage};
use crossbeam_channel::{Receiver, Sender, bounded};
use decode::{Decoded, Material, Pixels, Vertex};
use raylib_sys::{Model, Texture2D};
use std::{
    cell::{Cell, RefCell},
    ffi::{CStr, c_char, c_void},
    path::{Path, PathBuf},
    ptr::{NonNull, null_mut},
    time::{Duration, Instant},
};

const GPU_BUDGET: usize = 128 * 1024 * 1024;
const MAX_ENTRIES: usize = 256;
#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Image,
    Clothing,
    Model,
}
unsafe extern "C" {
    fn ep_gpu_texture(
        data: *const u8,
        w: i32,
        h: i32,
        levels: i32,
        apparel: i32,
        key: u64,
    ) -> Texture2D;
    fn ep_gpu_model_new(meshes: i32, materials: i32, images: i32) -> *mut c_void;
    fn ep_gpu_model_texture(
        model: *mut c_void,
        index: i32,
        data: *const u8,
        w: i32,
        h: i32,
        key: u64,
    ) -> i32;
    fn ep_gpu_model_mesh(
        model: *mut c_void,
        index: i32,
        material: i32,
        flags: i32,
        vertices: *const Vertex,
        count: i32,
        key: u64,
    ) -> i32;
    fn ep_gpu_model_finish(model: *mut c_void, materials: *const Material);
    fn ep_gpu_model_value(model: *mut c_void) -> *mut Model;
    fn ep_gpu_model_free(model: *mut c_void, context_ok: i32);
}
struct GpuModel {
    serial:u64,
    key: u64,
    ptr: NonNull<c_void>,
    bounds: [f32; 6],
}
impl Drop for GpuModel {
    fn drop(&mut self) {
        unsafe { ep_gpu_model_free(self.ptr.as_ptr(), i32::from(CONTEXT_OK.get())) }
    }
}
struct Texture(Texture2D);
impl Drop for Texture {
    fn drop(&mut self) {
        if CONTEXT_OK.get() {
            unsafe { raylib_sys::UnloadTexture(self.0) }
        }
    }
}
enum Resource {
    Texture(Texture),
    Model(GpuModel),
}
struct Entry {
    path: PathBuf,
    kind: Kind,
    id: u64,
    key: u64,
    used: u64,
    started: Instant,
    bytes: usize,
    failed: Option<Instant>,
    resource: Option<Resource>,
}
struct Job {
    id: u64,
    key: u64,
    path: PathBuf,
    kind: Kind,
}
struct Reply {
    id: u64,
    key: u64,
    asset: Option<Decoded>,
}
struct Upload {
    entry: u64,
    key: u64,
    asset: Decoded,
    model: Option<GpuModel>,
    image: usize,
    mesh: usize,
}
struct Pipeline {
    jobs: Sender<Job>,
    replies: Receiver<Reply>,
    next_id: u64,
    frame: u64,
    entries: Vec<Entry>,
    upload: Option<Upload>,
}
thread_local! {static CONTEXT_OK:Cell<bool>=const{Cell::new(true)};}
thread_local! {static PIPE:RefCell<Option<Pipeline>>=const{RefCell::new(None)};}
fn key_for(path: &Path) -> u64 {
    asset_key(path.file_name().and_then(|s| s.to_str()).unwrap_or(""))
}
fn empty_texture() -> Texture2D {
    Texture2D {
        id: 0,
        width: 0,
        height: 0,
        mipmaps: 0,
        format: 0,
    }
}
impl Pipeline {
    fn new(root: PathBuf) -> Self {
        let (jobs, rx) = bounded::<Job>(12);
        let (tx, replies) = bounded::<Reply>(1);
        let guides = std::sync::Arc::new(std::sync::OnceLock::new());
        for _ in 0..2 {
            let (rx, tx, root, guides) = (rx.clone(), tx.clone(), root.clone(), guides.clone());
            std::thread::spawn(move || {
                let guides = guides.get_or_init(|| decode::guides(&root));
                for job in rx {
                    event("avatar_decode_begin", job.key, job.id as i64);
                    let started = Instant::now();
                    // A malformed third-party model cannot terminate the worker.
                    let item =
                        std::panic::catch_unwind(|| decode::load(&job.path, job.kind, guides))
                            .ok()
                            .and_then(Result::ok);
                    event(
                        if item.is_some() {
                            "avatar_decode_done"
                        } else {
                            "avatar_decode_fail"
                        },
                        job.key,
                        started.elapsed().as_micros() as i64,
                    );
                    if tx
                        .send(Reply {
                            id: job.id,
                            key: job.key,
                            asset: item,
                        })
                        .is_err()
                    {
                        break;
                    }
                }
            });
        }
        Self {
            jobs,
            replies,
            next_id: 1,
            frame: 0,
            entries: Vec::new(),
            upload: None,
        }
    }
    fn oldest(&self, except: u64) -> Option<usize> {
        self.entries
            .iter()
            .enumerate()
            .filter(|(_, e)| {
                e.id != except
                    && e.used.saturating_add(2) < self.frame
                    && (e.resource.is_some() || e.failed.is_some())
            })
            .min_by_key(|(_, e)| e.used)
            .map(|(i, _)| i)
    }
    fn evict(&mut self, ix: usize) {
        let e = self.entries.swap_remove(ix);
        event("avatar_cache_evict", e.key, e.bytes as i64);
        drop(e);
    }
    fn lookup(&mut self, path: &Path, kind: Kind) -> Option<&Resource> {
        let old = self
            .entries
            .iter()
            .position(|e| e.kind == kind && e.path == path);
        if let Some(i) = old {
            let e = &mut self.entries[i];
            e.used = self.frame;
            if !e
                .failed
                .is_some_and(|f| f.elapsed() >= Duration::from_secs(30))
            {
                return self.entries[i].resource.as_ref();
            }
        } else if self.entries.len() >= MAX_ENTRIES {
            self.evict(self.oldest(0)?);
        }
        let id = self.next_id;
        let key = key_for(path);
        let path = path.to_owned();
        self.jobs
            .try_send(Job {
                id,
                key,
                kind,
                path: path.clone(),
            })
            .ok()?;
        self.next_id = self.next_id.wrapping_add(1).max(1);
        let entry = Entry {
            id,
            key,
            kind,
            path,
            bytes: 0,
            resource: None,
            failed: None,
            used: self.frame,
            started: Instant::now(),
        };
        if let Some(i) = old {
            self.entries[i] = entry;
        } else {
            self.entries.push(entry);
        }
        event("avatar_decode_queue", key, id as i64);
        None
    }
    fn fail(&mut self, id: u64, key: u64) {
        if let Some(e) = self.entries.iter_mut().find(|e| e.id == id) {
            e.failed = Some(Instant::now());
            e.bytes = 0;
        }
        event("avatar_item_failed", key, id as i64);
    }
    fn accept(&mut self, reply: Reply) {
        if !self.entries.iter().any(|e| e.id == reply.id) {
            return;
        }
        let Some(asset) = reply.asset else {
            self.fail(reply.id, reply.key);
            return;
        };
        while self.entries.iter().map(|e| e.bytes).sum::<usize>() + asset.bytes() > GPU_BUDGET {
            let Some(i) = self.oldest(reply.id) else {
                self.fail(reply.id, reply.key);
                return;
            };
            self.evict(i);
        }
        if let Some(e) = self.entries.iter_mut().find(|e| e.id == reply.id) {
            e.bytes = asset.bytes();
        }
        let model = if let Decoded::Model(m) = &asset {
            let ptr = NonNull::new(unsafe {
                ep_gpu_model_new(
                    m.meshes.len() as i32,
                    m.materials.len() as i32,
                    m.images.len() as i32,
                )
            });
            let Some(ptr) = ptr else {
                self.fail(reply.id, reply.key);
                return;
            };
            Some(GpuModel {
                serial:reply.id,
                key: reply.key,
                ptr,
                bounds: m.bounds,
            })
        } else {
            None
        };
        self.upload = Some(Upload {
            entry: reply.id,
            key: reply.key,
            asset,
            model,
            image: 0,
            mesh: 0,
        });
    }
    fn pump(&mut self) {
        self.frame = self.frame.saturating_add(1);
        if self.upload.is_none() {
            if let Ok(item) = self.replies.try_recv() {
                self.accept(item);
            }
        }
        let Some(mut u) = self.upload.take() else {
            return;
        };
        let started = Instant::now();
        let resource = match &u.asset {
            Decoded::Image(Pixels {
                bytes,
                width,
                height,
                levels,
            }) => {
                stage(7);
                event("avatar_texture_begin", u.key, bytes.len() as i64);
                let tex = unsafe {
                    ep_gpu_texture(
                        bytes.as_ptr(),
                        *width as i32,
                        *height as i32,
                        *levels,
                        1,
                        u.key,
                    )
                };
                event(
                    "avatar_texture_end",
                    u.key,
                    started.elapsed().as_micros() as i64,
                );
                stage(crate::diagnostics::DRAW);
                (tex.id != 0).then(|| Resource::Texture(Texture(tex)))
            }
            Decoded::Model(m) => {
                let ptr = u.model.as_ref().expect("model upload").ptr.as_ptr();
                let ok = if let Some(p) = m.images.get(u.image) {
                    stage(7);
                    event("avatar_texture_begin", u.key, p.bytes.len() as i64);
                    let ok = unsafe {
                        ep_gpu_model_texture(
                            ptr,
                            u.image as i32,
                            p.bytes.as_ptr(),
                            p.width as i32,
                            p.height as i32,
                            u.key,
                        )
                    } != 0;
                    event(
                        "avatar_texture_end",
                        u.key,
                        started.elapsed().as_micros() as i64,
                    );
                    u.image += 1;
                    ok
                } else if let Some(mesh) = m.meshes.get(u.mesh) {
                    stage(8);
                    event("avatar_mesh_begin", u.key, mesh.vertices.len() as i64);
                    let ok = unsafe {
                        ep_gpu_model_mesh(
                            ptr,
                            u.mesh as i32,
                            mesh.material as i32,
                            mesh.flags,
                            mesh.vertices.as_ptr(),
                            mesh.vertices.len() as i32,
                            u.key,
                        )
                    } != 0;
                    event(
                        "avatar_mesh_end",
                        u.key,
                        started.elapsed().as_micros() as i64,
                    );
                    u.mesh += 1;
                    ok
                } else {
                    true
                };
                stage(crate::diagnostics::DRAW);
                if !ok {
                    None
                } else if u.image < m.images.len() || u.mesh < m.meshes.len() {
                    self.upload = Some(u);
                    return;
                } else {
                    unsafe { ep_gpu_model_finish(ptr, m.materials.as_ptr()) };
                    u.model.take().map(Resource::Model)
                }
            }
        };
        if let Some(r) = resource {
            if let Some(e) = self.entries.iter_mut().find(|e| e.id == u.entry) {
                e.resource = Some(r);
                event("avatar_gpu_ready", u.key, u.entry as i64);
            }
        } else {
            self.fail(u.entry, u.key);
        }
    }
}
fn with_path<T>(s: *const c_char, f: impl FnOnce(&Path, &mut Pipeline) -> T) -> Option<T> {
    if s.is_null() {
        return None;
    }
    let s = unsafe { CStr::from_ptr(s) }.to_str().ok()?;
    if s.is_empty() {
        return None;
    }
    PIPE.with_borrow_mut(|p| p.as_mut().map(|p| f(Path::new(s), p)))
}

#[unsafe(no_mangle)]
extern "C" fn ep_avatar_assets_init(s: *const c_char) {
    if s.is_null() {
        return;
    }
    if let Ok(root) = unsafe { CStr::from_ptr(s) }.to_str() {
        CONTEXT_OK.set(true);
        PIPE.set(Some(Pipeline::new(root.into())));
    }
}
#[unsafe(no_mangle)]
extern "C" fn ep_avatar_assets_close() {
    PIPE.set(None);
}
#[unsafe(no_mangle)]
extern "C" fn ep_avatar_abandon_context() {
    CONTEXT_OK.set(false);
    PIPE.set(None);
}
#[unsafe(no_mangle)]
extern "C" fn ep_avatar_upload_frame() {
    PIPE.with_borrow_mut(|p| {
        if let Some(p) = p {
            p.pump()
        }
    });
}
#[unsafe(no_mangle)]
extern "C" fn ep_avatar_cached_texture(s: *const c_char, apparel: i32) -> Texture2D {
    with_path(s, |path, p| {
        match p.lookup(
            path,
            if apparel != 0 {
                Kind::Clothing
            } else {
                Kind::Image
            },
        ) {
            Some(Resource::Texture(t)) => t.0,
            _ => empty_texture(),
        }
    })
    .unwrap_or_else(empty_texture)
}
#[unsafe(no_mangle)]
extern "C" fn ep_avatar_cached_model(s: *const c_char, key: *mut u64,serial:*mut u64) -> *mut Model {
    with_path(s, |path, p| match p.lookup(path, Kind::Model) {
        Some(Resource::Model(m)) => unsafe {
            if !key.is_null() {
                *key = m.key;
            }
            *serial=m.serial;
            ep_gpu_model_value(m.ptr.as_ptr())
        },
        _ => null_mut(),
    })
    .unwrap_or(null_mut())
}
// A previous shadow pose holds a serial, never a borrowed GPU handle. Asset
// eviction invalidates the serial and the next shadow pass skips it.
#[unsafe(no_mangle)]
extern "C" fn ep_avatar_resident_model(serial:u64)->*mut Model{
    PIPE.with_borrow(|pipe|{
        let model=pipe.as_ref().and_then(|p|p.entries.iter().find(|e|e.id==serial)).and_then(|e|e.resource.as_ref());
        if let Some(Resource::Model(m))=model {unsafe {ep_gpu_model_value(m.ptr.as_ptr())}}else{std::ptr::null_mut()}
    })
}
#[unsafe(no_mangle)]
extern "C" fn ep_avatar_cached_bounds(s: *const c_char, lo: *mut f32, hi: *mut f32) -> i32 {
    with_path(s, |path, p| match p.lookup(path, Kind::Model) {
        Some(Resource::Model(m)) => {
            unsafe {
                std::ptr::copy_nonoverlapping(m.bounds.as_ptr(), lo, 3);
                std::ptr::copy_nonoverlapping(m.bounds[3..].as_ptr(), hi, 3)
            };
            1
        }
        _ => 0,
    })
    .unwrap_or(0)
}

fn in_outfit(entry: &Entry, look: &crate::appearance::Appearance) -> bool {
    [
        look.face.as_ref(),
        look.shirt.as_ref(),
        look.pants.as_ref(),
        look.tshirt.as_ref(),
    ]
    .into_iter()
    .flatten()
    .any(|p| p == &entry.path)
        || look.accessories.iter().any(|a| a.file == entry.path)
}
pub(crate) fn notice(
    look: &crate::appearance::Appearance,
) -> Option<crate::appearance::OutfitNotice> {
    use crate::appearance::OutfitNotice;
    PIPE.with_borrow(|p| {
        let p = p.as_ref()?;
        let mut slow = false;
        for e in &p.entries {
            if e.resource.is_some() || !in_outfit(e, look) {
                continue;
            }
            if e.failed.is_some() {
                return Some(OutfitNotice::Partial);
            }
            slow |= e.started.elapsed() >= Duration::from_secs(4);
        }
        slow.then_some(OutfitNotice::Loading)
    })
}
pub(crate) fn retry(look: &crate::appearance::Appearance) {
    PIPE.with_borrow_mut(|p| {
        if let Some(p) = p {
            p.entries
                .retain(|e| e.failed.is_none() || !in_outfit(e, look));
        }
    });
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::io::Write;
    #[test]
    fn a_blocked_asset_read_does_not_block_the_render_thread_or_other_frame_pumps() {
        let dir = std::env::temp_dir().join(format!("epik-slow-asset-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        let pipe = dir.join("delayed.glb");
        assert!(
            std::process::Command::new("mkfifo")
                .arg(&pipe)
                .status()
                .unwrap()
                .success()
        );
        let (reading, entered) = bounded(1);
        let (resume, released) = bounded(1);
        let writer = std::thread::spawn({
            let pipe = pipe.clone();
            move || {
                let mut file = std::fs::OpenOptions::new().write(true).open(pipe).unwrap();
                reading.send(()).unwrap();
                // A synchronous regression unblocks after the deadline and fails
                // this assertion instead of permanently hanging the test suite.
                let resumed = released.recv_timeout(Duration::from_secs(3)).is_ok();
                file.write_all(b"invalid model").unwrap();
                resumed
            }
        });
        let mut pipeline = Pipeline::new(dir.clone());
        assert!(pipeline.lookup(&pipe, Kind::Model).is_none());
        entered.recv_timeout(Duration::from_secs(3)).unwrap();
        for _ in 0..120 {
            assert!(pipeline.lookup(&pipe, Kind::Model).is_none());
            pipeline.pump();
        }
        assert_eq!(
            pipeline.entries.len(),
            1,
            "Frames must not enqueue a duplicate read"
        );
        let _ = resume.send(());
        assert!(
            writer.join().unwrap(),
            "Foreground frame pumps were blocked on asset IO"
        );
        let fail = pipeline
            .replies
            .recv_timeout(Duration::from_secs(3))
            .unwrap();
        assert!(fail.asset.is_none());
        pipeline.accept(fail);
        assert!(pipeline.entries[0].failed.is_some());
        let id = pipeline.entries[0].id;
        assert!(pipeline.lookup(&pipe, Kind::Model).is_none());
        assert_eq!(id, pipeline.entries[0].id, "A failed asset must back off");
        drop(pipeline);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
