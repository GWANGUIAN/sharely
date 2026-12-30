//! The icon next to the clock.

use std::sync::{Mutex, PoisonError};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::system::{self, TRAY_IS_TEMPLATE, TRAY_OPENS_MENU, TrayLook};
use crate::windows;

/// In the language of the app, which only the page knows.
#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TrayState {
    pub open: String,
    pub quit: String,
    pub tooltip: String,
    pub is_online: bool,
}

struct Tray {
    icon: TrayIcon,
    open: MenuItem<Wry>,
    quit: MenuItem<Wry>,
    shown: Mutex<Option<(TrayLook, bool)>>,
    is_online: Mutex<bool>,
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    // Until the page tells the language, which takes a moment.
    let open = MenuItem::with_id(app, "open", "Sharely", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let icon = TrayIconBuilder::with_id("sharely")
        .tooltip("Sharely")
        .menu(&menu)
        .show_menu_on_left_click(TRAY_OPENS_MENU)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => windows::show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|icon, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
                && !TRAY_OPENS_MENU
            {
                windows::show_main(icon.app_handle());
            }
        })
        .build(app)?;
    app.manage(Tray {
        icon,
        open,
        quit,
        shown: Mutex::new(None),
        is_online: Mutex::new(false),
    });
    refresh(app);
    Ok(())
}

pub fn update(app: &AppHandle, state: &TrayState) {
    let tray = app.state::<Tray>();
    // An icon with an old text still works.
    let _ = tray.open.set_text(&state.open);
    let _ = tray.quit.set_text(&state.quit);
    let _ = tray.icon.set_tooltip(Some(&state.tooltip));
    *tray
        .is_online
        .lock()
        .unwrap_or_else(PoisonError::into_inner) = state.is_online;
    refresh(app);
}

/// Follows the theme and the scale of the taskbar.
pub fn refresh(app: &AppHandle) {
    let Some(tray) = app.try_state::<Tray>() else {
        return;
    };
    let is_online = *tray
        .is_online
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    let look = system::tray_look();
    let mut shown = tray.shown.lock().unwrap_or_else(PoisonError::into_inner);
    if *shown == Some((look, is_online)) {
        return;
    }
    let icon = system::tray_picture(look, is_online);
    let is_set = if TRAY_IS_TEMPLATE {
        tray.icon.set_icon_templated(icon)
    } else {
        tray.icon.set_icon(icon)
    };
    if is_set.is_ok() {
        *shown = Some((look, is_online));
    }
}
