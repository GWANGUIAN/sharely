//! Drives real apps and checks the installed Sharely from the outside, together with a second
//! device of the same space. Start it with `run.sh` next to this file.
//!
//! The clipboard of the user is kept in memory and put back at the end, also after a failure. Any
//! key press or click of the user stops the run. Only synthetic text is used, and reports hold
//! counts and times, never clipboard content.

mod kit;
mod peer;
mod subject;

use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::mpsc;
use std::thread::sleep;
use std::time::{Duration, Instant};

use kit::*;
use peer::Peer;
use serde_json::{Value, json};
use subject::{Subject, TITLE, open, page};

const SHORTCUT: u64 = COMMAND | SHIFT;
/// Longer than the app waits for a selection.
const NOTHING_MS: u64 = 1_200;
/// Longer than an app takes to read what it pastes.
const QUIET_MS: u64 = 300;
/// Nobody can tell when files were read, so the app waits.
const QUIET_FILES_MS: u64 = 1_500;

fn work() -> PathBuf {
    PathBuf::from(std::env::var("MEASURE_WORK").expect("MEASURE_WORK is the folder for test files"))
}

pub fn main() {
    let (sender, on_main) = mpsc::channel();
    // The main thread has to run its loop, or the system does not tell which app is in front.
    std::thread::spawn(move || {
        let ended = std::panic::catch_unwind(run).unwrap_or_else(|_| json!({ "error": "panic" }));
        println!("{ended}");
        let file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(work().join("results.jsonl"));
        if let Ok(mut file) = file {
            let _ = writeln!(file, "{ended}");
        }
        let _ = sender.send(());
        std::process::exit(i32::from(!ended["error"].is_null()));
    });
    unsafe { CFRunLoopRun() };
    let _ = on_main.recv();
}

fn run() -> Value {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let suite = args.first().map(String::as_str).unwrap_or_default();
    let app = args.get(1).map(String::as_str).unwrap_or_default();
    let count = args.get(2).and_then(|n| n.parse().ok()).unwrap_or(5);
    if !is_trusted() {
        return json!({ "suite": suite, "error": "the measuring tool has no permission yet" });
    }
    if suite == "permission" {
        return json!({ "suite": suite });
    }
    let users = snapshot();
    let start = Instant::now();
    let result = watch_user().and_then(|()| match suite {
        "core" if app == "finder" => finder(count),
        "core" => core(app, count),
        "held" => held(app, count),
        "hangul" => hangul(app, count),
        "panel" => panel(app, count),
        "image" => image(app, count),
        "yield" => yielding(app, count),
        "password" => password(count),
        "private" => private(count),
        "changed" => changed(app, count),
        "originals" => originals(app, count),
        "automatic" => automatic(count),
        _ => Err(format!("unknown suite {suite}")),
    });
    release(CONTROL | OPTION | COMMAND | SHIFT);
    write(&users);
    let mut value = result.unwrap_or_else(|error| json!({ "error": error }));
    value["suite"] = json!(suite);
    value["app"] = json!(app);
    value["seconds"] = json!(start.elapsed().as_secs());
    value["clipboard_put_back"] = json!(is_same(&snapshot(), &users));
    value
}

// ---- test content

fn one(types: Vec<(&str, Vec<u8>)>) -> Items {
    let own = |(name, bytes): (&str, Vec<u8>)| (name.to_owned(), bytes);
    vec![types.into_iter().map(own).collect()]
}

fn text(content: &str) -> Items {
    one(vec![(TEXT, content.into())])
}

fn picture(kind: &str, size: u32) -> Outcome<PathBuf> {
    let path = work().join(format!("image-{size}.{kind}"));
    if !path.exists() {
        let source = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../../packages/brand/icons/app-icon.png"
        );
        let size = size.to_string();
        let status = Command::new("/usr/bin/sips")
            .args(["-s", "format", kind, "-z", &size, &size, source, "--out"])
            .arg(&path)
            .stdout(std::process::Stdio::null())
            .status()
            .map_err(|error| error.to_string())?;
        if !status.success() {
            return Err("sips failed".into());
        }
    }
    Ok(path)
}

fn picture_bytes(kind: &str) -> Outcome<Vec<u8>> {
    std::fs::read(picture(kind, 512)?).map_err(|error| error.to_string())
}

fn files(folder: &Path, prefix: &str, count: usize) -> Outcome<Vec<PathBuf>> {
    std::fs::create_dir_all(folder).map_err(|error| error.to_string())?;
    let make = |index| {
        let path = folder.join(format!("{prefix}-{index}.txt"));
        std::fs::write(&path, format!("{prefix} {index}")).map_err(|error| error.to_string())?;
        Ok(path)
    };
    (0..count).map(make).collect()
}

/// What the user had copied before. The decoy must never be sent.
fn original(index: usize) -> Outcome<(Items, &'static str)> {
    let decoy = format!("DECOY {index:03}");
    Ok(match index % 4 {
        0 => (text(&decoy), "text"),
        1 => {
            let html = format!("<b>{decoy}</b>");
            (one(vec![(TEXT, decoy.into()), (HTML, html.into())]), "html")
        }
        2 => (
            one(vec![
                (PNG, picture_bytes("png")?),
                (TIFF, picture_bytes("tiff")?),
            ]),
            "image",
        ),
        _ => {
            let old = files(&work().join("original"), "old", 2)?;
            let item = |path: &PathBuf| {
                let url = format!("file://{}", path.display());
                vec![(FILE.to_owned(), url.into_bytes())]
            };
            (old.iter().map(item).collect(), "files")
        }
    })
}

// ---- results

#[derive(Default)]
struct Tally {
    done: usize,
    ok: usize,
    stale: usize,
    failures: BTreeMap<String, usize>,
    times: BTreeMap<&'static str, Vec<u128>>,
}

impl Tally {
    fn add(&mut self, problems: Vec<String>) {
        self.done += 1;
        self.ok += usize::from(problems.is_empty());
        for problem in problems {
            *self.failures.entry(problem).or_default() += 1;
        }
    }

    fn since(&mut self, name: &'static str, start: Instant) {
        let times = self.times.entry(name).or_default();
        times.push(start.elapsed().as_millis());
    }

    /// Judges one copy by what the other device got.
    fn judge(&mut self, got: Option<String>, wanted: &str, problems: &mut Vec<String>) {
        match got {
            Some(got) if got.trim() == wanted => {}
            Some(got) if got.contains("DECOY") => {
                self.stale += 1;
                problems.push("old content was sent".into());
            }
            Some(_) => problems.push("something else arrived".into()),
            None => problems.push("nothing arrived".into()),
        }
    }

    fn json(&mut self) -> Value {
        let times: BTreeMap<_, _> = self
            .times
            .iter_mut()
            .map(|(name, values)| {
                values.sort_unstable();
                let at = |part: f64| values[((values.len() - 1) as f64 * part).round() as usize];
                (
                    name,
                    json!({ "p50": at(0.5), "p95": at(0.95), "max": at(1.0) }),
                )
            })
            .collect();
        json!({ "done": self.done, "ok": self.ok, "old_content_sent": self.stale,
            "failures": self.failures, "ms": times })
    }
}

/// Waits until the clipboard was changed and then left alone. Looking into it would disturb.
fn settled(before: isize, quiet_ms: u64) -> Outcome {
    wait_for(10_000, "a change of the clipboard", || {
        (change_count() != before).then_some(())
    })?;
    let mut last = (change_count(), Instant::now());
    wait_for(15_000, "a quiet clipboard", || {
        if change_count() != last.0 {
            last = (change_count(), Instant::now());
        }
        (last.1.elapsed() > Duration::from_millis(quiet_ms)).then_some(())
    })
}

/// Checks that belong to every shortcut.
fn aftermath(pid: i32, before: &Items, kind: &str, problems: &mut Vec<String>) {
    if !is_same(&snapshot(), before) {
        problems.push(format!("the {kind} from before is not back"));
    }
    if front().pid != pid {
        problems.push("the focus moved".into());
    }
}

/// Puts something else on the clipboard, presses, and returns when it was pressed.
fn shortcut(
    subject: &Subject,
    key: u16,
    keys: u64,
    before: &Items,
    index: usize,
) -> Outcome<Instant> {
    write(before);
    subject.guard()?;
    let start = Instant::now();
    press(key, keys, index);
    Ok(start)
}

fn with(name: &str, suite: impl FnOnce(&Subject, &mut Peer) -> Outcome<Value>) -> Outcome<Value> {
    let mut peer = Peer::start()?;
    let subject = Subject::open(name)?;
    let result = subject
        .wait_until_ready()
        .and_then(|()| suite(&subject, &mut peer));
    subject.close();
    result
}

// ---- suites

fn core(name: &str, count: usize) -> Outcome<Value> {
    with(name, |subject, peer| {
        let conflicts = menu_conflicts(subject.pid);
        let mut result = core_with(subject, peer, SHORTCUT, count)?;
        result["conflicts"] = json!(conflicts);
        Ok(result)
    })
}

/// The shortcuts are Control and Option with the same keys now.
fn changed(name: &str, count: usize) -> Outcome<Value> {
    with(name, |subject, peer| {
        let mut result = core_with(subject, peer, CONTROL | OPTION, count)?;
        // The former ones do what the app itself does with them, and nothing is sent.
        let mut former = Tally::default();
        for index in 0..count {
            subject.fill(&format!("srly former {index:03}"))?;
            subject.select()?;
            peer.drain();
            shortcut(subject, C, SHORTCUT, &text("DECOY"), index)?;
            sleep(Duration::from_millis(NOTHING_MS));
            let sent = peer.got_something();
            former.add(if sent {
                vec!["it was sent".into()]
            } else {
                vec![]
            });
        }
        result["former"] = former.json();
        Ok(result)
    })
}

fn core_with(subject: &Subject, peer: &mut Peer, keys: u64, count: usize) -> Outcome<Value> {
    let run = std::process::id();
    let [mut copy, mut none, mut paste] = [(); 3].map(|()| Tally::default());
    for index in 0..count {
        let wanted = format!("srly copy {run} {index:03} 가나다");
        subject.fill(&wanted)?;
        subject.select()?;
        peer.drain();
        let (before, kind) = original(index)?;
        let start = shortcut(subject, C, keys, &before, index)?;
        let got = peer.next_text(5_000);
        copy.since("arrived", start);
        let mut problems = vec![];
        copy.judge(got, &wanted, &mut problems);
        sleep(Duration::from_millis(QUIET_MS));
        aftermath(subject.pid, &before, kind, &mut problems);
        copy.add(problems);

        // The same field with nothing selected.
        subject.deselect()?;
        peer.drain();
        let (before, kind) = original(index + 1)?;
        shortcut(subject, C, keys, &before, index)?;
        sleep(Duration::from_millis(NOTHING_MS));
        let mut problems = vec![];
        if peer.got_something() {
            none.stale += 1;
            problems.push("something was sent".into());
        }
        aftermath(subject.pid, &before, kind, &mut problems);
        none.add(problems);

        let wanted = format!("srly paste {run} {index:03} 라마바");
        peer.send_text(&wanted)?;
        subject.clear()?;
        let (before, kind) = original(index + 2)?;
        write(&before);
        let count_before = change_count();
        subject.guard()?;
        let start = Instant::now();
        press(V, keys, index);
        let mut problems = vec![];
        if let Err(problem) = settled(count_before, QUIET_MS) {
            problems.push(problem);
        }
        paste.since("restored", start);
        aftermath(subject.pid, &before, kind, &mut problems);
        if subject.read().unwrap_or_default() != wanted {
            problems.push("something else was pasted".into());
        }
        paste.add(problems);
    }
    Ok(json!({ "copy": copy.json(), "no_selection": none.json(), "paste": paste.json() }))
}

const FINDER: &str = "com.apple.finder";

fn finder(count: usize) -> Outcome<Value> {
    let mut peer = Peer::start()?;
    let root = work().join(format!("finder-{}", std::process::id()));
    let from = root.join(TITLE);
    files(&from, "new", 3)?;
    let name = |folder: &Path| folder.file_name().unwrap_or_default().to_owned();
    let is_front = |folder: &Path| {
        let front = front();
        (front.bundle == FINDER && *title(front.pid) == *name(folder)).then_some(front.pid)
    };
    let guard = |folder: &Path| {
        check_user()?;
        is_front(folder).ok_or("Finder lost the test folder".to_owned())
    };
    let show = |folder: &Path| {
        open(&[&folder.display().to_string()])?;
        wait_for(5_000, "the Finder window", || is_front(folder))
    };
    let pid = show(&from)?;
    let conflicts = menu_conflicts(pid);
    let [mut copy, mut none, mut paste] = [(); 3].map(|()| Tally::default());
    for index in 0..count {
        guard(&from)?;
        // Its own copy confirms the selection.
        wait_for(3_000, "the selected files", || {
            write(&text("unread"));
            let before = change_count();
            tap(A, COMMAND);
            tap(C, COMMAND);
            wait_for(500, "", || (change_count() != before).then_some(())).ok()?;
            let items = snapshot();
            let is_file = |(name, _): &&(String, Vec<u8>)| name == FILE;
            (items.iter().flatten().filter(is_file).count() == 3).then_some(())
        })?;
        peer.drain();
        let (before, kind) = original(index)?;
        write(&before);
        guard(&from)?;
        let start = Instant::now();
        press(C, SHORTCUT, index);
        let mut names = vec![];
        while names.len() < 3 {
            let is_done = |report: &Value| report["type"] == "file" && report["step"] == "received";
            match peer.next(15_000, is_done) {
                Some(report) => names.push(report["name"].as_str().unwrap_or_default().to_owned()),
                None => break,
            }
        }
        copy.since("arrived", start);
        names.sort();
        let mut problems = vec![];
        if names.iter().any(|name| name.starts_with("old")) {
            copy.stale += 1;
            problems.push("old files were sent".into());
        } else if names != ["new-0.txt", "new-1.txt", "new-2.txt"] {
            problems.push(format!("{} of 3 files arrived", names.len()));
        }
        aftermath(pid, &before, kind, &mut problems);
        copy.add(problems);

        guard(&from)?;
        tap(A, COMMAND | OPTION);
        peer.drain();
        let (before, kind) = original(index + 1)?;
        write(&before);
        press(C, SHORTCUT, index);
        sleep(Duration::from_millis(NOTHING_MS));
        let mut problems = vec![];
        if peer.got_something() {
            none.stale += 1;
            problems.push("something was sent".into());
        }
        aftermath(pid, &before, kind, &mut problems);
        none.add(problems);
    }
    guard(&from)?;
    tap(W, COMMAND);

    let to = root.join("sharely-paste");
    std::fs::create_dir_all(&to).map_err(|error| error.to_string())?;
    show(&to)?;
    for index in 0..count {
        let prefix = format!("p{}-{index:03}", std::process::id());
        let fresh = files(&root.join("send"), &prefix, 1)?;
        peer.send_file(&fresh[0])?;
        let (before, kind) = original(index)?;
        write(&before);
        let count_before = change_count();
        guard(&to)?;
        let start = Instant::now();
        press(V, SHORTCUT, index);
        let mut problems = vec![];
        let target = to.join(name(&fresh[0]));
        if wait_for(5_000, "", || target.exists().then_some(())).is_err() {
            problems.push("the file did not appear".into());
        }
        paste.since("appeared", start);
        settled(count_before, QUIET_FILES_MS)?;
        aftermath(pid, &before, kind, &mut problems);
        paste.add(problems);
    }
    guard(&to)?;
    tap(W, COMMAND);
    Ok(
        json!({ "copy": copy.json(), "no_selection": none.json(), "paste": paste.json(),
        "conflicts": conflicts }),
    )
}

/// C and then V while ⇧⌘ stays down.
fn held(name: &str, count: usize) -> Outcome<Value> {
    with(name, |subject, peer| {
        let mut tally = Tally::default();
        for index in 0..count {
            let wanted = format!("srly held {} {index:03}", std::process::id());
            subject.fill(&wanted)?;
            subject.select()?;
            peer.drain();
            write(&text("DECOY"));
            let count_before = change_count();
            subject.guard()?;
            hold(SHORTCUT);
            strike(C, SHORTCUT, index);
            let got = peer.next_text(5_000);
            strike(V, SHORTCUT, index + 1);
            release(SHORTCUT);
            let mut problems = vec![];
            tally.judge(got, &wanted, &mut problems);
            settled(count_before, QUIET_MS)?;
            aftermath(subject.pid, &text("DECOY"), "text", &mut problems);
            // The newest item is the one that was just copied.
            if subject.read().unwrap_or_default() != wanted {
                problems.push("something else was pasted".into());
            }
            tally.add(problems);
        }
        Ok(json!({ "held": tally.json() }))
    })
}

/// With the Korean keyboard, and with a syllable that is not finished yet.
fn hangul(name: &str, count: usize) -> Outcome<Value> {
    with(name, |subject, peer| {
        let select = |id: &'static std::ffi::CStr| {
            let (sender, answer) = mpsc::channel();
            dispatch2::DispatchQueue::main().exec_async(move || {
                let _ = sender.send(select_input_source(id));
            });
            answer.recv().map_err(|error| error.to_string())?
        };
        let before = select(c"com.apple.inputmethod.Korean.2SetKorean")?;
        let mut run = || -> Outcome<Value> {
            let [mut copy, mut paste] = [(); 2].map(|()| Tally::default());
            for index in 0..count {
                let wanted = format!("srly hangul {} {index:03} 한글", std::process::id());
                subject.fill(&wanted)?;
                subject.select()?;
                peer.drain();
                let clipboard = text("DECOY");
                shortcut(subject, C, SHORTCUT, &clipboard, index)?;
                let mut problems = vec![];
                copy.judge(peer.next_text(5_000), &wanted, &mut problems);
                sleep(Duration::from_millis(QUIET_MS));
                aftermath(subject.pid, &clipboard, "text", &mut problems);
                copy.add(problems);

                let pasted = format!("srly pasted {index:03}");
                peer.send_text(&pasted)?;
                subject.clear()?;
                subject.guard()?;
                // 한, which could still become 하 and another syllable.
                for key in [G, K, S] {
                    type_like_a_person(key);
                }
                sleep(Duration::from_millis(100));
                write(&clipboard);
                let count_before = change_count();
                press(V, SHORTCUT, index);
                settled(count_before, QUIET_MS)?;
                let mut problems = vec![];
                aftermath(subject.pid, &clipboard, "text", &mut problems);
                let got = subject.read().unwrap_or_default();
                if got != format!("한{pasted}") {
                    problems.push(format!(
                        "{} characters are in the field",
                        got.chars().count()
                    ));
                }
                paste.add(problems);
            }
            Ok(json!({ "copy": copy.json(), "paste_while_composing": paste.json() }))
        };
        let result = run();
        // Back to the one that the user had.
        let _ = std::ffi::CString::new(before).map(|id| select(Box::leak(id.into_boxed_c_str())));
        result
    })
}

/// Opens the quick panel, and pastes the newest item with Return.
fn panel(name: &str, count: usize) -> Outcome<Value> {
    with(name, |subject, peer| {
        let [mut paste, mut cancel] = [(); 2].map(|()| Tally::default());
        for index in 0..count {
            let wanted = format!("srly panel {} {index:03}", std::process::id());
            peer.send_text(&wanted)?;
            subject.clear()?;
            let clipboard = text("DECOY");
            write(&clipboard);
            subject.guard()?;
            press(SPACE, SHORTCUT, index);
            // It is there as soon as the keys go to it instead of the app.
            sleep(Duration::from_millis(400));
            let count_before = change_count();
            tap(RETURN, 0);
            settled(count_before, QUIET_MS)?;
            let mut problems = vec![];
            aftermath(subject.pid, &clipboard, "text", &mut problems);
            if subject.read().unwrap_or_default() != wanted {
                problems.push("something else was pasted".into());
            }
            paste.add(problems);

            // Escape gives the focus back, so the next key goes to the app again.
            subject.clear()?;
            press(SPACE, SHORTCUT, index);
            sleep(Duration::from_millis(400));
            tap(ESCAPE, 0);
            sleep(Duration::from_millis(300));
            write(&text("srly typed"));
            subject.key(V, COMMAND)?;
            sleep(Duration::from_millis(200));
            let got = subject.read().unwrap_or_default();
            let is_back = got == "srly typed";
            cancel.add(if is_back {
                vec![]
            } else {
                vec!["the focus is not back".into()]
            });
        }
        Ok(json!({ "paste": paste.json(), "cancel": cancel.json() }))
    })
}

/// The page writes into its title what it was given.
fn image(name: &str, count: usize) -> Outcome<Value> {
    let body = format!(
        "<div id=t contenteditable style='min-height:300px'></div><script>\
         onpaste=async e=>{{e.preventDefault();const f=[...e.clipboardData.files][0];\
         const s=f?(await createImageBitmap(f)).width:'none';n=(self.n||0)+1;\
         document.title=`{TITLE} ${{n}} ${{s}}`}}</script>"
    );
    let mut peer = Peer::start()?;
    let subject = Subject::open_with(name, &page("image.html", &body)?)?;
    let mut run = || -> Outcome<Value> {
        let mut tally = Tally::default();
        for index in 0..count {
            peer.send_file(&picture("png", 256)?)?;
            let clipboard = text("DECOY");
            write(&clipboard);
            let count_before = change_count();
            subject.guard()?;
            press(V, SHORTCUT, index);
            let wanted = format!("{TITLE} {} 256", index + 1);
            let is_there = wait_for(5_000, "", || {
                title(subject.pid).contains(&wanted).then_some(())
            });
            settled(count_before, QUIET_MS)?;
            let mut problems = vec![];
            if is_there.is_err() {
                problems.push("the picture did not arrive".into());
            }
            aftermath(subject.pid, &clipboard, "text", &mut problems);
            tally.add(problems);
        }
        Ok(json!({ "paste": tally.json() }))
    };
    let result = run();
    subject.close();
    result
}

/// Nothing may be sent from an app that keeps its keys.
fn yielding(name: &str, count: usize) -> Outcome<Value> {
    with(name, |subject, peer| {
        let mut tally = Tally::default();
        for index in 0..count {
            subject.fill(&format!("srly yield {index:03}"))?;
            subject.select()?;
            peer.drain();
            // Right after the app came to the front, too.
            if index % 2 == 0 {
                open(&["-b", FINDER])?;
                wait_for(3_000, "Finder", || (front().bundle == FINDER).then_some(()))?;
                activate(subject.pid)?;
            }
            shortcut(subject, C, SHORTCUT, &text("DECOY"), index)?;
            sleep(Duration::from_millis(NOTHING_MS));
            let sent = peer.got_something();
            tally.add(if sent {
                vec!["it was sent".into()]
            } else {
                vec![]
            });
        }
        Ok(json!({ "kept": tally.json() }))
    })
}

fn activate(pid: i32) -> Outcome {
    use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
    let app = NSRunningApplication::runningApplicationWithProcessIdentifier(pid);
    let app = app.ok_or("the app is gone")?;
    app.activateWithOptions(NSApplicationActivationOptions::empty());
    wait_for(3_000, "the app in front", || {
        (front().pid == pid).then_some(())
    })
}

/// The page marks its copy like a password manager does. The person has to be asked first.
fn private(count: usize) -> Outcome<Value> {
    let peer = Peer::start()?;
    let mut tally = Tally::default();
    for index in 0..count {
        peer.drain();
        // Automatic sharing has to be on: that is the way in which a password would leave.
        write(&one(vec![
            (TEXT, format!("srly secret {index:03}").into()),
            (CONCEALED, vec![]),
        ]));
        sleep(Duration::from_millis(NOTHING_MS));
        let sent = peer.got_something();
        tally.add(if sent {
            vec!["it was sent".into()]
        } else {
            vec![]
        });
    }
    Ok(json!({ "kept": tally.json() }))
}

/// Everything that is copied goes out, but not what Sharely itself puts back.
fn automatic(count: usize) -> Outcome<Value> {
    let peer = Peer::start()?;
    let mut tally = Tally::default();
    for index in 0..count {
        check_user()?;
        let wanted = format!("srly automatic {} {index:03}", std::process::id());
        peer.drain();
        let start = Instant::now();
        write(&text(&wanted));
        let mut problems = vec![];
        tally.judge(peer.next_text(5_000), &wanted, &mut problems);
        tally.since("arrived", start);
        tally.add(problems);
    }
    Ok(json!({ "sent": tally.json() }))
}

/// A real password field: nothing may be read from it.
fn password(count: usize) -> Outcome<Value> {
    let mut peer = Peer::start()?;
    let field = "<input id=t type=password value=test-only autofocus>";
    let subject = Subject::open_with("safari", &page("password.html", field)?)?;
    let mut run = || -> Outcome<Value> {
        wait_for(10_000, "the password field", || {
            if subrole(subject.pid) == "AXSecureTextField" {
                return Some(());
            }
            // The address bar may have the focus instead.
            tap(TAB, 0);
            sleep(Duration::from_millis(400));
            None
        })?;
        let [mut copy, mut paste] = [(); 2].map(|()| Tally::default());
        for index in 0..count {
            subject.select()?;
            peer.drain();
            let clipboard = text("DECOY");
            shortcut(&subject, C, SHORTCUT, &clipboard, index)?;
            sleep(Duration::from_millis(NOTHING_MS));
            let mut problems = vec![];
            if peer.got_something() {
                problems.push("something was sent".into());
            }
            aftermath(subject.pid, &clipboard, "text", &mut problems);
            copy.add(problems);

            // As long as what is pasted: dots are all that can be seen.
            let wanted = "s".repeat(12 + index % 5);
            peer.send_text(&wanted)?;
            subject.select()?;
            write(&clipboard);
            let count_before = change_count();
            subject.guard()?;
            press(V, SHORTCUT, index);
            settled(count_before, QUIET_MS)?;
            let mut problems = vec![];
            aftermath(subject.pid, &clipboard, "text", &mut problems);
            if characters(subject.pid) != Some(wanted.len() as i64) {
                problems.push("the field has another length".into());
            }
            paste.add(problems);
        }
        Ok(json!({ "secure_input": is_input_secure(), "copy": copy.json(), "paste": paste.json() }))
    };
    let result = run();
    subject.close();
    result
}

/// Content that a real app has put on the clipboard, with all its types.
fn originals(name: &str, count: usize) -> Outcome<Value> {
    with(name, |subject, peer| {
        let mut tally = Tally::default();
        let mut types = 0;
        for index in 0..count {
            let wanted = format!("srly original {} {index:03}", std::process::id());
            subject.fill(&wanted)?;
            subject.read()?;
            let before = snapshot();
            types = types.max(before.iter().map(Vec::len).sum());
            peer.drain();
            subject.guard()?;
            press(C, SHORTCUT, index);
            let mut problems = vec![];
            tally.judge(peer.next_text(5_000), &wanted, &mut problems);
            sleep(Duration::from_millis(QUIET_MS));
            aftermath(subject.pid, &before, "content", &mut problems);
            tally.add(problems);
        }
        Ok(json!({ "copy": tally.json(), "types": types }))
    })
}
