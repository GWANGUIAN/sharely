//! The icon next to the clock.

use std::io::Cursor;

use ico::IconDir;
use tauri::image::Image;

use crate::system::TrayLook;

/// A click opens the window, and only the other button the menu.
pub const TRAY_OPENS_MENU: bool = false;
/// The colors of the picture are those that are shown.
pub const TRAY_IS_TEMPLATE: bool = false;

macro_rules! icon {
    ($name:literal) => {
        include_bytes!(concat!("../../../../../../packages/brand/icons/", $name)).as_slice()
    };
}

fn file_for(is_light: bool, is_online: bool) -> &'static [u8] {
    match (is_light, is_online) {
        (false, true) => icon!("tray.ico"),
        (true, true) => icon!("tray-light.ico"),
        (false, false) => icon!("tray-offline.ico"),
        (true, false) => icon!("tray-offline-light.ico"),
    }
}

/// The smallest picture that does not have to be made larger.
pub fn tray_picture(look: TrayLook, is_online: bool) -> Option<Image<'static>> {
    let file = file_for(look.is_light, is_online);
    let folder = IconDir::read(Cursor::new(file)).ok()?;
    let entries = folder.entries();
    let fits = entries.iter().filter(|entry| entry.width() >= look.size);
    let entry = fits
        .min_by_key(|entry| entry.width())
        .or_else(|| entries.iter().max_by_key(|entry| entry.width()))?;
    let image = entry.decode().ok()?;
    let (width, height) = (image.width(), image.height());
    Some(Image::new_owned(image.rgba_data().to_vec(), width, height))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_scale_gets_a_picture_of_its_own_size() {
        // 100, 125, 150 and 200 % of 16 pixels, then larger than anything in the file.
        for (size, expected) in [(16, 16), (20, 20), (24, 24), (28, 32), (32, 32), (40, 32)] {
            for (is_light, is_online) in
                [(true, true), (true, false), (false, true), (false, false)]
            {
                let look = TrayLook { is_light, size };
                let image = tray_picture(look, is_online).expect("a picture");
                assert_eq!((image.width(), image.height()), (expected, expected));
            }
        }
    }
}
