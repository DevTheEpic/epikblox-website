//! Bounded, isolated readback of the physical Windows compositor. The graphics
//! thread announces an intended frame before swap; it never waits for a capture.
use super::paired_store::StoreHandle;
use serde_json::json;

#[cfg(windows)]
use std::{
    ffi::{CStr, c_char, c_void},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{SyncSender, sync_channel},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
#[cfg(windows)]
#[derive(Default)]
#[repr(C)]
struct Sample {
    status: i32,
    hr: i32,
    left: i32,
    top: i32,
    width: i32,
    height: i32,
    last_present_qpc: i64,
    sampled_qpc: i64,
    qpc_frequency: i64,
    accumulated_frames: u32,
    phase: *const c_char,
    gate: *const c_char,
    client_known: i32,
    foreground: i32,
    maximized: i32,
    overlap_x: i32,
    overlap_y: i32,
    overlap_w: i32,
    overlap_h: i32,
}
#[cfg(windows)]
fn native_label(label: *const c_char) -> Option<&'static str> {
    // The C side returns static diagnostic literals or a null pointer.
    if label.is_null() {
        None
    } else {
        unsafe { CStr::from_ptr(label) }.to_str().ok()
    }
}
#[cfg(windows)]
unsafe extern "C" {
    fn ep_desktop_qpc() -> i64;
    fn ep_desktop_create(hwnd: usize, sample: *mut Sample) -> *mut c_void;
    fn ep_desktop_frame(
        state: *mut c_void,
        requested: i64,
        allocate: extern "C" fn(*mut c_void, u32) -> *mut u8,
        target: *mut c_void,
        sample: *mut Sample,
    );
    fn ep_desktop_destroy(state: *mut c_void);
}
#[cfg(windows)]
struct Reader(*mut c_void);
#[cfg(windows)]
impl Drop for Reader {
    fn drop(&mut self) {
        unsafe { ep_desktop_destroy(self.0) }
    }
}
#[cfg(windows)]
const STATUS: &[&str] = &[
    "captured",
    "window_unavailable",
    "unfocused",
    "minimized",
    "occluded",
    "unsupported_display",
    "dxgi_unavailable",
    "no_new_desktop_frame",
    "display_changed",
    "protected_content",
    "gpu_read_timeout",
    "capture_size_limit",
    "stale_desktop_frame",
    "geometry_changed",
    "cancelled",
];
#[cfg(windows)]
struct Request {
    token: u32,
    frame: u64,
    qpc: i64,
}
#[cfg(windows)]
extern "C" fn allocate(target: *mut c_void, count: u32) -> *mut u8 {
    // This temporary buffer belongs to one sampling iteration. Only successful
    // visibility checks can transfer it to the on-disk evidence writer.
    let pixels = unsafe { &mut *target.cast::<Vec<u8>>() };
    if count == 0 || count > 4 * 8_294_400 || pixels.try_reserve_exact(count as usize).is_err() {
        return std::ptr::null_mut();
    }
    pixels.resize(count as usize, 0);
    pixels.as_mut_ptr()
}

#[cfg(windows)]
fn observe(
    hwnd: usize,
    reader: &mut Option<Reader>,
    store: &StoreHandle,
    cancel: &AtomicBool,
    request: Request,
) {
    let start = Instant::now();
    let mut sample = Sample::default();
    let mut candidate = None;
    let mut good_images = 0;
    let mut attempts = 0;
    while !cancel.load(Ordering::Acquire)
        && start.elapsed() < Duration::from_millis(300)
        && attempts < 32
    {
        attempts += 1;
        if reader.is_none() {
            let raw = unsafe { ep_desktop_create(hwnd, &mut sample) };
            if raw.is_null() {
                break;
            }
            *reader = Some(Reader(raw));
        }
        let mut pixels = Vec::<u8>::new();
        unsafe {
            ep_desktop_frame(
                reader.as_ref().unwrap().0,
                request.qpc,
                allocate,
                (&mut pixels as *mut Vec<u8>).cast(),
                &mut sample,
            )
        };
        if matches!(sample.status, 7 | 12) {
            continue;
        } // No new desktop image yet; old surfaces never become a match.
        if sample.status != 0 {
            candidate = None; // Never retain partial or occluded samples across a window change.
            if sample.status == 8 || sample.status == 5 {
                *reader = None;
            }
            break;
        }
        let w = sample.width as u32;
        let h = sample.height as u32;
        if pixels.len() != w as usize * h as usize * 4 {
            sample.status = 6;
            break;
        }
        let observed = super::paired_store::decode_marker(w, h, &pixels, false);
        let exact = observed == Some(request.token);
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        // Prefer this exact marker. Otherwise preserve the first genuine composed
        // image nearest the request; the writer can match its token independently.
        if exact || candidate.is_none() {
            let black = pixels
                .chunks_exact(4)
                .all(|p| p[0] < 3 && p[1] < 3 && p[2] < 3);
            candidate = Some((std::mem::take(&mut sample), pixels, at, observed, black));
        }
        good_images += 1;
        if exact || good_images >= 4 {
            break;
        }
    }
    if cancel.load(Ordering::Acquire) {
        store.desktop(
            request.token,
            json!({"result":"cancelled","expected_frame":request.frame}),
            None,
        );
        return;
    }
    let now_utc = || {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64
    };
    let (s, pixels, utc, observed, result) = if let Some((s, p, at, token, black)) = candidate {
        let label = if token == Some(request.token) {
            "matched"
        } else if black {
            "black_capture"
        } else if token.is_some() {
            "marker_mismatch"
        } else {
            "marker_missing"
        };
        (s, Some(p), at, token, label)
    } else {
        let label = STATUS
            .get(sample.status as usize)
            .copied()
            .unwrap_or("dxgi_unavailable");
        (sample, None, now_utc(), None, label)
    };
    let metadata = json!({"result":result,"source":"dxgi_desktop_duplication","privacy_inset_px":16,"expected_frame":request.frame,
        "observed_token":observed,"token_match":observed==Some(request.token),
        "client_rect":(s.client_known!=0).then_some([s.left,s.top,s.width,s.height]),
        "visibility_phase":native_label(s.phase),"visibility_gate":native_label(s.gate),
        "foreground":(s.client_known!=0).then_some(s.foreground!=0),
        "maximized":(s.client_known!=0).then_some(s.maximized!=0),
        "blocked_saved_rect_client_xywh":(s.overlap_w>0 && s.overlap_h>0)
            .then_some([s.overlap_x,s.overlap_y,s.overlap_w,s.overlap_h]),"hresult":format!("0x{:08X}",s.hr as u32),
        "request_qpc":request.qpc,"last_present_qpc":s.last_present_qpc,"sampled_qpc":s.sampled_qpc,
        "qpc_frequency":s.qpc_frequency,"accumulated_frames":s.accumulated_frames,
        "capture_utc_ms":utc,"elapsed_ms":start.elapsed().as_millis() as u64});
    store.desktop(
        request.token,
        metadata,
        pixels.map(|p| (s.width as u32, s.height as u32, p)),
    );
}

// A driver call can still wedge inside Windows. Never start another capture
// thread on top of a wedged one. No destructor joins it on the graphics thread.
#[cfg(windows)]
static WORKER_ACTIVE: AtomicBool = AtomicBool::new(false);
#[cfg(windows)]
struct ActiveWorker;
#[cfg(windows)]
impl Drop for ActiveWorker {
    fn drop(&mut self) {
        WORKER_ACTIVE.store(false, Ordering::Release);
    }
}
pub(super) struct Desktop {
    store: StoreHandle,
    #[cfg(windows)]
    sender: Option<SyncSender<Request>>,
    #[cfg(windows)]
    cancel: Arc<AtomicBool>,
}
impl Desktop {
    pub(super) fn start(hwnd: usize, store: StoreHandle) -> Self {
        #[cfg(windows)]
        {
            let (tx, rx) = sync_channel(1);
            let cancel = Arc::new(AtomicBool::new(false));
            let send = if !WORKER_ACTIVE.swap(true, Ordering::AcqRel) {
                let stop = cancel.clone();
                let output = store.clone();
                let worker = std::thread::Builder::new()
                    .name("EpikBlox desktop capture".into())
                    .spawn(move || {
                        let _guard = ActiveWorker;
                        // Warm the duplication interface before the first instrumented swap.
                        let mut initial = Sample::default();
                        let raw = unsafe { ep_desktop_create(hwnd, &mut initial) };
                        let mut reader = (!raw.is_null()).then(|| Reader(raw));
                        while let Ok(request) = rx.recv() {
                            if stop.load(Ordering::Acquire) {
                                break;
                            }
                            observe(hwnd, &mut reader, &output, &stop, request);
                        }
                    });
                if worker.is_ok() {
                    Some(tx)
                } else {
                    WORKER_ACTIVE.store(false, Ordering::Release);
                    None
                }
            } else {
                None
            };
            Self {
                store,
                sender: send,
                cancel,
            }
        }
        #[cfg(not(windows))]
        {
            let _ = hwnd;
            Self { store }
        }
    }
    pub(super) fn sample(&self, expected_token: u32, expected_frame: u64) {
        #[cfg(windows)]
        if !self.cancel.load(Ordering::Acquire) {
            let qpc = unsafe { ep_desktop_qpc() };
            if self.sender.as_ref().is_some_and(|s| {
                s.try_send(Request {
                    token: expected_token,
                    frame: expected_frame,
                    qpc,
                })
                .is_ok()
            }) {
                return;
            }
        }
        let result = if cfg!(windows) {
            "desktop_worker_busy"
        } else {
            "unsupported_platform"
        };
        self.store.desktop(
            expected_token,
            json!({"result":result,"expected_frame":expected_frame}),
            None,
        );
    }
    pub(super) fn finish(&mut self) {
        #[cfg(windows)]
        {
            self.cancel.store(true, Ordering::Release);
            self.sender.take();
        }
    }
}
impl Drop for Desktop {
    fn drop(&mut self) {
        self.finish();
    }
}
