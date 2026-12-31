//! Everything that differs between operating systems. The rest of the program only knows what is
//! listed here, so another system is another module with the same names.
//!
//! | Name | What it does |
//! |---|---|
//! | `Engine` | Shortcuts, the selection of the app in front, and the clipboard |
//! | `front_app`, `running_apps` | Names of other programs |
//! | `front_window`, `close_panel` | Gives the focus back after the panel |
//! | `Notifier` | Notifications |
//! | `watch` | Waking up, the network, and the look of the system |
//! | `tray_look`, `tray_picture`, `TRAY_*` | The icon next to the clock |
//! | `open_file`, `open_link` | Hands something to the app for it |
//! | `mark_as_downloaded` | So that the system warns before it runs a program |
//! | `protect`, `unprotect`, `random_key` | Secrets of this user account |
//! | `device_name` | What the person calls this computer |
//! | `dress_main`, `dress_overlay`, `is_own_page` | How the windows are made |
//! | `prepare_overlay`, `show_overlay` | The small windows over other apps |
//! | `place_maximize_button` | The part of the title bar that a page cannot do |
//! | `access`, `request_access`, `open_clipboard_settings` | What the person has to allow |
//! | `set_menu`, `is_in_dock`, `set_in_dock` | The menu and the Dock of macOS |
//! | `set_autostart`, `is_autostart`, `is_login_start` | Starting with the computer |
//! | `Handover`, `take_over_key` | The key, when a new version replaces this one |
//! | `prepare_process`, `free_profile` | Before the first window, and when it cannot be made |

use std::path::PathBuf;

use serde::Serialize;

mod guards;

#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use self::windows::*;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use self::macos::*;

#[cfg(not(any(windows, target_os = "macos")))]
compile_error!("Sharely has no `system` module for this operating system.");

/// The identifier of the app, also for the system.
pub const APP_ID: &str = "app.sharely.desktop";
/// Starts without a window. Passed when the app starts with the computer.
pub const HIDDEN_ARG: &str = "--hidden";

#[derive(Clone, Debug, PartialEq)]
pub enum Content {
    /// Lines end with `\n`.
    Text(String),
    /// An encoded picture, such as PNG.
    Image {
        mime: String,
        bytes: Vec<u8>,
    },
    Files(Vec<PathBuf>),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Snapshot {
    pub content: Content,
    /// The source asked that this is not recorded.
    pub is_protected: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SelectionError {
    Empty,
    Denied,
    Timeout,
    /// The person has not allowed yet that Sharely presses keys in other apps.
    NotAllowed,
    /// The person has turned off that Sharely reads the clipboard.
    ClipboardBlocked,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum HotkeyError {
    Taken,
    Unsupported,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Arrow {
    Left,
    Right,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EngineEvent {
    /// With the number that it was registered with.
    Hotkey(u32),
    /// While the keys of that shortcut are held.
    HotkeyArrow(u32, Arrow),
    /// Once after each `Hotkey` that was registered to be held.
    HotkeyReleased { id: u32, is_same_app: bool },
    /// Another program copied a text.
    Copied { text: String, is_protected: bool },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontApp {
    pub name: String,
    pub is_elevated: bool,
}

/// Whether shortcuts may press keys in other apps.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Access {
    pub is_granted: bool,
    pub list: AccessList,
}

/// Where the settings of the system have it, which has changed over time.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum AccessList {
    Accessibility,
    DeviceControl,
    ProtectionOverride,
}

/// For notifications.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Permission {
    Granted,
    Denied,
    NotAsked,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UnsealError {
    /// Can never be read again.
    Broken,
    /// Maybe later.
    Unavailable,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SystemEvent {
    Woke,
    Online,
    Offline,
    /// The theme or the scale of the screen may be another one.
    LookChanged,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TrayLook {
    pub is_light: bool,
    /// Width of an icon in pixels.
    pub size: u32,
}
