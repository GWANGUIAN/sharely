//! The few C functions that are needed from Carbon, Core Graphics, Accessibility and others.
#![allow(non_upper_case_globals)]

use std::ffi::{CStr, c_char, c_int, c_void};
use std::ptr::null;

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
    pub fn GetEventKind(event: Ref) -> u32;
    pub fn GetEventParameter(
        event: Ref,
        name: u32,
        kind: u32,
        actual_kind: *mut u32,
        size: usize,
        actual_size: *mut usize,
        out: *mut c_void,
    ) -> i32;
    pub fn RegisterEventHotKey(
        key: u32,
        modifiers: u32,
        id: EventHotKeyID,
        target: Ref,
        options: u32,
        out: *mut Ref,
    ) -> i32;
    pub fn UnregisterEventHotKey(hot_key: Ref) -> i32;

    pub fn TISCopyCurrentKeyboardLayoutInputSource() -> Ref;
    pub fn TISCopyCurrentASCIICapableKeyboardLayoutInputSource() -> Ref;
    pub fn TISGetInputSourceProperty(source: Ref, key: Ref) -> Ref;
    pub static kTISPropertyUnicodeKeyLayoutData: Ref;
    #[cfg(test)]
    pub fn TISCreateInputSourceList(properties: Ref, all: u8) -> Ref;
    #[cfg(test)]
    pub static kTISPropertyInputSourceID: Ref;
    pub fn LMGetKbdType() -> u8;
    pub fn UCKeyTranslate(
        layout: *const c_void,
        key: u16,
        action: u16,
        modifiers: u32,
        keyboard: u32,
        options: u32,
        dead_keys: *mut u32,
        capacity: usize,
        length: *mut usize,
        out: *mut u16,
    ) -> i32;
}

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    pub fn AXIsProcessTrusted() -> u8;
    pub fn AXIsProcessTrustedWithOptions(options: Ref) -> u8;
    pub static kAXTrustedCheckOptionPrompt: Ref;

    pub fn CGEventSourceCreate(state: i32) -> Ref;
    pub fn CGEventCreateKeyboardEvent(source: Ref, key: u16, down: bool) -> Ref;
    pub fn CGEventSetFlags(event: Ref, flags: u64);
    pub fn CGEventPostToPid(pid: i32, event: Ref);
    pub fn CGEventSourceKeyState(state: i32, key: u16) -> bool;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    pub fn CFRelease(value: Ref);
    pub fn CFDataGetBytePtr(data: Ref) -> *const u8;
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
}

#[link(name = "SystemConfiguration", kind = "framework")]
unsafe extern "C" {
    pub fn SCDynamicStoreCopyComputerName(store: Ref, encoding: *mut u32) -> Ref;
}

#[link(name = "Security", kind = "framework")]
unsafe extern "C" {
    pub static kSecRandomDefault: Ref;
    pub fn SecRandomCopyBytes(random: Ref, count: usize, bytes: *mut u8) -> c_int;
    pub fn SecItemAdd(attributes: Ref, out: *mut Ref) -> i32;
    pub fn SecItemCopyMatching(query: Ref, out: *mut Ref) -> i32;
    pub fn SecItemDelete(query: Ref) -> i32;
    /// Old, but nothing newer has this effect on the items of apps without a paid certificate.
    pub fn SecKeychainSetUserInteractionAllowed(is_allowed: u8) -> i32;
    pub fn SecCodeCopySelf(flags: u32, out: *mut Ref) -> i32;
    pub fn SecCodeCopyGuestWithAttributes(
        host: Ref,
        attributes: Ref,
        flags: u32,
        out: *mut Ref,
    ) -> i32;
    pub fn SecCodeCopyDesignatedRequirement(code: Ref, flags: u32, out: *mut Ref) -> i32;
    pub fn SecCodeCheckValidity(code: Ref, flags: u32, requirement: Ref) -> i32;
    pub static kSecGuestAttributePid: Ref;
    pub static kSecClass: Ref;
    pub static kSecClassGenericPassword: Ref;
    pub static kSecAttrService: Ref;
    pub static kSecAttrAccount: Ref;
    pub static kSecAttrLabel: Ref;
    pub static kSecValueData: Ref;
    pub static kSecReturnData: Ref;
}

#[link(name = "ServiceManagement", kind = "framework")]
unsafe extern "C" {}

unsafe extern "C" {
    fn dlsym(handle: *mut c_void, name: *const c_char) -> *mut c_void;
    pub fn setxattr(
        path: *const c_char,
        name: *const c_char,
        value: *const c_void,
        size: usize,
        position: u32,
        options: c_int,
    ) -> c_int;
    #[cfg(test)]
    pub fn getxattr(
        path: *const c_char,
        name: *const c_char,
        value: *mut c_void,
        size: usize,
        position: u32,
        options: c_int,
    ) -> isize;
}

/// A constant that older systems do not have, so that the program still starts there.
pub fn newer_constant(name: &CStr) -> Option<Ref> {
    const DEFAULT: *mut c_void = -2isize as *mut c_void;
    let found = unsafe { dlsym(DEFAULT, name.as_ptr()) }.cast::<Ref>();
    (!found.is_null()).then(|| unsafe { *found })
}

/// A Core Foundation object that belongs to us and has to be released.
pub struct Owned(pub Ref);

impl Drop for Owned {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { CFRelease(self.0) };
        }
    }
}

/// Keeps what is in it alive.
pub fn dictionary(entries: &[(Ref, Ref)]) -> Owned {
    let (keys, values): (Vec<_>, Vec<_>) = entries.iter().copied().unzip();
    Owned(unsafe {
        CFDictionaryCreate(
            null(),
            keys.as_ptr(),
            values.as_ptr(),
            entries.len() as isize,
            &raw const kCFTypeDictionaryKeyCallBacks,
            &raw const kCFTypeDictionaryValueCallBacks,
        )
    })
}

/// `NSString`, `NSData` and others are the same objects in Core Foundation.
pub fn bridged<Object>(object: &Object) -> Ref {
    (&raw const *object).cast()
}
