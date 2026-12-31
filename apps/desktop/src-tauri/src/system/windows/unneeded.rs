//! What only other systems have.

use serde_json::Value;
use tauri::AppHandle;

use crate::system::Access;

/// Programs may press keys in others here, and may read the clipboard.
pub const fn access() -> Option<Access> {
    None
}

pub fn request_access(_on_granted: impl FnOnce() + Send + 'static) {}

pub const fn open_clipboard_settings() {}

/// There is no menu that belongs to a program and not to its window.
pub fn set_menu(_: &AppHandle, _labels: Value) -> bool {
    false
}

/// A program is in the taskbar whenever it has a window.
pub const fn is_in_dock() -> Option<bool> {
    None
}

pub const fn set_in_dock(_: &AppHandle, _on: bool) -> bool {
    false
}

/// It gets `HIDDEN_ARG` then.
pub const fn is_login_start() -> bool {
    false
}

/// DPAPI belongs to the person and not to one build of the app.
pub struct Handover;

impl Handover {
    pub const fn prepare() -> Self {
        Self
    }

    pub const fn finish(self) {}
}

pub const fn take_over_key() -> Option<std::process::ExitCode> {
    None
}
