use std::ffi::{CStr, CString, c_char};
unsafe extern "C" {
    fn ep_safe_name(id: *const c_char) -> *const c_char;
    #[cfg(feature = "native")]
    fn ep_safe_id(index: i32) -> *const c_char;
    #[cfg(feature = "native")]
    fn ep_safe_draw(menu: *mut Menu, w: f32, h: f32) -> i32;
    #[cfg(feature = "native")]
    fn ep_safe_contains(menu: *const Menu, w: f32, h: f32, x: f32, y: f32) -> i32;
}
// C returns pointers into a read-only phrase table compiled from safechat.json.
fn phrase_string(p: *const c_char) -> Option<&'static str> {
    if p.is_null() {
        None
    } else {
        unsafe { CStr::from_ptr(p) }.to_str().ok()
    }
}
pub fn text(id: &str) -> Option<&'static str> {
    if id.len() > 64 {
        return None;
    }
    let key = CString::new(id).ok()?;
    phrase_string(unsafe { ep_safe_name(key.as_ptr()) })
}
#[repr(C)]
pub struct Menu {
    parent: i32,
    first: i32,
}
impl Default for Menu {
    fn default() -> Self {
        Self {
            parent: -2,
            first: 0,
        }
    }
}
#[cfg(feature = "native")]
pub fn draw(menu: &mut Menu, w: f32, h: f32) -> Option<&'static str> {
    let choice = unsafe { ep_safe_draw(menu, w, h) };
    phrase_string(unsafe { ep_safe_id(choice) })
}
#[cfg(feature = "native")]
pub fn contains(menu: &Menu, w: f32, h: f32, x: f32, y: f32) -> bool {
    unsafe { ep_safe_contains(menu, w, h, x, y) != 0 }
}
