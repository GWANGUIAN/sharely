//! Clipboard access that keeps every format it can. Nothing here logs content.

use std::ptr::{null, null_mut};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{GlobalFree, HANDLE, HWND};
use windows_sys::Win32::Graphics::Gdi::{GetEnhMetaFileBits, SetEnhMetaFileBits};
use windows_sys::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, EnumClipboardFormats, GetClipboardData,
    GetClipboardFormatNameW, GetClipboardSequenceNumber, OpenClipboard, RegisterClipboardFormatW,
    SetClipboardData,
};
use windows_sys::Win32::System::Memory::{
    GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock,
};

pub const CF_TEXT: u32 = 1;
pub const CF_BITMAP: u32 = 2;
pub const CF_METAFILEPICT: u32 = 3;
pub const CF_OEMTEXT: u32 = 7;
pub const CF_DIB: u32 = 8;
pub const CF_PALETTE: u32 = 9;
pub const CF_UNICODETEXT: u32 = 13;
pub const CF_ENHMETAFILE: u32 = 14;
pub const CF_HDROP: u32 = 15;
pub const CF_DIBV5: u32 = 17;

/// Documented formats that ask history, cloud sync and monitors to skip the content.
pub const EXCLUDE: &str = "ExcludeClipboardContentFromMonitorProcessing";
pub const CAN_HISTORY: &str = "CanIncludeInClipboardHistory";
pub const CAN_CLOUD: &str = "CanUploadToCloudClipboard";
/// Older convention that password managers still set.
pub const VIEWER_IGNORE: &str = "Clipboard Viewer Ignore";

#[derive(Clone, PartialEq, Eq)]
pub struct Format {
    pub id: u32,
    pub bytes: Vec<u8>,
}

#[derive(Clone, Default)]
pub struct Snapshot {
    pub formats: Vec<Format>,
    /// Names of formats that cannot be kept as plain memory.
    pub skipped: Vec<String>,
}

impl Snapshot {
    pub fn get(&self, id: u32) -> Option<&[u8]> {
        self.formats
            .iter()
            .find(|format| format.id == id)
            .map(|format| format.bytes.as_slice())
    }

    pub fn size(&self) -> usize {
        self.formats.iter().map(|format| format.bytes.len()).sum()
    }

    pub fn text(&self) -> Option<String> {
        self.get(CF_UNICODETEXT).map(decode_text)
    }

    /// Ignores the markers, which are added on purpose when restoring.
    pub fn same_content(&self, other: &Snapshot) -> bool {
        let markers = [
            register(EXCLUDE),
            register(CAN_HISTORY),
            register(CAN_CLOUD),
        ];
        let keep = |snapshot: &Snapshot| -> Vec<Format> {
            let mut formats: Vec<_> = snapshot
                .formats
                .iter()
                .filter(|format| !markers.contains(&format.id))
                .cloned()
                .collect();
            formats.sort_by_key(|format| format.id);
            formats
        };
        keep(self) == keep(other)
    }
}

pub fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

pub fn encode_text(text: &str) -> Vec<u8> {
    wide(text)
        .iter()
        .flat_map(|unit| unit.to_le_bytes())
        .collect()
}

pub fn decode_text(bytes: &[u8]) -> String {
    let units: Vec<u16> = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&pair| u16::from_le_bytes(pair))
        .take_while(|&unit| unit != 0)
        .collect();
    String::from_utf16_lossy(&units)
}

pub fn register(name: &str) -> u32 {
    unsafe { RegisterClipboardFormatW(wide(name).as_ptr()) }
}

pub fn format_name(id: u32) -> String {
    let mut buffer = [0u16; 256];
    let length = unsafe { GetClipboardFormatNameW(id, buffer.as_mut_ptr(), 256) };
    if length > 0 {
        String::from_utf16_lossy(&buffer[..length as usize])
    } else {
        format!("#{id}")
    }
}

pub fn sequence() -> u32 {
    unsafe { GetClipboardSequenceNumber() }
}

/// Closes the clipboard when dropped.
pub struct Open;

impl Open {
    /// Another app may hold the clipboard, so opening is retried until the deadline.
    pub fn retry(owner: HWND, limit: Duration, mut idle: impl FnMut(Duration)) -> Option<Self> {
        let start = Instant::now();
        loop {
            if unsafe { OpenClipboard(owner) } != 0 {
                return Some(Self);
            }
            if start.elapsed() >= limit {
                return None;
            }
            idle(Duration::from_millis(2));
        }
    }

    pub fn ids(&self) -> Vec<u32> {
        let mut ids = Vec::new();
        let mut id = 0;
        loop {
            id = unsafe { EnumClipboardFormats(id) };
            if id == 0 {
                return ids;
            }
            ids.push(id);
        }
    }

    pub fn snapshot(&self) -> Snapshot {
        let ids = self.ids();
        let bitmap = ids
            .iter()
            .copied()
            .find(|id| [CF_BITMAP, CF_DIB, CF_DIBV5].contains(id));
        let mut snapshot = Snapshot::default();
        for &id in &ids {
            // Windows derives these from another format that is kept.
            let derived = match id {
                CF_TEXT | CF_OEMTEXT => ids.contains(&CF_UNICODETEXT),
                CF_BITMAP | CF_PALETTE => true,
                CF_DIB => bitmap == Some(CF_DIBV5),
                CF_DIBV5 => bitmap != Some(CF_DIBV5),
                CF_METAFILEPICT => ids.contains(&CF_ENHMETAFILE),
                _ => false,
            };
            if derived {
                continue;
            }
            match self.read(id) {
                Some(bytes) => snapshot.formats.push(Format { id, bytes }),
                None => snapshot.skipped.push(format_name(id)),
            }
        }
        snapshot
    }

    pub fn read(&self, id: u32) -> Option<Vec<u8>> {
        // Private, owner-drawn and GDI ranges do not hold plain memory.
        if matches!(id, 0x80..=0x8E | 0x200..=0x3FF) {
            return None;
        }
        // OLE bookkeeping that points into the source process.
        if id >= 0xC000 && ["DataObject", "Ole Private Data"].contains(&format_name(id).as_str()) {
            return None;
        }
        unsafe {
            let handle = GetClipboardData(id);
            if handle.is_null() {
                return None;
            }
            if id == CF_ENHMETAFILE {
                let size = GetEnhMetaFileBits(handle, 0, null_mut());
                let mut bytes = vec![0; size as usize];
                GetEnhMetaFileBits(handle, size, bytes.as_mut_ptr());
                return Some(bytes);
            }
            let size = GlobalSize(handle);
            let source = GlobalLock(handle) as *const u8;
            if source.is_null() {
                return None;
            }
            let bytes = std::slice::from_raw_parts(source, size).to_vec();
            GlobalUnlock(handle);
            Some(bytes)
        }
    }

    pub fn empty(&self) -> bool {
        unsafe { EmptyClipboard() != 0 }
    }

    /// Promises a format. The owner window gets `WM_RENDERFORMAT` when an app reads it.
    pub fn promise(&self, id: u32) {
        unsafe { SetClipboardData(id, null_mut()) };
    }

    pub fn write(&self, id: u32, bytes: &[u8]) -> bool {
        set_data(id, bytes)
    }

    pub fn exclude_from_history(&self) {
        for name in [EXCLUDE, CAN_HISTORY, CAN_CLOUD] {
            set_data(register(name), &0u32.to_le_bytes());
        }
    }
}

impl Drop for Open {
    fn drop(&mut self) {
        unsafe { CloseClipboard() };
    }
}

/// Also used while answering `WM_RENDERFORMAT`, when the reader holds the clipboard open.
pub fn set_data(id: u32, bytes: &[u8]) -> bool {
    unsafe {
        let handle: HANDLE = if id == CF_ENHMETAFILE {
            SetEnhMetaFileBits(bytes.len() as u32, bytes.as_ptr())
        } else {
            let handle = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1));
            let target = GlobalLock(handle) as *mut u8;
            if target.is_null() {
                return false;
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), target, bytes.len());
            GlobalUnlock(handle);
            handle
        };
        if handle.is_null() {
            return false;
        }
        let stored = !SetClipboardData(id, handle).is_null();
        if !stored && id != CF_ENHMETAFILE {
            GlobalFree(handle);
        }
        stored
    }
}

/// True when the source marked the content as private.
pub fn is_private(snapshot: &Snapshot) -> bool {
    let zero = |name: &str| {
        snapshot
            .get(register(name))
            .is_some_and(|bytes| bytes.iter().take(4).all(|&byte| byte == 0))
    };
    let present = |name: &str| {
        let id = register(name);
        snapshot.get(id).is_some() || snapshot.skipped.contains(&name.to_owned())
    };
    present(EXCLUDE) || present(VIEWER_IGNORE) || zero(CAN_HISTORY) || zero(CAN_CLOUD)
}

/// VS Code copies the whole line when nothing is selected and says so in its own format.
pub fn is_from_empty_selection(snapshot: &Snapshot) -> bool {
    let needle: Vec<u8> = "\"isFromEmptySelection\":true"
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect();
    snapshot
        .get(register("Chromium Web Custom MIME Data Format"))
        .is_some_and(|bytes| bytes.windows(needle.len()).any(|window| window == needle))
}

/// Builds the payload of `CF_HDROP`.
pub fn encode_files(paths: &[String]) -> Vec<u8> {
    let mut bytes = Vec::new();
    for field in [20u32, 0, 0, 0, 1] {
        bytes.extend(field.to_le_bytes());
    }
    for path in paths {
        bytes.extend(encode_text(path));
    }
    bytes.extend([0, 0]);
    bytes
}

pub fn decode_files(bytes: &[u8]) -> Vec<String> {
    let offset = bytes
        .get(..4)
        .map_or(0, |b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    let units: Vec<u16> = bytes
        .get(offset..)
        .unwrap_or_default()
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&pair| u16::from_le_bytes(pair))
        .collect();
    units
        .split(|&unit| unit == 0)
        .take_while(|part| !part.is_empty())
        .map(String::from_utf16_lossy)
        .collect()
}

pub fn no_owner() -> HWND {
    null::<core::ffi::c_void>() as HWND
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_survives_a_round_trip_and_stops_at_the_terminator() {
        let mut bytes = encode_text("한글 abc 😀");
        bytes.extend([1, 2, 3, 4]);
        assert_eq!(decode_text(&bytes), "한글 abc 😀");
    }

    #[test]
    fn file_lists_survive_a_round_trip() {
        let paths = vec![r"C:\a b\하나.txt".to_owned(), r"C:\two.png".to_owned()];
        assert_eq!(decode_files(&encode_files(&paths)), paths);
        assert!(decode_files(&[]).is_empty());
    }

    fn with(name: &str, bytes: &[u8]) -> Snapshot {
        Snapshot {
            formats: vec![Format {
                id: register(name),
                bytes: bytes.to_vec(),
            }],
            skipped: vec![],
        }
    }

    #[test]
    fn private_markers_are_detected() {
        assert!(is_private(&with(EXCLUDE, &[])));
        assert!(is_private(&with(VIEWER_IGNORE, &[1])));
        assert!(is_private(&with(CAN_HISTORY, &[0, 0, 0, 0])));
        assert!(!is_private(&with(CAN_HISTORY, &[1, 0, 0, 0])));
        assert!(!is_private(&Snapshot::default()));
    }

    #[test]
    fn empty_selection_flag_is_detected() {
        let encode =
            |text: &str| -> Vec<u8> { text.encode_utf16().flat_map(u16::to_le_bytes).collect() };
        let name = "Chromium Web Custom MIME Data Format";
        assert!(is_from_empty_selection(&with(
            name,
            &encode("{\"isFromEmptySelection\":true}")
        )));
        assert!(!is_from_empty_selection(&with(
            name,
            &encode("{\"isFromEmptySelection\":false}")
        )));
    }
}
