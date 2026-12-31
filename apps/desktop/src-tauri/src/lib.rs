//! The desktop app. The page in the main window runs Sharely itself; this program gives it what a
//! page does not have. `system` holds everything that differs between operating systems.

mod app;
pub mod data;
pub mod files;
pub mod frame;
mod link_title;
mod requests;
pub mod store;
pub mod system;
#[cfg(test)]
mod test_folder;
mod tray;
mod updates;
mod windows;

pub use app::run;
