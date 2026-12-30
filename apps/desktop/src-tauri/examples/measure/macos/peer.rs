//! `tools/device/scripts/peer.ts` with a device that is in the space already.

use std::io::{BufRead, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc;
use std::thread::sleep;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::kit::Outcome;

pub struct Peer {
    child: Child,
    input: ChildStdin,
    reports: mpsc::Receiver<Value>,
}

impl Peer {
    pub fn start() -> Outcome<Self> {
        let setting = |name: &str| std::env::var(name).map_err(|_| format!("{name} is missing"));
        let script = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../../tools/device/scripts/peer.ts"
        );
        let mut child = Command::new(setting("MEASURE_NODE")?)
            .args([
                script,
                &setting("MEASURE_PEER")?,
                &setting("MEASURE_RELAY")?,
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|error| error.to_string())?;
        let output = child.stdout.take().ok_or("no output")?;
        let input = child.stdin.take().ok_or("no input")?;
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
        let peer = Self {
            child,
            input,
            reports,
        };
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

    pub fn drain(&self) -> Vec<Value> {
        self.reports.try_iter().collect()
    }

    /// Whether anything arrived that this device did not send itself.
    pub fn got_something(&self) -> bool {
        let is_new = |report: &Value| {
            report["type"] == "text" || (report["isReceived"] == true && report["isNew"] == true)
        };
        self.drain().iter().any(is_new)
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
        for _ in 0..100 {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            sleep(Duration::from_millis(20));
        }
        let _ = self.child.kill();
    }
}
