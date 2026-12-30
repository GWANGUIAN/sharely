//! `tools/device/scripts/peer.ts` with a device that is in the space already.

use std::fs::{File, OpenOptions};
use std::io::{BufRead, Write};
use std::path::Path;
use std::sync::mpsc;
use std::thread::sleep;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::kit::Outcome;
use super::work;

pub struct Peer {
    input: File,
    reports: mpsc::Receiver<Value>,
}

impl Peer {
    pub fn start() -> Outcome<Self> {
        // `run.sh` has started it. Opening a pipe waits for the other side.
        let pipe = |name: &str| work().join(name);
        let input = OpenOptions::new().write(true).open(pipe("peer-orders"));
        let input = input.map_err(|error| error.to_string())?;
        let output = File::open(pipe("peer-reports")).map_err(|error| error.to_string())?;
        let (sender, reports) = mpsc::channel();
        std::thread::spawn(move || {
            let lines = std::io::BufReader::new(output).lines();
            for line in lines.map_while(Result::ok) {
                if let Ok(value) = serde_json::from_str(&line)
                    && sender.send(value).is_err()
                {
                    return;
                }
            }
        });
        let peer = Self { input, reports };
        peer.next(20_000, |report| report["type"] == "ready")
            .ok_or("the other device did not connect")?;
        // Older items are told first.
        sleep(Duration::from_millis(500));
        peer.drain();
        Ok(peer)
    }

    fn order(&mut self, order: Value) {
        let _ = writeln!(self.input, "{order}");
        let _ = self.input.flush();
    }

    /// Skips other reports.
    pub fn next(&self, limit_ms: u64, wanted: impl Fn(&Value) -> bool) -> Option<Value> {
        let deadline = Instant::now() + Duration::from_millis(limit_ms);
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            match self.reports.recv_timeout(left) {
                Ok(report) if wanted(&report) => return Some(report),
                Ok(_) => {}
                Err(_) => return None,
            }
        }
    }

    pub fn next_text(&self, limit_ms: u64) -> Option<String> {
        let report = self.next(limit_ms, |report| report["type"] == "text")?;
        report["text"].as_str().map(str::to_owned)
    }

    /// The names of new files, in order, once they are complete. Every change of the list tells about
    /// all files again, so the older ones have to be told apart.
    pub fn next_files(&self, count: usize) -> Vec<String> {
        let mut new = vec![];
        let mut names = vec![];
        while names.len() < count {
            let Some(report) = self.next(15_000, |report| report["type"] == "file") else {
                break;
            };
            let id = &report["id"];
            if report["isNew"] == true && report["isReceived"] == true {
                new.push(id.clone());
            }
            if report["step"] == "received" && new.contains(id) {
                new.retain(|known| known != id);
                names.push(report["name"].as_str().unwrap_or_default().to_owned());
            }
        }
        names.sort();
        names
    }

    pub fn drain(&self) -> Vec<Value> {
        self.reports.try_iter().collect()
    }

    /// What arrived that this device did not send itself, without its content.
    pub fn new_things(&self) -> Vec<String> {
        let is_new = |report: &Value| {
            report["type"] == "text" || (report["isReceived"] == true && report["isNew"] == true)
        };
        let reports = self.drain();
        let new = reports.iter().filter(|report| is_new(report));
        new.map(|report| format!("a {} was sent, step {}", report["type"], report["step"]))
            .collect()
    }

    pub fn send_text(&mut self, text: &str) -> Outcome {
        self.drain();
        self.order(json!({ "do": "send-text", "text": text }));
        self.wait_until_delivered()
    }

    pub fn send_file(&mut self, path: &Path) -> Outcome {
        self.drain();
        self.order(json!({ "do": "send-file", "path": path }));
        self.wait_until_delivered()
    }

    fn wait_until_delivered(&self) -> Outcome {
        self.next(20_000, |report| report["type"] == "delivered")
            .map(|_| ())
            .ok_or_else(|| "setup: the app did not get what the other device sent".into())
    }
}

impl Drop for Peer {
    fn drop(&mut self) {
        self.order(json!({ "do": "quit" }));
    }
}
