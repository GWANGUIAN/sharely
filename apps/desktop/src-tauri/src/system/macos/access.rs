//! The permissions to press keys in other apps and to read the clipboard.
//!
//! macOS 27.3 has moved the first one to another list, where it can also be given for single apps.
//! Nothing here is remembered, because the person can change it at any time.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use objc2::msg_send;
use objc2_app_kit::{NSPasteboard, NSWorkspace};
use objc2_foundation::{NSOperatingSystemVersion, NSProcessInfo, NSString, NSURL};

use super::ffi::*;
use super::main_thread::on_main;
use crate::system::{Access, AccessList};

/// The system does not tell when it changes.
const POLL: Duration = Duration::from_millis(500);
/// Long enough to find the place in the settings. After that, using a shortcut asks again.
const PATIENCE: Duration = Duration::from_secs(600);

const TARGET: &std::ffi::CStr = c"kAXTrustedCheckOptionTargetBundleIdentifier";
const ALL_APPS: &std::ffi::CStr = c"kAXTrustedCheckTargetAllApplications";

fn is_at_least(major: isize, minor: isize) -> bool {
    NSProcessInfo::processInfo().isOperatingSystemAtLeastVersion(NSOperatingSystemVersion {
        majorVersion: major,
        minorVersion: minor,
        patchVersion: 0,
    })
}

/// What the list is called in the settings of this system.
fn list() -> AccessList {
    if is_at_least(27, 3) {
        AccessList::ProtectionOverride
    } else if is_at_least(27, 0) {
        AccessList::DeviceControl
    } else {
        AccessList::Accessibility
    }
}

pub fn access() -> Option<Access> {
    let is_granted = match newer_constant(ALL_APPS) {
        Some(all) => is_trusted_for(all),
        None => unsafe { AXIsProcessTrusted() != 0 },
    };
    Some(Access {
        is_granted,
        list: list(),
    })
}

/// Whether keys may be sent to this app. The plain check also says yes when only another one is
/// allowed.
pub fn may_control(bundle: &str) -> bool {
    let is_trusted_somewhere = unsafe { AXIsProcessTrusted() != 0 };
    is_trusted_somewhere && is_trusted_for(bridged(&*NSString::from_str(bundle)))
}

fn is_trusted_for(target: Ref) -> bool {
    match newer_constant(TARGET) {
        Some(key) => unsafe { AXIsProcessTrustedWithOptions(dictionary(&[(key, target)]).0) != 0 },
        None => unsafe { AXIsProcessTrusted() != 0 },
    }
}

fn is_granted() -> bool {
    access().is_some_and(|access| access.is_granted)
}

/// Shows the question of the system, which also puts the app on its list. Calls back once when the
/// permission is there.
pub fn request_access(on_granted: impl FnOnce() + Send + 'static) {
    let mut options = vec![(unsafe { kAXTrustedCheckOptionPrompt }, unsafe {
        kCFBooleanTrue
    })];
    if let (Some(key), Some(all)) = (newer_constant(TARGET), newer_constant(ALL_APPS)) {
        options.push((key, all));
    }
    unsafe { AXIsProcessTrustedWithOptions(dictionary(&options).0) };
    // The question has a button for it. Since 27.3 it is not known whether the question still comes.
    if list() == AccessList::ProtectionOverride {
        open_settings("Privacy_Accessibility");
    }
    wait_until_granted(on_granted);
}

pub fn open_clipboard_settings() {
    open_settings("Privacy_Pasteboard");
}

/// Unknown names open the page above, with all the lists.
fn open_settings(part: &str) {
    let address = format!("x-apple.systempreferences:com.apple.preference.security?{part}");
    if let Some(url) = NSURL::URLWithString(&NSString::from_str(&address)) {
        NSWorkspace::sharedWorkspace().openURL(&url);
    }
}

/// Only one of them looks at a time.
fn wait_until_granted(on_granted: impl FnOnce() + Send + 'static) {
    static IS_WATCHING: AtomicBool = AtomicBool::new(false);
    if is_granted() || IS_WATCHING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        let start = Instant::now();
        while start.elapsed() < PATIENCE && !is_granted() {
            std::thread::sleep(POLL);
        }
        IS_WATCHING.store(false, Ordering::SeqCst);
        if is_granted() {
            on_granted();
        }
    });
}

/// The person has turned reading off for this app. When the system would ask first, reading waits
/// for the answer.
pub fn is_clipboard_blocked() -> bool {
    const ALWAYS_DENY: isize = 3;
    if !is_at_least(15, 4) {
        return false;
    }
    // AppKit throws on other threads.
    let behavior: Option<isize> =
        on_main(|_| unsafe { msg_send![&*NSPasteboard::generalPasteboard(), accessBehavior] });
    behavior == Some(ALWAYS_DENY)
}
