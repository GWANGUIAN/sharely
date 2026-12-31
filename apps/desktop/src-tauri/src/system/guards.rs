//! The keys that the app in front must not get while a shortcut is held.
//!
//! They are registered like shortcuts, for that time only. A person seldom lets go of all keys at
//! once, so they also count with only some of the modifiers: otherwise the last key would repeat
//! as a plain letter, and an arrow would move the cursor to which the item belongs.

use super::Arrow;

/// Above every number that the page gives to a shortcut. Windows allows numbers up to 0xBFFF.
const FIRST: u32 = 0xB000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GuardKey {
    /// The last key of the shortcut itself.
    Trigger,
    Arrow(Arrow),
}

const KEYS: [GuardKey; 3] = [
    GuardKey::Trigger,
    GuardKey::Arrow(Arrow::Left),
    GuardKey::Arrow(Arrow::Right),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Guard {
    /// Under which it is registered.
    pub id: u32,
    pub key: GuardKey,
    pub modifiers: u32,
}

/// `modifiers` has one bit for each of them. The shortcut itself is registered already.
pub fn guards_of(modifiers: u32) -> Vec<Guard> {
    let mut subsets = vec![modifiers];
    while let Some(&last) = subsets.last()
        && last != 0
    {
        subsets.push((last - 1) & modifiers);
    }
    let all = KEYS
        .into_iter()
        .flat_map(|key| subsets.iter().map(move |&modifiers| (key, modifiers)));
    all.filter(|&(key, own)| key != GuardKey::Trigger || own != modifiers)
        .zip(FIRST..)
        .map(|((key, modifiers), id)| Guard { id, key, modifiers })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_key_is_kept_with_any_part_of_the_modifiers() {
        let guards = guards_of(0b110);
        let modifiers = |key| {
            let own = guards.iter().filter(|guard| guard.key == key);
            own.map(|guard| guard.modifiers).collect::<Vec<_>>()
        };
        assert_eq!(modifiers(GuardKey::Trigger), [0b100, 0b010, 0]);
        for arrow in [Arrow::Left, Arrow::Right] {
            let all = [0b110, 0b100, 0b010, 0];
            assert_eq!(modifiers(GuardKey::Arrow(arrow)), all);
        }
    }

    #[test]
    fn each_has_its_own_number_that_windows_allows() {
        let ids: Vec<_> = guards_of(0b1111).iter().map(|guard| guard.id).collect();
        assert_eq!(ids, (0xB000..0xB000 + 47).collect::<Vec<_>>());
    }
}
