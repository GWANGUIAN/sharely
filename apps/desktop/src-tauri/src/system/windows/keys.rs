//! Shortcuts by name, and key input that the engine sends.

use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;

/// Marks input sent by the engine.
pub const ENGINE_TAG: usize = 0x5348_5259;

/// An unassigned key. It stops a lone Alt release from opening the menu bar.
const VK_MASK: u16 = 0xE8;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shortcut {
    pub modifiers: u32,
    pub vk: u16,
}

impl Shortcut {
    /// Reads names such as `Ctrl+Shift+KeyC`. Nothing for a shortcut that Windows keeps for itself
    /// or that would take a key away from typing.
    pub fn parse(accelerator: &str) -> Option<Self> {
        let mut parts: Vec<_> = accelerator.split('+').collect();
        let vk = key_of(parts.pop()?)?;
        let mut modifiers = 0;
        for part in parts {
            modifiers |= match part {
                "Ctrl" => MOD_CONTROL,
                "Alt" => MOD_ALT,
                "Shift" => MOD_SHIFT,
                _ => return None,
            };
        }
        let is_allowed = modifiers & (MOD_CONTROL | MOD_ALT) != 0 && vk != VK_F12;
        is_allowed.then_some(Self { modifiers, vk })
    }
}

/// The names of `KeyboardEvent.code`.
fn key_of(code: &str) -> Option<u16> {
    let one = |text: &str| <[u8; 1]>::try_from(text.as_bytes()).ok().map(|[byte]| byte);
    if let Some(letter) = code.strip_prefix("Key").and_then(one) {
        return letter.is_ascii_uppercase().then_some(u16::from(letter));
    }
    if let Some(digit) = code.strip_prefix("Digit").and_then(one) {
        return digit.is_ascii_digit().then_some(u16::from(digit));
    }
    if let Some(digit) = code.strip_prefix("Numpad").and_then(one) {
        let digit = digit.is_ascii_digit().then(|| u16::from(digit - b'0'));
        return digit.map(|digit| VK_NUMPAD0 + digit);
    }
    if let Some(number) = code
        .strip_prefix('F')
        .and_then(|text| text.parse::<u16>().ok())
    {
        return (1..=24).contains(&number).then(|| VK_F1 + number - 1);
    }
    let vk = match code {
        "Space" => VK_SPACE,
        "Enter" => VK_RETURN,
        "Tab" => VK_TAB,
        "Escape" => VK_ESCAPE,
        "Backspace" => VK_BACK,
        "Insert" => VK_INSERT,
        "Delete" => VK_DELETE,
        "Home" => VK_HOME,
        "End" => VK_END,
        "PageUp" => VK_PRIOR,
        "PageDown" => VK_NEXT,
        "ArrowUp" => VK_UP,
        "ArrowDown" => VK_DOWN,
        "ArrowLeft" => VK_LEFT,
        "ArrowRight" => VK_RIGHT,
        "Minus" => VK_OEM_MINUS,
        "Equal" => VK_OEM_PLUS,
        "Comma" => VK_OEM_COMMA,
        "Period" => VK_OEM_PERIOD,
        // These have another number on some keyboards, so the place of the key decides.
        "Semicolon" => at_place(0x27)?,
        "Quote" => at_place(0x28)?,
        "Backquote" => at_place(0x29)?,
        "BracketLeft" => at_place(0x1A)?,
        "BracketRight" => at_place(0x1B)?,
        "Backslash" => at_place(0x2B)?,
        "Slash" => at_place(0x35)?,
        "IntlBackslash" => at_place(0x56)?,
        _ => return None,
    };
    Some(vk)
}

fn at_place(scan: u32) -> Option<u16> {
    let vk = unsafe { MapVirtualKeyW(scan, MAPVK_VSC_TO_VK) };
    u16::try_from(vk).ok().filter(|&vk| vk != 0)
}

pub fn is_down(vk: u16) -> bool {
    unsafe { GetAsyncKeyState(i32::from(vk)) < 0 }
}

pub fn event(vk: u16, down: bool) -> INPUT {
    let mut flags = if down { 0 } else { KEYEVENTF_KEYUP };
    if matches!(
        vk,
        VK_INSERT
            | VK_DELETE
            | VK_HOME
            | VK_END
            | VK_LEFT
            | VK_RIGHT
            | VK_UP
            | VK_DOWN
            | VK_RCONTROL
            | VK_RMENU
            | VK_LWIN
            | VK_RWIN
    ) {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    let scan = unsafe { MapVirtualKeyW(u32::from(vk), MAPVK_VK_TO_VSC) } as u16;
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: scan,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: ENGINE_TAG,
            },
        },
    }
}

/// The events are inserted as one block, so real key presses cannot land between them.
pub fn send(events: &[INPUT]) -> bool {
    let sent = unsafe {
        SendInput(
            events.len() as u32,
            events.as_ptr(),
            size_of::<INPUT>() as i32,
        )
    };
    sent as usize == events.len()
}

const MODIFIERS: [u16; 6] = [
    VK_LCONTROL,
    VK_RCONTROL,
    VK_LSHIFT,
    VK_RSHIFT,
    VK_LMENU,
    VK_RMENU,
];

/// `modifier + key`, sent while the user may still hold the keys of the shortcut.
///
/// Some apps look at the modifiers when they get to the key, not when it was sent. So the
/// modifiers stay as the app needs them until [`Chord::finish`].
pub struct Chord {
    modifier: u16,
    /// The other side of `modifier`, if the user holds it.
    held_side: Option<u16>,
    lifted: Vec<u16>,
}

impl Chord {
    pub fn press(modifier: u16, key: u16, trigger: u16) -> Self {
        let family = if modifier == VK_SHIFT {
            [VK_LSHIFT, VK_RSHIFT]
        } else {
            [VK_LCONTROL, VK_RCONTROL]
        };
        // The side that the user does not hold: letting go of the other one changes nothing.
        let (modifier, held_side) = if is_down(family[0]) {
            (family[1], Some(family[0]))
        } else {
            (family[0], is_down(family[1]).then_some(family[1]))
        };
        let lifted: Vec<u16> = MODIFIERS
            .into_iter()
            .filter(|&vk| is_down(vk) && !family.contains(&vk))
            .collect();

        let mut events = Vec::new();
        if is_down(trigger) {
            events.push(event(trigger, false));
        }
        events.push(event(modifier, true));
        if has_alt(&lifted) {
            events.extend(MASK.map(|down| event(VK_MASK, down)));
        }
        events.extend(lifted.iter().map(|&vk| event(vk, false)));
        events.extend([event(key, true), event(key, false)]);
        send(&events);
        Self {
            modifier,
            held_side,
            lifted,
        }
    }

    /// Puts the lifted modifiers back, except those the user let go in the meantime.
    pub fn finish(self, held: &Held) {
        let back: Vec<u16> = self
            .lifted
            .into_iter()
            .filter(|vk| !held.released_by_user.contains(vk))
            .collect();
        let mut events: Vec<_> = back.iter().map(|&vk| event(vk, true)).collect();
        if has_alt(&back) {
            events.extend(MASK.map(|down| event(VK_MASK, down)));
        }
        events.push(event(self.modifier, false));
        // Windows matches shortcuts against its own note of the modifiers, and the release of one
        // side clears it for both. Without this the next shortcut is missed while Ctrl stays down.
        events.extend(
            self.held_side
                .filter(|vk| !held.released_by_user.contains(vk))
                .map(|vk| event(vk, true)),
        );
        send(&events);
    }
}

const MASK: [bool; 2] = [true, false];

fn has_alt(keys: &[u16]) -> bool {
    keys.iter().any(|vk| [VK_LMENU, VK_RMENU].contains(vk))
}

/// Follows the order of key events while a shortcut runs. A key that the user released before
/// the engine pressed it again would stay down forever, so it is released once more.
#[derive(Default)]
pub struct Held {
    released_by_user: Vec<u16>,
}

impl Held {
    /// Returns the key to release, if any.
    pub fn observe(&mut self, vk: u16, down: bool, from_engine: bool) -> Option<u16> {
        match (from_engine, down) {
            (false, true) => self.released_by_user.retain(|&key| key != vk),
            (false, false) => self.released_by_user.push(vk),
            (true, true) if self.released_by_user.contains(&vk) => return Some(vk),
            _ => {}
        }
        None
    }
}

/// Raw input reports both Shift keys as one, so the scan code decides.
pub fn left_or_right(vk: u16, scan: u16, extended: bool) -> u16 {
    match vk {
        VK_SHIFT if scan == 0x36 => VK_RSHIFT,
        VK_SHIFT => VK_LSHIFT,
        VK_CONTROL if extended => VK_RCONTROL,
        VK_CONTROL => VK_LCONTROL,
        VK_MENU if extended => VK_RMENU,
        VK_MENU => VK_LMENU,
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_of_the_page_become_keys() {
        let read = |name| Shortcut::parse(name).map(|found| (found.modifiers, found.vk));
        assert_eq!(
            read("Ctrl+Shift+KeyC"),
            Some((MOD_CONTROL | MOD_SHIFT, VK_C))
        );
        assert_eq!(read("Alt+KeyV"), Some((MOD_ALT, VK_V)));
        assert_eq!(read("Ctrl+Alt+Digit7"), Some((MOD_CONTROL | MOD_ALT, VK_7)));
        assert_eq!(
            read("Ctrl+Shift+Space"),
            Some((MOD_CONTROL | MOD_SHIFT, VK_SPACE))
        );
        assert_eq!(read("Alt+F1"), Some((MOD_ALT, VK_F1)));
        assert_eq!(read("Alt+F24"), Some((MOD_ALT, VK_F24)));
        assert_eq!(read("Ctrl+Numpad9"), Some((MOD_CONTROL, VK_NUMPAD9)));
    }

    #[test]
    fn unsafe_and_unknown_names_are_refused() {
        let refused = [
            "KeyC",
            "Shift+KeyC",
            "Ctrl+F12",
            "Meta+KeyC",
            "Ctrl+Keyc",
            "Ctrl+KeyCC",
            "Ctrl+F25",
            "Ctrl+F0",
            "Ctrl+",
            "",
            "Ctrl+Shift",
            "Ctrl+Digit",
            "Ctrl+Key가",
        ];
        for name in refused {
            assert_eq!(Shortcut::parse(name), None, "{name}");
        }
    }

    #[test]
    fn a_key_released_before_the_engine_pressed_it_is_released_again() {
        let mut held = Held::default();
        assert_eq!(held.observe(VK_LSHIFT, false, false), None);
        assert_eq!(held.observe(VK_LSHIFT, true, true), Some(VK_LSHIFT));
    }

    #[test]
    fn a_key_the_user_still_holds_stays_down() {
        let mut held = Held::default();
        assert_eq!(held.observe(VK_LSHIFT, true, true), None);
        assert_eq!(held.observe(VK_LSHIFT, false, false), None);
        assert_eq!(held.observe(VK_LSHIFT, true, false), None);
        assert_eq!(held.observe(VK_LSHIFT, true, true), None);
    }
}
