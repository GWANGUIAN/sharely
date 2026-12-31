//! The main window, and the small ones over other apps.

use std::sync::atomic::Ordering;
use std::sync::{Mutex, PoisonError};

use serde_json::Value;
use tauri::webview::Color;
use tauri::window::Monitor;
use tauri::{
    AppHandle, DragDropEvent, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
};

use crate::app::{App, Event, tell};
use crate::system;

pub const MAIN: &str = "main";
const HUD: &str = "hud";
const PANEL: &str = "panel";
const PREVIEW: &str = "preview";
pub const OVERLAYS: [&str; 3] = [HUD, PANEL, PREVIEW];

/// Distance to the edges of the screen in logical pixels. The pages leave room for a shadow, so what
/// can be seen is 12 pixels further in.
const MARGIN: f64 = 4.0;

/// What the small windows show. The page in the main window decides about it.
#[derive(Default)]
pub struct Overlays {
    state: Mutex<Value>,
    /// The window that gets the focus back when the panel closes.
    behind_panel: Mutex<Option<isize>>,
}

impl Overlays {
    pub fn state(&self) -> Value {
        lock(&self.state).clone()
    }
}

fn lock<Value>(mutex: &Mutex<Value>) -> std::sync::MutexGuard<'_, Value> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn page<'a>(
    app: &'a AppHandle,
    label: &str,
    file: &str,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    WebviewWindowBuilder::new(app, label, WebviewUrl::App(file.into()))
        .title("Sharely")
        .visible(false)
        // Links are opened by the system. A page of someone else never runs in here.
        .on_navigation(|url| {
            let is_dev = cfg!(debug_assertions) && url.port() == Some(1420);
            is_dev || system::is_own_page(url)
        })
}

fn overlay<'a>(
    app: &'a AppHandle,
    label: &str,
    file: &str,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    system::dress_overlay(page(app, label, file))
        .inner_size(360.0, 120.0)
        .always_on_top(true)
        .resizable(false)
        .shadow(false)
        .skip_taskbar(true)
        .transparent(true)
}

pub fn create(app: &AppHandle, is_hidden: bool) -> tauri::Result<()> {
    system::dress_main(page(app, MAIN, "index.html"))
        .inner_size(760.0, 720.0)
        .min_inner_size(360.0, 480.0)
        .center()
        // The background of the page, so that nothing flashes before it is there.
        .background_color(Color(7, 16, 31, 255))
        .build()?;
    // The remembered place applies while the window is made, so it does not jump.
    if !is_hidden {
        show_main(app);
    }
    let hud = overlay(app, HUD, "hud.html").focusable(false).build()?;
    system::prepare_overlay(&hud, false);
    let panel = overlay(app, PANEL, "panel.html").build()?;
    system::prepare_overlay(&panel, true);
    let preview = overlay(app, PREVIEW, "preview.html")
        .focusable(false)
        .build()?;
    system::prepare_overlay(&preview, false);
    // There is nothing to press in it, so a click belongs to the app behind it.
    preview.set_ignore_cursor_events(true)?;
    Ok(())
}

/// Nothing to do when a window is gone: then the app is quitting.
fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN)
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn is_main_in_front(app: &AppHandle) -> bool {
    main_window(app).is_some_and(|window| window.is_focused().unwrap_or(false))
}

pub fn on_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    if window.label() != MAIN {
        // Alt+F4 or ⌘W in the panel only closes it. The page hears about it from its lost focus.
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = window.hide();
        }
        return;
    }
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            if app.state::<App>().keeps_running.load(Ordering::Relaxed) {
                api.prevent_close();
                let _ = window.hide();
                tell(app, Event::Lifecycle { event: "paused" });
                tell(app, Event::Hidden);
            } else {
                app.exit(0);
            }
        }
        WindowEvent::Focused(is_focused) => {
            let event = if *is_focused { "resumed" } else { "paused" };
            tell(app, Event::Lifecycle { event });
        }
        WindowEvent::Resized(_) => {
            let is_maximized = window.is_maximized().unwrap_or(false);
            let is_full_screen = window.is_fullscreen().unwrap_or(false);
            tell(
                app,
                Event::Size {
                    is_maximized,
                    is_full_screen,
                },
            );
        }
        WindowEvent::ScaleFactorChanged { .. } => crate::tray::refresh(app),
        WindowEvent::DragDrop(drop) => match drop {
            DragDropEvent::Enter { .. } => tell(app, Event::FilesOver),
            DragDropEvent::Leave => tell(app, Event::FilesLeft),
            DragDropEvent::Drop { paths, .. } => {
                let files = app.state::<App>().data.files.grant(paths);
                tell(app, Event::FilesDropped { files });
            }
            _ => {}
        },
        _ => {}
    }
}

/// Passes on what the small windows show, and hides those with nothing to show. The others appear
/// once their page has measured itself.
pub fn set_overlays(app: &AppHandle, state: Value) {
    let overlays = &app.state::<App>().overlays;
    let is_open = |state: &Value, name: &str| state.get(name).is_some_and(|part| !part.is_null());
    let has_panel = is_open(&state, PANEL);
    let had_panel = is_open(&overlays.state(), PANEL);
    *lock(&overlays.state) = state.clone();
    if has_panel && !had_panel {
        *lock(&overlays.behind_panel) = Some(system::front_window());
    }
    if !has_panel && had_panel {
        let behind = lock(&overlays.behind_panel).take();
        if let Some(panel) = app.get_webview_window(PANEL) {
            system::close_panel(&panel, behind);
        }
    }
    for label in [HUD, PREVIEW] {
        if !is_open(&state, label)
            && let Some(window) = app.get_webview_window(label)
        {
            let _ = window.hide();
        }
    }
    for label in OVERLAYS {
        let _ = app.emit_to(label, "overlay", &state);
    }
}

/// The page of a small window has something to show, and knows how large it is.
pub fn show_overlay(window: &WebviewWindow, width: f64, height: f64) {
    let app = window.app_handle();
    let state = app.state::<App>().overlays.state();
    if state.get(window.label()).is_none_or(Value::is_null) {
        return; // Closed again in the meantime.
    }
    let _ = window.set_size(LogicalSize::new(width, height));
    let is_visible = window.is_visible().unwrap_or(false);
    if window.label() == HUD {
        if let Some(monitor) = window.primary_monitor().ok().flatten() {
            let _ = window.set_position(corner_of(&monitor, width, height));
        }
        system::show_overlay(window, false);
    } else if !is_visible {
        let is_panel = window.label() == PANEL;
        let place = if is_panel {
            near_pointer
        } else {
            in_the_middle
        };
        if let Some(position) = place(app, width, height) {
            let _ = window.set_position(position);
            // Moving to a screen with another scale can change the size.
            let _ = window.set_size(LogicalSize::new(width, height));
        }
        system::show_overlay(window, is_panel);
    }
}

fn corner_of(monitor: &Monitor, width: f64, height: f64) -> PhysicalPosition<i32> {
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    let end = |start: i32, length: u32, own: f64| {
        start + length as i32 - ((own + MARGIN) * scale).round() as i32
    };
    PhysicalPosition::new(
        end(area.position.x, area.size.width, width),
        end(area.position.y, area.size.height, height),
    )
}

/// The screen that the person most likely looks at.
fn monitor_of_pointer(app: &AppHandle, pointer: PhysicalPosition<f64>) -> Option<Monitor> {
    app.monitor_from_point(pointer.x, pointer.y)
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten())
}

fn in_the_middle(app: &AppHandle, width: f64, height: f64) -> Option<PhysicalPosition<i32>> {
    let monitor = monitor_of_pointer(app, app.cursor_position().ok()?)?;
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    Some(PhysicalPosition::new(
        middle(area.position.x, area.size.width, width * scale),
        middle(area.position.y, area.size.height, height * scale),
    ))
}

fn middle(start: i32, length: u32, own: f64) -> i32 {
    start + ((f64::from(length) - own) / 2.0).round() as i32
}

fn near_pointer(app: &AppHandle, width: f64, height: f64) -> Option<PhysicalPosition<i32>> {
    let pointer = app.cursor_position().ok()?;
    let monitor = monitor_of_pointer(app, pointer)?;
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    let place = |pointer: f64, start: i32, length: u32, own: f64| {
        fit(
            pointer,
            f64::from(start),
            f64::from(length),
            own * scale,
            scale,
        )
        .round() as i32
    };
    Some(PhysicalPosition::new(
        place(pointer.x, area.position.x, area.size.width, width),
        place(pointer.y, area.position.y, area.size.height, height),
    ))
}

/// Next to the pointer, but always as a whole on the screen.
fn fit(pointer: f64, start: f64, length: f64, own: f64, scale: f64) -> f64 {
    let first = start + MARGIN * scale;
    let last = start + length - own - MARGIN * scale;
    pointer.min(last).max(first)
}

/// Where the page has drawn the maximize button, in physical pixels.
pub fn place_maximize_button(app: &AppHandle, area: [i32; 4]) {
    if let Some(window) = main_window(app) {
        let app = app.clone();
        let report = move |state| tell(&app, Event::MaximizeButton { state });
        system::place_maximize_button(&window, area, Box::new(report));
    }
}

pub enum WindowAction {
    Minimize,
    ToggleMaximize,
    Close,
}

pub fn act(app: &AppHandle, action: &WindowAction) {
    let Some(window) = main_window(app) else {
        return;
    };
    let _ = match action {
        WindowAction::Minimize => window.minimize(),
        WindowAction::ToggleMaximize if window.is_maximized().unwrap_or(false) => {
            window.unmaximize()
        }
        WindowAction::ToggleMaximize => window.maximize(),
        WindowAction::Close => window.close(),
    };
}

pub fn is_main_maximized(app: &AppHandle) -> bool {
    main_window(app).is_some_and(|window| window.is_maximized().unwrap_or(false))
}

pub fn is_main_full_screen(app: &AppHandle) -> bool {
    main_window(app).is_some_and(|window| window.is_fullscreen().unwrap_or(false))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_preview_is_in_the_middle_of_its_screen() {
        assert_eq!(middle(0, 1920, 440.0), 740);
        // A second screen on the left.
        assert_eq!(middle(-2880, 2880, 660.0), -1770);
    }

    #[test]
    fn the_panel_stays_on_the_screen() {
        let place = |pointer| fit(pointer, 0.0, 1920.0, 360.0, 1.0);
        assert_eq!(place(500.0), 500.0);
        assert_eq!(place(1900.0), 1556.0);
        assert_eq!(place(-5.0), 4.0);
        // A second screen on the left, at 150 %.
        assert_eq!(fit(-10.0, -2880.0, 2880.0, 540.0, 1.5), -546.0);
        // Larger than the screen: the start with the search field counts.
        assert_eq!(fit(50.0, 0.0, 300.0, 360.0, 1.0), 4.0);
    }
}
