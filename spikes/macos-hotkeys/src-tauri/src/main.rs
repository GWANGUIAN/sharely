//! Spike app for macOS shortcuts, pasteboard and the accessibility permission.

mod access;
mod engine;
mod ffi;
mod keys;
mod measure;
mod pasteboard;

use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use engine::Report;
use keys::hotkey;
use serde_json::{Value, json};
use tauri::{ActivationPolicy, AppHandle, Emitter, WebviewUrl, WebviewWindowBuilder};

pub fn work() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    PathBuf::from(home).join("Library/Caches/stream.sharely.spike.mac")
}

/// Facts only: no clipboard content reaches the log.
pub fn log(entry: Value) {
    let at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_millis());
    let line = json!({ "at": at as u64, "pid": std::process::id(), "entry": entry });
    println!("{line}");
    let file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(work().join("events.jsonl"));
    if let Err(error) = file.and_then(|mut file| writeln!(file, "{line}")) {
        eprintln!("log: {error}");
    }
}

/// Commands without `async` already run on the main thread.
fn pasteboard_access(app: &AppHandle) -> Option<isize> {
    if objc2::MainThreadMarker::new().is_some() {
        return Some(pasteboard::access_behavior());
    }
    let (sender, receiver) = channel();
    app.run_on_main_thread(move || {
        // Fails only when the caller stopped waiting.
        let _ = sender.send(pasteboard::access_behavior());
    })
    .ok()?;
    receiver.recv_timeout(Duration::from_secs(2)).ok()
}

fn status(app: &AppHandle) -> Value {
    json!({
        "trusted": access::trusted(),
        "can_post": access::can_post(),
        "secure_input": access::secure_input(),
        "pasteboard_access": pasteboard_access(app),
        "version": env!("CARGO_PKG_VERSION"),
        "build": option_env!("SPIKE_BUILD").unwrap_or("dev"),
    })
}

#[tauri::command]
fn current(app: AppHandle) -> Value {
    status(&app)
}

#[tauri::command]
fn request() -> bool {
    let trusted = access::request();
    log(json!({ "event": "requested", "trusted": trusted }));
    trusted
}

#[tauri::command]
fn open_settings() -> Result<(), String> {
    log(json!({ "event": "settings_opened" }));
    std::process::Command::new("/usr/bin/open")
        .arg(access::SETTINGS_URL)
        .status()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

/// The system does not announce the change, so it is asked twice a second.
fn watch_permission(app: AppHandle, granted: Sender<()>) {
    let mut last = status(&app);
    log(json!({ "event": "started", "status": last }));
    loop {
        std::thread::sleep(Duration::from_millis(500));
        let now = status(&app);
        if now == last {
            continue;
        }
        log(json!({ "event": "changed", "status": now }));
        if let Err(error) = app.emit("status", &now) {
            eprintln!("emit: {error}");
        }
        if now["trusted"] == true && last["trusted"] == false {
            // Fails only when nobody waits for it.
            let _ = granted.send(());
        }
        last = now;
    }
}

pub struct Bench {
    pub reports: Receiver<Report>,
}

/// What registration returns when another process holds the same shortcut.
/// `probe hold <exclusive>` keeps ⌘⇧C for a few seconds, `probe` tries it both ways.
fn probe(args: &[String]) {
    if args.first().is_some_and(|arg| arg == "hold") {
        let exclusive = args.get(1).is_some_and(|arg| arg == "exclusive");
        println!(
            "{:?}",
            hotkey::register(hotkey::COPY, keys::C, exclusive).err()
        );
        std::thread::sleep(Duration::from_secs(3));
        return;
    }
    for exclusive in [false, true] {
        let result = hotkey::register(hotkey::COPY, keys::C, exclusive);
        let taken = result == Err(hotkey::EXISTS);
        println!(
            "exclusive={exclusive} error={:?} taken={taken}",
            result.err()
        );
        if let Ok(handle) = result {
            let twice = hotkey::register(hotkey::PASTE, keys::C, exclusive);
            println!("  same process again: {:?}", twice.err());
            if let Ok(second) = twice {
                hotkey::unregister(second);
            }
            println!("  released: {}", hotkey::unregister(handle));
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Err(error) = std::fs::create_dir_all(work()) {
        eprintln!("work folder: {error}");
        std::process::exit(1);
    }
    if args.first().is_some_and(|arg| arg == "formats") {
        let result = measure::formats();
        measure::save("formats", &result);
        return;
    }

    if args.first().is_some_and(|arg| arg == "probe") {
        probe(&args[1..]);
        return;
    }

    let measuring = args.first().is_some_and(|arg| arg == "measure");
    let then: Vec<String> = match args.split_first() {
        Some((first, rest)) if first == "measure" || first == "then" => rest.to_vec(),
        _ => vec![],
    };
    let (actions, inbox) = channel::<(u32, Instant)>();
    let (outbox, reports) = channel::<Report>();
    let (granted, on_granted) = channel::<()>();
    let start = Mutex::new(Some((granted, on_granted, reports, inbox)));

    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![current, request, open_settings])
        .setup(move |app| {
            if measuring {
                app.set_activation_policy(ActivationPolicy::Accessory);
            } else {
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("Sharely Spike")
                    .inner_size(520.0, 420.0)
                    .build()?;
            }
            let installed = hotkey::listen(move |id, at| {
                // Fails only while the app is closing.
                let _ = actions.send((id, at));
            });
            let copy = hotkey::register(hotkey::COPY, keys::C, false);
            let paste = hotkey::register(hotkey::PASTE, keys::V, false);
            log(json!({ "event": "registered", "handler": installed,
                "copy": copy.as_ref().err(), "paste": paste.as_ref().err() }));

            let taken = start.lock().map(|mut start| start.take()).unwrap_or(None);
            let Some((granted, on_granted, reports, inbox)) = taken else {
                return Ok(());
            };
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                for (id, at) in inbox {
                    let copying = id == hotkey::COPY;
                    let report = if copying {
                        engine::copy(at)
                    } else {
                        engine::paste(at)
                    };
                    if !measuring {
                        log(json!({ "event": if copying { "copy" } else { "paste" },
                            "report": report }));
                    }
                    if let Err(error) = handle.emit("report", &report) {
                        eprintln!("emit: {error}");
                    }
                    let _ = outbox.send(report);
                }
            });
            let handle = app.handle().clone();
            std::thread::spawn(move || watch_permission(handle, granted));
            if !then.is_empty() {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    if !measuring && on_granted.recv().is_err() {
                        return;
                    }
                    if !measuring {
                        measure::wait_for_calm();
                    }
                    let bench = Bench { reports };
                    while bench.reports.try_recv().is_ok() {}
                    measure::run(&then, &bench);
                    if measuring {
                        handle.exit(0);
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!());
    if let Err(error) = app {
        eprintln!("tauri: {error}");
    }
}
