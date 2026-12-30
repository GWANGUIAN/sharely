//! What macOS tells programs: waking up and the network.

use std::ffi::{c_int, c_void};
use std::sync::atomic::{AtomicBool, Ordering};

use block2::RcBlock;
use dispatch2::DispatchQueue;
use objc2_app_kit::{NSWorkspace, NSWorkspaceDidWakeNotification};
use objc2_foundation::{NSActivityOptions, NSProcessInfo, ns_string};

use crate::system::SystemEvent;

#[link(name = "Network", kind = "framework")]
unsafe extern "C" {
    fn nw_path_monitor_create() -> *mut c_void;
    fn nw_path_monitor_set_queue(monitor: *mut c_void, queue: &DispatchQueue);
    fn nw_path_monitor_set_update_handler(
        monitor: *mut c_void,
        handler: &block2::Block<dyn Fn(*mut c_void)>,
    );
    fn nw_path_monitor_start(monitor: *mut c_void);
    fn nw_path_get_status(path: *mut c_void) -> c_int;
}

/// Once per program, until it ends. `sink` is called on the main thread.
pub fn watch(sink: impl Fn(SystemEvent) + Send + Sync + Clone + 'static) {
    // The system slows programs without a window down, and then content arrives late.
    let activity = NSProcessInfo::processInfo().beginActivityWithOptions_reason(
        NSActivityOptions::UserInitiatedAllowingIdleSystemSleep,
        ns_string!("Keeps the connection to the other devices"),
    );
    std::mem::forget(activity);

    let on_wake = sink.clone();
    let on_wake = RcBlock::new(move |_| on_wake(SystemEvent::Woke));
    let observer = unsafe {
        NSWorkspace::sharedWorkspace()
            .notificationCenter()
            .addObserverForName_object_queue_usingBlock(
                Some(NSWorkspaceDidWakeNotification),
                None,
                None,
                &on_wake,
            )
    };
    std::mem::forget(observer);

    // The first call only says how things are now.
    let is_known = AtomicBool::new(false);
    let on_path = RcBlock::new(move |path: *mut c_void| {
        const UNSATISFIED: c_int = 2;
        let is_off = unsafe { nw_path_get_status(path) } == UNSATISFIED;
        if is_known.swap(true, Ordering::Relaxed) {
            sink(if is_off {
                SystemEvent::Offline
            } else {
                SystemEvent::Online
            });
        }
    });
    unsafe {
        let monitor = nw_path_monitor_create();
        nw_path_monitor_set_queue(monitor, DispatchQueue::main());
        nw_path_monitor_set_update_handler(monitor, &on_path);
        nw_path_monitor_start(monitor);
    }
}
