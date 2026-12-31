//! Shortcuts of the whole system. They need no permission. Everything happens on the main thread.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::ffi::c_void;
use std::ptr::{NonNull, null_mut};
use std::sync::OnceLock;

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_app_kit::{
    NSRunningApplication, NSWorkspace, NSWorkspaceApplicationKey,
    NSWorkspaceDidActivateApplicationNotification,
};
use objc2_foundation::{NSNotification, NSTimer};

use super::apps::name_of;
use super::ffi::*;
use super::keys::{self, Shortcut};
use crate::system::guards::{Guard, GuardKey, guards_of};
use crate::system::{Arrow, EngineEvent, HotkeyError};

type Sink = Box<dyn Fn(EngineEvent) + Send + Sync>;
static SINK: OnceLock<Sink> = OnceLock::new();

const KEYBOARD: u32 = u32::from_be_bytes(*b"keyb");
const PRESSED: u32 = 5;
const RELEASED: u32 = 6;

/// The system announces the release of a shortcut, but not which of its keys is up. So the keys are
/// looked at this often, in seconds, while a shortcut is held.
const HOLD_CHECK: f64 = 0.03;

struct Entry {
    shortcut: Shortcut,
    /// Nothing while an app that keeps its own shortcuts is in front.
    handle: Option<Ref>,
    is_down: bool,
    /// The page wants to know what happens until it is released.
    holds: bool,
}

/// A shortcut whose keys are still down.
struct Hold {
    id: u32,
    key: u16,
    /// The program in front when it was pressed. Nothing for Sharely itself.
    origin: Option<i32>,
    guards: Vec<(Guard, Option<Ref>)>,
    /// The system says which keys are down. Otherwise only its announcement counts.
    is_readable: bool,
    /// It was released, but an arrow is still down and would move the cursor.
    is_over: bool,
    timer: Retained<NSTimer>,
}

impl Drop for Hold {
    fn drop(&mut self) {
        self.timer.invalidate();
        for (_, handle) in &mut self.guards {
            let_go(handle);
        }
    }
}

#[derive(Default)]
struct State {
    entries: BTreeMap<u32, Entry>,
    hold: Option<Hold>,
    yield_to: Vec<String>,
    is_yielding: bool,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
}

fn emit(event: EngineEvent) {
    if let Some(sink) = SINK.get() {
        sink(event);
    }
}

/// Once per program.
pub fn listen(_: MainThreadMarker, sink: impl Fn(EngineEvent) + Send + Sync + 'static) {
    if SINK.set(Box::new(sink)).is_err() {
        return;
    }
    let kinds = [PRESSED, RELEASED].map(|kind| EventTypeSpec {
        class: KEYBOARD,
        kind,
    });
    unsafe {
        InstallEventHandler(
            GetApplicationEventTarget(),
            on_event,
            kinds.len(),
            kinds.as_ptr(),
            null_mut(),
            null_mut(),
        )
    };
    let on_front = RcBlock::new(|notification: NonNull<NSNotification>| {
        let info = unsafe { notification.as_ref() }.userInfo();
        let app = info
            .and_then(|info| info.objectForKey(unsafe { NSWorkspaceApplicationKey }))
            .and_then(|app| app.downcast::<NSRunningApplication>().ok());
        update_yielding(app.as_deref());
        if let Some(app) = app {
            on_front_app(app.processIdentifier());
        }
    });
    let observer = unsafe {
        NSWorkspace::sharedWorkspace()
            .notificationCenter()
            .addObserverForName_object_queue_usingBlock(
                Some(NSWorkspaceDidActivateApplicationNotification),
                None,
                None,
                &on_front,
            )
    };
    std::mem::forget(observer); // Until the program ends.
}

extern "C" fn on_event(_: Ref, event: Ref, _: *mut c_void) -> i32 {
    let mut id = EventHotKeyID::default();
    let kind = unsafe {
        GetEventParameter(
            event,
            u32::from_be_bytes(*b"----"),
            u32::from_be_bytes(*b"hkid"),
            null_mut(),
            size_of::<EventHotKeyID>(),
            null_mut(),
            (&raw mut id).cast(),
        );
        GetEventKind(event)
    };
    let id = id.id;
    // A key that is held comes again and again.
    let known = STATE.with_borrow_mut(|state| {
        let entry = state.entries.get_mut(&id)?;
        let was_down = std::mem::replace(&mut entry.is_down, kind == PRESSED);
        let is_new = kind == PRESSED && !was_down;
        Some((is_new, entry.holds.then_some(entry.shortcut)))
    });
    match known {
        Some((true, held)) => {
            // If it is not over yet, only a modifier was up for a moment.
            check_hold(true);
            if !is_holding(id) {
                emit(EngineEvent::Hotkey(id));
                if let Some(shortcut) = held {
                    begin_hold(id, shortcut);
                }
            }
        }
        Some((false, _)) => {}
        None if kind == PRESSED => {
            if let Some(event) = arrow_of(id) {
                emit(event);
            }
        }
        None => {}
    }
    if kind == RELEASED {
        check_hold(is_trigger(id));
    }
    0
}

/// From now on the app in front gets neither the arrows nor the shortcut, until it is released.
fn begin_hold(id: u32, shortcut: Shortcut) {
    // Its last arrow may still be down.
    STATE.with_borrow_mut(|state| state.hold = None);
    let front = NSWorkspace::sharedWorkspace()
        .frontmostApplication()
        .map(|app| app.processIdentifier());
    let own = std::process::id() as i32;
    let on_timer = RcBlock::new(|_: NonNull<NSTimer>| check_hold(false));
    let timer = unsafe {
        NSTimer::scheduledTimerWithTimeInterval_repeats_block(HOLD_CHECK, true, &on_timer)
    };
    let key_of = |guard: &Guard| match guard.key {
        GuardKey::Trigger => shortcut.key,
        GuardKey::Arrow(Arrow::Left) => keys::ARROW_LEFT,
        GuardKey::Arrow(Arrow::Right) => keys::ARROW_RIGHT,
    };
    let guards = guards_of(shortcut.modifiers).into_iter().map(|guard| {
        let key = key_of(&guard);
        let modifiers = guard.modifiers;
        (guard, hold(guard.id, Shortcut { modifiers, key }))
    });
    let next = Hold {
        id,
        key: shortcut.key,
        origin: front.filter(|&front| front != own),
        guards: guards.collect(),
        is_readable: keys::is_down(shortcut.key),
        is_over: false,
        timer,
    };
    STATE.with_borrow_mut(|state| state.hold = Some(next));
}

fn is_holding(id: u32) -> bool {
    STATE.with_borrow(|state| {
        let hold = state.hold.as_ref();
        hold.is_some_and(|hold| hold.id == id && !hold.is_over)
    })
}

fn arrow_of(guard_id: u32) -> Option<EngineEvent> {
    STATE.with_borrow(|state| {
        let hold = state.hold.as_ref().filter(|hold| !hold.is_over)?;
        let (guard, _) = hold.guards.iter().find(|(guard, _)| guard.id == guard_id)?;
        match guard.key {
            GuardKey::Arrow(arrow) => Some(EngineEvent::HotkeyArrow(hold.id, arrow)),
            GuardKey::Trigger => None,
        }
    })
}

/// Whether it is the shortcut that is held, with or without all of its modifiers.
fn is_trigger(id: u32) -> bool {
    STATE.with_borrow(|state| {
        state.hold.as_ref().is_some_and(|hold| {
            let is_guard =
                |(guard, _): &(Guard, _)| guard.id == id && guard.key == GuardKey::Trigger;
            hold.id == id || hold.guards.iter().any(is_guard)
        })
    })
}

/// `is_announced`: the system says that the shortcut is over. It also does when only a modifier is
/// up, and then the last key would go on in the app as another shortcut.
fn check_hold(is_announced: bool) {
    let is_released = STATE.with_borrow(|state| {
        state.hold.as_ref().is_some_and(|hold| {
            !hold.is_over && (is_announced || hold.is_readable) && !keys::is_down(hold.key)
        })
    });
    if is_released {
        end_hold(true);
    }
    STATE.with_borrow_mut(|state| {
        let arrows = [keys::ARROW_LEFT, keys::ARROW_RIGHT];
        if state.hold.as_ref().is_some_and(|hold| hold.is_over)
            && !arrows.into_iter().any(keys::is_down)
        {
            state.hold = None;
        }
    });
}

/// Tells the page, once. The guards of the arrows stay until those are up as well.
fn end_hold(is_same_app: bool) {
    let id = STATE.with_borrow_mut(|state| {
        let hold = state.hold.as_mut().filter(|hold| !hold.is_over)?;
        hold.is_over = true;
        for (guard, handle) in &mut hold.guards {
            if guard.key == GuardKey::Trigger {
                let_go(handle);
            }
        }
        Some(hold.id)
    });
    if let Some(id) = id {
        emit(EngineEvent::HotkeyReleased { id, is_same_app });
    }
}

fn on_front_app(pid: i32) {
    let origin = STATE.with_borrow(|state| state.hold.as_ref().and_then(|hold| hold.origin));
    if origin.is_some_and(|origin| origin != pid) {
        end_hold(false);
    }
}

/// Also while another app has the keys, so that a conflict shows at once.
pub fn register(
    _: MainThreadMarker,
    id: u32,
    shortcut: Shortcut,
    holds: bool,
) -> Result<(), HotkeyError> {
    STATE.with_borrow_mut(|state| {
        // The system would let one program have the same keys twice.
        let is_known = state
            .entries
            .iter()
            .any(|(&other, entry)| other == id || entry.shortcut == shortcut);
        if is_known {
            return Err(HotkeyError::Taken);
        }
        let mut handle = Some(hold(id, shortcut).ok_or(HotkeyError::Taken)?);
        if state.is_yielding {
            let_go(&mut handle);
        }
        let entry = Entry {
            shortcut,
            handle,
            is_down: false,
            holds,
        };
        state.entries.insert(id, entry);
        Ok(())
    })
}

pub fn release(_: MainThreadMarker, id: u32) {
    let entry = STATE.with_borrow_mut(|state| {
        if state.hold.as_ref().is_some_and(|hold| hold.id == id) {
            state.hold = None;
        }
        state.entries.remove(&id)
    });
    if let Some(mut entry) = entry {
        let_go(&mut entry.handle);
    }
}

pub fn release_all(_: MainThreadMarker) {
    let entries = STATE.with_borrow_mut(|state| {
        state.hold = None;
        std::mem::take(&mut state.entries)
    });
    for mut entry in entries.into_values() {
        let_go(&mut entry.handle);
    }
}

pub fn yield_to(_: MainThreadMarker, apps: Vec<String>) {
    STATE.with_borrow_mut(|state| state.yield_to = apps);
    update_yielding(
        NSWorkspace::sharedWorkspace()
            .frontmostApplication()
            .as_deref(),
    );
}

/// Releases the shortcuts while an app that keeps its own is in front.
fn update_yielding(front: Option<&NSRunningApplication>) {
    STATE.with_borrow_mut(|state| {
        // Most people have none, and then there is no need to find out the name.
        let on = !state.yield_to.is_empty()
            && front
                .and_then(name_of)
                .is_some_and(|name| state.yield_to.contains(&name));
        if std::mem::replace(&mut state.is_yielding, on) == on {
            return;
        }
        for (&id, entry) in &mut state.entries {
            entry.is_down = false;
            if on {
                let_go(&mut entry.handle);
            } else {
                // Another program may have taken it. The next change tries again.
                entry.handle = hold(id, entry.shortcut);
            }
        }
    });
}

fn hold(id: u32, shortcut: Shortcut) -> Option<Ref> {
    let mut handle: Ref = std::ptr::null();
    let id = EventHotKeyID {
        signature: u32::from_be_bytes(*b"SRLY"),
        id,
    };
    let status = unsafe {
        RegisterEventHotKey(
            u32::from(shortcut.key),
            shortcut.modifiers,
            id,
            GetApplicationEventTarget(),
            0,
            &mut handle,
        )
    };
    (status == 0).then_some(handle)
}

fn let_go(handle: &mut Option<Ref>) {
    if let Some(handle) = handle.take() {
        unsafe { UnregisterEventHotKey(handle) };
    }
}
