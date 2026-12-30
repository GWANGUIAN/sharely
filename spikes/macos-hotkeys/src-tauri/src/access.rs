//! The accessibility permission, secure input, and what is in front.

use std::ptr::null;

use objc2_app_kit::NSWorkspace;
use serde::Serialize;

use crate::ffi::*;

/// Never cached: the user can change it at any time.
pub fn trusted() -> bool {
    unsafe { AXIsProcessTrusted() != 0 }
}

pub fn can_post() -> bool {
    unsafe { CGPreflightPostEventAccess() }
}

/// Shows the system request once and adds the app to the list in System Settings.
pub fn request() -> bool {
    unsafe {
        let keys = [kAXTrustedCheckOptionPrompt];
        let values = [kCFBooleanTrue];
        let options = Owned(CFDictionaryCreate(
            null(),
            keys.as_ptr(),
            values.as_ptr(),
            1,
            &raw const kCFTypeDictionaryKeyCallBacks,
            &raw const kCFTypeDictionaryValueCallBacks,
        ));
        AXIsProcessTrustedWithOptions(options.0) != 0
    }
}

pub const SETTINGS_URL: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";

pub fn secure_input() -> bool {
    unsafe { IsSecureEventInputEnabled() != 0 }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Target {
    pub pid: i32,
    pub bundle: String,
}

impl Target {
    pub fn front() -> Self {
        objc2::rc::autoreleasepool(|_| {
            let Some(app) = NSWorkspace::sharedWorkspace().frontmostApplication() else {
                return Self::default();
            };
            Self {
                pid: app.processIdentifier(),
                bundle: app
                    .bundleIdentifier()
                    .map(|id| id.to_string())
                    .unwrap_or_default(),
            }
        })
    }
}
