//! The clipboard of macOS, with every type that it can keep.

use std::sync::{Mutex, MutexGuard, PoisonError};

use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::ProtocolObject;
use objc2::{AnyThread, define_class, msg_send};
use objc2_app_kit::{
    NSPasteboard, NSPasteboardContentsOptions, NSPasteboardItem, NSPasteboardItemDataProvider,
    NSPasteboardType, NSPasteboardWriting,
};
use objc2_foundation::{NSArray, NSData, NSObject, NSObjectProtocol, NSString};

use super::content;

pub const TEXT: &str = "public.utf8-plain-text";
pub const PNG: &str = "public.png";
pub const TIFF: &str = "public.tiff";
pub const JPEG: &str = "public.jpeg";
pub const FILE: &str = "public.file-url";
/// The convention of nspasteboard.org, which password managers and clipboard histories follow.
const CONCEALED: &str = "org.nspasteboard.ConcealedType";
const TRANSIENT: &str = "org.nspasteboard.TransientType";
/// The marker above is from Sharely and not from the app that the content is from.
const RESTORED: &str = "app.sharely.desktop.restored";
/// Tells the provider which of several items was asked for.
const INDEX: &str = "app.sharely.desktop.index";

/// Types and their data, of one thing on the clipboard.
pub type Item = Vec<(String, Vec<u8>)>;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Snapshot {
    pub items: Vec<Item>,
    /// Types that were announced but gave no data.
    pub skipped: Vec<String>,
}

impl Snapshot {
    /// Nothing for data that is there but empty.
    pub fn get<'a>(&'a self, kind: &'a str) -> Option<&'a [u8]> {
        self.all(kind).next()
    }

    pub fn all<'a>(&'a self, kind: &'a str) -> impl Iterator<Item = &'a [u8]> {
        self.items
            .iter()
            .flatten()
            .filter(move |(name, bytes)| name == kind && !bytes.is_empty())
            .map(|(_, bytes)| bytes.as_slice())
    }

    fn has(&self, kind: &str) -> bool {
        self.items.iter().flatten().any(|(name, _)| name == kind)
            || self.skipped.iter().any(|name| name == kind)
    }

    /// The app that it is from does not want that it is recorded.
    pub fn is_private(&self) -> bool {
        self.has(CONCEALED) || (self.has(TRANSIENT) && !self.has(RESTORED))
    }
}

fn general() -> Retained<NSPasteboard> {
    NSPasteboard::generalPasteboard()
}

/// Another number after every change. There is no notification for it.
pub fn change_count() -> isize {
    autoreleasepool(|_| general().changeCount())
}

/// Only the names, so the app does not have to make the data.
pub fn types() -> Vec<String> {
    autoreleasepool(|_| {
        general()
            .types()
            .map(|types| types.iter().map(|name| name.to_string()).collect())
            .unwrap_or_default()
    })
}

/// Nothing when the system has refused it, which is not the same as an empty clipboard.
pub fn snapshot() -> Option<Snapshot> {
    autoreleasepool(|_| {
        let mut result = Snapshot::default();
        for item in general().pasteboardItems()?.iter() {
            let mut kept = Item::new();
            for name in item.types().iter() {
                match item.dataForType(&name) {
                    Some(data) => kept.push((name.to_string(), data.to_vec())),
                    None => result.skipped.push(name.to_string()),
                }
            }
            result.items.push(kept);
        }
        Some(result)
    })
}

fn write_items(
    items: &[Retained<NSPasteboardItem>],
    options: NSPasteboardContentsOptions,
) -> Option<isize> {
    let pasteboard = general();
    pasteboard.prepareForNewContentsWithOptions(options);
    if items.is_empty() {
        return Some(pasteboard.changeCount());
    }
    let objects: Vec<&ProtocolObject<dyn NSPasteboardWriting>> = items
        .iter()
        .map(|item| ProtocolObject::from_ref(&**item))
        .collect();
    pasteboard
        .writeObjects(&NSArray::from_slice(&objects))
        .then(|| pasteboard.changeCount())
}

fn item_of(content: &Item) -> Retained<NSPasteboardItem> {
    let item = NSPasteboardItem::new();
    for (name, bytes) in content {
        item.setData_forType(&NSData::with_bytes(bytes), &NSString::from_str(name));
    }
    item
}

fn mark(item: &NSPasteboardItem, kind: &str) {
    item.setData_forType(&NSData::new(), &NSString::from_str(kind));
}

/// As if the person had copied it. Returns the new change number.
pub fn write(items: &[Item]) -> Option<isize> {
    autoreleasepool(|_| {
        let items: Vec<_> = items.iter().map(item_of).collect();
        write_items(&items, NSPasteboardContentsOptions::empty())
    })
}

/// Puts back what was there. Clipboard histories have it already, and so do other Apple devices.
pub fn restore(backup: &Snapshot) -> Option<isize> {
    autoreleasepool(|_| {
        let items: Vec<_> = backup.items.iter().map(item_of).collect();
        if let Some(first) = items.first()
            && !backup.has(TRANSIENT)
        {
            mark(first, TRANSIENT);
            mark(first, RESTORED);
        }
        write_items(&items, NSPasteboardContentsOptions::CurrentHostOnly)
    })
}

struct Promise {
    items: Vec<Item>,
    reads: usize,
}

static PROMISE: Mutex<Promise> = Mutex::new(Promise {
    items: vec![],
    reads: 0,
});

fn promised() -> MutexGuard<'static, Promise> {
    PROMISE.lock().unwrap_or_else(PoisonError::into_inner)
}

/// How often an app has asked for something since `promise`.
pub fn reads() -> usize {
    promised().reads
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements and Provider does not implement Drop.
    #[unsafe(super(NSObject))]
    struct Provider;

    unsafe impl NSObjectProtocol for Provider {}

    unsafe impl NSPasteboardItemDataProvider for Provider {
        #[unsafe(method(pasteboard:item:provideDataForType:))]
        fn provide(
            &self,
            _pasteboard: Option<&NSPasteboard>,
            item: &NSPasteboardItem,
            kind: &NSPasteboardType,
        ) {
            let index = item
                .stringForType(&NSString::from_str(INDEX))
                .and_then(|text| text.to_string().parse::<usize>().ok())
                .unwrap_or(0);
            let name = kind.to_string();
            let bytes = {
                let promise = promised();
                let content = promise.items.get(index);
                let find = |name: &str| {
                    let (_, bytes) = content?.iter().find(|(kind, _)| kind == name)?;
                    Some(bytes.clone())
                };
                // Few apps ask for it, and it is large.
                find(&name).or_else(|| find(PNG).and_then(|png| content::tiff_of(&png)))
            };
            if let Some(bytes) = bytes {
                item.setData_forType(&NSData::with_bytes(&bytes), kind);
            }
            promised().reads += 1;
        }
    }
);

/// Hands over the data when an app asks for it, which tells when the paste is done.
pub fn promise(items: Vec<Item>) -> Option<isize> {
    let kinds: Vec<Vec<_>> = items
        .iter()
        .map(|item| {
            let mut names: Vec<_> = item
                .iter()
                .map(|(name, _)| NSString::from_str(name))
                .collect();
            if item.iter().any(|(name, _)| name == PNG) {
                names.push(NSString::from_str(TIFF));
            }
            names
        })
        .collect();
    *promised() = Promise { items, reads: 0 };
    autoreleasepool(|_| {
        let provider: Retained<Provider> = unsafe { msg_send![Provider::alloc(), init] };
        let mut items = vec![];
        for (index, names) in kinds.iter().enumerate() {
            let item = NSPasteboardItem::new();
            let is_taken = item.setDataProvider_forTypes(
                ProtocolObject::from_ref(&*provider),
                &NSArray::from_retained_slice(names),
            );
            if !is_taken {
                return None;
            }
            item.setString_forType(
                &NSString::from_str(&index.to_string()),
                &NSString::from_str(INDEX),
            );
            if index == 0 {
                mark(&item, TRANSIENT);
            }
            items.push(item);
        }
        write_items(&items, NSPasteboardContentsOptions::CurrentHostOnly)
    })
}

/// Nothing stays in memory after a paste.
pub fn forget_promise() {
    promised().items.clear();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(names: &[&str]) -> Snapshot {
        Snapshot {
            items: vec![
                names
                    .iter()
                    .map(|&name| (name.to_owned(), vec![]))
                    .collect(),
            ],
            skipped: vec![],
        }
    }

    #[test]
    fn only_the_marks_of_other_apps_count() {
        assert!(!with(&[TEXT]).is_private());
        assert!(with(&[TEXT, CONCEALED]).is_private());
        assert!(with(&[TEXT, TRANSIENT]).is_private());
        assert!(!with(&[TEXT, TRANSIENT, RESTORED]).is_private());
        assert!(with(&[CONCEALED, TRANSIENT, RESTORED]).is_private());
        let skipped = Snapshot {
            items: vec![],
            skipped: vec![CONCEALED.to_owned()],
        };
        assert!(skipped.is_private());
    }
}
