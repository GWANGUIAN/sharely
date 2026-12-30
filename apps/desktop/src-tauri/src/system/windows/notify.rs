//! Notifications. The shortcut of the installer gives them their name and icon.

use std::sync::Arc;

use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::TypedEventHandler;
use windows::UI::Notifications::{
    NotificationSetting, ToastNotification, ToastNotificationHistory, ToastNotificationManager,
    ToastNotifier,
};
use windows::core::{HSTRING, IInspectable, Result};

use crate::system::{APP_ID, Permission};

type OnOpen = Arc<dyn Fn(String) + Send + Sync>;

pub struct Notifier {
    on_open: OnOpen,
}

impl Notifier {
    /// `on_open` gets the ID of the notification that the person has clicked.
    pub fn new(on_open: impl Fn(String) + Send + Sync + 'static) -> Self {
        let on_open = Arc::new(on_open);
        Self { on_open }
    }

    /// Windows shows them unless the person has turned them off.
    pub fn permission(&self) -> Permission {
        // Before the first notification Windows does not know the app yet.
        let setting = notifier().and_then(|notifier| notifier.Setting());
        if setting.is_ok_and(|setting| setting == NotificationSetting::Enabled) {
            Permission::Granted
        } else {
            Permission::Denied
        }
    }

    /// There is no question to ask.
    pub fn request_permission(&self) -> Permission {
        self.permission()
    }

    /// Replaces an earlier one with the same ID. Returns whether Windows took it.
    pub fn show(&self, id: &str, title: &str, body: &str) -> bool {
        self.try_show(id, title, body).is_ok()
    }

    fn try_show(&self, id: &str, title: &str, body: &str) -> Result<()> {
        let document = XmlDocument::new()?;
        document.LoadXml(&HSTRING::from(xml_of(title, body)))?;
        let toast = ToastNotification::CreateToastNotification(&document)?;
        toast.SetTag(&tag_of(id))?;
        let on_open = Arc::clone(&self.on_open);
        let id = id.to_owned();
        toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(
            move |_, _| {
                on_open(id.clone());
                Ok(())
            },
        ))?;
        notifier()?.Show(&toast)
    }

    /// Nothing happens when the person has closed it already.
    pub fn dismiss(&self, id: &str) {
        let _ = history().and_then(|history| {
            history.RemoveGroupedTagWithId(&tag_of(id), &HSTRING::new(), &HSTRING::from(APP_ID))
        });
    }

    /// Nobody would answer a click any more once the app is gone.
    pub fn clear(&self) {
        let _ = history().and_then(|history| history.ClearWithId(&HSTRING::from(APP_ID)));
    }
}

fn notifier() -> Result<ToastNotifier> {
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(APP_ID))
}

fn history() -> Result<ToastNotificationHistory> {
    ToastNotificationManager::History()
}

/// Windows takes up to 64 characters.
fn tag_of(id: &str) -> HSTRING {
    HSTRING::from(id.chars().take(64).collect::<String>())
}

/// The names of devices and the content come from outside.
fn xml_of(title: &str, body: &str) -> String {
    let body = match body {
        "" => String::new(),
        body => format!("<text>{}</text>", escaped(body)),
    };
    let title = escaped(title);
    format!(
        "<toast><visual><binding template=\"ToastGeneric\"><text>{title}</text>{body}</binding></visual></toast>"
    )
}

/// XML does not allow most control characters at all, not even escaped.
fn escaped(text: &str) -> String {
    let allowed: String = text
        .chars()
        .filter(|&each| !each.is_control() || each == '\n')
        .filter(|&each| !matches!(each, '\u{FFFE}' | '\u{FFFF}'))
        .collect();
    html_escape::encode_quoted_attribute(&allowed).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn content_cannot_change_the_notification() {
        let title = "</text><action content='x'/>\u{1}\u{FFFF}";
        let document = XmlDocument::new().expect("a document");
        let xml = xml_of(title, "a & \"b\" <c>\nd");
        document.LoadXml(&HSTRING::from(xml)).expect("valid XML");
        let texts = document
            .GetElementsByTagName(&HSTRING::from("text"))
            .expect("texts");
        let text = |index| {
            let node = texts.Item(index).expect("a text");
            node.InnerText().expect("its text").to_string()
        };
        assert_eq!(texts.Length(), Ok(2));
        assert_eq!(text(0), "</text><action content='x'/>");
        assert_eq!(text(1), "a & \"b\" <c>\nd");
    }

    #[test]
    fn a_notification_without_a_body_has_one_line() {
        assert!(!xml_of("a", "").contains("<text></text>"));
    }
}
