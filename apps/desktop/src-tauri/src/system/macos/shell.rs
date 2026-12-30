//! What macOS does for other programs: opening things, names and marks.

use std::ffi::CString;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use objc2::rc::autoreleasepool;
use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSArray, NSBundle, NSString, NSURL, NSUserDefaults, ns_string};

use super::ffi::*;

/// Nothing for a program that is not in an app, such as a test.
pub fn bundle_id() -> Option<String> {
    let bundle = NSBundle::mainBundle();
    let is_app = bundle.bundlePath().to_string().ends_with(".app");
    is_app.then(|| bundle.bundleIdentifier().map(|id| id.to_string()))?
}

pub fn is_bundled() -> bool {
    bundle_id().is_some()
}

/// Before the first window. The system would otherwise open the windows of the last time again, also
/// the small ones, and also when the app starts with the Mac.
pub fn prepare_process() {
    let defaults = NSUserDefaults::standardUserDefaults();
    defaults.setBool_forKey(false, ns_string!("NSQuitAlwaysKeepsWindows"));
}

/// Nothing holds the profile of an earlier webview here.
pub const fn free_profile(_: &Path) {}

/// As in the system settings, under "About".
pub fn device_name() -> Option<String> {
    let name =
        Owned(unsafe { SCDynamicStoreCopyComputerName(std::ptr::null(), std::ptr::null_mut()) });
    if name.0.is_null() {
        return None;
    }
    let name = unsafe { &*name.0.cast::<NSString>() }.to_string();
    (!name.is_empty()).then_some(name)
}

const QUARANTINE: &std::ffi::CStr = c"com.apple.quarantine";

/// As browsers do, so that the system checks a program before it runs. Disks without room for the
/// mark just do not get one.
pub fn mark_as_downloaded(path: &Path) {
    const DOWNLOADED: &str = "0081";
    let time = SystemTime::now().duration_since(UNIX_EPOCH);
    let time = time.unwrap_or_default().as_secs();
    let mark = format!("{DOWNLOADED};{time:08x};Sharely;");
    if let Ok(path) = CString::new(path.as_os_str().as_bytes()) {
        unsafe {
            setxattr(
                path.as_ptr(),
                QUARANTINE.as_ptr(),
                mark.as_ptr().cast(),
                mark.len(),
                0,
                0,
            )
        };
    }
}

/// Kinds that run something, or change the system, when they are opened.
const PROGRAMS: [&str; 40] = [
    "action",
    "app",
    "applescript",
    "bash",
    "command",
    "csh",
    "dmg",
    "fileloc",
    "fish",
    "inetloc",
    "ipa",
    "iso",
    "jar",
    "jnlp",
    "js",
    "kext",
    "ksh",
    "mobileconfig",
    "mpkg",
    "osax",
    "php",
    "pkg",
    "pl",
    "plugin",
    "prefpane",
    "py",
    "pyc",
    "rb",
    "saver",
    "scpt",
    "scptd",
    "sh",
    "shortcut",
    "tcl",
    "term",
    "terminal",
    "tool",
    "webloc",
    "workflow",
    "zsh",
];

fn is_program(path: &Path) -> bool {
    let extension = path.extension().unwrap_or_default().to_string_lossy();
    let extension = extension.to_lowercase();
    // Without an extension, the system goes by this permission.
    let is_executable = || {
        path.metadata()
            .is_ok_and(|file| file.permissions().mode() & 0o111 != 0)
    };
    PROGRAMS.contains(&extension.as_str()) || is_executable()
}

/// Shows a program in its folder instead of running it.
pub fn open_file(path: &Path) -> bool {
    autoreleasepool(|_| {
        let Some(name) = path.to_str() else {
            return false;
        };
        let url = NSURL::fileURLWithPath(&NSString::from_str(name));
        let workspace = NSWorkspace::sharedWorkspace();
        if is_program(path) || !workspace.openURL(&url) {
            // Also when no app is known for it.
            workspace.activateFileViewerSelectingURLs(&NSArray::from_retained_slice(&[url]));
        }
        true
    })
}

/// Only for addresses that were checked before.
pub fn open_link(url: &url::Url) -> bool {
    autoreleasepool(|_| {
        NSURL::URLWithString(&NSString::from_str(url.as_str()))
            .is_some_and(|url| NSWorkspace::sharedWorkspace().openURL(&url))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_folder::TestFolder;

    #[test]
    fn a_downloaded_file_has_the_mark_of_the_system() {
        let folder = TestFolder::new();
        let path = folder.join("받은 파일.txt");
        std::fs::write(&path, "x").expect("writes");
        mark_as_downloaded(&path);
        let name = CString::new(path.as_os_str().as_bytes()).expect("a name");
        let mut mark = [0u8; 64];
        let (name, length) = (name.as_ptr(), mark.len());
        let into = mark.as_mut_ptr().cast();
        let read = unsafe { getxattr(name, QUARANTINE.as_ptr(), into, length, 0, 0) };
        let read = usize::try_from(read).expect("a mark");
        let mark = std::str::from_utf8(&mark[..read]).expect("plain text");
        assert!(mark.starts_with("0081;") && mark.contains(";Sharely;"));
    }

    #[test]
    fn programs_are_told_apart_from_documents() {
        let folder = TestFolder::new();
        let make = |name: &str, mode| {
            let path = folder.join(name);
            std::fs::write(&path, "x").expect("writes");
            let permissions = std::fs::Permissions::from_mode(mode);
            std::fs::set_permissions(&path, permissions).expect("sets");
            path
        };
        assert!(is_program(&make("a.COMMAND", 0o644)));
        assert!(is_program(&make("installer.pkg", 0o644)));
        assert!(is_program(&make("tool", 0o755)));
        assert!(!is_program(&make("tool.txt", 0o644)));
        assert!(!is_program(&make("사진.png", 0o644)));
    }
}
