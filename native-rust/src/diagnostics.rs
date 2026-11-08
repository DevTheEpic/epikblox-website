//! A session recorder shared by the player and Studio. No file IO or waits
//! occur in the render, asset, network or audio callbacks.
use crossbeam_channel::{Receiver, Sender, bounded};
use serde_json::{Value, json};
use std::{
    ffi::{CStr, c_char},
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{
        Arc, OnceLock,
        atomic::{AtomicBool, AtomicI32, AtomicU64, Ordering::Relaxed},
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

pub const POLL: i32 = 2;
pub const MESSAGES: i32 = 3;
pub const SIMULATION: i32 = 4;
pub const DRAW: i32 = 5;
pub const CAPTURE: i32 = 11;
pub const LOADING: i32 = 12;
pub(crate) const CLOSE: i32 = 13;
pub(crate) const NATIVE_SHUTDOWN: i32 = 14;
#[cfg(windows)]
pub(crate) const BROWSER_SHUTDOWN: i32 = 15;
const PRESENTED: i32 = 10;
const STAGES: &[&str] = &[
    "startup",
    "context",
    "poll",
    "messages",
    "simulation",
    "draw",
    "world",
    "gpu_texture",
    "gpu_mesh",
    "present",
    "presented",
    "capture",
    "loading",
    "close",
    "native_shutdown",
    "browser_shutdown",
];
const SPACES: &[&str] = &["lobby", "editor", "studio_play", "player", "offline"];
/// A committed build can identify itself even when two archives use the same product version.
pub fn capture_commit() -> Option<&'static str> {
    option_env!("EPIK_CAPTURE_COMMIT").filter(|id| {
        id.len() == 40 && id.bytes().all(|b| b.is_ascii_hexdigit())
    })
}

#[cfg(feature = "native")]
pub fn label_capture_window(studio: bool) {
    if std::env::var_os("EPIK_CAPTURE_WINDOW_TITLE").is_none() { return; }
    if let Some(id) = capture_commit() {
        let app = if studio { "EpikBlox Studio" } else { "EpikBlox" };
        // raylib keeps this pointer in CORE.Window.title even after GLFW copies
        // the text into the native window. Keep it alive for the process lifetime.
        static TITLE: std::sync::OnceLock<std::ffi::CString> = std::sync::OnceLock::new();
        let title = TITLE.get_or_init(|| {
            std::ffi::CString::new(format!("{app} [Frame Capture {}]", &id[..12])).unwrap()
        });
        unsafe { raylib_sys::SetWindowTitle(title.as_ptr()) };
    }
}

fn running_binary_hash() -> io::Result<String> {
    use sha2::{Digest, Sha256};
    let mut file = File::open(std::env::current_exe()?)?;
    let mut digest = Sha256::new();
    io::copy(&mut file, &mut digest)?;
    Ok(format!("{:x}", digest.finalize()))
}

const LIMIT: u64 = 512 * 1024;
const SLOTS: usize = 8;
const HEARTBEAT: Duration = Duration::from_secs(2);
const STALL: Duration = Duration::from_secs(3);

static ACTIVE: OnceLock<Arc<Probe>> = OnceLock::new();

struct Probe {
    start: Instant,
    tx: Sender<Value>,
    stop: AtomicBool,
    stage: AtomicI32,
    space: AtomicI32,
    frame: AtomicU64,
    presented: AtomicU64,
    last_frame: AtomicU64,
    last_gpu_frame: AtomicU64,
    draw_asset: AtomicU64,
    last_present_ms: AtomicU64,
    input: AtomicU64,
    active_input: AtomicU64,
    simulated: AtomicU64,
    moved: AtomicU64,
    mix: AtomicU64,
    signal: AtomicU64,
    world: AtomicU64,
    dropped: AtomicU64,
    minimized: AtomicBool,
    focused: AtomicBool,
    width: AtomicI32,
    height: AtomicI32,
}

impl Probe {
    fn new(tx: Sender<Value>) -> Self {
        Self {
            start: Instant::now(),
            tx,
            stop: false.into(),
            stage: 0.into(),
            space: 0.into(),
            frame: 0.into(),
            presented: 0.into(),
            last_frame: 0.into(),
            last_gpu_frame: 0.into(),
            draw_asset: 0.into(),
            last_present_ms: 0.into(),
            input: 0.into(),
            active_input: 0.into(),
            simulated: 0.into(),
            moved: 0.into(),
            mix: 0.into(),
            signal: 0.into(),
            world: 0.into(),
            dropped: 0.into(),
            minimized: false.into(),
            focused: false.into(),
            width: 0.into(),
            height: 0.into(),
        }
    }
    fn ms(&self) -> u64 {
        self.start.elapsed().as_millis() as u64
    }
    fn emit(&self, mut row: Value) {
        if self.stop.load(Relaxed) {
            return;
        }
        row["ms"] = Value::from(self.ms());
        if self.tx.try_send(row).is_err() {
            self.dropped.fetch_add(1, Relaxed);
        }
    }
    fn mark_stage(&self, stage: i32) {
        if stage == PRESENTED {
            self.last_frame.store(self.frame.load(Relaxed), Relaxed);
            self.last_present_ms.store(self.ms(), Relaxed);
            self.presented.fetch_add(1, Relaxed);
        }
        self.stage.store(stage, Relaxed);
    }
    fn snapshot(&self, kind: &str) -> Value {
        let now = self.ms();
        json!({"kind":kind,"ms":now,"stage":STAGES.get(self.stage.load(Relaxed) as usize).unwrap_or(&"unknown"),
            "scene":SPACES.get(self.space.load(Relaxed) as usize).unwrap_or(&"unknown"),
            "frame":self.frame.load(Relaxed),"last_presented_frame":self.last_frame.load(Relaxed),"last_gpu_fence_frame":self.last_gpu_frame.load(Relaxed),
            "active_draw_asset":format!("{:016x}",self.draw_asset.load(Relaxed)),
            "last_present_age_ms":now.saturating_sub(self.last_present_ms.load(Relaxed)),
            "present_returns":self.presented.load(Relaxed),"input_polls":self.input.load(Relaxed),
            "active_input":self.active_input.load(Relaxed),"sim_ticks":self.simulated.load(Relaxed),
            "moving_ticks":self.moved.load(Relaxed),"audio_mixed_frames":self.mix.load(Relaxed),
            "audio_signal_callbacks":self.signal.load(Relaxed),"world_packets":self.world.load(Relaxed),
            "dropped":self.dropped.load(Relaxed),"minimized":self.minimized.load(Relaxed),
            "focused":self.focused.load(Relaxed),"window":[self.width.load(Relaxed),self.height.load(Relaxed)]})
    }
}

// Slot locks are separate from the logs so a user can copy a running session's
// log. A process exit releases its kernel lock, even after a crash. When a
// player and Studio share a profile, neither can rotate the other's live log.
fn create_log(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.create(true).truncate(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}

fn lock_slot(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.create(true).write(true).truncate(false);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(0);
    }
    let lock = options.open(path)?;
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        unsafe extern "C" {
            fn flock(fd: i32, operation: i32) -> i32;
        }
        // POSIX platforms supported by the client use LOCK_EX=2, LOCK_NB=4.
        if unsafe { flock(lock.as_raw_fd(), 2 | 4) } != 0 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(lock)
}
struct Log {
    path: PathBuf,
    previous: PathBuf,
    file: Option<File>,
    _lock: File,
    bytes: u64,
    limit: u64,
    header: Value,
    segment: u32,
}
impl Log {
    fn open(dir: &Path, studio: bool, limit: u64) -> io::Result<Self> {
        let mut directories = fs::DirBuilder::new();
        directories.recursive(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            directories.mode(0o700);
        }
        directories.create(dir)?;
        let role = if studio { "Studio" } else { "Player" };
        let mut slots: Vec<_> = (1..=SLOTS)
            .map(|n| dir.join(format!("{role}-{n:02}.log")))
            .collect();
        slots.sort_by_key(|p| {
            fs::metadata(p)
                .and_then(|m| m.modified())
                .unwrap_or(UNIX_EPOCH)
        });
        for path in slots {
            let Ok(lock) = lock_slot(&path.with_extension("lock")) else {
                continue;
            };
            let previous = path.with_extension("previous.log");
            let file = create_log(&path)?;
            match fs::remove_file(&previous) {
                Ok(()) => {}
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                Err(e) => return Err(e),
            }
            let started = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64;
            let header = json!({"kind":"session","format":1,"run":uuid::Uuid::new_v4().to_string(),
                "utc_unix_ms":started,"app":role,"version":env!("CARGO_PKG_VERSION"),"os":std::env::consts::OS,
                "arch":std::env::consts::ARCH,"pid":std::process::id(),"segment":0,"capture_commit":capture_commit()});
            let mut log = Self {
                path,
                previous,
                file: Some(file),
                _lock: lock,
                bytes: 0,
                limit,
                header,
                segment: 0,
            };
            log.raw(&format!("{}\n", log.header))?;
            return Ok(log);
        }
        Err(io::Error::other("No diagnostic slot available"))
    }
    fn raw(&mut self, line: &str) -> io::Result<()> {
        self.file
            .as_mut()
            .ok_or_else(|| io::Error::other("Diagnostic log closed"))?
            .write_all(line.as_bytes())?;
        self.bytes += line.len() as u64;
        Ok(())
    }
    fn record(&mut self, row: Value) -> io::Result<()> {
        if row["kind"] == "gpu" {
            self.header["gpu"] =
                json!({"vendor":row["vendor"],"renderer":row["renderer"],"version":row["version"]});
        }
        let line = format!("{row}\n");
        if self.bytes + line.len() as u64 > self.limit {
            drop(self.file.take());
            fs::rename(&self.path, &self.previous)?;
            self.file = Some(create_log(&self.path)?);
            self.bytes = 0;
            self.segment += 1;
            self.header["segment"] = Value::from(self.segment);
            self.raw(&format!("{}\n", self.header))?;
        }
        self.raw(&line)
    }
    fn sync(&self) {
        if let Some(f) = &self.file {
            let _ = f.sync_data();
        }
    }
}

fn writer(
    p: Arc<Probe>,
    rx: Receiver<Value>,
    mut log: Log,
    heartbeat: Duration,
    stall: Duration,
) -> io::Result<()> {
    let mut last = Instant::now();
    let mut stalled = false;
    let mut quota = 0;
    loop {
        let mut events = rx
            .recv_timeout(heartbeat.min(Duration::from_millis(150)))
            .ok()
            .into_iter()
            .chain(rx.try_iter())
            .take(128);
        for row in &mut events {
            if quota < 128 {
                log.record(row)?;
                quota += 1;
            } else {
                p.dropped.fetch_add(1, Relaxed);
            }
        }
        let stopping = p.stop.load(Relaxed);
        let now = p.ms();
        let stuck = !p.minimized.load(Relaxed)
            && now.saturating_sub(p.last_present_ms.load(Relaxed)) >= stall.as_millis() as u64;
        if stuck != stalled {
            log.record(p.snapshot(if stuck {
                "stall"
            } else if p.minimized.load(Relaxed) {
                "suspended"
            } else {
                "recovered"
            }))?;
            log.sync();
            stalled = stuck;
        }
        if last.elapsed() >= heartbeat {
            log.record(p.snapshot("frame"))?;
            last = Instant::now();
            quota = 0;
        }
        if stopping && rx.is_empty() {
            log.record(p.snapshot("exit"))?;
            log.sync();
            return Ok(());
        }
    }
}
pub struct Session {
    p: Arc<Probe>,
    worker: Option<JoinHandle<io::Result<()>>>,
}
impl Session {
    pub fn start(profile: &Path, studio: bool) -> io::Result<Self> {
        let log = Log::open(&profile.join("Diagnostics"), studio, LIMIT)?;
        let (tx, rx) = bounded(256);
        let p = Arc::new(Probe::new(tx));
        let background = p.clone();
        let worker = thread::Builder::new()
            .name("EpikBlox diagnostics".into())
            .spawn(move || {
                let mut log = log;
                if let Some(commit) = capture_commit() {
                    let hash = running_binary_hash();
                    let record = match hash {
                        Ok(digest) => {
                            log.header["exe_sha256"] = json!(digest);
                            json!({"kind":"build","commit":commit,"exe_sha256":digest})
                        }
                        Err(error) => json!({"kind":"build","commit":commit,"hash_error":format!("{:?}",error.kind())}),
                    };
                    if let Err(error) = log.record(record) {
                        eprintln!("Could not record build identity: {error}");
                    }
                }
                let result = writer(background.clone(), rx, log, HEARTBEAT, STALL);
                if let Err(error) = &result {
                    background.stop.store(true, Relaxed);
                    eprintln!("EpikBlox diagnostic recording stopped: {error}");
                }
                result
            })?;
        let session = Self {
            p: p.clone(),
            worker: Some(worker),
        };
        ACTIVE
            .set(p)
            .map_err(|_| io::Error::other("Diagnostic session already active"))?;
        Ok(session)
    }
}
impl Drop for Session {
    fn drop(&mut self) {
        self.p.stop.store(true, Relaxed);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

pub fn event(tag: &'static str, key: u64, value: i64) {
    if let Some(p) = ACTIVE.get() {
        emit_event(p, tag, key, value);
    }
}
fn emit_event(p: &Probe, tag: &str, key: u64, value: i64) {
    if tag == "gpu_frame_complete" {
        p.last_gpu_frame.store(key, Relaxed);
    }
    if tag.is_empty()
        || tag.len() > 32
        || !tag.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
    {
        return;
    }
    p.emit(json!({"kind":"event","tag":tag,"key":format!("{key:016x}"),"value":value}));
}
pub fn asset_key(key: &str) -> u64 {
    key.as_bytes().iter().fold(0xcbf29ce484222325u64, |h, b| {
        (h ^ u64::from(*b)).wrapping_mul(0x100000001b3)
    })
}
pub fn stage(n: i32) {
    if let Some(p) = ACTIVE.get() {
        p.mark_stage(n);
    }
}
/// Mark teardown even when the previous frame was waiting for app messages.
/// The watchdog keeps the last actual presentation time throughout shutdown.
pub(crate) fn shutdown_stage(n: i32) {
    if let Some(p) = ACTIVE.get() {
        if p.stage.swap(n, Relaxed) != n {
            p.emit(json!({"kind":"shutdown","stage":STAGES[n as usize]}));
        }
    }
}
pub fn begin_frame() {
    if let Some(p) = ACTIVE.get() {
        p.frame.fetch_add(1, Relaxed);
        p.mark_stage(POLL);
    }
}
pub fn input(active: bool) {
    if let Some(p) = ACTIVE.get() {
        p.input.fetch_add(1, Relaxed);
        if active {
            p.active_input.fetch_add(1, Relaxed);
        }
    }
}
/// Totals from the same samplers as the session heartbeat. Read them on the
/// render thread alongside the polled controls, for the exact paired frame.
pub(crate) fn paired_activity() -> Option<(u64, u64, u64)> {
    ACTIVE.get().map(|p| (
        p.active_input.load(Relaxed),
        p.simulated.load(Relaxed),
        p.moved.load(Relaxed),
    ))
}

pub fn sim_tick(moved: bool) {
    if let Some(p) = ACTIVE.get() {
        p.simulated.fetch_add(1, Relaxed);
        if moved {
            p.moved.fetch_add(1, Relaxed);
        }
    }
}
pub fn world_packet() {
    if let Some(p) = ACTIVE.get() {
        p.world.fetch_add(1, Relaxed);
    }
}
pub fn scene(n: i32) {
    if let Some(p) = ACTIVE.get() {
        if p.space.swap(n, Relaxed) != n {
            p.emit(p.snapshot("scene"));
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn ep_diag_enabled() -> i32 {
    i32::from(ACTIVE.get().is_some_and(|p| !p.stop.load(Relaxed)))
}
#[unsafe(no_mangle)]
pub extern "C" fn ep_diag_stage(n: i32) {
    stage(n)
}
#[unsafe(no_mangle)]
pub extern "C" fn ep_diag_window(minimized: i32, focused: i32, w: i32, h: i32) {
    if let Some(p) = ACTIVE.get() {
        let mut changed = p.minimized.swap(minimized != 0, Relaxed) != (minimized != 0);
        changed |= p.focused.swap(focused != 0, Relaxed) != (focused != 0);
        changed |= p.width.swap(w, Relaxed) != w;
        changed |= p.height.swap(h, Relaxed) != h;
        if changed {
            p.emit(p.snapshot("window"));
        }
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn ep_diag_drawing_asset(key: u64) {
    if let Some(p) = ACTIVE.get() {
        p.draw_asset.store(key, Relaxed);
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn ep_diag_audio(frames: u32, signal: i32) {
    if let Some(p) = ACTIVE.get() {
        p.mix.fetch_add(frames.into(), Relaxed);
        if signal != 0 {
            p.signal.fetch_add(1, Relaxed);
        }
    }
}
#[unsafe(no_mangle)]
/// # Safety
/// `tag` is a NUL-terminated fixed event name supplied by the engine.
pub unsafe extern "C" fn ep_diag_event(tag: *const c_char, key: u64, value: i64) {
    if let Some(p) = ACTIVE.get() {
        if !tag.is_null() {
            if let Ok(s) = unsafe { CStr::from_ptr(tag) }.to_str() {
                emit_event(p, s, key, value);
            }
        }
    }
}
#[unsafe(no_mangle)]
/// # Safety
/// A non-null key must point to a readable, NUL-terminated UTF-8 string.
pub unsafe extern "C" fn ep_diag_asset_key(key: *const c_char) -> u64 {
    if key.is_null() {
        return 0;
    }
    unsafe { CStr::from_ptr(key) }
        .to_str()
        .map(asset_key)
        .unwrap_or(0)
}
static GPU_INFO: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
pub fn gpu_info()->Option<&'static Value>{GPU_INFO.get()}

#[unsafe(no_mangle)]
/// # Safety
/// Non-null pointers must reference NUL-terminated GL implementation strings.
pub unsafe extern "C" fn ep_diag_gpu(
    vendor: *const c_char,
    renderer: *const c_char,
    version: *const c_char,
) {
    if let Some(p) = ACTIVE.get() {
        let text = |ptr: *const c_char| {
            if ptr.is_null() {
                return String::new();
            }
            unsafe { CStr::from_ptr(ptr) }
                .to_bytes()
                .iter()
                .take(100)
                .filter(|b| b.is_ascii_graphic() || **b == b' ')
                .map(|b| *b as char)
                .collect::<String>()
        };
        let gpu=json!({"vendor":text(vendor),"renderer":text(renderer),"version":text(version)});
        let _=GPU_INFO.set(gpu.clone());
        p.emit(json!({"kind":"gpu","vendor":gpu["vendor"],"renderer":gpu["renderer"],"version":gpu["version"]}));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn lines(path: &Path) -> Vec<Value> {
        fs::read_to_string(path)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    #[test]
    fn writer_marks_a_stalled_then_recovered_present_while_audio_and_network_advance() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let log = Log::open(&dir, false, 64_000).unwrap();
        let path = log.path.clone();
        let (tx, rx) = bounded(16);
        let p = Arc::new(Probe::new(tx));
        let writer_probe = p.clone();
        let worker = thread::spawn(move || {
            writer(
                writer_probe,
                rx,
                log,
                Duration::from_millis(12),
                Duration::from_millis(175),
            )
        });
        p.frame.store(7, Relaxed);
        p.mark_stage(PRESENTED);
        p.frame.store(8, Relaxed);
        p.mark_stage(9);
        p.simulated.store(5, Relaxed);
        p.input.store(8, Relaxed);
        let limit = Instant::now() + Duration::from_secs(3);
        loop {
            p.mix.fetch_add(256, Relaxed);
            p.world.fetch_add(1, Relaxed);
            let data = fs::read_to_string(&path).unwrap();
            if data.contains("\"kind\":\"stall\"") {
                break;
            }
            assert!(
                Instant::now() < limit,
                "Watchdog missed a blocked presentation"
            );
            thread::sleep(Duration::from_millis(4));
        }
        p.mark_stage(PRESENTED);
        p.stop.store(true, Relaxed);
        worker.join().unwrap().unwrap();
        let rows = lines(&path);
        let stalled = rows.iter().find(|r| r["kind"] == "stall").unwrap();
        assert_eq!(stalled["last_presented_frame"], 7);
        assert_eq!(stalled["stage"], "present");
        assert_eq!(stalled["sim_ticks"], 5);
        assert_eq!(stalled["input_polls"], 8);
        assert!(stalled["audio_mixed_frames"].as_u64().unwrap() > 0);
        assert!(stalled["world_packets"].as_u64().unwrap() > 0);
        assert!(
            rows.iter()
                .any(|r| r["kind"] == "recovered" && r["last_presented_frame"] == 8)
        );
        assert_eq!(rows.last().unwrap()["kind"], "exit");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn slots_are_bounded_rotate_and_never_replace_another_live_process_log() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let mut logs = Vec::new();
        for _ in 0..SLOTS {
            logs.push(Log::open(&dir, false, 1024).unwrap());
        }
        assert!(Log::open(&dir, false, 1024).is_err());
        let log = &mut logs[0];
        let path = log.path.clone();
        for n in 0..200 {
            log.record(json!({"kind":"event","test":n})).unwrap();
        }
        assert!(fs::metadata(&path).unwrap().len() <= 1024);
        assert!(fs::metadata(&log.previous).unwrap().len() <= 1024);
        assert_eq!(lines(&path).last().unwrap()["test"], 199);
        logs.remove(0);
        let fresh = Log::open(&dir, false, 1024).unwrap();
        assert_eq!(path, fresh.path);
        assert!(!fresh.previous.exists());
        assert_eq!(lines(&fresh.path).len(), 1);
        drop(logs);
        drop(fresh);
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn event_names_reject_free_text_and_hash_identifiers() {
        let (tx, rx) = bounded(2);
        let p = Probe::new(tx);
        emit_event(&p, "https://secret/path?ticket=private", 0, 0);
        assert!(rx.try_recv().is_err());
        emit_event(
            &p,
            "asset_request",
            asset_key("fixture/private?id=hidden"),
            3,
        );
        let line = rx.try_recv().unwrap().to_string();
        assert!(!line.contains("fixture") && !line.contains("hidden"));
        assert!(line.contains("asset_request"));
    }
}
