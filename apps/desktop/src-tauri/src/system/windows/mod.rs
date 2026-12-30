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

pub use apps::{bring_to_front, front_app, front_window, running_apps};
pub use autostart::{is_autostart, set_autostart};
pub use engine::Engine;
pub use events::{tray_look, watch};
pub use notify::Notifier;
pub use profile::free_profile;
pub use secrets::{protect, random_key, unprotect};
pub use shell::{device_name, mark_as_downloaded, open_file, open_link, prepare_process};
pub use snap::place_maximize_button;
