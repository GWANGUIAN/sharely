//! Secrets that only this user account on this computer can read.

use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::LocalFree;
use windows_sys::Win32::Security::Cryptography::{
    BCRYPT_USE_SYSTEM_PREFERRED_RNG, BCryptGenRandom, CRYPT_INTEGER_BLOB,
    CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
};

use crate::system::UnsealError;

fn blob_of(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
    CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr().cast_mut(),
    }
}

/// Copies what Windows has allocated, and leaves nothing of it behind.
unsafe fn take(blob: CRYPT_INTEGER_BLOB) -> Vec<u8> {
    unsafe {
        let source = std::slice::from_raw_parts_mut(blob.pbData, blob.cbData as usize);
        let bytes = source.to_vec();
        source.fill(0);
        LocalFree(blob.pbData.cast());
        bytes
    }
}

pub fn protect(value: &[u8]) -> Option<Vec<u8>> {
    let mut sealed = blob_of(&[]);
    unsafe {
        let done = CryptProtectData(
            &blob_of(value),
            null(),
            null(),
            null(),
            null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut sealed,
        );
        (done != 0).then(|| take(sealed))
    }
}

pub fn unprotect(sealed: &[u8]) -> Result<Vec<u8>, UnsealError> {
    let mut value = blob_of(&[]);
    unsafe {
        let done = CryptUnprotectData(
            &blob_of(sealed),
            null_mut(),
            null(),
            null(),
            null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut value,
        );
        if done == 0 {
            // For example after an administrator has reset the password of the account.
            return Err(UnsealError::Broken);
        }
        Ok(take(value))
    }
}

pub fn random_key() -> [u8; 32] {
    let mut key = [0; 32];
    let status = unsafe {
        BCryptGenRandom(
            null_mut(),
            key.as_mut_ptr(),
            key.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    assert_eq!(status, 0, "Windows always has random numbers");
    key
}
