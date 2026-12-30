//! Whether the app has an icon in the Dock. Kept by the system and not by the page, because it
//! counts before there is a page.

use objc2_foundation::{NSUserDefaults, ns_string};
use tauri::{ActivationPolicy, AppHandle};

pub fn is_in_dock() -> Option<bool> {
    let is_hidden = NSUserDefaults::standardUserDefaults().boolForKey(ns_string!("HidesDockIcon"));
    Some(!is_hidden)
}

/// Without the icon the app has no menu bar either, and only the icon at the top is left.
pub fn set_in_dock(app: &AppHandle, on: bool) -> bool {
    NSUserDefaults::standardUserDefaults().setBool_forKey(!on, ns_string!("HidesDockIcon"));
    let policy = if on {
        ActivationPolicy::Regular
    } else {
        ActivationPolicy::Accessory
    };
    app.set_activation_policy(policy).is_ok()
}
