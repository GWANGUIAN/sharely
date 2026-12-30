//! What the page keeps on this computer. Needs no window, so that the contract tests of the other
//! platforms run against it as it is.

use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::{Value, json};

use crate::files::{FileError, Files};
use crate::frame;
use crate::store::{Store, StoreError, StoreName, Write};
use crate::system;

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
pub enum WriteRequest {
    Put { key: String },
    Delete { key: String },
}

#[derive(Debug, Deserialize)]
#[serde(tag = "do", rename_all = "kebab-case", deny_unknown_fields)]
pub enum DataRequest {
    Get {
        store: StoreName,
        key: String,
    },
    List {
        store: StoreName,
        prefix: String,
    },
    /// One blob for each `put`, in the same order.
    Write {
        store: StoreName,
        writes: Vec<WriteRequest>,
    },
    SecretGet {
        name: String,
    },
    SecretSet {
        name: String,
    },
    SecretDelete {
        name: String,
    },
    FileOpen {
        r#ref: String,
    },
    FileRead {
        r#ref: String,
        offset: u64,
        length: usize,
    },
    FileCreate {
        name: String,
        size: u64,
    },
    FileResume {
        r#ref: String,
    },
    FileWrite {
        r#ref: String,
        offset: u64,
    },
    FileFinish {
        r#ref: String,
    },
    FileDiscard {
        r#ref: String,
    },
}

/// `{"ok": ...}` or `{"error": "..."}`, with the bytes that belong to it.
pub struct Answer {
    pub body: Value,
    pub blobs: Vec<Vec<u8>>,
}

impl Answer {
    pub fn ok(value: Value) -> Self {
        Self::with(value, vec![])
    }

    pub fn with(value: Value, blobs: Vec<Vec<u8>>) -> Self {
        let body = json!({ "ok": value });
        Self { body, blobs }
    }

    pub fn error(error: impl serde::Serialize) -> Self {
        let body = json!({ "error": error });
        let blobs = vec![];
        Self { body, blobs }
    }

    /// The page and this program come together, so this only happens when one of them has a bug.
    pub fn invalid() -> Self {
        Self::error("invalid-request")
    }

    pub fn encode(&self) -> Vec<u8> {
        frame::encode(&self.body, &self.blobs)
    }
}

impl From<StoreError> for Answer {
    fn from(error: StoreError) -> Self {
        Self::error(error)
    }
}

impl From<FileError> for Answer {
    fn from(error: FileError) -> Self {
        Self::error(error)
    }
}

pub struct Data {
    pub store: Store,
    pub files: Files,
}

const FILE_KEY: &str = "file-refs";

impl Data {
    /// `folder` belongs to this app and this user alone. Received files go to `downloads`.
    pub fn open(folder: &Path, downloads: PathBuf) -> Result<Self, StoreError> {
        std::fs::create_dir_all(folder).map_err(|_| StoreError::Unavailable)?;
        let store = Store::open(&folder.join("sharely.sqlite"))?;
        let saved = store.secret(FILE_KEY)?.and_then(|key| key.try_into().ok());
        let key = match saved {
            Some(key) => key,
            None => {
                let key = system::random_key();
                store.set_secret(FILE_KEY, &key)?;
                key
            }
        };
        let files = Files::new(downloads, key);
        Ok(Self { store, files })
    }

    pub fn answer(&self, bytes: &[u8]) -> Answer {
        match frame::decode::<DataRequest>(bytes) {
            Some((request, blobs)) => self.run(request, &blobs).unwrap_or_else(|error| error),
            None => Answer::invalid(),
        }
    }

    fn run(&self, request: DataRequest, blobs: &[&[u8]]) -> Result<Answer, Answer> {
        let Self { store, files } = self;
        let one_blob = || match blobs {
            [blob] => Ok(*blob),
            _ => Err(Answer::invalid()),
        };
        let done = || Answer::ok(Value::Null);
        Ok(match request {
            DataRequest::Get { store: name, key } => optional(store.get(name, &key)?),
            DataRequest::List {
                store: name,
                prefix,
            } => {
                let (keys, values): (Vec<_>, Vec<_>) =
                    store.list(name, &prefix)?.into_iter().unzip();
                Answer::with(json!(keys), values)
            }
            DataRequest::Write {
                store: name,
                writes,
            } => {
                store.write(name, &pair(&writes, blobs)?)?;
                done()
            }
            DataRequest::SecretGet { name } => optional(store.secret(&own(&name))?),
            DataRequest::SecretSet { name } => {
                store.set_secret(&own(&name), one_blob()?)?;
                done()
            }
            DataRequest::SecretDelete { name } => {
                store.delete_secret(&own(&name))?;
                done()
            }
            DataRequest::FileOpen { r#ref } => Answer::ok(json!(files.open(&r#ref)?)),
            DataRequest::FileRead {
                r#ref,
                offset,
                length,
            } => Answer::with(Value::Null, vec![files.read(&r#ref, offset, length)?]),
            DataRequest::FileCreate { name, size } => Answer::ok(json!(files.create(&name, size)?)),
            DataRequest::FileResume { r#ref } => {
                files.resume(&r#ref)?;
                done()
            }
            DataRequest::FileWrite { r#ref, offset } => {
                files.write(&r#ref, offset, one_blob()?)?;
                done()
            }
            DataRequest::FileFinish { r#ref } => {
                files.finish(&r#ref)?;
                done()
            }
            DataRequest::FileDiscard { r#ref } => {
                files.discard(&r#ref);
                done()
            }
        })
    }
}

/// `true` with the bytes, or `false` when there is nothing.
fn optional(value: Option<Vec<u8>>) -> Answer {
    Answer::with(json!(value.is_some()), value.into_iter().collect())
}

/// The secrets of the page are apart from those of this program.
fn own(name: &str) -> String {
    format!("page/{name}")
}

fn pair<'a>(writes: &'a [WriteRequest], blobs: &[&'a [u8]]) -> Result<Vec<Write<'a>>, Answer> {
    let mut blobs = blobs.iter();
    let writes = writes
        .iter()
        .map(|write| match write {
            WriteRequest::Put { key } => blobs.next().map(|value| Write::Put(key, value)),
            WriteRequest::Delete { key } => Some(Write::Delete(key)),
        })
        .collect::<Option<Vec<_>>>();
    match (writes, blobs.next()) {
        (Some(writes), None) => Ok(writes),
        _ => Err(Answer::invalid()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_folder::TestFolder;

    fn ask(data: &Data, body: Value, blobs: &[Vec<u8>]) -> Value {
        data.answer(&frame::encode(&body, blobs)).body
    }

    #[test]
    fn a_request_that_does_not_fit_changes_nothing() {
        let folder = TestFolder::new();
        let data = Data::open(folder.path(), folder.join("downloads")).expect("opens");
        let invalid = json!({ "error": "invalid-request" });
        let put = json!({ "type": "put", "key": "a" });
        let writes = json!({ "do": "write", "store": "client", "writes": [put, put] });
        let requests = [
            (json!({ "do": "drop-everything" }), 0),
            (json!({ "do": "get", "store": "secrets", "key": "a" }), 0),
            (
                json!({ "do": "get", "store": "client", "key": "a", "more": 1 }),
                0,
            ),
            (writes.clone(), 1),
            (writes, 3),
            (json!({ "do": "secret-set", "name": "a" }), 0),
        ];
        for (body, blobs) in requests {
            let blobs = vec![vec![1]; blobs];
            assert_eq!(ask(&data, body.clone(), &blobs), invalid, "{body}");
        }
        let get = json!({ "do": "get", "store": "client", "key": "a" });
        assert_eq!(ask(&data, get, &[]), json!({ "ok": false }));
        assert_eq!(data.answer(b"nonsense").body, invalid);
    }

    #[test]
    fn the_page_cannot_reach_the_key_of_the_refs() {
        let folder = TestFolder::new();
        let data = Data::open(folder.path(), folder.join("downloads")).expect("opens");
        let get = json!({ "do": "secret-get", "name": FILE_KEY });
        assert_eq!(ask(&data, get, &[]), json!({ "ok": false }));
        assert!(data.store.secret(FILE_KEY).expect("reads").is_some());
    }
}
