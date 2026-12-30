//! A transparent child window over the maximize button. It answers `HTMAXBUTTON`, which is how
//! Windows 11 knows where to show snap layouts.

use std::ptr::{null, null_mut};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicIsize, Ordering};

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    TME_LEAVE, TME_NONCLIENT, TRACKMOUSEEVENT, TrackMouseEvent,
};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

use super::clipboard::wide;

/// The web page cannot see the pointer here, so hover and press are reported to it.
pub type Report = Box<dyn Fn(&'static str) + Send + Sync>;

static OVERLAY: AtomicIsize = AtomicIsize::new(0);
static REPORT: OnceLock<Report> = OnceLock::new();

/// Must run on the thread that owns `parent`.
///
/// `window` is a window handle. The numbers are physical pixels inside it.
pub fn place_maximize_button(window: isize, [x, y, width, height]: [i32; 4], report: Report) {
    let _ = REPORT.set(report); // The first one stays, and does the same.
    let parent = window as HWND;
    let mut overlay = OVERLAY.load(Ordering::SeqCst) as HWND;
    unsafe {
        if overlay.is_null() {
            let class = wide("SharelySnapOverlay");
            let instance = GetModuleHandleW(null());
            let definition = WNDCLASSW {
                lpfnWndProc: Some(overlay_proc),
                hInstance: instance,
                hCursor: LoadCursorW(null_mut(), IDC_ARROW),
                lpszClassName: class.as_ptr(),
                ..std::mem::zeroed()
            };
            RegisterClassW(&definition);
            overlay = CreateWindowExW(
                0,
                class.as_ptr(),
                null(),
                WS_CHILD | WS_VISIBLE,
                x,
                y,
                width,
                height,
                parent,
                null_mut(),
                instance,
                null(),
            );
            OVERLAY.store(overlay as isize, Ordering::SeqCst);
        }
        SetWindowPos(
            overlay,
            HWND_TOP,
            x,
            y,
            width,
            height,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }
}

fn report(state: &'static str) {
    if let Some(report) = REPORT.get() {
        report(state);
    }
}

unsafe extern "system" fn overlay_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    unsafe {
        match message {
            WM_NCHITTEST => HTMAXBUTTON as LRESULT,
            WM_NCMOUSEMOVE => {
                let mut track = TRACKMOUSEEVENT {
                    cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                    dwFlags: TME_LEAVE | TME_NONCLIENT,
                    hwndTrack: hwnd,
                    dwHoverTime: 0,
                };
                TrackMouseEvent(&mut track);
                report("hover");
                DefWindowProcW(hwnd, message, wparam, lparam)
            }
            WM_NCMOUSELEAVE => {
                report("leave");
                0
            }
            WM_NCLBUTTONDOWN => {
                report("press");
                0
            }
            WM_NCLBUTTONUP => {
                report("hover");
                let parent = GetParent(hwnd);
                let command = if IsZoomed(parent) != 0 {
                    SC_RESTORE
                } else {
                    SC_MAXIMIZE
                };
                PostMessageW(parent, WM_SYSCOMMAND, command as WPARAM, 0);
                0
            }
            // The page below draws the button.
            WM_ERASEBKGND => 1,
            WM_PAINT => {
                windows_sys::Win32::Graphics::Gdi::ValidateRect(hwnd, null());
                0
            }
            _ => DefWindowProcW(hwnd, message, wparam, lparam),
        }
    }
}
