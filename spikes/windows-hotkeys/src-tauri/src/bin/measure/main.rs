//! Drives real apps and checks the spike app from the outside.
//!
//! A parent process keeps the clipboard of the user in memory and puts it back even when the
//! run fails. Any key press or click of the user stops the run. Only synthetic text is used and
//! reports hold counts and times, never clipboard content.

mod titlebar;

use std::collections::BTreeMap;
use std::io::{BufRead, Write};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::thread::sleep;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use spike::clipboard::*;
use spike::keys::{self, Shortcut, event, is_down, send, unicode};
use spike::process::{exe_of, pid_of};
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::DataExchange::GetOpenClipboardWindow;
use windows_sys::Win32::UI::Input::Ime::ImmGetDefaultIMEWnd;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

type Fail = String;
type Outcome<T = ()> = Result<T, Fail>;

const MARKER: &str = "sharely-spike";
const IME_CONTROL: u32 = 0x283;
static SETUP_RETRIES: AtomicUsize = AtomicUsize::new(0);
static STOPPED: AtomicBool = AtomicBool::new(false);

fn main() {
    if std::env::var_os("SPIKE_GUARDED").is_none() {
        std::process::exit(guard());
    }
    keys::act_as_runner();
    watch_user();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let suite = args.first().map(String::as_str).unwrap_or_default();
    let app = args.get(1).map(String::as_str).unwrap_or_default();
    let count = args.get(2).and_then(|n| n.parse().ok()).unwrap_or(50);
    let mode = args.get(3).map_or("register", String::as_str);
    let result = match suite {
        "core" => core(app, count, mode),
        "paste" => paste_only(app, count, mode),
        "ime" => ime(app, count),
        "hold" => hold(app, count),
        "rush" => rush(app, count),
        "yield" => yielding(app, count, mode),
        "bind" => bind(app),
        "probe" => Ok(probe()),
        "listeners" => listeners(count),
        "drop_formats" => drop_formats(count),
        "private" => private(app, count),
        "originals" => originals(count),
        "big" => big(),
        "panel" => panel(app, count),
        "image" => image(count),
        "interrupt" => interrupt(),
        "listen" => listen(count as u64, mode),
        "history" => history(app, count),
        "titlebar" => titlebar::run(app),
        _ => Err(format!("unknown suite {suite}")),
    };
    release_keys();
    let value =
        result.unwrap_or_else(|error| json!({ "suite": suite, "app": app, "error": error }));
    println!("{value}");
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(work().join("results.jsonl"))
    {
        let _ = writeln!(file, "{value}");
    }
}

fn guard() -> i32 {
    let limit = Duration::from_secs(5);
    let take = || Open::retry(no_owner(), limit, sleep).map(|clipboard| clipboard.snapshot());
    let Some(original) = take() else {
        eprintln!("clipboard is busy, nothing was started");
        return 1;
    };
    let status = Command::new(std::env::current_exe().expect("own path"))
        .args(std::env::args().skip(1))
        .env("SPIKE_GUARDED", "1")
        .status();
    if let Some(clipboard) = Open::retry(no_owner(), limit, sleep) {
        clipboard.empty();
        for format in &original.formats {
            clipboard.write(format.id, &format.bytes);
        }
        if !original.formats.is_empty() {
            clipboard.exclude_from_history();
        }
    }
    let same = take().is_some_and(|now| now.same_content(&original));
    eprintln!(
        "original clipboard: {} formats, not restorable: {:?}, restored: {same}",
        original.formats.len(),
        original.skipped
    );
    status.ok().and_then(|status| status.code()).unwrap_or(1)
}

fn work() -> PathBuf {
    // Explorer opens another folder when the path has forward slashes.
    let path = std::env::var("SPIKE_WORK").expect("SPIKE_WORK is the folder for test files");
    PathBuf::from(path.replace('/', "\\"))
}

// ---- user safety

fn watch_user() {
    std::thread::spawn(|| unsafe {
        SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_user_key), std::ptr::null_mut(), 0);
        SetWindowsHookExW(WH_MOUSE_LL, Some(on_user_mouse), std::ptr::null_mut(), 0);
        let mut message = std::mem::zeroed::<MSG>();
        while GetMessageW(&mut message, std::ptr::null_mut(), 0, 0) > 0 {}
    });
}

unsafe extern "system" fn on_user_key(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    unsafe {
        if code >= 0 && (*(lparam as *const KBDLLHOOKSTRUCT)).flags & LLKHF_INJECTED == 0 {
            STOPPED.store(true, Ordering::SeqCst);
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }
}

unsafe extern "system" fn on_user_mouse(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    unsafe {
        let injected = (*(lparam as *const MSLLHOOKSTRUCT)).flags & LLMHF_INJECTED != 0;
        if code >= 0 && !injected && wparam as u32 != WM_MOUSEMOVE {
            STOPPED.store(true, Ordering::SeqCst);
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }
}

fn check_user() -> Outcome {
    if STOPPED.load(Ordering::SeqCst) {
        Err("stopped by user input".into())
    } else {
        Ok(())
    }
}

fn release_keys() {
    for vk in [
        VK_LCONTROL,
        VK_LSHIFT,
        VK_LMENU,
        VK_CONTROL,
        VK_SHIFT,
        VK_MENU,
    ] {
        if is_down(vk) {
            send(&[event(vk, false)]);
        }
    }
}

// ---- the spike app

// `Spike::started` is sorted by event name.
const PANEL: usize = 0;
const CONFLICT: usize = 1;
const READY: usize = 2;

struct Spike {
    child: Child,
    input: ChildStdin,
    events: mpsc::Receiver<Value>,
    started: Vec<Value>,
}

impl Spike {
    fn start(config: Value) -> Outcome<Self> {
        let path = work().join("spike-config.json");
        if !config.is_null() {
            std::fs::write(&path, config.to_string()).map_err(|e| e.to_string())?;
        }
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let mut child = Command::new(exe.with_file_name("sharely-windows-hotkeys-spike.exe"))
            .arg("--control")
            .env("SPIKE_CONFIG", &path)
            .env(
                "SPIKE_WEBVIEW",
                work().join(format!("webview-{}", std::process::id())),
            )
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|e| e.to_string())?;
        let output = child.stdout.take().ok_or("no output")?;
        let input = child.stdin.take().ok_or("no input")?;
        let (sender, events) = mpsc::channel();
        std::thread::spawn(move || {
            for line in std::io::BufReader::new(output)
                .lines()
                .map_while(Result::ok)
            {
                if let Ok(value) = serde_json::from_str(&line)
                    && sender.send(value).is_err()
                {
                    return;
                }
            }
        });
        let mut spike = Self {
            child,
            input,
            events,
            started: vec![],
        };
        let deadline = Instant::now() + Duration::from_secs(20);
        while spike.started.len() < 3 {
            let left = deadline.saturating_duration_since(Instant::now());
            let value = spike
                .events
                .recv_timeout(left)
                .map_err(|_| "the spike did not start")?;
            let order = ["panel_shortcut", "plugin_conflict", "ready"];
            if order.iter().any(|name| value["event"] == *name) {
                spike.started.push(value);
            }
        }
        spike
            .started
            .sort_by_key(|value| value["event"].as_str().map(str::to_owned));
        Ok(spike)
    }

    fn send(&mut self, command: Value) {
        let _ = writeln!(self.input, "{command}");
        let _ = self.input.flush();
    }

    /// Skips other events until `name` arrives.
    fn expect(&mut self, name: &str, limit_ms: u64) -> Outcome<Value> {
        let deadline = Instant::now() + Duration::from_millis(limit_ms);
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            match self.events.recv_timeout(left) {
                Ok(value) if value["event"] == name => return Ok(value),
                Ok(_) => {}
                Err(_) => return Err(format!("no {name} event")),
            }
        }
    }

    fn drain(&mut self) -> Vec<Value> {
        self.events.try_iter().collect()
    }

    fn set_slot(&mut self, text: &str) -> Outcome {
        self.send(json!({ "cmd": "set_slot_text", "text": text }));
        self.expect("slot_set", 3000).map(|_| ())
    }
}

impl Drop for Spike {
    fn drop(&mut self) {
        let _ = writeln!(self.input, "{}", json!({ "cmd": "quit" }));
        let _ = self.input.flush();
        for _ in 0..100 {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            sleep(Duration::from_millis(20));
        }
        let _ = self.child.kill();
    }
}

fn config(mode: &str, yield_to: &[&str]) -> Value {
    json!({ "mode": mode, "yield_to": yield_to })
}

// ---- windows and keys

fn windows() -> Vec<(HWND, String)> {
    unsafe extern "system" fn add(window: HWND, list: LPARAM) -> i32 {
        unsafe {
            if IsWindowVisible(window) != 0 {
                let mut title = [0u16; 512];
                let length = GetWindowTextW(window, title.as_mut_ptr(), 512);
                let list = &mut *(list as *mut Vec<(HWND, String)>);
                list.push((
                    window,
                    String::from_utf16_lossy(&title[..length.max(0) as usize]),
                ));
            }
        }
        1
    }
    let mut list: Vec<(HWND, String)> = vec![];
    unsafe { EnumWindows(Some(add), &mut list as *mut _ as LPARAM) };
    list
}

fn find_window(exe: &str, title: &str) -> Option<HWND> {
    windows()
        .into_iter()
        .find(|(window, name)| name.contains(title) && exe_of(pid_of(*window)) == exe)
        .map(|(window, _)| window)
}

fn wait_for<T>(limit_ms: u64, what: &str, mut check: impl FnMut() -> Option<T>) -> Outcome<T> {
    let start = Instant::now();
    loop {
        check_user()?;
        if let Some(value) = check() {
            return Ok(value);
        }
        if start.elapsed() > Duration::from_millis(limit_ms) {
            return Err(format!("timeout: {what}"));
        }
        sleep(Duration::from_millis(5));
    }
}

fn front() -> HWND {
    unsafe { GetForegroundWindow() }
}

fn activate(window: HWND) -> Outcome {
    if front() == window {
        return Ok(());
    }
    unsafe {
        if IsIconic(window) != 0 {
            ShowWindow(window, SW_RESTORE);
        }
    }
    wait_for(3000, "window to come to the front", || {
        if front() == window {
            return Some(());
        }
        // The process that made the last input may change the foreground window.
        send(&[event(0xE8, true), event(0xE8, false)]);
        unsafe { SetForegroundWindow(window) };
        None
    })
}

struct Subject {
    name: String,
    exe: String,
    window: HWND,
    own: bool,
}

impl Subject {
    fn is_terminal(&self) -> bool {
        self.exe == "windowsterminal.exe"
    }

    /// Never types into a window other than the one under test.
    fn keys(&self, chords: &[&[u16]]) -> Outcome {
        for chord in chords {
            check_user()?;
            if front() != self.window {
                return Err(format!("{} is in front", exe_of(pid_of(front()))));
            }
            let down = chord.iter().map(|&vk| event(vk, true));
            let up = chord.iter().rev().map(|&vk| event(vk, false));
            send(&down.chain(up).collect::<Vec<_>>());
        }
        Ok(())
    }

    fn select_all(&self) -> Outcome {
        if self.is_terminal() {
            self.keys(&[&[VK_CONTROL, VK_SHIFT, VK_A]])
        } else {
            self.keys(&[&[VK_CONTROL, VK_A]])
        }
    }

    fn clear(&self) -> Outcome {
        if self.is_terminal() {
            return self.keys(&[&[VK_ESCAPE], &[VK_ESCAPE]]);
        }
        self.select_all()?;
        self.keys(&[&[VK_DELETE]])
    }

    /// Puts text in with the shortcuts of the app itself and reads it back, so a failed setup is
    /// never counted as a failure of the spike.
    fn fill(&self, text: &str) -> Outcome {
        for attempt in 0..5 {
            SETUP_RETRIES.fetch_add(usize::from(attempt > 0), Ordering::SeqCst);
            self.clear()?;
            set_clipboard(&[Format {
                id: CF_UNICODETEXT,
                bytes: encode_text(text),
            }])?;
            // Other programs look at the new content first, see `listeners`.
            sleep(Duration::from_millis(110));
            self.keys(if self.is_terminal() {
                &[&[VK_SHIFT, VK_INSERT]]
            } else {
                &[&[VK_CONTROL, VK_V]]
            })?;
            // Apps read the clipboard some time after the key. `holds` below is the real check.
            sleep(Duration::from_millis(80 + 100 * attempt));
            if self.holds(text)? {
                return Ok(());
            }
        }
        Err("setup: the field never held the text".into())
    }

    /// Reads the field with the shortcuts of the app itself, without the spike.
    fn read(&self) -> Outcome<String> {
        set_clipboard(&[Format {
            id: CF_UNICODETEXT,
            bytes: encode_text("unread"),
        }])?;
        let before = sequence();
        self.select_all()?;
        self.keys(if self.is_terminal() {
            &[&[VK_CONTROL, VK_INSERT]]
        } else {
            &[&[VK_CONTROL, VK_C]]
        })?;
        wait_for(1500, "native copy", || (sequence() != before).then_some(()))?;
        // The app may still be writing.
        wait_for(1000, "text", || snapshot().ok()?.text())
            .map(|text| text.trim_end_matches(['\r', '\n', ' ']).to_owned())
    }

    fn matches(&self, text: &str, expected: &str) -> bool {
        if self.is_terminal() {
            text.contains(expected)
        } else {
            text == expected
        }
    }

    /// Apps such as VS Code read the clipboard late, so the field is read a few times.
    fn holds(&self, expected: &str) -> Outcome<bool> {
        for _ in 0..4 {
            if self.read().is_ok_and(|text| self.matches(&text, expected)) {
                return Ok(true);
            }
            check_user()?;
            sleep(Duration::from_millis(100));
        }
        Ok(false)
    }
}

fn program(name: &str) -> Outcome<(PathBuf, &'static str)> {
    let local = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("no LOCALAPPDATA")?);
    Ok(match name {
        "notepad" => ("notepad.exe".into(), "notepad.exe"),
        "chrome" | "incognito" => (
            r"C:\Program Files\Google\Chrome\Application\chrome.exe".into(),
            "chrome.exe",
        ),
        "edge" => (
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe".into(),
            "msedge.exe",
        ),
        "vscode" => (
            local.join(r"Programs\Microsoft VS Code\Code.exe"),
            "code.exe",
        ),
        "terminal" => (
            local.join(r"Microsoft\WindowsApps\wt.exe"),
            "windowsterminal.exe",
        ),
        "discord" => (PathBuf::new(), "discord.exe"),
        "kakaotalk" => (PathBuf::new(), "kakaotalk.exe"),
        _ => return Err(format!("unknown app {name}")),
    })
}

/// Opens the app with an empty profile and a test document, or uses the window that the user
/// prepared for Discord and KakaoTalk.
fn open_subject(name: &str) -> Outcome<Subject> {
    let (path, exe) = program(name)?;
    let io = |error: std::io::Error| error.to_string();
    let mut own = true;
    let window = match name {
        "discord" | "kakaotalk" => {
            own = false;
            wait_for(90_000, "the prepared window in front", || {
                (exe_of(pid_of(front())) == exe).then(front)
            })?
        }
        _ => {
            let stamp = std::process::id();
            let title = format!("{MARKER}-{name}-{stamp}");
            let mut command = Command::new(path);
            match name {
                "notepad" => {
                    let file = work().join(format!("{title}.txt"));
                    std::fs::write(&file, "").map_err(io)?;
                    command.arg(file);
                }
                "vscode" => {
                    let profile = work().join("profile-vscode");
                    std::fs::create_dir_all(profile.join("User")).map_err(io)?;
                    let settings = json!({
                        "workbench.startupEditor": "none",
                        "security.workspace.trust.enabled": false,
                        "telemetry.telemetryLevel": "off",
                        "update.mode": "none",
                        "chat.disableAIFeatures": true,
                        "workbench.secondarySideBar.defaultVisibility": "hidden",
                        "editor.quickSuggestions": { "other": "off", "comments": "off", "strings": "off" },
                        "window.restoreWindows": "none",
                        "files.hotExit": "off"
                    });
                    std::fs::write(profile.join("User/settings.json"), settings.to_string())
                        .map_err(io)?;
                    let file = work().join(format!("{title}.txt"));
                    std::fs::write(&file, "").map_err(io)?;
                    command
                        .arg("--new-window")
                        .arg("--user-data-dir")
                        .arg(&profile)
                        .arg("--extensions-dir")
                        .arg(profile.join("extensions"))
                        .arg(file);
                }
                "terminal" => {
                    command.args(["-w", "new", "--title", &title, "--suppressApplicationTitle"]);
                    command.args(["cmd.exe", "/k", "cls"]);
                }
                _ => {
                    let page = work().join(format!("{title}.html"));
                    std::fs::write(&page, page_html(&title)).map_err(io)?;
                    if name == "incognito" {
                        command.arg("--incognito");
                    }
                    command
                        .arg(format!(
                            "--user-data-dir={}",
                            work().join(format!("profile-{name}")).display()
                        ))
                        .args([
                            "--no-first-run",
                            "--no-default-browser-check",
                            "--disable-sync",
                        ])
                        .arg("--new-window")
                        .arg(page);
                }
            }
            command
                .creation_flags(0x0000_0008)
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            command.spawn().map_err(io)?;
            wait_for(30_000, "app window", || find_window(exe, &title))?
        }
    };
    let subject = Subject {
        name: name.into(),
        exe: exe.into(),
        window,
        own,
    };
    activate(window)?;
    // Ready when text typed into it can be read back.
    for attempt in 0.. {
        let token = format!("ready{attempt}");
        if subject.fill(&token).is_ok() && subject.holds(&token)? {
            break;
        }
        if attempt == 15 {
            return Err(format!("{name} never took input"));
        }
        activate(window)?;
    }
    Ok(subject)
}

impl Drop for Subject {
    fn drop(&mut self) {
        if STOPPED.load(Ordering::SeqCst) || activate(self.window).is_err() {
            return;
        }
        let _ = self.clear();
        if self.own {
            if ["notepad", "vscode"].contains(&self.name.as_str()) {
                let _ = self.keys(&[&[VK_CONTROL, VK_S]]);
                sleep(Duration::from_millis(500));
            }
            if self.name == "notepad" {
                let _ = self.keys(&[&[VK_CONTROL, VK_W]]);
            } else {
                unsafe { PostMessageW(self.window, WM_CLOSE, 0, 0) };
            }
        }
    }
}

fn page_html(title: &str) -> String {
    format!(
        "<!doctype html><meta charset=utf-8><title>{title}</title>\
         <textarea autofocus spellcheck=false style='width:95vw;height:80vh'></textarea><script>\
         addEventListener('paste',e=>{{const f=e.clipboardData.files[0];if(!f)return;\
         createImageBitmap(f).then(b=>document.title='{title} image '+b.width+'x'+b.height)}})\
         </script>"
    )
}

// ---- clipboard

fn snapshot() -> Outcome<Snapshot> {
    Open::retry(no_owner(), Duration::from_secs(2), sleep)
        .map(|clipboard| clipboard.snapshot())
        .ok_or_else(|| "clipboard is busy".into())
}

/// Test content is kept out of the clipboard history of the user.
fn set_clipboard(formats: &[Format]) -> Outcome<Snapshot> {
    let clipboard =
        Open::retry(no_owner(), Duration::from_secs(2), sleep).ok_or("clipboard is busy")?;
    clipboard.empty();
    clipboard.exclude_from_history();
    for format in formats {
        clipboard.write(format.id, &format.bytes);
    }
    drop(clipboard);
    snapshot()
}

fn dib(width: i32, height: i32, seed: u32) -> Vec<u8> {
    let size = (width * height * 4) as u32;
    let mut bytes = vec![];
    for field in [
        40,
        width as u32,
        height as u32,
        1 | 32 << 16,
        0,
        size,
        0,
        0,
        0,
        0,
    ] {
        bytes.extend(field.to_le_bytes());
    }
    let mut value = seed | 1;
    for _ in 0..width * height {
        value ^= value << 13;
        value ^= value >> 17;
        value ^= value << 5;
        bytes.extend((value | 0xFF00_0000).to_le_bytes());
    }
    bytes
}

fn html(text: &str) -> Vec<u8> {
    let body =
        format!("<html><body><!--StartFragment--><b>{text}</b><!--EndFragment--></body></html>");
    let start = 105;
    let fragment = start + body.find("<b>").unwrap_or(0);
    let end = start + body.find("<!--End").unwrap_or(0);
    format!(
        "Version:0.9\r\nStartHTML:{start:010}\r\nEndHTML:{:010}\r\nStartFragment:{fragment:010}\r\nEndFragment:{end:010}\r\n{body}\0",
        start + body.len()
    )
    .into_bytes()
}

const BASES: [&str; 3] = ["text", "image", "files"];

/// What the user "had" on the clipboard before pressing the shortcut.
fn base(i: usize) -> Outcome<(Snapshot, String, &'static str)> {
    let text = format!("original{i}x{}", std::process::id());
    let i = match std::env::var("SPIKE_ORIGINAL").as_deref() {
        Ok("image") => i * 3 + 1,
        Ok("text") => i * 3,
        _ => i,
    };
    let formats = match i % 3 {
        0 => vec![
            Format {
                id: CF_UNICODETEXT,
                bytes: encode_text(&text),
            },
            Format {
                id: register("HTML Format"),
                bytes: html(&text),
            },
        ],
        1 => vec![Format {
            id: CF_DIB,
            bytes: dib(320, 200, i as u32 + 7),
        }],
        _ => vec![Format {
            id: CF_HDROP,
            bytes: encode_files(&[r"C:\Windows\win.ini".into()]),
        }],
    };
    let original = set_clipboard(&formats)?;
    // Users do not press the shortcut while other programs still look at the last change.
    sleep(Duration::from_millis(120));
    Ok((original, text, BASES[i % 3]))
}

fn press(modifiers: &[u16], key: u16, hold_ms: u64) -> Outcome {
    check_user()?;
    for &vk in modifiers {
        send(&[event(vk, true)]);
        sleep(Duration::from_millis(5));
    }
    send(&[event(key, true)]);
    sleep(Duration::from_millis(hold_ms));
    send(&[event(key, false)]);
    for &vk in modifiers.iter().rev() {
        sleep(Duration::from_millis(3));
        send(&[event(vk, false)]);
    }
    Ok(())
}

const CTRL_SHIFT: &[u16] = &[VK_LCONTROL, VK_LSHIFT];
/// From a quick tap to a slow press that outlasts the whole copy.
const HOLDS: [u64; 5] = [8, 25, 60, 110, 250];

// ---- results

#[derive(Default)]
struct Tally {
    done: usize,
    ok: usize,
    failures: BTreeMap<String, usize>,
    times: BTreeMap<&'static str, Vec<f64>>,
}

impl Tally {
    fn add(&mut self, problems: Vec<String>) {
        self.done += 1;
        self.ok += usize::from(problems.is_empty());
        for problem in problems {
            *self.failures.entry(problem).or_default() += 1;
        }
    }

    fn time(&mut self, name: &'static str, value: &Value) {
        if let Some(value) = value.as_f64() {
            self.times.entry(name).or_default().push(value);
        }
    }

    fn json(&self) -> Value {
        let times: BTreeMap<_, _> = self
            .times
            .iter()
            .map(|(name, values)| {
                let mut sorted = values.clone();
                sorted.sort_by(f64::total_cmp);
                let at = |part: f64| sorted[((sorted.len() - 1) as f64 * part).round() as usize];
                (
                    name,
                    json!({ "p50": at(0.5), "p95": at(0.95), "max": at(1.0) }),
                )
            })
            .collect();
        json!({ "done": self.done, "ok": self.ok, "failures": self.failures, "ms": times })
    }
}

/// Checks that belong to every operation.
fn aftermath(subject: &Subject, original: &Snapshot, kind: &str, problems: &mut Vec<String>) {
    match snapshot() {
        Ok(now) if now.same_content(original) => {}
        Ok(_) => problems.push(format!("original {kind} not restored")),
        Err(error) => problems.push(error),
    }
    if front() != subject.window {
        problems.push("focus moved".into());
    }
    if [VK_CONTROL, VK_SHIFT, VK_MENU]
        .iter()
        .any(|&vk| is_down(vk))
    {
        problems.push("modifier stuck".into());
        release_keys();
    }
}

fn copy_once(spike: &mut Spike, subject: &Subject, i: usize, tally: &mut Tally) -> Outcome {
    let token = format!("copy{i}한글x{}", std::process::id());
    subject.fill(&token)?;
    let (original, stale, kind) = base(i)?;
    spike.send(json!({ "cmd": "expect", "texts": [&token, &stale] }));
    subject.select_all()?;
    spike.drain();
    press(CTRL_SHIFT, VK_C, HOLDS[i % HOLDS.len()])?;
    let mut problems = vec![];
    match spike.expect("copy", 5000) {
        Ok(report) => {
            let contains = report["contains"].as_array().cloned().unwrap_or_default();
            if contains.contains(&json!(1)) {
                problems.push("STALE CONTENT".into());
            }
            if report["result"] != "copied" {
                problems.push(format!("result {}", report["result"]));
            } else if report["exact"] != 0
                && !(subject.is_terminal() && contains.contains(&json!(0)))
            {
                problems.push(format!(
                    "wrong content (contained: {})",
                    contains.contains(&json!(0))
                ));
            }
            if report["owner_matches"] == json!(false) {
                *tally
                    .failures
                    .entry("note: owner is another process".into())
                    .or_default() += 1;
            }
            tally.time("read", &report["read_ms"]);
            tally.time("total", &report["total_ms"]);
        }
        Err(error) => problems.push(error),
    }
    aftermath(subject, &original, kind, &mut problems);
    tally.add(problems);
    Ok(())
}

fn nothing_once(spike: &mut Spike, subject: &Subject, i: usize, tally: &mut Tally) -> Outcome {
    subject.fill(&format!("line{i}"))?;
    let (original, stale, kind) = base(i)?;
    spike.send(json!({ "cmd": "expect", "texts": [&stale] }));
    if !subject.is_terminal() {
        subject.keys(&[&[VK_END]])?;
    }
    spike.drain();
    press(CTRL_SHIFT, VK_C, HOLDS[i % HOLDS.len()])?;
    let mut problems = vec![];
    match spike.expect("copy", 5000) {
        Ok(report) => {
            if !report["contains"].as_array().is_none_or(Vec::is_empty) {
                problems.push("STALE CONTENT".into());
            }
            let result = report["result"].as_str().unwrap_or_default();
            if !["no_selection", "empty_selection_line"].contains(&result) {
                problems.push(format!("result {result}"));
            }
            tally.time("total", &report["total_ms"]);
        }
        Err(error) => problems.push(error),
    }
    aftermath(subject, &original, kind, &mut problems);
    tally.add(problems);
    Ok(())
}

fn paste_once(spike: &mut Spike, subject: &Subject, i: usize, tally: &mut Tally) -> Outcome {
    let token = format!("paste{i}한글x{}", std::process::id());
    subject.clear()?;
    spike.set_slot(&token)?;
    let (original, _, kind) = base(i)?;
    spike.drain();
    press(CTRL_SHIFT, VK_V, HOLDS[i % HOLDS.len()])?;
    let mut problems = vec![];
    match spike.expect("paste", 5000) {
        Ok(report) => {
            if report["result"] != "pasted" && report["result"] != "unconfirmed" {
                problems.push(format!("result {}", report["result"]));
            }
            if report["restored"] == json!(false) {
                problems.push("engine could not restore".into());
            }
            if report["result"] == "not_read" || std::env::var_os("SPIKE_TRACE").is_some() {
                eprintln!(
                    "{} {} {}",
                    report["result"], report["read_ms"], report["trace"]
                );
            }
            if report["retried"] == json!(true) {
                *tally
                    .failures
                    .entry("note: second key sent".into())
                    .or_default() += 1;
            }
            if report["read_by_target"] == json!(false) {
                *tally
                    .failures
                    .entry(format!("note: read by {}", report["readers"]))
                    .or_default() += 1;
            }
            tally.time("read", &report["read_ms"]);
            tally.time("total", &report["total_ms"]);
            tally.time("gap", &report["longest_gap_ms"]);
        }
        Err(error) => problems.push(error),
    }
    aftermath(subject, &original, kind, &mut problems);
    if !subject.holds(&token)? {
        problems.push(format!(
            "text did not arrive (original {kind}, key held {} ms)",
            HOLDS[i % HOLDS.len()]
        ));
    }
    tally.add(problems);
    Ok(())
}

// ---- suites

fn core(app: &str, count: usize, mode: &str) -> Outcome<Value> {
    if app == "explorer" {
        return explorer(count, mode);
    }
    let subject = open_subject(app)?;
    let mut spike = Spike::start(config(mode, &[]))?;
    activate(subject.window)?;
    let (mut copy, mut nothing, mut paste) = Default::default();
    let mut stopped = None;
    for i in 0..count {
        let step = copy_once(&mut spike, &subject, i, &mut copy)
            .and_then(|()| paste_once(&mut spike, &subject, i, &mut paste))
            .and_then(|()| nothing_once(&mut spike, &subject, i, &mut nothing));
        if let Err(error) = step {
            stopped = Some(error);
            break;
        }
    }
    let (copy, nothing, paste): (Tally, Tally, Tally) = (copy, nothing, paste);
    Ok(json!({
        "suite": "core", "app": app, "mode": mode, "stopped": stopped,
        "setup_retries": SETUP_RETRIES.load(Ordering::SeqCst),
        "copy": copy.json(), "paste": paste.json(), "nothing_selected": nothing.json()
    }))
}

struct Folders {
    source: Subject,
    target: Subject,
    files: Vec<String>,
    copies: Vec<PathBuf>,
}

impl Folders {
    /// These files are created by the pastes of this test.
    fn remove_copies(&self) -> Outcome {
        wait_for(3000, "file removal", || {
            let gone = |path: &PathBuf| std::fs::remove_file(path).is_ok() || !path.exists();
            self.copies.iter().all(gone).then_some(())
        })
    }

    fn arrived(&self, limit_ms: u64) -> bool {
        wait_for(limit_ms, "files", || {
            self.copies.iter().all(|path| path.exists()).then_some(())
        })
        .is_ok()
    }

    /// Home selects one file and Ctrl+Space takes the selection away. The native copy tells
    /// when nothing is selected.
    fn select_nothing(&self) -> Outcome {
        activate(self.target.window)?;
        wait_for(8000, "empty selection", || {
            let before = set_clipboard(&[]).map(|_| sequence()).ok()?;
            sleep(Duration::from_millis(120));
            self.target.keys(&[&[VK_CONTROL, VK_C]]).ok()?;
            sleep(Duration::from_millis(250));
            if sequence() == before {
                return Some(());
            }
            self.target
                .keys(&[&[VK_HOME], &[VK_CONTROL, VK_SPACE]])
                .ok()?;
            None
        })
    }

    fn close(self) {
        for subject in [&self.source, &self.target] {
            unsafe { PostMessageW(subject.window, WM_CLOSE, 0, 0) };
        }
        std::mem::forget((self.source, self.target));
    }
}

fn open_folders() -> Outcome<Folders> {
    let io = |error: std::io::Error| error.to_string();
    let open = |name: &str| -> Outcome<(PathBuf, Subject)> {
        let folder = work().join(format!("{MARKER}-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).map_err(io)?;
        if name == "from" {
            for file in ["하나.txt", "two.txt"] {
                std::fs::write(folder.join(file), file).map_err(io)?;
            }
        }
        let anchor = folder.join(if name == "from" {
            "two.txt"
        } else {
            "anchor.txt"
        });
        if name == "to" {
            std::fs::write(&anchor, "").map_err(io)?;
        }
        // Opening with a selected file puts the focus into the file list.
        Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{}\"", anchor.display()))
            .spawn()
            .map_err(io)?;
        let title = folder
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let window = wait_for(20_000, "folder window", || {
            find_window("explorer.exe", &title)
        })?;
        let subject = Subject {
            name: "explorer".into(),
            exe: "explorer.exe".into(),
            window,
            own: false,
        };
        activate(window)?;
        Ok((folder, subject))
    };
    let (from, source) = open("from")?;
    let (to, target) = open("to")?;
    let mut files: Vec<String> = ["하나.txt", "two.txt"]
        .iter()
        .map(|name| from.join(name).display().to_string())
        .collect();
    files.sort();
    let copies: Vec<PathBuf> = ["하나.txt", "two.txt"]
        .iter()
        .map(|name| to.join(name))
        .collect();
    let folders = Folders {
        source,
        target,
        files,
        copies,
    };
    // Both lists have to answer the native shortcuts first.
    let mut ready = false;
    for _ in 0..6 {
        activate(folders.source.window)?;
        set_clipboard(&[])?;
        folders
            .source
            .keys(&[&[VK_CONTROL, VK_A], &[VK_CONTROL, VK_C]])?;
        sleep(Duration::from_millis(700));
        if snapshot()?.get(CF_HDROP).is_none() {
            continue;
        }
        activate(folders.target.window)?;
        folders.target.keys(&[&[VK_CONTROL, VK_V]])?;
        if folders.arrived(2500) {
            ready = true;
            break;
        }
    }
    if !ready {
        return Err("setup: the folder windows never took native shortcuts".into());
    }
    sleep(Duration::from_millis(500));
    folders.remove_copies()?;
    Ok(folders)
}

/// How soon after a change Explorer accepts its own paste shortcut, without the spike.
fn drop_formats(count: usize) -> Outcome<Value> {
    let folders = open_folders()?;
    let mut results = serde_json::Map::new();
    let list = Format {
        id: CF_HDROP,
        bytes: encode_files(&folders.files),
    };
    for wait in [30, 80, 120, 180, 250, 400] {
        let mut ok = 0;
        for i in 0..count {
            folders.select_nothing()?;
            base(i * 3)?;
            set_clipboard(std::slice::from_ref(&list))?;
            sleep(Duration::from_millis(wait));
            folders.target.keys(&[&[VK_CONTROL, VK_V]])?;
            ok += usize::from(folders.arrived(1500));
            sleep(Duration::from_millis(300));
            folders.remove_copies()?;
        }
        results.insert(format!("{wait} ms"), json!(format!("{ok}/{count}")));
    }
    folders.close();
    Ok(json!({ "suite": "drop_formats", "results": results }))
}

fn explorer(count: usize, mode: &str) -> Outcome<Value> {
    let folders = open_folders()?;
    let Folders {
        source,
        target,
        files,
        ..
    } = &folders;
    let mut spike = Spike::start(config(mode, &[]))?;
    let (mut copy, mut paste, mut nothing) = (Tally::default(), Tally::default(), Tally::default());

    let mut run = |i: usize| -> Outcome {
        activate(source.window)?;
        source.select_all()?;
        let (original, _, kind) = base(i)?;
        spike.send(json!({ "cmd": "expect", "texts": [files.join("|"), r"C:\Windows\win.ini"] }));
        spike.drain();
        press(CTRL_SHIFT, VK_C, HOLDS[i % HOLDS.len()])?;
        let mut problems = vec![];
        match spike.expect("copy", 5000) {
            Ok(report) => {
                if report["exact"] == 1 {
                    problems.push("STALE CONTENT".into());
                } else if report["exact"] != 0 {
                    problems.push(format!("result {}", report["result"]));
                }
                copy.time("read", &report["read_ms"]);
                copy.time("total", &report["total_ms"]);
            }
            Err(error) => problems.push(error),
        }
        aftermath(source, &original, kind, &mut problems);
        copy.add(problems);

        activate(target.window)?;
        folders.select_nothing()?;
        let (original, _, kind) = base(i)?;
        spike.send(json!({ "cmd": "expect", "texts": [r"C:\Windows\win.ini"] }));
        spike.drain();
        press(CTRL_SHIFT, VK_C, HOLDS[i % HOLDS.len()])?;
        let mut problems = vec![];
        match spike.expect("copy", 5000) {
            Ok(report) if report["exact"] == 0 => problems.push("STALE CONTENT".into()),
            Ok(report) if report["result"] != "no_selection" => {
                problems.push(format!("result {}", report["result"]));
            }
            Ok(_) => {}
            Err(error) => problems.push(error),
        }
        aftermath(target, &original, kind, &mut problems);
        nothing.add(problems);

        let (original, _, kind) = base(i)?;
        press(CTRL_SHIFT, VK_V, HOLDS[i % HOLDS.len()])?;
        let mut problems = vec![];
        match spike.expect("paste", 5000) {
            Ok(report) => {
                if report["result"] != "pasted" && report["result"] != "unconfirmed" {
                    problems.push(format!("result {}", report["result"]));
                }
                if std::env::var_os("SPIKE_TRACE").is_some() {
                    eprintln!(
                        "{} {} {}",
                        report["result"], report["retried"], report["trace"]
                    );
                }
                paste.time("read", &report["read_ms"]);
                paste.time("total", &report["total_ms"]);
                paste.time("gap", &report["longest_gap_ms"]);
            }
            Err(error) => problems.push(error),
        }
        aftermath(target, &original, kind, &mut problems);
        if !folders.arrived(3000) {
            let there = folders.copies.iter().filter(|path| path.exists()).count();
            let in_front = spike::process::Target::foreground();
            // The same content with the native shortcut tells whether the window or the spike failed.
            set_clipboard(&[Format {
                id: CF_HDROP,
                bytes: encode_files(files),
            }])?;
            sleep(Duration::from_millis(250));
            target.keys(&[&[VK_CONTROL, VK_V]])?;
            let native = folders.arrived(3000);
            eprintln!(
                "round {i}: {there} files arrived, front {} {} same window {}, native paste {native}",
                in_front.exe,
                in_front.class,
                front() == target.window
            );
            check_user()?;
            problems.push("files did not arrive".into());
        }
        paste.add(problems);
        folders.remove_copies()?;
        Ok(())
    };
    let stopped = (0..count).try_for_each(&mut run).err();
    folders.close();
    Ok(json!({
        "suite": "core", "app": "explorer", "mode": mode, "stopped": stopped,
        "copy": copy.json(), "paste": paste.json(), "nothing_selected": nothing.json()
    }))
}

fn set_hangul(window: HWND, on: bool) -> bool {
    const GET: usize = 1;
    const SET: usize = 2;
    unsafe {
        let ime = ImmGetDefaultIMEWnd(window);
        SendMessageW(ime, IME_CONTROL, SET, isize::from(on));
        SendMessageW(ime, IME_CONTROL, GET, 0) & 1 == isize::from(on)
    }
}

/// Repeats copy and paste with Hangul input on, and pastes in the middle of a syllable.
fn ime(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut spike = Spike::start(config("register", &[]))?;
    activate(subject.window)?;
    subject.clear()?;
    let mut hangul = set_hangul(subject.window, true);
    // The mode is trusted only when real key presses give Hangul.
    subject.keys(&[&[b'R' as u16], &[b'K' as u16], &[VK_RIGHT]])?;
    let read = || wait_for(4000, "typed text", || subject.read().ok());
    let mut typed = read()?;
    if typed != "가" {
        subject.clear()?;
        subject.keys(&[&[VK_HANGUL], &[b'R' as u16], &[b'K' as u16], &[VK_RIGHT]])?;
        typed = read()?;
        hangul = typed == "가";
    }
    let (mut copy, mut paste, mut composing) =
        (Tally::default(), Tally::default(), Tally::default());
    let mut run = |i: usize| -> Outcome {
        copy_once(&mut spike, &subject, i, &mut copy)?;
        paste_once(&mut spike, &subject, i, &mut paste)?;
        subject.clear()?;
        let token = format!("mid{i}");
        spike.set_slot(&token)?;
        subject.keys(&[&[b'R' as u16], &[b'K' as u16]])?;
        spike.drain();
        press(CTRL_SHIFT, VK_V, 40)?;
        spike.expect("paste", 5000)?;
        let ok = subject.holds(&format!("가{token}"))?;
        composing.add(if ok {
            vec![]
        } else {
            vec!["syllable or text lost".into()]
        });
        Ok(())
    };
    let stopped = (0..count).try_for_each(&mut run).err();
    set_hangul(subject.window, false);
    Ok(json!({
        "suite": "ime", "app": app, "hangul_on": hangul && typed == "가", "stopped": stopped,
        "copy": copy.json(), "paste": paste.json(), "while_composing": composing.json()
    }))
}

/// Ctrl+Shift stays down while C and then V are tapped.
fn hold(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut spike = Spike::start(config("register", &[]))?;
    activate(subject.window)?;
    let mut tally = Tally::default();
    for i in 0..count {
        let token = format!("hold{i}");
        subject.fill(&token)?;
        subject.select_all()?;
        spike.drain();
        for &vk in CTRL_SHIFT {
            send(&[event(vk, true)]);
        }
        press(&[], VK_C, 20)?;
        let copied = spike.expect("copy", 5000);
        let down: Vec<u16> = [
            VK_LCONTROL,
            VK_RCONTROL,
            VK_CONTROL,
            VK_LSHIFT,
            VK_RSHIFT,
            VK_SHIFT,
        ]
        .into_iter()
        .filter(|&vk| is_down(vk))
        .collect();
        press(&[], VK_V, 20)?;
        let pasted = spike.expect("paste", 1500);
        for &vk in CTRL_SHIFT.iter().rev() {
            send(&[event(vk, false)]);
        }
        let mut problems = vec![];
        if copied.is_err() || pasted.is_err() {
            problems.push(format!("second shortcut not seen, down {down:x?}"));
        }
        if !subject.holds(&token)? {
            // Only text of this test is in the field.
            let text = subject
                .read()
                .unwrap_or_else(|error| format!("unreadable: {error}"));
            let of = |event: &Outcome<Value>| {
                event
                    .as_ref()
                    .map(|event| event["result"].clone())
                    .unwrap_or_default()
            };
            eprintln!(
                "{token}: {text:?}, copy {}, paste {}",
                of(&copied),
                of(&pasted)
            );
            problems.push("field changed in another way".into());
        }
        tally.add(problems);
    }
    Ok(json!({ "suite": "hold", "app": app, "copy_then_paste": tally.json() }))
}

/// Copies right after another clipboard change.
fn rush(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut spike = Spike::start(config("register", &[]))?;
    activate(subject.window)?;
    let token = String::from("rush");
    subject.fill(&token)?;
    subject.select_all()?;
    sleep(Duration::from_millis(400));
    let mut tally = Tally::default();
    for i in 0..count {
        set_clipboard(&[Format {
            id: CF_UNICODETEXT,
            bytes: encode_text(&format!("other{i}")),
        }])?;
        sleep(Duration::from_millis([20, 40, 60, 100][i % 4]));
        spike.drain();
        press(CTRL_SHIFT, VK_C, 20)?;
        let report = spike.expect("copy", 5000)?;
        let mut problems = vec![];
        if report["result"] != "copied" {
            problems.push(format!("result {}", report["result"]));
        }
        tally.time("total", &report["total_ms"]);
        tally.add(problems);
        sleep(Duration::from_millis(350));
    }
    Ok(json!({ "suite": "rush", "app": app, "copy": tally.json() }))
}

/// The app in front keeps its own Ctrl+Shift+V.
fn yielding(app: &str, count: usize, mode: &str) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let other = open_subject("notepad")?;
    let mut spike = Spike::start(config(mode, &[&subject.exe]))?;
    spike.set_slot("from the engine")?;
    let (mut settled, mut rushed, mut back) =
        (Tally::default(), Tally::default(), Tally::default());
    let mut run = |i: usize| -> Outcome {
        for (tally, pause) in [(&mut settled, 300), (&mut rushed, 0)] {
            activate(other.window)?;
            other.fill("away")?;
            sleep(Duration::from_millis(150));
            activate(subject.window)?;
            subject.clear()?;
            let own = format!("own{i}");
            set_clipboard(&[Format {
                id: CF_UNICODETEXT,
                bytes: encode_text(&own),
            }])?;
            if pause == 0 {
                activate(other.window)?;
                sleep(Duration::from_millis(150));
                activate(subject.window)?;
            }
            sleep(Duration::from_millis(pause));
            spike.drain();
            press(CTRL_SHIFT, VK_V, 30)?;
            let ok = subject.holds(&own)?;
            let engine = spike.drain().iter().any(|event| event["event"] == "paste");
            let mut problems = vec![];
            if engine {
                problems.push("engine took the key".into());
            }
            if !ok {
                problems.push("app shortcut did not work".into());
            }
            tally.add(problems);
        }
        activate(other.window)?;
        other.fill("again")?;
        other.select_all()?;
        sleep(Duration::from_millis(150));
        spike.drain();
        press(CTRL_SHIFT, VK_C, 30)?;
        let ok = spike
            .expect("copy", 3000)
            .is_ok_and(|report| report["result"] == "copied");
        back.add(if ok {
            vec![]
        } else {
            vec!["shortcut did not come back".into()]
        });
        spike.set_slot("from the engine")
    };
    let stopped = (0..count).try_for_each(&mut run).err();
    Ok(json!({
        "suite": "yield", "app": app, "mode": mode, "stopped": stopped,
        "after_300_ms": settled.json(), "right_after_switch": rushed.json(), "other_app": back.json()
    }))
}

fn shortcut(ctrl: bool, alt: bool, shift: bool, vk: u16) -> Shortcut {
    Shortcut {
        ctrl,
        alt,
        shift,
        win: false,
        vk,
    }
}

/// Tries to register each combination once on this PC and releases it again.
fn probe() -> Value {
    let mut result = serde_json::Map::new();
    for (name, ctrl, alt, shift) in [
        ("Ctrl+Shift", true, false, true),
        ("Alt", false, true, false),
        ("Ctrl+Alt", true, true, false),
        ("Alt+Shift", false, true, true),
    ] {
        for (key, vk) in [("C", VK_C), ("V", VK_V), ("Space", VK_SPACE)] {
            let shortcut = shortcut(ctrl, alt, shift, vk);
            let ok = unsafe {
                let ok =
                    RegisterHotKey(std::ptr::null_mut(), 9, shortcut.modifiers(), u32::from(vk))
                        != 0;
                UnregisterHotKey(std::ptr::null_mut(), 9);
                ok
            };
            result.insert(
                format!("{name}+{key}"),
                json!(if ok { "free" } else { "taken" }),
            );
        }
    }
    json!({ "suite": "probe", "result": result })
}

/// Watches which programs open the clipboard after a change, and when they are done.
fn listeners(count: usize) -> Outcome<Value> {
    let mut last = vec![];
    let mut longest_pause = vec![];
    let mut programs: BTreeMap<String, usize> = BTreeMap::new();
    for i in 0..count {
        check_user()?;
        set_clipboard(&[Format {
            id: CF_UNICODETEXT,
            bytes: encode_text(&format!("listen{i}")),
        }])?;
        let start = Instant::now();
        let (mut end, mut pause) = (0.0, 0.0f64);
        let mut seen = std::collections::BTreeSet::new();
        while start.elapsed() < Duration::from_millis(400) {
            let holder = unsafe { GetOpenClipboardWindow() };
            if !holder.is_null() {
                let now = start.elapsed().as_secs_f64() * 1000.0;
                pause = pause.max(now - end);
                end = now;
                seen.insert(pid_of(holder));
            }
            std::hint::spin_loop();
        }
        last.push(json!(end));
        longest_pause.push(json!(pause));
        for pid in seen {
            *programs.entry(exe_of(pid)).or_default() += 1;
        }
    }
    let mut tally = Tally::default();
    last.iter().for_each(|value| tally.time("last_open", value));
    longest_pause
        .iter()
        .for_each(|value| tally.time("longest_pause", value));
    Ok(
        json!({ "suite": "listeners", "changes": count, "programs": programs, "times": tally.json()["ms"] }),
    )
}

fn bind(app: &str) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut checks = serde_json::Map::new();
    let mut spike = Spike::start(config("register", &[]))?;
    checks.insert("plugin_panel_shortcut".into(), spike.started[PANEL].clone());
    checks.insert(
        "plugin_error_when_taken".into(),
        spike.started[CONFLICT].clone(),
    );

    let works = |spike: &mut Spike, modifiers: &[u16], key: u16| -> Outcome<bool> {
        activate(subject.window)?;
        subject.fill("bindcheck")?;
        subject.select_all()?;
        spike.drain();
        press(modifiers, key, 30)?;
        Ok(spike
            .expect("copy", 1500)
            .is_ok_and(|report| report["result"] == "copied"))
    };
    let try_bind = |spike: &mut Spike, copy: Shortcut, paste: Shortcut| -> Value {
        spike.drain();
        spike.send(json!({ "cmd": "bind", "copy": copy, "paste": paste }));
        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            if let Ok(value) = spike.events.recv_timeout(Duration::from_millis(100))
                && ["bound", "bind_failed"]
                    .iter()
                    .any(|name| value["event"] == *name)
            {
                return value;
            }
        }
        json!(null)
    };

    let alt = (
        shortcut(false, true, false, VK_C),
        shortcut(false, true, false, VK_V),
    );
    let default = (Shortcut::ctrl_shift(VK_C), Shortcut::ctrl_shift(VK_V));

    // Taken: this process holds the second shortcut of the new pair.
    let held = shortcut(true, true, false, VK_V);
    unsafe {
        RegisterHotKey(
            std::ptr::null_mut(),
            1,
            held.modifiers(),
            u32::from(held.vk),
        )
    };
    let answer = try_bind(&mut spike, shortcut(true, true, false, VK_C), held);
    checks.insert("taken".into(), answer);
    checks.insert(
        "old_works_after_taken".into(),
        json!(works(&mut spike, CTRL_SHIFT, VK_C)?),
    );
    unsafe { UnregisterHotKey(std::ptr::null_mut(), 1) };

    let invalid = [
        (
            "windows_key",
            Shortcut {
                win: true,
                ..default.0
            },
        ),
        (
            "f12",
            Shortcut {
                vk: VK_F12,
                ..default.0
            },
        ),
        ("ctrl_c", shortcut(true, false, false, VK_C)),
        ("no_modifier", shortcut(false, false, false, VK_C)),
        ("same_as_paste", default.1),
    ];
    for (name, copy) in invalid {
        checks.insert(
            format!("invalid_{name}"),
            try_bind(&mut spike, copy, default.1)["error"].clone(),
        );
    }
    checks.insert(
        "old_works_after_invalid".into(),
        json!(works(&mut spike, CTRL_SHIFT, VK_C)?),
    );

    checks.insert(
        "change_to_alt".into(),
        try_bind(&mut spike, alt.0, alt.1)["event"].clone(),
    );
    checks.insert(
        "alt_works".into(),
        json!(works(&mut spike, &[VK_LMENU], VK_C)?),
    );
    checks.insert(
        "old_is_released".into(),
        json!(!works(&mut spike, CTRL_SHIFT, VK_C)?),
    );

    drop(spike);
    let mut spike = Spike::start(Value::Null)?;
    checks.insert(
        "alt_works_after_restart".into(),
        json!(works(&mut spike, &[VK_LMENU], VK_C)?),
    );
    checks.insert(
        "swap".into(),
        try_bind(&mut spike, alt.1, alt.0)["event"].clone(),
    );
    checks.insert(
        "change_back".into(),
        try_bind(&mut spike, default.0, default.1)["event"].clone(),
    );
    checks.insert(
        "default_works_again".into(),
        json!(works(&mut spike, CTRL_SHIFT, VK_C)?),
    );
    drop(spike);

    // Taken before the app starts.
    let held = default.0;
    unsafe {
        RegisterHotKey(
            std::ptr::null_mut(),
            1,
            held.modifiers(),
            u32::from(held.vk),
        )
    };
    let spike = Spike::start(Value::Null)?;
    checks.insert("start_while_taken".into(), spike.started[READY].clone());
    unsafe { UnregisterHotKey(std::ptr::null_mut(), 1) };
    Ok(json!({ "suite": "bind", "app": app, "checks": checks }))
}

/// Chrome marks incognito copies with the documented private formats.
fn private(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut spike = Spike::start(config("register", &[]))?;
    activate(subject.window)?;
    let mut results: BTreeMap<String, usize> = BTreeMap::new();
    for i in 0..count {
        subject.fill(&format!("secret{i}"))?;
        subject.select_all()?;
        spike.drain();
        press(CTRL_SHIFT, VK_C, 30)?;
        let report = spike.expect("copy", 5000)?;
        *results.entry(report["result"].to_string()).or_default() += 1;
    }
    subject.read()?;
    let names: Vec<String> = snapshot()?
        .formats
        .iter()
        .map(|format| format_name(format.id))
        .collect();
    Ok(json!({ "suite": "private", "app": app, "results": results, "formats": names }))
}

fn paste_only(app: &str, count: usize, quiet: &str) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut settings = config("register", &[]);
    settings["quiet_ms"] = json!(quiet.parse::<u64>().unwrap_or(30));
    settings["paste_timeout_ms"] = json!(600);
    let mut spike = Spike::start(settings)?;
    activate(subject.window)?;
    let mut tally = Tally::default();
    for i in 0..count {
        paste_once(&mut spike, &subject, i, &mut tally)?;
    }
    Ok(json!({ "suite": "paste", "app": app, "quiet_ms": quiet, "result": tally.json() }))
}

/// Uses clipboards that real apps made, with their own formats and delayed rendering.
fn originals(count: usize) -> Outcome<Value> {
    let mut results = vec![];
    for name in ["chrome", "vscode", "terminal"] {
        let source = open_subject(name)?;
        let other = open_subject("notepad")?;
        let mut spike = Spike::start(config("register", &[]))?;
        let mut tally = Tally::default();
        let mut skipped = vec![];
        let mut formats = vec![];
        for i in 0..count {
            // Filling uses the clipboard, so the field comes before the original.
            activate(other.window)?;
            other.fill("other")?;
            other.select_all()?;
            activate(source.window)?;
            source.fill(&format!("rich{i}"))?;
            source.read()?;
            let original = snapshot()?;
            formats = original
                .formats
                .iter()
                .map(|format| format_name(format.id))
                .collect();
            skipped.clone_from(&original.skipped);
            activate(other.window)?;
            sleep(Duration::from_millis(120));
            let mut problems = vec![];
            spike.drain();
            press(CTRL_SHIFT, VK_C, 30)?;
            spike.expect("copy", 5000)?;
            aftermath(&other, &original, "after copy", &mut problems);
            press(CTRL_SHIFT, VK_V, 30)?;
            spike.expect("paste", 5000)?;
            aftermath(&other, &original, "after paste", &mut problems);
            tally.add(problems);
        }
        results.push(json!({ "source": name, "formats": formats, "not_restorable": skipped, "result": tally.json() }));
    }
    Ok(json!({ "suite": "originals", "results": results }))
}

/// Sends nothing. The user presses the real keys, for example with an elevated app in front.
fn listen(seconds: u64, mode: &str) -> Outcome<Value> {
    let mut spike = Spike::start(config(mode, &[]))?;
    spike.set_slot("from the engine")?;
    let (mut seen, mut fronts) = (vec![], vec![]);
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(seconds) {
        let target = spike::process::Target::foreground();
        let now = json!([target.exe, target.elevated]);
        if fronts.last() != Some(&now) {
            fronts.push(now);
        }
        for event in spike.drain() {
            if event["event"] == "copy" || event["event"] == "paste" {
                seen.push(json!([
                    event["event"],
                    event["result"],
                    event["target"]["exe"],
                    event["target"]["elevated"]
                ]));
            }
        }
        sleep(Duration::from_millis(50));
    }
    Ok(json!({ "suite": "listen", "mode": mode, "shortcuts": seen, "in_front": fronts }))
}

/// Which contents end up in the Windows clipboard history (Win+V).
fn history(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut spike = Spike::start(config("register", &[]))?;
    let stamp = std::process::id();
    let (mut texts, mut problems) = (vec![], 0);
    for i in 0..count {
        let [original, copied, pasted] =
            ["original", "copied", "pasted"].map(|kind| format!("{kind}-{stamp}-{i}"));
        activate(subject.window)?;
        subject.clear()?;
        // `fill` checks with a normal copy, which would put the text into the history itself.
        set_clipboard(&[Format {
            id: CF_UNICODETEXT,
            bytes: encode_text(&copied),
        }])?;
        sleep(Duration::from_millis(250));
        subject.keys(&[&[VK_CONTROL, VK_V]])?;
        sleep(Duration::from_millis(250));
        subject.select_all()?;
        // Like a copy of the user: without the markers.
        let clipboard =
            Open::retry(no_owner(), Duration::from_secs(2), sleep).ok_or("clipboard is busy")?;
        clipboard.empty();
        clipboard.write(CF_UNICODETEXT, &encode_text(&original));
        drop(clipboard);
        sleep(Duration::from_millis(500));
        spike.drain();
        press(CTRL_SHIFT, VK_C, 30)?;
        let copy = spike.expect("copy", 5000)?;
        sleep(Duration::from_millis(200));
        spike.set_slot(&pasted)?;
        press(CTRL_SHIFT, VK_V, 30)?;
        let paste = spike.expect("paste", 5000)?;
        problems += usize::from(copy["result"] != "copied" || paste["result"] != "pasted");
        sleep(Duration::from_millis(300));
        texts.push([original, copied, pasted]);
    }
    let script = concat!(env!("CARGO_MANIFEST_DIR"), "/src/bin/measure/history.ps1");
    let wanted: Vec<String> = texts
        .iter()
        .flatten()
        .map(|text| format!("'{text}'"))
        .collect();
    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command"])
        .arg(format!("& '{script}' -Texts {}", wanted.join(",")))
        .output()
        .map_err(|error| error.to_string())?;
    let found: Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| format!("history: {}", String::from_utf8_lossy(&output.stderr)))?;
    let kept = |kind: usize| {
        texts
            .iter()
            .filter(|text| found[&text[kind]] == json!(true))
            .count()
    };
    Ok(json!({
        "suite": "history", "app": app, "rounds": count, "status": found["status"],
        "failed_shortcuts": problems, "kept_in_history": {
            "original_control": kept(0), "copied_with_sharely": kept(1), "pasted_with_sharely": kept(2)
        }
    }))
}

fn big() -> Outcome<Value> {
    let subject = open_subject("notepad")?;
    let mut spike = Spike::start(config("register", &[]))?;
    let mut results = vec![];
    let text = |megabytes: usize| Format {
        id: CF_UNICODETEXT,
        bytes: encode_text(&"가".repeat(megabytes << 19)),
    };
    let cases = [
        ("text 1 MB", text(1)),
        ("text 10 MB", text(10)),
        ("text 100 MB", text(100)),
        (
            "image 3840x2160",
            Format {
                id: CF_DIB,
                bytes: dib(3840, 2160, 3),
            },
        ),
        (
            "image 7680x4320",
            Format {
                id: CF_DIB,
                bytes: dib(7680, 4320, 5),
            },
        ),
    ];
    for (name, format) in cases {
        for wait in [30, 1500] {
            let (mut copied, mut pasted, mut restored) = (0, 0, 0);
            let (mut copy_ms, mut paste_ms) = (vec![], vec![]);
            for _ in 0..3 {
                activate(subject.window)?;
                subject.fill("small")?;
                let original = set_clipboard(std::slice::from_ref(&format))?;
                subject.select_all()?;
                sleep(Duration::from_millis(wait));
                spike.drain();
                press(CTRL_SHIFT, VK_C, 30)?;
                let copy = spike.expect("copy", 20_000)?;
                let after_copy = snapshot()?.same_content(&original);
                press(CTRL_SHIFT, VK_V, 30)?;
                let paste = spike.expect("paste", 20_000)?;
                copied += usize::from(copy["result"] == "copied");
                pasted += usize::from(paste["result"] == "pasted");
                restored += usize::from(after_copy && snapshot()?.same_content(&original));
                copy_ms.push(copy["total_ms"].clone());
                paste_ms.push(paste["total_ms"].clone());
            }
            results.push(json!({
                "original": name, "changed_ms_ago": wait, "of": 3, "copied": copied,
                "pasted": pasted, "restored": restored, "copy_ms": copy_ms, "paste_ms": paste_ms
            }));
        }
    }
    Ok(json!({ "suite": "big", "results": results }))
}

fn panel(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut spike = Spike::start(config("register", &[]))?;
    let mut tally = Tally::default();
    for i in 0..count {
        activate(subject.window)?;
        subject.clear()?;
        let token = format!("panel{i}");
        spike.set_slot(&token)?;
        spike.drain();
        press(CTRL_SHIFT, VK_SPACE, 30)?;
        let mut problems = vec![];
        let shown = wait_for(3000, "panel in front", || {
            (exe_of(pid_of(front())) == "sharely-windows-hotkeys-spike.exe").then_some(())
        });
        if shown.is_err() {
            check_user()?;
            problems.push("panel did not get focus".into());
        } else {
            sleep(Duration::from_millis(150));
            send(&[event(VK_RETURN, true), event(VK_RETURN, false)]);
            match spike.expect("paste", 4000) {
                Ok(report) if report["result"] == "pasted" => {}
                Ok(report) => problems.push(format!("result {}", report["result"])),
                Err(error) => problems.push(error),
            }
            if front() != subject.window {
                problems.push("focus did not return".into());
                activate(subject.window)?;
            }
            if !subject.holds(&token)? {
                problems.push("text did not arrive".into());
            }
        }
        tally.add(problems);
    }
    Ok(json!({ "suite": "panel", "app": app, "result": tally.json() }))
}

/// Pastes an image into a web page, which reports its size in the window title.
fn image(count: usize) -> Outcome<Value> {
    let subject = open_subject("chrome")?;
    let mut spike = Spike::start(config("register", &[]))?;
    activate(subject.window)?;
    let mut tally = Tally::default();
    for i in 0..count {
        let (width, height) = (100 + i as i32, 80);
        set_clipboard(&[Format {
            id: CF_DIB,
            bytes: dib(width, height, 9),
        }])?;
        spike.send(json!({ "cmd": "set_slot_from_clipboard" }));
        spike.expect("slot_set", 3000)?;
        let (original, _, kind) = base(i)?;
        spike.drain();
        press(CTRL_SHIFT, VK_V, 30)?;
        let report = spike.expect("paste", 5000)?;
        let mut problems = vec![];
        if report["result"] != "pasted" && report["result"] != "unconfirmed" {
            problems.push(format!("result {}", report["result"]));
        }
        tally.time("gap", &report["longest_gap_ms"]);
        aftermath(&subject, &original, kind, &mut problems);
        let title = format!("image {width}x{height}");
        if wait_for(2000, "image", || find_window("chrome.exe", &title)).is_err() {
            check_user()?;
            problems.push("image did not arrive".into());
        }
        tally.add(problems);
    }
    Ok(json!({ "suite": "image", "app": "chrome", "result": tally.json() }))
}

/// Shows what Ctrl+C does to a terminal without a selection, compared with Ctrl+Insert.
fn interrupt() -> Outcome<Value> {
    let subject = open_subject("terminal")?;
    let mut result = serde_json::Map::new();
    for (name, insert) in [("ctrl_c", false), ("ctrl_insert", true)] {
        let mut settings = config("register", &[]);
        settings["terminal_insert_keys"] = json!(insert);
        let mut spike = Spike::start(settings)?;
        activate(subject.window)?;
        let token = format!("typed{}", u8::from(insert));
        subject.fill(&token)?;
        press(CTRL_SHIFT, VK_C, 30)?;
        let report = spike.expect("copy", 5000)?;
        // A character typed now follows the token only if the line is still there.
        send(&[
            unicode(u16::from(b'Z'), true),
            unicode(u16::from(b'Z'), false),
        ]);
        sleep(Duration::from_millis(200));
        let kept = subject.read()?.contains(&format!("{token}Z"));
        result.insert(
            name.into(),
            json!({ "result": report["result"], "typed_line_kept": kept }),
        );
    }
    Ok(json!({ "suite": "interrupt", "result": result }))
}
