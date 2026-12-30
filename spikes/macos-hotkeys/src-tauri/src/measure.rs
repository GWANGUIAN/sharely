//! Drives real apps with key events and checks the result through each app's own copy.
//! Uses test text only. Any key or click of the user stops the run.

use std::ffi::CStr;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::ptr::{null, null_mut};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::access::{self, Target};
use crate::engine::{self, Outcome, Report, wait_until};
use crate::ffi::*;
use crate::keys::{self, Way, hotkey};
use crate::pasteboard::{self as pb, Item, Snapshot};
use crate::{Bench, log, work};

type Try<T = ()> = Result<T, String>;

pub fn save(name: &str, result: &Value) {
    let text = serde_json::to_string_pretty(result).unwrap_or_default();
    if let Err(error) = std::fs::write(work().join(format!("{name}.json")), text) {
        eprintln!("save: {error}");
    }
}

static STOPPED: AtomicBool = AtomicBool::new(false);

/// Key codes and modifiers of this program's own key presses, as other apps receive them.
static SEEN: Mutex<Vec<(i64, u64)>> = Mutex::new(vec![]);

extern "C" fn on_input(_: Ref, kind: u32, event: Ref, _: *mut std::ffi::c_void) -> Ref {
    if !keys::is_ours(event) {
        STOPPED.store(true, Ordering::SeqCst);
    } else if kind == 10
        && let Ok(mut seen) = SEEN.lock()
    {
        let (key, flags) = unsafe {
            (
                CGEventGetIntegerValueField(event, 9),
                CGEventGetFlags(event),
            )
        };
        seen.push((key, flags & (keys::COMMAND | keys::SHIFT)));
    }
    event
}

/// Listens only; it never changes or holds back an event.
fn watch_user() -> Try {
    // left, right and other mouse button down, key down
    let mask = 1 << 1 | 1 << 3 | 1 << 25 | 1 << 10;
    let (ready, started) = std::sync::mpsc::channel();
    std::thread::spawn(move || unsafe {
        let port = CGEventTapCreate(1, 0, 1, mask, on_input, null_mut());
        // The receiver only leaves after the first message.
        let _ = ready.send(!port.is_null());
        if port.is_null() {
            return;
        }
        let source = CFMachPortCreateRunLoopSource(null(), port, 0);
        CFRunLoopAddSource(CFRunLoopGetCurrent(), source, kCFRunLoopCommonModes);
        CFRunLoopRun();
    });
    match started.recv() {
        Ok(true) => Ok(()),
        _ => Err("cannot watch for user input".into()),
    }
}

fn check() -> Try {
    if STOPPED.load(Ordering::SeqCst) {
        return Err("stopped by user input".into());
    }
    Ok(())
}

fn wait_for<T>(limit: Duration, what: &str, mut get: impl FnMut() -> Option<T>) -> Try<T> {
    let start = Instant::now();
    loop {
        check()?;
        if let Some(value) = get() {
            return Ok(value);
        }
        if start.elapsed() > limit {
            return Err(format!("timed out: {what}"));
        }
        std::thread::sleep(Duration::from_millis(5));
    }
}

// Accessibility reads, used to check windows and menus.

fn attribute(element: Ref, name: &CStr) -> Option<Owned> {
    let name = cf_string(name);
    let mut out: Ref = null();
    let status = unsafe { AXUIElementCopyAttributeValue(element, name.0, &mut out) };
    (status == 0 && !out.is_null()).then_some(Owned(out))
}

fn app_element(pid: i32) -> Owned {
    let app = Owned(unsafe { AXUIElementCreateApplication(pid) });
    unsafe { AXUIElementSetMessagingTimeout(app.0, 2.0) };
    app
}

fn focused(pid: i32, what: &CStr, name: &CStr) -> Option<String> {
    let app = app_element(pid);
    let element = attribute(app.0, what)?;
    string_from(attribute(element.0, name)?.0)
}

fn title(pid: i32) -> String {
    focused(pid, c"AXFocusedWindow", c"AXTitle").unwrap_or_default()
}

fn role(pid: i32) -> String {
    focused(pid, c"AXFocusedUIElement", c"AXRole").unwrap_or_default()
}

fn characters(pid: i32) -> Option<i64> {
    let app = app_element(pid);
    let element = attribute(app.0, c"AXFocusedUIElement")?;
    number(element.0, c"AXNumberOfCharacters")
}

fn children(element: Ref, mut visit: impl FnMut(Ref)) {
    let Some(list) = attribute(element, c"AXChildren") else {
        return;
    };
    unsafe {
        if CFGetTypeID(list.0) != CFArrayGetTypeID() {
            return;
        }
        for index in 0..CFArrayGetCount(list.0) {
            visit(CFArrayGetValueAtIndex(list.0, index));
        }
    }
}

fn number(element: Ref, name: &CStr) -> Option<i64> {
    let value = attribute(element, name)?;
    let mut out = 0i64;
    unsafe {
        if CFGetTypeID(value.0) != CFNumberGetTypeID() {
            return None;
        }
        CFNumberGetValue(value.0, 4, (&raw mut out).cast()).then_some(out)
    }
}

/// Menu items of an app that already use ⌘⇧C or ⌘⇧V.
fn menu_conflicts(pid: i32) -> Vec<Value> {
    fn walk(element: Ref, path: &str, depth: usize, found: &mut Vec<Value>) {
        if depth > 7 {
            return;
        }
        children(element, |child| {
            let name = attribute(child, c"AXTitle")
                .and_then(|value| string_from(value.0))
                .unwrap_or_default();
            let here = if name.is_empty() {
                path.to_owned()
            } else {
                format!("{path} > {name}")
            };
            let key = attribute(child, c"AXMenuItemCmdChar").and_then(|v| string_from(v.0));
            if let Some(key) = key
                && (key == "C" || key == "V")
                && number(child, c"AXMenuItemCmdModifiers") == Some(1)
            {
                found.push(json!({ "key": key, "menu": here }));
            }
            walk(child, &here, depth + 1, found);
        });
    }
    let mut found = vec![];
    if let Some(bar) = attribute(app_element(pid).0, c"AXMenuBar") {
        walk(bar.0, "", 0, &mut found);
    }
    found
}

// The apps under test.

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Editor,
    Terminal,
    Kakao,
}

struct Subject {
    name: String,
    pid: i32,
    bundle: String,
    window: String,
    kind: Kind,
}

const TITLE: &str = "sharely-spike";
const SCRIPT: &str = "sink.command";

fn open(args: &[&str]) -> Try {
    let status = Command::new("/usr/bin/open")
        .args(args)
        .env_remove("ELECTRON_RUN_AS_NODE")
        .status()
        .map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("open failed".into())
    }
}

fn page() -> Try<PathBuf> {
    let path = work().join("page.html");
    let html = format!(
        "<!doctype html><meta charset=utf-8><title>{TITLE}</title>\
         <textarea id=t autofocus rows=20 cols=60></textarea>\
         <script>onload=()=>t.focus();onfocus=()=>t.focus()</script>"
    );
    std::fs::write(&path, html).map_err(|error| error.to_string())?;
    Ok(path)
}

fn text_of(path: &Path) -> &str {
    path.to_str().unwrap_or_default()
}

/// Reads keys without running them. Control-U clears the screen, Control-D ends it.
const SINK: &str = r#"#!/usr/bin/python3
import os, termios, tty
old = termios.tcgetattr(0)
tty.setraw(0)
clear = b"\033[H\033[2J\033[3J"
os.write(1, clear)
try:
    while True:
        data = os.read(0, 4096)
        if b"\x04" in data:
            break
        if b"\x15" in data:
            os.write(1, clear)
        else:
            os.write(1, data)
finally:
    termios.tcsetattr(0, termios.TCSADRAIN, old)
"#;

impl Subject {
    fn open(name: &str) -> Try<Self> {
        let bundle = match name {
            "safari" => "com.apple.Safari",
            "chrome" => "com.google.Chrome",
            "notes" => "com.apple.Notes",
            "vscode" => "com.microsoft.VSCode",
            "terminal" => "com.apple.Terminal",
            "kakaotalk" => "com.kakao.KakaoTalkMac",
            _ => return Err(format!("unknown app {name}")),
        };
        let mut kind = Kind::Editor;
        let mut window = TITLE.to_owned();
        match name {
            "safari" => open(&["-b", bundle, text_of(&page()?)])?,
            "chrome" => {
                let profile = format!("--user-data-dir={}", text_of(&work().join("chrome")));
                let url = format!("file://{}", text_of(&page()?));
                open(&[
                    "-n",
                    "-b",
                    bundle,
                    "--args",
                    &profile,
                    "--no-first-run",
                    "--no-default-browser-check",
                    "--disable-sync",
                    &url,
                ])?;
            }
            "vscode" => {
                let root = work().join("vscode");
                let user = root.join("User");
                let file = work().join(format!("{TITLE}.txt"));
                std::fs::create_dir_all(&user)
                    .and_then(|()| {
                        std::fs::write(
                            user.join("settings.json"),
                            r#"{"workbench.startupEditor":"none","telemetry.telemetryLevel":"off",
                            "update.mode":"none","extensions.autoUpdate":false,
                            "security.workspace.trust.enabled":false,"chat.disableAIFeatures":true,
                            "files.autoSave":"afterDelay","editor.acceptSuggestionOnEnter":"off"}"#,
                        )
                    })
                    .and_then(|()| std::fs::write(&file, ""))
                    .map_err(|error| error.to_string())?;
                let user_data = format!("--user-data-dir={}", text_of(&root));
                let extensions = format!("--extensions-dir={}", text_of(&root.join("ext")));
                open(&[
                    "-n",
                    "-b",
                    bundle,
                    "--args",
                    &user_data,
                    &extensions,
                    "--skip-welcome",
                    "--skip-release-notes",
                    "--new-window",
                    text_of(&file),
                ])?;
            }
            "terminal" => {
                kind = Kind::Terminal;
                window = SCRIPT.to_owned();
                let script = work().join(SCRIPT);
                std::fs::write(&script, SINK).map_err(|error| error.to_string())?;
                Command::new("/bin/chmod")
                    .arg("+x")
                    .arg(&script)
                    .status()
                    .map_err(|error| error.to_string())?;
                open(&["-b", bundle, text_of(&script)])?;
            }
            "notes" => {
                window.clear();
                open(&["-b", bundle])?;
            }
            _ => {
                kind = Kind::Kakao;
                window.clear();
            }
        }
        // KakaoTalk is brought to the front by the user, with the test chat open.
        let limit = Duration::from_secs(if kind == Kind::Kakao { 90 } else { 40 });
        if kind == Kind::Kakao {
            println!("waiting for the KakaoTalk chat window");
        }
        let pid = wait_for(limit, "the app window", || {
            let front = Target::front();
            let ready = front.bundle == bundle
                && title(front.pid).contains(&window)
                && (kind != Kind::Kakao || role(front.pid) == "AXTextArea");
            ready.then_some(front.pid)
        })?;
        let subject = Self {
            name: name.to_owned(),
            pid,
            bundle: bundle.to_owned(),
            window: if kind == Kind::Kakao {
                title(pid)
            } else {
                window
            },
            kind,
        };
        if name == "notes" {
            keys::tap(keys::N, keys::COMMAND);
            wait_for(Duration::from_secs(5), "a new note", || {
                (role(pid) == "AXTextArea" && characters(pid) == Some(0)).then_some(())
            })?;
        }
        // The first native round trip proves that the text field really has the focus.
        let ready = wait_for(Duration::from_secs(15), "the text field", || {
            subject.fill("ready").ok()
        });
        ready?;
        Ok(subject)
    }

    /// Nothing is typed unless the window under test is still in front.
    fn guard(&self) -> Try {
        check()?;
        let front = Target::front();
        if front.pid != self.pid {
            return Err(format!("{} came to the front", front.bundle));
        }
        let title = title(self.pid);
        let same = match self.kind {
            Kind::Kakao => title == self.window,
            Kind::Editor => self.window.is_empty() || title.contains(&self.window),
            Kind::Terminal => title.contains(SCRIPT),
        };
        if !same {
            return Err(format!("another window of {} has the focus", self.name));
        }
        Ok(())
    }

    fn key(&self, key: u16, flags: u64) -> Try {
        self.guard()?;
        keys::tap(key, flags);
        Ok(())
    }

    fn select(&self) -> Try {
        self.key(keys::A, keys::COMMAND)
    }

    /// The content according to the app's own copy command.
    fn read(&self) -> Try<String> {
        self.select()?;
        let before = pb::write(&text("unread"), true).ok_or("clipboard")?;
        self.key(keys::C, keys::COMMAND)?;
        wait_for(Duration::from_secs(1), "the app's own copy", || {
            (pb::change_count() != before).then_some(())
        })?;
        wait_for(Duration::from_secs(1), "the copied text", || {
            pb::snapshot()?.text()
        })
        .map(|text| text.trim().to_owned())
    }

    /// Notes and KakaoTalk hold the user's own text, so only test text may be replaced there.
    fn holds_test_text(&self) -> Try {
        if self.name != "notes" && self.kind != Kind::Kakao {
            return Ok(());
        }
        if characters(self.pid) == Some(0) {
            return Ok(());
        }
        let value = focused(self.pid, c"AXFocusedUIElement", c"AXValue")
            .ok_or("cannot read the text field")?;
        let ours = value.lines().map(str::trim).all(|line| {
            line.is_empty()
                || line == "ready"
                || line == "unread"
                || line.starts_with("srly ")
                || line.starts_with("DECOY ")
        });
        if ours && role(self.pid) == "AXTextArea" {
            Ok(())
        } else {
            Err("the text field holds something else".into())
        }
    }

    fn clear(&self) -> Try {
        self.holds_test_text()?;
        if self.kind == Kind::Terminal {
            return self.key(keys::U, keys::CONTROL);
        }
        self.select()?;
        self.key(keys::DELETE, 0)
    }

    /// Replaces the content with the app's own paste and confirms it.
    fn fill(&self, content: &str) -> Try {
        self.clear()?;
        // Promised, because the next step may replace the clipboard only after the app read it.
        pb::promise(&text(content)).ok_or("clipboard")?;
        self.key(keys::V, keys::COMMAND)?;
        wait_for(Duration::from_secs(1), "the app's own paste", || {
            (!pb::reads().is_empty()).then_some(())
        })?;
        std::thread::sleep(Duration::from_millis(50));
        wait_for(Duration::from_secs(2), "the prepared text", || {
            (self.read().ok()? == content).then_some(())
        })
    }

    fn deselect(&self) -> Try {
        match self.kind {
            Kind::Terminal => self.key(keys::U, keys::CONTROL),
            _ => self.key(keys::RIGHT, 0),
        }
    }

    fn close(&self) {
        let done = || -> Try {
            match self.name.as_str() {
                // Notes throws an empty note away by itself.
                "notes" | "kakaotalk" => self.clear(),
                "terminal" => {
                    self.key(keys::D, keys::CONTROL)?;
                    std::thread::sleep(Duration::from_millis(700));
                    self.key(keys::W, keys::COMMAND)
                }
                "safari" => self.key(keys::W, keys::COMMAND),
                // A separate instance with its own profile, started above.
                _ => Command::new("/bin/kill")
                    .arg(self.pid.to_string())
                    .status()
                    .map(|_| ())
                    .map_err(|error| error.to_string()),
            }
        };
        if let Err(error) = done() {
            eprintln!("close: {error}");
        }
    }
}

// Test content.

fn text(content: &str) -> Snapshot {
    one(vec![(pb::TEXT, content.as_bytes().to_vec())])
}

fn one(types: Vec<(&str, Vec<u8>)>) -> Snapshot {
    Snapshot {
        items: vec![item(types)],
        skipped: vec![],
    }
}

fn item(types: Vec<(&str, Vec<u8>)>) -> Item {
    types
        .into_iter()
        .map(|(name, bytes)| (name.to_owned(), bytes))
        .collect()
}

fn image(kind: &str, size: u32) -> Try<Vec<u8>> {
    let path = work().join(format!("image-{size}.{kind}"));
    if !path.exists() {
        let source = concat!(env!("CARGO_MANIFEST_DIR"), "/icons/icon.icns");
        let status = Command::new("/usr/bin/sips")
            .args([
                "-s",
                "format",
                kind,
                "-z",
                &size.to_string(),
                &size.to_string(),
            ])
            .args([source, "--out", text_of(&path)])
            .stdout(std::process::Stdio::null())
            .status()
            .map_err(|error| error.to_string())?;
        if !status.success() {
            return Err("sips failed".into());
        }
    }
    std::fs::read(&path).map_err(|error| error.to_string())
}

fn files(folder: &Path, prefix: &str, count: usize) -> Try<Vec<PathBuf>> {
    std::fs::create_dir_all(folder).map_err(|error| error.to_string())?;
    (0..count)
        .map(|index| {
            let path = folder.join(format!("{prefix}-{index}.txt"));
            std::fs::write(&path, format!("{prefix} {index}")).map_err(|e| e.to_string())?;
            Ok(path)
        })
        .collect()
}

fn file_list(paths: &[PathBuf]) -> Snapshot {
    Snapshot {
        items: paths
            .iter()
            .map(|path| {
                item(vec![(
                    pb::FILE,
                    format!("file://{}", path.display()).into(),
                )])
            })
            .collect(),
        skipped: vec![],
    }
}

/// The clipboard the user had before. The decoy text must never be sent.
fn original(index: usize, decoy: &str, plain: bool) -> Try<(Snapshot, &'static str)> {
    let html = format!("<b>{decoy}</b>");
    let rich = one(vec![(pb::TEXT, decoy.into()), (pb::HTML, html.into())]);
    Ok(match index % if plain { 2 } else { 4 } {
        0 => (text(decoy), "text"),
        1 => (rich, "html"),
        2 => {
            let png = image("png", 512)?;
            (
                one(vec![(pb::PNG, png), (pb::TIFF, image("tiff", 512)?)]),
                "image",
            )
        }
        _ => (
            file_list(&files(&work().join("original"), "old", 2)?),
            "files",
        ),
    })
}

// Measuring.

struct Tally {
    done: usize,
    good: usize,
    stale: usize,
    not_restored: usize,
    problems: Vec<String>,
    outcomes: Vec<String>,
    answered: Vec<f64>,
    total: Vec<f64>,
    backup: Vec<f64>,
    settled: Vec<f64>,
    steps: usize,
    early: usize,
}

impl Tally {
    fn new() -> Self {
        Self {
            done: 0,
            good: 0,
            stale: 0,
            not_restored: 0,
            problems: vec![],
            outcomes: vec![],
            answered: vec![],
            total: vec![],
            backup: vec![],
            settled: vec![],
            steps: 0,
            early: 0,
        }
    }

    fn add(&mut self, report: &Report, good: bool, stale: bool, restored: bool, note: &str) {
        self.done += 1;
        self.good += usize::from(good);
        self.stale += usize::from(stale);
        self.not_restored += usize::from(!restored);
        self.answered.extend(report.answered_ms);
        self.total.push(report.total_ms);
        self.backup.push(report.backup_ms);
        self.settled.push(report.types_settled_ms);
        self.steps = self.steps.max(report.type_steps);
        self.early += usize::from(report.early_reads > 0);
        let outcome = format!("{:?}", report.outcome);
        if !self.outcomes.contains(&outcome) {
            self.outcomes.push(outcome);
        }
        if !good || stale || !restored {
            self.problems.push(format!(
                "#{} {:?} {note} stale={stale} restored={restored} kind={:?}",
                self.done, report.outcome, report.kind
            ));
        }
    }

    fn json(mut self) -> Value {
        json!({
            "done": self.done, "good": self.good, "stale": self.stale,
            "not_restored": self.not_restored, "outcomes": self.outcomes,
            "answered_ms": spread(&mut self.answered), "total_ms": spread(&mut self.total),
            "backup_ms": spread(&mut self.backup), "types_settled_ms": spread(&mut self.settled),
            "most_type_steps": self.steps, "read_early": self.early, "problems": self.problems,
        })
    }
}

fn spread(values: &mut [f64]) -> Value {
    values.sort_by(f64::total_cmp);
    let at = |part: f64| values.get(((values.len() as f64 - 1.0) * part) as usize);
    json!({ "median": at(0.5), "p95": at(0.95), "max": at(1.0) })
}

/// From a quick tap to a slow press, in a fixed order.
fn hold(index: usize) -> Duration {
    Duration::from_millis([8, 40, 90, 150, 250][index % 5])
}

fn shortcut(bench: &Bench, key: u16, index: usize) -> Try<Report> {
    while bench.reports.try_recv().is_ok() {}
    keys::press_shortcut(key, hold(index));
    bench
        .reports
        .recv_timeout(Duration::from_secs(5))
        .map_err(|_| "the shortcut did not arrive".into())
}

fn restored(original: &Snapshot) -> bool {
    pb::snapshot().is_some_and(|now| now.same_content(original))
}

/// The slot must hold exactly the selection. The decoy in it means old content was sent.
fn slot_text() -> String {
    engine::slot()
        .map(|slot| {
            let files = slot.files();
            if files.is_empty() {
                slot.text().unwrap_or_default()
            } else {
                files.join("|")
            }
        })
        .unwrap_or_default()
        .trim()
        .to_owned()
}

fn core(bench: &Bench, name: &str, count: usize) -> Try<Value> {
    let subject = Subject::open(name)?;
    let conflicts = menu_conflicts(subject.pid);
    let result = core_with(bench, &subject, count);
    subject.close();
    let mut result = result?;
    result["conflicts"] = json!(conflicts);
    result["bundle"] = json!(subject.bundle);
    result["repeats"] = json!(hotkey::REPEATS.load(Ordering::SeqCst));
    Ok(result)
}

fn core_with(bench: &Bench, subject: &Subject, count: usize) -> Try<Value> {
    let plain = subject.kind == Kind::Kakao;
    let run = Instant::now();
    let (mut copy, mut none, mut paste) = (Tally::new(), Tally::new(), Tally::new());
    for index in 0..count {
        let wanted = format!("srly copy {index:03} 가나다 {}", run.elapsed().as_millis());
        let decoy = format!("DECOY {index:03}");
        subject.fill(&wanted)?;
        subject.select()?;
        engine::set_slot(None);
        let (before, kind) = original(index, &decoy, plain)?;
        pb::write(&before, false).ok_or("clipboard")?;
        subject.guard()?;
        let report = shortcut(bench, keys::C, index)?;
        let got = slot_text();
        let good = report.outcome == Outcome::Copied && got == wanted;
        copy.add(
            &report,
            good,
            got.contains("DECOY") || got.contains("old-"),
            restored(&before),
            kind,
        );

        // The same field with nothing selected.
        subject.deselect()?;
        engine::set_slot(None);
        let (before, kind) = original(index + 1, &decoy, plain)?;
        pb::write(&before, false).ok_or("clipboard")?;
        subject.guard()?;
        let report = shortcut(bench, keys::C, index)?;
        let good = matches!(
            report.outcome,
            Outcome::NoSelection | Outcome::EmptySelectionLine
        ) && engine::slot().is_none();
        none.add(
            &report,
            good,
            !slot_text().is_empty(),
            restored(&before),
            kind,
        );

        // Paste over an empty field, then ask the app what arrived.
        subject.clear()?;
        let wanted = format!("srly paste {index:03} 라마바 {}", run.elapsed().as_millis());
        engine::set_slot(Some(text(&wanted)));
        let (before, kind) = original(index + 2, &decoy, plain)?;
        pb::write(&before, false).ok_or("clipboard")?;
        subject.guard()?;
        let report = shortcut(bench, keys::V, index)?;
        let back = restored(&before);
        let got = subject.read().unwrap_or_default();
        paste.add(&report, got == wanted, got.contains("DECOY"), back, kind);
    }
    Ok(json!({ "copy": copy.json(), "no_selection": none.json(), "paste": paste.json() }))
}

fn finder(bench: &Bench, count: usize) -> Try<Value> {
    const FINDER: &str = "com.apple.finder";
    let root = work().join("finder");
    if root.exists() {
        std::fs::remove_dir_all(&root).map_err(|error| error.to_string())?;
    }
    let from = root.join(TITLE);
    let sent = files(&from, "new", 3)?;
    let show = |folder: &Path| -> Try<i32> {
        open(&[text_of(folder)])?;
        let name = folder
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        wait_for(Duration::from_secs(5), "the Finder window", || {
            let front = Target::front();
            (front.bundle == FINDER && title(front.pid) == name).then_some(front.pid)
        })
    };
    let guard = |folder: &Path| -> Try {
        check()?;
        let front = Target::front();
        let name = folder
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        if front.bundle == FINDER && title(front.pid) == name {
            Ok(())
        } else {
            Err(format!("Finder lost the test folder to {}", front.bundle))
        }
    };
    let pid = show(&from)?;
    let conflicts = menu_conflicts(pid);
    let mut wanted: Vec<String> = sent.iter().map(|p| text_of(p).to_owned()).collect();
    wanted.sort();

    let (mut copy, mut none) = (Tally::new(), Tally::new());
    for index in 0..count {
        guard(&from)?;
        // Finder has no answer to wait for, so its own copy confirms the selection.
        wait_for(Duration::from_secs(3), "the selected files", || {
            let before = pb::write(&text("unread"), true)?;
            keys::tap(keys::A, keys::COMMAND);
            keys::tap(keys::C, keys::COMMAND);
            wait_until(Duration::from_millis(500), || pb::change_count() != before);
            (pb::snapshot()?.files().len() == 3).then_some(())
        })?;
        engine::set_slot(None);
        let decoy = format!("DECOY {index:03}");
        let (before, kind) = original(index, &decoy, false)?;
        pb::write(&before, false).ok_or("clipboard")?;
        guard(&from)?;
        let report = shortcut(bench, keys::C, index)?;
        let mut got = engine::slot().map(|slot| slot.files()).unwrap_or_default();
        got.sort();
        let stale = got.iter().any(|path| path.contains("/old-"));
        copy.add(&report, got == wanted, stale, restored(&before), kind);

        guard(&from)?;
        keys::tap(keys::A, keys::COMMAND | keys::OPTION);
        engine::set_slot(None);
        let (before, kind) = original(index + 1, &decoy, false)?;
        pb::write(&before, false).ok_or("clipboard")?;
        let report = shortcut(bench, keys::C, index)?;
        let good = report.outcome == Outcome::NoSelection && engine::slot().is_none();
        none.add(
            &report,
            good,
            engine::slot().is_some(),
            restored(&before),
            kind,
        );
    }
    guard(&from)?;
    keys::tap(keys::W, keys::COMMAND);

    let to = root.join("sharely-paste");
    std::fs::create_dir_all(&to).map_err(|error| error.to_string())?;
    show(&to)?;
    let mut paste = Tally::new();
    for index in 0..count {
        let fresh = files(&root.join("send"), &format!("p{index:03}"), 3)?;
        engine::set_slot(Some(file_list(&fresh)));
        let (before, kind) = original(index, "DECOY", false)?;
        pb::write(&before, false).ok_or("clipboard")?;
        guard(&to)?;
        let report = shortcut(bench, keys::V, index)?;
        let back = restored(&before);
        let arrived = wait_until(Duration::from_secs(4), || {
            fresh
                .iter()
                .all(|path| to.join(path.file_name().unwrap_or_default()).exists())
        });
        let stale = to.join("old-0.txt").exists();
        paste.add(&report, arrived, stale, back, kind);
    }
    guard(&to)?;
    keys::tap(keys::W, keys::COMMAND);
    Ok(
        json!({ "copy": copy.json(), "no_selection": none.json(), "paste": paste.json(),
        "conflicts": conflicts, "bundle": FINDER,
        "repeats": hotkey::REPEATS.load(Ordering::SeqCst) }),
    )
}

/// C and then V while ⌘⇧ stays down.
fn held(bench: &Bench, name: &str, count: usize) -> Try<Value> {
    let subject = Subject::open(name)?;
    let run = || -> Try<Value> {
        let mut good = 0;
        let mut problems = vec![];
        for index in 0..count {
            let wanted = format!("srly hold {index:03}");
            subject.fill(&wanted)?;
            subject.select()?;
            engine::set_slot(None);
            pb::write(&text("DECOY"), false).ok_or("clipboard")?;
            subject.guard()?;
            while bench.reports.try_recv().is_ok() {}
            keys::hold_modifiers();
            keys::strike(keys::C, hold(index));
            let copied = bench.reports.recv_timeout(Duration::from_secs(5));
            keys::strike(keys::V, hold(index + 1));
            let pasted = bench.reports.recv_timeout(Duration::from_secs(5));
            keys::release_modifiers();
            let copied = copied.map_err(|_| "copy did not arrive")?;
            let pasted = pasted.map_err(|_| "paste did not arrive")?;
            let got = subject.read().unwrap_or_default();
            if got == wanted && copied.outcome == Outcome::Copied {
                good += 1;
            } else {
                problems.push(format!(
                    "#{index} {:?} {:?}",
                    copied.outcome, pasted.outcome
                ));
            }
        }
        Ok(json!({ "done": count, "good": good, "problems": problems }))
    };
    let result = run();
    keys::release_modifiers();
    subject.close();
    result
}

/// Whether the shortcut still arrives and works while a program protects key input.
fn secure(bench: &Bench, name: &str, count: usize) -> Try<Value> {
    let subject = Subject::open(name)?;
    let run = || -> Try<Value> {
        let (mut arrived, mut copied, mut on) = (0, 0, 0);
        for index in 0..count {
            let wanted = format!("srly secure {index:03}");
            subject.fill(&wanted)?;
            subject.select()?;
            engine::set_slot(None);
            pb::write(&text("DECOY"), false).ok_or("clipboard")?;
            subject.guard()?;
            unsafe { EnableSecureEventInput() };
            let active = access::secure_input();
            let report = shortcut(bench, keys::C, index);
            unsafe { DisableSecureEventInput() };
            on += usize::from(active);
            if let Ok(report) = report {
                arrived += 1;
                copied += usize::from(report.outcome == Outcome::Copied && slot_text() == wanted);
            }
        }
        Ok(json!({ "done": count, "secure_input_on": on, "arrived": arrived, "copied": copied }))
    };
    let result = run();
    subject.close();
    result
}

/// Every type written, saved, replaced and restored, without the accessibility permission.
pub fn formats() -> Value {
    let users = pb::snapshot();
    let run = || -> Try<Vec<Value>> {
        let paths = files(&work().join("original"), "old", 3)?;
        let html = b"<p>\xEA\xB0\x80 <b>b</b></p>".to_vec();
        let rtf = br"{\rtf1\ansi test}".to_vec();
        let png = || image("png", 512);
        let cases: Vec<(&str, Snapshot)> = vec![
            ("text", text("plain 가나다 🙂\n둘째 줄")),
            (
                "text, html, rtf",
                one(vec![
                    (pb::TEXT, b"t".to_vec()),
                    (pb::HTML, html),
                    ("public.rtf", rtf),
                ]),
            ),
            (
                "png, tiff",
                one(vec![(pb::PNG, png()?), (pb::TIFF, image("tiff", 512)?)]),
            ),
            ("3 files", file_list(&paths)),
            (
                "text and image items",
                Snapshot {
                    items: vec![
                        item(vec![(pb::TEXT, b"first".to_vec())]),
                        item(vec![(pb::PNG, png()?)]),
                    ],
                    skipped: vec![],
                },
            ),
            (
                "private type",
                one(vec![
                    (pb::TEXT, b"t".to_vec()),
                    ("com.example.private", vec![0, 1, 2, 255]),
                ]),
            ),
            ("empty text", text("")),
            ("empty clipboard", Snapshot::default()),
            ("text 1 MB", text(&"a".repeat(1_000_000))),
            ("text 100 MB", text(&"a".repeat(100_000_000))),
            ("tiff 4096 px", one(vec![(pb::TIFF, image("tiff", 4096)?)])),
        ];
        cases
            .into_iter()
            .map(|(name, content)| {
                let rounds = if content.size() > 10_000_000 { 3 } else { 20 };
                let (mut good, mut save_ms, mut restore_ms) = (0, vec![], vec![]);
                for _ in 0..rounds {
                    pb::write(&content, false).ok_or("write")?;
                    // macOS offers converted types next to the written ones, such as UTF-16 for RTF.
                    let offered = pb::snapshot().ok_or("read")?;
                    let complete = content.items.iter().flatten().all(|(name, bytes)| {
                        offered
                            .items
                            .iter()
                            .flatten()
                            .any(|(n, b)| n == name && b == bytes)
                    });
                    let start = Instant::now();
                    let backup = pb::snapshot().ok_or("read")?;
                    save_ms.push(start.elapsed().as_secs_f64() * 1000.0);
                    pb::write(&text("temporary"), true).ok_or("write")?;
                    let start = Instant::now();
                    pb::write(&backup, true).ok_or("write")?;
                    restore_ms.push(start.elapsed().as_secs_f64() * 1000.0);
                    good += usize::from(complete && restored(&offered));
                }
                Ok(
                    json!({ "case": name, "bytes": content.size(), "done": rounds, "good": good,
                    "save_ms": spread(&mut save_ms), "restore_ms": spread(&mut restore_ms) }),
                )
            })
            .collect()
    };
    let result = run();
    if let Some(users) = users {
        pb::write(&users, true);
    }
    match result {
        Ok(cases) => json!({ "cases": cases }),
        Err(error) => json!({ "error": error }),
    }
}

/// Originals made by real apps, saved and restored by a real copy.
fn real_originals(bench: &Bench, name: &str, count: usize) -> Try<Value> {
    let subject = Subject::open(name)?;
    let run = || -> Try<Value> {
        let (mut good, mut skipped, mut types) = (0, vec![], 0);
        for index in 0..count {
            subject.fill("srly original")?;
            subject.read()?;
            let before = pb::snapshot().ok_or("clipboard")?;
            types = types.max(before.items.iter().map(Vec::len).sum());
            subject.select()?;
            let report = shortcut(bench, keys::C, index)?;
            good += usize::from(report.outcome == Outcome::Copied && restored(&before));
            for name in report.not_restorable {
                if !skipped.contains(&name) {
                    skipped.push(name);
                }
            }
        }
        Ok(json!({ "done": count, "good": good, "types": types, "not_restorable": skipped }))
    };
    let result = run();
    subject.close();
    result
}

/// A real password field: the shortcut must arrive, and nothing may be read from the field.
fn password(bench: &Bench, count: usize) -> Try<Value> {
    let path = work().join("password.html");
    let html = format!(
        "<!doctype html><meta charset=utf-8><title>{TITLE}</title>\
         <input id=t type=password value=test-only autofocus>\
         <script>onload=()=>t.focus();onfocus=()=>t.focus()</script>"
    );
    std::fs::write(&path, html).map_err(|error| error.to_string())?;
    open(&["-b", "com.apple.Safari", text_of(&path)])?;
    let limit = Duration::from_secs(20);
    let pid = wait_for(limit, "the password field", || {
        let front = Target::front();
        if !title(front.pid).contains(TITLE) {
            return None;
        }
        let kind = focused(front.pid, c"AXFocusedUIElement", c"AXSubrole");
        if kind.as_deref() == Some("AXSecureTextField") {
            return Some(front.pid);
        }
        // The address bar may have the focus instead.
        keys::tap(keys::TAB, 0);
        std::thread::sleep(Duration::from_millis(400));
        None
    })?;
    let secure = wait_until(Duration::from_secs(2), access::secure_input);
    let mut outcomes = vec![];
    for index in 0..count {
        check()?;
        if Target::front().pid != pid || !title(pid).contains(TITLE) {
            return Err("the password page lost the focus".into());
        }
        keys::tap(keys::A, keys::COMMAND);
        engine::set_slot(None);
        pb::write(&text("DECOY"), false).ok_or("clipboard")?;
        let copied = shortcut(bench, keys::C, index)?;
        engine::set_slot(Some(text("srly secure")));
        let pasted = shortcut(bench, keys::V, index)?;
        outcomes.push(json!([copied.outcome, copied.secure_input, pasted.outcome]));
    }
    keys::tap(keys::W, keys::COMMAND);
    Ok(json!({ "done": count, "secure_before_shortcut": secure, "copy_secure_paste": outcomes }))
}

/// Opens the app under test and says what has the focus. Leaves the window open.
fn look(name: &str) -> Try<Value> {
    let result = Subject::open(name);
    let front = Target::front();
    Ok(
        json!({ "front": front, "test_window": title(front.pid).contains(TITLE),
        "role": role(front.pid), "characters": characters(front.pid),
        "problem": result.err() }),
    )
}

/// Copies the same selection with every way of sending the key.
fn strategies(bench: &Bench, name: &str, count: usize, only: bool) -> Try<Value> {
    let subject = Subject::open(name)?;
    let run = || -> Try<Value> {
        let mut rows = vec![];
        let ways = if only {
            vec![keys::way()]
        } else {
            vec![Way::ToPid, Way::KeyUp, Way::WaitForShift, Way::WaitForKey]
        };
        for way in ways {
            keys::set_way(way);
            let (mut copied, mut pasted, mut flags) = (0, 0, vec![]);
            let (mut copy_ms, mut paste_ms, mut wrong) = (vec![], vec![], vec![]);
            for index in 0..count {
                let wanted = format!("srly way {index:03}");
                subject.fill(&wanted)?;
                subject.select()?;
                engine::set_slot(None);
                pb::write(&text("DECOY"), false).ok_or("clipboard")?;
                subject.guard()?;
                if let Ok(mut seen) = SEEN.lock() {
                    seen.clear();
                }
                let report = shortcut(bench, keys::C, index)?;
                copy_ms.extend(report.answered_ms);
                copied += usize::from(report.outcome == Outcome::Copied && slot_text() == wanted);
                if let Ok(seen) = SEEN.lock() {
                    flags = seen
                        .iter()
                        .map(|(key, flags)| format!("{key}:{flags:x}"))
                        .collect();
                    flags.dedup();
                }
                subject.clear()?;
                engine::set_slot(Some(text("srly pasted")));
                subject.guard()?;
                let report = shortcut(bench, keys::V, index)?;
                paste_ms.extend(report.answered_ms);
                let got = subject.read().unwrap_or_default();
                if got == "srly pasted" {
                    pasted += 1;
                } else {
                    // Only this program's own test text can be here.
                    wrong.push(format!("{:?} {}", report.outcome, got.len()));
                }
            }
            rows.push(
                json!({ "way": format!("{way:?}"), "copied": copied, "pasted": pasted,
                "of": count, "keys_seen": flags, "wrong_pastes": wrong,
                "copy_ms": spread(&mut copy_ms), "paste_ms": spread(&mut paste_ms) }),
            );
        }
        Ok(json!({ "ways": rows }))
    };
    let result = run();
    subject.close();
    result
}

/// After the user switched the permission on, waits until they stopped clicking.
pub fn wait_for_calm() {
    if watch_user().is_err() {
        return;
    }
    loop {
        STOPPED.store(false, Ordering::SeqCst);
        std::thread::sleep(Duration::from_secs(4));
        if !STOPPED.load(Ordering::SeqCst) {
            return;
        }
    }
}

pub fn run(args: &[String], bench: &Bench) {
    let what = args.first().map(String::as_str).unwrap_or_default();
    let app = args.get(1).map(String::as_str).unwrap_or_default();
    let count = args.get(2).and_then(|n| n.parse().ok()).unwrap_or(3);
    if let Some(way) = args.get(3) {
        match keys::WAYS.iter().find(|known| format!("{known:?}") == *way) {
            Some(way) => keys::set_way(*way),
            None => return save(what, &json!({ "error": "unknown way" })),
        }
    }
    let users = pb::snapshot();
    let start = Instant::now();
    let result = watch_user().and_then(|()| match (what, app) {
        ("core", "finder") => finder(bench, count),
        ("core", _) => core(bench, app, count),
        ("strategies", _) => strategies(bench, app, count, args.len() > 3),
        ("password", _) => password(bench, count),
        ("look", _) => look(app),
        ("held", _) => held(bench, app, count),
        ("secure", _) => secure(bench, app, count),
        ("originals", _) => real_originals(bench, app, count),
        _ => Err(format!("unknown measurement {what}")),
    });
    engine::set_slot(None);
    if let Some(users) = users {
        pb::write(&users, true);
    }
    let result = match result {
        Ok(mut value) => {
            value["seconds"] = json!(start.elapsed().as_secs());
            value
        }
        Err(error) => json!({ "error": error }),
    };
    log(json!({ "event": "measured", "what": what, "app": app, "ok": result["error"].is_null() }));
    save(&format!("{what}-{app}"), &result);
}
