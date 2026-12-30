//! The few C functions the spike needs from Carbon, CoreGraphics and Accessibility.
#![allow(non_upper_case_globals)]

use std::ffi::{CStr, c_char, c_void};

pub type Ref = *const c_void;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct EventTypeSpec {
    pub class: u32,
    pub kind: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct EventHotKeyID {
    pub signature: u32,
    pub id: u32,
}

pub type HotKeyHandler = extern "C" fn(Ref, Ref, *mut c_void) -> i32;
pub type TapCallback = extern "C" fn(Ref, u32, Ref, *mut c_void) -> Ref;

#[link(name = "Carbon", kind = "framework")]
unsafe extern "C" {
    pub fn GetApplicationEventTarget() -> Ref;
    pub fn InstallEventHandler(
        target: Ref,
        handler: HotKeyHandler,
        count: usize,
        types: *const EventTypeSpec,
        data: *mut c_void,
        out: *mut Ref,
    ) -> i32;
    pub fn GetEventParameter(
        event: Ref,
        name: u32,
        kind: u32,
        actual_kind: *mut u32,
        size: usize,
        actual_size: *mut usize,
        out: *mut c_void,
    ) -> i32;
    pub fn GetEventKind(event: Ref) -> u32;
    pub fn RegisterEventHotKey(
        key: u32,
        modifiers: u32,
        id: EventHotKeyID,
        target: Ref,
        options: u32,
        out: *mut Ref,
    ) -> i32;
    pub fn UnregisterEventHotKey(hot_key: Ref) -> i32;
    pub fn IsSecureEventInputEnabled() -> u8;
    pub fn EnableSecureEventInput() -> i32;
    pub fn DisableSecureEventInput() -> i32;
}

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    pub fn AXIsProcessTrusted() -> u8;
    pub fn AXIsProcessTrustedWithOptions(options: Ref) -> u8;
    pub static kAXTrustedCheckOptionPrompt: Ref;
    pub fn AXUIElementCreateApplication(pid: i32) -> Ref;
    pub fn AXUIElementCopyAttributeValue(element: Ref, name: Ref, out: *mut Ref) -> i32;
    pub fn AXUIElementSetMessagingTimeout(element: Ref, seconds: f32) -> i32;

    pub fn CGPreflightPostEventAccess() -> bool;
    pub fn CGEventSourceCreate(state: i32) -> Ref;
    pub fn CGEventCreateKeyboardEvent(source: Ref, key: u16, down: bool) -> Ref;
    pub fn CGEventSetFlags(event: Ref, flags: u64);
    pub fn CGEventSetIntegerValueField(event: Ref, field: u32, value: i64);
    pub fn CGEventGetIntegerValueField(event: Ref, field: u32) -> i64;
    pub fn CGEventGetFlags(event: Ref) -> u64;
    pub fn CGEventPost(tap: u32, event: Ref);
    pub fn CGEventPostToPid(pid: i32, event: Ref);
    pub fn CGEventSourceSetLocalEventsSuppressionInterval(source: Ref, seconds: f64);
    pub fn CGEventSourceKeyState(state: i32, key: u16) -> bool;
    pub fn CGEventSourceFlagsState(state: i32) -> u64;
    pub fn CGEventTapCreate(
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
    pub fn CFRelease(value: Ref);
    pub fn CFGetTypeID(value: Ref) -> usize;
    pub fn CFStringGetTypeID() -> usize;
    pub fn CFArrayGetTypeID() -> usize;
    pub fn CFNumberGetTypeID() -> usize;
    pub fn CFArrayGetCount(array: Ref) -> isize;
    pub fn CFArrayGetValueAtIndex(array: Ref, index: isize) -> Ref;
    pub fn CFNumberGetValue(number: Ref, kind: isize, out: *mut c_void) -> bool;
    pub fn CFStringCreateWithCString(allocator: Ref, text: *const c_char, encoding: u32) -> Ref;
    pub fn CFStringGetCString(text: Ref, out: *mut c_char, size: isize, encoding: u32) -> bool;
    pub static kCFBooleanTrue: Ref;
    pub static kCFTypeDictionaryKeyCallBacks: c_void;
    pub static kCFTypeDictionaryValueCallBacks: c_void;
    pub fn CFDictionaryCreate(
        allocator: Ref,
        keys: *const Ref,
        values: *const Ref,
        count: isize,
        key_callbacks: *const c_void,
        value_callbacks: *const c_void,
    ) -> Ref;
    pub fn CFMachPortCreateRunLoopSource(allocator: Ref, port: Ref, order: isize) -> Ref;
    pub fn CFRunLoopGetCurrent() -> Ref;
    pub fn CFRunLoopAddSource(run_loop: Ref, source: Ref, mode: Ref);
    pub fn CFRunLoopRun();
    pub static kCFRunLoopCommonModes: Ref;
}

const UTF8: u32 = 0x0800_0100;

/// A Core Foundation object this process owns and must release.
pub struct Owned(pub Ref);

impl Drop for Owned {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { CFRelease(self.0) };
        }
    }
}

pub fn cf_string(text: &CStr) -> Owned {
    Owned(unsafe { CFStringCreateWithCString(std::ptr::null(), text.as_ptr(), UTF8) })
}

pub fn string_from(value: Ref) -> Option<String> {
    if value.is_null() || unsafe { CFGetTypeID(value) != CFStringGetTypeID() } {
        return None;
    }
    let mut buffer = vec![0u8; 2048];
    let ok = unsafe {
        CFStringGetCString(
            value,
            buffer.as_mut_ptr().cast(),
            buffer.len() as isize,
            UTF8,
        )
    };
    if !ok {
        return None;
    }
    CStr::from_bytes_until_nul(&buffer)
        .ok()
        .map(|text| text.to_string_lossy().into_owned())
}
