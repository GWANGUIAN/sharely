//! Spike app. `--control` reads JSON commands from stdin and writes events to stdout.

use std::io::BufRead;
use std::path::PathBuf;
use std::sync::Mutex;

use serde_json::json;
use spike::engine::{Command, Config, Engine, Event};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

struct App {
    engine: Mutex<Option<Engine>>,
    config: Mutex<Config>,
    path: PathBuf,
    /// The window that gets the paste when the quick panel closes.
    previous: Mutex<isize>,
}

impl App {
    fn send(&self, command: Command) {
        if let Some(engine) = self.engine.lock().expect("engine lock").as_ref() {
            engine.send(command);
        }
    }

    fn save(&self) {
        let config = self.config.lock().expect("config lock");
        let json = serde_json::to_string_pretty(&*config).expect("config is plain data");
        if let Err(error) = std::fs::write(&self.path, json) {
            print(&json!({ "event": "save_failed", "error": error.to_string() }));
        }
    }
}

fn print(value: &impl serde::Serialize) {
    println!(
        "{}",
        serde_json::to_string(value).expect("events are plain data")
    );
}

#[tauri::command]
fn engine(app: tauri::State<App>, command: Command) {
    if let Command::Configure { config } = &command {
        *app.config.lock().expect("config lock") = config.clone();
        app.save();
    }
    app.send(command);
}

#[tauri::command]
fn config(app: tauri::State<App>) -> Config {
    app.config.lock().expect("config lock").clone()
}

/// `x`, `y`, `width` and `height` are physical pixels measured by the page.
#[tauri::command]
fn place_snap(
    window: WebviewWindow,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<(), String> {
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let Ok(parent) = target.hwnd() else { return };
            let page = target.clone();
            let report = Box::new(move |state| {
                let _ = page.emit("snap", state);
            });
            spike::snap::place(parent.0 as HWND, x, y, width, height, report);
        })
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn choose_from_panel(app: tauri::State<App>, window: WebviewWindow) {
    let _ = window.hide();
    let previous = *app.previous.lock().expect("previous lock");
    app.send(Command::PasteInto { window: previous });
}

fn on_event(app: &AppHandle, event: Event) {
    print(&event);
    let state = app.state::<App>();
    if let Event::Bound { copy, paste } = &event {
        {
            let mut config = state.config.lock().expect("config lock");
            config.copy = *copy;
            config.paste = *paste;
        }
        state.save();
    }
    let _ = app.emit("engine", &event);
    if matches!(event, Event::Copy(_) | Event::Paste(_)) {
        show_toast(app);
    }
}

fn show_toast(app: &AppHandle) {
    let Some(toast) = app.get_webview_window("toast") else {
        return;
    };
    if let Ok(Some(monitor)) = toast.primary_monitor() {
        let area = monitor.work_area();
        let size = toast.outer_size().unwrap_or_default();
        let _ = toast.set_position(tauri::PhysicalPosition::new(
            area.position.x + area.size.width as i32 - size.width as i32 - 16,
            area.position.y + area.size.height as i32 - size.height as i32 - 16,
        ));
    }
    let _ = toast.show();
}

fn open_panel(app: &AppHandle) {
    let previous = unsafe { GetForegroundWindow() } as isize;
    *app.state::<App>().previous.lock().expect("previous lock") = previous;
    if let Some(panel) = app.get_webview_window("panel") {
        let _ = panel.show();
        let _ = panel.set_focus();
        let _ = panel.emit("panel", ());
    }
}

fn read_commands(app: AppHandle) {
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        match serde_json::from_str::<Command>(&line) {
            Ok(Command::Quit) => break,
            Ok(command) => engine(app.state(), command),
            Err(error) => print(&json!({ "event": "bad_command", "error": error.to_string() })),
        }
    }
    app.state::<App>().send(Command::Quit);
    app.exit(0);
}

fn main() {
    let control = std::env::args().any(|arg| arg == "--control");
    let path = std::env::var_os("SPIKE_CONFIG").map_or_else(
        || std::env::temp_dir().join("sharely-spike.json"),
        PathBuf::from,
    );
    let saved: Config = std::fs::read_to_string(&path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();

    let result = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(App {
            engine: Mutex::new(None),
            config: Mutex::new(saved.clone()),
            path,
            previous: Mutex::new(0),
        })
        .invoke_handler(tauri::generate_handler![
            engine,
            config,
            place_snap,
            choose_from_panel
        ])
        .setup(move |app| {
            // Test runs use their own profile. A crashed run can keep the default one locked.
            let profile = std::env::var_os("SPIKE_WEBVIEW").map_or_else(
                || app.path().app_local_data_dir(),
                |path| Ok(PathBuf::from(path)),
            )?;
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Sharely Spike")
                .inner_size(720.0, 560.0)
                .min_inner_size(330.0, 300.0)
                .data_directory(profile.clone())
                .decorations(false)
                .focused(!control)
                .build()?;
            WebviewWindowBuilder::new(app, "toast", WebviewUrl::App("toast.html".into()))
                .title("Sharely Spike toast")
                .inner_size(320.0, 72.0)
                .data_directory(profile.clone())
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .focusable(false)
                .focused(false)
                .visible(false)
                .build()?;
            WebviewWindowBuilder::new(app, "panel", WebviewUrl::App("panel.html".into()))
                .title("Sharely Spike panel")
                .inner_size(360.0, 200.0)
                .data_directory(profile.clone())
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(false)
                .center()
                .build()?;

            let handle = app.handle().clone();
            let engine = Engine::start(saved, move |event| on_event(&handle, event));
            *app.state::<App>().engine.lock().expect("engine lock") = Some(engine);

            // The quick panel uses the official plugin, so both ways of registering are tried.
            let shortcuts = app.global_shortcut();
            let registered = shortcuts.on_shortcut("ctrl+shift+space", |app, _, event| {
                if event.state == ShortcutState::Pressed {
                    open_panel(app);
                }
            });
            print(&json!({ "event": "panel_shortcut", "error": registered.err().map(|e| e.to_string()) }));
            // What the plugin says about a shortcut that the engine already holds.
            let taken = shortcuts.register("ctrl+shift+c");
            if taken.is_ok() {
                // Free after all, because another shortcut is saved.
                shortcuts.unregister("ctrl+shift+c")?;
            }
            print(&json!({ "event": "plugin_conflict", "error": taken.err().map(|e| e.to_string()) }));

            if control {
                let handle = app.handle().clone();
                std::thread::spawn(move || read_commands(handle));
            }
            Ok(())
        })
        .run(tauri::generate_context!());
    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
