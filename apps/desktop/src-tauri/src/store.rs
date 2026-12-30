//! The local database: values by key in a few separate stores, and secrets that only this user
//! account can read.

use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use rusqlite::{Connection, ErrorCode, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::system::{self, UnsealError};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StoreName {
    /// Emptied when the device leaves its space.
    Client,
    Preferences,
}

impl StoreName {
    const fn id(self) -> i64 {
        match self {
            Self::Client => 1,
            Self::Preferences => 2,
        }
    }
}

const SECRETS: i64 = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum StoreError {
    Unavailable,
    Full,
}

impl From<rusqlite::Error> for StoreError {
    fn from(error: rusqlite::Error) -> Self {
        match error.sqlite_error_code() {
            Some(ErrorCode::DiskFull) => Self::Full,
            _ => Self::Unavailable,
        }
    }
}

pub enum Write<'a> {
    Put(&'a str, &'a [u8]),
    Delete(&'a str),
}

pub struct Store {
    connection: Mutex<Connection>,
}

impl Store {
    pub fn open(path: &Path) -> Result<Self, StoreError> {
        let connection = Connection::open(path)?;
        // An app that is just quitting still has it for a moment.
        connection.busy_timeout(Duration::from_secs(2))?;
        // One process only. A change has to survive a power cut once the page hears that it is done.
        connection.execute_batch(
            "PRAGMA locking_mode = EXCLUSIVE;
             PRAGMA journal_mode = WAL;
             PRAGMA synchronous = FULL;
             PRAGMA secure_delete = ON;
             CREATE TABLE IF NOT EXISTS entries (
               store INTEGER NOT NULL,
               key BLOB NOT NULL,
               value BLOB NOT NULL,
               PRIMARY KEY (store, key)
             ) WITHOUT ROWID;",
        )?;
        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        // A panic cannot leave a transaction half done: it is rolled back.
        self.connection
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    pub fn get(&self, store: StoreName, key: &str) -> Result<Option<Vec<u8>>, StoreError> {
        self.read(store.id(), key)
    }

    fn read(&self, store: i64, key: &str) -> Result<Option<Vec<u8>>, StoreError> {
        let connection = self.lock();
        let mut statement =
            connection.prepare_cached("SELECT value FROM entries WHERE store = ?1 AND key = ?2")?;
        let value = statement
            .query_row(params![store, key.as_bytes()], |row| row.get(0))
            .optional()?;
        Ok(value)
    }

    /// Entries whose key starts with `prefix`, in the order of their UTF-16 units.
    pub fn list(
        &self,
        store: StoreName,
        prefix: &str,
    ) -> Result<Vec<(String, Vec<u8>)>, StoreError> {
        let connection = self.lock();
        let mut statement = connection.prepare_cached(
            "SELECT key, value FROM entries WHERE store = ?1 AND key >= ?2 ORDER BY key",
        )?;
        let mut rows = statement.query(params![store.id(), prefix.as_bytes()])?;
        let mut found = Vec::new();
        while let Some(row) = rows.next()? {
            let key: Vec<u8> = row.get(0)?;
            if !key.starts_with(prefix.as_bytes()) {
                break; // Everything with the prefix is in one row after the other.
            }
            let key = String::from_utf8(key).map_err(|_| StoreError::Unavailable)?;
            found.push((key, row.get(1)?));
        }
        // SQLite compares UTF-8 bytes, which differs for characters outside the basic plane.
        found.sort_by(|(one, _), (other, _)| one.encode_utf16().cmp(other.encode_utf16()));
        Ok(found)
    }

    /// All of them happen or none.
    pub fn write(&self, store: StoreName, writes: &[Write]) -> Result<(), StoreError> {
        self.change(store.id(), writes)
    }

    fn change(&self, store: i64, writes: &[Write]) -> Result<(), StoreError> {
        let mut connection = self.lock();
        let transaction = connection.transaction()?;
        {
            let mut put = transaction.prepare_cached(
                "INSERT OR REPLACE INTO entries (store, key, value) VALUES (?1, ?2, ?3)",
            )?;
            let mut delete =
                transaction.prepare_cached("DELETE FROM entries WHERE store = ?1 AND key = ?2")?;
            for write in writes {
                match write {
                    Write::Put(key, value) => put.execute(params![store, key.as_bytes(), value])?,
                    Write::Delete(key) => delete.execute(params![store, key.as_bytes()])?,
                };
            }
        }
        transaction.commit()?;
        Ok(())
    }

    /// Nothing when it cannot be decrypted any more, for example after an administrator has reset
    /// the password of the account. The value is lost then, as if it had never been there.
    pub fn secret(&self, name: &str) -> Result<Option<Vec<u8>>, StoreError> {
        let sealed = self.read(SECRETS, name)?;
        match sealed.map(|sealed| system::unprotect(&sealed)) {
            Some(Ok(value)) => Ok(Some(value)),
            None | Some(Err(UnsealError::Broken)) => Ok(None),
            Some(Err(UnsealError::Unavailable)) => Err(StoreError::Unavailable),
        }
    }

    pub fn set_secret(&self, name: &str, value: &[u8]) -> Result<(), StoreError> {
        let sealed = system::protect(value).ok_or(StoreError::Unavailable)?;
        self.change(SECRETS, &[Write::Put(name, &sealed)])
    }

    pub fn delete_secret(&self, name: &str) -> Result<(), StoreError> {
        self.change(SECRETS, &[Write::Delete(name)])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_folder::TestFolder;

    #[test]
    fn stores_do_not_see_each_other() {
        let folder = TestFolder::new();
        let store = Store::open(&folder.join("a.sqlite")).expect("opens");
        store
            .write(StoreName::Client, &[Write::Put("k", b"client")])
            .expect("writes");
        store.set_secret("k", b"secret").expect("writes");
        assert_eq!(store.get(StoreName::Preferences, "k"), Ok(None));
        assert_eq!(
            store.get(StoreName::Client, "k"),
            Ok(Some(b"client".to_vec()))
        );
        assert_eq!(store.secret("k"), Ok(Some(b"secret".to_vec())));
    }

    #[test]
    fn a_secret_is_not_in_the_file() {
        let folder = TestFolder::new();
        let path = folder.join("a.sqlite");
        let secret = b"0123456789-very-secret";
        let store = Store::open(&path).expect("opens");
        store.set_secret("k", secret).expect("writes");
        drop(store);
        for file in std::fs::read_dir(folder.path()).expect("lists") {
            let bytes = std::fs::read(file.expect("an entry").path()).expect("reads");
            assert!(!bytes.windows(secret.len()).any(|part| part == secret));
        }
    }

    #[test]
    fn a_secret_that_cannot_be_decrypted_is_gone() {
        let folder = TestFolder::new();
        let store = Store::open(&folder.join("a.sqlite")).expect("opens");
        store
            .change(SECRETS, &[Write::Put("k", b"not sealed")])
            .expect("writes");
        assert_eq!(store.secret("k"), Ok(None));
    }

    #[test]
    fn a_second_process_cannot_open_it() {
        let folder = TestFolder::new();
        let path = folder.join("a.sqlite");
        let _first = Store::open(&path).expect("opens");
        assert!(Store::open(&path).is_err());
    }
}
