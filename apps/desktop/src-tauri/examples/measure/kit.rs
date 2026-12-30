//! Keys, windows, the clipboard, and the real apps that are under test.

use super::*;

/// Marks input of this tool, so that the app does not take it for its own.
pub const RUNNER_TAG: usize = 0x7465_7374;

pub fn event(vk: u16, down: bool) -> INPUT {
    let mut event = keys::event(vk, down);
    event.Anonymous.ki.dwExtraInfo = RUNNER_TAG;
    event
}

pub fn exe_of(window: HWND) -> String {
    let mut path = [0u16; 1024];
    let mut length = path.len() as u32;
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(window, &mut pid);
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null()
            || QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut length) == 0
        {
            length = 0;
        }
        CloseHandle(process);
    }
    let path = String::from_utf16_lossy(&path[..length as usize]);
    path.rsplit('\\').next().unwrap_or_default().to_lowercase()
}

pub fn work() -> PathBuf {
    // Explorer opens another folder when the path has forward slashes.
    let path = std::env::var("MEASURE_WORK").expect("MEASURE_WORK is the folder for test files");
    PathBuf::from(path.replace('/', "\\"))
}

// ---- user safety

pub fn watch_user() {
    std::thread::spawn(|| unsafe {
        SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_user_key), std::ptr::null_mut(), 0);
        SetWindowsHookExW(WH_MOUSE_LL, Some(on_user_mouse), std::ptr::null_mut(), 0);
        let mut message = std::mem::zeroed::<MSG>();
        while GetMessageW(&mut message, std::ptr::null_mut(), 0, 0) > 0 {}
    });
}

unsafe extern "system" fn on_user_key(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    unsafe {
        if code >= 0 && (*(lparam as *const KBDLLHOOKSTRUCT)).flags & LLKHF_INJECTED == 0 {
            STOPPED.store(true, Ordering::SeqCst);
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }
}

unsafe extern "system" fn on_user_mouse(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    unsafe {
        let injected = (*(lparam as *const MSLLHOOKSTRUCT)).flags & LLMHF_INJECTED != 0;
        if code >= 0 && !injected && wparam as u32 != WM_MOUSEMOVE {
            STOPPED.store(true, Ordering::SeqCst);
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }
}

pub fn check_user() -> Outcome {
    if STOPPED.load(Ordering::SeqCst) {
        Err("stopped by user input or after 100 seconds".into())
    } else {
        Ok(())
    }
}

pub fn release_keys() {
    for vk in [
        VK_LCONTROL,
        VK_LSHIFT,
        VK_LMENU,
        VK_CONTROL,
        VK_SHIFT,
        VK_MENU,
    ] {
        if is_down(vk) {
            send(&[event(vk, false)]);
        }
    }
}

// ---- windows and keys

pub fn windows() -> Vec<(HWND, String)> {
    unsafe extern "system" fn add(window: HWND, list: LPARAM) -> i32 {
        unsafe {
            if IsWindowVisible(window) != 0 {
                let mut title = [0u16; 512];
                let length = GetWindowTextW(window, title.as_mut_ptr(), 512);
                let list = &mut *(list as *mut Vec<(HWND, String)>);
                list.push((
                    window,
                    String::from_utf16_lossy(&title[..length.max(0) as usize]),
                ));
            }
        }
        1
    }
    let mut list: Vec<(HWND, String)> = vec![];
    unsafe { EnumWindows(Some(add), &mut list as *mut _ as LPARAM) };
    list
}

pub fn find_window(exe: &str, title: &str) -> Option<HWND> {
    windows()
        .into_iter()
        .find(|(window, name)| name.contains(title) && exe_of(*window) == exe)
        .map(|(window, _)| window)
}

pub fn wait_for<T>(limit_ms: u64, what: &str, mut check: impl FnMut() -> Option<T>) -> Outcome<T> {
    let start = Instant::now();
    loop {
        check_user()?;
        if let Some(value) = check() {
            return Ok(value);
        }
        if start.elapsed() > Duration::from_millis(limit_ms) {
            return Err(format!("timeout: {what}"));
        }
        sleep(Duration::from_millis(5));
    }
}

pub fn front() -> HWND {
    unsafe { GetForegroundWindow() }
}

pub fn activate(window: HWND) -> Outcome {
    if front() == window {
        return Ok(());
    }
    unsafe {
        if IsIconic(window) != 0 {
            ShowWindow(window, SW_RESTORE);
        }
    }
    wait_for(3000, "window to come to the front", || {
        if front() == window {
            return Some(());
        }
        // The process that made the last input may change the foreground window.
        send(&[event(0xE8, true), event(0xE8, false)]);
        unsafe { SetForegroundWindow(window) };
        None
    })
}

pub struct Subject {
    pub name: String,
    pub exe: String,
    pub window: HWND,
    pub own: bool,
}

impl Subject {
    pub fn is_terminal(&self) -> bool {
        self.exe == "windowsterminal.exe"
    }

    /// Never types into a window other than the one under test.
    pub fn keys(&self, chords: &[&[u16]]) -> Outcome {
        for chord in chords {
            check_user()?;
            if front() != self.window {
                return Err(format!("{} is in front", exe_of(front())));
            }
            let down = chord.iter().map(|&vk| event(vk, true));
            let up = chord.iter().rev().map(|&vk| event(vk, false));
            send(&down.chain(up).collect::<Vec<_>>());
        }
        Ok(())
    }

    pub fn select_all(&self) -> Outcome {
        if self.is_terminal() {
            self.keys(&[&[VK_CONTROL, VK_SHIFT, VK_A]])
        } else {
            self.keys(&[&[VK_CONTROL, VK_A]])
        }
    }

    pub fn clear(&self) -> Outcome {
        if self.is_terminal() {
            return self.keys(&[&[VK_ESCAPE], &[VK_ESCAPE]]);
        }
        self.select_all()?;
        self.keys(&[&[VK_DELETE]])
    }

    /// Puts text in with the shortcuts of the app itself and reads it back, so a failed setup is
    /// never counted as a failure of the app.
    pub fn fill(&self, text: &str) -> Outcome {
        for attempt in 0..5 {
            SETUP_RETRIES.fetch_add(usize::from(attempt > 0), Ordering::SeqCst);
            self.clear()?;
            set_clipboard(&[Format {
                id: CF_UNICODETEXT,
                bytes: encode_text(text),
            }])?;
            // Other programs look at the new content first, see `listeners`.
            sleep(Duration::from_millis(110));
            self.keys(if self.is_terminal() {
                &[&[VK_SHIFT, VK_INSERT]]
            } else {
                &[&[VK_CONTROL, VK_V]]
            })?;
            // Apps read the clipboard some time after the key. `holds` below is the real check.
            sleep(Duration::from_millis(80 + 100 * attempt));
            if self.holds(text)? {
                return Ok(());
            }
        }
        Err("setup: the field never held the text".into())
    }

    /// Reads the field with the shortcuts of the app itself.
    pub fn read(&self) -> Outcome<String> {
        set_clipboard(&[Format {
            id: CF_UNICODETEXT,
            bytes: encode_text("unread"),
        }])?;
        let before = sequence();
        self.select_all()?;
        self.keys(if self.is_terminal() {
            &[&[VK_CONTROL, VK_INSERT]]
        } else {
            &[&[VK_CONTROL, VK_C]]
        })?;
        wait_for(1500, "native copy", || (sequence() != before).then_some(()))?;
        // The app may still be writing.
        wait_for(1000, "text", || snapshot().ok()?.text())
            .map(|text| text.trim_end_matches(['\r', '\n', ' ']).to_owned())
    }

    pub fn matches(&self, text: &str, expected: &str) -> bool {
        if self.is_terminal() {
            text.contains(expected)
        } else {
            text == expected
        }
    }

    /// Apps such as VS Code read the clipboard late, so the field is read a few times.
    pub fn holds(&self, expected: &str) -> Outcome<bool> {
        for _ in 0..4 {
            if self.read().is_ok_and(|text| self.matches(&text, expected)) {
                return Ok(true);
            }
            check_user()?;
            sleep(Duration::from_millis(100));
        }
        Ok(false)
    }
}

pub fn program(name: &str) -> Outcome<(PathBuf, &'static str)> {
    let local = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("no LOCALAPPDATA")?);
    Ok(match name {
        "notepad" => ("notepad.exe".into(), "notepad.exe"),
        "chrome" | "incognito" => (
            r"C:\Program Files\Google\Chrome\Application\chrome.exe".into(),
            "chrome.exe",
        ),
        "edge" => (
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe".into(),
            "msedge.exe",
        ),
        "vscode" => (
            local.join(r"Programs\Microsoft VS Code\Code.exe"),
            "code.exe",
        ),
        "terminal" => (
            local.join(r"Microsoft\WindowsApps\wt.exe"),
            "windowsterminal.exe",
        ),
        "kakaotalk" => (PathBuf::new(), "kakaotalk.exe"),
        _ => return Err(format!("unknown app {name}")),
    })
}

/// Opens the app with an empty profile and a test document, or uses the window that the user
/// prepared for KakaoTalk.
pub fn open_subject(name: &str) -> Outcome<Subject> {
    let (path, exe) = program(name)?;
    let io = |error: std::io::Error| error.to_string();
    let mut own = true;
    let window = match name {
        "kakaotalk" => {
            own = false;
            wait_for(90_000, "the prepared window in front", || {
                (exe_of(front()) == exe).then(front)
            })?
        }
        _ => {
            let stamp = std::process::id();
            let title = format!("{MARKER}-{name}-{stamp}");
            let mut command = Command::new(path);
            match name {
                "notepad" => {
                    let file = work().join(format!("{title}.txt"));
                    std::fs::write(&file, "").map_err(io)?;
                    command.arg(file);
                }
                "vscode" => {
                    let profile = work().join("profile-vscode");
                    std::fs::create_dir_all(profile.join("User")).map_err(io)?;
                    let settings = json!({
                        "workbench.startupEditor": "none",
                        "security.workspace.trust.enabled": false,
                        "telemetry.telemetryLevel": "off",
                        "update.mode": "none",
                        "chat.disableAIFeatures": true,
                        "workbench.secondarySideBar.defaultVisibility": "hidden",
                        "editor.quickSuggestions": { "other": "off", "comments": "off", "strings": "off" },
                        "window.restoreWindows": "none",
                        "files.hotExit": "off"
                    });
                    std::fs::write(profile.join("User/settings.json"), settings.to_string())
                        .map_err(io)?;
                    let file = work().join(format!("{title}.txt"));
                    std::fs::write(&file, "").map_err(io)?;
                    command
                        .arg("--new-window")
                        .arg("--user-data-dir")
                        .arg(&profile)
                        .arg("--extensions-dir")
                        .arg(profile.join("extensions"))
                        .arg(file);
                }
                "terminal" => {
                    command.args(["-w", "new", "--title", &title, "--suppressApplicationTitle"]);
                    command.args(["cmd.exe", "/k", "cls"]);
                }
                _ => {
                    let page = work().join(format!("{title}.html"));
                    std::fs::write(&page, page_html(&title)).map_err(io)?;
                    if name == "incognito" {
                        command.arg("--incognito");
                    }
                    command
                        .arg(format!(
                            "--user-data-dir={}",
                            work().join(format!("profile-{name}")).display()
                        ))
                        .args([
                            "--no-first-run",
                            "--no-default-browser-check",
                            "--disable-sync",
                        ])
                        .arg("--new-window")
                        .arg(page);
                }
            }
            command
                .creation_flags(0x0000_0008)
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            command.spawn().map_err(io)?;
            wait_for(30_000, "app window", || find_window(exe, &title))?
        }
    };
    let subject = Subject {
        name: name.into(),
        exe: exe.into(),
        window,
        own,
    };
    activate(window)?;
    // Ready when text typed into it can be read back.
    for attempt in 0.. {
        let token = format!("ready{attempt}");
        if subject.fill(&token).is_ok() && subject.holds(&token)? {
            break;
        }
        if attempt == 15 {
            return Err(format!("{name} never took input"));
        }
        activate(window)?;
    }
    Ok(subject)
}

impl Drop for Subject {
    fn drop(&mut self) {
        if STOPPED.load(Ordering::SeqCst) || activate(self.window).is_err() {
            return;
        }
        let _ = self.clear();
        if self.own {
            if ["notepad", "vscode"].contains(&self.name.as_str()) {
                let _ = self.keys(&[&[VK_CONTROL, VK_S]]);
                sleep(Duration::from_millis(500));
            }
            if self.name == "notepad" {
                let _ = self.keys(&[&[VK_CONTROL, VK_W]]);
            } else {
                unsafe { PostMessageW(self.window, WM_CLOSE, 0, 0) };
            }
        }
    }
}

pub fn page_html(title: &str) -> String {
    format!(
        "<!doctype html><meta charset=utf-8><title>{title}</title>\
         <textarea autofocus spellcheck=false style='width:95vw;height:80vh'></textarea><script>\
         addEventListener('paste',e=>{{const f=e.clipboardData.files[0];if(!f)return;\
         createImageBitmap(f).then(b=>document.title='{title} image '+b.width+'x'+b.height)}})\
         </script>"
    )
}

// ---- clipboard

pub fn snapshot() -> Outcome<Snapshot> {
    Open::retry(std::ptr::null_mut(), Duration::from_secs(2), sleep)
        .map(|clipboard| clipboard.snapshot())
        .ok_or_else(|| "clipboard is busy".into())
}

/// Test content is kept out of the clipboard history of the user.
pub fn set_clipboard(formats: &[Format]) -> Outcome<Snapshot> {
    let clipboard = Open::retry(std::ptr::null_mut(), Duration::from_secs(2), sleep)
        .ok_or("clipboard is busy")?;
    clipboard.empty();
    clipboard.exclude_from_history();
    for format in formats {
        clipboard.write(format.id, &format.bytes);
    }
    drop(clipboard);
    snapshot()
}

pub fn dib(width: i32, height: i32, seed: u32) -> Vec<u8> {
    let size = (width * height * 4) as u32;
    let mut bytes = vec![];
    for field in [
        40,
        width as u32,
        height as u32,
        1 | 32 << 16,
        0,
        size,
        0,
        0,
        0,
        0,
    ] {
        bytes.extend(field.to_le_bytes());
    }
    let mut value = seed | 1;
    for _ in 0..width * height {
        value ^= value << 13;
        value ^= value >> 17;
        value ^= value << 5;
        bytes.extend((value | 0xFF00_0000).to_le_bytes());
    }
    bytes
}

pub fn html(text: &str) -> Vec<u8> {
    let body =
        format!("<html><body><!--StartFragment--><b>{text}</b><!--EndFragment--></body></html>");
    let start = 105;
    let fragment = start + body.find("<b>").unwrap_or(0);
    let end = start + body.find("<!--End").unwrap_or(0);
    format!(
        "Version:0.9\r\nStartHTML:{start:010}\r\nEndHTML:{:010}\r\nStartFragment:{fragment:010}\r\nEndFragment:{end:010}\r\n{body}\0",
        start + body.len()
    )
    .into_bytes()
}

pub const BASES: [&str; 3] = ["text", "image", "files"];

/// What the user "had" on the clipboard before pressing the shortcut.
pub fn base(i: usize) -> Outcome<(Snapshot, String, &'static str)> {
    let text = format!("original{i}x{}", std::process::id());
    let i = match std::env::var("MEASURE_ORIGINAL").as_deref() {
        Ok("image") => i * 3 + 1,
        Ok("text") => i * 3,
        _ => i,
    };
    let formats = match i % 3 {
        0 => vec![
            Format {
                id: CF_UNICODETEXT,
                bytes: encode_text(&text),
            },
            Format {
                id: register("HTML Format"),
                bytes: html(&text),
            },
        ],
        1 => vec![Format {
            id: CF_DIB,
            bytes: dib(320, 200, i as u32 + 7),
        }],
        _ => vec![Format {
            id: CF_HDROP,
            bytes: encode_files(&[r"C:\Windows\win.ini".into()]),
        }],
    };
    let original = set_clipboard(&formats)?;
    // Users do not press the shortcut while other programs still look at the last change.
    sleep(Duration::from_millis(120));
    Ok((original, text, BASES[i % 3]))
}

pub fn press(modifiers: &[u16], key: u16, hold_ms: u64) -> Outcome {
    check_user()?;
    for &vk in modifiers {
        send(&[event(vk, true)]);
        sleep(Duration::from_millis(5));
    }
    send(&[event(key, true)]);
    sleep(Duration::from_millis(hold_ms));
    send(&[event(key, false)]);
    for &vk in modifiers.iter().rev() {
        sleep(Duration::from_millis(3));
        send(&[event(vk, false)]);
    }
    Ok(())
}

pub const CTRL_SHIFT: &[u16] = &[VK_LCONTROL, VK_LSHIFT];
/// From a quick tap to a slow press that outlasts the whole copy.
pub const HOLDS: [u64; 5] = [8, 25, 60, 110, 250];

/// Without the marks that keep content out of the history.
pub fn same_content(one: &Snapshot, other: &Snapshot) -> bool {
    let markers = [EXCLUDE, CAN_HISTORY, CAN_CLOUD].map(register);
    let keep = |snapshot: &Snapshot| {
        let mut formats = snapshot.formats.clone();
        formats.retain(|format| !markers.contains(&format.id));
        formats.sort_by_key(|format| format.id);
        formats
    };
    keep(one) == keep(other)
}
