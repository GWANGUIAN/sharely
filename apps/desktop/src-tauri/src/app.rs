//! Puts the parts together.

use std::process::ExitCode;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tauri_plugin_window_state::StateFlags;

use crate::data::{Answer, Data};
use crate::system::{self, Engine, EngineEvent, HIDDEN_ARG, Notifier, SystemEvent};
use crate::updates::Updates;
use crate::windows::{self, MAIN, Overlays};
use crate::{requests, tray};

/// The one name under which the page hears from this program.
const EVENT: &str = "native";

/// Everything that the page is told without asking.
#[derive(Clone, Serialize)]
#[serde(
    tag = "type",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum Event {
    Hotkey {
        id: u32,
    },
    HotkeyArrow {
        id: u32,
        arrow: system::Arrow,
    },
    HotkeyReleased {
        id: u32,
        is_same_app: bool,
    },
    Copied {
        text: String,
        is_protected: bool,
    },
    /// As in `LifecyclePort`.
    Lifecycle {
        event: &'static str,
    },
    NotificationOpened {
        id: String,
    },
    FilesOver,
    FilesLeft,
    FilesDropped {
        files: Vec<crate::files::FileInfo>,
    },
    /// The pointer is over the button of the title bar, where the page cannot see it.
    MaximizeButton {
        state: &'static str,
    },
    Size {
        is_maximized: bool,
        is_full_screen: bool,
    },
    /// The window was closed, and the app goes on.
    Hidden,
    /// Shortcuts may press keys in other apps from now on.
    AccessGranted,
    OverlayAction {
        action: serde_json::Value,
    },
}

pub struct App {
    pub data: Data,
    pub engine: Engine,
    pub notifier: Notifier,
    pub overlays: Overlays,
    pub updates: Updates,
    /// Whether closing the window leaves the app next to the clock.
    pub keeps_running: AtomicBool,
}

pub fn tell(app: &AppHandle, event: Event) {
    // Before the page is there, nobody misses anything: it asks for the state when it starts.
    let _ = app.emit_to(MAIN, EVENT, event);
}

fn bytes_of(request: &Request) -> Vec<u8> {
    match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        InvokeBody::Json(_) => vec![], // Not a frame, so it is refused.
    }
}

/// Files and the database can take a while, and the window must not wait for them.
async fn in_background(work: impl FnOnce() -> Answer + Send + 'static) -> Response {
    let answer = tauri::async_runtime::spawn_blocking(work).await;
    Response::new(answer.unwrap_or_else(|_| Answer::invalid()).encode())
}

#[tauri::command]
async fn data(app: AppHandle, request: Request<'_>) -> Result<Response, ()> {
    let bytes = bytes_of(&request);
    Ok(in_background(move || app.state::<App>().data.answer(&bytes)).await)
}

#[tauri::command]
async fn system(app: AppHandle, request: Request<'_>) -> Result<Response, ()> {
    let bytes = bytes_of(&request);
    Ok(in_background(move || requests::answer(&app, &bytes)).await)
}

#[tauri::command]
fn overlay_state(app: State<App>) -> serde_json::Value {
    app.overlays.state()
}

/// The page has measured what it shows. Logical pixels.
#[tauri::command]
fn overlay_layout(window: tauri::WebviewWindow, width: f64, height: f64) {
    windows::show_overlay(&window, width, height);
}

#[tauri::command]
fn overlay_action(app: AppHandle, action: serde_json::Value) {
    tell(&app, Event::OverlayAction { action });
}

fn on_engine_event(app: &AppHandle, event: EngineEvent) {
    tell(
        app,
        match event {
            EngineEvent::Hotkey(id) => Event::Hotkey { id },
            EngineEvent::HotkeyArrow(id, arrow) => Event::HotkeyArrow { id, arrow },
            EngineEvent::HotkeyReleased { id, is_same_app } => {
                Event::HotkeyReleased { id, is_same_app }
            }
            EngineEvent::Copied { text, is_protected } => Event::Copied { text, is_protected },
        },
    );
}

fn on_system_event(app: &AppHandle, event: SystemEvent) {
    let lifecycle = |event| tell(app, Event::Lifecycle { event });
    match event {
        SystemEvent::Woke => {
            lifecycle("resumed");
            // That also means that the app is in front, which it may not be.
            if !windows::is_main_in_front(app) {
                lifecycle("paused");
            }
        }
        SystemEvent::Online => lifecycle("online"),
        SystemEvent::Offline => lifecycle("offline"),
        SystemEvent::LookChanged => tray::refresh(app),
    }
}

fn setup(app: &mut tauri::App, is_hidden: bool) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle();
    let is_hidden = is_hidden || system::is_login_start();
    if system::is_in_dock() == Some(false) {
        system::set_in_dock(handle, false);
    }
    let folder = app.path().app_local_data_dir()?;
    let downloads = app.path().download_dir()?;
    system::free_profile(&folder);
    let data = Data::open(&folder, downloads)
        .map_err(|error| format!("the database cannot be opened: {error:?}"))?;
    let listener = handle.clone();
    let engine = Engine::start(move |event| on_engine_event(&listener, event));
    let listener = handle.clone();
    let notifier = Notifier::new(move |id| {
        windows::show_main(&listener);
        tell(&listener, Event::NotificationOpened { id });
    });
    app.manage(App {
        data,
        engine,
        notifier,
        overlays: Overlays::default(),
        updates: Updates::default(),
        keeps_running: AtomicBool::new(true),
    });
    tray::create(handle)?;
    windows::create(handle, is_hidden)?;
    let listener = handle.clone();
    system::watch(move |event| on_system_event(&listener, event));
    Ok(())
}

/// The last thing before the program ends.
pub fn wind_down(app: &AppHandle) {
    let app = app.state::<App>();
    // A paste that is under way still has the clipboard of the person.
    app.engine.quit();
    app.notifier.clear();
}

/// Runs until the person quits.
pub fn run() -> ExitCode {
    if let Some(code) = system::take_over_key() {
        return code;
    }
    system::prepare_process();
    let is_hidden = |args: &[String]| args.iter().any(|arg| arg == HIDDEN_ARG);
    let starts_hidden = is_hidden(&std::env::args().collect::<Vec<_>>());
    let remembered = StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED;
    let app = tauri::Builder::default()
        // First, so that a second start ends before it touches anything.
        .plugin(tauri_plugin_single_instance::init(move |app, args, _| {
            if !is_hidden(&args) {
                windows::show_main(app);
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(remembered)
                .with_denylist(&windows::OVERLAYS)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            data,
            system,
            overlay_state,
            overlay_layout,
            overlay_action
        ])
        .on_window_event(windows::on_event)
        .setup(move |app| setup(app, starts_hidden))
        .build(tauri::generate_context!());
    let app = match app {
        Ok(app) => app,
        Err(error) => {
            eprintln!("Sharely cannot start: {error}");
            return ExitCode::FAILURE;
        }
    };
    let has_ended = Arc::new(AtomicBool::new(false));
    app.run(move |app, event| {
        // A click on the icon in the Dock, or another start of the app.
        #[cfg(target_os = "macos")]
        if matches!(event, RunEvent::Reopen { .. }) {
            windows::show_main(app);
        }
        if matches!(event, RunEvent::Exit) && !has_ended.swap(true, Ordering::SeqCst) {
            wind_down(app);
        }
    });
    ExitCode::SUCCESS
}
