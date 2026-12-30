//! Checks the custom title bar with real mouse input.

use std::time::Duration;

use serde_json::{Map, Value, json};
use windows_sys::Win32::Devices::Display::*;
use windows_sys::Win32::Foundation::{HWND, LUID, POINT, RECT};
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::UI::Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW};
use windows_sys::Win32::UI::HiDpi::*;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

use super::*;

fn rect(window: HWND) -> RECT {
    let mut rect = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    unsafe { GetWindowRect(window, &mut rect) };
    rect
}

fn client(window: HWND) -> RECT {
    let mut area = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    let mut origin = POINT { x: 0, y: 0 };
    unsafe {
        GetClientRect(window, &mut area);
        ClientToScreen(window, &mut origin);
    }
    RECT {
        left: origin.x,
        top: origin.y,
        right: origin.x + area.right,
        bottom: origin.y + area.bottom,
    }
}

fn work_area(window: HWND) -> RECT {
    unsafe {
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = size_of::<MONITORINFO>() as u32;
        GetMonitorInfoW(
            MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST),
            &mut info,
        );
        info.rcWork
    }
}

fn list(rect: RECT) -> [i32; 4] {
    [rect.left, rect.top, rect.right, rect.bottom]
}

fn move_mouse(x: i32, y: i32) {
    let (left, top, width, height) = unsafe {
        (
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN),
            GetSystemMetrics(SM_CYVIRTUALSCREEN),
        )
    };
    let scale = |value: i32, size: i32| ((value * 65536 + 32768) as i64 / i64::from(size)) as i32;
    mouse(
        MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
        scale(x - left, width),
        scale(y - top, height),
    );
}

fn mouse(flags: u32, dx: i32, dy: i32) {
    let mi = MOUSEINPUT {
        dx,
        dy,
        mouseData: 0,
        dwFlags: flags,
        time: 0,
        dwExtraInfo: 0,
    };
    send(&[INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 { mi },
    }]);
}

fn pause(ms: u64) {
    sleep(Duration::from_millis(ms));
}

/// Only clicks when the window of Sharely is really under the pointer.
fn click(window: HWND, x: i32, y: i32, times: usize) -> Outcome {
    check_user()?;
    move_mouse(x, y);
    pause(60);
    let under = unsafe { GetAncestor(WindowFromPoint(POINT { x, y }), GA_ROOT) };
    if under != window {
        return Err("another window is under the pointer".into());
    }
    for _ in 0..times {
        mouse(MOUSEEVENTF_LEFTDOWN, 0, 0);
        pause(30);
        mouse(MOUSEEVENTF_LEFTUP, 0, 0);
        pause(40);
    }
    Ok(())
}

fn becomes(limit_ms: u64, check: impl Fn() -> bool) -> bool {
    wait_for(limit_ms, "state", || check().then_some(())).is_ok()
}

fn zoomed(window: HWND) -> bool {
    unsafe { IsZoomed(window) != 0 }
}

/// Saves the pixels of an area as a BMP file. Only used for the area of the window of Sharely.
fn shoot(name: &str, area: RECT) -> Outcome {
    let (width, height) = (area.right - area.left, area.bottom - area.top);
    let mut pixels = vec![0u8; (width * height * 4) as usize];
    let header = BITMAPINFOHEADER {
        biSize: 40,
        biWidth: width,
        biHeight: height,
        biPlanes: 1,
        biBitCount: 32,
        biCompression: BI_RGB,
        biSizeImage: 0,
        biXPelsPerMeter: 0,
        biYPelsPerMeter: 0,
        biClrUsed: 0,
        biClrImportant: 0,
    };
    unsafe {
        let screen = GetDC(std::ptr::null_mut());
        let memory = CreateCompatibleDC(screen);
        let bitmap = CreateCompatibleBitmap(screen, width, height);
        let previous = SelectObject(memory, bitmap);
        BitBlt(
            memory,
            0,
            0,
            width,
            height,
            screen,
            area.left,
            area.top,
            SRCCOPY | CAPTUREBLT,
        );
        SelectObject(memory, previous);
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader = header;
        GetDIBits(
            memory,
            bitmap,
            0,
            height as u32,
            pixels.as_mut_ptr().cast(),
            &mut info,
            DIB_RGB_COLORS,
        );
        DeleteObject(bitmap);
        DeleteDC(memory);
        ReleaseDC(std::ptr::null_mut(), screen);
    }
    let mut file = b"BM".to_vec();
    for field in [
        54 + pixels.len() as u32,
        0,
        54,
        40,
        width as u32,
        height as u32,
        1 | 32 << 16,
    ] {
        file.extend(field.to_le_bytes());
    }
    file.extend([0u8; 24]);
    file.extend(pixels);
    std::fs::write(work().join(format!("{name}.bmp")), file).map_err(|e| e.to_string())
}

fn hit(window: HWND, x: i32, y: i32) -> isize {
    unsafe {
        let under = WindowFromPoint(POINT { x, y });
        if GetAncestor(under, GA_ROOT) != window {
            return -99;
        }
        let point = (y as isize & 0xFFFF) << 16 | (x as isize & 0xFFFF);
        SendMessageW(under, WM_NCHITTEST, 0, point)
    }
}

/// Moves, maximizes, snaps and resizes the window where it is now.
fn check_window(window: HWND, name: &str) -> Outcome<Value> {
    activate(window)?;
    let mut result = Map::new();
    let dpi = unsafe { GetDpiForWindow(window) } as i32;
    let px = |value: i32| value * dpi / 96;
    result.insert("dpi".into(), json!(dpi));

    let before = rect(window);
    let inner = client(window);
    let (x, y) = (inner.left + px(200), inner.top + px(16));
    move_mouse(x, y);
    pause(80);
    mouse(MOUSEEVENTF_LEFTDOWN, 0, 0);
    for step in 1..=10 {
        move_mouse(x + 6 * step, y + 4 * step);
        pause(12);
    }
    mouse(MOUSEEVENTF_LEFTUP, 0, 0);
    pause(150);
    let after = rect(window);
    result.insert(
        "drag_moved_by".into(),
        json!([after.left - before.left, after.top - before.top]),
    );

    let inner = client(window);
    click(window, inner.left + px(200), inner.top + px(16), 2)?;
    let grew = becomes(1500, || zoomed(window));
    pause(350);
    result.insert("double_click_maximizes".into(), json!(grew));
    let (inner, work) = (client(window), work_area(window));
    result.insert("maximized_client".into(), json!(list(inner)));
    result.insert("work_area".into(), json!(list(work)));
    result.insert("maximized_fits".into(), json!(list(inner) == list(work)));
    // The corner pixel of a maximized window belongs to the close button.
    result.insert(
        "maximize_button_when_maximized".into(),
        json!(hit(window, inner.right - px(69), inner.top + 2) == 9),
    );
    click(window, inner.left + px(200), inner.top + px(16), 2)?;
    result.insert(
        "double_click_restores".into(),
        json!(becomes(1500, || !zoomed(window))),
    );
    pause(350);

    // Buttons are 46 x 32 CSS pixels: minimize, maximize, close.
    let inner = client(window);
    let top = inner.top;
    let (left_edge, right_edge) = (inner.right - px(92), inner.right - px(46));
    result.insert(
        "maximize_hit_test".into(),
        json!({
            "center": hit(window, (left_edge + right_edge) / 2, top + px(16)) == 9,
            "left_edge": hit(window, left_edge + 2, top + px(16)) == 9,
            "right_edge": hit(window, right_edge - 2, top + px(16)) == 9,
            "bottom_edge": hit(window, left_edge + px(20), top + px(32) - 2) == 9,
            "outside_left": hit(window, left_edge - 3, top + px(16)) != 9,
            "outside_right": hit(window, right_edge + 3, top + px(16)) != 9
        }),
    );

    move_mouse(inner.left + px(100), top + px(200));
    pause(100);
    for step in 0..5 {
        move_mouse((left_edge + right_edge) / 2 + step, top + px(16));
        pause(30);
    }
    // The layouts cover the page right below the button.
    let below = POINT {
        x: (left_edge + right_edge) / 2,
        y: top + px(60),
    };
    let cover = || unsafe { GetAncestor(WindowFromPoint(below), GA_ROOT) };
    let shown = becomes(3000, || cover() != window);
    pause(500);
    result.insert("snap_layouts_shown".into(), json!(shown));
    if shown {
        result.insert("snap_window".into(), json!(exe_of(cover())));
    }
    shoot(&format!("{name}-snap"), rect(window))?;
    move_mouse(inner.left + px(100), top + px(300));
    pause(700);

    let button = ((left_edge + right_edge) / 2, top + px(16));
    click(window, button.0, button.1, 1)?;
    result.insert(
        "button_maximizes".into(),
        json!(becomes(1500, || zoomed(window))),
    );
    pause(350);
    let inner = client(window);
    click(window, inner.right - px(69), inner.top + px(16), 1)?;
    result.insert(
        "button_restores".into(),
        json!(becomes(1500, || !zoomed(window))),
    );
    pause(350);

    let before = rect(window);
    move_mouse(before.right - 2, before.bottom - 2);
    pause(80);
    mouse(MOUSEEVENTF_LEFTDOWN, 0, 0);
    for step in 1..=8 {
        move_mouse(before.right - 2 + 5 * step, before.bottom - 2 + 5 * step);
        pause(12);
    }
    mouse(MOUSEEVENTF_LEFTUP, 0, 0);
    pause(200);
    let after = rect(window);
    result.insert(
        "resized_by".into(),
        json!([after.right - before.right, after.bottom - before.bottom]),
    );

    let inner = client(window);
    click(window, inner.right - px(115), inner.top + px(16), 1)?;
    result.insert(
        "minimizes".into(),
        json!(becomes(1500, || unsafe { IsIconic(window) != 0 })),
    );
    unsafe { ShowWindow(window, SW_RESTORE) };
    pause(400);
    activate(window)?;
    Ok(Value::Object(result))
}

fn key_snap(window: HWND) -> Outcome<Value> {
    activate(window)?;
    send(&[
        event(VK_LWIN, true),
        event(VK_LEFT, true),
        event(VK_LEFT, false),
        event(VK_LWIN, false),
    ]);
    pause(900);
    let (now, work) = (rect(window), work_area(window));
    // Closes the helper that offers other windows for the free half.
    send(&[event(VK_ESCAPE, true), event(VK_ESCAPE, false)]);
    pause(300);
    let half = (work.right - work.left) / 2;
    let fits = (now.right - now.left - half).abs() <= 20 && (now.left - work.left).abs() <= 10;
    Ok(json!({ "win_left_snaps": fits, "rect": list(now), "work_area": list(work) }))
}

// ---- display scale. Windows has no documented call, so the settings app message is used.

#[repr(C)]
struct ScaleGet {
    header: DISPLAYCONFIG_DEVICE_INFO_HEADER,
    min: i32,
    current: i32,
    max: i32,
}

#[repr(C)]
struct ScaleSet {
    header: DISPLAYCONFIG_DEVICE_INFO_HEADER,
    relative: i32,
}

const SCALES: [i32; 12] = [100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500];

struct Display {
    adapter: LUID,
    id: u32,
    recommended: i32,
    original: i32,
}

fn header(kind: i32, size: usize, adapter: LUID, id: u32) -> DISPLAYCONFIG_DEVICE_INFO_HEADER {
    DISPLAYCONFIG_DEVICE_INFO_HEADER {
        r#type: kind,
        size: size as u32,
        adapterId: adapter,
        id,
    }
}

impl Display {
    /// The monitor at negative x, which is not the primary one.
    fn secondary() -> Outcome<Self> {
        unsafe {
            let (mut paths, mut modes) = (0, 0);
            GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut paths, &mut modes);
            let mut path_list = vec![std::mem::zeroed::<DISPLAYCONFIG_PATH_INFO>(); paths as usize];
            let mut mode_list = vec![std::mem::zeroed::<DISPLAYCONFIG_MODE_INFO>(); modes as usize];
            let error = QueryDisplayConfig(
                QDC_ONLY_ACTIVE_PATHS,
                &mut paths,
                path_list.as_mut_ptr(),
                &mut modes,
                mode_list.as_mut_ptr(),
                std::ptr::null_mut(),
            );
            if error != 0 {
                return Err(format!("display query failed: {error}"));
            }
            for path in &path_list[..paths as usize] {
                let (adapter, id) = (path.sourceInfo.adapterId, path.sourceInfo.id);
                let mode = mode_list[..modes as usize].iter().find(|mode| {
                    mode.infoType == DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE
                        && mode.id == id
                        && mode.adapterId.LowPart == adapter.LowPart
                });
                if mode.is_none_or(|mode| mode.Anonymous.sourceMode.position.x >= 0) {
                    continue;
                }
                let mut scale: ScaleGet = std::mem::zeroed();
                scale.header = header(-3, size_of::<ScaleGet>(), adapter, id);
                let error = DisplayConfigGetDeviceInfo(&mut scale.header);
                if error != 0 {
                    return Err(format!("scale query failed: {error}"));
                }
                let recommended = -scale.min;
                let original = SCALES[(recommended + scale.current) as usize];
                return Ok(Self {
                    adapter,
                    id,
                    recommended,
                    original,
                });
            }
        }
        Err("no second monitor".into())
    }

    fn set(&self, percent: i32) -> Outcome {
        let index = SCALES
            .iter()
            .position(|&scale| scale == percent)
            .ok_or("unknown scale")?;
        let packet = ScaleSet {
            header: header(-4, size_of::<ScaleSet>(), self.adapter, self.id),
            relative: index as i32 - self.recommended,
        };
        let error = unsafe { DisplayConfigSetDeviceInfo(&packet.header) };
        if error == 0 {
            Ok(())
        } else {
            Err(format!("scale change failed: {error}"))
        }
    }
}

impl Drop for Display {
    fn drop(&mut self) {
        let _ = self.set(self.original);
    }
}

// ---- high contrast

struct Contrast {
    original: HIGHCONTRASTW,
    /// Keeps the memory that `original` points to.
    _scheme: Vec<u16>,
}

impl Contrast {
    fn turn_on() -> Outcome<Self> {
        unsafe {
            let mut now: HIGHCONTRASTW = std::mem::zeroed();
            now.cbSize = size_of::<HIGHCONTRASTW>() as u32;
            SystemParametersInfoW(SPI_GETHIGHCONTRAST, now.cbSize, (&raw mut now).cast(), 0);
            if now.dwFlags & HCF_HIGHCONTRASTON != 0 {
                return Err("high contrast is already on".into());
            }
            let mut scheme = vec![];
            if !now.lpszDefaultScheme.is_null() {
                let mut at = now.lpszDefaultScheme;
                while *at != 0 {
                    scheme.push(*at);
                    at = at.add(1);
                }
            }
            scheme.push(0);
            let mut original = now;
            original.lpszDefaultScheme = scheme.as_mut_ptr();
            let mut on = original;
            on.dwFlags |= HCF_HIGHCONTRASTON;
            if SystemParametersInfoW(
                SPI_SETHIGHCONTRAST,
                on.cbSize,
                (&raw mut on).cast(),
                SPIF_SENDCHANGE,
            ) == 0
            {
                return Err("high contrast could not be turned on".into());
            }
            Ok(Self {
                original,
                _scheme: scheme,
            })
        }
    }
}

impl Drop for Contrast {
    fn drop(&mut self) {
        unsafe {
            SystemParametersInfoW(
                SPI_SETHIGHCONTRAST,
                self.original.cbSize,
                (&raw mut self.original).cast(),
                SPIF_SENDCHANGE,
            );
        }
    }
}

pub fn run(part: &str) -> Outcome<Value> {
    unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    let mut pointer = POINT { x: 0, y: 0 };
    unsafe { GetCursorPos(&mut pointer) };
    let window = main_window().ok_or("the window of Sharely has to be open")?;
    let place = |x: i32| {
        unsafe {
            SetWindowPos(
                window,
                std::ptr::null_mut(),
                x,
                200,
                0,
                0,
                SWP_NOSIZE | SWP_NOZORDER,
            )
        };
        pause(500);
    };
    let mut results = Map::new();
    match part {
        "scales" => {
            let display = Display::secondary()?;
            results.insert("original_scale".into(), json!(display.original));
            for scale in [100, 125, 150, 200] {
                display.set(scale)?;
                pause(1500);
                place(-1900);
                // An earlier step may have left it larger than the screen.
                let (width, height) = (760 * scale / 100, 720 * scale / 100);
                let keep = SWP_NOMOVE | SWP_NOZORDER;
                unsafe { SetWindowPos(window, std::ptr::null_mut(), 0, 0, width, height, keep) };
                pause(300);
                let name = format!("second-{scale}");
                let value =
                    check_window(window, &name).unwrap_or_else(|error| json!({ "error": error }));
                results.insert(name, value);
            }
            // From the scaled monitor to the primary one and back.
            place(300);
            let primary = unsafe { GetDpiForWindow(window) };
            shoot("moved-to-primary", rect(window))?;
            results.insert("dpi_after_move_to_primary".into(), json!(primary));
        }
        "sizes" => {
            let display = Display::secondary()?;
            let size = || {
                let (now, dpi) = (rect(window), unsafe { GetDpiForWindow(window) } as i32);
                let logical = |length: i32| length * 96 / dpi;
                json!([
                    dpi,
                    logical(now.right - now.left),
                    logical(now.bottom - now.top)
                ])
            };
            place(300);
            results.insert("0 start".into(), size());
            for (index, scale) in [100, 125, 150, 200, 100].into_iter().enumerate() {
                display.set(scale)?;
                pause(1500);
                results.insert(format!("{index} set {scale}"), size());
                place(-1900);
                results.insert(format!("{index} moved {scale}"), size());
            }
            place(300);
            results.insert("9 back".into(), size());
        }
        "contrast" => {
            place(300);
            activate(window)?;
            let contrast = Contrast::turn_on()?;
            pause(2500);
            let shot = activate(window).and_then(|()| shoot("contrast", rect(window)));
            drop(contrast);
            pause(2500);
            shot?;
            results.insert("captured".into(), json!(true));
        }
        _ => {
            place(300);
            results.insert("primary".into(), check_window(window, "primary")?);
            results.insert("keyboard".into(), key_snap(window)?);
        }
    }
    move_mouse(pointer.x, pointer.y);
    Ok(json!({ "suite": "titlebar", "part": part, "results": results }))
}
