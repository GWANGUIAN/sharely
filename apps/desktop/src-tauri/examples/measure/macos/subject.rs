//! The real apps under test, each with a window of its own that holds test text only.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread::sleep;
use std::time::{Duration, Instant};

use super::kit::*;
use super::{text, work};

pub const TITLE: &str = "sharely-test";
const SCRIPT: &str = "sink.command";

pub struct Subject {
    pub name: String,
    pub pid: i32,
    window: String,
}

pub fn open(args: &[&str]) -> Outcome {
    let status = Command::new("/usr/bin/open")
        .args(args)
        .env_remove("ELECTRON_RUN_AS_NODE")
        .status()
        .map_err(|error| error.to_string())?;
    status
        .success()
        .then_some(())
        .ok_or("open failed".to_owned())
}

pub fn page(name: &str, body: &str) -> Outcome<String> {
    let path = work().join(name);
    let html = format!(
        "<!doctype html><meta charset=utf-8><title>{TITLE}</title>{body}\
         <script>onload=()=>t.focus();onfocus=()=>t.focus()</script>"
    );
    std::fs::write(&path, html).map_err(|error| error.to_string())?;
    Ok(format!("file://{}", path.display()))
}

/// The main process of the instance with this profile. The user may have the same app open.
fn started_with(profile: &Path) -> Option<i32> {
    let output = Command::new("/bin/ps")
        .args(["-axo", "pid=,command="])
        .output()
        .ok()?;
    let list = String::from_utf8_lossy(&output.stdout);
    let argument = format!("--user-data-dir={}", profile.display());
    let line = list
        .lines()
        .find(|line| line.contains(&argument) && !line.contains("--type="))?;
    line.split_whitespace().next()?.parse().ok()
}

const FIELD: &str = "<textarea id=t autofocus rows=20 cols=60></textarea>";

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

fn bundle_of(name: &str) -> Outcome<&'static str> {
    Ok(match name {
        "safari" => "com.apple.Safari",
        "chrome" => "com.google.Chrome",
        "edge" => "com.microsoft.edgemac",
        "notes" => "com.apple.Notes",
        "vscode" => "com.microsoft.VSCode",
        "terminal" => "com.apple.Terminal",
        _ => return Err(format!("unknown app {name}")),
    })
}

impl Subject {
    pub fn open(name: &str) -> Outcome<Self> {
        Self::open_with(name, &page("page.html", FIELD)?)
    }

    /// Browsers show this page. The others have no use for it.
    pub fn open_with(name: &str, url: &str) -> Outcome<Self> {
        let bundle = bundle_of(name)?;
        let mut window = TITLE.to_owned();
        match name {
            "safari" => open(&["-b", bundle, url])?,
            "chrome" | "edge" => {
                let profile = format!("--user-data-dir={}", work().join(name).display());
                open(&[
                    "-n",
                    "-b",
                    bundle,
                    "--args",
                    &profile,
                    "--no-first-run",
                    "--no-default-browser-check",
                    "--disable-sync",
                    "--disable-features=msEdgeFirstRunExperience",
                    url,
                ])?;
            }
            "vscode" => open_code(bundle)?,
            "terminal" => {
                window = SCRIPT.to_owned();
                let script = work().join(SCRIPT).display().to_string();
                std::fs::write(&script, SINK).map_err(|error| error.to_string())?;
                let made = Command::new("/bin/chmod").args(["+x", &script]).status();
                made.map_err(|error| error.to_string())?;
                open(&["-b", bundle, &script])?;
            }
            _ => {
                window.clear();
                open(&["-b", bundle])?;
            }
        }
        // The user may have the same app open, and nothing puts a new instance in front.
        let is_own = ["chrome", "edge", "vscode"].contains(&name);
        let mut asked = Instant::now();
        let pid = wait_for(40_000, "the window of the app", || {
            let front = front();
            if is_own && asked.elapsed() > Duration::from_secs(2) {
                asked = Instant::now();
                bring_to_front(started_with(&work().join(name))?);
            }
            (front.bundle == bundle && title(front.pid).contains(&window)).then_some(front.pid)
        })?;
        let subject = Self {
            name: name.to_owned(),
            pid,
            window,
        };
        if name == "notes" {
            tap(N, COMMAND);
            wait_for(5_000, "a new note", || {
                (role(pid) == "AXTextArea" && characters(pid) == Some(0)).then_some(())
            })?;
        }
        Ok(subject)
    }

    /// Proves that the text field has the focus.
    pub fn wait_until_ready(&self) -> Outcome {
        wait_for(15_000, "the text field", || self.fill("ready").ok())
    }

    /// Nothing is typed unless the window under test is still in front.
    pub fn guard(&self) -> Outcome {
        check_user()?;
        let front = front();
        if front.pid != self.pid {
            return Err(format!("{} came to the front", front.bundle));
        }
        if !title(self.pid).contains(&self.window) {
            return Err(format!("another window of {} has the focus", self.name));
        }
        Ok(())
    }

    pub fn key(&self, key: u16, flags: u64) -> Outcome {
        self.guard()?;
        tap(key, flags);
        Ok(())
    }

    pub fn select(&self) -> Outcome {
        self.key(A, COMMAND)
    }

    pub fn deselect(&self) -> Outcome {
        match self.name.as_str() {
            "terminal" => self.key(U, CONTROL),
            _ => self.key(RIGHT, 0),
        }
    }

    /// The content according to the copy command of the app.
    pub fn read(&self) -> Outcome<String> {
        self.select()?;
        write(&text("unread"));
        let before = change_count();
        self.key(C, COMMAND)?;
        wait_for(1_000, "the copy of the app itself", || {
            (change_count() != before).then_some(())
        })?;
        wait_for(1_000, "the copied text", || text_in(&snapshot()))
            .map(|text| text.trim().to_owned())
    }

    /// Notes has the text of the user as well, so only test text may be replaced there.
    fn holds_test_text(&self) -> Outcome {
        if self.name != "notes" || characters(self.pid) == Some(0) {
            return Ok(());
        }
        let is_ours = |line: &str| {
            let line = line.trim();
            line.is_empty()
                || ["ready", "unread", "srly", "한srly", "DECOY"]
                    .iter()
                    .any(|w| line.starts_with(w))
        };
        let is_test = value(self.pid).is_some_and(|value| value.lines().all(is_ours));
        if is_test && role(self.pid) == "AXTextArea" {
            Ok(())
        } else {
            Err("the text field holds something else".into())
        }
    }

    pub fn clear(&self) -> Outcome {
        self.holds_test_text()?;
        if self.name == "terminal" {
            return self.key(U, CONTROL);
        }
        self.select()?;
        self.key(DELETE, 0)
    }

    /// Replaces the content with the paste of the app itself, and confirms it.
    pub fn fill(&self, content: &str) -> Outcome {
        for pause in [80, 200, 500] {
            self.clear()?;
            write(&text(content));
            self.key(V, COMMAND)?;
            // Nobody tells when it was read. When this was too short, the check below fails.
            sleep(Duration::from_millis(pause));
            if self.read().is_ok_and(|text| text == content) {
                return Ok(());
            }
        }
        Err("setup: the text did not get into the field".into())
    }

    pub fn close(&self) {
        let closed = match self.name.as_str() {
            // It throws an empty note away by itself.
            "notes" => self.clear(),
            "terminal" => self.key(D, CONTROL).and_then(|()| {
                sleep(Duration::from_millis(700));
                self.key(W, COMMAND)
            }),
            "safari" => self.key(W, COMMAND),
            // A separate instance with its own profile, started above.
            _ => Command::new("/bin/kill")
                .arg(self.pid.to_string())
                .status()
                .map(|_| ())
                .map_err(|error| error.to_string()),
        };
        if let Err(error) = closed {
            eprintln!("close: {error}");
        }
    }
}

fn open_code(bundle: &str) -> Outcome {
    let root = work().join("vscode");
    let user = root.join("User");
    let file: PathBuf = work().join(format!("{TITLE}.txt"));
    let settings = r#"{"workbench.startupEditor":"none","telemetry.telemetryLevel":"off",
        "update.mode":"none","extensions.autoUpdate":false,"chat.disableAIFeatures":true,
        "security.workspace.trust.enabled":false,"files.autoSave":"afterDelay",
        "editor.acceptSuggestionOnEnter":"off"}"#;
    std::fs::create_dir_all(&user)
        .and_then(|()| std::fs::write(user.join("settings.json"), settings))
        .and_then(|()| std::fs::write(&file, ""))
        .map_err(|error| error.to_string())?;
    open(&[
        "-n",
        "-b",
        bundle,
        "--args",
        &format!("--user-data-dir={}", root.display()),
        &format!("--extensions-dir={}", root.join("ext").display()),
        "--skip-welcome",
        "--skip-release-notes",
        "--new-window",
        &file.display().to_string(),
    ])
}
