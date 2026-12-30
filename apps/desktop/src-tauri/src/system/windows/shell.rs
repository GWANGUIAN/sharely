//! What Windows does for other programs: opening things, names and marks.

use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
use std::ptr::null;

use windows_sys::Win32::System::SystemInformation::{
    ComputerNamePhysicalDnsHostname, GetComputerNameExW,
};
use windows_sys::Win32::UI::Shell::{
    AssocIsDangerous, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW,
    SetCurrentProcessExplicitAppUserModelID, ShellExecuteExW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

use super::clipboard::wide;
use crate::system::APP_ID;

/// Before the first window. The shortcut of the installer has the same name, so that the window
/// belongs to it in the taskbar, and notifications get its icon.
pub fn prepare_process() {
    unsafe { SetCurrentProcessExplicitAppUserModelID(wide(APP_ID).as_ptr()) };
}

pub fn device_name() -> Option<String> {
    let mut name = [0u16; 256];
    let mut length = name.len() as u32;
    let done = unsafe {
        GetComputerNameExW(
            ComputerNamePhysicalDnsHostname,
            name.as_mut_ptr(),
            &mut length,
        )
    };
    let name = String::from_utf16_lossy(&name[..length as usize]);
    (done != 0 && !name.is_empty()).then_some(name)
}

/// As browsers do. File systems without room for the mark just do not get one.
pub fn mark_as_downloaded(path: &Path) {
    let mut mark = path.as_os_str().to_owned();
    mark.push(":Zone.Identifier");
    let _ = std::fs::write(mark, "[ZoneTransfer]\r\nZoneId=3\r\n");
}

/// Shows a program in its folder instead of running it.
pub fn open_file(path: &Path) -> bool {
    let extension = path.extension().unwrap_or_default().to_string_lossy();
    let extension = wide(&format!(".{extension}"));
    if unsafe { AssocIsDangerous(extension.as_ptr()) } == 0 {
        return execute(&path.to_string_lossy());
    }
    // Quotes cannot be part of a file name. The usual escaping would confuse Explorer.
    let argument = format!("/select,\"{}\"", path.display());
    Command::new("explorer.exe")
        .raw_arg(argument)
        .spawn()
        .is_ok()
}

/// Only for addresses that were checked before.
pub fn open_link(url: &url::Url) -> bool {
    execute(url.as_str())
}

fn execute(target: &str) -> bool {
    let target = wide(target);
    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
        lpVerb: null(),
        lpFile: target.as_ptr(),
        nShow: SW_SHOWNORMAL,
        ..Default::default()
    };
    unsafe { ShellExecuteExW(&mut info) != 0 }
}
