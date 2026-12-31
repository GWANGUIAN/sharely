//! What the page asks of the system.

use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager};
use url::Url;

use crate::app::{App, Event, tell};
use crate::data::Answer;
use crate::files::Files;
use crate::system::{self, Content, Handover, SelectionError, Snapshot};
use crate::tray::{self, TrayState};
use crate::windows::{self, WindowAction};
use crate::{frame, link_title};

/// Text and pictures are in the one blob that comes along.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum ContentRequest {
    Text,
    Image { mime: String },
    Files { refs: Vec<String> },
}

#[derive(Debug, Deserialize)]
#[serde(tag = "do", rename_all = "kebab-case", deny_unknown_fields)]
enum SystemRequest {
    /// The page has started, maybe again. Whatever an earlier one has set up is over.
    Start,
    HotkeyRegister {
        id: u32,
        accelerator: String,
        /// Whether the page wants to know what happens until the keys are released.
        holds: bool,
    },
    HotkeyRelease {
        id: u32,
    },
    YieldTo {
        apps: Vec<String>,
    },
    FrontApp,
    RunningApps,
    SelectionRead,
    SelectionReplace {
        content: ContentRequest,
    },
    ClipboardRead,
    ClipboardWrite {
        content: ContentRequest,
    },
    ClipboardWatch {
        on: bool,
    },
    PickFiles,
    OpenLink {
        url: String,
    },
    OpenFile {
        r#ref: String,
    },
    LinkTitle {
        url: String,
    },
    NotifyPermission,
    NotifyRequest,
    Notify {
        id: String,
        title: String,
        body: String,
    },
    NotifyDismiss {
        id: String,
    },
    Autostart,
    SetAutostart {
        on: bool,
    },
    KeepRunning {
        on: bool,
    },
    SetInDock {
        on: bool,
    },
    Menu {
        labels: Value,
    },
    Access,
    RequestAccess,
    OpenClipboardSettings,
    Tray {
        state: TrayState,
    },
    Overlays {
        state: Value,
    },
    PlaceMaximizeButton {
        area: [i32; 4],
    },
    Minimize,
    ToggleMaximize,
    Close,
    UpdateCheck,
    UpdateDownload,
    UpdateInstall,
}

pub fn answer(app: &AppHandle, bytes: &[u8]) -> Answer {
    match frame::decode::<SystemRequest>(bytes) {
        Some((request, blobs)) => run(app, request, &blobs).unwrap_or_else(|error| error),
        None => Answer::invalid(),
    }
}

fn run(handle: &AppHandle, request: SystemRequest, blobs: &[&[u8]]) -> Result<Answer, Answer> {
    let app = handle.state::<App>();
    let App {
        data,
        engine,
        notifier,
        ..
    } = &*app;
    let files = &data.files;
    let content = |request| content_of(files, request, blobs);
    let done = || Answer::ok(Value::Null);
    // The page only tells the person that it did not work.
    let worked = |has_worked: bool| match has_worked {
        true => Ok(done()),
        false => Err(Answer::error("unavailable")),
    };
    Ok(match request {
        SystemRequest::Start => {
            engine.release_all();
            engine.yield_to(vec![]);
            Answer::ok(json!({
                "deviceName": system::device_name(),
                "system": std::env::consts::OS,
                "isInDock": system::is_in_dock(),
                "isMaximized": windows::is_main_maximized(handle),
                "isFullScreen": windows::is_main_full_screen(handle),
                "isInFront": windows::is_main_in_front(handle),
                "version": handle.package_info().version.to_string(),
                "canUpdate": !cfg!(debug_assertions),
            }))
        }
        SystemRequest::HotkeyRegister {
            id,
            accelerator,
            holds,
        } => {
            let registered = engine.register(id, &accelerator, holds);
            registered.map_err(Answer::error)?;
            done()
        }
        SystemRequest::HotkeyRelease { id } => {
            engine.release(id);
            done()
        }
        SystemRequest::YieldTo { apps } => {
            engine.yield_to(apps);
            done()
        }
        SystemRequest::FrontApp => Answer::ok(json!(system::front_app())),
        SystemRequest::RunningApps => Answer::ok(json!(system::running_apps())),
        SystemRequest::SelectionRead => snapshot(files, engine.read_selection())?,
        SystemRequest::SelectionReplace { content: request } => {
            let replaced = engine.replace_selection(content(request)?);
            replaced.map_err(Answer::error)?;
            done()
        }
        SystemRequest::ClipboardRead => snapshot(files, engine.read_clipboard())?,
        SystemRequest::ClipboardWrite { content: request } => {
            let written = engine.write_clipboard(content(request)?);
            written.map_err(Answer::error)?;
            done()
        }
        SystemRequest::ClipboardWatch { on } => {
            engine.watch_clipboard(on);
            done()
        }
        SystemRequest::PickFiles => {
            let mut dialog = rfd::FileDialog::new();
            if let Some(window) = handle.get_webview_window(windows::MAIN) {
                dialog = dialog.set_parent(&window);
            }
            let paths = dialog.pick_files().unwrap_or_default();
            Answer::ok(json!(files.grant(&paths)))
        }
        SystemRequest::OpenLink { url } => {
            let url = Url::parse(&url).map_err(|_| Answer::error("missing"))?;
            let is_web = matches!(url.scheme(), "http" | "https");
            worked(is_web && system::open_link(&url))?
        }
        SystemRequest::OpenFile { r#ref } => {
            files.open(&r#ref)?; // Also says when it is gone or not finished.
            worked(system::open_file(&files.path_of(&r#ref)?))?
        }
        SystemRequest::LinkTitle { url } => {
            let title = tauri::async_runtime::block_on(link_title::title_of(&url));
            Answer::ok(json!(title))
        }
        SystemRequest::NotifyPermission => Answer::ok(json!(notifier.permission())),
        SystemRequest::NotifyRequest => Answer::ok(json!(notifier.request_permission())),
        SystemRequest::Notify { id, title, body } => worked(notifier.show(&id, &title, &body))?,
        SystemRequest::NotifyDismiss { id } => {
            notifier.dismiss(&id);
            done()
        }
        SystemRequest::Autostart => Answer::ok(json!(system::is_autostart())),
        SystemRequest::SetAutostart { on } => worked(system::set_autostart(on))?,
        SystemRequest::KeepRunning { on } => {
            app.keeps_running.store(on, Ordering::Relaxed);
            done()
        }
        SystemRequest::SetInDock { on } => {
            let was_in_front = windows::is_main_in_front(handle);
            let has_worked = system::set_in_dock(handle, on);
            // The system sends an app to the back when it leaves the Dock.
            if was_in_front {
                windows::show_main(handle);
            }
            worked(has_worked)?
        }
        SystemRequest::Menu { labels } => worked(system::set_menu(handle, labels))?,
        SystemRequest::Access => Answer::ok(json!(system::access())),
        SystemRequest::RequestAccess => {
            let listener = handle.clone();
            system::request_access(move || tell(&listener, Event::AccessGranted));
            done()
        }
        SystemRequest::OpenClipboardSettings => {
            system::open_clipboard_settings();
            done()
        }
        SystemRequest::Tray { state } => {
            tray::update(handle, &state);
            done()
        }
        SystemRequest::Overlays { state } => {
            windows::set_overlays(handle, state);
            done()
        }
        SystemRequest::PlaceMaximizeButton { area } => {
            windows::place_maximize_button(handle, area);
            done()
        }
        SystemRequest::Minimize => {
            windows::act(handle, &WindowAction::Minimize);
            done()
        }
        SystemRequest::ToggleMaximize => {
            windows::act(handle, &WindowAction::ToggleMaximize);
            done()
        }
        SystemRequest::Close => {
            windows::act(handle, &WindowAction::Close);
            done()
        }
        SystemRequest::UpdateCheck => {
            let found = tauri::async_runtime::block_on(app.updates.check(handle));
            let version = found.map_err(Answer::error)?;
            Answer::ok(json!(version.map(|version| json!({ "version": version }))))
        }
        SystemRequest::UpdateDownload => {
            let downloaded = tauri::async_runtime::block_on(app.updates.download());
            downloaded.map_err(Answer::error)?;
            done()
        }
        SystemRequest::UpdateInstall => {
            let handover = Handover::prepare();
            app.updates.install().map_err(Answer::error)?;
            // Only where the app itself has to start the new version. Windows never gets here.
            handover.finish();
            handle.request_restart();
            done()
        }
    })
}

fn content_of(files: &Files, request: ContentRequest, blobs: &[&[u8]]) -> Result<Content, Answer> {
    match (request, blobs) {
        (ContentRequest::Text, [text]) => String::from_utf8(text.to_vec())
            .map(Content::Text)
            .map_err(|_| Answer::invalid()),
        (ContentRequest::Image { mime }, [bytes]) => {
            let bytes = bytes.to_vec();
            Ok(Content::Image { mime, bytes })
        }
        (ContentRequest::Files { refs }, []) => {
            let paths = refs.iter().map(|each| files.path_of(each));
            let paths = paths.collect::<Result<_, _>>();
            // The ports have no word for a missing file here.
            paths
                .map(Content::Files)
                .map_err(|_| Answer::error(SelectionError::Denied))
        }
        _ => Err(Answer::invalid()),
    }
}

fn snapshot(files: &Files, read: Result<Snapshot, SelectionError>) -> Result<Answer, Answer> {
    let Snapshot {
        content,
        is_protected,
    } = read.map_err(Answer::error)?;
    let (content, blobs) = match content {
        Content::Text(text) => (json!({ "kind": "text" }), vec![text.into_bytes()]),
        Content::Image { mime, bytes } => (json!({ "kind": "image", "mime": mime }), vec![bytes]),
        Content::Files(paths) => {
            let granted = files.grant(&paths);
            if granted.is_empty() {
                return Err(Answer::error(SelectionError::Empty)); // Only folders.
            }
            (json!({ "kind": "files", "files": granted }), vec![])
        }
    };
    let value = json!({ "content": content, "isProtected": is_protected });
    Ok(Answer::with(value, blobs))
}
