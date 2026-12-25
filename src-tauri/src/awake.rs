use std::cell::RefCell;
use tauri::{Manager, WebviewWindow};

// Windows execution state is thread-local. Acquire and release on the UI
// thread on every platform, including teardown of the main window.
thread_local! {
    static ASSERTION: RefCell<Option<keepawake::KeepAwake>> = const { RefCell::new(None) };
}

pub fn set(active: bool) -> Result<(), String> {
    ASSERTION.with_borrow_mut(|guard| {
        if !active {
            *guard = None;
        } else if guard.is_none() {
            *guard = Some(
                keepawake::Builder::default()
                    .idle(true)
                    .reason("DIDI task running")
                    .create()
                    .map_err(|error| error.to_string())?,
            );
        }
        Ok(())
    })
}

#[tauri::command]
pub async fn set_task_awake(window: WebviewWindow, active: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Main window required".into());
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    window
        .run_on_main_thread(move || {
            let _ = tx.send(set(active));
        })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())?
}
