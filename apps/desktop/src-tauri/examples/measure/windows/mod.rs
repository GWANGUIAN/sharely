//! Drives real apps and checks the installed Sharely from the outside, together with a second
//! device of the same space. How to run it is in `docs/research/windows-app-result.md`.
//!
//! A parent process keeps the clipboard of the user in memory and puts it back even when the
//! run fails. Any key press or click of the user stops the run. Only synthetic text is used and
//! reports hold counts and times, never clipboard content.

#[path = "../../../src/system/windows/clipboard.rs"]
#[allow(dead_code)]
mod clipboard;
#[path = "../../../src/system/windows/keys.rs"]
#[allow(dead_code)]
mod keys;
mod kit;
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

use clipboard::*;
use keys::{is_down, send};
use kit::*;
use serde_json::{Value, json};
use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow,
};
use windows_sys::Win32::System::Threading::{
    OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows_sys::Win32::UI::Input::Ime::ImmGetDefaultIMEWnd;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

type Fail = String;
type Outcome<T = ()> = Result<T, Fail>;

const MARKER: &str = "sharely-test";
const APP: &str = "sharely-desktop.exe";
const IME_CONTROL: u32 = 0x283;
static SETUP_RETRIES: AtomicUsize = AtomicUsize::new(0);
static STOPPED: AtomicBool = AtomicBool::new(false);

pub fn main() {
    if std::env::var_os("MEASURE_GUARDED").is_none() {
        std::process::exit(guard());
    }
    watch_user();
    // Never end this from the outside: then nobody puts the clipboard back.
    std::thread::spawn(|| {
        sleep(Duration::from_secs(100));
        STOPPED.store(true, Ordering::SeqCst);
    });
    let args: Vec<String> = std::env::args().skip(1).collect();
    let suite = args.first().map(String::as_str).unwrap_or_default();
    let app = args.get(1).map(String::as_str).unwrap_or_default();
    let count = args.get(2).and_then(|n| n.parse().ok()).unwrap_or(20);
    let result = match suite {
        "core" if app == "explorer" => explorer(count),
        "core" => core(app, count),
        "ime" => ime(app, count),
        "hold" => hold(app, count),
        "yield" => yielding(app, count),
        "private" => private(app, count),
        "originals" => originals(count),
        "big" => big(),
        "panel" => panel(app, count),
        "image" => image(count),
        "file" => paste_files(count),
        "preview" => preview(app, count),
        "preview-off" => preview_off(app, count),
        "automatic" => automatic(count),
        "alternate" => alternate(app, count),
        "listen" => listen(count as u64),
        "history" => history(app, count),
        "titlebar" => titlebar::run(app),
        _ => Err(format!("unknown suite {suite}")),
    };
    release_keys();
    let mut value =
        result.unwrap_or_else(|error| json!({ "suite": suite, "app": app, "error": error }));
    value["main_window_open"] = json!(main_window().is_some());
    println!("{value}");
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(work().join("results.jsonl"))
    {
        let _ = writeln!(file, "{value}");
    }
}

/// The other windows of the app stay on top of everything, or are helpers that nobody sees.
fn main_window() -> Option<HWND> {
    let is_other = |window| {
        let style = unsafe { GetWindowLongPtrW(window, GWL_EXSTYLE) } as u32;
        style & (WS_EX_TOPMOST | WS_EX_TOOLWINDOW) != 0
    };
    windows()
        .into_iter()
        .map(|(window, _)| window)
        .find(|&window| exe_of(window) == APP && !is_other(window))
}

fn guard() -> i32 {
    let limit = Duration::from_secs(5);
    let take =
        || Open::retry(std::ptr::null_mut(), limit, sleep).map(|clipboard| clipboard.snapshot());
    let Some(original) = take() else {
        eprintln!("clipboard is busy, nothing was started");
        return 1;
    };
    let status = Command::new(std::env::current_exe().expect("own path"))
        .args(std::env::args().skip(1))
        .env("MEASURE_GUARDED", "1")
        .status();
    if let Some(clipboard) = Open::retry(std::ptr::null_mut(), limit, sleep) {
        clipboard.empty();
        for format in &original.formats {
            clipboard.write(format.id, &format.bytes);
        }
        if !original.formats.is_empty() {
            clipboard.exclude_from_history();
        }
    }
    let same = take().is_some_and(|now| same_content(&now, &original));
    eprintln!(
        "original clipboard: {} formats, not restorable: {:?}, restored: {same}",
        original.formats.len(),
        original.skipped
    );
    status.ok().and_then(|status| status.code()).unwrap_or(1)
}

// ---- the other device

/// `tools/device/scripts/peer.ts` with a device that is already in the space.
struct Peer {
    child: Child,
    input: ChildStdin,
    reports: mpsc::Receiver<Value>,
}

impl Peer {
    fn start() -> Outcome<Self> {
        let folder = std::env::var("MEASURE_PEER").map_err(|_| "MEASURE_PEER is its folder")?;
        let script = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../../tools/device/scripts/peer.ts"
        );
        let relay = std::env::var("MEASURE_RELAY");
        let relay = relay.unwrap_or_else(|_| "https://relay.sharely.stream".into());
        let mut child = Command::new("node")
            .args([script, &folder, &relay])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|error| error.to_string())?;
        let output = child.stdout.take().ok_or("no output")?;
        let input = child.stdin.take().ok_or("no input")?;
        let (sender, reports) = mpsc::channel();
        std::thread::spawn(move || {
            let lines = std::io::BufReader::new(output).lines();
            for line in lines.map_while(Result::ok) {
                if let Ok(value) = serde_json::from_str(&line)
                    && sender.send(value).is_err()
                {
                    return;
                }
            }
        });
        let peer = Self {
            child,
            input,
            reports,
        };
        peer.next(20_000, |report| report["type"] == "ready")
            .ok_or("the other device did not connect")?;
        // Older items are told first.
        sleep(Duration::from_millis(500));
        peer.drain();
        Ok(peer)
    }

    fn order(&mut self, order: Value) {
        let _ = writeln!(self.input, "{order}");
        let _ = self.input.flush();
    }

    /// Skips other reports.
    fn next(&self, limit_ms: u64, wanted: impl Fn(&Value) -> bool) -> Option<Value> {
        let deadline = Instant::now() + Duration::from_millis(limit_ms);
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            match self.reports.recv_timeout(left) {
                Ok(report) if wanted(&report) => return Some(report),
                Ok(_) => {}
                Err(_) => return None,
            }
        }
    }

    fn next_text(&self, limit_ms: u64) -> Option<String> {
        let report = self.next(limit_ms, |report| report["type"] == "text")?;
        report["text"].as_str().map(str::to_owned)
    }

    fn drain(&self) -> Vec<Value> {
        self.reports.try_iter().collect()
    }

    /// Whether anything arrived that this device did not send itself.
    fn got_something(&self) -> bool {
        let is_new = |report: &Value| {
            report["type"] == "text" || (report["isReceived"] == true && report["isNew"] == true)
        };
        self.drain().iter().any(is_new)
    }

    fn send_text(&mut self, text: &str) -> Outcome {
        self.drain();
        self.order(json!({ "do": "send-text", "text": text }));
        self.wait_until_delivered()
    }

    fn send_file(&mut self, path: &std::path::Path) -> Outcome {
        self.drain();
        self.order(json!({ "do": "send-file", "path": path }));
        self.wait_until_delivered()
    }

    fn wait_until_delivered(&self) -> Outcome {
        self.next(20_000, |report| report["type"] == "delivered")
            .map(|_| ())
            .ok_or_else(|| "setup: the app did not get what the other device sent".into())
    }
}

impl Drop for Peer {
    fn drop(&mut self) {
        self.order(json!({ "do": "quit" }));
        for _ in 0..100 {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            sleep(Duration::from_millis(20));
        }
        let _ = self.child.kill();
    }
}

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

impl Tally {
    fn since(&mut self, name: &'static str, start: Instant) {
        self.time(name, &json!(start.elapsed().as_millis() as u64));
    }
}

/// Waits until the clipboard was changed and then left alone. Looking into it would disturb.
fn settled(before: u32, quiet_ms: u64) -> Outcome {
    wait_for(10_000, "clipboard change", || {
        (sequence() != before).then_some(())
    })?;
    let mut last = (sequence(), Instant::now());
    wait_for(10_000, "quiet clipboard", || {
        if sequence() != last.0 {
            last = (sequence(), Instant::now());
        }
        (last.1.elapsed() > Duration::from_millis(quiet_ms)).then_some(())
    })
}

/// Longer than an app takes to read what it pastes.
const QUIET_MS: u64 = 300;
/// Nobody can tell when files were read, so the app waits a second.
const QUIET_FILES_MS: u64 = 1_300;
/// Long enough to look at the preview.
const HOLD_TO_SEE_MS: u64 = 900;
/// Longer than the app waits for a selection.
const NOTHING_MS: u64 = 1_200;

/// Checks that belong to every operation.
fn aftermath(subject: &Subject, original: &Snapshot, kind: &str, problems: &mut Vec<String>) {
    match snapshot() {
        Ok(now) if same_content(&now, original) => {}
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

fn copy_once(peer: &Peer, subject: &Subject, i: usize, tally: &mut Tally) -> Outcome {
    let token = format!("copy{i}한글x{}", std::process::id());
    subject.fill(&token)?;
    let (original, stale, kind) = base(i)?;
    subject.select_all()?;
    peer.drain();
    let start = Instant::now();
    press(CTRL_SHIFT, VK_C, HOLDS[i % HOLDS.len()])?;
    let mut problems = vec![];
    match peer.next_text(8000) {
        Some(text) => {
            tally.since("arrived", start);
            if text.contains(&stale) {
                problems.push("STALE CONTENT".into());
            } else if !subject.matches(&text, &token) {
                problems.push("wrong content".into());
            }
        }
        None => problems.push("nothing arrived".into()),
    }
    check_user()?;
    aftermath(subject, &original, kind, &mut problems);
    tally.add(problems);
    Ok(())
}

fn nothing_once(peer: &Peer, subject: &Subject, i: usize, tally: &mut Tally) -> Outcome {
    subject.fill(&format!("line{i}"))?;
    let (original, _, kind) = base(i)?;
    if !subject.is_terminal() {
        subject.keys(&[&[VK_END]])?;
    }
    peer.drain();
    press(CTRL_SHIFT, VK_C, HOLDS[i % HOLDS.len()])?;
    sleep(Duration::from_millis(NOTHING_MS));
    let mut problems = vec![];
    if peer.got_something() {
        problems.push("SOMETHING WAS SENT".into());
    }
    aftermath(subject, &original, kind, &mut problems);
    tally.add(problems);
    Ok(())
}

fn paste_once(peer: &mut Peer, subject: &Subject, i: usize, tally: &mut Tally) -> Outcome {
    let token = format!("paste{i}한글x{}", std::process::id());
    subject.clear()?;
    peer.send_text(&token)?;
    let (original, _, kind) = base(i)?;
    let before = sequence();
    let start = Instant::now();
    press(CTRL_SHIFT, VK_V, HOLDS[i % HOLDS.len()])?;
    let mut problems = vec![];
    match settled(before, QUIET_MS) {
        Ok(()) => tally.since("done_and_quiet", start),
        Err(error) => problems.push(error),
    }
    check_user()?;
    aftermath(subject, &original, kind, &mut problems);
    if !subject.holds(&token)? {
        problems.push(format!("text did not arrive (original {kind})"));
    }
    tally.add(problems);
    Ok(())
}

// ---- suites

fn core(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut peer = Peer::start()?;
    activate(subject.window)?;
    let (mut copy, mut nothing, mut paste) = (Tally::default(), Tally::default(), Tally::default());
    let mut run = |i: usize| {
        copy_once(&peer, &subject, i, &mut copy)?;
        paste_once(&mut peer, &subject, i, &mut paste)?;
        nothing_once(&peer, &subject, i, &mut nothing)
    };
    let stopped = (0..count).try_for_each(&mut run).err();
    Ok(json!({
        "suite": "core", "app": app, "stopped": stopped,
        "setup_retries": SETUP_RETRIES.load(Ordering::SeqCst),
        "copy": copy.json(), "paste": paste.json(), "nothing_selected": nothing.json()
    }))
}

struct Folders {
    source: Subject,
    target: Subject,
    to: PathBuf,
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
    let (_, source) = open("from")?;
    let (to, target) = open("to")?;
    let copies: Vec<PathBuf> = ["하나.txt", "two.txt"]
        .iter()
        .map(|name| to.join(name))
        .collect();
    let folders = Folders {
        source,
        target,
        to,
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

fn downloads() -> PathBuf {
    PathBuf::from(std::env::var_os("USERPROFILE").unwrap_or_default()).join("Downloads")
}

fn paste_file(
    folders: &Folders,
    peer: &mut Peer,
    i: usize,
    hold_ms: u64,
    tally: &mut Tally,
) -> Outcome {
    let target = &folders.target;
    let name = format!("{MARKER}-{}-{i}.txt", std::process::id());
    let file = work().join(&name);
    std::fs::write(&file, &name).map_err(|error| error.to_string())?;
    peer.send_file(&file)?;
    let received = downloads().join(&name);
    wait_for(20_000, "file in the downloads folder", || {
        // An empty file holds the name until everything is there.
        received
            .metadata()
            .is_ok_and(|file| file.len() > 0)
            .then_some(())
    })?;
    // The app notes that it is complete right after that.
    sleep(Duration::from_millis(500));
    activate(target.window)?;
    folders.select_nothing()?;
    let (original, _, kind) = base(i)?;
    let before = sequence();
    press(CTRL_SHIFT, paste_key(), hold_ms)?;
    let pasted = folders.to.join(&name);
    let mut problems = vec![];
    if wait_for(4000, "file", || pasted.exists().then_some(())).is_err() {
        check_user()?;
        problems.push("file did not arrive".into());
    }
    settled(before, QUIET_FILES_MS)?;
    aftermath(target, &original, kind, &mut problems);
    tally.add(problems);
    for path in [&file, &received, &pasted] {
        let _ = std::fs::remove_file(path);
    }
    Ok(())
}

/// Only pastes, so that it can run next to an installed Sharely that has the copy shortcut.
fn paste_files(count: usize) -> Outcome<Value> {
    let folders = open_folders()?;
    let mut peer = Peer::start()?;
    let mut tally = Tally::default();
    let stopped = (0..count)
        .try_for_each(|i| paste_file(&folders, &mut peer, i, HOLD_TO_SEE_MS, &mut tally))
        .err();
    folders.close();
    Ok(json!({ "suite": "file", "app": "explorer", "stopped": stopped, "result": tally.json() }))
}

fn explorer(count: usize) -> Outcome<Value> {
    let folders = open_folders()?;
    let Folders { source, target, .. } = &folders;
    let mut peer = Peer::start()?;
    let (mut copy, mut paste, mut nothing) = (Tally::default(), Tally::default(), Tally::default());
    let mut run = |i: usize| -> Outcome {
        activate(source.window)?;
        source.select_all()?;
        let (original, _, kind) = base(i)?;
        peer.drain();
        let before = sequence();
        let start = Instant::now();
        press(CTRL_SHIFT, VK_C, HOLDS[i % HOLDS.len()])?;
        let mut problems = vec![];
        let mut names = vec![];
        while names.len() < 2 {
            let is_new = |report: &Value| {
                report["type"] == "file"
                    && report["isReceived"] == true
                    && report["step"] == "received"
            };
            let Some(report) = peer.next(15_000, is_new) else {
                problems.push("files did not arrive at the other device".into());
                break;
            };
            if !names.contains(&report["name"]) {
                names.push(report["name"].clone());
            }
        }
        copy.since("arrived", start);
        if names.len() == 2
            && !(names.contains(&json!("하나.txt")) && names.contains(&json!("two.txt")))
        {
            problems.push("STALE CONTENT".into());
        }
        settled(before, QUIET_MS)?;
        aftermath(source, &original, kind, &mut problems);
        copy.add(problems);

        activate(target.window)?;
        folders.select_nothing()?;
        let (original, _, kind) = base(i)?;
        peer.drain();
        press(CTRL_SHIFT, VK_C, HOLDS[i % HOLDS.len()])?;
        sleep(Duration::from_millis(NOTHING_MS));
        let mut problems = vec![];
        if peer.got_something() {
            problems.push("SOMETHING WAS SENT".into());
        }
        aftermath(target, &original, kind, &mut problems);
        nothing.add(problems);

        paste_file(&folders, &mut peer, i, HOLDS[i % HOLDS.len()], &mut paste)
    };
    let stopped = (0..count).try_for_each(&mut run).err();
    folders.close();
    Ok(json!({
        "suite": "core", "app": "explorer", "stopped": stopped,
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
    let mut peer = Peer::start()?;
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
        copy_once(&peer, &subject, i, &mut copy)?;
        paste_once(&mut peer, &subject, i, &mut paste)?;
        subject.clear()?;
        let token = format!("mid{i}");
        peer.send_text(&token)?;
        subject.keys(&[&[b'R' as u16], &[b'K' as u16]])?;
        let before = sequence();
        press(CTRL_SHIFT, VK_V, 40)?;
        settled(before, QUIET_MS)?;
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

/// Ctrl+Shift stays down while C and then V are tapped. The app pastes the text that it copied.
fn hold(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let peer = Peer::start()?;
    activate(subject.window)?;
    let mut tally = Tally::default();
    for i in 0..count {
        let token = format!("hold{i}");
        subject.fill(&token)?;
        subject.select_all()?;
        peer.drain();
        for &vk in CTRL_SHIFT {
            send(&[event(vk, true)]);
        }
        press(&[], VK_C, 20)?;
        let copied = peer.next_text(5000);
        let before = sequence();
        press(&[], VK_V, 20)?;
        let pasted = settled(before, QUIET_MS);
        for &vk in CTRL_SHIFT.iter().rev() {
            send(&[event(vk, false)]);
        }
        let mut problems = vec![];
        if copied.is_none() || pasted.is_err() {
            problems.push("a shortcut was not seen".into());
        }
        if !subject.holds(&token)? {
            problems.push("field changed in another way".into());
        }
        tally.add(problems);
    }
    Ok(json!({ "suite": "hold", "app": app, "copy_then_paste": tally.json() }))
}

/// The app in front keeps its own Ctrl+Shift+V. It has to be an exception in the settings.
fn yielding(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let other = open_subject("notepad")?;
    let mut peer = Peer::start()?;
    let (mut settled, mut rushed, mut back) =
        (Tally::default(), Tally::default(), Tally::default());
    let mut run = |i: usize| -> Outcome {
        peer.send_text("from the other device")?;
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
            press(CTRL_SHIFT, VK_V, 30)?;
            let ok = subject.holds(&own)?;
            tally.add(if ok {
                vec![]
            } else {
                vec!["app shortcut did not work".into()]
            });
        }
        activate(other.window)?;
        other.fill("again")?;
        other.select_all()?;
        sleep(Duration::from_millis(150));
        peer.drain();
        press(CTRL_SHIFT, VK_C, 30)?;
        let ok = peer.next_text(5000).as_deref() == Some("again");
        back.add(if ok {
            vec![]
        } else {
            vec!["shortcut did not come back".into()]
        });
        Ok(())
    };
    let stopped = (0..count).try_for_each(&mut run).err();
    Ok(json!({
        "suite": "yield", "app": app, "stopped": stopped,
        "after_300_ms": settled.json(), "right_after_switch": rushed.json(), "other_app": back.json()
    }))
}

/// Copies that are marked as private must not leave this computer by themselves.
fn private(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let peer = Peer::start()?;
    activate(subject.window)?;
    let mut tally = Tally::default();
    for i in 0..count {
        subject.fill(&format!("secret{i}"))?;
        subject.select_all()?;
        peer.drain();
        press(CTRL_SHIFT, VK_C, 30)?;
        sleep(Duration::from_millis(NOTHING_MS));
        let leaked = peer.got_something();
        tally.add(if leaked { vec!["SENT".into()] } else { vec![] });
    }
    Ok(json!({ "suite": "private", "app": app, "kept_back": tally.json() }))
}

/// Uses clipboards that real apps made, with their own formats and delayed rendering.
fn originals(count: usize) -> Outcome<Value> {
    let mut peer = Peer::start()?;
    let mut results = vec![];
    for name in ["chrome", "vscode", "terminal"] {
        let source = open_subject(name)?;
        let other = open_subject("notepad")?;
        let mut tally = Tally::default();
        let mut skipped = vec![];
        for i in 0..count {
            peer.send_text(&format!("pasted{i}"))?;
            // Filling uses the clipboard, so the field comes before the original.
            activate(other.window)?;
            other.fill("other")?;
            other.select_all()?;
            activate(source.window)?;
            source.fill(&format!("rich{i}"))?;
            source.read()?;
            let original = snapshot()?;
            skipped.clone_from(&original.skipped);
            activate(other.window)?;
            sleep(Duration::from_millis(120));
            let mut problems = vec![];
            for (key, step) in [(VK_C, "after copy"), (VK_V, "after paste")] {
                let before = sequence();
                press(CTRL_SHIFT, key, 30)?;
                settled(before, QUIET_MS)?;
                aftermath(&other, &original, step, &mut problems);
            }
            tally.add(problems);
        }
        results.push(json!({ "source": name, "not_restorable": skipped, "result": tally.json() }));
    }
    Ok(json!({ "suite": "originals", "results": results }))
}

/// Copies like another app while everything that is copied gets shared. That has to be turned on in
/// the settings.
fn automatic(count: usize) -> Outcome<Value> {
    let peer = Peer::start()?;
    let (mut shared, mut kept_back) = (Tally::default(), Tally::default());
    for i in 0..count {
        // The same text again would be left out as a repeat.
        let text = |kind: &str| Format {
            id: CF_UNICODETEXT,
            bytes: encode_text(&format!("{kind}{i}")),
        };
        peer.drain();
        // This also marks it as private.
        set_clipboard(&[text("private")])?;
        sleep(Duration::from_millis(NOTHING_MS));
        let leaked = peer.got_something();
        kept_back.add(if leaked { vec!["SENT".into()] } else { vec![] });

        let clipboard = Open::retry(std::ptr::null_mut(), Duration::from_secs(2), sleep)
            .ok_or("clipboard is busy")?;
        clipboard.empty();
        clipboard.write(CF_UNICODETEXT, &text("automatic").bytes);
        drop(clipboard);
        let arrived = peer.next_text(5000) == Some(format!("automatic{i}"));
        shared.add(if arrived {
            vec![]
        } else {
            vec!["did not arrive".into()]
        });
    }
    Ok(
        json!({ "suite": "automatic", "shared": shared.json(), "marked_as_private": kept_back.json() }),
    )
}

/// After changing the shortcuts to Alt in the settings.
fn alternate(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let peer = Peer::start()?;
    activate(subject.window)?;
    let (mut new, mut old) = (Tally::default(), Tally::default());
    for i in 0..count {
        let token = format!("alternate{i}");
        subject.fill(&token)?;
        subject.select_all()?;
        peer.drain();
        press(&[VK_LMENU], VK_C, 30)?;
        let arrived = peer.next_text(5000).is_some_and(|text| text == token);
        new.add(if arrived {
            vec![]
        } else {
            vec!["did not arrive".into()]
        });
        press(CTRL_SHIFT, VK_C, 30)?;
        sleep(Duration::from_millis(NOTHING_MS));
        let is_held = peer.got_something();
        old.add(if is_held {
            vec!["still held".into()]
        } else {
            vec![]
        });
    }
    Ok(json!({ "suite": "alternate", "app": app, "new": new.json(), "old_is_free": old.json() }))
}

/// Sends nothing. The user presses the real keys, for example with an elevated app in front.
fn listen(seconds: u64) -> Outcome<Value> {
    let peer = Peer::start()?;
    let (mut arrived, mut fronts) = (0, vec![]);
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(seconds) {
        let now = exe_of(front());
        if fronts.last() != Some(&now) {
            fronts.push(now);
        }
        arrived += usize::from(peer.got_something());
        sleep(Duration::from_millis(50));
    }
    Ok(json!({ "suite": "listen", "arrived": arrived, "in_front": fronts }))
}

/// Which contents end up in the Windows clipboard history (Win+V).
fn history(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut peer = Peer::start()?;
    let stamp = std::process::id();
    let mut texts = vec![];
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
        let clipboard = Open::retry(std::ptr::null_mut(), Duration::from_secs(2), sleep)
            .ok_or("clipboard is busy")?;
        clipboard.empty();
        clipboard.write(CF_UNICODETEXT, &encode_text(&original));
        drop(clipboard);
        sleep(Duration::from_millis(500));
        peer.drain();
        press(CTRL_SHIFT, VK_C, 30)?;
        peer.next_text(8000).ok_or("copy did not arrive")?;
        peer.send_text(&pasted)?;
        let before = sequence();
        press(CTRL_SHIFT, VK_V, 30)?;
        settled(before, QUIET_MS)?;
        texts.push([original, copied, pasted]);
    }
    let script = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/examples/measure/windows/history.ps1"
    );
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
        "kept_in_history": {
            "original_control": kept(0), "copied_with_sharely": kept(1), "pasted_with_sharely": kept(2)
        }
    }))
}

fn big() -> Outcome<Value> {
    let subject = open_subject("notepad")?;
    let mut peer = Peer::start()?;
    peer.send_text("small paste")?;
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
        let mut tally = Tally::default();
        for _ in 0..3 {
            activate(subject.window)?;
            subject.fill("small")?;
            let original = set_clipboard(std::slice::from_ref(&format))?;
            subject.select_all()?;
            sleep(Duration::from_millis(500));
            let mut problems = vec![];
            for key in [VK_C, VK_V] {
                let before = sequence();
                press(CTRL_SHIFT, key, 30)?;
                settled(before, 1000)?;
                if !same_content(&snapshot()?, &original) {
                    problems.push("not restored".into());
                }
            }
            tally.add(problems);
        }
        results.push(json!({ "original": name, "result": tally.json() }));
    }
    Ok(json!({ "suite": "big", "results": results }))
}

fn panel(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut peer = Peer::start()?;
    let mut tally = Tally::default();
    for i in 0..count {
        activate(subject.window)?;
        subject.clear()?;
        let token = format!("panel{i}");
        peer.send_text(&token)?;
        // The panel starts on the second item, because the newest one has its own shortcut.
        peer.send_text("newest")?;
        let before = sequence();
        press(CTRL_SHIFT, VK_SPACE, 30)?;
        let mut problems = vec![];
        let shown = wait_for(3000, "panel in front", || {
            (exe_of(front()) == APP).then_some(())
        });
        if shown.is_err() {
            check_user()?;
            problems.push("panel did not get focus".into());
        } else {
            sleep(Duration::from_millis(150));
            send(&[event(VK_RETURN, true), event(VK_RETURN, false)]);
            if let Err(error) = settled(before, QUIET_MS) {
                problems.push(error);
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
    let mut peer = Peer::start()?;
    activate(subject.window)?;
    let mut tally = Tally::default();
    for i in 0..count {
        let (width, height) = (100 + i as u32, 80);
        let name = format!("{MARKER}-{}-{i}.png", std::process::id());
        let (file, received) = (work().join(&name), downloads().join(&name));
        image::RgbImage::from_fn(width, height, |x, y| {
            image::Rgb([x as u8, y as u8, i as u8])
        })
        .save(&file)
        .map_err(|error| error.to_string())?;
        peer.send_file(&file)?;
        wait_for(20_000, "image in the downloads folder", || {
            // An empty file holds the name until everything is there.
            received
                .metadata()
                .is_ok_and(|file| file.len() > 0)
                .then_some(())
        })?;
        // The app notes that it is complete right after that.
        sleep(Duration::from_millis(500));
        let (original, _, kind) = base(i)?;
        let before = sequence();
        press(CTRL_SHIFT, paste_key(), HOLD_TO_SEE_MS)?;
        settled(before, QUIET_FILES_MS)?;
        let mut problems = vec![];
        aftermath(&subject, &original, kind, &mut problems);
        let title = format!("image {width}x{height}");
        if wait_for(2000, "image", || find_window("chrome.exe", &title)).is_err() {
            check_user()?;
            problems.push("image did not arrive".into());
        }
        for path in [&file, &received] {
            let _ = std::fs::remove_file(path);
        }
        tally.add(problems);
    }
    Ok(json!({ "suite": "image", "app": "chrome", "result": tally.json() }))
}

/// The last key of the paste shortcut. Another one when an installed Sharely has the usual keys.
fn paste_key() -> u16 {
    let name = std::env::var("MEASURE_PASTE_KEY").unwrap_or_default();
    name.bytes().next().map_or(VK_V, u16::from)
}

/// The window in the middle of a screen. The message in the corner is not.
fn preview_window() -> Option<HWND> {
    windows().into_iter().map(|(window, _)| window).find(|&it| {
        let is_on_top = unsafe { GetWindowLongPtrW(it, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST != 0;
        is_on_top && exe_of(it) == APP && is_in_the_middle(it)
    })
}

fn is_in_the_middle(window: HWND) -> bool {
    unsafe {
        let mut own = std::mem::zeroed();
        let mut screen = std::mem::zeroed::<MONITORINFO>();
        screen.cbSize = size_of::<MONITORINFO>() as u32;
        GetWindowRect(window, &mut own);
        GetMonitorInfoW(
            MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST),
            &mut screen,
        );
        let area = screen.rcWork;
        let is_close = |one: i32, other: i32| (one - other).abs() <= 4;
        is_close(own.left + own.right, area.left + area.right)
            && is_close(own.top + own.bottom, area.top + area.bottom)
    }
}

#[derive(Clone, Copy)]
struct Round {
    name: &'static str,
    hold_ms: u64,
    arrows: &'static [u16],
    /// Counted from the newest item.
    chosen: usize,
    releases_modifiers_first: bool,
}

const ROUNDS: [Round; 5] = [
    Round {
        name: "tap",
        hold_ms: 15,
        arrows: &[],
        chosen: 0,
        releases_modifiers_first: false,
    },
    Round {
        name: "long",
        hold_ms: 1_200,
        arrows: &[],
        chosen: 0,
        releases_modifiers_first: false,
    },
    Round {
        name: "arrows",
        hold_ms: 350,
        arrows: &[VK_RIGHT, VK_RIGHT, VK_LEFT, VK_RIGHT, VK_LEFT],
        chosen: 1,
        releases_modifiers_first: false,
    },
    Round {
        name: "ends",
        hold_ms: 350,
        arrows: &[
            VK_LEFT, VK_RIGHT, VK_RIGHT, VK_RIGHT, VK_RIGHT, VK_RIGHT, VK_RIGHT,
        ],
        chosen: ITEMS - 1,
        releases_modifiers_first: false,
    },
    Round {
        name: "modifiers_first",
        hold_ms: 600,
        arrows: &[],
        chosen: 0,
        releases_modifiers_first: true,
    },
];
/// The space must have no older items, because `ends` looks for the oldest one.
const ITEMS: usize = 4;

/// Holds the paste shortcut. Nothing may happen in the app before the release, and exactly the
/// chosen item once after it. The space of the test must be empty before the first run.
fn preview(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut peer = Peer::start()?;
    activate(subject.window)?;
    let token = |age: usize| format!("item{age}한글x{}", std::process::id());
    let only_one = std::env::var_os("MEASURE_SINGLE").is_some();
    let items = if only_one { 1 } else { ITEMS };
    if std::env::var_os("MEASURE_EMPTY").is_none() {
        for age in (0..items).rev() {
            peer.send_text(&token(age))?;
        }
    }
    let mut tallies: BTreeMap<&str, Tally> = BTreeMap::new();
    let stopped = (0..count)
        .try_for_each(|i| {
            let round = ROUNDS[i % ROUNDS.len()];
            let chosen = token(round.chosen.min(items - 1));
            let tally = tallies.entry(round.name).or_default();
            preview_once(&subject, i, round, &chosen, tally)
        })
        .err();
    let rounds: BTreeMap<_, _> = tallies.iter().map(|(name, it)| (name, it.json())).collect();
    Ok(json!({ "suite": "preview", "app": app, "stopped": stopped, "rounds": rounds }))
}

/// A keyboard repeats the key that was pressed last.
fn repeat(key: u16, limit: Duration, mut each: impl FnMut()) -> Outcome {
    let start = Instant::now();
    while start.elapsed() < limit {
        check_user()?;
        sleep(Duration::from_millis(30).min(limit.saturating_sub(start.elapsed())));
        if start.elapsed() > Duration::from_millis(250) {
            send(&[event(key, true)]);
        }
        each();
    }
    Ok(())
}

fn preview_once(
    subject: &Subject,
    i: usize,
    round: Round,
    chosen: &str,
    tally: &mut Tally,
) -> Outcome {
    // An arrow that gets through would select this, and the item would take its place.
    let before_it = format!("before{i}|");
    subject.fill(&before_it)?;
    if !subject.is_terminal() {
        subject.keys(&[&[VK_CONTROL, VK_END]])?;
    }
    let (original, _, kind) = base(i)?;
    let mut problems = vec![];
    let is_empty = std::env::var_os("MEASURE_EMPTY").is_some();
    let before = sequence();
    let key = paste_key();
    for &vk in CTRL_SHIFT {
        send(&[event(vk, true)]);
    }
    let start = Instant::now();
    send(&[event(key, true)]);
    if round.hold_ms > 100 {
        let mut shown = None;
        repeat(key, Duration::from_millis(round.hold_ms), || {
            if shown.is_none() && preview_window().is_some() {
                shown = Some(start.elapsed());
            }
        })?;
        match shown {
            Some(time) => tally.time("shown", &json!(time.as_millis() as u64)),
            None if is_empty => {}
            None => problems.push("no preview".into()),
        }
    } else {
        sleep(Duration::from_millis(round.hold_ms));
    }
    for &arrow in round.arrows {
        send(&[event(arrow, true)]);
        sleep(Duration::from_millis(25));
        send(&[event(arrow, false)]);
        sleep(Duration::from_millis(25));
    }
    if sequence() != before {
        problems.push("pasted before the release".into());
    }
    if front() != subject.window {
        problems.push("the preview took the focus".into());
    }
    let release_modifiers = || {
        for &vk in CTRL_SHIFT.iter().rev() {
            send(&[event(vk, false)]);
        }
    };
    if round.releases_modifiers_first {
        release_modifiers();
        repeat(key, Duration::from_millis(400), || ())?;
    }
    let released = Instant::now();
    send(&[event(key, false)]);
    if !round.releases_modifiers_first {
        sleep(Duration::from_millis(5));
        release_modifiers();
    }
    if is_empty {
        sleep(Duration::from_millis(NOTHING_MS));
        if sequence() != before {
            problems.push("something was pasted".into());
        }
    } else {
        match settled(before, QUIET_MS) {
            Ok(()) => tally.since("done_and_quiet", released),
            Err(error) => problems.push(error),
        }
    }
    if preview_window().is_some() {
        problems.push("the preview stays".into());
    }
    check_user()?;
    aftermath(subject, &original, kind, &mut problems);
    let expected = match is_empty {
        true => before_it,
        false => format!("{before_it}{chosen}"),
    };
    if !subject.holds(&expected)? {
        problems.push("the field holds something else".into());
    }
    tally.add(problems);
    Ok(())
}

/// With the setting turned off: the item is there while the keys are still held.
fn preview_off(app: &str, count: usize) -> Outcome<Value> {
    let subject = open_subject(app)?;
    let mut peer = Peer::start()?;
    activate(subject.window)?;
    let mut tally = Tally::default();
    for i in 0..count {
        let token = format!("off{i}x{}", std::process::id());
        subject.clear()?;
        peer.send_text(&token)?;
        let (original, _, kind) = base(i)?;
        let (before, start) = (sequence(), Instant::now());
        let key = paste_key();
        for &vk in CTRL_SHIFT {
            send(&[event(vk, true)]);
        }
        send(&[event(key, true)]);
        let mut problems = vec![];
        match settled(before, QUIET_MS) {
            Ok(()) => tally.since("done_and_quiet", start),
            Err(error) => problems.push(error),
        }
        if preview_window().is_some() {
            problems.push("there is a preview".into());
        }
        send(&[event(key, false)]);
        for &vk in CTRL_SHIFT.iter().rev() {
            send(&[event(vk, false)]);
        }
        aftermath(&subject, &original, kind, &mut problems);
        if !subject.holds(&token)? {
            problems.push("text did not arrive".into());
        }
        tally.add(problems);
    }
    Ok(json!({ "suite": "preview-off", "app": app, "result": tally.json() }))
}
