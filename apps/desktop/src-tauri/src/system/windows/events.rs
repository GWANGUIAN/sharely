//! What Windows tells every program: waking up, the network, the theme and the scale.

use std::ptr::{null, null_mut};
use std::sync::OnceLock;

use windows_sys::Win32::Foundation::{HANDLE, HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::NetworkManagement::IpHelper::NotifyNetworkConnectivityHintChange;
use windows_sys::Win32::Networking::WinSock::{
    NL_NETWORK_CONNECTIVITY_HINT, NetworkConnectivityLevelHintNone,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Power::RegisterSuspendResumeNotification;
use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

use super::clipboard::wide;
use super::registry;
use crate::system::{SystemEvent, TrayLook};

type Sink = Box<dyn Fn(SystemEvent) + Send + Sync>;
static SINK: OnceLock<Sink> = OnceLock::new();

/// Once per program. `sink` is called on threads of its own.
pub fn watch(sink: impl Fn(SystemEvent) + Send + Sync + 'static) {
    if SINK.set(Box::new(sink)).is_err() {
        return;
    }
    std::thread::spawn(|| unsafe {
        let window = create_window();
        RegisterSuspendResumeNotification(window as HANDLE, DEVICE_NOTIFY_WINDOW_HANDLE);
        let mut message = std::mem::zeroed::<MSG>();
        while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {
            DispatchMessageW(&message);
        }
    });
    let mut handle = null_mut();
    // Runs until the program ends.
    unsafe { NotifyNetworkConnectivityHintChange(Some(on_network), null(), false, &mut handle) };
}

fn emit(event: SystemEvent) {
    if let Some(sink) = SINK.get() {
        sink(event);
    }
}

/// Never shown. Windows that are only for messages do not hear what goes to every window.
unsafe fn create_window() -> HWND {
    let class = wide("SharelySystemEvents");
    unsafe {
        let instance = GetModuleHandleW(null());
        let definition = WNDCLASSW {
            lpfnWndProc: Some(window_proc),
            hInstance: instance,
            lpszClassName: class.as_ptr(),
            ..std::mem::zeroed()
        };
        RegisterClassW(&definition);
        CreateWindowExW(
            WS_EX_TOOLWINDOW,
            class.as_ptr(),
            null(),
            WS_POPUP,
            0,
            0,
            0,
            0,
            null_mut(),
            null_mut(),
            instance,
            null(),
        )
    }
}

unsafe extern "system" fn window_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match message {
        WM_POWERBROADCAST => {
            // The first comes at every wake-up, the second only with a person in front of it.
            if matches!(wparam as u32, PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMESUSPEND) {
                emit(SystemEvent::Woke);
            }
            1
        }
        WM_SETTINGCHANGE | WM_DISPLAYCHANGE | WM_DPICHANGED => {
            emit(SystemEvent::LookChanged);
            0
        }
        _ => unsafe { DefWindowProcW(hwnd, message, wparam, lparam) },
    }
}

unsafe extern "system" fn on_network(
    _: *const core::ffi::c_void,
    hint: NL_NETWORK_CONNECTIVITY_HINT,
) {
    let is_off = hint.ConnectivityLevel == NetworkConnectivityLevelHintNone;
    emit(if is_off {
        SystemEvent::Offline
    } else {
        SystemEvent::Online
    });
}

/// The theme of the taskbar is another one than that of apps.
pub fn tray_look() -> TrayLook {
    const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
    let is_light = registry::read(KEY, "SystemUsesLightTheme")
        .and_then(|bytes| bytes.first().copied())
        .is_some_and(|value| value != 0);
    let size = unsafe {
        let taskbar = FindWindowW(wide("Shell_TrayWnd").as_ptr(), null());
        let dpi = match GetDpiForWindow(taskbar) {
            0 => USER_DEFAULT_SCREEN_DPI, // Explorer is starting again.
            dpi => dpi,
        };
        GetSystemMetricsForDpi(SM_CXSMICON, dpi)
    };
    let size = size.max(16) as u32;
    TrayLook { is_light, size }
}
