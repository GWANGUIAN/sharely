//! Files that the person picked, copied or dropped, and files that arrive.
//!
//! The page never sends a path. It gets a `ref`, which is the path with a tag that only this app
//! can make. So even a page that was taken over cannot read a file that nobody gave to Sharely.

use std::ffi::OsStr;
use std::fs::{File, Metadata, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write as _};
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

use crate::system;

const PART: &str = ".sharely-part";
/// Twice the size of a chunk. Nothing asks for more at once.
const MAX_READ: usize = 16 * 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum FileError {
    Missing,
    Denied,
    Full,
}

impl From<io::Error> for FileError {
    fn from(error: io::Error) -> Self {
        match error.kind() {
            io::ErrorKind::NotFound | io::ErrorKind::NotADirectory => Self::Missing,
            io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => Self::Full,
            _ => Self::Denied,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub name: String,
    pub mime: String,
    pub size: u64,
    /// Milliseconds since 1970.
    pub modified_at: Option<f64>,
    pub r#ref: String,
}

pub struct Files {
    folder: PathBuf,
    key: [u8; 32],
}

impl Files {
    /// Received files go to `folder`. `key` has to stay the same, or old refs stop working.
    pub fn new(folder: PathBuf, key: [u8; 32]) -> Self {
        Self { folder, key }
    }

    fn tag(&self, path: &str) -> String {
        let mut mac = Hmac::<Sha256>::new_from_slice(&self.key).expect("any length is fine");
        mac.update(path.as_bytes());
        let tag = mac.finalize().into_bytes();
        tag.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    /// Nothing for the rare path that is not valid Unicode.
    fn ref_of(&self, path: &Path) -> Option<String> {
        let path = path.to_str()?;
        Some(format!("{}:{path}", self.tag(path)))
    }

    /// The way back. `Missing` for anything that this app did not hand out.
    pub fn path_of(&self, r#ref: &str) -> Result<PathBuf, FileError> {
        let (tag, path) = r#ref.split_once(':').ok_or(FileError::Missing)?;
        let expected = self.tag(path);
        let differs = tag.len() != expected.len()
            || tag
                .bytes()
                .zip(expected.bytes())
                .fold(0, |sum, (one, other)| sum | (one ^ other))
                != 0;
        if differs {
            return Err(FileError::Missing);
        }
        Ok(PathBuf::from(path))
    }

    /// For files that came from the person: a drop, the clipboard or the file dialog. Folders are
    /// left out, because an item is one file.
    pub fn grant(&self, paths: &[PathBuf]) -> Vec<FileInfo> {
        paths
            .iter()
            .filter_map(|path| self.describe(path, &path.metadata().ok()?))
            .collect()
    }

    fn describe(&self, path: &Path, metadata: &Metadata) -> Option<FileInfo> {
        if !metadata.is_file() {
            return None;
        }
        let modified_at = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|time| time.as_millis() as f64);
        Some(FileInfo {
            name: path.file_name()?.to_str()?.to_owned(),
            mime: mime_guess::from_path(path)
                .first_or_octet_stream()
                .to_string(),
            size: metadata.len(),
            modified_at,
            r#ref: self.ref_of(path)?,
        })
    }

    pub fn open(&self, r#ref: &str) -> Result<FileInfo, FileError> {
        let path = self.path_of(r#ref)?;
        if part_of(&path).exists() {
            return Err(FileError::Missing); // Not finished yet.
        }
        self.describe(&path, &path.metadata()?)
            .ok_or(FileError::Missing)
    }

    /// Fewer bytes when the file has become shorter.
    pub fn read(&self, r#ref: &str, offset: u64, length: usize) -> Result<Vec<u8>, FileError> {
        let mut file = File::open(self.path_of(r#ref)?)?;
        file.seek(SeekFrom::Start(offset))?;
        let length = length.min(MAX_READ);
        let mut bytes = Vec::with_capacity(length);
        file.take(length as u64).read_to_end(&mut bytes)?;
        Ok(bytes)
    }

    /// An empty file holds the name until the content is complete, so that the ref stays the same.
    pub fn create(&self, name: &str, size: u64) -> Result<String, FileError> {
        if !is_plain_name(name) {
            return Err(FileError::Denied);
        }
        std::fs::create_dir_all(&self.folder)?;
        let path = self.claim(name)?;
        let made = File::create(part_of(&path)).and_then(|part| part.set_len(size));
        let made = made.map_err(FileError::from).and_then(|()| {
            // Unlikely, because the name came to us as Unicode. But the folder did not.
            self.ref_of(&path).ok_or(FileError::Denied)
        });
        if made.is_err() {
            remove(&path);
        }
        made
    }

    fn claim(&self, name: &str) -> Result<PathBuf, FileError> {
        let given = Path::new(name);
        let stem = given.file_stem().and_then(OsStr::to_str).unwrap_or(name);
        let extension = given.extension().and_then(OsStr::to_str);
        for count in 1.. {
            let name = match (count, extension) {
                (1, _) => name.to_owned(),
                (_, Some(extension)) => format!("{stem} ({count}).{extension}"),
                (_, None) => format!("{stem} ({count})"),
            };
            let path = self.folder.join(name);
            match File::create_new(&path) {
                Ok(_) => return Ok(path),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error.into()),
            }
        }
        unreachable!("one of the names is free")
    }

    pub fn resume(&self, r#ref: &str) -> Result<(), FileError> {
        part_of(&self.path_of(r#ref)?).metadata()?;
        Ok(())
    }

    pub fn write(&self, r#ref: &str, offset: u64, bytes: &[u8]) -> Result<(), FileError> {
        let part = part_of(&self.path_of(r#ref)?);
        let mut file = OpenOptions::new().write(true).open(part)?;
        file.seek(SeekFrom::Start(offset))?;
        file.write_all(bytes)?;
        // The client notes this part as received, and does not fetch it again.
        file.sync_data()?;
        Ok(())
    }

    pub fn finish(&self, r#ref: &str) -> Result<(), FileError> {
        let path = self.path_of(r#ref)?;
        let part = part_of(&path);
        part.metadata()?;
        // Someone saved something else under the name in the meantime. That is not ours to replace.
        if path
            .metadata()
            .is_ok_and(|placeholder| placeholder.len() > 0)
        {
            return Err(FileError::Denied);
        }
        system::mark_as_downloaded(&part);
        std::fs::rename(&part, &path)?;
        Ok(())
    }

    pub fn discard(&self, r#ref: &str) {
        let Ok(path) = self.path_of(r#ref) else {
            return;
        };
        // Without a part the file is finished, and stays.
        if std::fs::remove_file(part_of(&path)).is_ok()
            && path
                .metadata()
                .is_ok_and(|placeholder| placeholder.len() == 0)
        {
            remove(&path);
        }
    }
}

/// Nothing depends on it: what is left is an empty file.
fn remove(path: &Path) {
    let _ = std::fs::remove_file(path);
}

fn part_of(path: &Path) -> PathBuf {
    let mut part = path.as_os_str().to_owned();
    part.push(PART);
    PathBuf::from(part)
}

/// The page makes names safe already. This is for a page that does not.
fn is_plain_name(name: &str) -> bool {
    let mut parts = Path::new(name).components();
    let is_one = matches!(parts.next(), Some(Component::Normal(_))) && parts.next().is_none();
    is_one && !name.contains(['/', '\\', ':', '\0'])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_folder::TestFolder;

    fn files(folder: &TestFolder) -> Files {
        Files::new(folder.path().to_owned(), [7; 32])
    }

    #[test]
    fn a_path_without_the_tag_of_this_app_is_refused() {
        let folder = TestFolder::new();
        let files = files(&folder);
        let path = folder.join("private.txt");
        std::fs::write(&path, "x").expect("writes");
        let path = path.to_str().expect("a plain path");
        let other = Files::new(folder.path().to_owned(), [8; 32]);
        let forged = other.ref_of(Path::new(path)).expect("a ref");
        for bad in [path, &format!(":{path}"), &forged] {
            assert_eq!(files.open(bad), Err(FileError::Missing));
            assert_eq!(files.read(bad, 0, 1), Err(FileError::Missing));
            assert_eq!(files.write(bad, 0, b"y"), Err(FileError::Missing));
        }
        let granted = files.grant(&[PathBuf::from(path)]);
        assert_eq!(files.read(&granted[0].r#ref, 0, 9), Ok(b"x".to_vec()));
    }

    #[test]
    fn names_that_leave_the_folder_are_refused() {
        let folder = TestFolder::new();
        let files = files(&folder);
        for name in ["..", "../a", r"..\a", r"C:\a", "a:b", "", ".", "/a"] {
            assert_eq!(files.create(name, 1), Err(FileError::Denied), "{name}");
        }
    }

    #[test]
    fn folders_are_not_files() {
        let folder = TestFolder::new();
        assert!(files(&folder).grant(&[folder.path().to_owned()]).is_empty());
    }

    #[test]
    fn a_taken_name_gets_a_number_before_the_extension() {
        let folder = TestFolder::new();
        let files = files(&folder);
        let names: Vec<_> = ["a.tar.gz", "a.tar.gz", "b", "b"]
            .map(|name| files.create(name, 0).expect("creates"))
            .iter()
            .map(|made| files.path_of(made).expect("a path"))
            .map(|path| path.file_name().and_then(OsStr::to_str).map(str::to_owned))
            .collect();
        let names: Vec<_> = names.iter().flatten().map(String::as_str).collect();
        assert_eq!(names, ["a.tar.gz", "a.tar (2).gz", "b", "b (2)"]);
    }

    #[test]
    fn what_someone_else_saved_under_the_name_stays() {
        let folder = TestFolder::new();
        let files = files(&folder);
        let made = files.create("a.txt", 1).expect("creates");
        std::fs::write(folder.join("a.txt"), "theirs").expect("writes");
        assert_eq!(files.finish(&made), Err(FileError::Denied));
        files.discard(&made);
        let kept = std::fs::read(folder.join("a.txt")).expect("reads");
        assert_eq!(kept, b"theirs");
    }

    #[cfg(windows)]
    #[test]
    fn a_received_file_is_marked_as_downloaded() {
        let folder = TestFolder::new();
        let files = files(&folder);
        let made = files.create("setup.exe", 1).expect("creates");
        files.finish(&made).expect("finishes");
        let mark = std::fs::read_to_string(folder.join("setup.exe:Zone.Identifier"));
        assert!(mark.expect("a mark").contains("ZoneId=3"));
    }
}
