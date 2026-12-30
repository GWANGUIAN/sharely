//! Notifications. The person has to allow them once.

use std::sync::mpsc;
use std::time::Duration;

use block2::{DynBlock, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::{Bool, ProtocolObject};
use objc2::{AnyThread, DefinedClass, define_class, msg_send};
use objc2_foundation::{NSArray, NSError, NSObject, NSObjectProtocol, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNAuthorizationStatus, UNMutableNotificationContent, UNNotification,
    UNNotificationDefaultActionIdentifier, UNNotificationPresentationOptions,
    UNNotificationRequest, UNNotificationResponse, UNNotificationSettings,
    UNUserNotificationCenter, UNUserNotificationCenterDelegate,
};

use super::shell::is_bundled;
use crate::system::Permission;

/// The system answers at once, unless its service is starting again.
const LIMIT: Duration = Duration::from_secs(5);

type OnOpen = Box<dyn Fn(String) + Send + Sync>;

struct Ivars {
    on_open: OnOpen,
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements and Delegate does not implement Drop.
    #[unsafe(super(NSObject))]
    #[ivars = Ivars]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl UNUserNotificationCenterDelegate for Delegate {
        /// The page has decided already whether one is needed while the window is open.
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn will_present(
            &self,
            _center: &UNUserNotificationCenter,
            _notification: &UNNotification,
            done: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
        ) {
            done.call((
                UNNotificationPresentationOptions::Banner | UNNotificationPresentationOptions::List,
            ));
        }

        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn did_receive(
            &self,
            _center: &UNUserNotificationCenter,
            response: &UNNotificationResponse,
            done: &DynBlock<dyn Fn()>,
        ) {
            if &*response.actionIdentifier() == unsafe { UNNotificationDefaultActionIdentifier } {
                let id = response.notification().request().identifier();
                (self.ivars().on_open)(id.to_string());
            }
            done.call(());
        }
    }
);

pub struct Notifier {
    /// The system does not keep it. Nothing outside of a bundle, where asking would end the program.
    _delegate: Option<Retained<Delegate>>,
}

// SAFETY: The delegate is only kept here, and what is in it can be used from every thread.
unsafe impl Send for Notifier {}
unsafe impl Sync for Notifier {}

fn center() -> Option<Retained<UNUserNotificationCenter>> {
    is_bundled().then(UNUserNotificationCenter::currentNotificationCenter)
}

impl Notifier {
    /// `on_open` gets the ID of the notification that the person has clicked.
    pub fn new(on_open: impl Fn(String) + Send + Sync + 'static) -> Self {
        let delegate = center().map(|center| {
            let ivars = Ivars {
                on_open: Box::new(on_open),
            };
            let delegate = Delegate::alloc().set_ivars(ivars);
            let delegate: Retained<Delegate> = unsafe { msg_send![super(delegate), init] };
            center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
            delegate
        });
        Self {
            _delegate: delegate,
        }
    }

    /// Not on the main thread, because it waits for the system.
    pub fn permission(&self) -> Permission {
        let Some(center) = center() else {
            return Permission::Denied;
        };
        let (sender, answer) = mpsc::channel();
        let block = RcBlock::new(move |settings: std::ptr::NonNull<UNNotificationSettings>| {
            let _ = sender.send(unsafe { settings.as_ref() }.authorizationStatus());
        });
        center.getNotificationSettingsWithCompletionHandler(&block);
        match answer.recv_timeout(LIMIT) {
            Ok(UNAuthorizationStatus::NotDetermined) => Permission::NotAsked,
            Ok(UNAuthorizationStatus::Denied) | Err(_) => Permission::Denied,
            Ok(_) => Permission::Granted,
        }
    }

    /// Waits for the answer of the person. The system asks only once.
    pub fn request_permission(&self) -> Permission {
        if let Some(center) = center() {
            let (sender, answer) = mpsc::channel();
            let block = RcBlock::new(move |_: Bool, _: *mut NSError| {
                let _ = sender.send(());
            });
            center.requestAuthorizationWithOptions_completionHandler(
                UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
                &block,
            );
            let _ = answer.recv();
        }
        self.permission()
    }

    /// Replaces an earlier one with the same ID. Returns whether the system took it.
    pub fn show(&self, id: &str, title: &str, body: &str) -> bool {
        let Some(center) = center() else {
            return false;
        };
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(title));
        content.setBody(&NSString::from_str(body));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(id),
            &content,
            None,
        );
        let (sender, answer) = mpsc::channel();
        let block = RcBlock::new(move |error: *mut NSError| {
            let _ = sender.send(error.is_null());
        });
        center.addNotificationRequest_withCompletionHandler(&request, Some(&block));
        answer.recv_timeout(LIMIT).unwrap_or(false)
    }

    /// Nothing happens when the person has closed it already.
    pub fn dismiss(&self, id: &str) {
        if let Some(center) = center() {
            let ids = NSArray::from_retained_slice(&[NSString::from_str(id)]);
            center.removeDeliveredNotificationsWithIdentifiers(&ids);
        }
    }

    /// Nobody would answer a click any more once the app is gone.
    pub fn clear(&self) {
        if let Some(center) = center() {
            center.removeAllDeliveredNotifications();
        }
    }
}
