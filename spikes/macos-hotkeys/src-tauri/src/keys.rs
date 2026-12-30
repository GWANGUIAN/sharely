//! Key events. The engine sends ⌘C and ⌘V; the measuring tool imitates a person.

use std::ptr::null;
use std::sync::atomic::{AtomicU8, Ordering};
use std::time::Duration;

use crate::ffi::*;

/// Marks events this program made, so the measuring tool can tell the user's own input apart.
pub const TAG: i64 = 0x5348_5259;
const USER_DATA: u32 = 42;
const AUTOREPEAT: u32 = 8;

pub const C: u16 = 8;
pub const V: u16 = 9;
pub const A: u16 = 0;
pub const N: u16 = 45;
pub const U: u16 = 32;
pub const D: u16 = 2;
pub const W: u16 = 13;
pub const DELETE: u16 = 51;
pub const TAB: u16 = 48;
pub const RIGHT: u16 = 124;
const COMMAND_KEY: u16 = 55;
const SHIFT_KEY: u16 = 56;

pub const SHIFT: u64 = 1 << 17;
pub const CONTROL: u64 = 1 << 18;
pub const OPTION: u64 = 1 << 19;
pub const COMMAND: u64 = 1 << 20;

const PRIVATE_STATE: i32 = -1;
const HID_STATE: i32 = 1;
const HID_TAP: u32 = 0;
const SESSION_TAP: u32 = 1;

pub fn is_ours(event: Ref) -> bool {
    unsafe { CGEventGetIntegerValueField(event, USER_DATA) == TAG }
}

/// How the engine sends its keys while the user still holds ⌘⇧. Compared by `strategies`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Way {
    PrivateSession,
    PrivateHid,
    HidHid,
    CombinedSession,
    ToPid,
    /// Tells the system that Shift is up, then sends the key.
    ShiftUp,
    /// Tells the system that the trigger key is up, then sends the key.
    KeyUp,
    /// Waits until the user lets go of Shift.
    WaitForShift,
    /// Waits until the user lets go of the trigger key. ⌘⇧ may stay down.
    WaitForKey,
}

pub const WAYS: [Way; 9] = [
    Way::PrivateSession,
    Way::PrivateHid,
    Way::HidHid,
    Way::CombinedSession,
    Way::ToPid,
    Way::ShiftUp,
    Way::KeyUp,
    Way::WaitForShift,
    Way::WaitForKey,
];

static WAY: AtomicU8 = AtomicU8::new(Way::ToPid as u8);

pub fn set_way(way: Way) {
    WAY.store(way as u8, Ordering::SeqCst);
}

pub fn way() -> Way {
    WAYS[usize::from(WAY.load(Ordering::SeqCst)) % WAYS.len()]
}

pub fn shift_down() -> bool {
    unsafe { CGEventSourceFlagsState(HID_STATE) & SHIFT != 0 }
}

/// ⌘C or ⌘V for the app in front.
pub fn command(key: u16, pid: i32) {
    let send = |state, tap| {
        post(state, tap, key, true, COMMAND, false);
        post(state, tap, key, false, COMMAND, false);
    };
    match way() {
        Way::PrivateSession => send(PRIVATE_STATE, SESSION_TAP),
        Way::PrivateHid => send(PRIVATE_STATE, HID_TAP),
        Way::HidHid => send(HID_STATE, HID_TAP),
        Way::CombinedSession => send(0, SESSION_TAP),
        Way::ToPid => unsafe {
            let source = Owned(CGEventSourceCreate(PRIVATE_STATE));
            for down in [true, false] {
                let event = Owned(CGEventCreateKeyboardEvent(source.0, key, down));
                CGEventSetFlags(event.0, COMMAND);
                CGEventSetIntegerValueField(event.0, USER_DATA, TAG);
                CGEventPostToPid(pid, event.0);
            }
        },
        Way::ShiftUp => {
            human(SHIFT_KEY, false, COMMAND, false);
            send(PRIVATE_STATE, SESSION_TAP);
        }
        Way::KeyUp => {
            human(key, false, COMMAND | SHIFT, false);
            send(PRIVATE_STATE, SESSION_TAP);
        }
        Way::WaitForShift => {
            crate::engine::wait_until(Duration::from_secs(2), || !shift_down());
            send(PRIVATE_STATE, SESSION_TAP);
        }
        Way::WaitForKey => {
            crate::engine::wait_until(Duration::from_secs(2), || unsafe {
                !CGEventSourceKeyState(HID_STATE, key)
            });
            send(PRIVATE_STATE, SESSION_TAP);
        }
    }
}

fn post(state: i32, tap: u32, key: u16, down: bool, flags: u64, repeat: bool) {
    unsafe {
        let source = Owned(CGEventSourceCreate(state));
        // By default the system ignores the real keyboard for a moment after a posted event.
        CGEventSourceSetLocalEventsSuppressionInterval(source.0, 0.0);
        let event = Owned(CGEventCreateKeyboardEvent(source.0, key, down));
        if event.0.is_null() {
            return;
        }
        CGEventSetFlags(event.0, flags);
        CGEventSetIntegerValueField(event.0, USER_DATA, TAG);
        if repeat {
            CGEventSetIntegerValueField(event.0, AUTOREPEAT, 1);
        }
        CGEventPost(tap, event.0);
    }
}

/// The event carries exactly these modifiers, whatever the user is holding down.
pub fn tap(key: u16, flags: u64) {
    post(PRIVATE_STATE, SESSION_TAP, key, true, flags, false);
    post(PRIVATE_STATE, SESSION_TAP, key, false, flags, false);
}

fn human(key: u16, down: bool, flags: u64, repeat: bool) {
    post(HID_STATE, HID_TAP, key, down, flags, repeat);
}

pub fn hold_modifiers() {
    human(COMMAND_KEY, true, COMMAND, false);
    human(SHIFT_KEY, true, COMMAND | SHIFT, false);
}

pub fn release_modifiers() {
    human(SHIFT_KEY, false, COMMAND, false);
    human(COMMAND_KEY, false, 0, false);
}

/// Presses the key while ⌘⇧ is down. Long holds repeat the key like a real keyboard.
pub fn strike(key: u16, hold: Duration) {
    let step = Duration::from_millis(30);
    human(key, true, COMMAND | SHIFT, false);
    let mut left = hold;
    while left > step {
        std::thread::sleep(step);
        left -= step;
        if hold > Duration::from_millis(200) {
            human(key, true, COMMAND | SHIFT, true);
        }
    }
    std::thread::sleep(left);
    human(key, false, COMMAND | SHIFT, false);
}

pub fn press_shortcut(key: u16, hold: Duration) {
    hold_modifiers();
    strike(key, hold);
    release_modifiers();
}

pub mod hotkey {
    //! Carbon hot keys. They need no permission and must be registered on the main thread.

    use std::sync::OnceLock;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::time::Instant;

    use super::*;

    pub const COPY: u32 = 1;
    pub const PASTE: u32 = 2;
    pub const EXISTS: i32 = -9878;
    const CMD: u32 = 1 << 8;
    const SHIFT_BIT: u32 = 1 << 9;
    const KEYBOARD: u32 = u32::from_be_bytes(*b"keyb");
    const PRESSED: u32 = 5;
    const RELEASED: u32 = 6;

    type Sink = Box<dyn Fn(u32, Instant) + Send + Sync>;
    static SINK: OnceLock<Sink> = OnceLock::new();
    static DOWN: AtomicU32 = AtomicU32::new(0);
    /// Presses that arrived without a release in between.
    pub static REPEATS: AtomicU32 = AtomicU32::new(0);

    extern "C" fn on_event(_: Ref, event: Ref, _: *mut std::ffi::c_void) -> i32 {
        let at = Instant::now();
        let mut id = EventHotKeyID::default();
        let kind = unsafe {
            GetEventParameter(
                event,
                u32::from_be_bytes(*b"----"),
                u32::from_be_bytes(*b"hkid"),
                std::ptr::null_mut(),
                size_of::<EventHotKeyID>(),
                std::ptr::null_mut(),
                (&raw mut id).cast(),
            );
            GetEventKind(event)
        };
        let bit = 1 << id.id;
        if kind == RELEASED {
            DOWN.fetch_and(!bit, Ordering::SeqCst);
        } else if DOWN.fetch_or(bit, Ordering::SeqCst) & bit != 0 {
            REPEATS.fetch_add(1, Ordering::SeqCst);
        } else if let Some(sink) = SINK.get() {
            sink(id.id, at);
        }
        0
    }

    pub fn listen(sink: impl Fn(u32, Instant) + Send + Sync + 'static) -> i32 {
        if SINK.set(Box::new(sink)).is_err() {
            return 0;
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
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        }
    }

    /// Returns the handle as a number, so it can be kept across threads.
    pub fn register(id: u32, key: u16, exclusive: bool) -> Result<usize, i32> {
        let mut out: Ref = null();
        let id = EventHotKeyID {
            signature: u32::from_be_bytes(*b"SRLY"),
            id,
        };
        let status = unsafe {
            RegisterEventHotKey(
                u32::from(key),
                CMD | SHIFT_BIT,
                id,
                GetApplicationEventTarget(),
                u32::from(exclusive),
                &mut out,
            )
        };
        if status == 0 {
            Ok(out as usize)
        } else {
            Err(status)
        }
    }

    pub fn unregister(handle: usize) -> i32 {
        unsafe { UnregisterEventHotKey(handle as Ref) }
    }
}
