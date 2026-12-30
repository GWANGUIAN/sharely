//! Copy and paste shortcuts on one window thread. Events never carry clipboard content.

use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
use std::sync::{Arc, mpsc};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use windows_sys::Win32::Foundation::{
    ERROR_HOTKEY_ALREADY_REGISTERED, GetLastError, HWND, LPARAM, LRESULT, WPARAM,
};
use windows_sys::Win32::System::DataExchange::{
    AddClipboardFormatListener, GetClipboardOwner, GetOpenClipboardWindow,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
use windows_sys::Win32::UI::Input::{
    GetRawInputData, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RID_INPUT, RIDEV_INPUTSINK,
    RIDEV_REMOVE, RegisterRawInputDevices,
};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

use crate::clipboard::*;
use crate::keys::{self, Chord, ENGINE_TAG, Held, Invalid, Shortcut};
use crate::process::{Target, pid_of};

const WM_COMMANDS: u32 = WM_APP + 1;
const WM_HOOKED: u32 = WM_APP + 2;
const COPY: usize = 0;
const PASTE: usize = 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Register,
    Hook,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub copy: Shortcut,
    pub paste: Shortcut,
    pub yield_to: Vec<String>,
    pub mode: Mode,
    /// How long an app may take to answer the copy key.
    pub copy_timeout_ms: u64,
    pub paste_timeout_ms: u64,
    /// Send the paste key once no program has opened the clipboard for this long.
    pub quiet_ms: u64,
    /// Restore after no app has read the clipboard for this long.
    pub settle_ms: u64,
    /// Ctrl+Insert in terminals, because Ctrl+C interrupts programs there.
    pub terminal_insert_keys: bool,
    /// Promise file lists instead of writing them at once.
    pub promise_files: bool,
    pub hide_restored_from_history: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            copy: Shortcut::ctrl_shift(VK_C),
            paste: Shortcut::ctrl_shift(VK_V),
            yield_to: vec![],
            mode: Mode::Register,
            copy_timeout_ms: 500,
            paste_timeout_ms: 2000,
            quiet_ms: 30,
            settle_ms: 80,
            terminal_insert_keys: true,
            promise_files: false,
            hide_restored_from_history: true,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum Command {
    Bind {
        copy: Shortcut,
        paste: Shortcut,
    },
    Configure {
        config: Config,
    },
    SetSlotText {
        text: String,
    },
    SetSlotFromClipboard,
    PasteInto {
        window: isize,
    },
    /// Texts the test runner expects. Reports say which one was read, never what was read.
    Expect {
        texts: Vec<String>,
    },
    Quit,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum Event {
    Ready {
        bound: bool,
        error: Option<BindError>,
    },
    Bound {
        copy: Shortcut,
        paste: Shortcut,
    },
    BindFailed {
        error: BindError,
    },
    Configured,
    Yielding {
        exe: String,
        on: bool,
    },
    SlotSet {
        kind: Option<&'static str>,
        bytes: usize,
    },
    Copy(CopyReport),
    Paste(PasteReport),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Which {
    Copy,
    Paste,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "reason", rename_all = "snake_case")]
pub enum BindError {
    Invalid { which: Which, why: Invalid },
    AlreadyUsed { which: Which },
    System { which: Which, code: u32 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CopyResult {
    Copied,
    NoSelection,
    EmptySelectionLine,
    Private,
    Elevated,
    ClipboardBusy,
    UnsupportedContent,
}

#[derive(Clone, Debug, Serialize)]
pub struct CopyReport {
    pub result: CopyResult,
    pub target: Target,
    pub kind: Option<&'static str>,
    pub bytes: usize,
    pub exact: Option<usize>,
    pub contains: Vec<usize>,
    /// From the shortcut until the content was read.
    pub read_ms: Option<f64>,
    pub total_ms: f64,
    pub backup_ms: f64,
    pub restored: bool,
    pub not_restorable: Vec<String>,
    /// The clipboard owner belongs to the app in front.
    pub owner_matches: Option<bool>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PasteResult {
    Pasted,
    /// Another program had read the content before the key, so the paste was not observable.
    Unconfirmed,
    NothingToPaste,
    NotRead,
    Elevated,
    ClipboardBusy,
}

#[derive(Clone, Debug, Serialize)]
pub struct PasteReport {
    pub result: PasteResult,
    pub target: Target,
    pub read_ms: Option<f64>,
    pub total_ms: f64,
    pub restored: bool,
    pub not_restorable: Vec<String>,
    pub reads: usize,
    /// Reads by watchers before the paste key. Those formats cannot be observed again.
    pub early_reads: usize,
    pub retried: bool,
    /// Longest pause between two reads. Restoring earlier than this would break the paste.
    pub longest_gap_ms: f64,
    pub read_by_target: bool,
    pub readers: Vec<String>,
    /// Who opened the clipboard and when, in ms after the shortcut. 0 is the paste key.
    pub trace: Vec<(String, f64)>,
}

type Sink = Box<dyn Fn(Event)>;

enum Action {
    Hotkey(usize, Instant),
    Command(Command),
}

struct Read {
    format: u32,
    at: Instant,
    pid: u32,
}

#[derive(Default)]
struct State {
    window: Cell<isize>,
    config: RefCell<Config>,
    yielding: Cell<bool>,
    held: RefCell<Held>,
    slot: RefCell<Vec<Format>>,
    expected: RefCell<Vec<String>>,
    promised: RefCell<Vec<Format>>,
    reads: RefCell<Vec<Read>>,
    pending: RefCell<VecDeque<Action>>,
    commands: RefCell<Option<mpsc::Receiver<Command>>>,
    sink: RefCell<Option<Sink>>,
}

thread_local! {
    static STATE: State = State::default();
}

/// Sends commands to the engine thread.
#[derive(Clone)]
pub struct Engine {
    window: isize,
    sender: mpsc::Sender<Command>,
}

impl Engine {
    pub fn start(config: Config, sink: impl Fn(Event) + Send + 'static) -> Self {
        let (sender, receiver) = mpsc::channel();
        let (ready, window) = mpsc::channel();
        std::thread::spawn(move || {
            let window = create_window();
            STATE.with(|state| {
                state.window.set(window as isize);
                *state.config.borrow_mut() = config;
                *state.commands.borrow_mut() = Some(receiver);
                *state.sink.borrow_mut() = Some(Box::new(sink));
            });
            let error = apply_bindings();
            emit(Event::Ready {
                bound: error.is_none(),
                error,
            });
            let _ = ready.send(window as isize);
            run();
        });
        Self {
            window: window.recv().unwrap_or_default(),
            sender,
        }
    }

    pub fn send(&self, command: Command) {
        if self.sender.send(command).is_ok() {
            unsafe { PostMessageW(self.window as HWND, WM_COMMANDS, 0, 0) };
        }
    }
}

fn create_window() -> HWND {
    let class = wide("SharelySpikeEngine");
    unsafe {
        let instance = GetModuleHandleW(null());
        let definition = WNDCLASSW {
            lpfnWndProc: Some(window_proc),
            hInstance: instance,
            lpszClassName: class.as_ptr(),
            ..std::mem::zeroed()
        };
        RegisterClassW(&definition);
        let window = CreateWindowExW(
            0,
            class.as_ptr(),
            null(),
            0,
            0,
            0,
            0,
            0,
            HWND_MESSAGE,
            null_mut(),
            instance,
            null(),
        );
        AddClipboardFormatListener(window);
        window
    }
}

fn run() {
    unsafe {
        SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            null_mut(),
            Some(on_foreground),
            0,
            0,
            WINEVENT_OUTOFCONTEXT,
        );
    }
    update_yielding(&Target::foreground().exe);
    let mut message = unsafe { std::mem::zeroed::<MSG>() };
    loop {
        while let Some(action) = STATE.with(|state| state.pending.borrow_mut().pop_front()) {
            match action {
                Action::Hotkey(COPY, at) => emit(Event::Copy(copy(at))),
                Action::Hotkey(_, at) => emit(Event::Paste(paste(at, Target::foreground()))),
                Action::Command(Command::Quit) => {
                    unregister();
                    return;
                }
                Action::Command(command) => handle(command),
            }
        }
        if unsafe { GetMessageW(&mut message, null_mut(), 0, 0) } <= 0 {
            return;
        }
        unsafe { DispatchMessageW(&message) };
    }
}

fn emit(event: Event) {
    STATE.with(|state| {
        if let Some(sink) = state.sink.borrow().as_ref() {
            sink(event);
        }
    });
}

fn config() -> Config {
    STATE.with(|state| state.config.borrow().clone())
}

fn window() -> HWND {
    STATE.with(|state| state.window.get()) as HWND
}

unsafe extern "system" fn window_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    let push = |action| STATE.with(|state| state.pending.borrow_mut().push_back(action));
    match message {
        WM_HOTKEY => push(Action::Hotkey(wparam, Instant::now())),
        WM_HOOKED => push(Action::Hotkey(wparam, Instant::now())),
        WM_COMMANDS => STATE.with(|state| {
            if let Some(commands) = state.commands.borrow().as_ref() {
                while let Ok(command) = commands.try_recv() {
                    push(Action::Command(command));
                }
            }
        }),
        WM_INPUT => {
            on_raw_key(lparam);
            return unsafe { DefWindowProcW(hwnd, message, wparam, lparam) };
        }
        WM_RENDERFORMAT => STATE.with(|state| {
            let reader = unsafe { GetOpenClipboardWindow() };
            state.reads.borrow_mut().push(Read {
                format: wparam as u32,
                at: Instant::now(),
                pid: pid_of(reader),
            });
            if let Some(format) = state
                .promised
                .borrow()
                .iter()
                .find(|format| format.id == wparam as u32)
            {
                set_data(format.id, &format.bytes);
            }
        }),
        // Only reached when the app quits in the middle of a paste. The item is not kept.
        WM_RENDERALLFORMATS => {}
        _ => return unsafe { DefWindowProcW(hwnd, message, wparam, lparam) },
    }
    0
}

/// Key order is watched only while a shortcut runs, never in between.
struct Watch;

impl Watch {
    fn start() -> Self {
        STATE.with(|state| *state.held.borrow_mut() = Held::default());
        raw_keyboard(RIDEV_INPUTSINK, window());
        Self
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        pump();
        raw_keyboard(RIDEV_REMOVE, null_mut());
    }
}

fn raw_keyboard(flags: u32, target: HWND) {
    let device = RAWINPUTDEVICE {
        usUsagePage: 1,
        usUsage: 6,
        dwFlags: flags,
        hwndTarget: target,
    };
    unsafe { RegisterRawInputDevices(&device, 1, size_of::<RAWINPUTDEVICE>() as u32) };
}

fn on_raw_key(lparam: LPARAM) {
    let key = unsafe {
        let mut input = std::mem::zeroed::<RAWINPUT>();
        let mut size = size_of::<RAWINPUT>() as u32;
        let header = size_of::<RAWINPUTHEADER>() as u32;
        let read = GetRawInputData(
            lparam as _,
            RID_INPUT,
            (&raw mut input).cast(),
            &mut size,
            header,
        );
        if read == u32::MAX {
            return;
        }
        input.data.keyboard
    };
    let vk = keys::left_or_right(key.VKey, key.MakeCode, key.Flags & 2 != 0);
    let from_engine = key.ExtraInformation as usize == ENGINE_TAG;
    let release = STATE.with(|state| {
        state
            .held
            .borrow_mut()
            .observe(vk, key.Flags & 1 == 0, from_engine)
    });
    if let Some(vk) = release {
        keys::send(&[keys::event(vk, false)]);
    }
}

/// Key repeat starts after 250 ms at the earliest, so the user's modifiers are back before it.
const CHORD_LIMIT: Duration = Duration::from_millis(100);

fn press(modifier: u16, key: u16, trigger: u16, answered: impl FnMut() -> bool) {
    let chord = Chord::press(modifier, key, trigger);
    wait_until(CHORD_LIMIT, answered);
    STATE.with(|state| chord.finish(&state.held.borrow()));
}

/// How long the content stays when the paste cannot be observed.
const BLIND_WAIT: Duration = Duration::from_secs(1);
/// Apps that answered did so within 50 ms.
const RETRY_AFTER: Duration = Duration::from_millis(150);

/// An idle app that has not read the clipboard could not open it. In Chromium the window can
/// answer while the page is busy with the first key, and a second one would paste twice.
fn may_retry(target: &Target) -> bool {
    if target.class.starts_with("Chrome_WidgetWin") {
        return false;
    }
    let window = target.window as HWND;
    let mut result = 0;
    window == unsafe { GetForegroundWindow() }
        && (0..2).all(|_| unsafe {
            SendMessageTimeoutW(window, WM_NULL, 0, 0, SMTO_ABORTIFHUNG, 50, &mut result) != 0
        })
}

/// After a change, history and other watchers open the clipboard one after another. An app that
/// pastes at that moment cannot open it and silently gives up.
fn wait_for_quiet(quiet: Duration) {
    // The first watcher may take a while to start.
    const FIRST: Duration = Duration::from_millis(80);
    const LIMIT: Duration = Duration::from_millis(250);
    let start = Instant::now();
    let mut last = None;
    while start.elapsed() < LIMIT {
        pump();
        if !unsafe { GetOpenClipboardWindow() }.is_null() {
            last = Some(Instant::now());
        }
        let done = match last {
            Some(last) => last.elapsed() >= quiet,
            None => start.elapsed() >= FIRST.min(quiet * 3),
        };
        if done {
            return;
        }
        std::thread::sleep(Duration::from_micros(500));
    }
}

/// Runs the message loop until `done` or the limit. Clipboard changes wake it up.
fn wait_until(limit: Duration, mut done: impl FnMut() -> bool) -> bool {
    let start = Instant::now();
    loop {
        pump();
        if done() {
            return true;
        }
        let left = limit.saturating_sub(start.elapsed());
        if left.is_zero() {
            return false;
        }
        // The change number can move without a message, so it is also checked every 10 ms.
        let slice = left.min(Duration::from_millis(10)).as_millis().max(1) as u32;
        unsafe {
            MsgWaitForMultipleObjectsEx(0, null(), slice, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
        }
    }
}

fn pump() {
    unsafe {
        let mut message = std::mem::zeroed::<MSG>();
        while PeekMessageW(&mut message, null_mut(), 0, 0, PM_REMOVE) != 0 {
            DispatchMessageW(&message);
        }
    }
}

fn open(limit_ms: u64) -> Option<Open> {
    Open::retry(window(), Duration::from_millis(limit_ms), |slice| {
        wait_until(slice, || false);
    })
}

fn ms(since: Instant) -> f64 {
    (since.elapsed().as_secs_f64() * 10_000.0).round() / 10.0
}

fn restore(backup: &Snapshot) -> bool {
    let Some(clipboard) = open(1000) else {
        return false;
    };
    let mut ok = clipboard.empty();
    for format in &backup.formats {
        ok &= clipboard.write(format.id, &format.bytes);
    }
    if config().hide_restored_from_history && !backup.formats.is_empty() {
        clipboard.exclude_from_history();
    }
    ok
}

fn copy(started: Instant) -> CopyReport {
    let config = config();
    let target = Target::foreground();
    let mut report = CopyReport {
        result: CopyResult::Elevated,
        target,
        kind: None,
        bytes: 0,
        exact: None,
        contains: vec![],
        read_ms: None,
        total_ms: 0.0,
        backup_ms: 0.0,
        restored: true,
        not_restorable: vec![],
        owner_matches: None,
    };
    if !report.target.elevated {
        report.result = copy_from(&config, started, &mut report);
    }
    report.total_ms = ms(started);
    report
}

fn copy_from(config: &Config, started: Instant, report: &mut CopyReport) -> CopyResult {
    let Some(clipboard) = open(500) else {
        return CopyResult::ClipboardBusy;
    };
    let backup = clipboard.snapshot();
    drop(clipboard);
    report.backup_ms = ms(started);
    report.not_restorable = backup.skipped.clone();

    let _watch = Watch::start();
    // Reading promised formats moves the change number, so it is taken after the backup.
    let before = sequence();
    let limit = Duration::from_millis(config.copy_timeout_ms);
    let trigger = config.copy.vk;
    let insert = config.terminal_insert_keys && report.target.is_terminal();
    let key = if insert { VK_INSERT } else { VK_C };
    press(VK_CONTROL, key, trigger, || sequence() != before);

    let mut seen = before;
    let deadline = Instant::now() + limit;
    let content = loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if !wait_until(left, || sequence() != seen) {
            if seen == before {
                return CopyResult::NoSelection;
            }
            report.restored = restore(&backup);
            return CopyResult::UnsupportedContent;
        }
        let Some(clipboard) = open(500) else {
            report.restored = restore(&backup);
            return CopyResult::ClipboardBusy;
        };
        let owner = unsafe { GetClipboardOwner() };
        report.owner_matches = Some(pid_of(owner) == report.target.pid);
        let content = clipboard.snapshot();
        seen = sequence();
        // Some apps empty the clipboard first and fill it in a second step.
        if kind_of(&content).is_some() || is_private(&content) {
            break content;
        }
    };
    report.read_ms = Some(ms(started));
    report.restored = restore(&backup);

    if is_private(&content) {
        return CopyResult::Private;
    }
    if is_from_empty_selection(&content) {
        return CopyResult::EmptySelectionLine;
    }
    report.kind = kind_of(&content);
    let slot = to_slot(content);
    report.bytes = slot.iter().map(|format| format.bytes.len()).sum();
    let text = slot_text(&slot);
    STATE.with(|state| {
        let expected = state.expected.borrow();
        report.exact = expected.iter().position(|expected| *expected == text);
        report.contains = (0..expected.len())
            .filter(|&i| text.contains(&expected[i]))
            .collect();
    });
    STATE.with(|state| *state.slot.borrow_mut() = slot);
    CopyResult::Copied
}

pub fn kind_of(snapshot: &Snapshot) -> Option<&'static str> {
    let has = |id| snapshot.get(id).is_some_and(|bytes| !bytes.is_empty());
    if has(CF_HDROP) {
        Some("files")
    } else if has(CF_UNICODETEXT) {
        Some("text")
    } else if has(register("PNG")) || has(CF_DIB) || has(CF_DIBV5) {
        Some("image")
    } else {
        None
    }
}

/// The formats Sharely would send. Everything else stays on this PC.
fn to_slot(content: Snapshot) -> Vec<Format> {
    let wanted = [
        CF_HDROP,
        CF_UNICODETEXT,
        register("HTML Format"),
        register("PNG"),
        CF_DIB,
        CF_DIBV5,
    ];
    content
        .formats
        .into_iter()
        .filter(|format| wanted.contains(&format.id))
        .collect()
}

/// File lists are compared as sorted paths.
fn slot_text(slot: &[Format]) -> String {
    let find = |id| slot.iter().find(|format| format.id == id);
    if let Some(files) = find(CF_HDROP) {
        let mut paths = decode_files(&files.bytes);
        paths.sort();
        return paths.join("|");
    }
    let text = find(CF_UNICODETEXT)
        .map(|format| decode_text(&format.bytes))
        .unwrap_or_default();
    text.trim_end().to_owned()
}

fn paste(started: Instant, target: Target) -> PasteReport {
    let config = config();
    let mut report = PasteReport {
        result: PasteResult::Elevated,
        target,
        read_ms: None,
        total_ms: 0.0,
        restored: true,
        not_restorable: vec![],
        reads: 0,
        early_reads: 0,
        retried: false,
        longest_gap_ms: 0.0,
        read_by_target: false,
        readers: vec![],
        trace: vec![],
    };
    if !report.target.elevated {
        report.result = paste_into(&config, started, &mut report);
    }
    report.total_ms = ms(started);
    report
}

fn paste_into(config: &Config, started: Instant, report: &mut PasteReport) -> PasteResult {
    let slot = STATE.with(|state| state.slot.borrow().clone());
    if slot.is_empty() {
        return PasteResult::NothingToPaste;
    }
    let Some(clipboard) = open(500) else {
        return PasteResult::ClipboardBusy;
    };
    let backup = clipboard.snapshot();
    report.not_restorable = backup.skipped.clone();
    clipboard.empty();
    STATE.with(|state| {
        state.reads.borrow_mut().clear();
        *state.promised.borrow_mut() = slot.clone();
    });
    let files = slot.iter().any(|format| format.id == CF_HDROP);
    let promise = config.promise_files || !files;
    for format in &slot {
        if promise {
            clipboard.promise(format.id);
        } else {
            clipboard.write(format.id, &format.bytes);
        }
    }
    clipboard.exclude_from_history();
    drop(clipboard);

    let _watch = Watch::start();
    wait_for_quiet(Duration::from_millis(config.quiet_ms));
    let trigger = config.paste.vk;

    let pid = report.target.pid;
    // An unknown reader counts, because some apps open the clipboard without a window.
    // Sampled on its own thread, because the message loop here sleeps between messages.
    let tracing = Arc::new(AtomicBool::new(true));
    let tracer = std::thread::spawn({
        let tracing = Arc::clone(&tracing);
        move || {
            let mut trace = vec![];
            let mut last = 0;
            while tracing.load(Ordering::Relaxed) {
                let holder = unsafe { GetOpenClipboardWindow() };
                let pid = if holder.is_null() { 0 } else { pid_of(holder) };
                if pid != last && pid != 0 {
                    trace.push((pid, ms(started)));
                }
                last = pid;
                std::thread::sleep(Duration::from_micros(300));
            }
            trace
        }
    });
    let key_at = ms(started);
    let early = STATE.with(|state| state.reads.borrow().len());
    let count = || {
        STATE.with(|state| {
            state
                .reads
                .borrow()
                .iter()
                .skip(early)
                .filter(|read| read.pid == pid || read.pid == 0)
                .count()
        })
    };
    // Explorer and clipboard managers read new content at once. A promised format is announced
    // only the first time, so the paste itself can no longer be observed.
    let blind = early > 0 || !promise;
    let (modifier, key) = if config.terminal_insert_keys && report.target.is_terminal() {
        (VK_SHIFT, VK_INSERT)
    } else {
        (VK_CONTROL, VK_V)
    };
    press(modifier, key, trigger, || count() > 0);
    if blind {
        wait_until(BLIND_WAIT, || false);
    } else if !wait_until(RETRY_AFTER, || count() > 0) && may_retry(&report.target) {
        report.retried = true;
        press(modifier, key, trigger, || count() > 0);
    }
    let read = blind
        || wait_until(Duration::from_millis(config.paste_timeout_ms), || {
            count() > 0
        });
    if read {
        loop {
            let seen = count();
            if !wait_until(Duration::from_millis(config.settle_ms), || count() > seen) {
                break;
            }
        }
    }
    STATE.with(|state| {
        let reads = state.reads.borrow();
        report.early_reads = early;
        report.reads = reads.len() - early;
        report.read_by_target = reads.iter().any(|read| read.pid == pid);
        report.read_ms = reads
            .first()
            .map(|read| (read.at.duration_since(started).as_secs_f64() * 10_000.0).round() / 10.0);
        report.longest_gap_ms = reads
            .windows(2)
            .map(|pair| pair[1].at.duration_since(pair[0].at).as_secs_f64() * 1000.0)
            .fold(0.0, f64::max);
        let mut readers: Vec<String> = reads
            .iter()
            .map(|read| match read.pid {
                0 => "unknown".to_owned(),
                pid => crate::process::exe_of(pid),
            })
            .collect();
        readers.sort();
        readers.dedup();
        report.readers = readers;
    });
    tracing.store(false, Ordering::Relaxed);
    report.trace = tracer
        .join()
        .unwrap_or_default()
        .into_iter()
        .map(|(pid, at)| (crate::process::exe_of(pid), at))
        .chain([("KEY".to_owned(), key_at)])
        .chain(STATE.with(|state| {
            let reads = state.reads.borrow();
            reads
                .iter()
                .map(|read| {
                    let at = read.at.duration_since(started).as_secs_f64() * 1000.0;
                    let who = crate::process::exe_of(read.pid);
                    (
                        format!("READ {who} {}", format_name(read.format)),
                        at.round(),
                    )
                })
                .collect::<Vec<_>>()
        }))
        .collect();
    report.restored = restore(&backup);
    STATE.with(|state| state.promised.borrow_mut().clear());
    match (blind, read) {
        (true, _) => PasteResult::Unconfirmed,
        (false, true) => PasteResult::Pasted,
        (false, false) => PasteResult::NotRead,
    }
}

fn handle(command: Command) {
    match command {
        Command::Bind { copy, paste } => match rebind(copy, paste) {
            Ok(()) => emit(Event::Bound { copy, paste }),
            Err(error) => emit(Event::BindFailed { error }),
        },
        Command::Configure { config } => {
            unregister();
            STATE.with(|state| *state.config.borrow_mut() = config);
            STATE.with(|state| state.yielding.set(false));
            match apply_bindings() {
                None => emit(Event::Configured),
                Some(error) => emit(Event::BindFailed { error }),
            }
            update_yielding(&Target::foreground().exe);
        }
        Command::SetSlotText { text } => {
            let slot = vec![Format {
                id: CF_UNICODETEXT,
                bytes: encode_text(&text),
            }];
            set_slot(slot, Some("text"));
        }
        Command::SetSlotFromClipboard => {
            let content = open(500)
                .map(|clipboard| clipboard.snapshot())
                .unwrap_or_default();
            let kind = kind_of(&content);
            set_slot(to_slot(content), kind);
        }
        Command::PasteInto { window } => {
            let started = Instant::now();
            unsafe { SetForegroundWindow(window as HWND) };
            wait_until(Duration::from_millis(500), || unsafe {
                GetForegroundWindow() as isize == window
            });
            emit(Event::Paste(paste(started, Target::foreground())));
        }
        Command::Expect { texts } => STATE.with(|state| *state.expected.borrow_mut() = texts),
        Command::Quit => {}
    }
}

fn set_slot(slot: Vec<Format>, kind: Option<&'static str>) {
    let bytes = slot.iter().map(|format| format.bytes.len()).sum();
    STATE.with(|state| *state.slot.borrow_mut() = slot);
    emit(Event::SlotSet { kind, bytes });
}

fn register_pair(copy: Shortcut, paste: Shortcut) -> Result<(), BindError> {
    for (id, which, shortcut) in [(COPY, Which::Copy, copy), (PASTE, Which::Paste, paste)] {
        let ok = unsafe {
            RegisterHotKey(
                window(),
                id as i32,
                shortcut.modifiers(),
                u32::from(shortcut.vk),
            )
        };
        if ok == 0 {
            let code = unsafe { GetLastError() };
            unregister();
            return Err(if code == ERROR_HOTKEY_ALREADY_REGISTERED {
                BindError::AlreadyUsed { which }
            } else {
                BindError::System { which, code }
            });
        }
    }
    Ok(())
}

fn unregister() {
    HOOK_ON.store(false, Ordering::SeqCst);
    for id in [COPY, PASTE] {
        unsafe { UnregisterHotKey(window(), id as i32) };
    }
}

fn apply_bindings() -> Option<BindError> {
    let config = config();
    if config.mode == Mode::Register {
        return register_pair(config.copy, config.paste).err();
    }
    HOOK_TARGET.store(window() as isize, Ordering::SeqCst);
    HOOK_COPY.store(pack(config.copy), Ordering::SeqCst);
    HOOK_PASTE.store(pack(config.paste), Ordering::SeqCst);
    HOOK_ON.store(true, Ordering::SeqCst);
    start_hook_thread();
    None
}

fn rebind(copy: Shortcut, paste: Shortcut) -> Result<(), BindError> {
    for (which, shortcut) in [(Which::Copy, copy), (Which::Paste, paste)] {
        shortcut
            .validate()
            .map_err(|why| BindError::Invalid { which, why })?;
    }
    if copy == paste {
        return Err(BindError::Invalid {
            which: Which::Paste,
            why: Invalid::SameForBoth,
        });
    }
    // The old pair is released first, because a shortcut may move to the other action.
    unregister();
    let result = register_pair(copy, paste);
    if result.is_ok() {
        STATE.with(|state| {
            let mut config = state.config.borrow_mut();
            config.copy = copy;
            config.paste = paste;
        });
        unregister();
    }
    if !STATE.with(|state| state.yielding.get()) {
        apply_bindings();
    }
    result
}

unsafe extern "system" fn on_foreground(
    _: HWINEVENTHOOK,
    _: u32,
    window: HWND,
    _: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    update_yielding(&crate::process::exe_of(pid_of(window)));
}

/// Releases the shortcuts while an app that needs them is in front.
fn update_yielding(exe: &str) {
    let config = config();
    let on = config
        .yield_to
        .iter()
        .any(|name| name.eq_ignore_ascii_case(exe));
    if STATE.with(|state| state.yielding.replace(on)) == on {
        return;
    }
    if config.mode == Mode::Hook {
        HOOK_ON.store(!on, Ordering::SeqCst);
    } else if on {
        unregister();
    } else {
        apply_bindings();
    }
    emit(Event::Yielding {
        exe: exe.to_owned(),
        on,
    });
}

// The hook runs on its own thread, as the documentation asks, and only posts a message.
static HOOK_TARGET: AtomicIsize = AtomicIsize::new(0);
static HOOK_COPY: AtomicU32 = AtomicU32::new(0);
static HOOK_PASTE: AtomicU32 = AtomicU32::new(0);
static HOOK_ON: AtomicBool = AtomicBool::new(false);
static HOOK_STARTED: AtomicBool = AtomicBool::new(false);
static HOOK_SWALLOWED: AtomicU32 = AtomicU32::new(0);

fn pack(shortcut: Shortcut) -> u32 {
    (shortcut.modifiers() & 0xF) << 16 | u32::from(shortcut.vk)
}

fn start_hook_thread() {
    if HOOK_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| unsafe {
        SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), GetModuleHandleW(null()), 0);
        let mut message = std::mem::zeroed::<MSG>();
        while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {}
    });
}

unsafe extern "system" fn on_key(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    let pass = || unsafe { CallNextHookEx(null_mut(), code, wparam, lparam) };
    if code < 0 {
        return pass();
    }
    let key = unsafe { &*(lparam as *const KBDLLHOOKSTRUCT) };
    if key.dwExtraInfo == ENGINE_TAG {
        return pass();
    }
    let down = matches!(wparam as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
    if !down {
        if HOOK_SWALLOWED
            .compare_exchange(key.vkCode, 0, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
        {
            return 1;
        }
        return pass();
    }
    if !HOOK_ON.load(Ordering::SeqCst) {
        return pass();
    }
    let held = [
        (VK_MENU, MOD_ALT),
        (VK_CONTROL, MOD_CONTROL),
        (VK_SHIFT, MOD_SHIFT),
        (VK_LWIN, MOD_WIN),
        (VK_RWIN, MOD_WIN),
    ]
    .into_iter()
    .filter(|&(vk, _)| keys::is_down(vk))
    .fold(0, |flags, (_, flag)| flags | flag);
    let pressed = held << 16 | key.vkCode;
    for (index, shortcut) in [(COPY, &HOOK_COPY), (PASTE, &HOOK_PASTE)] {
        if shortcut.load(Ordering::SeqCst) == pressed {
            // Auto-repeat is swallowed without starting a second copy.
            if HOOK_SWALLOWED.swap(key.vkCode, Ordering::SeqCst) != key.vkCode {
                let window = HOOK_TARGET.load(Ordering::SeqCst) as HWND;
                unsafe { PostMessageW(window, WM_HOOKED, index, 0) };
            }
            return 1;
        }
    }
    pass()
}
