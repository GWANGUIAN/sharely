//! Names of keys, and the keys that the engine sends.

use super::ffi::*;

const COMMAND: u32 = 1 << 8;
const SHIFT: u32 = 1 << 9;
const OPTION: u32 = 1 << 11;
const CONTROL: u32 = 1 << 12;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shortcut {
    /// As Carbon counts them.
    pub modifiers: u32,
    pub key: u16,
}

impl Shortcut {
    /// Reads names such as `Shift+Meta+KeyC`. Nothing for a shortcut that would take a key away from
    /// typing: with Option alone, most keys write a character.
    pub fn parse(accelerator: &str) -> Option<Self> {
        let mut parts: Vec<_> = accelerator.split('+').collect();
        let key = key_of(parts.pop()?)?;
        let mut modifiers = 0;
        for part in parts {
            modifiers |= match part {
                "Meta" => COMMAND,
                "Ctrl" => CONTROL,
                "Alt" => OPTION,
                "Shift" => SHIFT,
                _ => return None,
            };
        }
        (modifiers & (COMMAND | CONTROL) != 0).then_some(Self { modifiers, key })
    }
}

const LETTERS: [u16; 26] = [
    0, 11, 8, 2, 14, 3, 5, 4, 34, 38, 40, 37, 46, 45, 31, 35, 12, 15, 1, 17, 32, 9, 13, 7, 16, 6,
];
const DIGITS: [u16; 10] = [29, 18, 19, 20, 21, 23, 22, 26, 28, 25];
const NUMPAD: [u16; 10] = [82, 83, 84, 85, 86, 87, 88, 89, 91, 92];
const FUNCTION: [u16; 20] = [
    122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111, 105, 107, 113, 106, 64, 79, 80, 90,
];

/// From the names of `KeyboardEvent.code`. Both name the place of a key and not what is on it.
fn key_of(code: &str) -> Option<u16> {
    let one = |text: &str, first: u8| {
        let [byte] = <[u8; 1]>::try_from(text.as_bytes()).ok()?;
        byte.checked_sub(first).map(usize::from)
    };
    let place = |prefix, first, keys: &[u16]| {
        let index = one(code.strip_prefix(prefix)?, first)?;
        keys.get(index).copied()
    };
    let known = place("Key", b'A', &LETTERS)
        .or_else(|| place("Digit", b'0', &DIGITS))
        .or_else(|| place("Numpad", b'0', &NUMPAD));
    if known.is_some() {
        return known;
    }
    if let Some(number) = code
        .strip_prefix('F')
        .and_then(|text| text.parse::<usize>().ok())
    {
        return FUNCTION.get(number.checked_sub(1)?).copied();
    }
    Some(match code {
        "Space" => 49,
        "Enter" => 36,
        "Tab" => 48,
        "Escape" => 53,
        "Backspace" => 51,
        "Insert" => 114,
        "Delete" => 117,
        "Home" => 115,
        "End" => 119,
        "PageUp" => 116,
        "PageDown" => 121,
        "ArrowLeft" => ARROW_LEFT,
        "ArrowRight" => ARROW_RIGHT,
        "ArrowDown" => 125,
        "ArrowUp" => 126,
        "Minus" => 27,
        "Equal" => 24,
        "Comma" => 43,
        "Period" => 47,
        "Semicolon" => 41,
        "Quote" => 39,
        "Backquote" => 50,
        "BracketLeft" => 33,
        "BracketRight" => 30,
        "Backslash" => 42,
        "Slash" => 44,
        "IntlBackslash" => 10,
        _ => return None,
    })
}

pub const ARROW_LEFT: u16 = 123;
pub const ARROW_RIGHT: u16 = 124;

/// Of the keyboard itself. Also false when the system does not say.
pub fn is_down(key: u16) -> bool {
    const HARDWARE_STATE: i32 = 1;
    unsafe { CGEventSourceKeyState(HARDWARE_STATE, key) }
}

/// Presses the key with ⌘ in one app only. What the person holds at the same time does not count,
/// and stays as it is.
pub fn press_command(key: u16, pid: i32) {
    const PRIVATE_STATE: i32 = -1;
    const COMMAND_FLAG: u64 = 1 << 20;
    unsafe {
        let source = Owned(CGEventSourceCreate(PRIVATE_STATE));
        for is_down in [true, false] {
            let event = Owned(CGEventCreateKeyboardEvent(source.0, key, is_down));
            if !event.0.is_null() {
                CGEventSetFlags(event.0, COMMAND_FLAG);
                CGEventPostToPid(pid, event.0);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_names_that_the_page_uses() {
        let read = |name| Shortcut::parse(name).map(|found| (found.modifiers, found.key));
        assert_eq!(read("Shift+Meta+KeyC"), Some((COMMAND | SHIFT, 8)));
        assert_eq!(read("Shift+Meta+Space"), Some((COMMAND | SHIFT, 49)));
        assert_eq!(read("Ctrl+Alt+Digit0"), Some((CONTROL | OPTION, 29)));
        assert_eq!(read("Meta+F12"), Some((COMMAND, 111)));
        assert_eq!(read("Ctrl+Numpad9"), Some((CONTROL, 92)));
        assert_eq!(read("Ctrl+KeyZ"), Some((CONTROL, 6)));
    }

    #[test]
    fn refuses_what_is_no_shortcut() {
        for name in [
            "",
            "KeyC",
            "Shift+KeyC",
            "Alt+KeyC",
            "Meta+Key",
            "Meta+Keyc",
            "Meta+Key[",
            "Meta+F0",
            "Meta+F21",
            "Meta+Digit:",
            "Win+KeyC",
            "Meta+KeyCC",
        ] {
            assert_eq!(Shortcut::parse(name), None, "{name}");
        }
    }
}
