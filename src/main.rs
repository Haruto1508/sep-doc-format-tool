#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod files;
mod library;

use std::{
    env,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{Emitter, Manager, State};

#[derive(Default)]
struct Session {
    launch: Mutex<Option<PathBuf>>,
    opened: Mutex<Option<PathBuf>>,
    dropped: Mutex<Option<PathBuf>>,
    library: Mutex<()>,
    dirty: AtomicBool,
}

#[tauri::command]
async fn process_docx(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(input) = request.body() else {
        return Err("Thiếu dữ liệu DOCX.".into());
    };
    let job = request
        .headers()
        .get("x-docformat-job")
        .and_then(|s| s.to_str().ok())
        .ok_or("Thiếu thao tác DOCX.")?
        .to_owned();
    let bytes = input.clone();
    tauri::async_runtime::spawn_blocking(move || docformat_engine::process(&job, &bytes))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
fn app_info(session: State<Session>) -> serde_json::Value {
    let path = session.launch.lock().unwrap();
    let name = path
        .as_ref()
        .and_then(|p| p.file_name())
        .map(|s| s.to_string_lossy());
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
            process_docx,
            document_changed,
            files::take_document,
            files::save_copy,
            library::documents,
            library::select_document,
            library::remember_open,
            config::read_rules,
            config::save_rules,
            config::open_config_folder
        ])
        .on_window_event(handle_window_event)
        .run(tauri::generate_context!())
        .expect("Không mở được DocFormat");
}

fn handle_window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
        *window.state::<Session>().dropped.lock().unwrap() = match paths.as_slice() {
            [path] => Some(path.clone()),
            _ => None,
        };
        let _ = window.emit("document-drop", ());
        return;
    }
    let tauri::WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    if !window.state::<Session>().dirty.load(Ordering::Relaxed) {
        return;
    }

    let choice = rfd::MessageDialog::new()
        .set_parent(window)
        .set_title("Đóng DocFormat")
        .set_description("Tài liệu có thay đổi chưa lưu. Bạn muốn đóng và bỏ những thay đổi này?")
        .set_buttons(rfd::MessageButtons::YesNo)
        .show();
    if choice != rfd::MessageDialogResult::Yes {
        api.prevent_close();
    }
}
