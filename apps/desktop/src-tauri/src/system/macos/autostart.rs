//! Starting with the Mac. The system forgets it by itself when the app is deleted.

use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use objc2_foundation::NSAppleEventManager;

const ENABLED: isize = 1;

fn service() -> Retained<AnyObject> {
    unsafe { msg_send![class!(SMAppService), mainAppService] }
}

/// The person can also turn it off in the system settings.
pub fn is_autostart() -> bool {
    autoreleasepool(|_| {
        let status: isize = unsafe { msg_send![&*service(), status] };
        status == ENABLED
    })
}

/// Returns whether it worked.
pub fn set_autostart(on: bool) -> bool {
    if is_autostart() == on {
        return true;
    }
    autoreleasepool(|_| {
        let service = service();
        let error = std::ptr::null_mut::<*mut AnyObject>();
        unsafe {
            if on {
                msg_send![&*service, registerAndReturnError: error]
            } else {
                msg_send![&*service, unregisterAndReturnError: error]
            }
        }
    })
}

/// Whether the system has started the app after the login. It cannot pass an argument for that, but
/// says so in the event that opens the app. Only during the start, on the main thread.
pub fn is_login_start() -> bool {
    let code = |name: &[u8; 4]| u32::from_be_bytes(*name);
    autoreleasepool(|_| {
        let event = NSAppleEventManager::sharedAppleEventManager().currentAppleEvent();
        event.is_some_and(|event| {
            let (id, reason): (u32, Option<Retained<AnyObject>>) = unsafe {
                (
                    msg_send![&*event, eventID],
                    msg_send![&*event, paramDescriptorForKeyword: code(b"prdt")],
                )
            };
            let reason: Option<u32> =
                reason.map(|reason| unsafe { msg_send![&*reason, enumCodeValue] });
            id == code(b"oapp") && reason == Some(code(b"lgit"))
        })
    })
}
