//! Facts about other programs and their windows.

use std::path::Path;
use std::ptr::{null_mut, slice_from_raw_parts};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM};
use windows_sys::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
use windows_sys::Win32::Security::{
    GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TOKEN_MANDATORY_LABEL,
    TOKEN_QUERY, TokenIntegrityLevel,
};
use windows_sys::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};
use windows_sys::Win32::System::Threading::{
    OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::*;
use windows_sys::core::BOOL;

use super::clipboard::wide;
use crate::system::FrontApp;

const HIGH_INTEGRITY: u32 = 0x3000;
/// Names that people use, where the file says something longer.
const KNOWN: [(&str, &str); 9] = [
    ("chrome", "Chrome"),
    ("msedge", "Edge"),
    ("code", "VS Code"),
    ("windowsterminal", "Windows Terminal"),
    ("winword", "Microsoft Office"),
    ("excel", "Microsoft Office"),
    ("powerpnt", "Microsoft Office"),
    ("outlook", "Microsoft Office"),
    ("onenote", "Microsoft Office"),
];

pub struct Target {
    pub window: isize,
    pub pid: u32,
    pub class: String,
    pub is_elevated: bool,
}

impl Target {
    pub fn foreground() -> Self {
        let window = unsafe { GetForegroundWindow() };
        let pid = pid_of(window);
        Self {
            window: window as isize,
            pid,
            class: class_of(window),
            is_elevated: pid != 0 && is_elevated(pid),
        }
    }

    /// Ctrl+C without a selection interrupts the running program in these windows.
    pub fn is_terminal(&self) -> bool {
        ["CASCADIA_HOSTING_WINDOW_CLASS", "ConsoleWindowClass"].contains(&self.class.as_str())
    }
}

/// Nothing while no window has the focus, for example on the lock screen.
pub fn front_app() -> Option<FrontApp> {
    let window = unsafe { GetForegroundWindow() };
    let is_elevated = is_elevated(Some(pid_of(window)).filter(|&pid| pid != 0)?);
    // The name of a program that runs as administrator may be out of reach.
    let name = name_of_window(window).unwrap_or_default();
    Some(FrontApp { name, is_elevated })
}

/// Names of programs with a window, without this one.
pub fn running_apps() -> Vec<String> {
    let mut names: Vec<_> = windows()
        .into_iter()
        .filter(|&window| is_app_window(window) && pid_of(window) != std::process::id())
        .filter_map(name_of_window)
        .collect();
    names.sort_by_key(|name| name.to_lowercase());
    names.dedup();
    names
}

pub fn front_window() -> isize {
    unsafe { GetForegroundWindow() as isize }
}

/// Waits until the window has the focus, because the next key goes to whatever has it.
pub fn bring_to_front(window: isize) {
    const LIMIT: Duration = Duration::from_millis(500);
    unsafe { SetForegroundWindow(window as HWND) };
    let start = Instant::now();
    while front_window() != window && start.elapsed() < LIMIT {
        std::thread::sleep(Duration::from_millis(2));
    }
}

fn windows() -> Vec<HWND> {
    unsafe extern "system" fn collect(window: HWND, found: LPARAM) -> BOOL {
        unsafe { (*(found as *mut Vec<HWND>)).push(window) };
        1
    }
    let mut found: Vec<HWND> = Vec::new();
    unsafe { EnumWindows(Some(collect), (&raw mut found) as LPARAM) };
    found
}

/// The same windows that the taskbar shows.
fn is_app_window(window: HWND) -> bool {
    let mut cloaked = 0u32;
    unsafe {
        DwmGetWindowAttribute(
            window,
            DWMWA_CLOAKED as u32,
            (&raw mut cloaked).cast(),
            size_of::<u32>() as u32,
        );
        let style = GetWindowLongPtrW(window, GWL_EXSTYLE) as u32;
        IsWindowVisible(window) != 0
            && cloaked == 0
            && style & WS_EX_TOOLWINDOW == 0
            && GetWindow(window, GW_OWNER).is_null()
            && GetWindowTextLengthW(window) > 0
    }
}

fn class_of(window: HWND) -> String {
    let mut class = [0u16; 128];
    let length = unsafe { GetClassNameW(window, class.as_mut_ptr(), 128) };
    String::from_utf16_lossy(&class[..length.max(0) as usize])
}

pub fn pid_of(window: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(window, &mut pid) };
    pid
}

pub fn name_of_window(window: HWND) -> Option<String> {
    let pid = match pid_of(window) {
        0 => return None,
        // Apps from the store live inside a window of the system.
        pid if class_of(window) == "ApplicationFrameWindow" => guest_of(window, pid).unwrap_or(pid),
        pid => pid,
    };
    let path = path_of(pid)?;
    let stem = Path::new(&path).file_stem()?.to_str()?.to_owned();
    let known = KNOWN
        .iter()
        .find(|(exe, _)| stem.eq_ignore_ascii_case(exe))
        .map(|&(_, name)| name.to_owned());
    known.or_else(|| description_of(&path)).or(Some(stem))
}

fn guest_of(frame: HWND, frame_pid: u32) -> Option<u32> {
    unsafe extern "system" fn look(window: HWND, found: LPARAM) -> BOOL {
        let (frame_pid, guest) = unsafe { &mut *(found as *mut (u32, Option<u32>)) };
        let pid = pid_of(window);
        if pid != *frame_pid {
            *guest = Some(pid);
        }
        guest.is_none().into()
    }
    let mut found = (frame_pid, None);
    unsafe { EnumChildWindows(frame, Some(look), (&raw mut found) as LPARAM) };
    found.1
}

fn path_of(pid: u32) -> Option<String> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return None;
        }
        let mut path = [0u16; 1024];
        let mut length = path.len() as u32;
        let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut length);
        CloseHandle(process);
        (ok != 0).then(|| String::from_utf16_lossy(&path[..length as usize]))
    }
}

/// What the file says about itself, such as `Notepad`.
fn description_of(path: &str) -> Option<String> {
    let path = wide(path);
    unsafe {
        let size = GetFileVersionInfoSizeW(path.as_ptr(), null_mut());
        let mut info = vec![0u8; size as usize];
        if size == 0 || GetFileVersionInfoW(path.as_ptr(), 0, size, info.as_mut_ptr().cast()) == 0 {
            return None;
        }
        let query = |name: &str| {
            let mut value = null_mut();
            let mut length = 0;
            let found = VerQueryValueW(
                info.as_ptr().cast(),
                wide(name).as_ptr(),
                &mut value,
                &mut length,
            );
            (found != 0 && length > 0).then_some((value, length as usize))
        };
        let (languages, _) = query(r"\VarFileInfo\Translation").filter(|(_, size)| *size >= 4)?;
        let [language, code_page] = languages.cast::<[u16; 2]>().read_unaligned();
        let name = format!(r"\StringFileInfo\{language:04x}{code_page:04x}\FileDescription");
        let (text, length) = query(&name)?;
        let text = String::from_utf16_lossy(&*slice_from_raw_parts(text.cast::<u16>(), length));
        let text = text.trim_end_matches('\0').trim();
        (!text.is_empty()).then(|| text.to_owned())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn programs_have_the_names_that_people_use() {
        let folder = std::env::var("WINDIR").expect("a Windows folder");
        assert!(description_of(&format!(r"{folder}\explorer.exe")).is_some());
        assert_eq!(description_of(r"C:\no such file.exe"), None);
    }
}
