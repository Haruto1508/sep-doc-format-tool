use crate::files::replace;
use std::{
    env, fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

const ACTIVE: &str = "config.json";
const DEFAULT: &str = "config.default.json";
const RULES: &[u8] = docformat_engine::rules::DEFAULTS.as_bytes();

pub fn config_dir() -> Result<PathBuf, String> {
    let base = env::var_os("APPDATA")
        .or_else(|| env::var_os("XDG_CONFIG_HOME"))
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(|v| PathBuf::from(v).join(".config")))
        .ok_or("Không có thư mục cấu hình.")?;
    let path = base.join("vn.docformat.desktop");
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path)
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

pub fn load(dir: &Path, default: bool) -> Result<serde_json::Value, String> {
    let data = read_config(dir, if default { DEFAULT } else { ACTIVE })?;
    docformat_engine::rules::parse(&data)
}
pub fn save(dir: &Path, v: &serde_json::Value) -> Result<(), String> {
    let text = serde_json::to_string_pretty(v).map_err(|e| e.to_string())?;
    docformat_engine::rules::parse(&text)?;
    replace(&dir.join(ACTIVE), text.as_bytes()).map_err(|e| e.to_string())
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
