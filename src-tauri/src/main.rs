#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod files;

use std::{
    env,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{Manager, State};

#[derive(Default)]
struct Session {
    launch: Mutex<Option<PathBuf>>,
    dirty: AtomicBool,
}

#[tauri::command]
fn app_info(session: State<Session>) -> serde_json::Value {
    let path = session.launch.lock().unwrap();
    let name = path.as_ref().and_then(|p| p.file_name()).map(|s| s.to_string_lossy());
    serde_json::json!({ "version": env!("CARGO_PKG_VERSION"), "launchName": name })
}

#[tauri::command]
fn document_changed(session: State<Session>, dirty: bool) {
    session.dirty.store(dirty, Ordering::Relaxed);
}

fn main() {
    tauri::Builder::default()
        .manage(Session {
            launch: Mutex::new(env::args_os().nth(1).map(PathBuf::from)),
            ..Session::default()
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            document_changed,
            files::take_document,
            files::save_copy,
            config::read_rules,
            config::save_rules,
            config::open_config_folder
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<Session>().dirty.load(Ordering::Relaxed) {
                    let choice = rfd::MessageDialog::new().set_parent(window)
                        .set_title("Đóng DocFormat")
                        .set_description("Tài liệu có thay đổi chưa lưu. Bạn muốn đóng và bỏ những thay đổi này?")
                        .set_buttons(rfd::MessageButtons::YesNo).show();
                    if choice != rfd::MessageDialogResult::Yes { api.prevent_close(); }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Không mở được DocFormat");
}
