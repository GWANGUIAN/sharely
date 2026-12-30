//! Shortcuts, the selection of the app in front and the clipboard, on one window thread. The steps
//! and the times are those that S05 has measured: docs/research/windows-hotkeys-result.md.

use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, VecDeque};
use std::ptr::{null, null_mut};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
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

use super::apps::{Target, name_of_window, pid_of};
use super::clipboard::*;
use super::content;
use super::keys::{self, Chord, ENGINE_TAG, Held, Shortcut};
use crate::system::{self, Content, EngineEvent, HotkeyError, SelectionError};

const WM_COMMANDS: u32 = WM_APP + 1;

/// How long an app may take to answer the copy key.
const COPY_LIMIT: Duration = Duration::from_millis(500);
const PASTE_LIMIT: Duration = Duration::from_secs(2);
/// Another program may hold the clipboard for a moment.
const OPEN_LIMIT: Duration = Duration::from_millis(500);
/// The paste key is sent once no program has opened the clipboard for this long.
const QUIET: Duration = Duration::from_millis(30);
/// The clipboard is restored after no app has read it for this long.
const SETTLE: Duration = Duration::from_millis(80);
/// Key repeat starts after 250 ms at the earliest, so the user's modifiers are back before it.
const CHORD_LIMIT: Duration = Duration::from_millis(100);
/// How long the content stays when the paste cannot be observed.
const BLIND_WAIT: Duration = Duration::from_secs(1);
/// Apps that answered did so within 50 ms.
const RETRY_AFTER: Duration = Duration::from_millis(150);

type Reply<Value> = mpsc::Sender<Value>;
type Read = Result<system::Snapshot, SelectionError>;
type Done = Result<(), SelectionError>;

enum Command {
    Register(u32, Shortcut, Reply<Result<(), HotkeyError>>),
    Release(u32),
    ReleaseAll,
    YieldTo(Vec<String>),
    ReadSelection(Reply<Read>),
    ReplaceSelection(Content, Reply<Done>),
    ReadClipboard(Reply<Read>),
    WriteClipboard(Content, Reply<Done>),
    WatchClipboard(bool),
    Quit(Reply<()>),
}

enum Action {
    Hotkey(u32),
    ClipboardChanged,
    Command(Command),
}

struct FormatRead {
    pid: u32,
}

#[derive(Default)]
struct State {
    window: Cell<isize>,
    shortcuts: RefCell<BTreeMap<u32, Shortcut>>,
    /// The key of the last shortcut. The person may still hold it.
    trigger: Cell<u16>,
    yield_to: RefCell<Vec<String>>,
    yielding: Cell<bool>,
    watching: Cell<bool>,
    held: RefCell<Held>,
    promised: RefCell<Vec<Format>>,
    reads: RefCell<Vec<FormatRead>>,
    pending: RefCell<VecDeque<Action>>,
    commands: RefCell<Option<mpsc::Receiver<Command>>>,
}

thread_local! {
    static STATE: State = State::default();
}

/// Sends commands to the engine thread, and waits for its answers.
pub struct Engine {
    window: isize,
    sender: mpsc::Sender<Command>,
}

impl Engine {
    pub fn start(sink: impl Fn(EngineEvent) + Send + 'static) -> Self {
        let (sender, receiver) = mpsc::channel();
        let (ready, window) = mpsc::channel();
        std::thread::spawn(move || {
            let window = create_window();
            STATE.with(|state| {
                state.window.set(window as isize);
                *state.commands.borrow_mut() = Some(receiver);
            });
            let _ = ready.send(window as isize);
            run(&sink);
        });
        Self {
            window: window.recv().unwrap_or_default(),
            sender,
        }
    }

    fn send(&self, command: Command) {
        if self.sender.send(command).is_ok() {
            unsafe { PostMessageW(self.window as HWND, WM_COMMANDS, 0, 0) };
        }
    }

    /// The default is for an engine that has quit.
    fn ask<Value>(&self, command: impl FnOnce(Reply<Value>) -> Command, gone: Value) -> Value {
        let (reply, answer) = mpsc::channel();
        self.send(command(reply));
        answer.recv().unwrap_or(gone)
    }

    pub fn register(&self, id: u32, accelerator: &str) -> Result<(), HotkeyError> {
        let shortcut = Shortcut::parse(accelerator).ok_or(HotkeyError::Unsupported)?;
        self.ask(
            |reply| Command::Register(id, shortcut, reply),
            Err(HotkeyError::Unsupported),
        )
    }

    pub fn release(&self, id: u32) {
        self.send(Command::Release(id));
    }

    pub fn release_all(&self) {
        self.send(Command::ReleaseAll);
    }

    /// Names as in `front_app`.
    pub fn yield_to(&self, apps: Vec<String>) {
        self.send(Command::YieldTo(apps));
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
        self.send(Command::WatchClipboard(on));
    }

    /// Comes back once a paste that is under way has restored the clipboard.
    pub fn quit(&self) {
        self.ask(Command::Quit, ());
    }
}

fn create_window() -> HWND {
    let class = wide("SharelyEngine");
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

fn run(emit: &impl Fn(EngineEvent)) {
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
    let mut message = unsafe { std::mem::zeroed::<MSG>() };
    loop {
        while let Some(action) = STATE.with(|state| state.pending.borrow_mut().pop_front()) {
            match action {
                Action::Hotkey(id) => emit(EngineEvent::Hotkey(id)),
                Action::ClipboardChanged => {
                    if let Some(event) = copied_elsewhere() {
                        emit(event);
                    }
                }
                Action::Command(Command::Quit(reply)) => {
                    release_all();
                    let _ = reply.send(());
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

/// The page that asked may be gone, so nobody has to take an answer.
fn handle(command: Command) {
    match command {
        Command::Register(id, shortcut, reply) => {
            let _ = reply.send(register_shortcut(id, shortcut));
        }
        Command::Release(id) => release(id),
        Command::ReleaseAll => {
            release_all();
            STATE.with(|state| state.watching.set(false));
        }
        Command::YieldTo(apps) => {
            STATE.with(|state| *state.yield_to.borrow_mut() = apps);
            update_yielding(unsafe { GetForegroundWindow() });
        }
        Command::ReadSelection(reply) => {
            let _ = reply.send(read_selection());
        }
        Command::ReplaceSelection(content, reply) => {
            let _ = reply.send(replace_selection(&content));
        }
        Command::ReadClipboard(reply) => {
            let _ = reply.send(read_clipboard());
        }
        Command::WriteClipboard(content, reply) => {
            let _ = reply.send(write_clipboard(&content));
        }
        Command::WatchClipboard(on) => STATE.with(|state| state.watching.set(on)),
        Command::Quit(_) => {}
    }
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
        WM_HOTKEY => {
            let id = wparam as u32;
            STATE.with(|state| {
                if let Some(shortcut) = state.shortcuts.borrow().get(&id) {
                    state.trigger.set(shortcut.vk);
                }
            });
            push(Action::Hotkey(id));
        }
        // Looked at after the work that is under way, which also restores the clipboard.
        WM_CLIPBOARDUPDATE => {
            if STATE.with(|state| state.watching.get()) {
                push(Action::ClipboardChanged);
            }
        }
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
            let pid = pid_of(reader);
            state.reads.borrow_mut().push(FormatRead { pid });
            let promised = state.promised.borrow();
            if let Some(format) = promised.iter().find(|format| format.id == wparam as u32) {
                set_data(format.id, &format.bytes);
            }
        }),
        // Only reached when the app is stopped in the middle of a paste. The item is not kept.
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
    let is_down = key.Flags & 1 == 0;
    let release = STATE.with(|state| state.held.borrow_mut().observe(vk, is_down, from_engine));
    if let Some(vk) = release {
        keys::send(&[keys::event(vk, false)]);
    }
}

fn press(modifier: u16, key: u16, answered: impl FnMut() -> bool) {
    let trigger = STATE.with(|state| state.trigger.get());
    let chord = Chord::press(modifier, key, trigger);
    wait_until(CHORD_LIMIT, answered);
    STATE.with(|state| chord.finish(&state.held.borrow()));
}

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
fn wait_for_quiet() {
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
            Some(last) => last.elapsed() >= QUIET,
            None => start.elapsed() >= FIRST,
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

fn open(limit: Duration) -> Result<Open, SelectionError> {
    let idle = |slice| {
        wait_until(slice, || false);
    };
    Open::retry(window(), limit, idle).ok_or(SelectionError::Timeout)
}

/// What the person had on the clipboard comes back, whatever happened in between.
fn restore(backup: &Snapshot) {
    let Ok(clipboard) = open(Duration::from_secs(1)) else {
        return;
    };
    clipboard.empty();
    for format in &backup.formats {
        clipboard.write(format.id, &format.bytes);
    }
    // It is in the history already, from when the person copied it.
    if !backup.formats.is_empty() {
        clipboard.exclude_from_history();
    }
}

fn read_selection() -> Read {
    let target = Target::foreground();
    if target.is_elevated {
        return Err(SelectionError::Denied);
    }
    let backup = open(OPEN_LIMIT)?.snapshot();
    let _watch = Watch::start();
    // Reading promised formats moves the change number, so it is taken after the backup.
    let before = sequence();
    // Ctrl+C interrupts the running program in a terminal.
    let key = if target.is_terminal() {
        VK_INSERT
    } else {
        VK_C
    };
    press(VK_CONTROL, key, || sequence() != before);
    let copied = wait_for_copy(before);
    // Without a change there is nothing to undo.
    if !matches!(copied, Err(SelectionError::Empty)) {
        restore(&backup);
    }
    let copied = copied?;
    if is_from_empty_selection(&copied) {
        return Err(SelectionError::Empty);
    }
    snapshot_of(&copied)
}

/// Returns only what the app has written since `before`, never what was there already.
fn wait_for_copy(before: u32) -> Result<Snapshot, SelectionError> {
    let mut seen = before;
    let deadline = Instant::now() + COPY_LIMIT;
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if !wait_until(left, || sequence() != seen) {
            let has_changed = seen != before;
            return Err(if has_changed {
                SelectionError::Timeout
            } else {
                SelectionError::Empty
            });
        }
        let clipboard = open(OPEN_LIMIT)?;
        let content = clipboard.snapshot();
        seen = sequence();
        // Some apps empty the clipboard first and fill it in a second step.
        if content::is_filled(&content) || is_private(&content) {
            return Ok(content);
        }
    }
}

fn snapshot_of(formats: &Snapshot) -> Read {
    let content = content::read(formats).ok_or(SelectionError::Empty)?;
    let is_protected = is_private(formats);
    Ok(system::Snapshot {
        content,
        is_protected,
    })
}

fn replace_selection(content: &Content) -> Done {
    let target = Target::foreground();
    if target.is_elevated {
        return Err(SelectionError::Denied);
    }
    let offer = content::offer(content).ok_or(SelectionError::Denied)?;
    let clipboard = open(OPEN_LIMIT)?;
    let backup = clipboard.snapshot();
    clipboard.empty();
    // Nobody announces a read of what is written at once.
    let is_observed = offer.written.is_empty();
    for format in &offer.written {
        clipboard.write(format.id, &format.bytes);
    }
    for format in &offer.promised {
        clipboard.promise(format.id);
    }
    STATE.with(|state| {
        state.reads.borrow_mut().clear();
        *state.promised.borrow_mut() = offer.promised;
    });
    clipboard.exclude_from_history();
    drop(clipboard);

    let is_pasted = paste_into(&target, is_observed);
    restore(&backup);
    STATE.with(|state| state.promised.borrow_mut().clear());
    if is_pasted {
        Ok(())
    } else {
        Err(SelectionError::Timeout)
    }
}

fn paste_into(target: &Target, is_observed: bool) -> bool {
    let _watch = Watch::start();
    wait_for_quiet();
    let early = STATE.with(|state| state.reads.borrow().len());
    // An unknown reader counts, because some apps open the clipboard without a window.
    let is_target = |read: &&FormatRead| read.pid == target.pid || read.pid == 0;
    let count = || {
        STATE.with(|state| {
            state
                .reads
                .borrow()
                .iter()
                .skip(early)
                .filter(is_target)
                .count()
        })
    };
    // Explorer and clipboard managers read new content at once. A promised format is announced
    // only the first time, so the paste itself can no longer be observed.
    let is_blind = early > 0 || !is_observed;
    let (modifier, key) = if target.is_terminal() {
        (VK_SHIFT, VK_INSERT)
    } else {
        (VK_CONTROL, VK_V)
    };
    press(modifier, key, || count() > 0);
    if is_blind {
        wait_until(BLIND_WAIT, || false);
    } else if !wait_until(RETRY_AFTER, || count() > 0) && may_retry(target) {
        press(modifier, key, || count() > 0);
    }
    if !is_blind && !wait_until(PASTE_LIMIT, || count() > 0) {
        return false;
    }
    loop {
        let seen = count();
        if !wait_until(SETTLE, || count() > seen) {
            return true;
        }
    }
}

fn read_clipboard() -> Read {
    let formats = open(OPEN_LIMIT)?.snapshot();
    snapshot_of(&formats)
}

fn write_clipboard(content: &Content) -> Done {
    let offer = content::offer(content).ok_or(SelectionError::Denied)?;
    let clipboard = open(OPEN_LIMIT)?;
    let is_written = clipboard.empty()
        && offer
            .written
            .iter()
            .chain(&offer.promised)
            .all(|format| clipboard.write(format.id, &format.bytes));
    if is_written {
        Ok(())
    } else {
        Err(SelectionError::Denied)
    }
}

/// Nothing for what Sharely itself has put there, and for what is not a text.
fn copied_elsewhere() -> Option<EngineEvent> {
    if !STATE.with(|state| state.watching.get()) {
        return None;
    }
    let clipboard = open(OPEN_LIMIT).ok()?;
    if unsafe { GetClipboardOwner() } == window() {
        return None;
    }
    let formats = clipboard.some(&content::watched_formats());
    drop(clipboard);
    let is_protected = is_private(&formats);
    match content::read(&formats)? {
        Content::Text(text) => Some(EngineEvent::Copied { text, is_protected }),
        _ => None,
    }
}

/// Also while another app has the keys, so that a conflict shows at once.
fn register_shortcut(id: u32, shortcut: Shortcut) -> Result<(), HotkeyError> {
    let is_known = STATE.with(|state| state.shortcuts.borrow().contains_key(&id));
    if is_known || !hold(id, shortcut) {
        return Err(HotkeyError::Taken);
    }
    if STATE.with(|state| state.yielding.get()) {
        let_go(id);
    }
    STATE.with(|state| state.shortcuts.borrow_mut().insert(id, shortcut));
    Ok(())
}

fn release(id: u32) {
    let_go(id);
    STATE.with(|state| state.shortcuts.borrow_mut().remove(&id));
}

fn release_all() {
    let ids: Vec<u32> = STATE.with(|state| state.shortcuts.borrow().keys().copied().collect());
    for id in ids {
        release(id);
    }
}

fn hold(id: u32, shortcut: Shortcut) -> bool {
    let modifiers = shortcut.modifiers | MOD_NOREPEAT;
    unsafe { RegisterHotKey(window(), id as i32, modifiers, u32::from(shortcut.vk)) != 0 }
}

fn let_go(id: u32) {
    unsafe { UnregisterHotKey(window(), id as i32) };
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
    update_yielding(window);
}

/// Releases the shortcuts while an app that keeps its own is in front.
fn update_yielding(front: HWND) {
    let on = STATE.with(|state| {
        let apps = state.yield_to.borrow();
        // Most people have none, and then there is no need to find out the name.
        !apps.is_empty() && name_of_window(front).is_some_and(|name| apps.contains(&name))
    });
    if STATE.with(|state| state.yielding.replace(on)) == on {
        return;
    }
    let shortcuts = STATE.with(|state| state.shortcuts.borrow().clone());
    for (id, shortcut) in shortcuts {
        if on {
            let_go(id);
        } else {
            // Another program may have taken it in the meantime. The next change tries again.
            hold(id, shortcut);
        }
    }
}
