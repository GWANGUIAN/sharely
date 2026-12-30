//! Frees the browser profile of the app after a crash.
//!
//! When the app is killed, its WebView2 processes can live on and keep the profile. The next start
//! then fails with 0x800700AA. Only one Sharely runs at a time, so whoever still uses the profile
//! before the first window is left over.

use std::path::Path;
use std::ptr::null_mut;

use windows_sys::Wdk::System::Threading::{
    NtQueryInformationProcess, ProcessCommandLineInformation,
};
use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE, UNICODE_STRING};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::Threading::{
    OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
    TerminateProcess, WaitForSingleObject,
};

const BROWSER: &str = "msedgewebview2.exe";
const WAIT_MS: u32 = 3000;

/// Ends what is left over, and returns once it is gone.
pub fn free_profile(folder: &Path) {
    let folder = folder.to_string_lossy().to_lowercase();
    for pid in browsers() {
        unsafe {
            let access =
                PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE | PROCESS_SYNCHRONIZE;
            let process = OpenProcess(access, 0, pid);
            if process.is_null() {
                continue; // Ended by itself, or belongs to someone else.
            }
            if command_line_of(process).is_some_and(|line| is_for(&line, &folder)) {
                TerminateProcess(process, 1);
                WaitForSingleObject(process, WAIT_MS);
            }
            CloseHandle(process);
        }
    }
}

/// `folder` is in lower case. Other apps have their own folder in the same place.
fn is_for(command_line: &str, folder: &str) -> bool {
    let line = command_line.to_lowercase();
    line.match_indices(folder).any(|(at, _)| {
        let after = line[at + folder.len()..].chars().next();
        matches!(after, None | Some('\\' | '"' | ' '))
    })
}

fn browsers() -> Vec<u32> {
    let mut found = Vec::new();
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return found;
        }
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..std::mem::zeroed()
        };
        let mut more = Process32FirstW(snapshot, &mut entry);
        while more != 0 {
            let name = entry.szExeFile.split(|&unit| unit == 0).next();
            if String::from_utf16_lossy(name.unwrap_or_default()).eq_ignore_ascii_case(BROWSER) {
                found.push(entry.th32ProcessID);
            }
            more = Process32NextW(snapshot, &mut entry);
        }
        CloseHandle(snapshot);
    }
    found
}

unsafe fn command_line_of(process: windows_sys::Win32::Foundation::HANDLE) -> Option<String> {
    unsafe {
        let mut size = 0;
        let class = ProcessCommandLineInformation;
        NtQueryInformationProcess(process, class, null_mut(), 0, &mut size);
        // Eight bytes each, because the answer starts with a structure that holds a pointer.
        let mut buffer = vec![0u64; (size as usize).div_ceil(8)];
        let status =
            NtQueryInformationProcess(process, class, buffer.as_mut_ptr().cast(), size, &mut size);
        if status < 0 || buffer.is_empty() {
            return None;
        }
        let text = &*buffer.as_ptr().cast::<UNICODE_STRING>();
        let units = std::slice::from_raw_parts(text.Buffer, usize::from(text.Length) / 2);
        Some(String::from_utf16_lossy(units))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::System::Threading::GetCurrentProcess;

    #[test]
    fn the_command_line_of_a_process_can_be_read() {
        let line = unsafe { command_line_of(GetCurrentProcess()) }.expect("our own");
        let program = std::env::current_exe().expect("a path");
        let name = program.file_name().and_then(|name| name.to_str());
        assert!(line.contains(name.expect("a name")));
    }

    #[test]
    fn only_the_own_profile_counts() {
        let folder = r"c:\users\a\appdata\local\app.sharely.desktop";
        let line = |path: &str| format!(r#""x.exe" --type=gpu --user-data-dir="{path}" --more"#);
        assert!(is_for(
            &line(r"C:\Users\a\AppData\Local\app.sharely.desktop\EBWebView"),
            folder
        ));
        assert!(is_for(
            &line(r"C:\Users\a\AppData\Local\app.sharely.desktop"),
            folder
        ));
        let other = r"C:\Users\a\AppData\Local\app.sharely.desktop.dev\EBWebView";
        assert!(!is_for(&line(other), folder));
        assert!(!is_for(&line(r"C:\Users\a\AppData\Local\other"), folder));
    }
}
