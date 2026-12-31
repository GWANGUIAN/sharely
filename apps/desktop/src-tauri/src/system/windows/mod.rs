//! The Windows side of `system`.

mod apps;
mod autostart;
mod clipboard;
mod content;
mod engine;
mod events;
mod keys;
mod notify;
mod profile;
mod registry;
mod secrets;
mod shell;
mod snap;
mod tray;
mod unneeded;
mod window;

pub use apps::{front_app, front_window, running_apps};
pub use autostart::{is_autostart, set_autostart};
pub use engine::Engine;
pub use events::{tray_look, watch};
pub use notify::Notifier;
pub use profile::free_profile;
pub use secrets::{protect, random_key, unprotect};
pub use shell::{device_name, mark_as_downloaded, open_file, open_link, prepare_process};
pub use tray::{TRAY_IS_TEMPLATE, TRAY_OPENS_MENU, tray_picture};
pub use unneeded::{
    Handover, access, is_in_dock, is_login_start, open_clipboard_settings, request_access,
    set_in_dock, set_menu, take_over_key,
};
pub use window::{
    close_panel, dress_main, dress_overlay, is_own_page, place_maximize_button, prepare_overlay,
    show_overlay,
};
