//! Keys, the clipboard, and what the apps in front say about themselves.
#![allow(non_upper_case_globals)]

use std::ffi::{CStr, c_char, c_void};
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::sleep;
use std::time::{Duration, Instant};

use objc2::rc::autoreleasepool;
use objc2::runtime::ProtocolObject;
use objc2_app_kit::{NSPasteboard, NSPasteboardItem, NSWorkspace};
use objc2_foundation::{NSArray, NSData, NSString};
use serde_json::{Value, json};

pub type Outcome<T = ()> = Result<T, String>;
type Ref = *const c_void;
type TapCallback = extern "C" fn(Ref, u32, Ref, *mut c_void) -> Ref;

#[link(name = "Carbon", kind = "framework")]
unsafe extern "C" {
    fn IsSecureEventInputEnabled() -> u8;
    fn TISCopyCurrentKeyboardInputSource() -> Ref;
    fn TISCreateInputSourceList(properties: Ref, all: u8) -> Ref;
    fn TISGetInputSourceProperty(source: Ref, key: Ref) -> Ref;
    fn TISSelectInputSource(source: Ref) -> i32;
    static kTISPropertyInputSourceID: Ref;
}

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AXIsProcessTrustedWithOptions(options: Ref) -> u8;
    static kAXTrustedCheckOptionPrompt: Ref;
    fn AXUIElementCreateApplication(pid: i32) -> Ref;
    fn AXUIElementCopyAttributeValue(element: Ref, name: Ref, out: *mut Ref) -> i32;
    fn AXUIElementSetAttributeValue(element: Ref, name: Ref, value: Ref) -> i32;
    fn AXUIElementSetMessagingTimeout(element: Ref, seconds: f32) -> i32;
    fn CGEventSourceCreate(state: i32) -> Ref;
    fn CGEventCreateKeyboardEvent(source: Ref, key: u16, down: bool) -> Ref;
    fn CGEventSetFlags(event: Ref, flags: u64);
    fn CGEventSetIntegerValueField(event: Ref, field: u32, value: i64);
    fn CGEventGetIntegerValueField(event: Ref, field: u32) -> i64;
    fn CGEventPost(tap: u32, event: Ref);
    fn CGEventSourceSetLocalEventsSuppressionInterval(source: Ref, seconds: f64);
    fn CGEventTapCreate(
        tap: u32,
        place: u32,
        options: u32,
        mask: u64,
        callback: TapCallback,
        data: *mut c_void,
    ) -> Ref;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFRelease(value: Ref);
    fn CFGetTypeID(value: Ref) -> usize;
    fn CFStringGetTypeID() -> usize;
    fn CFArrayGetTypeID() -> usize;
    fn CFNumberGetTypeID() -> usize;
    fn CFArrayGetCount(array: Ref) -> isize;
    fn CFArrayGetValueAtIndex(array: Ref, index: isize) -> Ref;
    fn CFNumberGetValue(number: Ref, kind: isize, out: *mut c_void) -> bool;
    fn CFStringCreateWithCString(allocator: Ref, text: *const c_char, encoding: u32) -> Ref;
    fn CFStringGetCString(text: Ref, out: *mut c_char, size: isize, encoding: u32) -> bool;
    static kCFBooleanTrue: Ref;
    static kCFTypeDictionaryKeyCallBacks: c_void;
    static kCFTypeDictionaryValueCallBacks: c_void;
    fn CFDictionaryCreate(
        allocator: Ref,
        keys: *const Ref,
        values: *const Ref,
        count: isize,
        key_callbacks: *const c_void,
        value_callbacks: *const c_void,
    ) -> Ref;
    fn CFMachPortCreateRunLoopSource(allocator: Ref, port: Ref, order: isize) -> Ref;
    fn CFRunLoopGetCurrent() -> Ref;
    fn CFRunLoopAddSource(run_loop: Ref, source: Ref, mode: Ref);
    fn CFRunLoopRun();
    static kCFRunLoopCommonModes: Ref;
}

const UTF8: u32 = 0x0800_0100;

struct Owned(Ref);

impl Drop for Owned {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { CFRelease(self.0) };
        }
    }
}

fn cf_string(text: &CStr) -> Owned {
    Owned(unsafe { CFStringCreateWithCString(null(), text.as_ptr(), UTF8) })
}

fn string_from(value: Ref) -> Option<String> {
    let mut buffer = vec![0u8; 2048];
    let size = buffer.len() as isize;
    let is_read = !value.is_null()
        && unsafe {
            CFGetTypeID(value) == CFStringGetTypeID()
                && CFStringGetCString(value, buffer.as_mut_ptr().cast(), size, UTF8)
        };
    let text = CStr::from_bytes_until_nul(&buffer).ok()?;
    is_read.then(|| text.to_string_lossy().into_owned())
}

/// Shows the question of the system when the permission is missing.
pub fn is_trusted() -> bool {
    unsafe {
        let options = Owned(CFDictionaryCreate(
            null(),
            &raw const kAXTrustedCheckOptionPrompt,
            &raw const kCFBooleanTrue,
            1,
            &raw const kCFTypeDictionaryKeyCallBacks,
            &raw const kCFTypeDictionaryValueCallBacks,
        ));
        AXIsProcessTrustedWithOptions(options.0) != 0
    }
}

pub fn is_input_secure() -> bool {
    unsafe { IsSecureEventInputEnabled() != 0 }
}

// ---- user safety

static STOPPED: AtomicBool = AtomicBool::new(false);
/// Marks the keys of this tool.
const TAG: i64 = 0x5348_4d45;
const USER_DATA: u32 = 42;
/// The app sends its own ⌘C and ⌘V to one process, which this tap does not see.
const KEY_DOWN: u32 = 10;

extern "C" fn on_input(_: Ref, _: u32, event: Ref, _: *mut c_void) -> Ref {
    if unsafe { CGEventGetIntegerValueField(event, USER_DATA) } != TAG {
        STOPPED.store(true, Ordering::SeqCst);
    }
    event
}

/// Listens only; it never changes or holds back an event.
pub fn watch_user() -> Outcome {
    let mask = 1 << 1 | 1 << 3 | 1 << 25 | 1 << KEY_DOWN;
    let (ready, started) = std::sync::mpsc::channel();
    std::thread::spawn(move || unsafe {
        let port = CGEventTapCreate(1, 0, 1, mask, on_input, null_mut());
        let _ = ready.send(!port.is_null());
        if !port.is_null() {
            let source = CFMachPortCreateRunLoopSource(null(), port, 0);
            CFRunLoopAddSource(CFRunLoopGetCurrent(), source, kCFRunLoopCommonModes);
            CFRunLoopRun();
        }
    });
    match started.recv() {
        Ok(true) => Ok(()),
        _ => Err("cannot watch for input of the user".into()),
    }
}

/// Starts only when the user has let go of everything for a while.
pub fn wait_for_calm() -> Outcome {
    for _ in 0..60 {
        STOPPED.store(false, Ordering::SeqCst);
        sleep(Duration::from_secs(4));
        if !STOPPED.load(Ordering::SeqCst) {
            return Ok(());
        }
    }
    Err("the user is busy".into())
}

pub fn check_user() -> Outcome {
    if STOPPED.load(Ordering::SeqCst) {
        return Err("stopped by input of the user".into());
    }
    Ok(())
}

pub fn wait_for<T>(limit_ms: u64, what: &str, mut get: impl FnMut() -> Option<T>) -> Outcome<T> {
    let start = Instant::now();
    loop {
        check_user()?;
        if let Some(value) = get() {
            return Ok(value);
        }
        if start.elapsed() > Duration::from_millis(limit_ms) {
            return Err(format!("timed out: {what}"));
        }
        sleep(Duration::from_millis(5));
    }
}

// ---- keys

pub const A: u16 = 0;
pub const S: u16 = 1;
pub const D: u16 = 2;
pub const G: u16 = 5;
pub const C: u16 = 8;
pub const V: u16 = 9;
pub const W: u16 = 13;
pub const U: u16 = 32;
pub const RETURN: u16 = 36;
pub const K: u16 = 40;
pub const N: u16 = 45;
pub const TAB: u16 = 48;
pub const SPACE: u16 = 49;
pub const DELETE: u16 = 51;
pub const ESCAPE: u16 = 53;
pub const RIGHT: u16 = 124;

pub const SHIFT: u64 = 1 << 17;
pub const CONTROL: u64 = 1 << 18;
pub const OPTION: u64 = 1 << 19;
pub const COMMAND: u64 = 1 << 20;
const HELD: [(u64, u16); 4] = [(CONTROL, 59), (OPTION, 58), (COMMAND, 55), (SHIFT, 56)];

const PRIVATE_STATE: i32 = -1;
const HID_STATE: i32 = 1;
const HID_TAP: u32 = 0;
const SESSION_TAP: u32 = 1;
const AUTOREPEAT: u32 = 8;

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
        CGEventSetIntegerValueField(event.0, AUTOREPEAT, i64::from(repeat));
        CGEventPost(tap, event.0);
    }
}

pub fn tap(key: u16, flags: u64) {
    post(PRIVATE_STATE, SESSION_TAP, key, true, flags, false);
    post(PRIVATE_STATE, SESSION_TAP, key, false, flags, false);
}

fn person(key: u16, down: bool, flags: u64, repeat: bool) {
    post(HID_STATE, HID_TAP, key, down, flags, repeat);
}

pub fn type_like_a_person(key: u16) {
    person(key, true, 0, false);
    sleep(Duration::from_millis(30));
    person(key, false, 0, false);
}

/// The modifiers go down one after the other, as with fingers.
pub fn hold(modifiers: u64) {
    let mut flags = 0;
    for (flag, key) in HELD {
        if modifiers & flag != 0 {
            flags |= flag;
            person(key, true, flags, false);
        }
    }
}

pub fn release(modifiers: u64) {
    let mut flags = modifiers;
    for (flag, key) in HELD.into_iter().rev() {
        if modifiers & flag != 0 {
            flags &= !flag;
            person(key, false, flags, false);
        }
    }
}

/// While the modifiers are down. Long presses repeat like a real keyboard.
pub fn strike(key: u16, modifiers: u64, index: usize) {
    let hold = [8, 40, 90, 150, 250][index % 5];
    person(key, true, modifiers, false);
    for _ in 0..hold / 30 {
        sleep(Duration::from_millis(30));
        if hold > 200 {
            person(key, true, modifiers, true);
        }
    }
    sleep(Duration::from_millis(hold % 30));
    person(key, false, modifiers, false);
}

pub fn press(key: u16, modifiers: u64, index: usize) {
    hold(modifiers);
    strike(key, modifiers, index);
    release(modifiers);
}

/// Another input method until this is dropped. Works on the main thread only.
pub fn select_input_source(id: &CStr) -> Outcome<String> {
    unsafe {
        let name =
            |source: Ref| string_from(TISGetInputSourceProperty(source, kTISPropertyInputSourceID));
        let before = Owned(TISCopyCurrentKeyboardInputSource());
        let before = name(before.0).unwrap_or_default();
        let wanted = cf_string(id);
        let filter = Owned(CFDictionaryCreate(
            null(),
            &raw const kTISPropertyInputSourceID,
            &raw const wanted.0,
            1,
            &raw const kCFTypeDictionaryKeyCallBacks,
            &raw const kCFTypeDictionaryValueCallBacks,
        ));
        let list = Owned(TISCreateInputSourceList(filter.0, 0));
        if list.0.is_null() || CFArrayGetCount(list.0) == 0 {
            return Err(format!("{} is not turned on", id.to_string_lossy()));
        }
        if TISSelectInputSource(CFArrayGetValueAtIndex(list.0, 0)) != 0 {
            return Err("the input source did not change".into());
        }
        Ok(before)
    }
}

// ---- accessibility, to see windows and fields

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

pub fn title(pid: i32) -> String {
    focused(pid, c"AXFocusedWindow", c"AXTitle").unwrap_or_default()
}

pub fn role(pid: i32) -> String {
    focused(pid, c"AXFocusedUIElement", c"AXRole").unwrap_or_default()
}

pub fn subrole(pid: i32) -> String {
    focused(pid, c"AXFocusedUIElement", c"AXSubrole").unwrap_or_default()
}

pub fn value(pid: i32) -> Option<String> {
    focused(pid, c"AXFocusedUIElement", c"AXValue")
}

pub fn characters(pid: i32) -> Option<i64> {
    let app = app_element(pid);
    let element = attribute(app.0, c"AXFocusedUIElement")?;
    number(element.0, c"AXNumberOfCharacters")
}

fn number(element: Ref, name: &CStr) -> Option<i64> {
    const SIGNED_64: isize = 4;
    let value = attribute(element, name)?;
    let mut out = 0i64;
    unsafe {
        (CFGetTypeID(value.0) == CFNumberGetTypeID()
            && CFNumberGetValue(value.0, SIGNED_64, (&raw mut out).cast()))
        .then_some(out)
    }
}

fn children(element: Ref, mut visit: impl FnMut(Ref)) {
    let Some(list) = attribute(element, c"AXChildren") else {
        return;
    };
    unsafe {
        if CFGetTypeID(list.0) == CFArrayGetTypeID() {
            for index in 0..CFArrayGetCount(list.0) {
                visit(CFArrayGetValueAtIndex(list.0, index));
            }
        }
    }
}

/// Menu items that use ⇧⌘C or ⇧⌘V already.
pub fn menu_conflicts(pid: i32) -> Vec<Value> {
    fn walk(element: Ref, path: &str, depth: usize, found: &mut Vec<Value>) {
        if depth > 7 {
            return;
        }
        children(element, |child| {
            let read = |name| attribute(child, name).and_then(|value| string_from(value.0));
            let name = read(c"AXTitle").unwrap_or_default();
            let here = if name.is_empty() {
                path.to_owned()
            } else {
                format!("{path} > {name}")
            };
            if let Some(key) = read(c"AXMenuItemCmdChar")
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

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Front {
    pub pid: i32,
    pub bundle: String,
}

/// An app that is not in front may not ask for it itself, but this permission allows it.
pub fn bring_to_front(pid: i32) {
    let name = cf_string(c"AXFrontmost");
    unsafe { AXUIElementSetAttributeValue(app_element(pid).0, name.0, kCFBooleanTrue) };
}

/// Only up to date while the main thread runs its loop.
pub fn front() -> Front {
    autoreleasepool(|_| {
        let Some(app) = NSWorkspace::sharedWorkspace().frontmostApplication() else {
            return Front::default();
        };
        Front {
            pid: app.processIdentifier(),
            bundle: app
                .bundleIdentifier()
                .map(|id| id.to_string())
                .unwrap_or_default(),
        }
    })
}

// ---- the clipboard

pub const TEXT: &str = "public.utf8-plain-text";
pub const HTML: &str = "public.html";
pub const PNG: &str = "public.png";
pub const TIFF: &str = "public.tiff";
pub const FILE: &str = "public.file-url";
pub const CONCEALED: &str = "org.nspasteboard.ConcealedType";
/// What the app adds when it puts something back.
const ADDED: [&str; 2] = [
    "org.nspasteboard.TransientType",
    "app.sharely.desktop.restored",
];

pub type Items = Vec<Vec<(String, Vec<u8>)>>;

pub fn change_count() -> isize {
    autoreleasepool(|_| NSPasteboard::generalPasteboard().changeCount())
}

pub fn snapshot() -> Items {
    autoreleasepool(|_| {
        let Some(items) = NSPasteboard::generalPasteboard().pasteboardItems() else {
            return vec![];
        };
        let read = |item: &NSPasteboardItem| {
            let types = item.types();
            let data = types.iter().filter_map(|name| {
                let bytes = item.dataForType(&name)?.to_vec();
                Some((name.to_string(), bytes))
            });
            data.collect()
        };
        items.iter().map(|item| read(&item)).collect()
    })
}

pub fn write(items: &Items) {
    autoreleasepool(|_| {
        let pasteboard = NSPasteboard::generalPasteboard();
        pasteboard.clearContents();
        let objects: Vec<_> = items
            .iter()
            .map(|content| {
                let item = NSPasteboardItem::new();
                for (name, bytes) in content {
                    item.setData_forType(&NSData::with_bytes(bytes), &NSString::from_str(name));
                }
                ProtocolObject::from_retained(item)
            })
            .collect();
        pasteboard.writeObjects(&NSArray::from_retained_slice(&objects));
    });
}

pub fn text_in(items: &Items) -> Option<String> {
    let (_, bytes) = items.iter().flatten().find(|(name, _)| name == TEXT)?;
    Some(String::from_utf8_lossy(bytes).into_owned())
}

/// Everything that was there is there again.
pub fn is_same(now: &Items, before: &Items) -> bool {
    let own = |items: &Items| -> Items {
        let keep = |item: &Vec<(String, Vec<u8>)>| {
            let mut kept: Vec<_> = item
                .iter()
                .filter(|(name, _)| !ADDED.contains(&name.as_str()))
                .cloned()
                .collect();
            kept.sort();
            kept
        };
        items.iter().map(keep).collect()
    };
    own(now) == own(before)
}
