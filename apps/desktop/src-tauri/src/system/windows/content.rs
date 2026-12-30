//! Between the formats of the Windows clipboard and what Sharely sends.

use std::io::Cursor;
use std::path::PathBuf;

use image::codecs::bmp::BmpDecoder;
use image::{DynamicImage, ImageFormat};

use super::clipboard::*;
use crate::system::Content;

/// Larger pictures are pasted as a file only. The uncompressed copies would take too much memory.
const MAX_PICTURE_BYTES: u64 = 30 * 1024 * 1024;
const PNG: &str = "PNG";
const DROP_EFFECT: &str = "Preferred DropEffect";
const DROPEFFECT_COPY: u32 = 1;

/// The markers and the text, which is all that watching needs.
pub fn watched_formats() -> Vec<u32> {
    [EXCLUDE, CAN_HISTORY, CAN_CLOUD, VIEWER_IGNORE]
        .map(register)
        .into_iter()
        .chain([CF_UNICODETEXT])
        .collect()
}

fn has(snapshot: &Snapshot, id: u32) -> bool {
    snapshot.get(id).is_some_and(|bytes| !bytes.is_empty())
}

/// Some apps empty the clipboard first and fill it in a second step.
pub fn is_filled(snapshot: &Snapshot) -> bool {
    [CF_HDROP, CF_UNICODETEXT, register(PNG), CF_DIB, CF_DIBV5]
        .iter()
        .any(|&id| has(snapshot, id))
}

/// Nothing for formats that Sharely does not send.
pub fn read(snapshot: &Snapshot) -> Option<Content> {
    if has(snapshot, CF_HDROP) {
        let files = decode_files(snapshot.get(CF_HDROP)?);
        return Some(Content::Files(
            files.into_iter().map(PathBuf::from).collect(),
        ));
    }
    if let Some(text) = snapshot.text().filter(|text| !text.is_empty()) {
        return Some(Content::Text(text.replace("\r\n", "\n")));
    }
    let bytes = match snapshot.get(register(PNG)) {
        Some(png) if !png.is_empty() => png.to_vec(),
        _ => {
            let bitmap = snapshot.get(CF_DIBV5).or_else(|| snapshot.get(CF_DIB))?;
            let decoder = BmpDecoder::new_without_file_header(Cursor::new(bitmap)).ok()?;
            png_of(&DynamicImage::from_decoder(decoder).ok()?)?
        }
    };
    let mime = "image/png".to_owned();
    Some(Content::Image { mime, bytes })
}

/// What an app that pastes may ask for.
#[derive(Default)]
pub struct Offer {
    /// Written at once. Explorer does not reliably paste a promised file list.
    pub written: Vec<Format>,
    /// Handed over when an app asks, which tells when the paste is done.
    pub promised: Vec<Format>,
}

/// Nothing when it cannot be made into something that other apps read.
pub fn offer(content: &Content) -> Option<Offer> {
    match content {
        Content::Text(text) => {
            let text = text.replace("\r\n", "\n").replace('\n', "\r\n");
            let bytes = encode_text(&text);
            Some(Offer {
                promised: vec![Format {
                    id: CF_UNICODETEXT,
                    bytes,
                }],
                ..Offer::default()
            })
        }
        Content::Image { bytes, .. } => Some(Offer {
            promised: picture(bytes)?,
            ..Offer::default()
        }),
        Content::Files(paths) => {
            let names = paths
                .iter()
                .map(|path| path.to_str().map(str::to_owned))
                .collect::<Option<Vec<_>>>()
                .filter(|names| !names.is_empty())?;
            let written = vec![
                Format {
                    id: CF_HDROP,
                    bytes: encode_files(&names),
                },
                Format {
                    id: register(DROP_EFFECT),
                    bytes: DROPEFFECT_COPY.to_le_bytes().to_vec(),
                },
            ];
            // So that a single picture can also go into a document.
            let promised = match paths.as_slice() {
                [path] => picture_in(path).unwrap_or_default(),
                _ => vec![],
            };
            Some(Offer { written, promised })
        }
    }
}

fn picture_in(path: &PathBuf) -> Option<Vec<Format>> {
    ImageFormat::from_path(path).ok()?;
    let is_small = path.metadata().ok()?.len() <= MAX_PICTURE_BYTES;
    picture(&is_small.then(|| std::fs::read(path).ok())??)
}

fn picture(bytes: &[u8]) -> Option<Vec<Format>> {
    let image = image::load_from_memory(bytes).ok()?;
    let is_png = image::guess_format(bytes).ok()? == ImageFormat::Png;
    let png = if is_png {
        bytes.to_vec()
    } else {
        png_of(&image)?
    };
    Some(vec![
        Format {
            id: register(PNG),
            bytes: png,
        },
        Format {
            id: CF_DIB,
            bytes: bitmap_of(&image),
        },
    ])
}

fn png_of(image: &DynamicImage) -> Option<Vec<u8>> {
    let mut bytes = Cursor::new(Vec::new());
    image.write_to(&mut bytes, ImageFormat::Png).ok()?;
    Some(bytes.into_inner())
}

/// The format that every program reads: 32 bits, from the bottom up. It cannot say what is
/// transparent, so that becomes white.
fn bitmap_of(image: &DynamicImage) -> Vec<u8> {
    let pixels = image.to_rgba8();
    let (width, height) = pixels.dimensions();
    let size = width as usize * height as usize * 4;
    let mut bytes = Vec::with_capacity(40 + size);
    for field in [40, width, height] {
        bytes.extend(field.to_le_bytes());
    }
    bytes.extend(1u16.to_le_bytes());
    bytes.extend(32u16.to_le_bytes());
    for field in [0, size as u32, 3780, 3780, 0, 0] {
        bytes.extend(field.to_le_bytes());
    }
    for row in pixels.rows().rev() {
        for pixel in row {
            let [red, green, blue, alpha] = pixel.0;
            let on_white = |color: u8| {
                let alpha = u32::from(alpha);
                ((u32::from(color) * alpha + 255 * (255 - alpha)) / 255) as u8
            };
            bytes.extend([on_white(blue), on_white(green), on_white(red), 0]);
        }
    }
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgba, RgbaImage};

    fn holding(formats: Vec<Format>) -> Snapshot {
        Snapshot {
            formats,
            skipped: vec![],
        }
    }

    fn sample() -> DynamicImage {
        let mut image = RgbaImage::from_pixel(3, 2, Rgba([10, 20, 30, 255]));
        image.put_pixel(0, 0, Rgba([200, 100, 50, 255]));
        image.put_pixel(2, 1, Rgba([0, 0, 0, 0]));
        image.into()
    }

    #[test]
    fn line_ends_are_those_of_windows_only_on_the_clipboard() {
        let offer = offer(&Content::Text("a\nb\r\nc".to_owned())).expect("text");
        assert_eq!(decode_text(&offer.promised[0].bytes), "a\r\nb\r\nc");
        let text = read(&holding(offer.promised));
        assert_eq!(text, Some(Content::Text("a\nb\nc".to_owned())));
    }

    #[test]
    fn a_bitmap_shows_the_same_picture() {
        let bitmap = Format {
            id: CF_DIB,
            bytes: bitmap_of(&sample()),
        };
        let Some(Content::Image { mime, bytes }) = read(&holding(vec![bitmap])) else {
            panic!("no picture");
        };
        assert_eq!(mime, "image/png");
        let image = image::load_from_memory(&bytes)
            .expect("a picture")
            .to_rgb8();
        assert_eq!(image.dimensions(), (3, 2));
        assert_eq!(image.get_pixel(0, 0).0, [200, 100, 50]);
        assert_eq!(image.get_pixel(1, 1).0, [10, 20, 30]);
        assert_eq!(image.get_pixel(2, 1).0, [255, 255, 255]);
    }

    #[test]
    fn a_png_is_passed_on_as_it_is() {
        let png = png_of(&sample()).expect("encodes");
        let mime = "image/png".to_owned();
        let content = Content::Image { mime, bytes: png };
        let offer = offer(&content).expect("a picture");
        assert_eq!(read(&holding(offer.promised)), Some(content));
    }

    #[test]
    fn files_win_over_their_names_as_text() {
        let paths = vec![PathBuf::from(r"C:\a b\하나.txt")];
        let mut formats = offer(&Content::Files(paths.clone()))
            .expect("files")
            .written;
        let text = Format {
            id: CF_UNICODETEXT,
            bytes: encode_text("하나.txt"),
        };
        formats.insert(0, text);
        assert_eq!(read(&holding(formats)), Some(Content::Files(paths)));
    }

    #[test]
    fn nothing_is_offered_for_broken_content() {
        let mime = "image/png".to_owned();
        let broken = Content::Image {
            mime,
            bytes: vec![1, 2, 3],
        };
        assert!(offer(&broken).is_none());
        assert!(offer(&Content::Files(vec![])).is_none());
        assert_eq!(read(&Snapshot::default()), None);
    }
}
