use crate::{config::config_dir, Session};
use std::{
    fs,
    io::{self, Write},
    path::Path,
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    Manager, State,
};

fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

// Only paths selected by the native picker, a drop, startup or history
// can be consumed. Record the path after the editor accepts the document.
#[tauri::command]
pub(crate) async fn take_document(session: State<'_, Session>) -> Result<Response, String> {
    let path = session
        .launch
        .lock()
        .map_err(|_| "Không đọc được đường dẫn.")?
        .take()
        .ok_or("Hãy chọn tệp DOCX.")?;
    if extension(&path) != "docx" || !path.is_file() {
        return Err("Hãy mở một tệp Word có đuôi .docx.".into());
    }
    let bytes = fs::read(&path).map_err(|_| "Không thể đọc tệp Word đã chọn.")?;
    *session.opened.lock().unwrap() = Some(path);
    Ok(Response::new(bytes))
}

// Write in the destination directory so a failed export cannot truncate
// a previously saved document or a working configuration.
pub(crate) fn replace(path: &Path, data: &[u8]) -> io::Result<()> {
    let parent = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    file.write_all(data)?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    Ok(())
}

fn export_name(name: &str) -> Result<(&str, String), String> {
    let ext = extension(Path::new(name));
    if !matches!(ext.as_str(), "docx" | "json" | "md") || name.contains(['/', '\\', ':', '\0']) {
        return Err("Tên tệp không hợp lệ.".into());
    }
    Ok((name, ext))
}

#[tauri::command]
pub(crate) async fn save_copy(
    request: Request<'_>,
    window: tauri::WebviewWindow,
) -> Result<serde_json::Value, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Thiếu dữ liệu tệp.".into());
    };
    let header = request
        .headers()
        .get("x-docformat-name")
        .and_then(|h| h.to_str().ok())
        .ok_or("Thiếu tên tệp.")?;
    let decoded = percent_encoding::percent_decode_str(header).decode_utf8_lossy();
    let (name, ext) = export_name(&decoded)?;
    let target = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Lưu bản sao")
        .set_file_name(name)
        .add_filter(ext.to_uppercase(), &[ext.as_str()])
        .save_file()
        .await;
    let Some(file) = target else {
        return Ok(false.into());
    };
    let path = file.path();
    if extension(path) != ext {
        return Err(format!("Hãy lưu tệp có đuôi .{ext}."));
    }
    if ext == "json" {
        let config = config_dir(window.app_handle())?;
        if path.parent().and_then(|p| p.canonicalize().ok()) == config.canonicalize().ok() {
            return Err("Hãy xuất bản sao JSON bên ngoài thư mục cấu hình của ứng dụng.".into());
        }
    }
    replace(path, bytes).map_err(|e| format!("Không lưu được tệp. {e}"))?;
    if ext == "docx" {
        if let Err(message) = crate::library::save_path(window.app_handle(), path.to_owned()) {
            return Ok(serde_json::json!({ "historyWarning": message }));
        }
    }
    Ok(true.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exports_accept_only_supported_filenames() {
        for name in ["Báo cáo_fixed.docx", "Tổng kết.md", "config.default.json"] {
            assert!(export_name(name).is_ok());
        }
        for name in [
            "../test.docx",
            "test.docx.exe",
            r"C:\doc.docx",
            "file:other.md",
        ] {
            assert!(export_name(name).is_err());
        }
    }
}
