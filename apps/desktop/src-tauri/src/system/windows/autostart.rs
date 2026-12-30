//! Starting with Windows. The installer removes the same values: `installer-hooks.nsh`.
//!
//! The value has the identifier of the app as its name, because an older program that was also
//! called Sharely used the plain name.

use super::registry;
use crate::system::{APP_ID, HIDDEN_ARG};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// Where the task manager notes that the person has turned a program off.
const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";

pub fn is_autostart() -> bool {
    let is_turned_off = registry::read(APPROVED, APP_ID)
        .and_then(|bytes| bytes.first().copied())
        .is_some_and(|state| state & 1 == 1);
    registry::read(RUN, APP_ID).is_some() && !is_turned_off
}

/// Returns whether it worked.
pub fn set_autostart(on: bool) -> bool {
    let is_clean = registry::delete(APPROVED, APP_ID);
    if !on {
        return registry::delete(RUN, APP_ID) && is_clean;
    }
    let Ok(program) = std::env::current_exe() else {
        return false;
    };
    let command = format!("\"{}\" {HIDDEN_ARG}", program.display());
    registry::write_text(RUN, APP_ID, &command) && is_clean
}
