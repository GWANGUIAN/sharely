//! Between the types of the macOS clipboard and what Sharely sends.

use std::path::PathBuf;

use image::ImageFormat;
use objc2::AnyThread;
use objc2::rc::autoreleasepool;
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep};
use objc2_foundation::{NSData, NSDictionary, NSString, NSURL};

use super::pasteboard::{FILE, Item, JPEG, PNG, Snapshot, TEXT, TIFF};
use crate::system::Content;

/// Nothing for types that Sharely does not send.
pub fn read(snapshot: &Snapshot) -> Option<Content> {
    let files: Vec<_> = snapshot.all(FILE).filter_map(path_of).collect();
    if !files.is_empty() {
        return Some(Content::Files(files));
    }
    if let Some(text) = snapshot.get(TEXT) {
        let text = String::from_utf8_lossy(text).replace("\r\n", "\n");
        return Some(Content::Text(text));
    }
    let bytes = match snapshot.get(PNG) {
        Some(png) => png.to_vec(),
        None => {
            let other = snapshot.get(TIFF).or_else(|| snapshot.get(JPEG))?;
            convert(other, NSBitmapImageFileType::PNG)?
        }
    };
    let mime = "image/png".to_owned();
    Some(Content::Image { mime, bytes })
}

/// Finder writes numbers instead of names. The system knows which file they stand for.
fn path_of(url: &[u8]) -> Option<PathBuf> {
    autoreleasepool(|_| {
        let url = NSString::from_str(std::str::from_utf8(url).ok()?);
        let path = NSURL::URLWithString(&url)?.path()?;
        Some(PathBuf::from(path.to_string()))
    })
}

/// VS Code copies the whole line when nothing is selected, and says so.
pub fn is_from_empty_selection(snapshot: &Snapshot) -> bool {
    let mark: Vec<u8> = "\"isFromEmptySelection\":true"
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect();
    snapshot
        .get("org.chromium.web-custom-data")
        .is_some_and(|bytes| bytes.windows(mark.len()).any(|part| part == mark))
}

/// Nothing when it cannot be made into something that other apps read.
pub fn offer(content: &Content) -> Option<Vec<Item>> {
    let one = |kind: &str, bytes| Some(vec![vec![(kind.to_owned(), bytes)]]);
    match content {
        Content::Text(text) => one(TEXT, text.replace("\r\n", "\n").into_bytes()),
        Content::Image { bytes, .. } => one(PNG, png_of(bytes)?),
        Content::Files(paths) => {
            let items: Option<Vec<Item>> = paths
                .iter()
                .map(|path| {
                    let url = NSURL::fileURLWithPath(&NSString::from_str(path.to_str()?));
                    let url = url.absoluteString()?.to_string();
                    Some(vec![(FILE.to_owned(), url.into_bytes())])
                })
                .collect();
            items.filter(|items| !items.is_empty())
        }
    }
}

fn png_of(bytes: &[u8]) -> Option<Vec<u8>> {
    let image = image::load_from_memory(bytes).ok()?;
    if image::guess_format(bytes).ok()? == ImageFormat::Png {
        return Some(bytes.to_vec());
    }
    let mut png = std::io::Cursor::new(Vec::new());
    image.write_to(&mut png, ImageFormat::Png).ok()?;
    Some(png.into_inner())
}

/// What older programs ask for.
pub fn tiff_of(png: &[u8]) -> Option<Vec<u8>> {
    convert(png, NSBitmapImageFileType::TIFF)
}

fn convert(bytes: &[u8], format: NSBitmapImageFileType) -> Option<Vec<u8>> {
    autoreleasepool(|_| {
        let data = NSData::with_bytes(bytes);
        let picture = NSBitmapImageRep::initWithData(NSBitmapImageRep::alloc(), &data)?;
        let options = NSDictionary::new();
        let made = unsafe { picture.representationUsingType_properties(format, &options) }?;
        Some(made.to_vec())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{DynamicImage, Rgba, RgbaImage};

    fn holding(items: Vec<Item>) -> Snapshot {
        Snapshot {
            items,
            skipped: vec![],
        }
    }

    fn sample(format: ImageFormat) -> Vec<u8> {
        let mut image = RgbaImage::from_pixel(3, 2, Rgba([10, 20, 30, 255]));
        image.put_pixel(0, 0, Rgba([200, 100, 50, 255]));
        let mut bytes = std::io::Cursor::new(Vec::new());
        let image = DynamicImage::from(image);
        image.write_to(&mut bytes, format).expect("encodes");
        bytes.into_inner()
    }

    #[test]
    fn text_comes_back_with_plain_line_ends() {
        let items = offer(&Content::Text("가\r\nb\nc".to_owned())).expect("text");
        let text = read(&holding(items));
        assert_eq!(text, Some(Content::Text("가\nb\nc".to_owned())));
    }

    #[test]
    fn a_picture_that_is_only_there_as_tiff_becomes_a_png() {
        let tiff = tiff_of(&sample(ImageFormat::Png)).expect("converts");
        let Some(Content::Image { mime, bytes }) =
            read(&holding(vec![vec![(TIFF.to_owned(), tiff)]]))
        else {
            panic!("no picture");
        };
        assert_eq!(mime, "image/png");
        let image = image::load_from_memory(&bytes)
            .expect("a picture")
            .to_rgb8();
        assert_eq!(image.dimensions(), (3, 2));
        assert_eq!(image.get_pixel(0, 0).0, [200, 100, 50]);
        assert_eq!(image.get_pixel(2, 1).0, [10, 20, 30]);
    }

    #[test]
    fn a_png_is_passed_on_as_it_is_and_others_are_converted() {
        let png = sample(ImageFormat::Png);
        let image = |bytes: &[u8]| Content::Image {
            mime: "image/png".to_owned(),
            bytes: bytes.to_vec(),
        };
        let items = offer(&image(&png)).expect("a picture");
        assert_eq!(read(&holding(items)), Some(image(&png)));
        let items = offer(&image(&sample(ImageFormat::Bmp))).expect("a picture");
        let made = image::guess_format(&items[0][0].1);
        assert_eq!(made.expect("a format"), ImageFormat::Png);
    }

    #[test]
    fn files_win_over_their_names_as_text() {
        let paths = vec![PathBuf::from("/a b/one #1.txt"), PathBuf::from("/c%20d")];
        let mut items = offer(&Content::Files(paths.clone())).expect("files");
        items[0].insert(0, (TEXT.to_owned(), b"names".to_vec()));
        assert_eq!(read(&holding(items)), Some(Content::Files(paths)));
    }

    #[test]
    fn finds_the_mark_of_a_line_without_a_selection() {
        let custom = |text: &str| {
            let bytes = text.encode_utf16().flat_map(u16::to_le_bytes).collect();
            holding(vec![vec![(
                "org.chromium.web-custom-data".to_owned(),
                bytes,
            )]])
        };
        assert!(is_from_empty_selection(&custom(
            "{\"isFromEmptySelection\":true}"
        )));
        assert!(!is_from_empty_selection(&custom(
            "{\"isFromEmptySelection\":false}"
        )));
        assert!(!is_from_empty_selection(&Snapshot::default()));
    }

    #[test]
    fn nothing_is_offered_for_broken_content() {
        let broken = Content::Image {
            mime: "image/png".to_owned(),
            bytes: vec![1, 2, 3],
        };
        assert!(offer(&broken).is_none());
        assert!(offer(&Content::Files(vec![])).is_none());
        assert_eq!(read(&Snapshot::default()), None);
        let empty = holding(vec![vec![(TEXT.to_owned(), vec![])]]);
        assert_eq!(read(&empty), None);
    }
}
