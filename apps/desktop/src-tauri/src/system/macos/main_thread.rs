//! Carbon and parts of AppKit only work on the main thread.

use std::sync::mpsc;
use std::time::Duration;

use dispatch2::DispatchQueue;
use objc2::MainThreadMarker;

/// The main thread waits for the engine while the app quits. Then nobody needs the answer.
const LIMIT: Duration = Duration::from_secs(2);

/// Nothing when the main thread is busy for too long. The work may still happen later.
pub fn on_main<Value: Send + 'static>(
    work: impl FnOnce(MainThreadMarker) -> Value + Send + 'static,
) -> Option<Value> {
    if let Some(marker) = MainThreadMarker::new() {
        return Some(work(marker));
    }
    let (sender, receiver) = mpsc::channel();
    DispatchQueue::main().exec_async(move || {
        if let Some(marker) = MainThreadMarker::new() {
            let _ = sender.send(work(marker)); // Fails when nobody waits any more.
        }
    });
    receiver.recv_timeout(LIMIT).ok()
}
