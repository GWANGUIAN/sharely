//! Copy and paste procedures. Reports never carry clipboard content.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::access::{self, Target};
use crate::keys;
use crate::pasteboard::{self as pb, Snapshot};

/// How long an app may take to answer the copy key.
const COPY_LIMIT: Duration = Duration::from_millis(500);
const PASTE_LIMIT: Duration = Duration::from_secs(2);
/// The change number has no notification, so it is asked this often.
const POLL: Duration = Duration::from_millis(1);
/// The announced types must stay the same this long, because apps add them one by one.
const TYPES_STABLE: Duration = Duration::from_millis(8);
/// No further type was asked for during this time.
const READS_DONE: Duration = Duration::from_millis(80);
/// The read cannot be seen when another program read the promise first.
const BLIND_WAIT: Duration = Duration::from_secs(1);

static SLOT: Mutex<Option<Snapshot>> = Mutex::new(None);

pub fn slot() -> Option<Snapshot> {
    SLOT.lock().ok().and_then(|slot| slot.clone())
}

pub fn set_slot(content: Option<Snapshot>) {
    if let Ok(mut slot) = SLOT.lock() {
        *slot = content;
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Copied,
    NoSelection,
    /// VS Code copies the current line when nothing is selected.
    EmptySelectionLine,
    Private,
    UnsupportedContent,
    Pasted,
    /// Another program read the content first, so the paste could not be observed.
    Unconfirmed,
    NotRead,
    NothingToPaste,
    NoPermission,
    ClipboardRefused,
}

#[derive(Clone, Debug, Serialize)]
pub struct Report {
    pub outcome: Outcome,
    pub target: Target,
    pub kind: Option<&'static str>,
    pub secure_input: bool,
    /// From the shortcut until the app changed or read the clipboard.
    pub answered_ms: Option<f64>,
    pub total_ms: f64,
    pub backup_ms: f64,
    /// None when someone else changed the clipboard, which then stays as it is.
    pub restored: Option<bool>,
    pub not_restorable: Vec<String>,
    /// How often the announced types changed after the change number moved.
    pub type_steps: usize,
    /// When the types last changed, counted from the change number.
    pub types_settled_ms: f64,
    pub early_reads: usize,
    pub reads: Vec<(String, f64)>,
}

fn ms(since: Instant) -> f64 {
    (since.elapsed().as_secs_f64() * 10_000.0).round() / 10.0
}

pub fn wait_until(limit: Duration, mut done: impl FnMut() -> bool) -> bool {
    let start = Instant::now();
    loop {
        if done() {
            return true;
        }
        if start.elapsed() >= limit {
            return false;
        }
        std::thread::sleep(POLL);
    }
}

fn report(outcome: Outcome) -> Report {
    Report {
        outcome,
        target: Target::front(),
        kind: None,
        secure_input: access::secure_input(),
        answered_ms: None,
        total_ms: 0.0,
        backup_ms: 0.0,
        restored: None,
        not_restorable: vec![],
        type_steps: 0,
        types_settled_ms: 0.0,
        early_reads: 0,
        reads: vec![],
    }
}

/// Puts the original back unless the clipboard moved on in the meantime.
fn restore(backup: &Snapshot, expected: isize) -> Option<bool> {
    (pb::change_count() == expected).then(|| pb::write(backup, true).is_some())
}

pub fn copy(started: Instant) -> Report {
    let mut report = report(Outcome::NoPermission);
    if access::trusted() {
        report.outcome = copy_from(started, &mut report);
    }
    report.total_ms = ms(started);
    report
}

fn copy_from(started: Instant, report: &mut Report) -> Outcome {
    let Some(backup) = pb::snapshot() else {
        return Outcome::ClipboardRefused;
    };
    report.backup_ms = ms(started);
    report.not_restorable.clone_from(&backup.skipped);

    let before = pb::change_count();
    keys::command(keys::C, report.target.pid);
    if !wait_until(COPY_LIMIT, || pb::change_count() != before) {
        return Outcome::NoSelection;
    }
    report.answered_ms = Some(ms(started));
    let changed = Instant::now();

    // The number moves when the app empties the clipboard, before it has written anything.
    let mut seen = (pb::change_count(), pb::types());
    let mut seen_at = Instant::now();
    let (content, count) = loop {
        let now = (pb::change_count(), pb::types());
        if now != seen {
            report.type_steps += 1;
            report.types_settled_ms = ms(changed);
            seen = now;
            seen_at = Instant::now();
        }
        if !seen.1.is_empty() && seen_at.elapsed() >= TYPES_STABLE {
            let Some(content) = pb::snapshot() else {
                return Outcome::ClipboardRefused;
            };
            if (pb::change_count(), pb::types()) == seen {
                break (content, seen.0);
            }
        }
        if changed.elapsed() >= COPY_LIMIT {
            report.restored = restore(&backup, seen.0);
            return Outcome::UnsupportedContent;
        }
        std::thread::sleep(POLL);
    };
    report.restored = restore(&backup, count);

    if content.has(pb::CONCEALED) {
        return Outcome::Private;
    }
    if from_empty_selection(&content) {
        return Outcome::EmptySelectionLine;
    }
    report.kind = content.kind();
    if report.kind.is_none() {
        return Outcome::UnsupportedContent;
    }
    set_slot(Some(to_slot(content)));
    Outcome::Copied
}

fn from_empty_selection(content: &Snapshot) -> bool {
    let wide: Vec<u8> = "\"isFromEmptySelection\":true"
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect();
    content
        .get("org.chromium.web-custom-data")
        .is_some_and(|bytes| bytes.windows(wide.len()).any(|part| part == wide))
}

/// The types Sharely would send. Everything else stays on this Mac.
fn to_slot(content: Snapshot) -> Snapshot {
    let wanted = [pb::FILE, pb::TEXT, pb::HTML, pb::PNG, pb::TIFF];
    let items = content
        .items
        .into_iter()
        .map(|item| {
            item.into_iter()
                .filter(|(name, _)| wanted.contains(&name.as_str()))
                .collect::<pb::Item>()
        })
        .filter(|item| !item.is_empty())
        .collect();
    Snapshot {
        items,
        skipped: vec![],
    }
}

pub fn paste(started: Instant) -> Report {
    let mut report = report(Outcome::NoPermission);
    if access::trusted() {
        report.outcome = paste_into(started, &mut report);
    }
    report.total_ms = ms(started);
    report
}

fn paste_into(started: Instant, report: &mut Report) -> Outcome {
    let Some(slot) = slot() else {
        return Outcome::NothingToPaste;
    };
    report.kind = slot.kind();
    let Some(backup) = pb::snapshot() else {
        return Outcome::ClipboardRefused;
    };
    report.backup_ms = ms(started);
    report.not_restorable.clone_from(&backup.skipped);
    let Some(count) = pb::promise(&slot) else {
        report.restored = Some(pb::write(&backup, true).is_some());
        return Outcome::ClipboardRefused;
    };
    let early = pb::reads().len();
    keys::command(keys::V, report.target.pid);

    let read = wait_until(PASTE_LIMIT, || pb::reads().len() > early);
    if read {
        loop {
            let seen = pb::reads().len();
            if !wait_until(READS_DONE, || pb::reads().len() > seen) {
                break;
            }
        }
    } else if early > 0 {
        std::thread::sleep(BLIND_WAIT.saturating_sub(started.elapsed()));
    }
    let reads = pb::reads();
    report.early_reads = early;
    report.reads = reads
        .iter()
        .map(|read| {
            let at = read.at.duration_since(started).as_secs_f64() * 1000.0;
            (read.kind.clone(), (at * 10.0).round() / 10.0)
        })
        .collect();
    report.answered_ms = report.reads.get(early).map(|(_, at)| *at);
    report.restored = restore(&backup, count);
    match (read, early) {
        (true, _) => Outcome::Pasted,
        (false, 0) => Outcome::NotRead,
        (false, _) => Outcome::Unconfirmed,
    }
}
