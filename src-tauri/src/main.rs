#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod capture;
mod input;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::sync::LazyLock;
use tauri::Emitter;

mod lan;

static CAPTURE_RUNNING: LazyLock<Arc<AtomicBool>> =
    LazyLock::new(|| Arc::new(AtomicBool::new(false)));
static CAPTURE_SLEEP_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(33);
use tauri_plugin_updater::{Update, UpdaterExt};

async fn stable_update(app: &tauri::AppHandle) -> Result<Option<Update>, String> {
    let updater = app
        .updater_builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let expected = format!(
        "https://github.com/Hootsworth/LinkUp/releases/download/v{}/",
        update.version
    );
    if update.version.contains(['-', '+']) || !update.download_url.as_str().starts_with(&expected) {
        return Err("Invalid stable release manifest".into());
    }
    Ok(Some(update))
}

#[tauri::command]
async fn check_for_update(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    Ok(match stable_update(&app).await? {
        Some(u) => serde_json::json!({"update_available":true,"latest_version":u.version,
            "current_version":u.current_version,"notes":u.body}),
        None => serde_json::json!({"update_available":false}),
    })
}

#[tauri::command]
async fn apply_update(app: tauri::AppHandle, version: String) -> Result<(), String> {
    // Never trust URLs, installer names or signatures from the WebView.
    let update = stable_update(&app)
        .await?
        .ok_or("No newer version available")?;
    if version != update.version {
        return Err("The release changed. Check for updates again.".into());
    }
    let mut received = 0u64;
    let mut last = 0;
    update
        .download_and_install(
            |bytes, total| {
                received += bytes as u64;
                if received - last >= 262144 || total == Some(received) {
                    last = received;
                    let _ = app.emit(
                        "update-progress",
                        serde_json::json!({"received":received,"total":total}),
                    );
                }
            },
            || {
                let _ = app.emit("update-progress", serde_json::json!({"verifying":true}));
            },
        )
        .await
        .map_err(|e| e.to_string())?;
    app.restart()
}

// EXISTING CORE TAURI COMMANDS
// ----------------------------------------------------
#[tauri::command]
fn get_local_ip() -> Result<String, String> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").map_err(|e| e.to_string())?;
    socket.connect("8.8.8.8:80").map_err(|e| e.to_string())?;
    Ok(socket
        .local_addr()
        .map_err(|e| e.to_string())?
        .ip()
        .to_string())
}

#[tauri::command]
async fn start_host(app: tauri::AppHandle) -> Result<(), String> {
    capture::start_capture()?;
    let running = CAPTURE_RUNNING.clone();
    running.store(true, Ordering::Relaxed);

    let running_capture = running.clone();
    let app_capture = app.clone();

    tauri::async_runtime::spawn(async move {
        while running_capture.load(Ordering::Relaxed) {
            if let Some(frame) = capture::get_latest_frame() {
                match app_capture.emit("local-frame", &frame) {
                    Ok(_) => println!(
                        "[RUST DEBUG] app.emit local-frame succeeded (len: {})",
                        frame.len()
                    ),
                    Err(e) => println!("[RUST ERROR] app.emit local-frame failed: {:?}", e),
                }
            }
            let sleep_ms = CAPTURE_SLEEP_MS.load(Ordering::Relaxed);
            tokio::time::sleep(tokio::time::Duration::from_millis(sleep_ms)).await;
        }
        capture::stop_capture();
    });

    Ok(())
}

#[tauri::command]
fn stop_host() {
    CAPTURE_RUNNING.store(false, Ordering::Relaxed);
    capture::stop_capture();

    lan::stop();
}

#[tauri::command]
fn send_wheel(dx: i32, dy: i32) {
    input::wheel(dx.clamp(-1200, 1200), dy.clamp(-1200, 1200));
}

#[tauri::command]
fn update_capture_params(quality: u8, sleep_ms: u64) {
    capture::set_quality(quality.clamp(10, 100));
    CAPTURE_SLEEP_MS.store(sleep_ms.clamp(12, 500), Ordering::Relaxed);
}

#[tauri::command]
fn send_mouse_move(x: f64, y: f64) {
    if !(0.0..=1.0).contains(&x) || !(0.0..=1.0).contains(&y) {
        return;
    }
    input::move_mouse(x, y);
}

#[tauri::command]
fn send_mouse_click(button: u8, down: bool, x: f64, y: f64) {
    if button > 2 || !(0.0..=1.0).contains(&x) || !(0.0..=1.0).contains(&y) {
        return;
    }
    input::click_mouse(button, down, x, y);
}

#[tauri::command]
fn send_key_event(keycode: u16, down: bool) {
    if !(1..=254).contains(&keycode) {
        return;
    }
    input::key_event(keycode, down);
}

#[tauri::command]
fn read_clipboard() -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        let output = std::process::Command::new("pbpaste")
            .output()
            .map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let output = std::process::Command::new("powershell")
            .args(&["-Command", "Get-Clipboard"])
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .output()
            .map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let output = std::process::Command::new("xclip")
            .args(&["-selection", "clipboard", "-o"])
            .output();
        match output {
            Ok(out) => Ok(String::from_utf8_lossy(&out.stdout).to_string()),
            Err(_) => Ok("".to_string()),
        }
    }
}

#[tauri::command]
fn write_clipboard(text: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use std::io::Write;
        let mut child = std::process::Command::new("pbcopy")
            .stdin(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| e.to_string())?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(text.as_bytes())
                .map_err(|e| e.to_string())?;
        }
        child.wait().map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(target_os = "windows")]
    {
        use std::io::Write;
        use std::os::windows::process::CommandExt;
        let mut child = std::process::Command::new("powershell")
            .args(&["-Command", "Set-Clipboard"])
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .stdin(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| e.to_string())?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(text.as_bytes())
                .map_err(|e| e.to_string())?;
        }
        child.wait().map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        use std::io::Write;
        let child = std::process::Command::new("xclip")
            .args(&["-selection", "clipboard"])
            .stdin(std::process::Stdio::piped())
            .spawn();
        if let Ok(mut c) = child {
            if let Some(mut stdin) = c.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
            let _ = c.wait();
        }
        Ok(())
    }
}

#[tauri::command]
fn js_log(msg: String) {
    println!("[JS LOG] {}", msg);
}

#[tauri::command]
fn toggle_fullscreen(window: tauri::Window) {
    if let Ok(is_fullscreen) = window.is_fullscreen() {
        let _ = window.set_fullscreen(!is_fullscreen);
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            toggle_fullscreen,
            get_local_ip,
            start_host,
            stop_host,
            send_mouse_move,
            send_mouse_click,
            send_key_event,
            read_clipboard,
            write_clipboard,
            check_for_update,
            apply_update,
            update_capture_params,
            js_log,
            lan::start_lan,
            lan::pair_lan,
            lan::answer_lan,
            lan::discover_hosts,
            send_wheel
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
