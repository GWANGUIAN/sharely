//! The macOS side of `system`.

mod access;
mod apps;
mod autostart;
mod content;
mod dock;
mod engine;
mod events;
mod ffi;
mod handover;
mod hotkeys;
mod keys;
mod layout;
mod main_thread;
mod menu;
mod notify;
mod pasteboard;
mod secrets;
mod shell;
mod tray;
mod windows;

pub use access::{access, open_clipboard_settings, request_access};
pub use apps::{front_app, front_window, running_apps};
pub use autostart::{is_autostart, is_login_start, set_autostart};
pub use dock::{is_in_dock, set_in_dock};
pub use engine::Engine;
pub use events::watch;
pub use handover::{Handover, take_over_key};
pub use menu::set_menu;
pub use notify::Notifier;
pub use secrets::{protect, random_key, unprotect};
pub use shell::{
    device_name, free_profile, mark_as_downloaded, open_file, open_link, prepare_process,
};
pub use tray::{TRAY_IS_TEMPLATE, TRAY_OPENS_MENU, tray_look, tray_picture};
pub use windows::{
    close_panel, dress_main, dress_overlay, is_own_page, place_maximize_button, prepare_overlay,
    show_overlay,
};
