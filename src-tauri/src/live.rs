// The ordinary Runtime relay must never see Live frames or transcripts.
use crate::runtime::{resources_dir, sidecar_path};
use alwith_api::process::HideConsoleExt;
use serde_json::{Value, json};
use std::process::Stdio;
use tauri::{AppHandle, Manager, State, WebviewWindow, ipc::Channel};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::ChildStdin,
    sync::Mutex,
};

// Session-bound native gate. No Tauri command accepts input events from a webview.
#[cfg(target_os = "macos")]
fn control(key: &str, op: &str, value: &str) -> i32 {
    use std::ffi::{CString, c_char};
    unsafe extern "C" {
        fn sharks_drive(key: *const c_char, op: *const c_char, value: *const c_char) -> i32;
    }
    let (Ok(k), Ok(o), Ok(v)) = (CString::new(key), CString::new(op), CString::new(value)) else {
        return 0;
    };
    // Cocoa consumes the three strings synchronously on its main queue.
    unsafe { sharks_drive(k.as_ptr(), o.as_ptr(), v.as_ptr()) }
}
#[cfg(not(target_os = "macos"))]
fn control(_: &str, _: &str, _: &str) -> i32 {
    -1
}

struct Drive(String);
impl Drop for Drive {
    fn drop(&mut self) {
        control(&self.0, "end", "");
    }
}

#[derive(Default)]
pub struct Live(Mutex<Option<(String, ChildStdin)>>);

fn main_only(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("main".into());
    }
    Ok(())
}
fn archive(app: &AppHandle, account: &str) -> Result<std::path::PathBuf, String> {
    validate_account(account)?;
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| "archive")?
        .join("Sharks Live")
        .join(format!("user-{account}")))
}
fn validate_account(account: &str) -> Result<(), String> {
    if account.is_empty()
        || account.len() > 96
        || !account
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
    {
        return Err("account".into());
    }
    Ok(())
}

#[tauri::command]
pub fn live_preferences(
    window: WebviewWindow,
    account: String,
    operation: String,
) -> Result<i32, String> {
    validate_account(&account)?;
    let valid = match window.label() {
        "settings" => matches!(
            operation.as_str(),
            "read"
                | "reset"
                | "startup"
                | "launch"
                | "website"
                | "mouse"
                | "keyboard"
                | "routine"
                | "always:routine"
                | "always:launch"
                | "always:website"
                | "always:mouse"
                | "always:keyboard"
                | "call:mouse"
                | "call:keyboard"
                | "remember"
                | "rememberQuiet"
        ),
        "main" => matches!(operation.as_str(), "read" | "remember" | "rememberQuiet"),
        _ => false,
    };
    if !valid {
        return Err("invalid".into());
    }
    let flags = control(&account, "preferences", &operation);
    if flags < 0 {
        return Err("preferences".into());
    }
    Ok(flags)
}

#[tauri::command]
pub async fn live_begin(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, Live>,
    key: String,
    account: String,
    save: bool,
    display: u32,
    proactive: bool,
    zh: bool,
    events: Channel<Value>,
) -> Result<(), String> {
    main_only(&window)?;
    validate_account(&account)?;
    let mut guard = state.0.lock().await;
    if guard.is_some() {
        return Err("busy".into());
    }
    let mut cmd = tokio::process::Command::new(sidecar_path("bun")?);
    cmd.arg("--no-install")
        .arg(resources_dir(&app)?.join("adapter/sharks-live.mjs"))
        .arg(sidecar_path("alwith-runtime")?)
        .arg(sidecar_path("codex")?)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .hide_console();
    if save {
        let folder = archive(&app, &account)?;
        if folder.is_symlink() || folder.parent().is_some_and(|p| p.is_symlink()) {
            return Err("archive".into());
        }
        cmd.arg(folder);
    }
    let gate = {
        match control(
            &key,
            "begin",
            &format!("{}{display}:{account}", if zh { "z" } else { "e" }),
        ) {
            2 => Some(Drive(key.clone())),
            -2 => return Err("accessibility".into()),
            _ => return Err("monitor".into()),
        }
    };
    control(&key, "analysis", if proactive { "1" } else { "0" });
    cmd.env("SHARKS_LIVE_DRIVE", "1");
    let mut child = cmd.spawn().map_err(|_| "connection")?;
    let mut reader = BufReader::new(child.stdout.take().ok_or("connection")?).lines();
    *guard = Some((key.clone(), child.stdin.take().ok_or("connection")?));
    drop(guard);
    tauri::async_runtime::spawn(async move {
        let mut ended = false;
        {
            let watch_key = key.clone();
            let channel = events.clone();
            let owner = app.clone();
            tauri::async_runtime::spawn(async move {
                let mut previous = 16;
                let reason = loop {
                    let flags = control(&watch_key, "signals", "");
                    if flags < 16 {
                        break flags;
                    }
                    #[cfg(target_os = "macos")]
                    if flags & 128 != 0 {
                        unsafe extern "C" {
                            fn sharks_draft(key: *const std::ffi::c_char) -> *mut std::ffi::c_char;
                        }
                        if let Ok(id) = std::ffi::CString::new(watch_key.as_str()) {
                            if let Ok(text) = native_string(unsafe { sharks_draft(id.as_ptr()) }) {
                                let _ = channel.send(json!({"type":"draft","text":text}));
                            }
                        }
                    }
                    if flags != previous || flags & !92 != 0 {
                        if channel
                            .send(json!({"type":"signals","flags":flags}))
                            .is_err()
                        {
                            control(&watch_key, "end", "");
                            break 0;
                        }
                    }
                    previous = flags & 92;
                    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                };
                let state = owner.state::<Live>();
                let mut guard = state.0.lock().await;
                if guard.as_ref().is_some_and(|(k, _)| *k == watch_key) {
                    guard.take();
                    let _ = channel.send(json!({"type":"ended","error":match reason{8=>"monitor",9=>"display",_=>""}}));
                }
            });
        }
        // Keep consuming transcripts and cancellation while the native bar is awaiting approval.
        let mut approval: Option<Value> = None;
        let tick = std::time::Duration::from_millis(50);
        let mut next_poll = tokio::time::Instant::now();
        loop {
            let incoming = if approval.is_some() {
                if tokio::time::Instant::now() >= next_poll {
                    None
                } else {
                    tokio::time::timeout_at(next_poll, reader.next_line())
                        .await
                        .ok()
                }
            } else {
                Some(reader.next_line().await)
            };
            let (mut msg, result) = if let Some(line) = incoming {
                let Ok(Some(line)) = line else { break };
                let Ok(mut msg) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                if msg["type"] == "discard" {
                    if approval.take().is_some() {
                        control(&key, "discard", "");
                        let _ = events.send(json!({"type":"confirmation","value":false}));
                    }
                    continue;
                }
                if msg["type"] == "working" {
                    control(
                        &key,
                        "working",
                        if msg["value"] == true { "1" } else { "0" },
                    );
                }
                if msg["type"] == "ended" {
                    ended = true;
                }
                if let Some(action) = msg.as_object_mut().and_then(|v| v.remove("action")) {
                    if msg["type"] != "capture" {
                        break;
                    }
                    if approval.is_some() {
                        break;
                    }
                    let result = control(&key, "action", &action.to_string());
                    if result == 1 {
                        if events
                            .send(json!({"type":"confirmation","value":true}))
                            .is_err()
                        {
                            break;
                        }
                        approval = Some(msg);
                        next_poll = tokio::time::Instant::now() + tick;
                        continue;
                    }
                    (msg, result)
                } else {
                    if events.send(msg).is_err() {
                        break;
                    }
                    continue;
                }
            } else {
                let result = control(&key, "poll", "");
                next_poll = tokio::time::Instant::now() + tick;
                if result == 1 {
                    continue;
                }
                let _ = events.send(json!({"type":"confirmation","value":false}));
                let Some(msg) = approval.take() else { break };
                (msg, result)
            };
            if result == 0 {
                break;
            }
            msg["executed"] = json!(result == 2);
            msg["failure"] = json!(match result {
                2 => "",
                3 => "denied",
                5 => "paused",
                6 => "interrupted",
                7 => "timeout",
                8 => "stale",
                9 => "permission",
                10 => "appMissing",
                11 => "appAmbiguous",
                _ => "failed",
            });
            if events.send(msg).is_err() {
                break;
            }
        }
        control(&key, "discard", "");
        let state = app.state::<Live>();
        let mut guard = state.0.lock().await;
        if guard.as_ref().is_some_and(|(k, _)| *k == key) {
            guard.take();
        }
        drop(guard);
        drop(gate);
        if !ended {
            let _ = events.send(json!({"type":"ended","error":"connection"}));
        }
        let _ = child.wait().await;
    });
    Ok(())
}

#[tauri::command]
pub async fn live_message(
    window: WebviewWindow,
    state: State<'_, Live>,
    key: String,
    msg: Value,
) -> Result<(), String> {
    main_only(&window)?;
    let mut guard = state.0.lock().await;
    let (_, pipe) = guard
        .as_mut()
        .filter(|(id, _)| *id == key)
        .ok_or("closed")?;
    if !matches!(
        msg["type"].as_str(),
        Some(
            "offer"
                | "frame"
                | "stop"
                | "pulse"
                | "speech"
                | "cancel"
                | "observe"
                | "muted"
                | "unmuted"
                | "caption"
                | "text"
                | "show"
        )
    ) {
        return Err("invalid".into());
    }
    if msg["type"] == "caption" || msg["type"] == "show" {
        control(
            &key,
            msg["type"].as_str().unwrap(),
            msg["text"].as_str().unwrap_or(""),
        );
        return Ok(());
    }
    if msg["type"] == "stop" {
        control(&key, "end", "");
    }
    if let Some(op @ ("cancel" | "speech" | "muted" | "unmuted")) = msg["type"].as_str() {
        control(&key, op, "");
    }
    if msg["type"] == "frame"
        && msg["inspect"] == true
        && msg["data"].as_str().is_some_and(|s| s.starts_with("/9j/"))
    {
        control(&key, "seen", &msg["display"].to_string());
    }
    let mut data = serde_json::to_vec(&msg).map_err(|_| "invalid")?;
    data.push(b'\n');
    pipe.write_all(&data).await.map_err(|_| "connection".into())
}

#[tauri::command]
pub async fn live_history(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, Live>,
    account: String,
    clear: bool,
) -> Result<Option<std::path::PathBuf>, String> {
    main_only(&window)?;
    let dir = archive(&app, &account)?;
    if dir.is_symlink() || dir.parent().is_some_and(|p| p.is_symlink()) {
        return Err("archive".into());
    }
    if !dir.exists() {
        return Ok(None);
    }
    if clear {
        let guard = state.0.lock().await;
        if guard.is_some() {
            return Err("busy".into());
        }
        for file in std::fs::read_dir(&dir).map_err(|_| "archive")? {
            let path = file.map_err(|_| "archive")?.path();
            if path.extension().is_some_and(|v| v == "jpg")
                && path.file_stem().and_then(|s| s.to_str()).is_some_and(|s| {
                    s.split_once('-')
                        .is_some_and(|(a, b)| a.parse::<u64>().is_ok() && b.parse::<u64>().is_ok())
                })
            {
                std::fs::remove_file(path).map_err(|_| "archive")?;
            }
        }
        return Ok(None);
    }
    if !std::fs::read_dir(&dir)
        .map_err(|_| "archive")?
        .any(|entry| entry.is_ok_and(|e| e.path().extension().is_some_and(|x| x == "jpg")))
    {
        return Ok(None);
    }
    Ok(Some(dir))
}

#[tauri::command]
pub async fn live_permissions(window: WebviewWindow, request: String) -> Result<Value, String> {
    main_only(&window)?;
    #[cfg(target_os = "macos")]
    {
        unsafe extern "C" {
            fn sharks_permissions(request: i32) -> i32;
            fn sharks_displays() -> *mut std::ffi::c_char;
        }
        let code = match request.as_str() {
            "check" => 0,
            "microphone" => 1,
            "screen" => 2,
            "accessibility" => 3,
            _ => return Err("invalid".into()),
        };
        // Only predefined privacy panes are reachable. Cocoa runs on the main queue.
        let flags = unsafe { sharks_permissions(code) };
        if flags < 0 {
            return Err("settings".into());
        }
        let list =
            tauri::async_runtime::spawn_blocking(|| native_string(unsafe { sharks_displays() }))
                .await
                .map_err(|_| "monitor")??;
        let displays: Value = serde_json::from_str(&list).map_err(|_| "monitor")?;
        Ok(
            json!({"microphone":flags&1!=0,"screen":flags&2!=0,"accessibility":flags&4!=0,"displays":displays}),
        )
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = request;
        Err("unsupported".into())
    }
}

#[cfg(target_os = "macos")]
fn native_string(p: *mut std::ffi::c_char) -> Result<String, String> {
    unsafe extern "C" {
        fn sharks_free(p: *mut std::ffi::c_char);
    }
    if p.is_null() {
        return Err("display".into());
    }
    // Both native producers return a newly allocated NUL-terminated string.
    unsafe {
        let value = std::ffi::CStr::from_ptr(p).to_str().map(str::to_owned);
        sharks_free(p);
        value.map_err(|_| "display".into())
    }
}

#[tauri::command]
pub async fn live_frame(window: WebviewWindow, key: String) -> Result<String, String> {
    main_only(&window)?;
    #[cfg(target_os = "macos")]
    {
        unsafe extern "C" {
            fn sharks_frame(key: *const std::ffi::c_char) -> *mut std::ffi::c_char;
        }
        let id = std::ffi::CString::new(key).map_err(|_| "invalid")?;
        tauri::async_runtime::spawn_blocking(move || {
            native_string(unsafe { sharks_frame(id.as_ptr()) })
        })
        .await
        .map_err(|_| "display")?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = key;
        Err("unsupported".into())
    }
}
