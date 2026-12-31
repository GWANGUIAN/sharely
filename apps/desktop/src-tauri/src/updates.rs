//! New versions from the releases on GitHub. The page decides when each step happens.

use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_updater::{Error, Update, UpdaterExt};

use crate::app;

const CHECK_TIME: Duration = Duration::from_secs(20);
/// Without a single byte. The whole file may take much longer.
const SILENCE: Duration = Duration::from_secs(30);

/// As in `UpdaterPort`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum UpdateError {
    Unavailable,
    InvalidSignature,
}

impl From<Error> for UpdateError {
    fn from(error: Error) -> Self {
        match error {
            Error::Minisign(_)
            | Error::Base64(_)
            | Error::SignatureUtf8(_)
            | Error::SignedVersionMismatch { .. }
            | Error::MissingSignedVersion => Self::InvalidSignature,
            _ => Self::Unavailable,
        }
    }
}

/// How far the update is. Each step needs what the one before it has left here.
#[derive(Default)]
pub struct Updates {
    found: Mutex<Option<Update>>,
    downloaded: Mutex<Option<(Update, Vec<u8>)>>,
}

fn put<Value>(place: &Mutex<Option<Value>>, value: Option<Value>) {
    *place.lock().unwrap_or_else(PoisonError::into_inner) = value;
}

fn take<Value>(place: &Mutex<Option<Value>>) -> Option<Value> {
    place.lock().unwrap_or_else(PoisonError::into_inner).take()
}

impl Updates {
    /// The version that could be installed.
    pub async fn check(&self, handle: &AppHandle) -> Result<Option<String>, UpdateError> {
        let ending = handle.clone();
        let updater = handle
            .updater_builder()
            .timeout(CHECK_TIME)
            .configure_client(|client| client.read_timeout(SILENCE))
            // The installer of Windows ends this program without the usual way out.
            .on_before_exit(move || {
                app::wind_down(&ending);
                ending.cleanup_before_exit();
            })
            .build()?;
        let found = updater.check().await?;
        let version = found.as_ref().map(|update| update.version.clone());
        put(&self.found, found);
        Ok(version)
    }

    /// Also checks that the file was signed with our key, and for this very version.
    pub async fn download(&self) -> Result<(), UpdateError> {
        let update = take(&self.found).ok_or(UpdateError::Unavailable)?;
        let bytes = update.download(|_, _| {}, || {}).await?;
        put(&self.downloaded, Some((update, bytes)));
        Ok(())
    }

    /// Replaces the program. On Windows this does not return.
    pub fn install(&self) -> Result<(), UpdateError> {
        let (update, bytes) = take(&self.downloaded).ok_or(UpdateError::Unavailable)?;
        Ok(update.install(bytes)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_that_is_not_ours_is_told_apart_from_a_bad_connection() {
        let mismatch = Error::SignedVersionMismatch {
            signed: "0.9.0".into(),
            announced: "0.9.1".into(),
        };
        for error in [mismatch, Error::MissingSignedVersion] {
            assert_eq!(UpdateError::from(error), UpdateError::InvalidSignature);
        }
        assert_eq!(
            UpdateError::from(Error::ReleaseNotFound),
            UpdateError::Unavailable
        );
    }

    #[test]
    fn nothing_is_installed_without_a_download() {
        assert_eq!(Updates::default().install(), Err(UpdateError::Unavailable));
    }
}
