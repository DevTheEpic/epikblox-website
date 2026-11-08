// A click, pointer move, and key tap all reach the OS queue between two actual
// EndDrawing polls. This exercises GLFW, the native player frame and real buttons.
#[cfg(all(feature = "native", any(target_os = "linux", windows)))]
mod check {
    use anyhow::{Context, Result, ensure};
    use epikblox_native::ui::{self, Frame, Rect};
    use std::{
        ffi::{CString, c_char, c_void},
        path::Path,
        thread,
        time::Duration,
    };

    unsafe extern "C" {
        fn ep_init(assets: *const c_char, w: i32, h: i32, hidden: i32, studio: i32) -> i32;
        fn ep_poll(frame: *mut Frame);
        fn ep_begin(color: u32);
        fn ep_end();
        fn ep_close();
    }
    struct Window;
    impl Drop for Window {
        fn drop(&mut self) {
            unsafe {
                ep_close();
            }
        }
    }

    #[cfg(target_os = "linux")]
    mod os {
        use super::*;
        use std::ffi::{c_int, c_uint, c_ulong};

        #[link(name = "X11")]
        unsafe extern "C" {
            fn XOpenDisplay(name: *const c_char) -> *mut c_void;
            fn XCloseDisplay(display: *mut c_void) -> c_int;
            fn XDefaultRootWindow(display: *mut c_void) -> c_ulong;
            fn XSetInputFocus(
                display: *mut c_void,
                window: c_ulong,
                revert: c_int,
                time: c_ulong,
            ) -> c_int;
            fn XTranslateCoordinates(
                display: *mut c_void,
                src: c_ulong,
                dst: c_ulong,
                x: c_int,
                y: c_int,
                root_x: *mut c_int,
                root_y: *mut c_int,
                child: *mut c_ulong,
            ) -> c_int;
            fn XKeysymToKeycode(display: *mut c_void, keysym: c_ulong) -> u8;
            fn XSync(display: *mut c_void, discard: c_int) -> c_int;
        }
        #[link(name = "libXtst.so.6", kind = "dylib", modifiers = "+verbatim")]
        unsafe extern "C" {
            fn XTestFakeButtonEvent(
                display: *mut c_void,
                button: c_uint,
                down: c_int,
                delay: c_ulong,
            ) -> c_int;
            fn XTestFakeKeyEvent(
                display: *mut c_void,
                code: c_uint,
                down: c_int,
                delay: c_ulong,
            ) -> c_int;
            fn XTestFakeMotionEvent(
                display: *mut c_void,
                screen: c_int,
                x: c_int,
                y: c_int,
                delay: c_ulong,
            ) -> c_int;
        }
        pub struct Input {
            display: *mut c_void,
            window: c_ulong,
            space: c_uint,
        }
        impl Input {
            pub fn new() -> Result<Self> {
                unsafe {
                    let display = XOpenDisplay(std::ptr::null());
                    ensure!(!display.is_null(), "The input test needs an X11 display.");
                    let handle = raylib_sys::GetWindowHandle();
                    ensure!(!handle.is_null(), "Missing native X11 window.");
                    // raylib returns a pointer to X11WindowHandle on the X11 backend.
                    let window = *handle.cast::<c_ulong>();
                    XSetInputFocus(display, window, 2, 0);
                    XSync(display, 0);
                    Ok(Self {
                        display,
                        window,
                        space: XKeysymToKeycode(display, 0x20).into(),
                    })
                }
            }
            pub fn move_to(&self, x: i32, y: i32) -> Result<()> {
                unsafe {
                    let (mut rx, mut ry, mut child) = (0, 0, 0);
                    ensure!(
                        XTranslateCoordinates(
                            self.display,
                            self.window,
                            XDefaultRootWindow(self.display),
                            x,
                            y,
                            &mut rx,
                            &mut ry,
                            &mut child
                        ) != 0,
                        "Window coordinate translation failed."
                    );
                    ensure!(
                        XTestFakeMotionEvent(self.display, -1, rx, ry, 0) != 0,
                        "XTest pointer motion failed."
                    );
                    XSync(self.display, 0);
                }
                Ok(())
            }
            pub fn press(&self, down: bool) -> Result<()> {
                unsafe {
                    ensure!(
                        XTestFakeButtonEvent(self.display, 1, down.into(), 0) != 0,
                        "XTest button event failed."
                    );
                    ensure!(
                        XTestFakeKeyEvent(self.display, self.space, down.into(), 0) != 0,
                        "XTest key event failed."
                    );
                    XSync(self.display, 0);
                }
                Ok(())
            }
        }
        impl Drop for Input {
            fn drop(&mut self) {
                unsafe {
                    XCloseDisplay(self.display);
                }
            }
        }
    }

    #[cfg(windows)]
    mod os {
        use super::*;

        #[repr(C)]
        struct Point {
            x: i32,
            y: i32,
        }
        #[link(name = "user32")]
        unsafe extern "system" {
            fn PostMessageW(hwnd: *mut c_void, message: u32, wparam: usize, lparam: isize) -> i32;
            fn SetCursorPos(x: i32, y: i32) -> i32;
            fn ClientToScreen(hwnd: *mut c_void, point: *mut Point) -> i32;
            fn SetForegroundWindow(hwnd: *mut c_void) -> i32;
            fn SetFocus(hwnd: *mut c_void) -> *mut c_void;
            fn MapVirtualKeyW(code: u32, kind: u32) -> u32;
        }
        pub struct Input {
            window: *mut c_void,
            point: std::cell::Cell<isize>,
        }
        impl Input {
            pub fn new() -> Result<Self> {
                unsafe {
                    let window = raylib_sys::GetWindowHandle();
                    ensure!(!window.is_null(), "Missing native Win32 window.");
                    SetForegroundWindow(window);
                    SetFocus(window);
                    Ok(Self {
                        window,
                        point: std::cell::Cell::new(0),
                    })
                }
            }
            pub fn move_to(&self, x: i32, y: i32) -> Result<()> {
                self.point.set(((y as isize) << 16) | (x as isize & 0xffff));
                unsafe {
                    let mut p = Point { x, y };
                    ensure!(
                        ClientToScreen(self.window, &mut p) != 0 && SetCursorPos(p.x, p.y) != 0,
                        "Moving Win32 pointer failed."
                    );
                    ensure!(
                        PostMessageW(self.window, 0x0200, 0, self.point.get()) != 0,
                        "Posting WM_MOUSEMOVE failed."
                    );
                }
                Ok(())
            }
            pub fn press(&self, down: bool) -> Result<()> {
                unsafe {
                    let scan = (MapVirtualKeyW(0x20, 0) as isize) << 16;
                    ensure!(
                        PostMessageW(
                            self.window,
                            if down { 0x0201 } else { 0x0202 },
                            down as usize,
                            self.point.get()
                        ) != 0,
                        "Posting Win32 button event failed."
                    );
                    ensure!(
                        PostMessageW(
                            self.window,
                            if down { 0x0100 } else { 0x0101 },
                            0x20,
                            if down {
                                scan | 1
                            } else {
                                scan | 1 | (3isize << 30)
                            }
                        ) != 0,
                        "Posting Win32 space key failed."
                    );
                }
                Ok(())
            }
        }
    }

    #[derive(Default, Debug, PartialEq)]
    struct Events {
        left: u32,
        right: u32,
        frame_edges: u32,
        key_taps: u32,
        held_frames: u32,
    }
    // Draw the actual controls used by the native editor.
    fn frame(events: &mut Events, inject: impl FnOnce() -> Result<()>) -> Result<()> {
        let mut frame = Frame::default();
        unsafe {
            ep_poll(&mut frame);
            ep_begin(0x303234ff);
        }
        let logical = ui::begin(&frame);
        let w = logical.width as f32;
        let h = logical.height as f32;
        events.left += ui::button(
            1,
            Rect::new(w * 0.10, h * 0.3, w * 0.32, h * 0.4),
            "Left",
            true,
        ) as u32;
        events.right += ui::button(
            2,
            Rect::new(w * 0.58, h * 0.3, w * 0.32, h * 0.4),
            "Right",
            true,
        ) as u32;
        events.frame_edges += u32::from(frame.left != 0);
        events.key_taps += u32::from(frame.pressed & 1 != 0);
        events.held_frames += u32::from(frame.keys & ((1 << 4) | (1 << 10)) != 0);
        ui::end();
        inject()?;
        unsafe {
            ep_end();
        }
        Ok(())
    }

    pub fn run() -> Result<()> {
        let asset_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("assets");
        let assets = CString::new(asset_path.to_str().context("Invalid asset path.")?)?;
        ensure!(
            unsafe { ep_init(assets.as_ptr(), 1000, 710, 0, 0) } != 0,
            "Could not open native input window."
        );
        let _window = Window;
        let input = os::Input::new()?;
        unsafe {
            raylib_sys::SetTargetFPS(5);
        }
        for _ in 0..3 {
            frame(&mut Events::default(), || Ok(()))?;
        }
        ensure!(
            unsafe { raylib_sys::IsWindowFocused() },
            "Input window did not receive focus."
        );
        let width = unsafe { raylib_sys::GetRenderWidth() };
        let height = unsafe { raylib_sys::GetRenderHeight() };
        for hold in [25, 55, 120] {
            let mut result = Events::default();
            frame(&mut result, || {
                input.move_to(width / 4, height / 2)?;
                input.press(true)?;
                thread::sleep(Duration::from_millis(hold));
                input.press(false)?;
                // Release over the original button, then hover the opposite
                // control before GLFW processes the queued sequence.
                input.move_to(3 * width / 4, height / 2)
            })?;
            for _ in 0..4 {
                frame(&mut result, || Ok(()))?;
            }
            ensure!(
                result
                    == Events {
                        left: 1,
                        right: 0,
                        frame_edges: 1,
                        key_taps: 1,
                        held_frames: 0
                    },
                "{hold}ms down/up between 5fps frames lost or misrouted input: {result:?}"
            );
            println!(
                "5 FPS, {hold}ms: original button activated exactly once, released Space tap produced one edge."
            );
        }
        let mut pair = Events::default();
        frame(&mut pair, || {
            // GLFW filters same-key presses with identical X11 timestamps.
            // Separate the taps while keeping both inside this single draw.
            let interval = Duration::from_millis(25);
            for x in [width / 4, 3 * width / 4] {
                input.move_to(x, height / 2)?;
                input.press(true)?;
                thread::sleep(interval);
                input.press(false)?;
                thread::sleep(interval);
            }
            Ok(())
        })?;
        for _ in 0..4 {
            frame(&mut pair, || Ok(()))?;
        }
        ensure!(
            pair == Events {
                left: 1,
                right: 1,
                frame_edges: 2,
                key_taps: 2,
                held_frames: 0
            },
            "Two clicks between polls must preserve both targets: {pair:?}"
        );

        let mut held = Events::default();
        frame(&mut held, || {
            input.move_to(width / 4, height / 2)?;
            input.press(true)
        })?;
        frame(&mut held, || Ok(()))?;
        frame(&mut held, || input.press(false))?;
        for _ in 0..2 {
            frame(&mut held, || Ok(()))?;
        }
        ensure!(
            held == Events {
                left: 1,
                right: 0,
                frame_edges: 1,
                key_taps: 1,
                held_frames: 2
            },
            "Continuous hold must persist for exactly two frames without retriggering a click: {held:?}"
        );
        println!("Queued clicks hit both intended targets; a two-frame hold triggered one press.");
        Ok(())
    }
}
#[cfg(all(feature = "native", any(target_os = "linux", windows)))]
fn main() -> anyhow::Result<()> {
    check::run()
}
#[cfg(not(all(feature = "native", any(target_os = "linux", windows))))]
fn main() {}
