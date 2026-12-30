//! The icon in the menu bar.

use tauri::image::Image;

use crate::system::TrayLook;

/// As every other icon in the menu bar does.
pub const TRAY_OPENS_MENU: bool = true;
/// The system colors the picture for a light or a dark menu bar.
pub const TRAY_IS_TEMPLATE: bool = true;

macro_rules! icon {
    ($name:literal) => {
        include_bytes!(concat!("../../../../../../packages/brand/icons/", $name)).as_slice()
    };
}

/// So there is only one look.
pub const fn tray_look() -> TrayLook {
    TrayLook {
        is_light: false,
        size: 36,
    }
}

/// Made for the sharper screens. The system makes it smaller for the others.
pub fn tray_picture(_: TrayLook, is_online: bool) -> Option<Image<'static>> {
    let file = if is_online {
        icon!("trayTemplate@2x.png")
    } else {
        icon!("trayOfflineTemplate@2x.png")
    };
    let picture = image::load_from_memory(file).ok()?.into_rgba8();
    let (width, height) = picture.dimensions();
    Some(Image::new_owned(picture.into_raw(), width, height))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_pictures_can_be_read() {
        for is_online in [true, false] {
            let picture = tray_picture(tray_look(), is_online).expect("a picture");
            assert_eq!(picture.height(), 36);
        }
    }
}
