//! Shortcuts, the selection of the app in front and the clipboard. The steps and the times are those
//! that were measured first: docs/research/macos-hotkeys-result.md.

use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

use objc2::MainThreadMarker;
use objc2_foundation::{NSDate, NSRunLoop};

use super::apps::Target;
use super::keys::{self, Shortcut};
use super::layout::{self, Letter};
use super::main_thread::on_main;
use super::pasteboard::{self as pb, Snapshot};
use super::{access, content, hotkeys};
use crate::system::{self, Content, EngineEvent, HotkeyError, SelectionError};

/// How long an app may take to answer the copy key.
const COPY_LIMIT: Duration = Duration::from_millis(500);
const PASTE_LIMIT: Duration = Duration::from_secs(2);
/// The change number has no notification, so it is asked this often during a copy.
const POLL: Duration = Duration::from_millis(1);
/// The announced types must stay the same this long, because apps add them one by one.
const TYPES_STABLE: Duration = Duration::from_millis(8);
/// The clipboard is restored after no app has read it for this long.
const READS_DONE: Duration = Duration::from_millis(80);
/// The paste cannot be seen when another program has read the content first.
const BLIND_WAIT: Duration = Duration::from_secs(1);
/// How soon a text that the person has copied is noticed.
const WATCH: Duration = Duration::from_millis(250);

type Reply<Value> = mpsc::Sender<Value>;
type Read = Result<system::Snapshot, SelectionError>;
type Done = Result<(), SelectionError>;

enum Command {
    ReadSelection(Reply<Read>),
    ReplaceSelection(Content, Reply<Done>),
    ReadClipboard(Reply<Read>),
    WriteClipboard(Content, Reply<Done>),
    WatchClipboard(bool),
    Quit(Reply<()>),
}

/// Sends commands to the engine thread, and waits for its answers.
pub struct Engine {
    sender: mpsc::Sender<Command>,
}

impl Engine {
    /// On the main thread, which also hears the shortcuts.
    pub fn start(sink: impl Fn(EngineEvent) + Send + Sync + Clone + 'static) -> Self {
        let on_press = sink.clone();
        on_main(move |marker| {
            hotkeys::listen(marker, on_press);
        });
        let (sender, receiver) = mpsc::channel();
        std::thread::spawn(move || run(&receiver, &sink));
        Self { sender }
    }

    /// The default is for an engine that has quit.
    fn ask<Value>(&self, command: impl FnOnce(Reply<Value>) -> Command, gone: Value) -> Value {
        let (reply, answer) = mpsc::channel();
        let _ = self.sender.send(command(reply)); // Then nobody answers either.
        answer.recv().unwrap_or(gone)
    }

    /// With `holds`, the events also tell what happens until the keys are released.
    pub fn register(&self, id: u32, accelerator: &str, holds: bool) -> Result<(), HotkeyError> {
        let shortcut = Shortcut::parse(accelerator).ok_or(HotkeyError::Unsupported)?;
        on_main(move |marker| hotkeys::register(marker, id, shortcut, holds))
            .unwrap_or(Err(HotkeyError::Unsupported))
    }

    pub fn release(&self, id: u32) {
        on_main(move |marker| hotkeys::release(marker, id));
    }

    /// Also ends watching the clipboard.
    pub fn release_all(&self) {
        on_main(hotkeys::release_all);
        self.watch_clipboard(false);
    }

    /// Names as in `front_app`.
    pub fn yield_to(&self, apps: Vec<String>) {
        on_main(move |marker| hotkeys::yield_to(marker, apps));
    }

    pub fn read_selection(&self) -> Read {
        self.ask(Command::ReadSelection, Err(SelectionError::Timeout))
    }

    pub fn replace_selection(&self, content: Content) -> Done {
        self.ask(
            |reply| Command::ReplaceSelection(content, reply),
            Err(SelectionError::Timeout),
        )
    }

    pub fn read_clipboard(&self) -> Read {
        self.ask(Command::ReadClipboard, Err(SelectionError::Timeout))
    }

    pub fn write_clipboard(&self, content: Content) -> Done {
        self.ask(
            |reply| Command::WriteClipboard(content, reply),
            Err(SelectionError::Timeout),
        )
    }

    pub fn watch_clipboard(&self, on: bool) {
        let _ = self.sender.send(Command::WatchClipboard(on));
    }

    /// Comes back once a paste that is under way has restored the clipboard.
    pub fn quit(&self) {
        on_main(hotkeys::release_all);
        let (reply, answer) = mpsc::channel();
        if self.sender.send(Command::Quit(reply)).is_err() {
            return;
        }
        let start = Instant::now();
        while start.elapsed() < PASTE_LIMIT + BLIND_WAIT
            && answer.recv_timeout(POLL) == Err(RecvTimeoutError::Timeout)
        {
            // Apps get the content of a paste from the main thread, which is this one.
            if MainThreadMarker::new().is_some() {
                let soon = NSDate::dateWithTimeIntervalSinceNow(0.01);
                NSRunLoop::currentRunLoop().runUntilDate(&soon);
            }
        }
    }
}

/// Looks for copies of the person, and knows those of Sharely.
struct Clipboard {
    is_watching: bool,
    seen: isize,
}

impl Clipboard {
    /// What Sharely has written itself is nothing new.
    fn own(&mut self, count: Option<isize>) {
        if let Some(count) = count {
            self.seen = count;
        }
    }

    fn copied(&mut self) -> Option<EngineEvent> {
        let count = pb::change_count();
        if !self.is_watching || std::mem::replace(&mut self.seen, count) == count {
            return None;
        }
        let is_text = pb::types().iter().any(|kind| kind == pb::TEXT);
        if !is_text || access::is_clipboard_blocked() {
            return None;
        }
        let snapshot = pb::snapshot()?;
        let is_protected = snapshot.is_private();
        match content::read(&snapshot)? {
            Content::Text(text) => Some(EngineEvent::Copied { text, is_protected }),
            _ => None,
        }
    }

    /// What the person had comes back, unless there is something newer in the meantime.
    fn restore(&mut self, backup: &Snapshot, expected: isize) {
        if pb::change_count() == expected {
            self.own(pb::restore(backup));
        }
    }
}

fn run(commands: &mpsc::Receiver<Command>, emit: &impl Fn(EngineEvent)) {
    let mut clipboard = Clipboard {
        is_watching: false,
        seen: pb::change_count(),
    };
    loop {
        let command = if clipboard.is_watching {
            commands.recv_timeout(WATCH)
        } else {
            commands.recv().map_err(RecvTimeoutError::from)
        };
        // Before the command, because that may write something itself.
        if let Some(event) = clipboard.copied() {
            emit(event);
        }
        // The page that asked may be gone, so nobody has to take an answer.
        match command {
            Ok(Command::ReadSelection(reply)) => {
                let _ = reply.send(read_selection(&mut clipboard));
            }
            Ok(Command::ReplaceSelection(content, reply)) => {
                let _ = reply.send(replace_selection(&mut clipboard, &content));
            }
            Ok(Command::ReadClipboard(reply)) => {
                let _ = reply.send(read_clipboard());
            }
            Ok(Command::WriteClipboard(content, reply)) => {
                let _ = reply.send(write_clipboard(&mut clipboard, &content));
            }
            Ok(Command::WatchClipboard(on)) => {
                clipboard.is_watching = on;
                clipboard.seen = pb::change_count();
            }
            Ok(Command::Quit(reply)) => {
                let _ = reply.send(());
                return;
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

fn wait_until(limit: Duration, mut done: impl FnMut() -> bool) -> bool {
    let start = Instant::now();
    loop {
        if done() {
            return true;
        }
        if start.elapsed() >= limit {
            return false;
        }
        std::thread::sleep(POLL);
    }
}

/// The app in front, if everything that a shortcut needs is allowed.
fn target() -> Result<Target, SelectionError> {
    let target = Target::foreground().ok_or(SelectionError::Denied)?;
    if !access::may_control(&target.bundle) {
        return Err(SelectionError::NotAllowed);
    }
    if access::is_clipboard_blocked() {
        return Err(SelectionError::ClipboardBlocked);
    }
    Ok(target)
}

fn snapshot() -> Result<Snapshot, SelectionError> {
    pb::snapshot().ok_or(SelectionError::ClipboardBlocked)
}

fn read_selection(clipboard: &mut Clipboard) -> Read {
    let target = target()?;
    let key = layout::key_for(Letter::C);
    let backup = snapshot()?;
    let before = pb::change_count();
    keys::press_command(key, target.pid);
    if !wait_until(COPY_LIMIT, || pb::change_count() != before) {
        return Err(SelectionError::Empty);
    }
    let (copied, count) = wait_for_copy();
    clipboard.restore(&backup, count);
    let copied = copied?;
    if content::is_from_empty_selection(&copied) {
        return Err(SelectionError::Empty);
    }
    snapshot_of(&copied)
}

/// The number changes when the app empties the clipboard, before there is anything on it. Also
/// returns the number that belongs to the content.
fn wait_for_copy() -> (Result<Snapshot, SelectionError>, isize) {
    let look = || (pb::change_count(), pb::types());
    let start = Instant::now();
    let mut seen = look();
    let mut seen_at = Instant::now();
    loop {
        let now = look();
        if now != seen {
            seen = now;
            seen_at = Instant::now();
        }
        if !seen.1.is_empty() && seen_at.elapsed() >= TYPES_STABLE {
            let copied = snapshot();
            if copied.is_err() || look() == seen {
                return (copied, seen.0);
            }
        }
        if start.elapsed() >= COPY_LIMIT {
            return (Err(SelectionError::Timeout), seen.0);
        }
        std::thread::sleep(POLL);
    }
}

fn snapshot_of(types: &Snapshot) -> Read {
    Ok(system::Snapshot {
        content: content::read(types).ok_or(SelectionError::Empty)?,
        is_protected: types.is_private(),
    })
}

fn replace_selection(clipboard: &mut Clipboard, content: &Content) -> Done {
    let offer = content::offer(content).ok_or(SelectionError::Denied)?;
    let target = target()?;
    let key = layout::key_for(Letter::V);
    let backup = snapshot()?;
    let Some(count) = pb::promise(offer) else {
        clipboard.own(pb::restore(&backup));
        return Err(SelectionError::Denied);
    };
    let is_pasted = paste_into(&target, key);
    clipboard.restore(&backup, count);
    pb::forget_promise();
    if is_pasted {
        Ok(())
    } else {
        Err(SelectionError::Timeout)
    }
}

fn paste_into(target: &Target, key: u16) -> bool {
    // Clipboard histories read new content at once. Each type is only asked for the first time.
    let early = pb::reads();
    keys::press_command(key, target.pid);
    let start = Instant::now();
    let limit = if early > 0 { BLIND_WAIT } else { PASTE_LIMIT };
    if !wait_until(limit, || pb::reads() > early) {
        return early > 0;
    }
    loop {
        let seen = pb::reads();
        if !wait_until(READS_DONE, || pb::reads() > seen) {
            break;
        }
    }
    if early > 0 {
        std::thread::sleep(BLIND_WAIT.saturating_sub(start.elapsed()));
    }
    true
}

fn read_clipboard() -> Read {
    if access::is_clipboard_blocked() {
        return Err(SelectionError::ClipboardBlocked);
    }
    snapshot_of(&snapshot()?)
}

fn write_clipboard(clipboard: &mut Clipboard, content: &Content) -> Done {
    let offer = content::offer(content).ok_or(SelectionError::Denied)?;
    let count = pb::write(&offer).ok_or(SelectionError::Denied)?;
    clipboard.own(Some(count));
    Ok(())
}
