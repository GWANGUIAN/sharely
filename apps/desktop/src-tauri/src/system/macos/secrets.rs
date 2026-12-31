//! Secrets that only this app can read. They are sealed with a random key, which is in the keychain.

use std::sync::{Mutex, PoisonError};

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use objc2::rc::Retained;
use objc2_foundation::{NSData, NSString, ns_string};

use super::ffi::*;
use super::shell::bundle_id;
use crate::system::{APP_ID, UnsealError};

const NONCE_LENGTH: usize = 24;
const NOT_FOUND: i32 = -25300;
/// Where the key can be. A new version uses the free place: see `handover`.
const PLACES: [&str; 2] = ["key", "key 2"];

pub type Key = [u8; 32];

pub fn random_key() -> Key {
    random()
}

fn random<const LENGTH: usize>() -> [u8; LENGTH] {
    let mut bytes = [0; LENGTH];
    let status = unsafe { SecRandomCopyBytes(kSecRandomDefault, LENGTH, bytes.as_mut_ptr()) };
    // Going on with a key that others can guess would be worse.
    assert_eq!(status, 0, "the system has no random numbers");
    bytes
}

/// Nothing when the keychain cannot be used, for example while it is locked.
pub fn protect(value: &[u8]) -> Option<Vec<u8>> {
    let key = match key() {
        Ok(Some(key)) => key,
        Ok(None) => make_key()?,
        Err(Refused) => return None,
    };
    seal(&key, value)
}

pub fn unprotect(sealed: &[u8]) -> Result<Vec<u8>, UnsealError> {
    match key() {
        Ok(Some(key)) => unseal(&key, sealed).ok_or(UnsealError::Broken),
        // The key is gone, for example on a new Mac, so this can never be read again.
        Ok(None) => Err(UnsealError::Broken),
        Err(Refused) => Err(UnsealError::Unavailable),
    }
}

/// The name of the app is part of it, so that nothing else can be passed off as a secret.
fn seal(key: &Key, value: &[u8]) -> Option<Vec<u8>> {
    let nonce = random::<NONCE_LENGTH>();
    let payload = Payload {
        msg: value,
        aad: APP_ID.as_bytes(),
    };
    let cipher = XChaCha20Poly1305::new(key.into());
    let sealed = cipher.encrypt(&XNonce::from(nonce), payload).ok()?;
    Some([nonce.as_slice(), &sealed].concat())
}

fn unseal(key: &Key, sealed: &[u8]) -> Option<Vec<u8>> {
    let (nonce, sealed) = sealed.split_first_chunk::<NONCE_LENGTH>()?;
    let payload = Payload {
        msg: sealed,
        aad: APP_ID.as_bytes(),
    };
    let cipher = XChaCha20Poly1305::new(key.into());
    cipher.decrypt(&XNonce::from(*nonce), payload).ok()
}

/// The keychain has not given an answer, so nobody knows whether there is a key.
#[derive(Debug, PartialEq, Eq)]
struct Refused;

static KEY: Mutex<Option<Key>> = Mutex::new(None);

/// The key, if this version has one that a new version will need.
pub fn key_for_handover() -> Option<Key> {
    key().ok().flatten()
}

fn key() -> Result<Option<Key>, Refused> {
    let mut known = KEY.lock().unwrap_or_else(PoisonError::into_inner);
    if known.is_none() {
        *known = match bundle_id() {
            Some(service) => read_item(&service)?,
            None => development::read(),
        };
    }
    Ok(*known)
}

fn make_key() -> Option<Key> {
    let mut known = KEY.lock().unwrap_or_else(PoisonError::into_inner);
    if known.is_none() {
        let key = random_key();
        let is_kept = match bundle_id() {
            Some(service) => add_item(&service, &key),
            None => development::write(&key),
        };
        *known = is_kept.then_some(key);
    }
    *known
}

/// What a query says about one item of this app.
fn item(service: &str, place: &str) -> Vec<(Ref, Retained<NSString>)> {
    unsafe {
        vec![
            (kSecAttrService, NSString::from_str(service)),
            (kSecAttrAccount, NSString::from_str(place)),
        ]
    }
}

fn query(item: &[(Ref, Retained<NSString>)], more: &[(Ref, Ref)]) -> Owned {
    let mut entries = vec![unsafe { (kSecClass, kSecClassGenericPassword) }];
    entries.extend(item.iter().map(|(name, value)| (*name, bridged(&**value))));
    entries.extend(more);
    dictionary(&entries)
}

/// The system asks the person only when no place can be read without it. An item of an older version
/// may still be next to ours.
fn read_item(service: &str) -> Result<Option<Key>, Refused> {
    match without_questions(|| read_places(service)) {
        Err(Refused) => read_places(service),
        answer => answer,
    }
}

fn read_places(service: &str) -> Result<Option<Key>, Refused> {
    let mut answer = Ok(None);
    for place in PLACES {
        match read_place(service, place) {
            Ok(None) => {}
            Err(Refused) => answer = Err(Refused),
            found => return found,
        }
    }
    answer
}

fn read_place(service: &str, place: &str) -> Result<Option<Key>, Refused> {
    let item = item(service, place);
    let query = query(&item, &[unsafe { (kSecReturnData, kCFBooleanTrue) }]);
    let mut found: Ref = std::ptr::null();
    let status = unsafe { SecItemCopyMatching(query.0, &mut found) };
    let found = Owned(found);
    match status {
        0 if !found.0.is_null() => {
            let data = unsafe { &*found.0.cast::<NSData>() };
            data.to_vec().try_into().map(Some).map_err(|_| Refused)
        }
        NOT_FOUND => Ok(None),
        _ => Err(Refused),
    }
}

/// The keychain says no instead of opening a window.
fn without_questions<Answer>(act: impl FnOnce() -> Answer) -> Answer {
    unsafe { SecKeychainSetUserInteractionAllowed(0) };
    let answer = act();
    unsafe { SecKeychainSetUserInteractionAllowed(1) };
    answer
}

/// In the first place that is free.
fn add_item(service: &str, key: &Key) -> bool {
    PLACES.iter().any(|place| add_to_place(service, place, key))
}

fn add_to_place(service: &str, place: &str, key: &Key) -> bool {
    let item = item(service, place);
    let data = NSData::with_bytes(key);
    let more = unsafe {
        [
            (kSecAttrLabel, bridged(ns_string!("Sharely"))),
            (kSecValueData, bridged(&*data)),
        ]
    };
    unsafe { SecItemAdd(query(&item, &more).0, std::ptr::null_mut()) == 0 }
}

/// In the new version: keeps the key as its own, next to the item of the old one.
pub fn keep_handed_over(service: &str, key: &Key) -> bool {
    without_questions(|| add_item(service, key) && read_places(service) == Ok(Some(*key)))
}

/// In the old version, which alone may remove its item. That of the new one refuses this.
pub fn forget_item(service: &str) {
    without_questions(|| {
        for place in PLACES {
            if matches!(read_place(service, place), Ok(Some(_))) {
                unsafe { SecItemDelete(query(&item(service, place), &[]).0) };
            }
        }
    });
}

/// Tests and `pnpm dev` run without a bundle. The keychain asks the person about every new build of
/// such a program, so their key is in a file. An installed app never comes here.
mod development {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    use std::path::PathBuf;

    use super::Key;
    use crate::system::APP_ID;

    fn path() -> Option<PathBuf> {
        let home = std::env::home_dir()?;
        let folder = home.join("Library/Application Support");
        Some(folder.join(format!("{APP_ID}.dev")).join("key"))
    }

    pub fn read() -> Option<Key> {
        std::fs::read(path()?).ok()?.try_into().ok()
    }

    pub fn write(key: &Key) -> bool {
        let write = || {
            let path = path()?;
            std::fs::create_dir_all(path.parent()?).ok()?;
            let mut options = std::fs::OpenOptions::new();
            options.write(true).create(true).truncate(true).mode(0o600);
            options.open(path).ok()?.write_all(key).ok()
        };
        write().is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sealed_secret_is_only_readable_as_a_whole_and_with_its_key() {
        let key = random_key();
        let sealed = seal(&key, b"secret").expect("seals");
        assert_eq!(unseal(&key, &sealed), Some(b"secret".to_vec()));
        assert_ne!(seal(&key, b"secret"), Some(sealed.clone()));
        assert_eq!(unseal(&random_key(), &sealed), None);
        for index in [0, NONCE_LENGTH, sealed.len() - 1] {
            let mut changed = sealed.clone();
            changed[index] ^= 1;
            assert_eq!(unseal(&key, &changed), None);
        }
        assert_eq!(unseal(&key, b"short"), None);
    }

    #[test]
    fn the_keychain_keeps_the_key() {
        let service = format!("{APP_ID}.test.{}", std::process::id());
        let (key, handed_over) = (random_key(), random_key());
        assert_eq!(read_item(&service), Ok(None));
        assert!(add_item(&service, &key));
        let kept = read_item(&service);
        // The place of the old version is taken, so there is one more and no third.
        let is_next_to_it = add_item(&service, &handed_over);
        let second = read_place(&service, PLACES[1]);
        let is_full = !add_item(&service, &handed_over);
        forget_item(&service);
        assert_eq!(kept, Ok(Some(key)));
        assert!(is_next_to_it && is_full);
        assert_eq!(second, Ok(Some(handed_over)));
        assert_eq!(read_item(&service), Ok(None));
    }
}
