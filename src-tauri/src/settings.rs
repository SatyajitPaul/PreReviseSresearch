//! App-level settings stored in the OS config dir (not in the library folder).

use crate::error::AppResult;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub library_path: Option<String>,
    pub recent_libraries: Vec<String>,
    pub theme: String, // light | dark | system
    pub crossref_email: String,
    pub compile_on_save: bool,
    pub editor_font_size: u32,
    pub vim_mode: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            library_path: None,
            recent_libraries: vec![],
            theme: "system".into(),
            crossref_email: String::new(),
            compile_on_save: true,
            editor_font_size: 14,
            vim_mode: false,
        }
    }
}

fn path() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("PreReviseResearch")
        .join("settings.json")
}

impl Settings {
    pub fn load() -> Self {
        fs::read_to_string(path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self) -> AppResult<()> {
        let p = path();
        if let Some(dir) = p.parent() {
            fs::create_dir_all(dir)?;
        }
        fs::write(p, serde_json::to_string_pretty(self)?)?;
        Ok(())
    }

    pub fn remember_library(&mut self, root: &str) {
        self.library_path = Some(root.to_string());
        self.recent_libraries.retain(|r| r != root);
        self.recent_libraries.insert(0, root.to_string());
        self.recent_libraries.truncate(8);
    }
}
