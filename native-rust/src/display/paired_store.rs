//! Local, opt-in paired capture. The render and desktop workers only try-send
//! owned buffers. A separate writer encodes images and appends JSONL records.
use crossbeam_channel::{Receiver, Sender, TrySendError, bounded};
use image::{ExtendedColorType, ImageEncoder, codecs::png::PngEncoder};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU32, Ordering::Relaxed},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

const RUNS: usize = 3;
const PAIRS: u32 = 8;
const RECORDS: u32 = 2400;
const MAX_PIXELS: usize = 4096 * 2304;
const MARK_X: usize = 16;
const MARK_Y: usize = 16;
const CELL: usize = 6;
const MARK_COLUMNS: usize = 36;
type Pixels = (u32, u32, Vec<u8>);

fn utc_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn valid(width: u32, height: u32, rgba: &[u8]) -> bool {
    width > 0
        && height > 0
        && (width as usize)
            .checked_mul(height as usize)
            .is_some_and(|p| p <= MAX_PIXELS && p * 4 == rgba.len())
}

fn offset(width: usize, height: usize, x: usize, y: usize, bottom_up: bool) -> usize {
    ((if bottom_up { height - 1 - y } else { y }) * width + x) * 4
}

/// Decode the marker that was actually in this pixel buffer. The second row
/// inverts the first to reject stale desktop backgrounds or ambiguous edges.
pub(crate) fn decode_marker(width: u32, height: u32, rgba: &[u8], bottom_up: bool) -> Option<u32> {
    if !valid(width, height, rgba)
        || (width as usize) < MARK_X + MARK_COLUMNS * CELL
        || (height as usize) < MARK_Y + 2 * CELL
    {
        return None;
    }
    let bit = |col: usize, row: usize| {
        let x = MARK_X + col * CELL + CELL / 2;
        let y = MARK_Y + row * CELL + CELL / 2;
        let pos = offset(width as usize, height as usize, x, y, bottom_up);
        let rgb = &rgba[pos..pos + 3];
        if rgb.iter().all(|v| *v >= 200) {
            Some(true)
        } else if rgb.iter().all(|v| *v <= 55) {
            Some(false)
        } else {
            None
        }
    };
    let prefix = [true, false, true, true];
    let mut token = 0;
    for col in 0..MARK_COLUMNS {
        let one = bit(col, 0)?;
        if bit(col, 1)? == one {
            return None;
        }
        if col < 4 {
            if one != prefix[col] {
                return None;
            }
        } else if one {
            token |= 1 << (col - 4);
        }
    }
    Some(token)
}

#[derive(Copy, Clone)]
enum Side {
    Internal,
    Desktop,
}
impl Side {
    fn index(self) -> usize {
        self as usize
    }
    fn name(self) -> &'static str {
        match self {
            Self::Internal => "internal",
            Self::Desktop => "desktop",
        }
    }
    fn prefix(self) -> &'static str {
        match self {
            Self::Internal => "inner",
            Self::Desktop => "desk",
        }
    }
    fn bottom_up(self) -> bool {
        matches!(self, Self::Internal)
    }
}
struct Shot {
    side: Side,
    token: u32,
    meta: Value,
    pixels: Option<Pixels>,
}

#[derive(Default)]
struct Counters {
    queued: [AtomicU32; 2],
    records: AtomicU32,
    dropped_images: [AtomicU32; 2],
    dropped_records: AtomicU32,
    finishing: AtomicBool,
    completed: AtomicBool,
}
#[derive(Clone)]
pub(crate) struct StoreHandle {
    shots: [Sender<Shot>; 2],
    rows: Sender<Value>,
    state: Arc<Counters>,
}

// Reservation is retained only after the event enters its bounded mailbox.
fn reserve(counter: &AtomicU32, limit: u32) -> bool {
    if counter.fetch_add(1, Relaxed) < limit {
        true
    } else {
        counter.fetch_sub(1, Relaxed);
        false
    }
}

impl StoreHandle {
    fn shot(&self, side: Side, token: u32, metadata: Value, pixels: Option<Pixels>) -> bool {
        let i = side.index();
        let counter = &self.state.queued[i];
        // Reserve an accepted sample. A refused slot does not consume the
        // caller's retry budget, and each source has its own mailbox.
        if !reserve(counter, PAIRS) {
            self.state.dropped_images[i].fetch_add(1, Relaxed);
            return false;
        }
        let shot = Shot {
            side,
            token,
            meta: metadata,
            pixels,
        };
        if let Err(TrySendError::Full(_) | TrySendError::Disconnected(_)) =
            self.shots[i].try_send(shot)
        {
            counter.fetch_sub(1, Relaxed);
            self.state.dropped_images[i].fetch_add(1, Relaxed);
            return false;
        }
        true
    }
    pub(crate) fn internal(&self, token: u32, metadata: Value, pixels: Option<Pixels>) -> bool {
        self.shot(Side::Internal, token, metadata, pixels)
    }
    pub(crate) fn desktop(&self, token: u32, metadata: Value, pixels: Option<Pixels>) -> bool {
        self.shot(Side::Desktop, token, metadata, pixels)
    }
    /// Coordinator metadata must contain only engine numbers, vectors and
    /// diagnostic tags. User-entered text and account data never belong here.
    pub(crate) fn record(&self, metadata: Value) {
        let count = &self.state.records;
        if !reserve(count, RECORDS) {
            self.state.dropped_records.fetch_add(1, Relaxed);
            return;
        }
        if self.rows.try_send(metadata).is_err() {
            count.fetch_sub(1, Relaxed);
            self.state.dropped_records.fetch_add(1, Relaxed);
        }
    }
}

pub(crate) struct Store {
    folder: PathBuf,
    handle: Option<StoreHandle>,
    state: Arc<Counters>,
}
impl Store {
    pub(crate) fn start(diagnostics: &Path, role: &str) -> io::Result<Self> {
        let role = if role.to_ascii_lowercase().starts_with("studio") {
            "studio"
        } else {
            "player"
        };
        let (folder, lease) = reserve_run(diagnostics)?;
        let mut journal = private_file(&folder.join("capture.jsonl"))?;
        line(
            &mut journal,
            &json!({"kind":"start","format":1,"role":role,"utc_ms":utc_ms(),
            "max_pairs":PAIRS,"max_records":RECORDS,"max_saved_width":960,"max_saved_height":540}),
        )?;
        let (inside, inside_rx) = bounded(1);
        let (outside, outside_rx) = bounded(1);
        let (rows, row_rx) = bounded(256);
        let state = Arc::new(Counters::default());
        let handle = StoreHandle {
            shots: [inside, outside],
            rows,
            state: state.clone(),
        };
        let dir = folder.clone();
        let worker_state = state.clone();
        std::thread::Builder::new()
            .name("paired-image-writer".into())
            .spawn(move || {
                write_run(&dir, journal, inside_rx, outside_rx, row_rx, &worker_state);
                drop(lease);
                worker_state
                    .completed
                    .store(true, std::sync::atomic::Ordering::Release);
            })?;
        Ok(Self {
            folder,
            handle: Some(handle),
            state,
        })
    }
    pub(crate) fn handle(&self) -> StoreHandle {
        self.handle
            .as_ref()
            .expect("Must acquire writer handle before finishing")
            .clone()
    }
    pub(crate) fn completed(&self) -> bool {
        self.state
            .completed
            .load(std::sync::atomic::Ordering::Acquire)
    }
    pub(crate) fn folder(&self) -> &Path {
        &self.folder
    }
    pub(crate) fn finish(&mut self) {
        self.state.finishing.store(true, Relaxed);
        self.handle.take();
    }
}
impl Drop for Store {
    fn drop(&mut self) {
        self.finish();
    }
}

fn private_file(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}
fn private_dir(path: &Path, recursive: bool) -> io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(recursive);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(path)
}
fn is_link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        meta.is_symlink()
    }
}

/// A lease is released by the OS even after an abrupt exit. Multiple Studio
/// and player processes never prune another recording while its writer lives.
fn lock_slot(path: &Path) -> io::Result<File> {
    if let Ok(m) = fs::symlink_metadata(path) {
        if is_link(&m) || !m.is_file() {
            return Err(io::Error::other("Invalid capture slot"));
        }
    }
    let mut op = OpenOptions::new();
    op.read(true).write(true).create(true).truncate(false);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        op.share_mode(0);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        op.mode(0o600);
    }
    let f = op.open(path)?;
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        unsafe extern "C" {
            fn flock(fd: i32, operation: i32) -> i32;
        }
        // LOCK_EX | LOCK_NB (Linux / macOS).
        if unsafe { flock(f.as_raw_fd(), 2 | 4) } != 0 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(f)
}

fn run_name(name: &str) -> Option<(usize, u64)> {
    let mut pieces = name.splitn(4, '-');
    if pieces.next()? != "run" {
        return None;
    }
    let slot: usize = pieces.next()?.parse().ok()?;
    let date: u64 = pieces.next()?.parse().ok()?;
    Uuid::parse_str(pieces.next()?).ok()?;
    (slot < RUNS).then_some((slot, date))
}
fn previous_runs(dir: &Path) -> io::Result<Vec<(usize, u64, PathBuf)>> {
    let mut result = vec![];
    for item in fs::read_dir(dir)? {
        let item = item?;
        if let Some((slot, when)) = run_name(&item.file_name().to_string_lossy()) {
            result.push((slot, when, item.path()));
        }
    }
    Ok(result)
}
fn owned_image_name(name: &str) -> bool {
    let Some(id) = name
        .strip_prefix("inner-")
        .or_else(|| name.strip_prefix("desk-"))
    else {
        return false;
    };
    id.strip_suffix(".png")
        .or_else(|| id.strip_suffix(".part"))
        .is_some_and(|id| {
            !id.is_empty() && id.bytes().all(|v| v.is_ascii_digit()) && id.parse::<u32>().is_ok()
        })
}
fn prune_run(path: &Path) -> io::Result<()> {
    let meta = fs::symlink_metadata(path)?;
    if is_link(&meta) || !meta.is_dir() {
        return Err(io::Error::other("Invalid prior capture run"));
    }
    let mut known = vec![];
    for entry in fs::read_dir(path)? {
        let entry = entry?;
        let name = entry.file_name();
        let t = fs::symlink_metadata(entry.path())?;
        if !t.is_file()
            || is_link(&t)
            || (name != "capture.jsonl" && !owned_image_name(&name.to_string_lossy()))
        {
            return Err(io::Error::other(
                "Unrecognized file in prior capture directory",
            ));
        }
        known.push(entry.path());
    }
    for p in known {
        fs::remove_file(p)?;
    }
    fs::remove_dir(path)
}
fn reserve_run(diagnostics: &Path) -> io::Result<(PathBuf, File)> {
    let dir = diagnostics.join("PairedCapture");
    private_dir(&dir, true)?;
    let meta = fs::symlink_metadata(&dir)?;
    if !meta.is_dir() || is_link(&meta) {
        return Err(io::Error::other("Invalid diagnostics directory"));
    }
    let old = previous_runs(&dir)?;
    let mut slots: Vec<_> = (0..RUNS).collect();
    slots.sort_by_key(|slot| {
        old.iter()
            .filter(|(s, _, _)| s == slot)
            .map(|(_, when, _)| *when)
            .max()
            .unwrap_or(0)
    });
    for slot in slots {
        let Ok(lease) = lock_slot(&dir.join(format!(".slot-{slot}"))) else {
            continue;
        };
        // Re-read after acquiring the lease in case a second process reserved
        // the same slot between the initial listing and the lock.
        let old = previous_runs(&dir)?;
        if old
            .iter()
            .filter(|(s, _, _)| *s == slot)
            .any(|(_, _, p)| prune_run(p).is_err())
        {
            continue;
        }
        let run = dir.join(format!("run-{slot}-{}-{}", utc_ms(), Uuid::new_v4()));
        private_dir(&run, false)?;
        return Ok((run, lease));
    }
    Err(io::Error::other(
        "All paired-capture slots are in use or contain unrelated files",
    ))
}

fn line(file: &mut File, row: &Value) -> io::Result<()> {
    let mut bytes = serde_json::to_vec(row).map_err(io::Error::other)?;
    if bytes.len() > 8192 {
        bytes = br#"{"kind":"metadata_too_large"}"#.to_vec();
    }
    bytes.push(b'\n');
    file.write_all(&bytes)?;
    file.flush()
}

fn save_image(dir: &Path, shot: &Shot, width: u32, height: u32, rgba: &[u8]) -> io::Result<Value> {
    let bottom_up = shot.side.bottom_up();
    if !valid(width, height, rgba) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Invalid capture dimensions",
        ));
    }
    let ratio = (960. / f64::from(width))
        .min(540. / f64::from(height))
        .min(1.);
    let w = (f64::from(width) * ratio).round().max(1.) as usize;
    let h = (f64::from(height) * ratio).round().max(1.) as usize;
    let mut rgb = Vec::with_capacity(w * h * 3);
    let mut digest = Sha256::new();
    let mut sums = [0u64; 3];
    let mut total = 0u64;
    for y in 0..h {
        let sy = (2 * y + 1) * height as usize / (2 * h);
        for x in 0..w {
            let sx = (2 * x + 1) * width as usize / (2 * w);
            let pos = offset(width as usize, height as usize, sx, sy, bottom_up);
            let color = &rgba[pos..pos + 3];
            rgb.extend_from_slice(color);
            // Center of the world viewport, clear of menus, the marker and
            // the hotbar. Identical points are sampled in both image layouts.
            if (w / 4..3 * w / 4).contains(&x)
                && (h / 3..3 * h / 4).contains(&y)
                && !((MARK_X..MARK_X + CELL * MARK_COLUMNS).contains(&sx)
                    && (MARK_Y..MARK_Y + 2 * CELL).contains(&sy))
            {
                digest.update(color);
                for i in 0..3 {
                    sums[i] += u64::from(color[i]);
                }
                total += 1;
            }
        }
    }
    let base = format!("{}-{}", shot.side.prefix(), shot.token);
    let filename = format!("{base}.png");
    let tmp = dir.join(format!("{base}.part"));
    let target = dir.join(&filename);
    if target.exists() {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "Duplicate capture token",
        ));
    }
    let mut file = private_file(&tmp)?;
    let result = (|| {
        PngEncoder::new(&mut file)
            .write_image(&rgb, w as u32, h as u32, ExtendedColorType::Rgb8)
            .map_err(io::Error::other)?;
        file.flush()?;
        drop(file);
        fs::rename(&tmp, &target)
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(tmp);
        return Err(e);
    }
    Ok(
        json!({"width":width,"height":height,"saved_width":w,"saved_height":h,
        "image":filename,
        "world_sample_sha256":format!("{:x}",digest.finalize()),"world_sample_pixels":total,
        "world_mean_rgb_milli":sums.map(|v|1000*v/total.max(1))}),
    )
}

fn sample_row(dir: &Path, shot: Shot) -> Value {
    let mut row = json!({"kind":shot.side.name(),"expected_token":shot.token,"observed_token":null,
        "token_match":null,"image":null,"written_utc_ms":utc_ms(),"metadata":shot.meta});
    let Some((w, h, pixels)) = &shot.pixels else {
        return row;
    };
    let observed = decode_marker(*w, *h, pixels, shot.side.bottom_up());
    row["width"] = (*w).into();
    row["height"] = (*h).into();
    row["observed_token"] = observed.into();
    row["token_match"] = observed.map(|v| v == shot.token).into();
    match save_image(dir, &shot, *w, *h, pixels) {
        Ok(fields) => row
            .as_object_mut()
            .unwrap()
            .extend(fields.as_object().unwrap().clone()),
        Err(e) => {
            row["store_error"] = format!("{:?}", e.kind()).into();
        }
    }
    row
}

fn write_run(
    dir: &Path,
    mut file: File,
    a: Receiver<Shot>,
    b: Receiver<Shot>,
    rows: Receiver<Value>,
    state: &Counters,
) {
    let began = Instant::now();
    let mut finishing = None;
    let mut errors = 0u32;
    loop {
        if state.finishing.load(Relaxed) && finishing.is_none() {
            finishing = Some(Instant::now());
        }
        // finish releases the coordinator's senders. Wait for previously
        // dispatched observations until their handles disconnect, with a
        // deadline if e.g. a driver never returns from an outstanding job.
        if finishing.is_some_and(|t: Instant| t.elapsed() >= Duration::from_secs(8))
            || began.elapsed() > Duration::from_secs(90)
        {
            break;
        }
        let row = crossbeam_channel::select! {
            recv(a) -> r => match r { Ok(s)=>sample_row(dir,s), Err(_)=>break },
            recv(b) -> r => match r { Ok(s)=>sample_row(dir,s), Err(_)=>break },
            recv(rows) -> r => match r { Ok(v)=>v, Err(_)=>break },
            default(Duration::from_millis(50)) => continue,
        };
        if line(&mut file, &row).is_err() {
            errors += 1;
        }
    }
    // Disconnection on one mailbox can precede draining another mailbox.
    for shot in a.try_iter().chain(b.try_iter()) {
        if line(&mut file, &sample_row(dir, shot)).is_err() {
            errors += 1;
        }
    }
    for row in rows.try_iter() {
        if line(&mut file, &row).is_err() {
            errors += 1;
        }
    }
    let _ = line(
        &mut file,
        &json!({"kind":"end","utc_ms":utc_ms(),"queued_internal":state.queued[0].load(Relaxed),
        "queued_desktop":state.queued[1].load(Relaxed),"dropped_internal":state.dropped_images[0].load(Relaxed),
        "dropped_desktop":state.dropped_images[1].load(Relaxed),"dropped_records":state.dropped_records.load(Relaxed),
        "rows_queued":state.records.load(Relaxed),"write_errors":errors}),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    fn marker(token: u32, bottom_up: bool) -> Pixels {
        let (width, height) = (256u32, 48u32);
        let mut rgb = vec![127; (width * height * 4) as usize];
        for col in 0..36 {
            let one = match col {
                0 | 2 | 3 => true,
                1 => false,
                n => token & (1 << (n - 4)) != 0,
            };
            for row in 0..2 {
                let x = MARK_X + CELL * col + CELL / 2;
                let y = MARK_Y + CELL * row + CELL / 2;
                let i = offset(width as usize, height as usize, x, y, bottom_up);
                rgb[i..i + 3].fill(if one ^ (row == 1) { 255 } else { 0 });
            }
        }
        (width, height, rgb)
    }

    #[test]
    fn identifies_only_the_mark_in_the_source_orientation() {
        for token in [0, 1, 0x8000_0000, 0x1234_abcd, u32::MAX] {
            for flip in [false, true] {
                let (w, h, mut data) = marker(token, flip);
                assert_eq!(decode_marker(w, h, &data, flip), Some(token));
                assert_eq!(decode_marker(w, h, &data, !flip), None);
                let i = offset(
                    w as usize,
                    h as usize,
                    MARK_X + CELL / 2,
                    MARK_Y + CELL + CELL / 2,
                    flip,
                );
                data[i..i + 3].fill(255);
                assert_eq!(decode_marker(w, h, &data, flip), None);
                assert_eq!(decode_marker(w, h, &data[..20], flip), None);
            }
        }
    }

    #[test]
    fn late_desktop_capture_records_actual_stale_token() {
        let diag = std::env::temp_dir().join(format!("epik-pair-{}", Uuid::new_v4()));
        let mut s = Store::start(&diag, "Studio").unwrap();
        let handle = s.handle();
        let dir = s.folder().to_owned();
        assert!(handle.internal(12, json!({"frame":237}), Some(marker(12, true))));
        s.finish();
        assert!(handle.desktop(12, json!({"result":"captured"}), Some(marker(11, false))));
        drop(handle);
        let start = Instant::now();
        while !s.completed() && start.elapsed() < Duration::from_secs(5) {
            std::thread::sleep(Duration::from_millis(15));
        }
        assert!(s.completed());
        let rows = fs::read_to_string(dir.join("capture.jsonl"))
            .unwrap()
            .lines()
            .map(serde_json::from_str)
            .collect::<Result<Vec<Value>, _>>()
            .unwrap();
        let inner = rows.iter().find(|r| r["kind"] == "internal").unwrap();
        let desktop = rows.iter().find(|r| r["kind"] == "desktop").unwrap();
        assert_eq!(inner["observed_token"], 12);
        assert_eq!(desktop["observed_token"], 11);
        assert_eq!(desktop["token_match"], false);
        assert_eq!(inner["world_sample_sha256"], desktop["world_sample_sha256"]);
        for r in [inner, desktop] {
            assert!(dir.join(r["image"].as_str().unwrap()).is_file());
        }
        assert_eq!(rows.last().unwrap()["kind"], "end");
        fs::remove_dir_all(diag).unwrap();
    }
}
