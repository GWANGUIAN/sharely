//! Shortcut rules and synthetic key input.

use std::sync::atomic::{AtomicUsize, Ordering};

use serde::{Deserialize, Serialize};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;

/// Marks input sent by the engine.
pub const ENGINE_TAG: usize = 0x5348_5259;
/// Marks input sent by the test runner, which stands in for the user.
pub const RUNNER_TAG: usize = 0x5445_5354;
static TAG: AtomicUsize = AtomicUsize::new(ENGINE_TAG);

pub fn act_as_runner() {
    TAG.store(RUNNER_TAG, Ordering::SeqCst);
}

/// An unassigned key. It stops a lone Alt release from opening the menu bar.
const VK_MASK: u16 = 0xE8;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Shortcut {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub win: bool,
    pub vk: u16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Invalid {
    NoModifier,
    WindowsKey,
    F12,
    BasicShortcut,
    SameForBoth,
}

impl Shortcut {
    pub const fn ctrl_shift(vk: u16) -> Self {
        Self {
            ctrl: true,
            alt: false,
            shift: true,
            win: false,
            vk,
        }
    }

    pub fn modifiers(self) -> u32 {
        let mut flags = MOD_NOREPEAT;
        for (on, flag) in [
            (self.ctrl, MOD_CONTROL),
            (self.alt, MOD_ALT),
            (self.shift, MOD_SHIFT),
            (self.win, MOD_WIN),
        ] {
            if on {
                flags |= flag;
            }
        }
        flags
    }

    pub fn validate(self) -> Result<(), Invalid> {
        if self.win {
            Err(Invalid::WindowsKey)
        } else if self.vk == VK_F12 {
            Err(Invalid::F12)
        } else if !self.ctrl && !self.alt {
            Err(Invalid::NoModifier)
        } else if self.ctrl && !self.alt && !self.shift {
            Err(Invalid::BasicShortcut)
        } else {
            Ok(())
        }
    }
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
    keyboard(KEYBDINPUT {
        wVk: vk,
        wScan: scan,
        dwFlags: flags,
        time: 0,
        dwExtraInfo: TAG.load(Ordering::SeqCst),
    })
}

pub fn unicode(unit: u16, down: bool) -> INPUT {
    let flags = KEYEVENTF_UNICODE | if down { 0 } else { KEYEVENTF_KEYUP };
    keyboard(KEYBDINPUT {
        wVk: 0,
        wScan: unit,
        dwFlags: flags,
        time: 0,
        dwExtraInfo: TAG.load(Ordering::SeqCst),
    })
}

fn keyboard(ki: KEYBDINPUT) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki },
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

    const C: u16 = b'C' as u16;

    #[test]
    fn default_and_alternatives_are_allowed() {
        let base = Shortcut::ctrl_shift(C);
        assert_eq!(base.validate(), Ok(()));
        assert_eq!(
            Shortcut {
                ctrl: false,
                shift: false,
                alt: true,
                ..base
            }
            .validate(),
            Ok(())
        );
        assert_eq!(
            Shortcut {
                shift: false,
                alt: true,
                ..base
            }
            .validate(),
            Ok(())
        );
    }

    #[test]
    fn unsafe_shortcuts_are_rejected() {
        let base = Shortcut::ctrl_shift(C);
        assert_eq!(
            Shortcut { win: true, ..base }.validate(),
            Err(Invalid::WindowsKey)
        );
        assert_eq!(
            Shortcut { vk: VK_F12, ..base }.validate(),
            Err(Invalid::F12)
        );
        assert_eq!(
            Shortcut {
                shift: false,
                ..base
            }
            .validate(),
            Err(Invalid::BasicShortcut)
        );
        assert_eq!(
            Shortcut {
                ctrl: false,
                ..base
            }
            .validate(),
            Err(Invalid::NoModifier)
        );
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
