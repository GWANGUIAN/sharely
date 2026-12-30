//! The menu at the top of the screen. Without it, not even ⌘C works in the window.

use serde::Deserialize;
use tauri::menu::{Menu, PredefinedMenuItem as Item, Submenu};
use tauri::{AppHandle, Wry};

/// In the language of the app, which only the page knows.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MenuLabels {
    about: String,
    hide: String,
    hide_others: String,
    show_all: String,
    quit: String,
    edit: String,
    undo: String,
    redo: String,
    cut: String,
    copy: String,
    paste: String,
    select_all: String,
    window: String,
    minimize: String,
    zoom: String,
    full_screen: String,
    close: String,
}

/// The one of Tauri stays when this does not work.
pub fn set_menu(app: &AppHandle, labels: serde_json::Value) -> bool {
    serde_json::from_value(labels).is_ok_and(|labels| {
        make(app, &labels)
            .and_then(|menu| app.set_menu(menu))
            .is_ok()
    })
}

fn make(app: &AppHandle, labels: &MenuLabels) -> tauri::Result<Menu<Wry>> {
    let line = || Item::separator(app);
    let own = Submenu::with_items(
        app,
        "Sharely",
        true,
        &[
            &Item::about(app, Some(&labels.about), None)?,
            &line()?,
            &Item::hide(app, Some(&labels.hide))?,
            &Item::hide_others(app, Some(&labels.hide_others))?,
            &Item::show_all(app, Some(&labels.show_all))?,
            &line()?,
            &Item::quit(app, Some(&labels.quit))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        &labels.edit,
        true,
        &[
            &Item::undo(app, Some(&labels.undo))?,
            &Item::redo(app, Some(&labels.redo))?,
            &line()?,
            &Item::cut(app, Some(&labels.cut))?,
            &Item::copy(app, Some(&labels.copy))?,
            &Item::paste(app, Some(&labels.paste))?,
            &Item::select_all(app, Some(&labels.select_all))?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        &labels.window,
        true,
        &[
            &Item::minimize(app, Some(&labels.minimize))?,
            &Item::maximize(app, Some(&labels.zoom))?,
            &Item::fullscreen(app, Some(&labels.full_screen))?,
            &line()?,
            &Item::close_window(app, Some(&labels.close))?,
        ],
    )?;
    Menu::with_items(app, &[&own, &edit, &window])
}
