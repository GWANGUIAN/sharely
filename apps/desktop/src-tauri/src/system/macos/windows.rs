//! What the windows need here, beyond what they have everywhere.

use objc2::runtime::{AnyClass, AnyObject};
use objc2::{ClassType, MainThreadOnly, define_class};
use objc2_app_kit::{
    NSPanel, NSStatusWindowLevel, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask,
};
use objc2_foundation::NSObjectProtocol;
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::{AppHandle, LogicalPosition, TitleBarStyle, WebviewWindow, WebviewWindowBuilder, Wry};
use url::Url;

type Builder<'a> = WebviewWindowBuilder<'a, Wry, AppHandle>;

/// The buttons in the middle of a title bar with the height that the page draws.
const BUTTONS: LogicalPosition<f64> = LogicalPosition::new(14.0, 20.0);

/// The three buttons are those of the system. The page draws the rest: `MAC_TITLE_BAR` in `title-bar.tsx`.
pub fn dress_main(builder: Builder<'_>) -> Builder<'_> {
    keeps_running(builder)
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(BUTTONS)
}

pub fn dress_overlay(builder: Builder<'_>) -> Builder<'_> {
    // One click is enough, although another app is in front.
    keeps_running(builder)
        .decorations(false)
        .accept_first_mouse(true)
}

/// The page has to keep its connection while its window is hidden.
fn keeps_running(builder: Builder<'_>) -> Builder<'_> {
    builder.background_throttling(BackgroundThrottlingPolicy::Disabled)
}

pub fn is_own_page(url: &Url) -> bool {
    url.scheme() == "tauri" && url.host_str() == Some("localhost")
}

define_class!(
    /// Takes keys without taking the place of the app in front.
    // SAFETY: Both only answer a question. There are no instance variables, see `become_panel`.
    #[unsafe(super(NSPanel))]
    #[thread_kind = MainThreadOnly]
    #[name = "SharelyPanel"]
    struct KeyPanel;

    unsafe impl NSObjectProtocol for KeyPanel {}

    impl KeyPanel {
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key(&self) -> bool {
            true
        }

        #[unsafe(method(canBecomeMainWindow))]
        fn can_become_main(&self) -> bool {
            false
        }
    }
);

define_class!(
    /// Never takes keys.
    // SAFETY: As above.
    #[unsafe(super(NSPanel))]
    #[thread_kind = MainThreadOnly]
    #[name = "SharelyMessage"]
    struct SilentPanel;

    unsafe impl NSObjectProtocol for SilentPanel {}

    impl SilentPanel {
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key(&self) -> bool {
            false
        }

        #[unsafe(method(canBecomeMainWindow))]
        fn can_become_main(&self) -> bool {
            false
        }
    }
);

fn with_window(window: &WebviewWindow, work: impl FnOnce(&NSWindow) + Send + 'static) {
    let own = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(handle) = own.ns_window()
            && let Some(window) = unsafe { handle.cast::<NSWindow>().as_ref() }
        {
            work(window);
        }
    });
}

/// Over every app, on every desktop and next to an app that fills the screen.
pub fn prepare_overlay(window: &WebviewWindow, takes_keys: bool) {
    with_window(window, move |window| {
        become_panel(window, takes_keys);
        window.setStyleMask(window.styleMask() | NSWindowStyleMask::NonactivatingPanel);
        window.setLevel(NSStatusWindowLevel);
        window.setHidesOnDeactivate(false);
        window.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::IgnoresCycle,
        );
    });
}

/// Only a panel can take keys while another app stays in front, and Tauri makes plain windows.
fn become_panel(window: &NSWindow, takes_keys: bool) {
    let class = if takes_keys {
        KeyPanel::class()
    } else {
        SilentPanel::class()
    };
    // A panel has no more room for itself than a window. Otherwise it stays what it is.
    if class.instance_size() <= AnyClass::instance_size(NSWindow::class()) {
        // SAFETY: Every method of a window is there, and none expects more memory.
        unsafe {
            AnyObject::set_class(
                (&raw const *window)
                    .cast::<AnyObject>()
                    .as_ref()
                    .expect("a window"),
                class,
            )
        };
    }
}

pub fn show_overlay(window: &WebviewWindow, takes_keys: bool) {
    with_window(window, move |window| {
        window.orderFrontRegardless();
        if takes_keys {
            window.makeKeyWindow();
        }
    });
}

/// The app behind the panel was in front all the time.
pub fn close_panel(panel: &WebviewWindow, _behind: Option<isize>) {
    let _ = panel.hide();
}

/// The system has a button of its own.
pub fn place_maximize_button(
    _: &WebviewWindow,
    _area: [i32; 4],
    _report: Box<dyn Fn(&'static str) + Send + Sync>,
) {
}
