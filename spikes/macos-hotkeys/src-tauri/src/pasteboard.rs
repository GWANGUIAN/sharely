//! Pasteboard access that keeps every type it can. Nothing here logs content.

use std::sync::Mutex;
use std::time::Instant;

use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::ProtocolObject;
use objc2::{AnyThread, define_class, msg_send};
use objc2_app_kit::{
    NSPasteboard, NSPasteboardContentsOptions, NSPasteboardItem, NSPasteboardItemDataProvider,
    NSPasteboardType, NSPasteboardWriting,
};
use objc2_foundation::{NSArray, NSData, NSObject, NSObjectProtocol, NSString, NSURL};

/// nspasteboard.org convention that clipboard managers follow.
pub const TRANSIENT: &str = "org.nspasteboard.TransientType";
pub const CONCEALED: &str = "org.nspasteboard.ConcealedType";
pub const TEXT: &str = "public.utf8-plain-text";
pub const HTML: &str = "public.html";
pub const PNG: &str = "public.png";
pub const TIFF: &str = "public.tiff";
pub const FILE: &str = "public.file-url";

pub type Item = Vec<(String, Vec<u8>)>;

#[derive(Clone, Default, PartialEq, Eq)]
pub struct Snapshot {
    pub items: Vec<Item>,
    /// Types that were announced but gave no data.
    pub skipped: Vec<String>,
}

impl Snapshot {
    pub fn get(&self, kind: &str) -> Option<&[u8]> {
        self.items
            .iter()
            .flatten()
            .find(|(name, _)| name == kind)
            .map(|(_, bytes)| bytes.as_slice())
    }

    pub fn has(&self, kind: &str) -> bool {
        self.get(kind).is_some() || self.skipped.iter().any(|name| name == kind)
    }

    pub fn size(&self) -> usize {
        self.items.iter().flatten().map(|(_, b)| b.len()).sum()
    }

    /// Everything except the marker the engine adds.
    pub fn same_content(&self, other: &Self) -> bool {
        let clean = |snapshot: &Self| -> Vec<Item> {
            snapshot
                .items
                .iter()
                .map(|item| {
                    let mut item: Item = item
                        .iter()
                        .filter(|(name, _)| name != TRANSIENT)
                        .cloned()
                        .collect();
                    item.sort();
                    item
                })
                .collect()
        };
        clean(self) == clean(other)
    }

    pub fn text(&self) -> Option<String> {
        self.get(TEXT)
            .map(|bytes| String::from_utf8_lossy(bytes).into_owned())
    }

    /// Finder writes file reference URLs, so they are turned into paths.
    pub fn files(&self) -> Vec<String> {
        autoreleasepool(|_| {
            self.items
                .iter()
                .flatten()
                .filter(|(name, _)| name == FILE)
                .filter_map(|(_, bytes)| {
                    let url = NSString::from_str(&String::from_utf8_lossy(bytes));
                    NSURL::URLWithString(&url)?
                        .path()
                        .map(|path| path.to_string())
                })
                .collect()
        })
    }

    pub fn kind(&self) -> Option<&'static str> {
        let filled = |kind| self.get(kind).is_some_and(|bytes| !bytes.is_empty());
        if filled(FILE) {
            Some("files")
        } else if filled(TEXT) {
            Some("text")
        } else if filled(PNG) || filled(TIFF) {
            Some("image")
        } else {
            None
        }
    }
}

fn general() -> Retained<NSPasteboard> {
    NSPasteboard::generalPasteboard()
}

pub fn change_count() -> isize {
    autoreleasepool(|_| general().changeCount())
}

/// Type names only. Does not ask the source app for data.
pub fn types() -> Vec<String> {
    autoreleasepool(|_| {
        general()
            .types()
            .map(|types| types.iter().map(|name| name.to_string()).collect())
            .unwrap_or_default()
    })
}

/// 0 default, 1 ask, 2 always allow, 3 always deny.
/// Main thread only: AppKit throws on other threads while the privacy alert is in use.
pub fn access_behavior() -> isize {
    autoreleasepool(|_| {
        let pasteboard = general();
        unsafe { msg_send![&*pasteboard, accessBehavior] }
    })
}

/// None when the system refused or failed the read, which is not an empty clipboard.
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

fn write_items(items: &[Retained<NSPasteboardItem>]) -> Option<isize> {
    let pasteboard = general();
    // Temporary content must not reach other Apple devices through Universal Clipboard.
    pasteboard.prepareForNewContentsWithOptions(NSPasteboardContentsOptions::CurrentHostOnly);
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

/// Writes all types at once and returns the new change number.
pub fn write(snapshot: &Snapshot, transient: bool) -> Option<isize> {
    autoreleasepool(|_| {
        let mut ok = true;
        let mut items = vec![];
        for (index, content) in snapshot.items.iter().enumerate() {
            let item = NSPasteboardItem::new();
            for (name, bytes) in content {
                ok &= item.setData_forType(&NSData::with_bytes(bytes), &NSString::from_str(name));
            }
            if transient && index == 0 && !content.iter().any(|(name, _)| name == TRANSIENT) {
                item.setData_forType(&NSData::new(), &NSString::from_str(TRANSIENT));
            }
            items.push(item);
        }
        let count = write_items(&items)?;
        ok.then_some(count)
    })
}

#[derive(Clone)]
pub struct Read {
    pub kind: String,
    pub at: Instant,
}

static PROMISED: Mutex<Vec<Item>> = Mutex::new(vec![]);
static READS: Mutex<Vec<Read>> = Mutex::new(vec![]);

pub fn reads() -> Vec<Read> {
    READS.lock().map(|reads| reads.clone()).unwrap_or_default()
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
            let at = Instant::now();
            let name = kind.to_string();
            let index = item
                .stringForType(&NSString::from_str(INDEX))
                .and_then(|text| text.to_string().parse::<usize>().ok())
                .unwrap_or(0);
            if let Ok(items) = PROMISED.lock()
                && let Some((_, bytes)) = items
                    .get(index)
                    .and_then(|item| item.iter().find(|(kind, _)| *kind == name))
            {
                item.setData_forType(&NSData::with_bytes(bytes), kind);
            }
            if let Ok(mut reads) = READS.lock() {
                reads.push(Read { kind: name, at });
            }
        }
    }
);

/// Tells the provider which of several items was asked for.
const INDEX: &str = "stream.sharely.spike.index";

/// Announces the types and hands out the data when an app asks, so the read is observable.
pub fn promise(slot: &Snapshot) -> Option<isize> {
    if let Ok(mut reads) = READS.lock() {
        reads.clear();
    }
    if let Ok(mut promised) = PROMISED.lock() {
        promised.clone_from(&slot.items);
    }
    autoreleasepool(|_| {
        let provider: Retained<Provider> = unsafe { msg_send![Provider::alloc(), init] };
        let mut items = vec![];
        for (index, content) in slot.items.iter().enumerate() {
            let item = NSPasteboardItem::new();
            let names: Vec<_> = content
                .iter()
                .map(|(name, _)| NSString::from_str(name))
                .collect();
            let ok = item.setDataProvider_forTypes(
                ProtocolObject::from_ref(&*provider),
                &NSArray::from_retained_slice(&names),
            );
            if !ok {
                return None;
            }
            item.setString_forType(
                &NSString::from_str(&index.to_string()),
                &NSString::from_str(INDEX),
            );
            if index == 0 {
                item.setData_forType(&NSData::new(), &NSString::from_str(TRANSIENT));
            }
            items.push(item);
        }
        write_items(&items)
    })
}
