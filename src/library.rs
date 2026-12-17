use crate::files::replace;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};

#[derive(Serialize, Deserialize)]
pub(crate) struct Documents {
    pub remember: bool,
    pub recent: Vec<PathBuf>,
    pub saved: Vec<PathBuf>,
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
    pub fn load(dir: &Path) -> Result<Self, String> {
        match fs::read(dir.join("documents.json")) {
            Ok(bytes) => {
                serde_json::from_slice(&bytes).map_err(|_| "Lịch sử tệp không hợp lệ.".to_owned())
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn record(&mut self, path: PathBuf, saved: bool) {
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

    #[cfg(test)]
    fn resolve(&self, requested: &Path) -> Result<PathBuf, String> {
        self.recent
            .iter()
            .chain(&self.saved)
            .find(|p| p.as_path() == requested)
            .cloned()
            .ok_or_else(|| "Tệp đã bị gỡ khỏi danh sách.".into())
    }

    pub fn change(&mut self, action: &str, path: Option<&Path>) -> Result<(), String> {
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

impl Documents {
    pub fn save(&self, dir: &Path) -> Result<(), String> {
        let data = serde_json::to_vec_pretty(self).map_err(|e| e.to_string())?;
        replace(&dir.join("documents.json"), &data).map_err(|e| e.to_string())
    }
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Preferences {
    pub editing: bool,
    pub panel: bool,
    pub marks: bool,
    pub zoom: f32,
    pub fit: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            editing: true,
            panel: true,
            marks: true,
            zoom: 1.0,
            fit: true,
        }
    }
}
impl Preferences {
    pub fn load(dir: &Path) -> Self {
        fs::read(dir.join("preferences.json"))
            .ok()
            .and_then(|v| serde_json::from_slice(&v).ok())
            .unwrap_or_default()
    }
    pub fn save(&self, dir: &Path) -> Result<(), String> {
        replace(
            &dir.join("preferences.json"),
            &serde_json::to_vec_pretty(self).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())
    }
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
