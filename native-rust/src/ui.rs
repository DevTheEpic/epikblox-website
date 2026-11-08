use std::{
    ffi::{CString, c_char},
    path::{Path, PathBuf},
};
use zeroize::{Zeroize, Zeroizing};

#[repr(C)]
#[derive(Default, Clone, Copy)]
pub struct Frame {
    pub dt: f32,
    pub mx: f32,
    pub my: f32,
    pub dx: f32,
    pub dy: f32,
    pub wheel: f32,
    pub width: i32,
    pub height: i32,
    pub focused: i32,
    pub close: i32,
    pub keys: u32,
    pub pressed: u32,
    pub left: i32,
    pub right: i32,
}
unsafe extern "C" {
    fn ep_ui_start(frame: *mut Frame);
    fn ep_key_pressed(key: i32) -> i32;
    fn ep_key_mods(key: i32) -> i32;
    fn ep_mouse_mods(button: i32) -> i32;
    fn ep_ui_scale_value() -> f32;
    fn ep_ui_finish();
    fn ep_label(x: f32, y: f32, size: f32, width: f32, label: *const c_char, color: u32);
    fn ep_rect(x: f32, y: f32, w: f32, h: f32, color: u32);
    fn ep_measure(size: f32, label: *const c_char) -> f32;
    fn ep_text_height(size: f32, width: f32, label: *const c_char) -> f32;
    fn ep_ui_theme(dark: i32);
    fn ep_ui_input(enabled: i32);
    fn ep_ui_clip(x: f32, y: f32, w: f32, h: f32);
    fn ep_ui_unclip();
    fn ep_mouse_pressed(button: i32) -> i32;
    fn ep_hit(x: f32, y: f32, w: f32, h: f32) -> i32;
    fn ep_focus(id: i32);
    fn ep_button(
        id: i32,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        label: *const c_char,
        enabled: i32,
    ) -> i32;
    fn ep_outline(
        id: i32,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        label: *const c_char,
        enabled: i32,
    ) -> i32;
    fn ep_link(id: i32, x: f32, y: f32, w: f32, h: f32, label: *const c_char) -> i32;
    fn ep_textbox(
        id: i32,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        text: *mut c_char,
        capacity: i32,
        flags: i32,
    ) -> i32;
    fn ep_picture(path: *const c_char, x: f32, y: f32, w: f32, h: f32, tint: u32, round: i32);
    fn ep_circle(x: f32, y: f32, r: f32, color: u32);
    fn ep_icon(kind: i32, x: f32, y: f32, size: f32, color: u32);
    fn ep_open(url: *const c_char);
    fn ep_pick_file(output: *mut c_char, capacity: i32) -> i32;
}
fn c(value: &str) -> CString {
    CString::new(value.replace('\0', "")).unwrap()
}
#[derive(Clone, Copy, Default, Debug)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}
impl Rect {
    pub fn new(x: f32, y: f32, w: f32, h: f32) -> Self {
        Self { x, y, w, h }
    }
    pub fn contains(self, x: f32, y: f32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w && y < self.y + self.h
    }
}
#[derive(Clone, Copy)]
pub struct Theme {
    pub bg: u32,
    pub panel: u32,
    pub fg: u32,
    pub muted: u32,
    pub line: u32,
    pub hover: u32,
}
impl Theme {
    pub fn new(dark: bool) -> Self {
        if dark {
            Self {
                bg: 0x15171bff,
                panel: 0x202329ff,
                fg: 0xf5f5f5ff,
                muted: 0xaaaaaaff,
                line: 0x3b3b3bff,
                hover: 0x242424ff,
            }
        } else {
            Self {
                bg: 0xf0f3f7ff,
                panel: 0xffffffff,
                fg: 0x222222ff,
                muted: 0x687b8fff,
                line: 0xcbd6e2ff,
                hover: 0xeaf1f7ff,
            }
        }
    }
}
pub const MOD_SHIFT: i32 = 1;
pub const MOD_CONTROL: i32 = 2;
pub fn key_pressed(key: i32) -> bool {
    unsafe { ep_key_pressed(key) != 0 }
}
pub fn key_mods(key: i32) -> i32 {
    unsafe { ep_key_mods(key) }
}
pub fn mouse_mods(button: i32) -> i32 {
    unsafe { ep_mouse_mods(button) }
}

pub fn begin(frame: &Frame) -> Frame {
    let mut logical = *frame;
    unsafe { ep_ui_start(&mut logical) };
    logical
}
pub fn display_scale() -> f32 {
    unsafe { ep_ui_scale_value() }
}
pub fn end() {
    unsafe { ep_ui_finish() }
}
pub fn theme(dark: bool) {
    unsafe { ep_ui_theme(dark as i32) }
}
pub fn input(enabled: bool) {
    unsafe { ep_ui_input(enabled as i32) }
}
pub fn focus(id: i32) {
    unsafe { ep_focus(id) }
}
pub fn clip(r: Rect) {
    unsafe { ep_ui_clip(r.x, r.y, r.w, r.h) }
}
pub fn unclip() {
    unsafe { ep_ui_unclip() }
}
pub fn fill(r: Rect, color: u32) {
    unsafe { ep_rect(r.x, r.y, r.w, r.h, color) }
}
pub fn panel(r: Rect, t: Theme) {
    fill(r, t.line);
    fill(Rect::new(r.x + 1., r.y + 1., r.w - 2., r.h - 2.), t.panel)
}
pub fn label(x: f32, y: f32, size: impl Into<f64>, width: f32, s: &str, color: u32) {
    unsafe { ep_label(x, y, size.into() as f32, width, c(s).as_ptr(), color) }
}
pub fn measure(size: impl Into<f64>, s: &str) -> f32 {
    unsafe { ep_measure(size.into() as f32, c(s).as_ptr()) }
}
pub fn text_height(size: f32, width: f32, text: &str) -> f32 {
    thread_local! {static HEIGHTS:std::cell::RefCell<std::collections::HashMap<(u32,u32,String),f32>>=Default::default();}
    HEIGHTS.with(|heights| {
        let mut cache = heights.borrow_mut();
        let key = (size.to_bits(), width.to_bits(), text.to_owned());
        if let Some(height) = cache.get(&key) {
            return *height;
        }
        let height = unsafe { ep_text_height(size, width, c(text).as_ptr()) };
        if cache.len() > 1024 {
            cache.clear();
        }
        cache.insert(key, height);
        height
    })
}
pub fn mouse_pressed(button: i32) -> bool {
    unsafe { ep_mouse_pressed(button) != 0 }
}
pub fn hit(r: Rect) -> bool {
    unsafe { ep_hit(r.x, r.y, r.w, r.h) != 0 }
}
pub fn button(id: i32, r: Rect, s: &str, enabled: bool) -> bool {
    unsafe { ep_button(id, r.x, r.y, r.w, r.h, c(s).as_ptr(), enabled as i32) != 0 }
}
pub fn outline(id: i32, r: Rect, s: &str, enabled: bool) -> bool {
    unsafe { ep_outline(id, r.x, r.y, r.w, r.h, c(s).as_ptr(), enabled as i32) != 0 }
}
pub fn link(id: i32, r: Rect, s: &str) -> bool {
    unsafe { ep_link(id, r.x, r.y, r.w, r.h, c(s).as_ptr()) != 0 }
}
pub fn field(id: i32, r: Rect, s: &mut String, flags: i32, limit: usize) -> bool {
    let capacity = limit.clamp(2, if flags & 4 != 0 { 4096 } else { 4095 }) + 1;
    let mut bytes = Zeroizing::new(vec![0u8; capacity]);
    let mut n = s.len().min(capacity - 1);
    while !s.is_char_boundary(n) {
        n -= 1;
    }
    bytes[..n].copy_from_slice(&s.as_bytes()[..n]);
    let active = unsafe {
        ep_textbox(
            id,
            r.x,
            r.y,
            r.w,
            r.h,
            bytes.as_mut_ptr().cast(),
            capacity as i32,
            flags,
        ) != 0
    };
    let n = bytes.iter().position(|&b| b == 0).unwrap_or(capacity - 1);
    s.zeroize();
    s.push_str(&String::from_utf8_lossy(&bytes[..n]));
    active
}
pub fn image(path: &Path, r: Rect, tint: u32, round: bool) {
    if let Some(s) = path.to_str() {
        unsafe { ep_picture(c(s).as_ptr(), r.x, r.y, r.w, r.h, tint, round as i32) }
    }
}
pub fn cover(path: &Path, r: Rect, tint: u32) {
    if let Some(s) = path.to_str() {
        unsafe { ep_picture(c(s).as_ptr(), r.x, r.y, r.w, r.h, tint, 4) }
    }
}
pub fn circle(x: f32, y: f32, r: f32, color: u32) {
    unsafe { ep_circle(x, y, r, color) }
}
pub fn icon(kind: i32, r: Rect, color: u32) {
    unsafe { ep_icon(kind, r.x, r.y, r.w.min(r.h), color) }
}
pub fn open(url: &str) {
    unsafe { ep_open(c(url).as_ptr()) }
}
pub fn pick_file() -> Option<PathBuf> {
    let mut bytes = vec![0u8; 131072];
    if unsafe { ep_pick_file(bytes.as_mut_ptr().cast(), bytes.len() as i32) } == 0 {
        return None;
    }
    let length = bytes.iter().position(|b| *b == 0)?;
    Some(PathBuf::from(
        String::from_utf8(bytes[..length].to_vec()).ok()?,
    ))
}
