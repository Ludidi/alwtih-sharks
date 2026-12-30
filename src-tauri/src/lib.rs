mod browser;
mod live;
mod awake;
mod feed;
mod weather;
mod runtime;
mod terminal_paste;
#[cfg(target_os = "macos")]
mod swipe;

use tauri::{Emitter, Manager};

pub fn run() {
    let context = tauri::generate_context!();
    let builder = tauri::Builder::default()
        .runtime(tauri_runtime_wry::Wry::default())
        .plugin(tauri_plugin_log::Builder::new().level(log::LevelFilter::Info).build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_os::init())
        .plugin(alwith_desktop_shell::init("en"))
        .plugin(tauri_plugin_dialog::init())
        // Application extensions: packages under the app's data directory, the precompiled native
        // implementation from resources/native while developing.
        .plugin(alwith_extension::init(alwith_extension::Config {
            // The native extension service exclusively locks its root. Keep local
            // development separate without changing the installed app's extension store.
            root: if cfg!(debug_assertions) {
                Some(std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/dev-extensions"))
            } else {
                None
            },
            development_directory: native_development_directory(),
        }))
        // Model providers (API keys, custom providers) and skill documents: module-chat's plugin over this app's Runtime.
        .plugin(alwith_chat::init_with_library(
            alwith_chat::runtime_fn(|app| app.state::<runtime::RuntimeState>().current()),
            native_development_directory(),
        ))
        .plugin(alwith_fs::init(alwith_fs::Config {
            development_directory: native_development_directory(),
            ..Default::default()
        }))
        .plugin(alwith_terminal::init(alwith_terminal::Config {
            development_directory: native_development_directory(),
            interactive_views: true,
        }))
        .plugin(alwith_device::init(alwith_device::DeviceConfig {
            resources: native_development_directory().and_then(|dir| dir.parent().map(std::path::Path::to_path_buf)),
            development_directory: native_development_directory(),
            ..Default::default()
        }))
        .plugin(alwith_store::init())
        // ALwith account token refresh and the desktop Vibemon; its owner decision runs over this app's Runtime.
        .plugin(alwith_auth::init(alwith_auth::Config {
            development_directory: native_development_directory(),
            vibemon: Some(alwith_auth::VibemonOwner::new(vibemon_owner)),
        }));
    #[cfg(feature = "hasgard-testing")]
    let builder = builder.plugin(tauri_plugin_hasgard::init());
    builder
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            swipe::install(_app);
            Ok(())
        })
        .manage(runtime::RuntimeState::default())
        .manage(live::Live::default())
        .invoke_handler(tauri::generate_handler![
            awake::set_task_awake,
            browser::browser_action,
            feed::read_feed,
            feed::notify_reset,
            weather::openweather,
            weather::weather_preferences,
            terminal_paste::terminal_file_urls,
            terminal_paste::save_terminal_paste,
            runtime::codex_terminal_path,
            runtime::runtime_start,
            live::live_begin,
            live::live_permissions,
            live::live_preferences,
            live::live_frame,
            live::live_message,
            live::live_history,
            runtime::runtime_send
        ])
        .on_menu_event(|app, event| {
            if event.id().as_ref() == "vibemon-close"
                && let Err(error) = app.emit_to("main", "vibemon:close", ())
            {
                log::error!("Could not send Vibemon back to the lounge: {error}");
            }
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event && window.label() == "main" {
                #[cfg(target_os = "macos")]
                swipe::remove();
                let _ = awake::set(false);
                runtime::shutdown_blocking(window.app_handle());
            }
        })
        .run(context)
        .expect("error while running tauri application");
}

/// Debug builds load the staged native libraries from the project; release builds use the bundled resources.
fn native_development_directory() -> Option<std::path::PathBuf> {
    #[cfg(debug_assertions)]
    {
        Some(std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/native"))
    }
    #[cfg(not(debug_assertions))]
    {
        None
    }
}

fn vibemon_owner(app: &tauri::AppHandle, session_id: String, owner: String) -> alwith_auth::OwnerCheck {
    let client = app.state::<runtime::RuntimeState>().current();
    Box::pin(async move {
        let states = client?.run_states().await.map_err(|error| error.to_string())?;
        let matching: Vec<_> = states.iter().filter(|state| state.session_id == session_id).collect();
        Ok(matching.len() == 1 && matching[0].owner_id == owner && matching[0].execution_id.is_none())
    })
}
