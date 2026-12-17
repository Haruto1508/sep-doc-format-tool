use crate::{config::config_dir, files::replace, Session};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, State};

#[derive(Serialize, Deserialize)]
pub(crate) struct Documents {
    remember: bool,
    recent: Vec<PathBuf>,
    saved: Vec<PathBuf>,
}

impl Default for Documents {
    fn default() -> Self {
        Self {
            remember: true,
            recent: vec![],
            saved: vec![],
        }
    }
}

impl Documents {
    fn load(dir: &Path) -> Result<Self, String> {
        match fs::read(dir.join("documents.json")) {
            Ok(bytes) => {
                serde_json::from_slice(&bytes).map_err(|_| "Lịch sử tệp không hợp lệ.".to_owned())
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(e.to_string()),
        }
    }

    fn record(&mut self, path: PathBuf, saved: bool) {
        if !self.remember {
            return;
        }
        let list = if saved {
            &mut self.saved
        } else {
            &mut self.recent
        };
        list.retain(|p| p != &path);
        list.insert(0, path);
        list.truncate(20);
    }

    fn resolve(&self, requested: &Path) -> Result<PathBuf, String> {
        self.recent
            .iter()
            .chain(&self.saved)
            .find(|p| p.as_path() == requested)
            .cloned()
            .ok_or_else(|| "Tệp đã bị gỡ khỏi danh sách.".into())
    }

    fn change(&mut self, action: &str, path: Option<&Path>) -> Result<(), String> {
        match action {
            "forget" => {
                self.recent.retain(|p| Some(p.as_path()) != path);
                self.saved.retain(|p| Some(p.as_path()) != path);
            }
            "clear" | "disable" => {
                self.recent.clear();
                self.saved.clear();
                if action == "disable" {
                    self.remember = false;
                }
            }
            "enable" => self.remember = true,
            "list" => (),
            _ => return Err("Thao tác với lịch sử không hợp lệ.".into()),
        }
        Ok(())
    }
}

fn update(
    app: &AppHandle,
    write: bool,
    op: impl FnOnce(&mut Documents) -> Result<(), String>,
) -> Result<Documents, String> {
    let state = app.state::<Session>();
    let _guard = state.library.lock().map_err(|_| "Lịch sử tệp đang bận.")?;
    let dir = config_dir(app)?;
    let mut docs = Documents::load(&dir)?;
    op(&mut docs)?;
    if write {
        let bytes = serde_json::to_vec_pretty(&docs).map_err(|e| e.to_string())?;
        replace(&dir.join("documents.json"), &bytes).map_err(|e| e.to_string())?;
    }
    Ok(docs)
}

#[tauri::command]
pub(crate) fn documents(
    app: AppHandle,
    action: String,
    path: Option<PathBuf>,
) -> Result<Documents, String> {
    update(&app, action != "list", |docs| {
        docs.change(&action, path.as_deref())
    })
}

pub(crate) fn save_path(app: &AppHandle, path: PathBuf) -> Result<(), String> {
    update(app, true, |docs| {
        docs.record(path, true);
        Ok(())
    })
    .map(|_| ())
}

#[tauri::command]
pub(crate) fn remember_open(app: AppHandle, session: State<Session>) -> Result<(), String> {
    if let Some(path) = session.opened.lock().unwrap().take() {
        let path = std::path::absolute(path).map_err(|e| e.to_string())?;
        update(&app, true, |docs| {
            docs.record(path, false);
            Ok(())
        })?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn select_document(
    window: tauri::WebviewWindow,
    session: State<'_, Session>,
    path: Option<PathBuf>,
    dropped: bool,
) -> Result<Option<String>, String> {
    let selected = if dropped {
        session
            .dropped
            .lock()
            .unwrap()
            .take()
            .ok_or("Hãy thả từng tệp DOCX một.")?
    } else if let Some(requested) = path {
        update(window.app_handle(), false, |_| Ok(()))?.resolve(&requested)?
    } else {
        let Some(file) = rfd::AsyncFileDialog::new()
            .set_parent(&window)
            .set_title("Mở tài liệu")
            .add_filter("Tài liệu Word", &["docx"])
            .pick_file()
            .await
        else {
            return Ok(None);
        };
        file.path().to_owned()
    };
    let name = selected
        .file_name()
        .ok_or("Tên tệp không hợp lệ.")?
        .to_string_lossy()
        .into_owned();
    if !name.to_ascii_lowercase().ends_with(".docx") {
        return Err("Hãy chọn một tài liệu .docx.".into());
    }
    if !selected.is_file() {
        return Err("Không tìm thấy tệp. Có thể tệp đã được di chuyển hoặc đổi tên.".into());
    }
    *session.launch.lock().unwrap() = Some(selected);
    Ok(Some(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_paths_can_be_reopened_and_forgetting_never_deletes_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Báo cáo.docx");
        fs::write(&path, b"original").unwrap();
        let mut docs = Documents::load(dir.path()).unwrap();
        assert!(docs.resolve(&path).is_err());
        docs.record(path.clone(), true);
        docs.record(path.clone(), false);
        docs.record(path.clone(), false);
        assert_eq!(docs.recent.len(), 1);
        assert_eq!(docs.saved.len(), 1);
        replace(
            &dir.path().join("documents.json"),
            &serde_json::to_vec(&docs).unwrap(),
        )
        .unwrap();
        let mut loaded = Documents::load(dir.path()).unwrap();
        assert_eq!(loaded.resolve(&path).unwrap(), path);
        loaded.change("forget", Some(&path)).unwrap();
        assert!(loaded.resolve(&path).is_err());
        assert_eq!(fs::read(path).unwrap(), b"original");
    }

    #[test]
    fn remembers_the_twenty_latest_per_list_and_respects_privacy() {
        let mut docs = Documents::default();
        for i in 0..30 {
            docs.record(format!("{i}.docx").into(), false);
        }
        assert_eq!(docs.recent.len(), 20);
        assert_eq!(docs.recent[0], Path::new("29.docx"));
        docs.change("disable", None).unwrap();
        docs.record("secret.docx".into(), true);
        assert!(docs.saved.is_empty() && docs.recent.is_empty());
        docs.change("enable", None).unwrap();
        docs.record("copy.docx".into(), true);
        assert_eq!(docs.saved.len(), 1);
    }
}
