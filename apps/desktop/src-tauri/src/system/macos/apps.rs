//! Facts about other programs.

use objc2::rc::autoreleasepool;
use objc2_app_kit::{NSApplicationActivationPolicy, NSRunningApplication, NSWorkspace};

use crate::system::FrontApp;

/// Names that the shared screens know. Everything else has the name that the system shows.
const KNOWN: [(&str, &str); 7] = [
    ("com.apple.Safari", "Safari"),
    ("com.apple.Notes", "Notes"),
    ("com.apple.Terminal", "Terminal"),
    ("com.apple.finder", "Finder"),
    ("com.google.Chrome", "Chrome"),
    ("com.microsoft.edgemac", "Edge"),
    ("com.microsoft.VSCode", "VS Code"),
];

/// The app that gets the keys.
pub struct Target {
    pub pid: i32,
    pub bundle: String,
}

impl Target {
    /// Nothing while no app is in front, for example on the lock screen.
    pub fn foreground() -> Option<Self> {
        autoreleasepool(|_| {
            let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
            let bundle = app.bundleIdentifier();
            Some(Self {
                pid: app.processIdentifier(),
                bundle: bundle.map(|id| id.to_string()).unwrap_or_default(),
            })
        })
    }
}

pub fn name_of(app: &NSRunningApplication) -> Option<String> {
    let bundle = app.bundleIdentifier().map(|id| id.to_string());
    let known = KNOWN
        .iter()
        .find(|(id, _)| bundle.as_deref() == Some(id))
        .map(|&(_, name)| name.to_owned());
    known.or_else(|| app.localizedName().map(|name| name.to_string()))
}

pub fn front_app() -> Option<FrontApp> {
    autoreleasepool(|_| {
        let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
        Some(FrontApp {
            name: name_of(&app)?,
            is_elevated: false, // Every app gets the keys here.
        })
    })
}

/// Names of programs in the Dock, without this one.
pub fn running_apps() -> Vec<String> {
    autoreleasepool(|_| {
        let own = std::process::id() as i32;
        let mut names: Vec<_> = NSWorkspace::sharedWorkspace()
            .runningApplications()
            .iter()
            .filter(|app| app.activationPolicy() == NSApplicationActivationPolicy::Regular)
            .filter(|app| app.processIdentifier() != own)
            .filter_map(|app| name_of(&app))
            .collect();
        names.sort_by_key(|name| name.to_lowercase());
        names.dedup();
        names
    })
}

/// The panel does not take the place of the app in front, so there is nothing to remember.
pub const fn front_window() -> isize {
    0
}
