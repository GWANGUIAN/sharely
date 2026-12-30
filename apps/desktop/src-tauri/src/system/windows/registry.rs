//! A few values in the part of the registry that belongs to the user.

use std::ptr::null_mut;

use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
use windows_sys::Win32::System::Registry::{
    HKEY_CURRENT_USER, REG_SZ, RRF_RT_ANY, RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW,
};

use super::clipboard::wide;

/// Nothing for a value that is not there or longer than 4 KB.
pub fn read(key: &str, name: &str) -> Option<Vec<u8>> {
    let mut bytes = [0u8; 4096];
    let mut size = bytes.len() as u32;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            wide(key).as_ptr(),
            wide(name).as_ptr(),
            RRF_RT_ANY,
            null_mut(),
            bytes.as_mut_ptr().cast(),
            &mut size,
        )
    };
    (status == ERROR_SUCCESS).then(|| bytes[..size as usize].to_vec())
}

pub fn write_text(key: &str, name: &str, value: &str) -> bool {
    let value = wide(value);
    let status = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            wide(key).as_ptr(),
            wide(name).as_ptr(),
            REG_SZ,
            value.as_ptr().cast(),
            size_of_val(value.as_slice()) as u32,
        )
    };
    status == ERROR_SUCCESS
}

/// Also true when it was not there.
pub fn delete(key: &str, name: &str) -> bool {
    let status =
        unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, wide(key).as_ptr(), wide(name).as_ptr()) };
    matches!(status, ERROR_SUCCESS | ERROR_FILE_NOT_FOUND)
}
