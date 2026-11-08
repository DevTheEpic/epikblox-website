//! Native Windows model import/export. The editor owns the selected target disk path.
#[cfg(windows)]
pub(super) fn model_path(save: bool) -> anyhow::Result<Option<std::path::PathBuf>> {
    use std::{ffi::{c_void,OsString},os::windows::ffi::OsStringExt,ptr};
    #[repr(C)]
    struct FileDialog {
        size:u32, owner:*mut c_void, instance:*mut c_void, filter:*const u16, custom:*mut u16,
        custom_len:u32, filter_index:u32, file:*mut u16, file_len:u32, title_file:*mut u16,
        title_len:u32, initial:*const u16, title:*const u16, flags:u32, offset:u16, extension:u16,
        default_extension:*const u16, custom_data:isize, hook:*mut c_void, template:*const u16,
        reserved:*mut c_void, reserved_word:u32, extra_flags:u32,
    }
    #[link(name="comdlg32")]
    unsafe extern "system" {
        fn GetSaveFileNameW(dialog:*mut FileDialog)->i32;
        fn GetOpenFileNameW(dialog:*mut FileDialog)->i32;
        fn CommDlgExtendedError()->u32;
    }
    let mut buffer=vec![0u16;32768];
    let filter:Vec<_>="Epikblox model (*.epikmodel)\0*.epikmodel\0\0".encode_utf16().collect();
    let extension:Vec<_>="epikmodel\0".encode_utf16().collect();
    let title:Vec<_>=if save{"Save Selection as Model\0"}else{"Insert Model from File\0"}.encode_utf16().collect();
    let mut form:FileDialog=unsafe{std::mem::zeroed()};
    form.size=std::mem::size_of::<FileDialog>() as u32;
    form.owner=unsafe{raylib_sys::GetWindowHandle()};
    form.filter=filter.as_ptr();form.filter_index=1;
    form.file=buffer.as_mut_ptr();form.file_len=buffer.len() as u32;
    form.title=title.as_ptr();form.default_extension=extension.as_ptr();form.initial=ptr::null();
    // Explorer-style dialog, require an existing directory, preserve the process working directory.
    form.flags=0x80000|0x800|0x8|if save{0x2}else{0x1000};
    let ok=unsafe{if save{GetSaveFileNameW(&mut form)}else{GetOpenFileNameW(&mut form)}};
    if ok==0 {
        let err=unsafe{CommDlgExtendedError()};anyhow::ensure!(err==0,"File dialog error {err}");return Ok(None);
    }
    let len=buffer.iter().position(|&c|c==0).unwrap_or(buffer.len());
    Ok(Some(OsString::from_wide(&buffer[..len]).into()))
}
#[cfg(not(windows))]
pub(super) fn model_path(_save:bool)->anyhow::Result<Option<std::path::PathBuf>>{
    anyhow::bail!("The native file picker is available in Epikblox Windows.")
}
