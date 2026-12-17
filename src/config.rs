use crate::files::replace;
use std::{
    env, fs,
    io::{self, Write},
    path::{Path, PathBuf},
};
use tauri::Manager;

const ACTIVE: &str = "config.json";
const DEFAULT: &str = "config.default.json";
const RULES: &[u8] = include_bytes!("../frontend/config.default.json");

pub(crate) fn config_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn read_config(dir: &Path, name: &str) -> Result<String, String> {
    if !matches!(name, ACTIVE | DEFAULT) {
        return Err("Tên cấu hình không hợp lệ.".into());
    }
    let path = dir.join(name);
    if !path.try_exists().map_err(|e| e.to_string())? {
        let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
        file.write_all(RULES).map_err(|e| e.to_string())?;
        if let Err(e) = file.persist_noclobber(&path) {
            if e.error.kind() != io::ErrorKind::AlreadyExists {
                return Err(e.error.to_string());
            }
        }
    }
    if path.metadata().map_err(|e| e.to_string())?.len() > 1024 * 1024 {
        return Err(format!("Tệp {name} lớn hơn 1 MB."));
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn read_rules(app: tauri::AppHandle, name: String) -> Result<String, String> {
    read_config(&config_dir(&app)?, &name)
}

#[tauri::command]
pub(crate) fn save_rules(app: tauri::AppHandle, data: String) -> Result<(), String> {
    let value: serde_json::Value = serde_json::from_str(&data).map_err(|e| e.to_string())?;
    if data.len() > 1024 * 1024 || value["format"] != "DocFormat/1" || !value["general"].is_object()
    {
        return Err("Cấu hình không hợp lệ.".into());
    }
    replace(&config_dir(&app)?.join(ACTIVE), data.as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn open_config_folder(app: tauri::AppHandle) -> Result<(), String> {
    let dir = config_dir(&app)?;
    let windows = env::var_os("SystemRoot").ok_or("Không tìm thấy thư mục Windows.")?;
    std::process::Command::new(PathBuf::from(windows).join("explorer.exe"))
        .arg(dir)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_survive_saves_and_restarts() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        assert_eq!(read_config(dir, ACTIVE).unwrap().as_bytes(), RULES);
        assert_eq!(read_config(dir, DEFAULT).unwrap().as_bytes(), RULES);
        let mut rules: serde_json::Value = serde_json::from_slice(RULES).unwrap();
        rules["general"]["defaultFont"] = "Arial".into();
        let custom = rules.to_string();
        replace(&dir.join(ACTIVE), custom.as_bytes()).unwrap();
        assert_eq!(read_config(dir, ACTIVE).unwrap(), custom);
        assert_eq!(read_config(dir, DEFAULT).unwrap().as_bytes(), RULES);
        assert!(read_config(dir, "../config.json").is_err());
    }
}
