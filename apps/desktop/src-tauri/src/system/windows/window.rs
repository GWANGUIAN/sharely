//! What the windows need here, beyond what they have everywhere.

use tauri::{AppHandle, WebviewWindow, WebviewWindowBuilder, Wry};
use url::Url;

use super::{apps, snap};

type Builder<'a> = WebviewWindowBuilder<'a, Wry, AppHandle>;

/// The page has to keep its connection while its window is hidden, so the browser must not slow it
/// down. The first three are what the webview turns off anyway.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,\
    CalculateNativeWinOcclusion,IntensiveWakeUpThrottling \
    --disable-background-timer-throttling --disable-renderer-backgrounding";

/// The page draws the whole title bar.
pub fn dress_main(builder: Builder<'_>) -> Builder<'_> {
    builder
        .additional_browser_args(BROWSER_ARGS)
        .decorations(false)
}

/// All windows share one browser, so they need the same arguments.
pub fn dress_overlay(builder: Builder<'_>) -> Builder<'_> {
    dress_main(builder)
}

pub fn is_own_page(url: &Url) -> bool {
    url.host_str() == Some("tauri.localhost")
}

pub const fn prepare_overlay(_: &WebviewWindow, _takes_keys: bool) {}

pub fn show_overlay(window: &WebviewWindow, takes_keys: bool) {
    let _ = window.show();
    if takes_keys {
        let _ = window.set_focus();
    }
}

/// Returns once the app behind it has the focus again, because the next step may paste into it.
pub fn close_panel(panel: &WebviewWindow, behind: Option<isize>) {
    // A person who has clicked somewhere else wants to stay there.
    let is_front = panel
        .hwnd()
        .is_ok_and(|handle| handle.0 as isize == apps::front_window());
    if let (true, Some(behind)) = (is_front, behind) {
        apps::bring_to_front(behind);
    }
    let _ = panel.hide();
}

/// `area` is where the page has drawn the button, in physical pixels.
pub fn place_maximize_button(window: &WebviewWindow, area: [i32; 4], report: snap::Report) {
    let own = window.clone();
    // Windows only lets the thread of the window add something to it.
    let _ = window.run_on_main_thread(move || {
        if let Ok(handle) = own.hwnd() {
            snap::place_maximize_button(handle.0 as isize, area, report);
        }
    });
}
