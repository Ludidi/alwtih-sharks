// Remote pages live in plain Wry children. They have no Tauri bridge, plugins
// or application initialization scripts. Only the main webview controls them.
use reqwest::Url;
use serde::Deserialize;
use serde_json::json;
use std::{cell::RefCell, collections::HashMap};
use tauri::{Emitter, Manager, Webview, Window};
use wry::{NewWindowResponse, PageLoadEvent, Rect, WebView, WebViewBuilder};

thread_local! {
    static TABS: RefCell<HashMap<String, WebView>> = RefCell::new(HashMap::new());
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Action {
    Present {
        url: String,
        x: i32,
        y: i32,
        width: u32,
        height: u32,
    },
    Navigate {
        url: String,
    },
    Back,
    Forward,
    Reload,
    Hide,
    Close,
    Status,
}

fn allowed(value: &str) -> bool {
    Url::parse(value).is_ok_and(|url| {
        matches!(url.scheme(), "http" | "https")
            && url.has_host()
            && url.username().is_empty()
            && url.password().is_none()
            && !matches!(url.host_str(), Some("tauri.localhost" | "asset.localhost"))
    })
}

fn create(window: &Window, id: &str, url: String, bounds: Rect) -> Result<WebView, String> {
    if !allowed(&url) {
        return Err("Only HTTP and HTTPS pages without credentials are supported".into());
    }
    let title_host = window.clone();
    let title_tab = id.to_owned();
    let load_host = window.clone();
    let load_tab = id.to_owned();
    let popup_host = window.clone();
    let popup_tab = id.to_owned();
    let builder = WebViewBuilder::new()
        .with_bounds(bounds)
        .with_focused(false)
        .with_url(url)
        .with_navigation_handler(|url| allowed(&url))
        .with_download_started_handler(|_, _| false)
        .with_new_window_req_handler(move |url, _| {
            if allowed(&url) {
                let _ = popup_host.emit_to("main", "sharks:browser", json!({"id":popup_tab,"open":url}));
            }
            NewWindowResponse::Deny
        })
        .with_document_title_changed_handler(move |title| {
            let _ = title_host.emit_to("main", "sharks:browser", json!({"id":title_tab,"title":title}));
        })
        .with_on_page_load_handler(move |state, url| {
            if allowed(&url) {
                let _ = load_host.emit_to("main", "sharks:browser",
                    json!({"id":load_tab,"url":url,"loading": matches!(state, PageLoadEvent::Started)}));
            }
        });
    #[cfg(target_os = "macos")]
    let builder = {
        use wry::WebViewBuilderExtDarwin;
        builder.with_data_store_identifier(*b"SharksBrowser001")
    };
    builder.build_as_child(window).map_err(|e| e.to_string())
}

fn apply(window: &Window, id: String, action: Action) -> Result<serde_json::Value, String> {
    TABS.with(|tabs| {
        let mut tabs = tabs.borrow_mut();
        let ok = Ok(serde_json::Value::Null);
        match action {
            Action::Close => {
                tabs.remove(&id);
                return ok;
            }
            Action::Present {
                url,
                x,
                y,
                width,
                height,
            } => {
                if width == 0 || height == 0 || x < 0 || y < 0 {
                    return Err("Invalid browser bounds".into());
                }
                let bounds = Rect {
                    position: wry::dpi::PhysicalPosition::new(x, y).into(),
                    size: wry::dpi::PhysicalSize::new(width, height).into(),
                };
                if let Some(view) = tabs.get(&id) {
                    view.set_bounds(bounds).map_err(|e| e.to_string())?;
                    view.set_visible(true).map_err(|e| e.to_string())?;
                } else {
                    tabs.insert(id.clone(), create(window, &id, url, bounds)?);
                }
                return ok;
            }
            _ => {}
        }
        let Some(view) = tabs.get(&id) else { return ok };
        match action {
            Action::Hide => view.set_visible(false),
            Action::Back => view.go_back(),
            Action::Forward => view.go_forward(),
            Action::Reload => view.reload(),
            Action::Navigate { url } if allowed(&url) => view.load_url(&url),
            Action::Status => {
                return Ok(json!({
                    "url":view.url().ok().filter(|url| allowed(url)),
                    "back":view.can_go_back().unwrap_or(false),
                    "forward":view.can_go_forward().unwrap_or(false),
                }));
            }
            _ => return Err("Unsupported browser navigation".into()),
        }
        .map_err(|e| e.to_string())?;
        ok
    })
}

#[tauri::command]
pub async fn browser_action(
    webview: Webview,
    id: String,
    request: Action,
) -> Result<serde_json::Value, String> {
    if webview.label() != "main" || id.is_empty() || id.len() > 64 {
        return Err("Invalid browser owner or tab".into());
    }
    let window = webview.window();
    let (send, receive) = tokio::sync::oneshot::channel();
    webview
        .run_on_main_thread(move || {
            let _ = send.send(apply(&window, id, request));
        })
        .map_err(|e| e.to_string())?;
    receive.await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::allowed;
    #[test]
    fn web_pages_only() {
        for url in ["https://example.org", "http://localhost:5173/"] {
            assert!(allowed(url));
        }
        for url in [
            "file:///etc/hosts",
            "javascript:alert(1)",
            "https://user:pass@host",
            "tauri://localhost",
            "http://tauri.localhost",
        ] {
            assert!(!allowed(url));
        }
    }
}
