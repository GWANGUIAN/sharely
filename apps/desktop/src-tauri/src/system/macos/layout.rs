//! Which key is C, and which is V. Apps look at the character, and Dvorak has it somewhere else.

use objc2::MainThreadMarker;

use super::ffi::*;
use super::main_thread::on_main;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Letter {
    C,
    V,
}

impl Letter {
    const fn character(self) -> u16 {
        match self {
            Self::C => b'c' as u16,
            Self::V => b'v' as u16,
        }
    }

    /// Where it is on most keyboards.
    const fn usual_key(self) -> u16 {
        match self {
            Self::C => 8,
            Self::V => 9,
        }
    }
}

pub fn key_for(letter: Letter) -> u16 {
    on_main(move |marker| {
        let current = Owned(unsafe { TISCopyCurrentKeyboardLayoutInputSource() });
        // Some layouts have no Latin letters at all. Then the last one that had some counts.
        let latin = || Owned(unsafe { TISCopyCurrentASCIICapableKeyboardLayoutInputSource() });
        find(marker, &current, letter).or_else(|| find(marker, &latin(), letter))
    })
    .flatten()
    .unwrap_or(letter.usual_key())
}

fn find(_: MainThreadMarker, source: &Owned, letter: Letter) -> Option<u16> {
    if source.0.is_null() {
        return None;
    }
    let data = unsafe { TISGetInputSourceProperty(source.0, kTISPropertyUnicodeKeyLayoutData) };
    if data.is_null() {
        return None;
    }
    let layout = unsafe { CFDataGetBytePtr(data) }.cast();
    let is_match = |key: u16| character_of(layout, key) == Some(letter.character());
    // The usual key first, because a character can be on two of them.
    std::iter::once(letter.usual_key())
        .chain(0..128)
        .find(|&key| is_match(key))
}

/// With ⌘ held, because some layouts change then.
fn character_of(layout: *const std::ffi::c_void, key: u16) -> Option<u16> {
    const DISPLAY: u16 = 3;
    const COMMAND_HELD: u32 = 1;
    const NO_DEAD_KEYS: u32 = 1;
    let mut text = [0u16; 4];
    let mut length = 0;
    let mut dead = 0;
    let status = unsafe {
        UCKeyTranslate(
            layout,
            key,
            DISPLAY,
            COMMAND_HELD,
            u32::from(LMGetKbdType()),
            NO_DEAD_KEYS,
            &mut dead,
            text.len(),
            &mut length,
            text.as_mut_ptr(),
        )
    };
    (status == 0 && length == 1).then_some(text[0])
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2_foundation::NSString;

    /// Any layout of the system, also one that is not turned on.
    fn layout(name: &str) -> Owned {
        unsafe {
            let id = NSString::from_str(name);
            let filter = dictionary(&[(kTISPropertyInputSourceID, bridged(&*id))]);
            Owned(TISCreateInputSourceList(filter.0, 1))
        }
    }

    #[test]
    fn follows_the_layout() {
        let find_in = |name: &str, letter| {
            let list = layout(name);
            let source: &objc2_foundation::NSArray = unsafe { &*list.0.cast() };
            let source = source.firstObject().expect("a layout of the system");
            let source = Owned(objc2::rc::Retained::into_raw(source).cast_const().cast());
            // Tests have the process for themselves, so any thread will do.
            find(
                unsafe { MainThreadMarker::new_unchecked() },
                &source,
                letter,
            )
        };
        for (name, c, v) in [
            ("com.apple.keylayout.ABC", 8, 9),
            ("com.apple.keylayout.Dvorak", 34, 47),
            ("com.apple.keylayout.DVORAK-QWERTYCMD", 8, 9),
            ("com.apple.keylayout.French", 8, 9),
        ] {
            assert_eq!(find_in(name, Letter::C), Some(c), "{name}");
            assert_eq!(find_in(name, Letter::V), Some(v), "{name}");
        }
    }
}
