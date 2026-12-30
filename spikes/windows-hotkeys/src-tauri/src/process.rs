//! Facts about the window in front.

use std::ptr::null_mut;

use serde::Serialize;
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, HWND};
use windows_sys::Win32::Security::{
    GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TOKEN_MANDATORY_LABEL,
    TOKEN_QUERY, TokenIntegrityLevel,
};
use windows_sys::Win32::System::Threading::{
    OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetForegroundWindow, GetWindowThreadProcessId,
};

const HIGH_INTEGRITY: u32 = 0x3000;

#[derive(Clone, Debug, Default, Serialize)]
pub struct Target {
    #[serde(skip)]
    pub window: isize,
    pub pid: u32,
    /// Lowercase file name such as `chrome.exe`.
    pub exe: String,
    pub class: String,
    pub elevated: bool,
}

impl Target {
    pub fn foreground() -> Self {
        Self::of(unsafe { GetForegroundWindow() })
    }

    pub fn of(window: HWND) -> Self {
        let pid = pid_of(window);
        let mut class = [0u16; 128];
        let length = unsafe { GetClassNameW(window, class.as_mut_ptr(), 128) };
        Self {
            window: window as isize,
            pid,
            exe: exe_of(pid),
            class: String::from_utf16_lossy(&class[..length.max(0) as usize]),
            elevated: pid != 0 && is_elevated(pid),
        }
    }

    /// Ctrl+C without a selection interrupts the running program in these windows.
    pub fn is_terminal(&self) -> bool {
        ["CASCADIA_HOSTING_WINDOW_CLASS", "ConsoleWindowClass"].contains(&self.class.as_str())
    }
}

pub fn pid_of(window: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(window, &mut pid) };
    pid
}

pub fn exe_of(pid: u32) -> String {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return String::new();
        }
        let mut path = [0u16; 1024];
        let mut length = 1024;
        let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut length);
        CloseHandle(process);
        if ok == 0 {
            return String::new();
        }
        let path = String::from_utf16_lossy(&path[..length as usize]);
        path.rsplit('\\').next().unwrap_or_default().to_lowercase()
    }
}

/// A process whose token cannot be read is treated as elevated.
fn is_elevated(pid: u32) -> bool {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return true;
        }
        let mut token: HANDLE = null_mut();
        let opened = OpenProcessToken(process, TOKEN_QUERY, &mut token);
        CloseHandle(process);
        if opened == 0 {
            return true;
        }
        let mut buffer = [0u64; 16];
        let mut size = 0;
        let read = GetTokenInformation(
            token,
            TokenIntegrityLevel,
            buffer.as_mut_ptr().cast(),
            size_of_val(&buffer) as u32,
            &mut size,
        );
        CloseHandle(token);
        if read == 0 {
            return true;
        }
        let sid = (*buffer.as_ptr().cast::<TOKEN_MANDATORY_LABEL>()).Label.Sid;
        let last = u32::from(*GetSidSubAuthorityCount(sid)) - 1;
        *GetSidSubAuthority(sid, last) >= HIGH_INTEGRITY
    }
}
