use std::{
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{
    Manager, WebviewWindow,
    ipc::{InvokeBody, Request},
};

fn main_only(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Main window required".into());
    }
    Ok(())
}

// WebKit's File objects do not expose Finder paths. Read only file URLs,
// without opening files or requesting other clipboard representations.
#[tauri::command]
pub fn terminal_file_urls(window: WebviewWindow) -> Result<Vec<PathBuf>, String> {
    main_only(&window)?;
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSPasteboard, NSPasteboardTypeFileURL};
        let Some(items) = NSPasteboard::generalPasteboard().pasteboardItems() else {
            return Ok(vec![]);
        };
        // SAFETY: this immutable AppKit pasteboard type is available on all supported Macs.
        let kind = unsafe { NSPasteboardTypeFileURL };
        Ok(items
            .iter()
            .filter_map(|item| {
                let url = item.stringForType(kind)?;
                tauri::Url::parse(&url.to_string())
                    .ok()?
                    .to_file_path()
                    .ok()
            })
            .collect())
    }
    #[cfg(not(target_os = "macos"))]
    Ok(vec![])
}

fn save(dir: &Path, extension: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    if extension.is_empty()
        || extension.len() > 12
        || !extension.bytes().all(|b| b.is_ascii_alphanumeric())
    {
        return Err("Invalid attachment extension".into());
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // Only expire our own cached copies, never original Finder files.
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        if entry.file_name().to_string_lossy().starts_with("paste-")
            && entry
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.elapsed().ok())
                .is_some_and(|age| age > Duration::from_secs(7 * 86400))
        {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    let mut file = tempfile::Builder::new()
        .prefix("paste-")
        .suffix(&format!(".{extension}"))
        .tempfile_in(dir)
        .map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    file.keep().map(|(_, path)| path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_terminal_paste(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<PathBuf, String> {
    main_only(&window)?;
    let ext = request
        .headers()
        .get("x-paste-extension")
        .and_then(|h| h.to_str().ok())
        .ok_or("Missing attachment extension")?
        .to_owned();
    let InvokeBody::Raw(data) = request.body() else {
        return Err("Missing attachment data".into());
    };
    let bytes = data.clone();
    let dir = window
        .app_handle()
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("terminal-paste");
    tauri::async_runtime::spawn_blocking(move || save(&dir, &ext, &bytes))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn attachment_bytes_and_paths() {
        let dir = tempfile::tempdir().unwrap();
        for (ext, data) in [
            ("png", &b"\x89PNG\r\n\x1a\n\0"[..]),
            ("txt", "中文🙂".repeat(5001).as_bytes()),
        ] {
            let path = save(dir.path(), ext, data).unwrap();
            assert_eq!(path.extension().unwrap(), ext);
            assert_eq!(std::fs::read(&path).unwrap(), data);
            assert_ne!(path, save(dir.path(), ext, data).unwrap());
        }
        assert!(save(dir.path(), "../x", b"").is_err());
    }
}
