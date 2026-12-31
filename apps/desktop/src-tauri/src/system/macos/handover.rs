//! The key of this app for the version that replaces it. The keychain ties an item to the very build
//! that has saved it, as long as there is no paid certificate, and would ask the person for the
//! password after every update. See "키 보관" in docs/architecture/security.md.

use std::io::{Read, Write};
use std::process::{Command, ExitCode, Stdio};
use std::ptr::null;

use objc2_foundation::NSNumber;

use super::ffi::*;
use super::secrets::{Key, forget_item, keep_handed_over, key_for_handover};
use super::shell::bundle_id;

const ARGUMENT: &str = "--take-over-key";

/// What the old version needs. It has to be taken before the new one is in its place: the system
/// cannot say how a running program is signed once its file is gone.
pub struct Handover(Option<Prepared>);

struct Prepared {
    service: String,
    key: Key,
    requirement: Owned,
}

impl Handover {
    pub fn prepare() -> Self {
        let prepare = || {
            Some(Prepared {
                service: bundle_id()?,
                key: key_for_handover()?,
                requirement: own_requirement()?,
            })
        };
        Self(prepare())
    }

    /// Once the new version is in its place. If this fails, the system asks the person.
    pub fn finish(self) {
        if let Some(prepared) = self.0
            && give(&prepared).is_some()
        {
            forget_item(&prepared.service);
        }
    }
}

/// Nothing unless the new version has said that it keeps the key.
fn give(prepared: &Prepared) -> Option<()> {
    let mut new_version = Command::new(std::env::current_exe().ok()?)
        .arg(ARGUMENT)
        .stdin(Stdio::piped())
        .spawn()
        .ok()?;
    let mut pipe = new_version.stdin.take()?;
    // Another program could have taken the place of the new version since its signature was checked.
    let is_given = is_signed_like(&prepared.requirement, new_version.id())
        && pipe.write_all(&prepared.key).is_ok();
    drop(pipe);
    (new_version.wait().ok()?.success() && is_given).then_some(())
}

/// In the new version, before anything else. Nothing when this is a normal start.
pub fn take_over_key() -> Option<ExitCode> {
    if std::env::args().nth(1)? != ARGUMENT {
        return None;
    }
    let mut key = Key::default();
    let is_kept = std::io::stdin().read_exact(&mut key).is_ok()
        && bundle_id().is_some_and(|service| keep_handed_over(&service, &key));
    Some(if is_kept {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    })
}

fn copied(copy: impl FnOnce(*mut Ref) -> i32) -> Option<Owned> {
    let mut value: Ref = null();
    let status = copy(&mut value);
    let value = Owned(value);
    (status == 0 && !value.0.is_null()).then_some(value)
}

/// The name and the certificate of this program.
fn own_requirement() -> Option<Owned> {
    let own = copied(|out| unsafe { SecCodeCopySelf(0, out) })?;
    copied(|out| unsafe { SecCodeCopyDesignatedRequirement(own.0, 0, out) })
}

fn is_signed_like(requirement: &Owned, process: u32) -> bool {
    let Ok(process) = i32::try_from(process) else {
        return false;
    };
    let process = NSNumber::new_i32(process);
    let which = dictionary(&[(unsafe { kSecGuestAttributePid }, bridged(&*process))]);
    copied(|out| unsafe { SecCodeCopyGuestWithAttributes(null(), which.0, 0, out) })
        .is_some_and(|other| unsafe { SecCodeCheckValidity(other.0, 0, requirement.0) } == 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_same_app_is_trusted() {
        let own = own_requirement().expect("every program is signed on this processor");
        assert!(is_signed_like(&own, std::process::id()));
        // launchd, from Apple, and a process that does not exist.
        assert!(!is_signed_like(&own, 1));
        assert!(!is_signed_like(&own, i32::MAX as u32));
    }
}
