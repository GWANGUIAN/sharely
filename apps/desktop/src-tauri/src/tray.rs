//! The icon next to the clock.

use std::io::Cursor;
use std::sync::{Mutex, PoisonError};

use ico::IconDir;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::system::{self, TrayLook};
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

macro_rules! icon {
    ($name:literal) => {
        include_bytes!(concat!("../../../../packages/brand/icons/", $name)).as_slice()
    };
}

fn file_for(is_light: bool, is_online: bool) -> &'static [u8] {
    match (is_light, is_online) {
        (false, true) => icon!("tray.ico"),
        (true, true) => icon!("tray-light.ico"),
        (false, false) => icon!("tray-offline.ico"),
        (true, false) => icon!("tray-offline-light.ico"),
    }
}

/// The smallest picture that does not have to be made larger.
fn picture(file: &[u8], size: u32) -> Option<Image<'static>> {
    let folder = IconDir::read(Cursor::new(file)).ok()?;
    let entries = folder.entries();
    let fits = entries.iter().filter(|entry| entry.width() >= size);
    let entry = fits
        .min_by_key(|entry| entry.width())
        .or_else(|| entries.iter().max_by_key(|entry| entry.width()))?;
    let image = entry.decode().ok()?;
    let (width, height) = (image.width(), image.height());
    Some(Image::new_owned(image.rgba_data().to_vec(), width, height))
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    // Until the page tells the language, which takes a moment.
    let open = MenuItem::with_id(app, "open", "Sharely", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let icon = TrayIconBuilder::with_id("sharely")
        .tooltip("Sharely")
        .menu(&menu)
        .show_menu_on_left_click(false)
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
    let icon = picture(file_for(look.is_light, is_online), look.size);
    if tray.icon.set_icon(icon).is_ok() {
        *shown = Some((look, is_online));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_scale_gets_a_picture_of_its_own_size() {
        // 100, 125, 150 and 200 % of 16 pixels, then larger than anything in the file.
        for (size, expected) in [(16, 16), (20, 20), (24, 24), (28, 32), (32, 32), (40, 32)] {
            for (is_light, is_online) in
                [(true, true), (true, false), (false, true), (false, false)]
            {
                let image = picture(file_for(is_light, is_online), size).expect("a picture");
                assert_eq!((image.width(), image.height()), (expected, expected));
            }
        }
    }
}
