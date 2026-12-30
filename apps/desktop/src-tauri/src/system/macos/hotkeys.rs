//! Shortcuts of the whole system. They need no permission. Everything happens on the main thread.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::ffi::c_void;
use std::ptr::{NonNull, null_mut};
use std::sync::OnceLock;

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_app_kit::{
    NSRunningApplication, NSWorkspace, NSWorkspaceApplicationKey,
    NSWorkspaceDidActivateApplicationNotification,
};
use objc2_foundation::NSNotification;

use super::apps::name_of;
use super::ffi::*;
use super::keys::Shortcut;
use crate::system::HotkeyError;

type Sink = Box<dyn Fn(u32) + Send + Sync>;
static SINK: OnceLock<Sink> = OnceLock::new();

const KEYBOARD: u32 = u32::from_be_bytes(*b"keyb");
const PRESSED: u32 = 5;
const RELEASED: u32 = 6;

struct Entry {
    shortcut: Shortcut,
    /// Nothing while an app that keeps its own shortcuts is in front.
    handle: Option<Ref>,
    is_down: bool,
}

#[derive(Default)]
struct State {
    entries: BTreeMap<u32, Entry>,
    yield_to: Vec<String>,
    is_yielding: bool,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
}

/// Once per program. `sink` gets the number of the shortcut.
pub fn listen(_: MainThreadMarker, sink: impl Fn(u32) + Send + Sync + 'static) {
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
    // A key that is held comes again and again.
    let is_new = STATE.with_borrow_mut(|state| {
        let entry = state.entries.get_mut(&id.id)?;
        let was_down = std::mem::replace(&mut entry.is_down, kind == PRESSED);
        Some(kind == PRESSED && !was_down)
    });
    if is_new == Some(true)
        && let Some(sink) = SINK.get()
    {
        sink(id.id);
    }
    0
}

/// Also while another app has the keys, so that a conflict shows at once.
pub fn register(_: MainThreadMarker, id: u32, shortcut: Shortcut) -> Result<(), HotkeyError> {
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
        };
        state.entries.insert(id, entry);
        Ok(())
    })
}

pub fn release(_: MainThreadMarker, id: u32) {
    let entry = STATE.with_borrow_mut(|state| state.entries.remove(&id));
    if let Some(mut entry) = entry {
        let_go(&mut entry.handle);
    }
}

pub fn release_all(_: MainThreadMarker) {
    let entries = STATE.with_borrow_mut(|state| std::mem::take(&mut state.entries));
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
